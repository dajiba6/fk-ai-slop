"""YouTube channels: RSS for polling, yt-dlp channel tabs for backfill and members-only uploads."""
import hashlib
import json
import logging
import re
import time
from datetime import datetime, timezone

import feedparser
import httpx

from fkslop import config
from fkslop.platforms.net import http_client, iso_from_ts, ytdlp

log = logging.getLogger("fkslop")
PLATFORM = "youtube"


def channel_base(url):
    url = url.strip().rstrip("/")
    return re.sub(r"/(videos|shorts|streams|featured|playlists|community|about)$", "", url)


def resolve(url):
    result = ytdlp(["--flat-playlist", "-J", "--playlist-end", "1", channel_base(url) + "/videos"],
                   PLATFORM, timeout=120)
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip()[-500:])
    data = json.loads(result.stdout)
    channel_id = data.get("channel_id")
    if not channel_id:
        raise RuntimeError("没有识别出 YouTube 频道 ID")
    return {"id": f"yt-{channel_id}", "platform": PLATFORM, "channel_id": channel_id,
            "url": f"https://www.youtube.com/channel/{channel_id}",
            "name": data.get("channel") or data.get("uploader") or channel_id,
            "handle": data.get("uploader_id")}


def poll(source, backfill):
    member = _keeps_members(source)
    exclude_shorts = bool(source.get("exclude_shorts"))
    if backfill:
        entries = channel_backfill(source["channel_id"], config.POLL_BACKFILL, exclude_shorts=exclude_shorts)
        if not member:
            entries = [entry for entry in entries if not entry.get("members_only")]
        return entries
    return channel_recent(source["channel_id"], members=member, exclude_shorts=exclude_shorts)


def thumbnail(vid):
    return f"https://i.ytimg.com/vi/{vid}/mqdefault.jpg"


def channel_tab(channel_id, tab, limit):
    """Newest first. Members-only uploads are listed even without login (availability subscriber_only).
    Shorts listings carry no dates at all; the other tabs only approximate ones ("3 months ago")."""
    result = ytdlp(["--flat-playlist", "-J", "--playlist-end", str(limit),
                    "--extractor-args", "youtubetab:approximate_date",
                    f"https://www.youtube.com/channel/{channel_id}/{tab}"], PLATFORM)
    if result.returncode != 0:
        if "does not have a" in result.stderr:
            return []
        raise RuntimeError(result.stderr.strip()[-500:])
    data = json.loads(result.stdout)
    out = []
    for entry in data.get("entries") or []:
        vid = entry.get("id")
        if not vid:
            continue
        out.append({
            "native_id": vid, "title": entry.get("title"),
            "author": data.get("channel") or data.get("uploader"),
            "url": f"https://www.youtube.com/watch?v={vid}",
            "published": iso_from_ts(entry.get("timestamp")), "date_approx": True,
            "duration": int(entry["duration"]) if entry.get("duration") else None,
            "thumbnail": thumbnail(vid),
            "format": "short" if tab == "shorts" else ("live" if tab == "streams" else "video"),
            "members_only": entry.get("availability") == "subscriber_only",
        })
    return out


def published(vid, short=False):
    """Exact publish time from the watch page, also for members-only uploads and without login: seconds
    instead of a full yt-dlp extraction. Shorts only carry the ISO date on their /shorts/ page."""
    url = f"https://www.youtube.com/shorts/{vid}" if short else f"https://www.youtube.com/watch?v={vid}"
    for attempt in range(3):
        try:
            with http_client(PLATFORM) as client:
                html = client.get(url, headers={"Accept-Language": "en"}).text
            break
        except httpx.HTTPError:
            if attempt == 2:
                raise
            time.sleep(3)
    match = re.search(r'"publishDate":"([^"]+)"', html) or re.search(r'itemprop="datePublished" content="([^"]+)"', html)
    if not match:
        return None
    moment = datetime.fromisoformat(match.group(1))
    return moment.astimezone(timezone.utc).replace(microsecond=0).isoformat() if moment.tzinfo else None


def channel_backfill(channel_id, limit, exclude_shorts=False):
    seen, entries = set(), []
    tabs = ("videos", "streams") if exclude_shorts else ("videos", "shorts", "streams")
    for tab in tabs:
        for entry in channel_tab(channel_id, tab, limit):
            if entry["native_id"] not in seen:
                seen.add(entry["native_id"])
                entries.append(entry)
    # Stable sort: undated shorts keep their newest-first order, which since_filter relies on.
    entries.sort(key=lambda e: e["published"] or "", reverse=True)
    return entries[:limit]


_ACTIVE = {"会员服务", "Memberships"}
_TITLE = "CARD_ITEM_TEXT_STYLE_TITLE_2"
_HEADING = "CARD_ITEM_TEXT_STYLE_DISPLAY_1"
_CHANNEL_ID = re.compile(r"UC[\w-]{22}")
_MEMBER_TTL = 6 * 3600


def member_labels(data):
    """Channel names and ids from the active section of the memberships page.

    None when that section is missing, so a layout change does not look like "no memberships"."""
    active = False
    saw_active = False
    labels = set()
    for card in _cards(data):
        pairs = _labeled_texts(card)
        heading = next((text for style, text in pairs if style == _HEADING), None)
        if heading:
            active = heading in _ACTIVE
            saw_active = saw_active or active
            continue
        if not active:
            continue
        title = next((text for style, text in pairs if style == _TITLE), None)
        if title:
            labels.add(title)
        labels.update(_CHANNEL_ID.findall(json.dumps(card, ensure_ascii=False)))
    if not saw_active:
        return None
    return labels


def member_channels():
    """Names and channel ids the logged-in account is a member of.

    None when the lookup fails. An account with no memberships returns an empty set,
    and so does a server that has no YouTube login configured."""
    if not config.YOUTUBE_COOKIES_BROWSER:
        return set()
    cached = _read_member_cache()
    if cached is not None:
        return cached
    try:
        labels = _fetch_member_channels()
    except Exception:
        log.warning("youtube membership lookup failed", exc_info=True)
        return None
    if labels is None:
        log.warning("youtube membership page had no active membership section")
        return None
    _write_member_cache(labels)
    return labels


def _keeps_members(source):
    labels = member_channels()
    if labels is None:
        return True
    return source.get("channel_id") in labels or source.get("name") in labels


def _cards(node):
    found = []

    def walk(value):
        if isinstance(value, dict):
            renderer = value.get("cardItemRenderer")
            if isinstance(renderer, dict):
                found.append(renderer)
            for key, child in value.items():
                if key != "cardItemRenderer":
                    walk(child)
        elif isinstance(value, list):
            for child in value:
                walk(child)

    walk(node)
    return found


def _labeled_texts(node):
    found = []
    if isinstance(node, dict):
        renderer = node.get("cardItemTextRenderer")
        if isinstance(renderer, dict):
            text = renderer.get("text") or {}
            if isinstance(text, dict):
                runs = "".join(run.get("text", "") for run in text.get("runs") or [])
                text = runs or text.get("simpleText") or ""
            if isinstance(text, str) and text.strip():
                found.append((renderer.get("style") or "", text.strip()))
        for child in node.values():
            found.extend(_labeled_texts(child))
    elif isinstance(node, list):
        for child in node:
            found.extend(_labeled_texts(child))
    return found


def _member_cache_path():
    return config.DATA_DIR / "cache" / "youtube-memberships.json"


def _read_member_cache():
    path = _member_cache_path()
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if time.time() - data.get("fetched_at", 0) > _MEMBER_TTL:
        return None
    return set(data.get("labels") or [])


def _write_member_cache(labels):
    path = _member_cache_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {"fetched_at": time.time(), "labels": sorted(labels)}
    path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")


def _fetch_member_channels():
    from yt_dlp.cookies import extract_cookies_from_browser

    browser, _, profile = config.YOUTUBE_COOKIES_BROWSER.partition(":")
    jar = extract_cookies_from_browser(browser, profile or None)
    cookies = {cookie.name: cookie.value for cookie in jar if "youtube" in (cookie.domain or "")}
    if "SAPISID" not in cookies:
        raise RuntimeError("登录 cookie 里没有 SAPISID")
    with http_client(PLATFORM) as client:
        page = client.get("https://www.youtube.com/paid_memberships", cookies=cookies)
        page.raise_for_status()
        html = page.text
        api_key = re.search(r'"INNERTUBE_API_KEY":"([^"]+)"', html)
        version = re.search(r'"INNERTUBE_CLIENT_VERSION":"([^"]+)"', html)
        if not api_key or not version:
            raise RuntimeError("会员页面没有接口参数")
        stamp = str(int(time.time()))
        digest = hashlib.sha1(f"{stamp} {cookies['SAPISID']} https://www.youtube.com".encode()).hexdigest()
        response = client.post(
            "https://www.youtube.com/youtubei/v1/browse",
            params={"key": api_key.group(1)},
            headers={
                "Authorization": f"SAPISIDHASH {stamp}_{digest}",
                "X-Origin": "https://www.youtube.com",
                "Origin": "https://www.youtube.com",
            },
            cookies=cookies,
            json={
                "context": {"client": {"clientName": "WEB", "clientVersion": version.group(1), "hl": "zh-CN"}},
                "browseId": "FEmemberships_and_purchases",
            },
        )
        response.raise_for_status()
    return member_labels(response.json())


def _uploads_feed(channel_id, exclude_shorts):
    """UULF is YouTube's long-form uploads playlist. The channel feed mixes Shorts in, and their links
    are ordinary watch URLs, so a later "/shorts/" check does not catch them."""
    if exclude_shorts and channel_id.startswith("UC"):
        return f"https://www.youtube.com/feeds/videos.xml?playlist_id=UULF{channel_id[2:]}"
    return f"https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}"


def channel_recent(channel_id, members=True, exclude_shorts=False):
    with http_client(PLATFORM) as client:
        response = client.get(_uploads_feed(channel_id, exclude_shorts))
        response.raise_for_status()
    feed = feedparser.parse(response.content)
    out = []
    for entry in feed.entries:
        vid = entry.get("yt_videoid")
        if not vid:
            continue
        link = entry.get("link") or ""
        out.append({
            "native_id": vid, "title": entry.get("title"), "author": entry.get("author"),
            "url": f"https://www.youtube.com/watch?v={vid}",
            "published": entry.get("published"), "date_approx": False, "duration": None,
            "thumbnail": thumbnail(vid),
            "format": "short" if "/shorts/" in link else "video",
            "description": (entry.get("media_description") or entry.get("summary") or "").strip(),
        })
    # The RSS feed leaves out members-only uploads. Only look for them on channels this account belongs to.
    if members:
        seen = {e["native_id"] for e in out}
        for tab in ("videos", "streams"):
            out += [e for e in channel_tab(channel_id, tab, 30) if e["members_only"] and e["native_id"] not in seen]
    if exclude_shorts:
        out = [entry for entry in out if entry.get("format") != "short"]
    return out
