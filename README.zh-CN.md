<p align="center">
  <img src="frontend/public/logo.png" width="96" alt="fk ai slop logo">
</p>

<h1 align="center">fk ai slop</h1>

<p align="center">
  <b>信息流里，只留你选的人。</b><br>
  一个自托管的阅读室，只收你真正想关注的创作者。
</p>

<p align="center">
  <img alt="Python 3.12+" src="https://img.shields.io/badge/python-3.12%2B-3776AB?logo=python&logoColor=white">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white">
  <img alt="SQLite FTS5 + sqlite-vec" src="https://img.shields.io/badge/SQLite-FTS5%20%2B%20vec-003B57?logo=sqlite&logoColor=white">
  <img alt="MCP server" src="https://img.shields.io/badge/MCP-ready-111111">
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-Apache--2.0-blue"></a>
</p>

<p align="center">
  <a href="README.md">English</a> · 简体中文
</p>

<p align="center">
  <img src="docs/images/home.png" alt="首页">
</p>

> YouTube、B 站、小红书、播客和博客汇成一个安静的信息流。每个视频都变成可搜索的文字，每条内容都有 AI 总结和标签，整个存档就是你自己硬盘上的普通文件。

## 为什么做这个

推荐流的目标是让你一直刷下去，推上来的东西里水货也越来越多。fk ai slop 反过来：

1. **人由你来挑。** 没有算法替你决定看什么。
2. **他们发的都收下来。** 视频和播客自动转成带时间戳的文字稿。
3. **几秒钟做决定。** 先看总结，再决定值不值得花一小时。

没有广告，没有互动数据。磁盘上的文件就是唯一的真实来源，平台没了，你的存档还在。

## 亮点

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>一个信息流，五个平台</h3>
      YouTube 频道、B 站 UP 主、小红书主页、播客，以及通过 RSS 订阅的博客和 Newsletter，按时间排成一条流。想翻翻旧内容时，可以一键随机排列。
    </td>
    <td width="33%" valign="top">
      <h3>所有内容都有文字稿</h3>
      优先用平台字幕（包括 B 站 AI 字幕），没有字幕时用本地 <a href="https://github.com/FunAudioLLM/SenseVoice">SenseVoice</a> 语音识别。点任意一句，播放器就跳到那里。
    </td>
    <td width="33%" valign="top">
      <h3>按需 AI 总结</h3>
      支持任何 OpenAI 兼容接口：DeepSeek、GLM、通义千问、OpenAI 或本地模型。在首页卡片上一键开始，悬浮面板实时显示进度，完成时有一声轻提示音和一阵彩纸。
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>标签与关系图</h3>
      总结时顺便从固定列表里选最多 3 个主题，再提取最多 5 个人物、公司或产品。标签页把它们画成一张关系图，点一点就能组合筛选。
    </td>
    <td valign="top">
      <h3>搜得到，也记得住</h3>
      SQLite FTS5 关键词搜索，可选 Ollama 向量 + sqlite-vec 语义搜索；另有浏览历史，保存最近打开的 1000 条，同样可以搜索。
    </td>
    <td valign="top">
      <h3>和存档对话</h3>
      内置 MCP 服务，让 Claude、Cursor 或任何 MCP 客户端检索和阅读你收下的一切。
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>顺手的阅读流程</h3>
      未看 / 稍后看 / 收藏；按创作者和月份归档；边读边固定播放器。
    </td>
    <td valign="top">
      <h3>笔记友好</h3>
      每条收藏都会连同标签导出为 <code>favorites/</code> 下的 Markdown 文件，可以直接放进 Obsidian 或任何笔记软件。
    </td>
    <td valign="top">
      <h3>缺什么就关什么</h3>
      没有大模型、没有 GPU、没有 Ollama？对应的按钮会自动隐藏，其他功能照常使用。
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>延伸调查</h3>
      让 Agent 针对一条内容去查资料、核对说法，把结果写成文章挂在原内容下面，也出现在首页。发布前逐行检查格式，不合格就退回。
    </td>
    <td valign="top">
      <h3>数据图和示意图</h3>
      延伸调查里可以放折线、柱状、饼图、漏斗、桑基等 9 种数据图（<a href="https://ui.bklit.com">Bklit UI</a>），以及流程图、结构图、时序图、思维导图等 7 种示意图（<a href="https://pele.run">Pele</a> 渲染 Mermaid）。配色跟随站点，手机上自动改成竖排。
    </td>
    <td valign="top">
      <h3>分享和打印</h3>
      总结和延伸调查都能生成长图或 PDF，图表画完才截取；也能复制一段带链接的文字直接发到微信。
    </td>
  </tr>
</table>

## 逛一圈

### 标签：看清你的信息流到底在讲什么

主题（蓝色）和人物、公司、产品（紫色）通过提到它们的内容连在一起。点节点或标签就能筛选，可以选「同时满足」或「满足任一」，只关心主题时也能隐藏人物类标签。

<img src="docs/images/tags.png" alt="标签页与标签关系图">

### 读、扫、跳

帖子页把播放器、AI 总结和带时间戳的文字稿放在同一页。总结里的每个小标题都能直接跳到视频对应位置。

| 带总结和时间戳的帖子页 | AI 总结进度面板 |
| --- | --- |
| <img src="docs/images/post.png" alt="帖子页"> | <img src="docs/images/summary-dock.png" alt="总结面板"> |

### 来源管理与刷视频热力图

管理页用热力图展示你一年来看了多少内容，也在这里添加来源、投递单条链接，以及设置每个来源从哪天开始收。

| 来源管理（管理员） | 手机端 |
| --- | --- |
| <img src="docs/images/admin.png" alt="带热力图的来源页"> | <img src="docs/images/mobile.png" width="300" alt="手机端"> |

<details>
<summary>搜索</summary>
<img src="docs/images/search.png" alt="搜索">
</details>

截图全部使用虚构的演示数据（见[演示数据与截图](#演示数据与截图)）。

## 工作原理

```mermaid
flowchart LR
    S["来源<br/>YouTube · B 站 · 小红书<br/>播客 · RSS"] -- "fk poll" --> F[("条目文件夹<br/>item.md · transcript.json<br/>summary.md · thumb.jpg")]
    F --> T["文字稿<br/>平台字幕或 SenseVoice"]
    T --> L["大模型总结<br/>+ 主题与实体标签"]
    L --> F
    F --> X[("SQLite 索引<br/>FTS5 · sqlite-vec · 标签")]
    X --> W["网页"]
    X --> M["MCP"]
    A["Agent"] <-- "检索 · 发布延伸调查" --> M
    M --> F
```

- `fk serve` 在一个进程里运行 FastAPI 网站、后台任务和 `/mcp` 接口。
- systemd 定时器（或 cron）调用 `fk poll`，为每个来源排队拉取新内容。
- 每个条目在数据目录下有自己的文件夹。SQLite 索引可以随时删掉，`fk rebuild` 会从文件重建。
- 任务按通道（网络、语音识别、大模型、向量）分开执行，带重试和退避，一个慢的 GPU 任务不会卡住整个信息流。
- Agent 通过 MCP 发布的延伸调查也存成条目文件夹。正文里的 ```` ```mermaid ```` 图示在发布时用 Node 调 Pele 检查语法；机器上没有 Node 或没装前端依赖时跳过这一步。

更多细节见 [docs/design.md](docs/design.md)。

## 快速开始

需要：Python 3.12+、[uv](https://docs.astral.sh/uv/)、Node.js 20+（用于构建前端；yt-dlp 抓 YouTube 和检查延伸调查里的图示时也会用到）。

```bash
git clone https://github.com/dajiba6/fk-ai-slop.git
cd fk-ai-slop
uv sync
(cd frontend && npm ci && npm run build)

cp .env.example .env
# 把 ADMIN_KEY 设成一串足够长的随机字符
uv run fk serve
```

打开 <http://127.0.0.1:8090>，点 **来源**，用 `ADMIN_KEY` 登录，然后粘贴频道、主页或 RSS 链接。接着排队一次轮询：

```bash
uv run fk poll
```

### 命令行

| 命令 | 作用 |
| --- | --- |
| `fk serve` | 网站、后台任务和 `/mcp` |
| `fk poll` | 为所有来源排队一次轮询（交给定时器调用） |
| `fk add-source URL` | 在命令行添加来源 |
| `fk submit URL` | 存档单条帖子或视频 |
| `fk status` | 查看任务队列 |
| `fk rebuild` | 从文件重建索引，并重新排队未完成的任务 |
| `fk favorites` | 重新生成 `favorites/` 下的 Markdown |
| `fk mcp` | 以 stdio 方式运行 MCP |

## 配置

所有配置都在 `.env` 里（参考 [.env.example](.env.example)）。只有 `ADMIN_KEY` 是必须的，其余每一组配置打开一项功能。

| 功能 | 配置项 | 不配置时 |
| --- | --- | --- |
| AI 总结与标签 | `FK_LLM_BASE_URL`、`FK_LLM_API_KEY`、`FK_LLM_MODEL` | 隐藏总结按钮，不生成新标签 |
| 语音识别 | `FK_ASR_PYTHON`、`FK_ASR_DEVICE` | 只有带字幕的视频有文字稿 |
| 语义搜索 | `FK_OLLAMA_URL`、`FK_EMBED_MODEL` | 只用关键词搜索 |
| 小红书 | `FK_XHS_MCP_URL`、`FK_XHS_COOKIES` | 不接受小红书链接 |
| YouTube 会员视频 | `FK_YOUTUBE_COOKIES_BROWSER` | 只抓公开视频 |
| 代理 | `FK_PROXY`、`FK_DIRECT_PLATFORMS` | 直连 |

<details>
<summary><b>语音识别</b></summary>

语音识别跑在单独的 Python 环境里，避免把 torch 装进主程序：

```bash
uv venv ~/.local/opt/asr-venv
uv pip install --python ~/.local/opt/asr-venv/bin/python funasr torch torchaudio
```

然后设置 `FK_ASR_PYTHON=~/.local/opt/asr-venv/bin/python` 和 `FK_ASR_DEVICE=cuda:0`（或 `cpu`）。`ffmpeg` 需要在 `PATH` 里。SenseVoiceSmall 模型会在第一次使用时自动下载。播客按需转写：打开单集或请求总结时才会开始。

</details>

<details>
<summary><b>小红书</b></summary>

小红书通过 [xiaohongshu-mcp](https://github.com/xpzouying/xiaohongshu-mcp) 读取。用 [deploy/xiaohongshu-mcp](deploy/xiaohongshu-mcp/compose.yml) 启动容器，扫码登录一次，再设置 `FK_XHS_MCP_URL` 和 `FK_XHS_COOKIES`。回填主页历史内容时会用无头浏览器滚动页面，所以还需要运行 `uv run playwright install chromium`。

</details>

## MCP

存档以 MCP 服务的形式提供这些工具：

| 工具 | 作用 |
| --- | --- |
| `search` | 语义或关键词检索，可按作者、来源、平台、标题、日期和收藏筛选 |
| `list_items` | 按元数据列出条目，最新的在前 |
| `list_sources` | 列出所有来源，包括已删除但内容仍可检索的来源 |
| `get_item` | 读取一条内容的总结、文字稿（按切块分页）或全文 |
| `derived_article_guide` | 延伸调查文章的格式要求 |
| `check_derived_article` | 检查一篇延伸调查，不保存 |
| `publish_derived_article` | 发布（或更新）延伸调查，挂在原内容下面 |

延伸调查是 Agent 唯一能写入的内容，格式见 [skills/fk-derived-article/SKILL.md](skills/fk-derived-article/SKILL.md)。数据图写成 ```` ```vis ```` JSON 块，网站用 [Bklit UI 图表](https://ui.bklit.com)按站点配色渲染。流程图、结构图、时序图等写成 ```` ```mermaid ```` 块，用 [Pele](https://pele.run) 渲染。

通过 HTTP 连接正在运行的 `fk serve`：

```json
{
  "mcpServers": {
    "fk-ai-slop": {
      "url": "http://127.0.0.1:8090/mcp",
      "headers": { "Authorization": "Bearer YOUR_ADMIN_KEY" }
    }
  }
}
```

或者在同一台机器上用 stdio：`{"command": "uv", "args": ["--directory", "/path/to/fk-ai-slop", "run", "fk", "mcp"]}`。

## 部署

[deploy/](deploy) 里有网站和轮询定时器的 systemd 用户单元。复制到 `~/.config/systemd/user/`，把路径改成你的代码目录，然后：

```bash
systemctl --user daemon-reload
systemctl --user enable --now fk-ai-slop.service fk-ai-slop-poll.timer
```

需要外网访问时，放在任意反向代理或内网穿透后面即可。访客只能阅读；添加来源、请求总结、修改状态都需要管理员登录。

## 演示数据与截图

```bash
uv run python scripts/demo_data.py /tmp/fk-demo
FK_DATA_DIR=/tmp/fk-demo FK_EMBED_MODEL= uv run fk rebuild
FK_DATA_DIR=/tmp/fk-demo FK_EMBED_MODEL= FK_PORT=8097 ADMIN_KEY=demo uv run fk serve
# 另开一个终端
uv run playwright install chromium
uv run python scripts/screenshots.py http://127.0.0.1:8097 demo docs/images
```

## 开发

```bash
uv run fk serve                     # 后端，端口 8090
cd frontend && npm run dev          # Vite 开发服务器，支持热更新
npm run lint                        # oxlint
```

后端：FastAPI、SQLite（FTS5 + sqlite-vec）、httpx、yt-dlp。前端：React 19、TanStack Query、Tailwind CSS 4、lucide 图标；图表用 [Bklit UI](https://ui.bklit.com)（源码在 `frontend/src/components/charts/`），示意图用 [Pele](https://pele.run)。

## 免责声明

这是一个个人存档工具。请遵守各平台的服务条款，尊重创作者的版权，保持适度的轮询频率，不要转载不属于你的内容。

## 许可证

[Apache-2.0](LICENSE)
