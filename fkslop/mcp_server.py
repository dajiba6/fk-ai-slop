from typing import Literal, TypedDict

from mcp.server.mcpserver import MCPServer

from fkslop import derived
from fkslop import search as retrieval
from fkslop import store

INSTRUCTIONS = """用户自建媒体站的资料库：只收录用户指定来源（YouTube 频道、B 站 UP 主、小红书博主、RSS 文章、播客）的视频与播客逐字稿和文章。
小红书笔记只收标题、简介和链接；视频笔记只有手动提取过才有逐字稿。播客单集带节目简介，只有打开或总结过的才有逐字稿。
逐字稿来自平台字幕或本地语音识别，可能有识别错误；summary 是 AI 生成的，不是作者原话。
用户收藏的条目是其精选内容，search / list_items 传 favorites_only=true 可只查收藏；用户标记为没用的条目不会出现在结果里。
引用时给出标题、作者、日期和返回的 url（视频链接已带时间点）。
唯一能写入的是「延伸调查」：用户让你针对某个条目（或视频里的一段）深入调查并发到站上时，先调用 derived_article_guide
读格式要求，写好后用 check_derived_article 检查，没有错误再用 publish_derived_article 发布。其他内容只读。"""


class UploadImage(TypedDict):
    name: str
    data: str

server = MCPServer(name="fk-ai-slop", instructions=INSTRUCTIONS)


def _favorites():
    return set(store.load_state().get("favorite") or [])


def _useless():
    return set(store.load_state().get("useless") or [])


@server.tool()
def search(query: str | None = None, author: str | None = None, source: str | None = None,
           platform: Literal["youtube", "bilibili", "xiaohongshu", "article", "podcast"] | None = None, title: str | None = None,
           date_from: str | None = None, date_to: str | None = None,
           mode: Literal["semantic", "keyword"] = "semantic", top_k: int = 10,
           favorites_only: bool = False) -> list[dict]:
    """检索资料库。

    query 为空时按元数据列出条目（按日期倒序）。mode=semantic 做向量语义检索；mode=keyword 匹配标题和原文
    （3 字以上走全文索引）。author / source / title 为子串匹配（source 也可填来源 ID），date_from / date_to
    形如 2026-01 或 2026-01-31。每个条目最多返回 2 个片段，top_k 最大 50。favorites_only=true 只查用户收藏的条目。
    返回的 item_id + chunk 可交给 get_item(around_chunk=...) 读取上下文。
    """
    return retrieval.search(query, author, source, platform, title, date_from, date_to, mode, top_k,
                            item_ids=_favorites() if favorites_only else None, exclude_ids=_useless())


@server.tool()
def list_items(source: str | None = None, author: str | None = None,
               platform: Literal["youtube", "bilibili", "xiaohongshu", "article", "podcast"] | None = None, title: str | None = None,
               date_from: str | None = None, date_to: str | None = None,
               limit: int = 20, offset: int = 0, favorites_only: bool = False) -> list[dict]:
    """按元数据列出条目，按发布日期倒序。transcript 字段表示逐字稿状态（ok 才有可读正文）。
    favorites_only=true 只列用户收藏的条目。"""
    rows = retrieval.list_items(author=author, source=source, platform=platform, title=title,
                                date_from=date_from, date_to=date_to, limit=min(limit, 200), offset=offset,
                                only_ids=_favorites() if favorites_only else None, exclude_ids=_useless())
    keep = ("id", "title", "author", "platform", "source_id", "url", "published", "duration", "transcript")
    return [{k: row[k] for k in keep} for row in rows]


@server.tool()
def list_sources() -> list[dict]:
    """列出所有订阅来源（含已删除来源，其内容仍可检索）。"""
    return [{k: s.get(k) for k in ("id", "platform", "name", "url", "removed", "last_polled")}
            for s in store.list_sources()]


@server.tool()
def get_item(id: str, part: Literal["summary", "transcript", "full"] = "summary",
             around_chunk: int | None = None, offset_chunk: int = 0, limit_chunks: int = 12) -> dict:
    """读取一个条目。

    part=summary 返回元数据和 AI 总结；part=transcript 按切块分页返回逐字稿（带起始秒数和带时间点的链接，
    用 next_offset_chunk 翻页）；part=full 对文章返回全文 Markdown，对视频等同 transcript。
    around_chunk 指定时返回该切块前后各 2 块。
    """
    info = retrieval.get_item(id, part, around_chunk, 2, offset_chunk, min(limit_chunks, 40))
    if "error" not in info:
        info["derived"] = [{k: d[k] for k in ("id", "title", "subtitle", "start", "end")}
                           for d in derived.children(id)]
    return info


@server.tool()
def derived_article_guide() -> str:
    """延伸调查文章的格式要求、结构模板和发布流程。写之前必须先读。"""
    return derived.guide()


@server.tool()
def check_derived_article(parent_id: str, title: str, subtitle: str, body: str,
                          start: int | None = None, end: int | None = None,
                          images: list[UploadImage] | None = None,
                          topics: list[str] | None = None, entities: list[str] | None = None,
                          id: str | None = None) -> dict:
    """只检查、不保存。返回 ok、errors（必须改）和 warnings（建议看）。参数含义同 publish_derived_article。"""
    return derived.check(parent_id, title, subtitle, body, start, end, list(images or []), topics, entities, id)


@server.tool()
def publish_derived_article(parent_id: str, title: str, subtitle: str, body: str,
                            start: int | None = None, end: int | None = None,
                            images: list[UploadImage] | None = None,
                            topics: list[str] | None = None, entities: list[str] | None = None,
                            id: str | None = None, agent: str | None = None) -> dict:
    """发布一篇延伸调查，挂在原内容下面，并出现在首页。

    parent_id 是原内容的条目 id；start / end 是调查对应的视频时间段（秒），整期内容或文章不填。
    subtitle 是一句话结论。body 是受限 Markdown（见 derived_article_guide），数据图写成 ```vis 的 JSON 图表块，流程图、结构图等写成 ```mermaid 图示块。
    images 用于上传本地截图等图片：[{name, data(base64)}]，正文里写 ![说明](upload:name)。
    id 传已发布的延伸调查 id 表示更新它。agent 写你自己的名字。
    有错误时不保存，返回 errors；成功返回 id 和 url。
    """
    return derived.publish(parent_id, title, subtitle, body, start, end, list(images or []), topics, entities,
                           id, agent)


def main():
    server.run("stdio")


if __name__ == "__main__":
    main()
