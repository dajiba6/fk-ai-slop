"""Follow-up research articles that outside agents write about part of an item.

Agents only supply restricted Markdown; the site checks it and renders every derived article the same way."""
import base64
import binascii
import hashlib
import os
import re
import shutil
import time

from fkslop import charts, config, db, favorites, hooks, indexer, store
from fkslop.platforms import feeds
from fkslop.summary import MAX_ENTITIES, MAX_TOPICS, TOPICS

SOURCE_ID = "derived"
SOURCE = {"id": SOURCE_ID, "name": "延伸调查", "platform": "article"}
GUIDE = config.ROOT / "skills" / "fk-derived-article" / "SKILL.md"

TITLE_MAX = 60
SUBTITLE_MAX = 120
BODY_MIN, BODY_MAX = 300, 60_000
TABLE_COLUMNS = 6
UPLOAD_LIMIT = 20

_IMAGE = re.compile(r'!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)')
_LINK = re.compile(r"(?<!!)\[([^\]]*)\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
_TAG = re.compile(r"</?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]*)?/?>")
_TABLE_RULE = re.compile(r"^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$")
_LOCAL = re.compile(r"/img/[^/\s)]+/([0-9a-f]{16}\.(?:jpg|png|gif|webp|avif))")


def is_derived(meta):
    return bool(meta) and meta.get("source_id") == SOURCE_ID


def guide():
    return GUIDE.read_text(encoding="utf-8") if GUIDE.is_file() else "（没有找到格式说明）"


def _decode(image):
    data = image.get("data") or ""
    if data.startswith("data:"):
        data = data.split(",", 1)[-1]
    try:
        return base64.b64decode(data, validate=True)
    except (binascii.Error, ValueError):
        return None


def _check_uploads(images, errors):
    """name -> (bytes, extension) for every upload that decodes to a supported raster image."""
    out = {}
    if len(images) > UPLOAD_LIMIT:
        errors.append(f"上传图片最多 {UPLOAD_LIMIT} 张，现在有 {len(images)} 张")
    for image in images[:UPLOAD_LIMIT]:
        name = str(image.get("name") or "").strip()
        if not name:
            errors.append("上传的图片要有 name，正文里用 ![说明](upload:name) 引用")
            continue
        data = _decode(image)
        if not data:
            errors.append(f"图片 {name}：data 不是有效的 base64")
            continue
        if len(data) > feeds._IMAGE_BYTES:
            errors.append(f"图片 {name}：超过 15 MB")
            continue
        ext = feeds._image_ext(data, None)
        if not ext:
            errors.append(f"图片 {name}：只支持 PNG、JPEG、WebP、GIF、AVIF")
            continue
        out[name] = (data, ext)
    return out


def _check_body(body, parent, uploads, errors):
    video = parent.get("kind") == "video"
    duration = parent.get("duration")
    lines = body.splitlines()
    if not BODY_MIN <= len(body) <= BODY_MAX:
        errors.append(f"正文长度要在 {BODY_MIN} 到 {BODY_MAX} 字之间，现在是 {len(body)}")
    if not any(line.startswith("## ") for line in lines):
        errors.append("正文至少要有一个二级标题（## ）分节")
    fences, inside = charts.blocks(lines)
    if len(fences) > charts.CHART_LIMIT:
        errors.append(f"图表和图示最多 {charts.CHART_LIMIT} 个，现在是 {len(fences)} 个")
    diagrams = []
    for number, info, source, closed in fences:
        where = f"第 {number} 行"
        if info not in ("vis", "mermaid") or lines[number - 1].rstrip() != f"```{info}":
            errors.append(f"{where}：不支持代码块；只有顶格写的 ```vis 图表块和 ```mermaid 图示块可以用")
        elif not closed:
            errors.append(f"{where}：{'图表' if info == 'vis' else '图示'}块没有用 ``` 结束")
        elif info == "vis":
            errors.extend(f"{where}的图表：{problem}" for problem in charts.check(source))
        else:
            problems = charts.check_mermaid(source)
            errors.extend(f"{where}的图示：{problem}" for problem in problems)
            if not problems:
                diagrams.append((where, source))
    for (where, _), problem in zip(diagrams, charts.mermaid_syntax([source for _, source in diagrams])):
        if problem:
            errors.append(f"{where}的图示画不出来：{problem}")
    for number, line in enumerate(lines, 1):
        if number in inside:
            continue
        where = f"第 {number} 行"
        stripped = line.lstrip()
        if re.match(r"#\s", stripped):
            errors.append(f"{where}：不要用一级标题，文章标题放在 title 字段")
        elif re.match(r"#{4,}\s", stripped):
            errors.append(f"{where}：只能用二级（## ）和三级（### ）标题")
        if _TAG.search(line):
            errors.append(f"{where}：不能写 HTML 标签，只用 Markdown")
        for alt, src in _IMAGE.findall(line):
            if not alt.strip():
                errors.append(f"{where}：图片要写说明，![这里写说明](...)")
            if src.startswith("upload:"):
                if src[len("upload:"):] not in uploads:
                    errors.append(f"{where}：{src} 没有在 images 里上传")
            elif not src.startswith(("https://", "http://")):
                errors.append(f"{where}：图片地址只能是 http(s) 链接或 upload:文件名")
        for text, href in _LINK.findall(line):
            if not text.strip():
                errors.append(f"{where}：链接要有文字")
            moment = re.fullmatch(r"#t=(\d+)", href)
            if moment:
                if not video:
                    errors.append(f"{where}：原内容不是视频，不能用 #t= 时间点")
                elif duration and int(moment.group(1)) > duration + 5:
                    errors.append(f"{where}：时间点 {href} 超出了视频长度 {duration} 秒")
            elif href.startswith("/p/"):
                if store_item(href[3:].split("#")[0]) is None:
                    errors.append(f"{where}：站内链接 {href} 指向的条目不存在")
            elif not href.startswith(("https://", "http://")):
                errors.append(f"{where}：链接只能是 http(s)、#t=秒数 或 /p/条目id")
        if _TABLE_RULE.match(line):
            columns = len([cell for cell in line.strip().strip("|").split("|")])
            if columns > TABLE_COLUMNS:
                errors.append(f"{where}：表格最多 {TABLE_COLUMNS} 列，现在是 {columns} 列")
            if number < 2 or "|" not in lines[number - 2]:
                errors.append(f"{where}：表格分隔行上面要有表头")


def store_item(iid):
    try:
        meta, _ = store.read_item(iid)
    except (KeyError, ValueError):
        return None
    return meta


def check(parent_id, title, subtitle, body, start=None, end=None, images=None, topics=None, entities=None,
          id=None):
    """Errors block publishing; warnings are worth reading but do not."""
    errors, warnings = [], []
    parent = store_item(parent_id or "")
    if parent is None:
        errors.append(f"原内容 {parent_id} 不存在")
        parent = {}
    elif is_derived(parent):
        errors.append("原内容本身是延伸调查，请挂到它的原内容上")
    if id is not None:
        existing = store_item(id)
        if not is_derived(existing):
            errors.append(f"{id} 不是延伸调查，不能更新")
        elif existing.get("derived_from") != parent_id:
            errors.append(f"{id} 挂在 {existing.get('derived_from')} 下，不能改挂到别的原内容")
    title = (title or "").strip()
    if not title or len(title) > TITLE_MAX:
        errors.append(f"title 必填，最多 {TITLE_MAX} 字")
    subtitle = (subtitle or "").strip()
    if not subtitle or len(subtitle) > SUBTITLE_MAX:
        errors.append(f"subtitle 是一句话结论，必填，最多 {SUBTITLE_MAX} 字")
    if (start is None) != (end is None):
        errors.append("start 和 end 要同时给，或者都不给")
    elif start is not None:
        if parent and parent.get("kind") != "video":
            errors.append("原内容不是视频，不能指定时间段")
        elif not 0 <= start < end:
            errors.append("时间段要满足 0 ≤ start < end（单位秒）")
        elif parent.get("duration") and end > parent["duration"] + 5:
            errors.append(f"end 超出了视频长度 {parent['duration']} 秒")
    unknown = [topic for topic in topics or [] if topic not in TOPICS]
    if unknown:
        errors.append(f"topics 只能从这份列表里选：{'、'.join(TOPICS)}；不认识：{'、'.join(unknown)}")
    if len(topics or []) > MAX_TOPICS:
        errors.append(f"topics 最多 {MAX_TOPICS} 个")
    if len(entities or []) > MAX_ENTITIES or any(len(e) > 40 for e in entities or []):
        errors.append(f"entities 最多 {MAX_ENTITIES} 个，每个不超过 40 字")
    uploads = _check_uploads(images or [], errors)
    _check_body(body or "", parent, uploads, errors)
    unused = set(uploads) - {src[len("upload:"):] for _, src in _IMAGE.findall(body or "") if src.startswith("upload:")}
    if unused:
        warnings.append(f"这些上传的图片正文里没有用到：{'、'.join(sorted(unused))}")
    return {"ok": not errors, "errors": errors, "warnings": warnings}


def _save_uploads(iid, body, uploads):
    folder = store.item_dir(iid) / "images"
    folder.mkdir(parents=True, exist_ok=True)
    names = {}
    for name, (data, ext) in uploads.items():
        file = f"{hashlib.sha1(data).hexdigest()[:16]}.{ext}"
        target = folder / file
        if not target.is_file():
            temporary = target.with_suffix(target.suffix + ".part")
            temporary.write_bytes(data)
            os.replace(temporary, target)
        names[name] = f"/img/{iid}/{file}"

    def swap(match):
        alt, src = match.group(1), match.group(2)
        return f"![{alt}]({names[src[7:]]})" if src.startswith("upload:") else match.group(0)

    return _IMAGE.sub(swap, body)


def _cover(iid, body):
    """The first local image doubles as the feed thumbnail."""
    thumb = store.thumb_path(iid)
    match = _LOCAL.search(body)
    if not match:
        thumb.unlink(missing_ok=True)
        return
    shutil.copyfile(store.item_dir(iid) / "images" / match.group(1), thumb)


def _prune_images(iid, body):
    folder = store.item_dir(iid) / "images"
    if not folder.is_dir():
        return
    used = set(_LOCAL.findall(body))
    for path in folder.iterdir():
        if path.name not in used:
            path.unlink()


def publish(parent_id, title, subtitle, body, start=None, end=None, images=None, topics=None, entities=None,
            id=None, agent=None):
    result = check(parent_id, title, subtitle, body, start, end, images, topics, entities, id)
    if not result["ok"]:
        return result
    uploads = _check_uploads(images or [], [])
    existing = store_item(id) if id else None
    iid = id or store.item_id("article", hashlib.sha1(f"derived:{parent_id}:{time.time_ns()}".encode()).hexdigest()[:12])
    body = _save_uploads(iid, body.strip(), uploads)
    body = feeds.localize_images(iid, body, None)
    remote = [src for _, src in _IMAGE.findall(body) if not src.startswith("/img/")]
    if remote:
        result["warnings"].append(f"{len(remote)} 张图片下载失败，仍然引用原地址：{'、'.join(remote[:3])}")
    _prune_images(iid, body)
    _cover(iid, body)
    now = store.now_iso()
    url = f"{config.PUBLIC_URL.rstrip('/')}/p/{iid}" if config.PUBLIC_URL else f"/p/{iid}"
    meta = {
        "id": iid, "platform": "article", "kind": "article", "native_id": iid.split("-", 1)[1],
        "source_id": SOURCE_ID, "title": title.strip(), "subtitle": subtitle.strip(), "author": None,
        "url": url, "published": (existing or {}).get("published") or now, "date_approx": False,
        "transcript": "n/a", "body_status": "ok", "added_at": (existing or {}).get("added_at") or now,
        "updated_at": now, "derived_from": parent_id,
        "range": {"start": int(start), "end": int(end)} if start is not None else None,
        "topics": list(topics or []), "entities": list(entities or []), "agent": agent or None,
    }
    store.write_item(meta, body)
    indexer.index_item(iid)
    favorites.refresh(iid)
    hooks.emit("body", iid)
    return {**result, "id": iid, "url": url}


def delete(iid):
    meta = store_item(iid)
    if not is_derived(meta):
        raise ValueError("只能删除延伸调查")
    shot = hooks.capture(iid, "delete") if hooks.matching("delete") else None
    shutil.rmtree(store.item_dir(iid), ignore_errors=True)
    db.delete_item(iid)
    favorites.refresh(iid)
    return hooks.emit("delete", iid, snapshot=shot) if shot else []


def children(parent_id):
    """Derived articles attached to an item, in the order their time ranges appear."""
    ids = [row[0] for row in db.connect().execute("SELECT id FROM items WHERE source_id=?", (SOURCE_ID,))]
    out = []
    for iid in ids:
        meta = store_item(iid)
        if not meta or meta.get("derived_from") != parent_id:
            continue
        span = meta.get("range") or {}
        out.append({"id": iid, "title": meta.get("title"), "subtitle": meta.get("subtitle"),
                    "start": span.get("start"), "end": span.get("end"), "published": meta.get("published"),
                    "has_thumb": store.thumb_path(iid).is_file()})
    return sorted(out, key=lambda d: (d["start"] is not None, d["start"] or 0, d["published"] or ""))


def parent_of(meta):
    if not is_derived(meta):
        return None
    parent = store_item(meta.get("derived_from") or "")
    if parent is None:
        return None
    span = meta.get("range") or {}
    return {"id": parent["id"], "title": parent.get("title"), "kind": parent.get("kind"),
            "platform": parent.get("platform"), "duration": parent.get("duration"),
            "has_thumb": store.thumb_path(parent["id"]).is_file(),
            "start": span.get("start"), "end": span.get("end")}
