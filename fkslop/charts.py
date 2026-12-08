"""Checks for the charts a derived article may embed as ```vis blocks of JSON, and its ```mermaid diagrams.

The browser draws charts with Bklit UI and diagrams with Pele, both in the site palette, so only data, labels
and structure are accepted here."""
import json
import logging
import math
import re
import subprocess

from fkslop import config

log = logging.getLogger(__name__)

CHART_LIMIT = 12
SOURCE_MAX = 20_000
ITEMS_MAX = 400
TITLE_MAX = 40
PIE_SLICES = 5
GROUPS_MAX = 5
SANKEY_NODES = 30
_TIME = re.compile(r"\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?")

TYPES = ("line", "area", "column", "bar", "pie", "radar", "dual-axes", "funnel", "sankey")
_ROWS = {
    "line": ("time", "value"), "area": ("time", "value"), "column": ("category", "value"),
    "bar": ("category", "value"), "pie": ("category", "value"), "radar": ("name", "value"),
    "funnel": ("category", "value"), "sankey": ("source", "target", "value"),
}
_NUMERIC = {"value"}


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _label(value):
    return isinstance(value, (str, int, float)) and not isinstance(value, bool) and str(value).strip() != ""


def _rows(kind, data, errors):
    """True when every row has the fields this chart plots."""
    if not isinstance(data, list) or not data:
        errors.append("data 要是非空数组")
        return False
    if len(data) > ITEMS_MAX:
        errors.append(f"data 最多 {ITEMS_MAX} 项，图表只放读者需要看到的数")
        return False
    for n, row in enumerate(data, 1):
        if not isinstance(row, dict):
            errors.append(f"data 第 {n} 项要是对象")
            return False
        for field in _ROWS[kind]:
            value = row.get(field)
            if field in _NUMERIC and not _number(value):
                errors.append(f"data 第 {n} 项的 {field} 要是数字（不要写成 \"35%\"、\"1,200\" 这样的字符串）")
                return False
            if field not in _NUMERIC and not _label(value):
                errors.append(f"data 第 {n} 项缺少 {field}")
                return False
        if "group" in row and not _label(row["group"]):
            errors.append(f"data 第 {n} 项的 group 要是非空字符串")
            return False
    return True


def check(source):
    """Problems with one ```vis block's text, each a short sentence for the agent; empty when it renders."""
    if len(source) > SOURCE_MAX:
        return [f"图表配置太长（超过 {SOURCE_MAX} 字符），请精简数据"]
    try:
        config = json.loads(source)
    except json.JSONDecodeError as exc:
        return [f"不是合法的 JSON（{exc.msg}，第 {exc.lineno} 行）；图表块里只写一个 JSON 对象"]
    if not isinstance(config, dict):
        return ["图表块里要是一个 JSON 对象"]
    kind = config.get("type")
    if kind not in TYPES:
        return [f"type 只能是：{'、'.join(TYPES)}；现在是 {kind!r}"]
    errors = []
    for key in ("theme", "style"):
        if key in config:
            errors.append(f"不要写 {key}，图表统一使用站点配色")
    title = config.get("title")
    if not isinstance(title, str) or not title.strip() or len(title) > TITLE_MAX:
        errors.append(f"title 必填，写清楚图表说明什么和单位，最多 {TITLE_MAX} 字")

    if kind == "dual-axes":
        categories = config.get("categories")
        series = config.get("series")
        if not (isinstance(categories, list) and categories and all(_label(c) for c in categories)):
            errors.append("dual-axes 要有 categories（时间数组，例如 [\"2024\", \"2025\"]）")
        elif not all(_time(c) for c in categories) or len(set(categories)) != len(categories):
            errors.append(f"dual-axes 的 categories 要是不重复的时间：{_TIME_HINT}")
        elif len(categories) > ITEMS_MAX:
            errors.append(f"categories 最多 {ITEMS_MAX} 项")
        elif not (isinstance(series, list) and 1 < len(series) <= 3):
            errors.append("dual-axes 的 series 要有 2 到 3 组")
        else:
            for n, line in enumerate(series, 1):
                values = line.get("data") if isinstance(line, dict) else None
                if not isinstance(line, dict) or line.get("type") not in ("line", "column"):
                    errors.append(f"series 第 {n} 组的 type 要是 line 或 column")
                elif not (isinstance(values, list) and len(values) == len(categories) and all(_number(v) for v in values)):
                    errors.append(f"series 第 {n} 组的 data 要是和 categories 等长的数字数组")
                elif not (isinstance(line.get("axisYTitle"), str) and line["axisYTitle"].strip()):
                    errors.append(f"series 第 {n} 组要写 axisYTitle（指标名和单位），它会显示在图例里")
        return errors

    data = config.get("data")
    if not _rows(kind, data, errors):
        return errors
    groups = {row["group"] for row in data if "group" in row}
    if len(groups) > GROUPS_MAX:
        errors.append(f"group 最多 {GROUPS_MAX} 组，现在是 {len(groups)} 组")
    if groups and any("group" not in row for row in data):
        errors.append("有一项带了 group，其他项也都要带 group")
    if kind in ("column", "bar"):
        if config.get("group") and config.get("stack"):
            errors.append("group 和 stack 只能选一个")
        elif groups and not (config.get("group") or config.get("stack")):
            errors.append("数据里有 group 时要设置 \"group\": true（并排）或 \"stack\": true（堆叠）")
    if kind == "pie":
        if len(data) > PIE_SLICES:
            errors.append(f"饼图最多 {PIE_SLICES} 类，类别多时用 bar")
        if any(row["value"] < 0 for row in data):
            errors.append("饼图的 value 不能是负数")
        radius = config.get("innerRadius")
        if radius is not None and not (_number(radius) and 0 <= radius < 1):
            errors.append("innerRadius 要是 0 到 1 之间的数，例如 0.6")
    if kind in ("line", "area"):
        bad = next((row["time"] for row in data if not _time(row["time"])), None)
        if bad is not None:
            errors.append(f"time 要是时间：{_TIME_HINT}；现在有 {bad!r}")
        elif len({(row.get("group"), row["time"]) for row in data}) != len(data):
            errors.append("同一组里同一个 time 只能出现一次")
    if kind == "radar":
        maximum = config.get("max", 100)
        if not (_number(maximum) and maximum > 0):
            errors.append("max 要是正数，表示满分，例如 10")
        elif any(not 0 <= row["value"] <= maximum for row in data):
            errors.append(f"雷达图的 value 要在 0 到 max（{maximum}）之间")
        if len({row["name"] for row in data}) < 3:
            errors.append("雷达图至少要有 3 个维度（name）")
    if kind == "funnel":
        if not 2 <= len(data) <= 8:
            errors.append("漏斗图要有 2 到 8 个阶段")
        if any(row["value"] < 0 for row in data):
            errors.append("漏斗图的 value 不能是负数")
    if kind == "sankey":
        errors.extend(_sankey(data))
    return errors


def _time(value):
    return isinstance(value, str) and _TIME.fullmatch(value) is not None


_TIME_HINT = "\"2025\"、\"2025-03\" 或 \"2025-03-08\""


def _sankey(data):
    edges = {}
    for row in data:
        source, target = str(row["source"]), str(row["target"])
        if source == target:
            return [f"桑基图的 source 和 target 不能相同（{source}）"]
        if row["value"] <= 0:
            return ["桑基图的 value 要大于 0"]
        edges.setdefault(source, set()).add(target)
    nodes = set(edges) | {t for targets in edges.values() for t in targets}
    if len(nodes) > SANKEY_NODES:
        return [f"桑基图最多 {SANKEY_NODES} 个节点，现在是 {len(nodes)} 个"]
    state = {}

    def cyclic(node):
        state[node] = 1
        for nxt in edges.get(node, ()):
            if state.get(nxt) == 1 or (nxt not in state and cyclic(nxt)):
                return True
        state[node] = 2
        return False

    if any(node not in state and cyclic(node) for node in nodes):
        return ["桑基图的流向不能成环（A → B → A），只能从左往右流"]
    return []


MERMAID_MAX = 6000
MERMAID_TYPES = {
    "flowchart": "flowchart", "graph": "flowchart", "sequenceDiagram": "sequenceDiagram",
    "stateDiagram-v2": "stateDiagram-v2", "stateDiagram": "stateDiagram-v2", "mindmap": "mindmap",
    "timeline": "timeline", "quadrantChart": "quadrantChart",
}
_STYLING = re.compile(r"^\s*(style|classDef|linkStyle|click|class)\s", re.M)
_CHECKER = config.ROOT / "frontend" / "scripts" / "check-mermaid.mjs"


def mermaid_title(source):
    """The title in a ```mermaid block's `---` frontmatter, or None."""
    head, _ = _frontmatter(source)
    return head.get("title") if head else None


def _frontmatter(source):
    """({key: value} from a leading `---` block or None when there is none or it is malformed, the rest)."""
    lines = source.split("\n")
    if not lines or lines[0].strip() != "---":
        return None, source
    for end, line in enumerate(lines[1:], 1):
        if line.strip() == "---":
            head = {}
            for entry in lines[1:end]:
                key, colon, value = entry.partition(":")
                if not colon:
                    return None, source
                head[key.strip()] = value.strip().strip("\"'")
            return head, "\n".join(lines[end + 1:])
    return None, source


def check_mermaid(source):
    """Problems a ```mermaid block has before it reaches Pele; empty when it can be parsed."""
    if len(source) > MERMAID_MAX:
        return [f"图示太长（超过 {MERMAID_MAX} 字符），拆成几张或精简节点"]
    errors = []
    head, body = _frontmatter(source)
    title = head.get("title") if head else None
    if not title or len(title) > TITLE_MAX:
        errors.append(f"图示开头要写 ---、title: 标题、--- 三行，标题最多 {TITLE_MAX} 字")
    elif set(head) != {"title"}:
        errors.append("frontmatter 里只写 title，不写 config、theme 等配置")
    first = next((line.strip() for line in body.split("\n") if line.strip() and not line.strip().startswith("%%")), "")
    kind = first.split()[0] if first else ""
    if kind not in MERMAID_TYPES:
        errors.append(f"图示类型只能是：{'、'.join(dict.fromkeys(MERMAID_TYPES.values()))}；现在是 {kind or '空'}")
    if "%%{" in source:
        errors.append("不要写 %%{init} 指令，图示统一使用站点配色")
    match = _STYLING.search(body)
    if match:
        errors.append(f"不要写 {match.group(1)} 语句，颜色和链接由网站统一")
    return errors


def mermaid_syntax(sources):
    """Pele's parse error (or None) for each source; None for all when Node or Pele isn't installed."""
    if not sources:
        return []
    try:
        done = subprocess.run(["node", str(_CHECKER)], input=json.dumps(sources), capture_output=True,
                              text=True, timeout=20, cwd=_CHECKER.parent)
        results = json.loads(done.stdout) if done.returncode == 0 else done.stderr.strip()[-300:]
    except (OSError, subprocess.TimeoutExpired, ValueError) as exc:
        results = repr(exc)
    if isinstance(results, list) and len(results) == len(sources):
        return results
    log.warning("skipped mermaid syntax check: %s", results)
    return [None] * len(sources)


def blocks(lines):
    """(opening line number, info string, text, closed) for every fenced block, plus the line numbers they cover."""
    found, covered, opened = [], set(), None
    for number, line in enumerate(lines, 1):
        stripped = line.strip()
        if opened is None:
            if stripped.startswith(("```", "~~~")):
                opened = (number, stripped[3:].strip(), [])
                covered.add(number)
        elif stripped in ("```", "~~~"):
            covered.add(number)
            found.append((opened[0], opened[1], "\n".join(opened[2]), True))
            opened = None
        else:
            covered.add(number)
            opened[2].append(line)
    if opened is not None:
        found.append((opened[0], opened[1], "\n".join(opened[2]), False))
    return found, covered
