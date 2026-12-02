"""Apple Podcasts shows. Lookup returns the show plus at most 200 episodes.

episodeUrl is the audio (it may redirect). Playback and ASR use it like an RSS enclosure.
"""
import hashlib
import logging
import re
import urllib.parse

import httpx

from fkslop.platforms.net import http_client

log = logging.getLogger("fkslop")
LOOKUP = "https://itunes.apple.com/lookup"
_SHOW = re.compile(
    r"https?://(?:[\w.-]+\.)?(?:podcasts|itunes)\.apple\.com(?:/([A-Za-z]{2}))?/podcast/(?:.*?/)?id(\d+)",
    re.IGNORECASE)


def parse_url(url):
    """(collection id, country or None) for an Apple show page or lookup URL."""
    show = _SHOW.search(url.strip())
    if show:
        return show.group(2), (show.group(1) or "").lower() or None
    lookup = re.search(r"https?://itunes\.apple\.com/lookup\b([^#]*)", url.strip(), re.IGNORECASE)
    if not lookup:
        return None
    query = urllib.parse.parse_qs(lookup.group(1).lstrip("?"))
    ids = query.get("id") or []
    if not ids or not ids[0].isdigit():
        return None
    country = (query.get("country") or [None])[0]
    return ids[0], country.lower() if country else None


def canonical(collection_id, country):
    return f"https://podcasts.apple.com/{country or 'cn'}/podcast/id{collection_id}"


def fetch(collection_id, country):
    """Show dict, episode rows, and the storefront that answered."""
    tried = []
    for code in (country, "cn", "us"):
        code = (code or "").lower() or None
        if code in tried:
            continue
        tried.append(code)
        show, rows = _lookup(collection_id, code)
        if show:
            return show, rows, code or "us"
    raise RuntimeError("苹果播客里没有找到这个节目")


def episodes(collection_id, country):
    from fkslop.platforms.feeds import html_text

    show, rows, _ = fetch(collection_id, country)
    author = show.get("artistName") or show.get("collectionName")
    cover = _artwork(show)
    out = []
    for row in rows:
        audio = row.get("episodeUrl")
        if not audio:
            continue
        guid = row.get("episodeGuid") or str(row.get("trackId") or audio)
        out.append({
            "native_id": hashlib.sha1(str(guid).encode()).hexdigest()[:12],
            "url": row.get("trackViewUrl") or audio, "audio_url": audio,
            "title": row.get("trackName"), "author": author, "published": _published(row.get("releaseDate")),
            "duration": _duration(row.get("trackTimeMillis")),
            "description": html_text(row.get("description") or row.get("shortDescription") or ""),
            "thumbnail": _artwork(row) or cover,
        })
    total = show.get("trackCount")
    if isinstance(total, int) and len(out) < total:
        log.info("Apple lookup returned %s of %s episodes for %s", len(out), total, collection_id)
    return out


def _lookup(collection_id, country):
    params = {"id": collection_id, "entity": "podcastEpisode", "limit": 200}
    if country:
        params["country"] = country
    try:
        with http_client() as client:
            response = client.get(LOOKUP, params=params)
            response.raise_for_status()
        results = response.json().get("results") or []
    except (httpx.HTTPError, ValueError) as exc:
        raise RuntimeError(f"苹果播客接口请求失败：{exc}") from exc
    show = next((row for row in results if row.get("kind") == "podcast"), None)
    rows = [row for row in results if row.get("wrapperType") == "podcastEpisode"]
    return show, rows


def _artwork(row):
    for key in ("artworkUrl600", "artworkUrl160", "artworkUrl100", "artworkUrl60", "artworkUrl30"):
        url = row.get(key)
        if url:
            return re.sub(r"/\d+x\d+bb", "/600x600bb", url)
    return None


def _duration(millis):
    """Seconds. Apple fills in 60000 when it has no real length, which would show as 1:00."""
    if not isinstance(millis, (int, float)) or millis <= 0 or millis == 60000:
        return None
    return int(millis // 1000)


def _published(value):
    if not value:
        return None
    return value.replace("Z", "+00:00") if value.endswith("Z") else value
