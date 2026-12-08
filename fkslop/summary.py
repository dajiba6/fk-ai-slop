import json
import math
import re

from fkslop import config, store
from fkslop.platforms import net

TOPICS = ("AI 与工具", "数码与效率", "创业与公司", "投资与商业分析", "职场与管理", "育儿与家庭", "心理与情绪",
          "学习方法", "个人成长", "健康与运动", "产业与科技前沿", "文化与社会")
MAX_TOPICS, MAX_ENTITIES = 3, 5

PROMPT = f"""你是认真的有品位的资深编辑，为一个只给自己看的阅读站写中文总结。读者想读完总结就判断是否值得看原视频/原文，或者直接获得主要内容。

只依据给出的材料，不补充材料外的事实。保留具体的数字、名字、论证和例子，不写空泛评价。逐字稿可能有自动识别错误，按上下文理解。

输出 JSON：
{{
  "subtitle": "一句话说清这期讲了什么（中文，不超过 60 字）",
  "points": ["3 到 5 条要点，每条一句，重点是有认知的深度判断，而不是堆材料"],
  "sections": [{{"heading": "小标题", "start": 该段内容在视频中开始的秒数（整数；文章填 null）, "text": "一到三段正文"}}],
  "topics": ["1 到 {MAX_TOPICS} 个主题"],
  "entities": ["最多 {MAX_ENTITIES} 个专有名词"]
}}
sections 按材料顺序，覆盖全部主要内容一直到结尾，段数按材料开头的「分段」要求；有时长的内容各段覆盖的时长大致相近，不要把后半段压成一两段。
topics 只能从这份列表里原样选，按相关程度排序，只选内容主要在讲的：{"、".join(TOPICS)}。
entities 是内容重点讨论的人名、公司、产品或作品，用最常见的写法（英文名保留英文，如 OpenAI、Claude），不收泛泛的概念词和本期作者自己。"""

MAX_CHARS = 150_000


def _clock(seconds):
    seconds = int(seconds or 0)
    h, rem = divmod(seconds, 3600)
    m, s = divmod(rem, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"


def _section_range(seconds):
    """Roughly one section per 10 to 15 minutes, so long videos are not squeezed into ten."""
    minutes = (seconds or 0) / 60
    return max(4, int(minutes // 15)), max(10, math.ceil(minutes / 10))


def material(meta, body, cues):
    seconds = meta.get("duration") or (cues[-1]["end"] if cues else 0)
    low, high = _section_range(seconds)
    if cues:
        lines, mark = [], -60
        for cue in cues:
            if cue["start"] - mark >= 60:
                lines.append(f"\n[{int(cue['start'])}s]")
                mark = cue["start"]
            lines.append(cue["text"])
        text = " ".join(lines)
    else:
        text = body
    head = f"标题：{meta.get('title')}\n作者：{meta.get('author')}\n日期：{meta.get('published')}\n"
    if cues and seconds:
        head += f"时长：{_clock(seconds)}（{int(seconds)} 秒）\n"
    head += f"分段：{low} 到 {high} 段\n\n"
    return head + text[:MAX_CHARS]


def call_model(content):
    if not config.LLM_ENABLED:
        raise RuntimeError("没有配置大模型：设置 FK_LLM_BASE_URL 和 FK_LLM_MODEL")
    headers = {"Authorization": "Bearer " + config.LLM_API_KEY} if config.LLM_API_KEY else {}
    with net.http_client() as client:
        response = client.post(
            config.LLM_BASE_URL.rstrip("/") + "/chat/completions",
            headers=headers,
            json={"model": config.LLM_MODEL, "max_tokens": 8000, "response_format": {"type": "json_object"},
                  "messages": [{"role": "system", "content": PROMPT}, {"role": "user", "content": content}],
                  **config.LLM_EXTRA_BODY},
            timeout=300,
        )
        response.raise_for_status()
    raw = response.json()["choices"][0]["message"].get("content") or ""
    raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw.strip())
    return json.loads(raw)


def to_markdown(data):
    lines = [data.get("subtitle", "").strip(), ""]
    lines += [f"- {p.strip()}" for p in data.get("points") or []
              if isinstance(p, str) and len(p.strip()) > 4 and p.strip() not in ("subtitle", "points", "sections")]
    for section in data.get("sections") or []:
        heading = section.get("heading", "").strip()
        start = section.get("start")
        if isinstance(start, (int, float)):
            heading += f" [{_clock(start)}](#t={int(start)})"
        lines += ["", f"## {heading}", "", section.get("text", "").strip()]
    return "\n".join(lines).strip() + "\n"


def _unique(values, limit, allowed=None):
    out, seen = [], set()
    for value in values if isinstance(values, list) else []:
        text = value.strip() if isinstance(value, str) else ""
        if not text or len(text) > 40 or text.casefold() in seen or (allowed and text not in allowed):
            continue
        seen.add(text.casefold())
        out.append(text)
    return out[:limit]


def tags(data, author=None):
    """Topics outside the fixed list are dropped so the model cannot coin near-duplicates."""
    entities = [e for e in _unique(data.get("entities"), MAX_ENTITIES + 1)
                if not author or e.casefold() != author.casefold()]
    return _unique(data.get("topics"), MAX_TOPICS, TOPICS), entities[:MAX_ENTITIES]


def summarize(iid):
    meta, body = store.read_item(iid)
    cues = store.read_transcript(iid)
    if not cues and not body.strip():
        raise RuntimeError("没有逐字稿或正文，无法总结")
    data = call_model(material(meta, body, cues))
    topics, entities = tags(data, meta.get("author"))
    store.write_summary(iid, to_markdown(data))
    store.update_item(iid, subtitle=data.get("subtitle"), topics=topics, entities=entities)
