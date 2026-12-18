"""JSON API for the React frontend, plus thumbnails, /mcp and the built SPA."""
import contextlib
import hashlib
import hmac
import html
import logging
import re
from collections import Counter
from datetime import date, datetime, timezone

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, field_validator

from fkslop import chunking, config, db, derived, favorites, hooks, pipeline, store, worker
from fkslop import search as retrieval
from fkslop.mcp_server import server as mcp_server
from fkslop.summary import TOPICS
from fkslop.web import pdf, wechat

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("fkslop")

DIST = config.ROOT / "frontend" / "dist"
PAGE_SIZE = 25
COOKIE = "fk_admin"

mcp_app = mcp_server.streamable_http_app(streamable_http_path="/", stateless_http=True, json_response=True,
                                         host="0.0.0.0")


@contextlib.asynccontextmanager
async def lifespan(_app):
    db.connect()
    worker.start()
    async with mcp_server.session_manager.run():
        yield
    worker.stop()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


class McpAuth:
    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            headers = dict(scope.get("headers") or [])
            given = headers.get(b"authorization", b"").decode()
            if not config.ADMIN_KEY or not hmac.compare_digest(given, f"Bearer {config.ADMIN_KEY}"):
                await JSONResponse({"error": "unauthorized"}, status_code=401)(scope, receive, send)
                return
        await self.inner(scope, receive, send)


app.mount("/mcp", McpAuth(mcp_app))


# ---------- helpers ----------

def admin_token():
    return hmac.new(config.ADMIN_KEY.encode(), b"fk-admin", hashlib.sha256).hexdigest()


def is_admin(request):
    return bool(config.ADMIN_KEY) and hmac.compare_digest(request.cookies.get(COOKIE, ""), admin_token())


def require_admin(request):
    if not is_admin(request):
        raise HTTPException(status_code=403, detail="需要管理密钥")


def public_base(request):
    return config.PUBLIC_URL or str(request.base_url).rstrip("/")


def public_source(source):
    data = {k: source.get(k) for k in ("id", "platform", "name", "url", "removed", "last_polled", "tracked")}
    if source.get("platform") == "youtube":
        data["exclude_shorts"] = bool(source.get("exclude_shorts"))
    return data


def reading_state(request):
    """Read / watch-later / favorite / useless lists are private: visitors who are not logged in see none."""
    if not is_admin(request):
        return set(), set(), set(), set()
    state = store.load_state()
    return tuple(set(state.get(flag) or []) for flag in ("read", "later", "favorite", "useless"))


def item_site(iid):
    """Website name kept on the article. The feed index does not store it."""
    meta, _ = store.read_item(iid)
    return (meta or {}).get("site") or ""


def source_label(source, row):
    """Subscribed source, then author, then the article's site, then a manual submission."""
    return (source or {}).get("name") or row["author"] or item_site(row["id"]) or "手动投递"


def sources_by_id():
    """Subscriptions plus the built-in source that derived articles belong to."""
    return {derived.SOURCE_ID: derived.SOURCE, **{s["id"]: s for s in store.load_sources()}}


def feed_items(rows, request):
    read, later, favorite, _ = reading_state(request)
    sources = sources_by_id()
    tags = db.tags_for([row["id"] for row in rows])
    out = []
    for row in rows:
        source = sources.get(row["source_id"])
        out.append({
            "id": row["id"], "kind": row["kind"], "platform": row["platform"], "title": row["title"],
            "author": row["author"], "source_id": row["source_id"],
            "source_name": source_label(source, row),
            "published": row["published"], "date_approx": bool(row["date_approx"]), "duration": row["duration"],
            "excerpt": row["description"], "has_thumb": bool(row["has_thumb"]),
            "has_summary": bool(row["has_summary"]), "transcript": row["transcript"],
            "read": row["id"] in read, "later": row["id"] in later, "favorite": row["id"] in favorite,
            "topics": (tags.get(row["id"]) or {}).get("topics", []),
        })
    return out


def page(rows, request):
    return {"items": feed_items(rows[:PAGE_SIZE], request), "has_more": len(rows) > PAGE_SIZE}


def paragraphs(cues, chapters):
    """Group cues into ~60-second paragraphs, breaking at chapter starts."""
    starts = sorted((c.get("start_time") or 0, c.get("title")) for c in chapters or [])
    out, current, chapter_index = [], None, 0
    for cue in cues:
        heading = None
        while chapter_index < len(starts) and cue["start"] >= starts[chapter_index][0]:
            heading = starts[chapter_index][1]
            chapter_index += 1
        elapsed = cue["start"] - current["start"] if current else 0
        if heading or current is None or elapsed >= 90 or \
                (elapsed >= 60 and current["texts"][-1][-1:] in ".?!。？！"):
            current = {"start": cue["start"], "texts": [], "heading": heading}
            out.append(current)
        current["texts"].append(cue["text"])
    for paragraph in out:
        paragraph["text"] = chunking.join_cues(paragraph.pop("texts"))
    return out


def summary_job(iid):
    row = db.connect().execute(
        "SELECT status, error FROM jobs WHERE kind='summary' AND target=? ORDER BY id DESC LIMIT 1", (iid,)
    ).fetchone()
    return dict(row) if row else None


# ---------- reading ----------

@app.get("/api/site")
def site():
    return {"name": config.SITE_NAME, "public_url": config.PUBLIC_URL,
            "features": {"summary": config.LLM_ENABLED, "asr": config.ASR_ENABLED, "wechat": wechat.enabled()}}


@app.get("/api/wechat/sign")
def wechat_sign(request: Request, url: str):
    if not wechat.enabled():
        raise HTTPException(404, "没有配置微信公众号")
    if not url.startswith(public_base(request) + "/"):
        raise HTTPException(400, "只能签本站的地址")
    try:
        return wechat.sign(url)
    except Exception as exc:
        log.warning("wechat sign failed: %s", exc)
        raise HTTPException(502, f"微信签名失败：{str(exc)[:200]}")


@app.get("/api/feed")
def feed(request: Request, tab: str = "all", source: str = "", kind: str = "", shuffle: str = "", topic: str = "",
         page_no: int = 1):
    if tab in ("later", "unread", "favorite", "useless"):
        require_admin(request)
    read, later, favorite, useless = reading_state(request)
    source_ids = [s for s in source.split(",") if s]
    rows = retrieval.list_items(
        source_ids=source_ids, kind=kind or None, shuffle=shuffle or None, topic=topic or None,
        limit=PAGE_SIZE + 1, offset=(page_no - 1) * PAGE_SIZE,
        include_removed=bool(source_ids),
        only_ids={"later": later, "favorite": favorite, "useless": useless}.get(tab),
        exclude_ids=(read | useless if tab == "unread" else useless) if tab in ("all", "unread") else None)
    return page(rows, request)


@app.get("/api/tags")
def tagged_items(request: Request):
    """Every tagged item with its topics and entities, newest first, for the tag graph.
    Derived articles bring their parent along even when it has no tags, so the graph can join the two."""
    conn = db.connect()
    ids = {row[0] for row in conn.execute("SELECT DISTINCT item_id FROM item_tags")}
    parents = {}
    for (iid,) in conn.execute("SELECT id FROM items WHERE source_id=?", (derived.SOURCE_ID,)):
        parent = (derived.store_item(iid) or {}).get("derived_from")
        if parent:
            parents[iid] = parent
    ids |= set(parents) | set(parents.values())
    rows = sorted(retrieval.items_by_ids(list(ids)).values(), key=lambda row: row["published_ts"] or 0, reverse=True)
    tags = db.tags_for([row["id"] for row in rows])
    items = feed_items(rows, request)
    for item in items:
        item["entities"] = (tags.get(item["id"]) or {}).get("entities", [])
        item["derived_from"] = parents.get(item["id"])
    return {"topics": list(TOPICS), "items": items}


@app.get("/api/sources")
def sources():
    return [public_source(s) for s in store.list_sources()]


@app.get("/api/sources/{source_id}")
def source_detail(source_id: str):
    source = store.get_source(source_id) or (derived.SOURCE if source_id == derived.SOURCE_ID else None)
    if source is None and source_id != "manual":
        raise HTTPException(404, "没有这个来源")
    source = source or {"id": "manual", "name": "手动投递", "platform": "manual"}
    return {**public_source(source), "total": retrieval.count_items(source=source_id)}


def _history_hit(row, source_name, needle, text_ids):
    if row["id"] in text_ids:
        return True
    blob = " ".join(part for part in (row.get("title"), row.get("author"), row.get("description"), source_name) if part)
    return needle.casefold() in blob.casefold()


@app.get("/api/history")
def viewing_history(request: Request, q: str = "", page_no: int = 1):
    require_admin(request)
    entries = store.history()
    needle = q.strip()
    rows = retrieval.items_by_ids([entry["id"] for entry in entries])
    sources = sources_by_id()
    text_ids = retrieval.item_ids_with_text(list(rows), needle) if needle else set()
    matched = []
    for entry in entries:
        row = rows.get(entry["id"])
        if row is None:
            continue
        source_name = source_label(sources.get(row["source_id"]), row)
        if needle and not _history_hit(row, source_name, needle, text_ids):
            continue
        matched.append((row, entry["at"]))
    start = max(page_no - 1, 0) * PAGE_SIZE
    window = matched[start:start + PAGE_SIZE + 1]
    items = feed_items([row for row, _at in window[:PAGE_SIZE]], request)
    for item, (_row, viewed_at) in zip(items, window[:PAGE_SIZE]):
        item["viewed_at"] = viewed_at
    return {"items": items, "has_more": len(window) > PAGE_SIZE, "total": len(matched)}


@app.get("/api/admin/watch-stats")
def watch_stats(request: Request):
    """Viewing history as (time, source) pairs; the browser groups them by local day."""
    require_admin(request)
    entries = store.history()
    rows = retrieval.items_by_ids([entry["id"] for entry in entries])
    names = {source["id"]: source.get("name") or source["id"] for source in store.load_sources()}
    names["manual"] = "手动投递"
    names[derived.SOURCE_ID] = derived.SOURCE["name"]
    views = [{"at": entry["at"], "source": rows[entry["id"]]["source_id"]}
             for entry in entries if entry["id"] in rows and entry["at"]]
    used = {view["source"] for view in views}
    return {"views": views, "sources": {sid: names.get(sid, sid) for sid in used}}


@app.post("/api/history/{iid}")
def record_view(request: Request, iid: str):
    require_admin(request)
    if store.read_item(iid)[0] is None:
        raise HTTPException(404, "没有这个条目")
    store.remember_view(iid)
    return {"ok": True}


@app.get("/api/archive")
def archive(request: Request, source: str = "", platform: str = "", month: str = "", page_no: int = 1):
    rows = retrieval.list_items(source=source or None, platform=platform or None, date_from=month or None,
                                date_to=month or None, limit=PAGE_SIZE + 1, offset=(page_no - 1) * PAGE_SIZE)
    months = [r[0] for r in db.connect().execute(
        "SELECT DISTINCT substr(published,1,7) m FROM items WHERE published != '' ORDER BY m DESC")]
    return {**page(rows, request), "months": months}


@app.get("/api/items/{iid}")
def item_detail(request: Request, iid: str):
    meta, body = store.read_item(iid)
    if meta is None:
        raise HTTPException(404, "没有这个条目")
    read, later, favorite, useless = reading_state(request)
    if is_admin(request) and iid not in useless:
        pipeline.demand(iid)
        meta, body = store.read_item(iid)
    summary = store.read_summary(iid)
    job = summary_job(iid)
    if is_admin(request) and (summary is not None or (job and job["status"] == "failed")):
        store.watch_summary(iid, False)
    subtitle = (meta.get("subtitle") or "").strip()
    if summary and subtitle and summary.startswith(subtitle):
        summary = summary[len(subtitle):].strip()
    source = store.get_source(meta.get("source_id") or "") or (derived.SOURCE if derived.is_derived(meta) else None)
    return {
        "item": {k: meta.get(k) for k in (
            "id", "kind", "platform", "native_id", "title", "subtitle", "author", "site", "url", "published",
            "date_approx", "duration", "transcript", "transcript_method", "transcript_note", "body_status",
            "source_id", "audio_url")} | {"has_thumb": store.thumb_path(iid).is_file()},
        "topics": meta.get("topics") or [],
        "entities": meta.get("entities") or [],
        "source": public_source(source) if source else None,
        "body": body if meta.get("kind") == "article" or meta.get("platform") in ("xiaohongshu", "podcast") else "",
        "paragraphs": paragraphs(store.read_transcript(iid), meta.get("chapters")),
        "summary": summary,
        "summary_job": job,
        "derived": derived.children(iid),
        "derived_from": derived.parent_of(meta),
        "read": iid in read,
        "later": iid in later,
        "favorite": iid in favorite,
        "useless": iid in useless,
    }


@app.get("/api/items/{iid}/status")
def item_status(iid: str):
    meta, _ = store.read_item(iid)
    if meta is None:
        raise HTTPException(404)
    job = summary_job(iid)
    return {"transcript": meta.get("transcript"), "body_status": meta.get("body_status"),
            "summary": store.read_summary(iid) is not None, "summary_job": job["status"] if job else None}


@app.get("/api/items/{iid}/pdf")
def item_pdf(request: Request, iid: str):
    meta, _ = store.read_item(iid)
    if meta is None:
        raise HTTPException(404, "没有这个条目")
    index = DIST / "index.html"
    if not index.is_file():
        raise HTTPException(503, "前端还没构建")
    try:
        path = pdf.render(iid, index, public_base(request))
    except Exception as exc:
        log.exception("pdf failed for %s", iid)
        raise HTTPException(502, f"生成 PDF 失败：{str(exc)[:200]}")
    name = re.sub(r'[\\/:*?"<>|\s]+', "_", meta.get("title") or "")[:60] or iid
    return FileResponse(path, media_type="application/pdf", filename=f"{name}.pdf",
                        headers={"Cache-Control": "no-cache"})


class Flag(BaseModel):
    on: bool


@app.post("/api/items/{iid}/flags/{flag}")
def set_flag(request: Request, iid: str, flag: str, payload: Flag):
    require_admin(request)
    if flag not in ("read", "later", "favorite", "useless"):
        raise HTTPException(400)
    def is_on(name):
        return iid in set(store.load_state().get(name) or [])

    changed = []

    def turn(name, on):
        if is_on(name) == on:
            return
        store.set_flag(iid, name, on)
        changed.append((name, on))

    turn(flag, payload.on)
    if flag == "favorite" and payload.on:
        turn("useless", False)
    if flag == "useless" and payload.on:
        turn("favorite", False)
        turn("later", False)
        store.watch_summary(iid, False)
        pipeline.shelve(iid)
    if flag in ("favorite", "useless"):
        favorites.refresh(iid)
    fired = []
    for name, on in changed:
        for hook_name in hooks.emit(name, iid, on=on):
            if hook_name not in fired:
                fired.append(hook_name)
    return {"on": payload.on, "hooks": fired}


@app.post("/api/items/{iid}/transcribe")
def transcribe(request: Request, iid: str):
    require_admin(request)
    meta, _ = store.read_item(iid)
    if meta is None or meta.get("kind") != "video":
        raise HTTPException(404)
    pipeline.request_transcript(meta)
    return {"ok": True}


@app.post("/api/items/{iid}/summarize")
def summarize(request: Request, iid: str):
    require_admin(request)
    if store.read_item(iid)[0] is None:
        raise HTTPException(404)
    pipeline.request_summary(iid)
    store.watch_summary(iid, True)
    return {"ok": True}


TRANSCRIBING = ("pending", "asr_queued", "asr_running")


@app.get("/api/summaries")
def summary_tasks(request: Request):
    """The summary dock: queued / transcribing / summarizing / done / failed, oldest request first."""
    if not is_admin(request):
        return []
    out = []
    for iid in store.load_state().get("summary_watch") or []:
        meta, _ = store.read_item(iid)
        if meta is None:
            continue
        job = summary_job(iid)
        error = None
        if store.read_summary(iid) is not None:
            status = "done"
        elif job and job["status"] == "failed":
            status, error = "failed", job["error"]
        elif meta.get("kind") == "video" and meta.get("transcript") in TRANSCRIBING:
            status = "transcribing"
        elif job and job["status"] == "running":
            status = "summarizing"
        else:
            status = "queued"
        out.append({"id": iid, "title": meta.get("title"), "has_thumb": store.thumb_path(iid).is_file(),
                    "status": status, "error": error})
    return out


@app.delete("/api/summaries/{iid}")
def dismiss_summary(request: Request, iid: str):
    require_admin(request)
    store.watch_summary(iid, False)
    return {"ok": True}


@app.get("/api/search")
def search(request: Request, q: str, mode: str = "semantic"):
    if not q.strip():
        return []
    try:
        return retrieval.search(q.strip(), mode=mode, top_k=30, exclude_ids=reading_state(request)[3])
    except Exception as exc:
        log.exception("search failed")
        raise HTTPException(502, f"搜索失败：{str(exc)[:200]}")


@app.get("/thumb/{iid}")
def thumb(iid: str):
    path = store.thumb_path(iid)
    if not path.is_file():
        raise HTTPException(404)
    return FileResponse(path, headers={"Cache-Control": "public, max-age=604800"})


_ARTICLE_IMAGE = re.compile(r"[0-9a-f]{16}\.(jpg|png|gif|webp|avif)")
_ARTICLE_IMAGE_TYPE = {"jpg": "image/jpeg", "png": "image/png", "gif": "image/gif", "webp": "image/webp",
                       "avif": "image/avif"}


@app.get("/img/{iid}/{name}")
def article_image(iid: str, name: str):
    if not _ARTICLE_IMAGE.fullmatch(name):
        raise HTTPException(404)
    try:
        folder = (store.item_dir(iid) / "images").resolve()
    except ValueError:
        raise HTTPException(404)
    path = (folder / name).resolve()
    if not path.is_relative_to(folder) or not path.is_file():
        raise HTTPException(404)
    return FileResponse(path, media_type=_ARTICLE_IMAGE_TYPE[path.suffix[1:]],
                        headers={"Cache-Control": "public, max-age=604800"})


# ---------- admin ----------

class Key(BaseModel):
    key: str


class Url(BaseModel):
    url: str


class Since(BaseModel):
    since: str = ""

    @field_validator("since")
    @classmethod
    def iso_date(cls, value):
        if value:
            date.fromisoformat(value)
        return value


class NewSource(Url, Since):
    since: str | None = None
    exclude_shorts: bool = False


class ExcludeShorts(BaseModel):
    exclude_shorts: bool


@app.get("/api/admin/me")
def admin_me(request: Request):
    return {"admin": is_admin(request), "configured": bool(config.ADMIN_KEY)}


@app.post("/api/admin/login")
def admin_login(payload: Key):
    if not config.ADMIN_KEY or not hmac.compare_digest(payload.key, config.ADMIN_KEY):
        raise HTTPException(401, "密钥不对")
    response = JSONResponse({"admin": True})
    response.set_cookie(COOKIE, admin_token(), max_age=30 * 86400, httponly=True, samesite="lax")
    return response


@app.post("/api/admin/logout")
def admin_logout():
    response = JSONResponse({"admin": False})
    response.delete_cookie(COOKIE)
    return response


def recent_failures(conn):
    """Latest failed jobs, named by the post title or the source, not the raw id."""
    rows = conn.execute(
        "SELECT kind, target, error, updated_at FROM jobs WHERE status='failed' "
        "ORDER BY updated_at DESC LIMIT 15"
    ).fetchall()
    targets = [row["target"] for row in rows]
    titles = {}
    if targets:
        marks = ",".join("?" * len(targets))
        titles = {row["id"]: (row["title"] or "").strip()
                  for row in conn.execute(f"SELECT id, title FROM items WHERE id IN ({marks})", targets)}
    source_names = {source["id"]: source.get("name") or source["id"] for source in store.load_sources()}
    out = []
    for row in rows:
        target = row["target"]
        if target in titles:
            name, href = titles[target] or target, f"/p/{target}"
        elif target in source_names:
            name, href = source_names[target], f"/s/{target}"
        else:
            name, href = target, None
        stamp = row["updated_at"]
        updated = datetime.fromtimestamp(stamp, timezone.utc).isoformat() if stamp else None
        out.append({"kind": row["kind"], "target": target, "name": name, "href": href,
                    "error": row["error"], "updated_at": updated})
    return out


@app.get("/api/admin/overview")
def admin_overview(request: Request):
    require_admin(request)
    conn = db.connect()
    counts = {r["source_id"]: r["n"] for r in conn.execute(
        "SELECT source_id, COUNT(*) n FROM items GROUP BY source_id")}
    transcripts = {r["source_id"]: r["n"] for r in conn.execute(
        "SELECT source_id, COUNT(*) n FROM items WHERE transcript='ok' GROUP BY source_id")}
    embedded = conn.execute("SELECT COALESCE(SUM(embedded), 0), COUNT(*) FROM chunks").fetchone()
    useless = Counter(row["source_id"] for row in retrieval.items_by_ids(
        store.load_state().get("useless") or []).values())
    polling = {row["target"] for row in conn.execute(
        "SELECT target FROM jobs WHERE kind='poll' AND status IN ('queued', 'running')")}
    return {
        "sources": [{**public_source(s), "last_error": s.get("last_error"), "since": s.get("since"),
                     "items": counts.get(s["id"], 0),
                     "transcripts": transcripts.get(s["id"], 0), "useless": useless.get(s["id"], 0),
                     "polling": s["id"] in polling}
                    for s in store.list_sources()],
        "jobs": [dict(r) for r in db.job_stats()],
        "failures": recent_failures(conn),
        "embedded": {"done": embedded[0], "total": embedded[1]},
    }


@app.post("/api/admin/sources")
def admin_add_source(request: Request, payload: NewSource):
    require_admin(request)
    try:
        return public_source(pipeline.add_source(payload.url, payload.since, payload.exclude_shorts))
    except Exception as exc:
        raise HTTPException(400, f"添加失败：{str(exc)[:200]}")


@app.post("/api/admin/sources/{source_id}/exclude-shorts")
def admin_exclude_shorts(request: Request, source_id: str, payload: ExcludeShorts):
    require_admin(request)
    source = store.get_source(source_id)
    if source is None:
        raise HTTPException(404)
    if source.get("platform") != "youtube":
        raise HTTPException(400, "只有 YouTube 频道可以跳过 Shorts")
    changed = bool(source.get("exclude_shorts")) != payload.exclude_shorts
    store.update_source(source_id, exclude_shorts=payload.exclude_shorts)
    if changed and not source.get("removed") and source.get("tracked", True):
        db.enqueue("poll", source_id, priority=pipeline.PRIO_SOURCE)
    return {"ok": True}


@app.post("/api/admin/sources/{source_id}/since")
def admin_set_since(request: Request, source_id: str, payload: Since):
    require_admin(request)
    if store.get_source(source_id) is None:
        raise HTTPException(404)
    pipeline.set_since(source_id, payload.since)
    return {"ok": True}


@app.post("/api/admin/sources/{source_id}/remove")
def admin_remove_source(request: Request, source_id: str):
    require_admin(request)
    pipeline.remove_source(source_id)
    return {"ok": True}


@app.post("/api/admin/sources/{source_id}/restore")
def admin_restore_source(request: Request, source_id: str):
    require_admin(request)
    store.update_source(source_id, removed=False)
    source = store.get_source(source_id)
    if source and source.get("tracked", True):
        db.enqueue("poll", source_id, priority=pipeline.PRIO_SOURCE)
    return {"ok": True}


@app.post("/api/admin/submit")
def admin_submit(request: Request, payload: Url):
    require_admin(request)
    try:
        result = pipeline.submit_url(payload.url)
    except Exception as exc:
        raise HTTPException(400, f"投递失败：{str(exc)[:200]}")
    if "source" in result:
        return {"source": public_source(result["source"])}
    return result


@app.delete("/api/derived/{iid}")
def admin_delete_derived(request: Request, iid: str):
    require_admin(request)
    try:
        fired = derived.delete(iid)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {"ok": True, "hooks": fired}


@app.post("/api/admin/poll")
def admin_poll(request: Request):
    require_admin(request)
    return {"queued": pipeline.poll_all()}


# ---------- SPA ----------

if (DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")


def item_head(iid, request):
    """<title> and link-preview tags for an item page, so shared links show the title, summary and cover."""
    try:
        meta, _ = store.read_item(iid)
    except (KeyError, ValueError):
        return None
    if not meta:
        return None
    base = public_base(request)
    title = html.escape(meta.get("title") or config.SITE_NAME)
    description = html.escape(" ".join((meta.get("subtitle") or meta.get("description") or "").split())[:200])
    tags = [f"<title>{title}</title>",
            f'<meta name="description" content="{description}" />',
            '<meta property="og:type" content="article" />',
            f'<meta property="og:site_name" content="{html.escape(config.SITE_NAME)}" />',
            f'<meta property="og:title" content="{title}" />',
            f'<meta property="og:description" content="{description}" />',
            f'<meta property="og:url" content="{base}/p/{html.escape(iid)}" />']
    if store.thumb_path(iid).is_file():
        tags += [f'<meta property="og:image" content="{base}/thumb/{html.escape(iid)}" />',
                 '<meta name="twitter:card" content="summary_large_image" />']
    return "\n    ".join(tags)


@app.get("/{path:path}", include_in_schema=False)
def spa(request: Request, path: str):
    if path.startswith("api/"):
        raise HTTPException(404)
    target = (DIST / path).resolve()
    if path and target.is_file() and DIST.resolve() in target.parents:
        return FileResponse(target)
    index = DIST / "index.html"
    if not index.is_file():
        return JSONResponse({"error": "前端还没构建：cd frontend && npm run build"}, status_code=503)
    match = re.fullmatch(r"p/([^/]+)", path)
    head = match and item_head(match[1], request)
    if not head:
        return FileResponse(index, headers={"Cache-Control": "no-cache"})
    page_html = re.sub(r"<title>.*?</title>", lambda _: head, index.read_text(encoding="utf-8"), count=1)
    return HTMLResponse(page_html, headers={"Cache-Control": "no-cache"})


def main():
    import uvicorn
    uvicorn.run(app, host=config.HOST, port=config.PORT, log_level="info")


if __name__ == "__main__":
    main()
