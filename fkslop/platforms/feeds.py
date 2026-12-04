"""RSS / Atom feeds and web articles. A feed whose entries carry audio enclosures is a podcast."""
import hashlib
import html as html_lib
import logging
import os
import re
import urllib.parse
from datetime import datetime, timezone

import feedparser
import trafilatura

from fkslop.platforms import apple
from fkslop.platforms.net import http_client

log = logging.getLogger("fkslop")


def _get_feed(url):
    with http_client() as client:
        response = client.get(url)
        response.raise_for_status()
    return feedparser.parse(response.content), response


def _stamp(entry):
    stamp = entry.get("published_parsed") or entry.get("updated_parsed")
    return datetime(*stamp[:6], tzinfo=timezone.utc).isoformat() if stamp else None


def _audio_url(entry):
    for link in entry.get("links") or []:
        if link.get("rel") == "enclosure" and (link.get("type") or "").startswith("audio/") and link.get("href"):
            return link["href"]
    return None


def resolve(url):
    parsed = apple.parse_url(url)
    if parsed:
        return _resolve_apple(*parsed)
    return _resolve_feed(url)


def _resolve_feed(url):
    feed, response = _get_feed(url)
    if not feed.entries and not feed.feed.get("title"):
        discovered = re.search(r'<link[^>]+type="application/(?:rss|atom)\+xml"[^>]+href="([^"]+)"', response.text)
        if discovered:
            return resolve(urllib.parse.urljoin(str(response.url), discovered.group(1)))
        raise RuntimeError("这个链接不是 RSS/Atom，也没有找到 feed 地址")
    digest = hashlib.sha1(url.encode()).hexdigest()[:10]
    name = feed.feed.get("title") or url
    if any(_audio_url(e) for e in feed.entries[:10]):
        return {"id": f"pod-{digest}", "platform": "podcast", "url": url, "name": name,
                "site": feed.feed.get("link")}
    return {"id": f"rss-{digest}", "platform": "rss", "url": url, "name": name, "site": feed.feed.get("link")}


def _resolve_apple(collection_id, country):
    """Prefer the feed Apple registered. When that feed is blocked, poll the lookup API instead."""
    show, _, country = apple.fetch(collection_id, country)
    feed_url = show.get("feedUrl")
    source = None
    if feed_url:
        try:
            source = _resolve_feed(feed_url)
        except Exception as exc:
            log.info("apple podcast %s feed unavailable (%s), using lookup", collection_id, exc)
            source = None
    if source and source["platform"] == "podcast":
        source["apple_id"] = str(collection_id)
        source["country"] = country
        return source
    return {
        "id": f"pod-{hashlib.sha1(f'apple:{collection_id}'.encode()).hexdigest()[:10]}",
        "platform": "podcast", "url": apple.canonical(collection_id, country),
        "name": show.get("collectionName") or show.get("trackName") or str(collection_id),
        "site": show.get("collectionViewUrl"), "apple_id": str(collection_id), "country": country,
    }


def poll(source, backfill):
    if source["platform"] != "podcast":
        return article_entries(source["url"])
    apple_id = source.get("apple_id")
    if apple_id and apple.parse_url(source.get("url") or ""):
        return apple.episodes(apple_id, source.get("country"))
    try:
        return podcast_entries(source["url"])
    except Exception as exc:
        if not apple_id:
            raise
        log.info("podcast feed %s failed (%s), using Apple lookup", source["id"], exc)
        return apple.episodes(apple_id, source.get("country"))


def html_text(html):
    text = re.sub(r"(?i)<br\s*/?>", "\n", html or "")
    text = re.sub(r"(?i)</(p|div|li|h\d)>", "\n\n", text)
    text = html_lib.unescape(re.sub(r"<[^>]+>", "", text))
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def duration(value):
    """itunes:duration is seconds, MM:SS or HH:MM:SS."""
    parts = [int(p) for p in str(value or "").split(":") if p.strip().isdigit()]
    if not parts:
        return None
    seconds = 0
    for part in parts:
        seconds = seconds * 60 + part
    return seconds


def podcast_entries(url):
    feed, _ = _get_feed(url)
    show = feed.feed.get("title")
    cover = (feed.feed.get("image") or {}).get("href")
    out = []
    for entry in feed.entries:
        audio = _audio_url(entry)
        if not audio:
            continue
        html = max([entry.get("summary") or ""] + [c.get("value") or "" for c in entry.get("content") or []], key=len)
        out.append({
            "native_id": hashlib.sha1((entry.get("id") or audio).encode()).hexdigest()[:12],
            "url": entry.get("link") or audio, "audio_url": audio, "title": entry.get("title"),
            "author": entry.get("author") or show, "published": _stamp(entry),
            "duration": duration(entry.get("itunes_duration")), "description": html_text(html),
            "thumbnail": (entry.get("image") or {}).get("href") or cover,
        })
    return out


def article_entries(url):
    feed, _ = _get_feed(url)
    out = []
    for entry in feed.entries:
        link = entry.get("link")
        if not link:
            continue
        html = ""
        if entry.get("content"):
            html = max((c.get("value") or "" for c in entry.content), key=len)
        image = None
        for media in (entry.get("media_content") or []) + (entry.get("media_thumbnail") or []):
            if media.get("url"):
                image = media["url"]
                break
        out.append({
            "url": link, "title": entry.get("title"), "author": entry.get("author") or feed.feed.get("title"),
            "published": _stamp(entry), "html": html, "summary": entry.get("summary") or "", "thumbnail": image,
        })
    return out


def article_from_html(html, url):
    body = trafilatura.extract(html, url=url, output_format="markdown", include_links=True,
                               include_images=True, include_tables=True, favor_recall=True)
    meta = trafilatura.extract_metadata(html, default_url=url)
    return body or "", meta


_MD_IMAGE = re.compile(r'!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)')
_IMAGE_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif"}
_IMAGE_BYTES = 15 * 1024 * 1024
_IMAGE_LIMIT = 40


def _image_ext(data, content_type):
    declared = _IMAGE_TYPES.get((content_type or "").split(";")[0].strip().lower())
    sniffed = None
    if data.startswith(b"\xff\xd8"):
        sniffed = "jpg"
    elif data.startswith(b"\x89PNG\r\n\x1a\n"):
        sniffed = "png"
    elif data.startswith((b"GIF87a", b"GIF89a")):
        sniffed = "gif"
    elif data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        sniffed = "webp"
    elif b"ftypavif" in data[:32] or b"ftypavis" in data[:32]:
        sniffed = "avif"
    if declared and sniffed and declared != sniffed:
        return None
    return declared or sniffed


def _save_image(folder, url, referer):
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or "").lower()
    if parsed.scheme not in ("http", "https") or host in {"localhost", "127.0.0.1", "::1"}:
        return None
    try:
        with http_client() as client:
            response = client.get(url, headers={"Referer": referer} if referer else None, timeout=60)
            response.raise_for_status()
    except Exception as exc:
        log.info("article image skipped %s: %s", url, exc)
        return None
    data = response.content
    if not data or len(data) > _IMAGE_BYTES:
        return None
    ext = _image_ext(data, response.headers.get("content-type"))
    if not ext:
        return None
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{hashlib.sha1(url.encode()).hexdigest()[:16]}.{ext}"
    target = folder / name
    temporary = target.with_suffix(target.suffix + ".part")
    temporary.write_bytes(data)
    os.replace(temporary, target)
    return name


def localize_images(iid, body, page_url):
    """Download markdown images next to the article and point the body at those files."""
    if not body or "![" not in body:
        return body
    from fkslop import store
    folder = store.item_dir(iid) / "images"
    saved, count = {}, 0

    def replace(match):
        nonlocal count
        alt, raw = match.group(1), match.group(2)
        if raw.startswith("/img/"):
            return match.group(0)
        absolute = urllib.parse.urljoin(page_url or "", raw)
        if absolute in saved:
            return f"![{alt}]({saved[absolute]})"
        if count >= _IMAGE_LIMIT:
            return match.group(0)
        name = _save_image(folder, absolute, page_url)
        if not name:
            return match.group(0)
        count += 1
        public = f"/img/{iid}/{name}"
        saved[absolute] = public
        return f"![{alt}]({public})"

    return _MD_IMAGE.sub(replace, body)


def fetch_article(url):
    with http_client() as client:
        response = client.get(url)
        response.raise_for_status()
    body, meta = article_from_html(response.text, str(response.url))
    return {
        "body": body,
        "title": meta.title if meta else None,
        "author": meta.author if meta else None,
        "published": (meta.date + "T00:00:00+00:00") if meta and meta.date else None,
        "thumbnail": meta.image if meta else None,
        "site": meta.sitename if meta else None,
    }
