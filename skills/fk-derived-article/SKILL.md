---
name: fk-derived-article
description: fk ai slop 阅读站「延伸调查」的格式与发布：MCP 连接、字段、受限 Markdown 规则、图表和图示语法、检查与发布流程。用户说“延伸调查”“深挖这一段”“写个调查报告发到站上”时使用；正文怎么写见 fk-insight-article。
---

# 延伸调查

延伸调查是挂在原内容下面的一篇文章，网站负责排版。本文件只管格式和发布：正文的结构、配图、图标和写法按 fk-insight-article 来。

## 连接

站点的 MCP 服务叫 `fk-ai-slop`：

- 远程：`https://<站点域名>/mcp/`，请求头 `Authorization: Bearer <ADMIN_KEY>`
- 本机：`<仓库>/.venv/bin/fk mcp`（stdio）

## 流程

1. 确定原内容 id（站内链接 `/p/<id>` 的最后一段）和要调查的时间段。用户没说时间段，就先问。
2. `get_item(id, part="summary")`：看 AI 总结，以及 `derived` 里已经有的延伸调查，不要重复。
3. `get_item(id, part="transcript")`：读那一段逐字稿。每个切块带 `start` 秒数，用 `offset_chunk` 翻页。逐字稿是语音识别的，人名和数字可能识别错，按上下文判断，必要时去外部核对。
4. 按 fk-insight-article 的「资料怎么用」查外部资料，每条外部事实记下来源网址。
5. 按 fk-insight-article 写正文。`## 🎯 一屏看懂` 后面紧接原话一节，这一节用报告的语言，不附视频原文。再遵守下面的格式规则。
6. `check_derived_article`：把 `errors` 逐条改掉，直到 `ok` 为 `true`。`warnings` 也看一下。
7. `publish_derived_article`：把返回的 `url` 告诉用户。要修改已发布的文章，带上它的 `id` 再发一次。

## 字段

| 字段 | 要求 |
| --- | --- |
| `parent_id` | 原内容的条目 id |
| `start` / `end` | 调查对应的视频时间段，单位秒；调查整期视频或文章时都不填 |
| `title` | 不超过 60 字，写清这次调查回答的问题，不要照抄视频标题 |
| `subtitle` | 不超过 120 字，一句话结论 |
| `body` | 正文，受限 Markdown，见下文 |
| `topics` | 0 到 3 个，只能从站点的主题列表里原样选（检查不通过时会列出可选项） |
| `entities` | 最多 5 个，正文重点讨论的人名、公司、产品 |
| `images` | 本地图片（截图等）：`[{"name": "shot.png", "data": "<base64>"}]`；数据图不要传图片，用下文的图表块 |
| `agent` | 你的名字，例如 `Claude` |

## 格式规则

不满足这些规则，`check_derived_article` 会报错，文章发不出去：

- 标题只用 `##` 和 `###`。文章标题放在 `title` 字段，正文里不写 `#` 一级标题。
- 只写 Markdown：不写 HTML 标签。只允许两种代码块，都要顶格写：```` ```vis ```` 图表块和 ```` ```mermaid ```` 图示块，合计最多 12 个。
- 链接只能是三种：`http(s)://` 外部链接、`#t=秒数`（原视频的时间点，网站会变成可点击跳转）、`/p/<条目id>`（站内其他内容）。时间点的文字写成 `[mm:ss](#t=秒数)`，超过一小时写 `[h:mm:ss](#t=秒数)`。
- 图片必须写说明，`![说明](地址)`。说明会显示在图片下方。地址是 `http(s)://` 链接，或者 `upload:文件名`（对应 `images` 里上传的图片）。最多上传 20 张，每张不超过 15 MB，格式为 PNG、JPEG、WebP、GIF、AVIF。外部图片会下载到站内保存。正文里的第一张图会作为首页卡片的封面。
- 正文 300 到 60000 字。

## 图表

网站用 [Bklit UI 的图表组件](https://ui.bklit.com)在浏览器里画图，配色、字体统一跟随站点，PDF 和分享图里也会出现。你只给数据：在正文里放一个 ```` ```vis ```` 代码块，里面写一个严格 JSON 对象（不写注释、尾随逗号）。

````markdown
```vis
{
  "type": "column",
  "title": "各地区 2025 与 2026 年销售额（万元）",
  "data": [
    { "category": "华东", "value": 120, "group": "2025" },
    { "category": "华东", "value": 148, "group": "2026" },
    { "category": "华南", "value": 98, "group": "2025" },
    { "category": "华南", "value": 131, "group": "2026" }
  ],
  "group": true,
  "axisXTitle": "地区",
  "axisYTitle": "销售额（万元）"
}
```

数据来源：[某机构 2026 年报告](https://...)
````

### 按要回答的问题选图

| 问题 | `type` | `data` 结构 |
| --- | --- | --- |
| 随时间怎么变 | `line`，要看总量或累计用 `area` | `[{time, value, group?}]` |
| 分类之间比大小 | `column`，标签长或类别多用 `bar`（横向条形） | `[{category, value, group?}]` |
| 两个量纲不同的指标同看 | `dual-axes` | `categories` + `series`，见下 |
| 整体由哪些部分组成 | `pie`（最多 5 类） | `[{category, value}]` |
| 多个维度综合比较 | `radar`（至少 3 个维度） | `[{name, value, group?}]` |
| 一步步流失了多少 | `funnel`（2 到 8 个阶段，按顺序排列） | `[{category, value}]` |
| 从哪里流向哪里、各占多少 | `sankey` | `[{source, target, value}]` |

只有这 9 种；流程、结构、先后顺序用下文的「图示」，精确数字用表格。

### 配置规则

- `title` 必填，最多 40 字，说清楚图表回答什么、单位是什么。可选 `subtitle`。`line`、`area`、`column`、`bar` 写 `axisYTitle`（数值的含义和单位，显示在图上方；`bar` 显示在图下方），需要时写 `axisXTitle`。
- 不写 `theme`、`style`、颜色，外观由网站统一。
- 数值字段必须是有限数字：写 `35` 不写 `"35%"`，写 `1200` 不写 `"1,200"`。比例写成百分数的数字（`18` 表示 18%，不写 `0.18`），单位写进 `axisYTitle`，例如 `"利润率（%）"`。分类名写字符串，按要显示的顺序排列。
- `line`、`area` 的 `time` 和 `dual-axes` 的 `categories` 必须是时间字符串：`"2025"`、`"2025-03"` 或 `"2025-03-08"`，同一组里不重复。不是时间的横轴（比如地区、型号）用 `column`。
- 多组数据：每一项都带 `group`（组名会显示在图例里），最多 5 组。`column` / `bar` 还要设置 `"group": true`（并排）或 `"stack": true`（堆叠），只能选一个；`area` 多组累计用 `"stack": true`。
- `pie` 加 `"innerRadius": 0.6` 变成环图，`value` 不能是负数。
- `radar` 用 `"max"` 写满分（默认 100），每个 `value` 在 0 到 `max` 之间，例如 10 分制写 `"max": 10`。
- `funnel` 的 `value` 不能是负数，网站会自动标出每一步占第一步的百分比。
- `sankey`：节点名直接写在 `source`、`target` 里，最多 30 个节点；`value` 大于 0，流向不能成环（A → B → A），也不能自己流向自己。
- `dual-axes`：`"categories": ["2024", "2025"]`，`"series": [{"type": "column", "data": [10, 12], "axisYTitle": "营收（亿元）"}, {"type": "line", "data": [20, 30], "axisYTitle": "利润率（%）"}]`。2 到 3 组，第一组用左轴，其余用右轴；每组 `data` 和 `categories` 等长，`axisYTitle` 必填。
- 只画查到的数据，不编数、不补插值；口径不同的数不放在同一张图里。
- 图表块下面紧跟一行数据来源链接。

## 图示

流程、结构、交互顺序、层级这类没有数值的关系，用 ```` ```mermaid ```` 图示块画。网站用 [Pele](https://pele.run) 按 [Mermaid](https://mermaid.js.org) 语法渲染，配色、字体跟随站点；窄屏上会自动改成竖排，读者可以双击或双指放大。开头三行写标题：

````markdown
```mermaid
---
title: 一条视频从提交到上线经过哪些步骤
---
flowchart LR
  A[提交链接] --> B{来源是否支持}
  B -->|支持| C[下载并转文字]
  B -->|不支持| X[提示换来源]
  C --> D[AI 总结]
```
````

| 要讲清楚什么 | 第一行 |
| --- | --- |
| 步骤和判断分支（流程图） | `flowchart LR` 或 `flowchart TB` |
| 系统由哪些部分组成、怎么连接（结构图） | `flowchart TB`，用 `subgraph 名称 … end` 分组 |
| 几方之间谁先对谁做了什么（时序图） | `sequenceDiagram` |
| 一个东西会处在哪些状态、怎么切换 | `stateDiagram-v2` |
| 一个主题分成几类、每类有哪些点（思维导图） | `mindmap` |
| 按时间排的事件（时间线） | `timeline` |
| 按两个维度给事物分类（四象限） | `quadrantChart` |

规则：

- 只能用上面 7 种。`title` 必填，最多 40 字；frontmatter 里只写 `title`。
- 不写 `style`、`classDef`、`class`、`linkStyle`、`click` 和 `%%{init}`，颜色和链接由网站统一。
- 节点文字要短，一个节点不超过 12 个字左右，长解释写在正文里。一张图最好不超过 15 个节点，复杂的拆成几张。
- 节点文字里有括号、冒号、引号等符号时用双引号包起来：`A["对话产品（2023）"]`。
- `quadrantChart` 的点坐标在 0 到 1 之间，不要放在 0.9 以上的顶部，会挡住象限名。
- 发布前网站会用 Pele 检查语法，画不出来会返回出错的行号。
