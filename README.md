<p align="center">
  <img src="frontend/public/logo.png" width="96" alt="fk ai slop logo">
</p>

<h1 align="center">fk ai slop</h1>

<p align="center">
  <b>Your feed, minus the slop.</b><br>
  A self-hosted reading room for the creators you actually chose to follow.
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
  English · <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img src="docs/images/home.png" alt="Home feed">
</p>

> YouTube, Bilibili, Xiaohongshu, podcasts and blogs in one quiet feed. Every video becomes searchable text, every post gets an AI summary and tags, and the whole archive is plain files on your own disk.

## Why

Recommendation feeds are built to keep you scrolling, and more and more of what they surface is filler. fk ai slop goes the other way:

1. **You pick the people.** No algorithm decides what shows up.
2. **It reads everything they publish.** Videos and podcasts are turned into timestamped transcripts.
3. **You decide in seconds.** A summary tells you whether something deserves an hour of your attention.

No ads, no engagement metrics. Files on disk are the source of truth, so your archive outlives any platform.

## Highlights

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>One feed, five platforms</h3>
      YouTube channels, Bilibili uploaders, Xiaohongshu profiles, podcasts and blogs or newsletters over RSS, in a single chronological feed. Shuffle it when you want to rediscover old posts.
    </td>
    <td width="33%" valign="top">
      <h3>Transcripts for everything</h3>
      Platform subtitles first (including Bilibili AI subtitles), local <a href="https://github.com/FunAudioLLM/SenseVoice">SenseVoice</a> speech recognition as a fallback. Click any line to jump the player there.
    </td>
    <td width="33%" valign="top">
      <h3>Summaries on demand</h3>
      Any OpenAI-compatible model: DeepSeek, GLM, Qwen, OpenAI or a local server. Start one from a feed card and follow it in a floating panel; a soft chime and a burst of confetti tell you when it lands.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Tags and a tag graph</h3>
      Each summary also picks up to 3 topics from a fixed list and up to 5 people, companies or products. The tags page draws them as a graph you can explore and combine into filters.
    </td>
    <td valign="top">
      <h3>Search that remembers</h3>
      SQLite FTS5 keyword search, optional semantic search with Ollama embeddings and sqlite-vec, plus a searchable history of the last 1000 posts you opened.
    </td>
    <td valign="top">
      <h3>Talk to your archive</h3>
      A built-in MCP server lets Claude, Cursor or any MCP client search and read everything you have collected.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Reading workflow</h3>
      Unread, read later and favorites; archive by creator and month; pin the player while you read.
    </td>
    <td valign="top">
      <h3>Notes-friendly</h3>
      Every favorite is exported to <code>favorites/</code> as a Markdown file with its tags, ready for Obsidian or any notes app.
    </td>
    <td valign="top">
      <h3>Degrades gracefully</h3>
      No LLM, no GPU, no Ollama? The matching buttons simply disappear and everything else keeps working.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Follow-up research</h3>
      Ask an agent to dig into a post, check its claims and publish the result as an article under the original post and in the feed. Every line is checked before it is saved.
    </td>
    <td valign="top">
      <h3>Charts and diagrams</h3>
      Follow-up articles can include 9 kinds of data charts, such as line, bar, pie, funnel and Sankey (<a href="https://ui.bklit.com">Bklit UI</a>), and 7 kinds of diagrams, such as flowcharts, structure, sequence and mind maps (Mermaid drawn by <a href="https://pele.run">Pele</a>). They use the site palette and switch to a vertical layout on phones.
    </td>
    <td valign="top">
      <h3>Share and print</h3>
      Turn a summary or follow-up article into a long image or a PDF once its charts have drawn, or copy a short text with the link to paste into a chat.
    </td>
  </tr>
</table>

## A tour

### Tags: see what your feed is really about

Topics (blue) and people, companies and products (purple) are linked through the posts that mention them. Click nodes or chips to filter, choose "all" or "any" matching, and hide entities when you only care about topics.

<img src="docs/images/tags.png" alt="Tags page with the tag relationship graph">

### Read, skim or jump

The post page puts the player, the AI summary and the timestamped transcript on one page. Section headings in the summary link straight to the moment in the video.

| Post with summary and timestamps | Summary progress panel |
| --- | --- |
| <img src="docs/images/post.png" alt="Post page"> | <img src="docs/images/summary-dock.png" alt="Summary panel"> |

### Sources and your watch heatmap

The admin page shows a year of viewing as a heatmap, and is where you add sources, submit single links and set how far back each source is collected.

| Sources (admin) | Mobile |
| --- | --- |
| <img src="docs/images/admin.png" alt="Sources page with watch heatmap"> | <img src="docs/images/mobile.png" width="300" alt="Mobile layout"> |

<details>
<summary>Search</summary>
<img src="docs/images/search.png" alt="Search">
</details>

All screenshots use fictional demo data (see [Demo data](#demo-data-and-screenshots)). The interface is currently in Chinese.

## How it works

```mermaid
flowchart LR
    S["Sources<br/>YouTube · Bilibili · Xiaohongshu<br/>podcasts · RSS"] -- "fk poll" --> F[("Item folders<br/>item.md · transcript.json<br/>summary.md · thumb.jpg")]
    F --> T["Transcript<br/>subtitles or SenseVoice"]
    T --> L["LLM summary<br/>+ topics and entities"]
    L --> F
    F --> X[("SQLite index<br/>FTS5 · sqlite-vec · tags")]
    X --> W["Web UI"]
    X --> M["MCP"]
    A["Agent"] <-- "search · publish follow-ups" --> M
    M --> F
```

- `fk serve` runs the FastAPI site, the job workers and the `/mcp` endpoint in one process.
- A systemd timer (or cron) calls `fk poll` to queue new posts from every source.
- Each item lives in its own folder under the data directory. The SQLite index is disposable: `fk rebuild` recreates it from the files.
- Jobs run in separate lanes (network, ASR, LLM, embeddings) with retries and back-off, so one slow GPU job never blocks the feed.
- Follow-up articles that agents publish over MCP are item folders too. Their ```` ```mermaid ```` diagrams are syntax-checked with Pele through Node at publish time; the check is skipped when Node or the frontend dependencies are missing.

More detail in [docs/design.md](docs/design.md) (Chinese).

## Quick start

Requirements: Python 3.12+, [uv](https://docs.astral.sh/uv/), Node.js 20+ (to build the frontend; yt-dlp uses it for YouTube, and it checks diagrams in follow-up articles).

```bash
git clone https://github.com/dajiba6/fk-ai-slop.git
cd fk-ai-slop
uv sync
(cd frontend && npm ci && npm run build)

cp .env.example .env
# set ADMIN_KEY to a long random string
uv run fk serve
```

Open <http://127.0.0.1:8090>, click **来源** (Sources), log in with your `ADMIN_KEY` and paste a channel, profile or feed URL. Then queue a poll:

```bash
uv run fk poll
```

### Command line

| Command | What it does |
| --- | --- |
| `fk serve` | Website, background jobs and `/mcp` |
| `fk poll` | Queue a poll of every source (run it from a timer) |
| `fk add-source URL` | Add a source from the shell |
| `fk submit URL` | Archive a single post or video |
| `fk status` | Show the job queue |
| `fk rebuild` | Rebuild the index from files and requeue unfinished jobs |
| `fk favorites` | Regenerate the Markdown files under `favorites/` |
| `fk mcp` | Run the MCP server over stdio |

## Configuration

All settings live in `.env` (see [.env.example](.env.example)). Only `ADMIN_KEY` is needed to get going; each optional block switches a feature on.

| Feature | Settings | Without it |
| --- | --- | --- |
| AI summaries and tags | `FK_LLM_BASE_URL`, `FK_LLM_API_KEY`, `FK_LLM_MODEL` | Summary buttons are hidden, no new tags |
| Speech recognition | `FK_ASR_PYTHON`, `FK_ASR_DEVICE` | Only videos with subtitles get transcripts |
| Semantic search | `FK_OLLAMA_URL`, `FK_EMBED_MODEL` | Keyword search only |
| Xiaohongshu | `FK_XHS_MCP_URL`, `FK_XHS_COOKIES` | Xiaohongshu links are rejected |
| Members-only YouTube | `FK_YOUTUBE_COOKIES_BROWSER` | Public videos only |
| Proxy | `FK_PROXY`, `FK_DIRECT_PLATFORMS` | Direct connections |

<details>
<summary><b>Speech recognition</b></summary>

ASR runs in a separate Python environment so torch stays out of the main app:

```bash
uv venv ~/.local/opt/asr-venv
uv pip install --python ~/.local/opt/asr-venv/bin/python funasr torch torchaudio
```

Set `FK_ASR_PYTHON=~/.local/opt/asr-venv/bin/python` and `FK_ASR_DEVICE=cuda:0` (or `cpu`). `ffmpeg` must be on `PATH`. The SenseVoiceSmall model is downloaded on first use. Podcasts are transcribed on demand, when you open an episode or ask for a summary.

</details>

<details>
<summary><b>Xiaohongshu</b></summary>

Xiaohongshu is read through [xiaohongshu-mcp](https://github.com/xpzouying/xiaohongshu-mcp). Start the container from [deploy/xiaohongshu-mcp](deploy/xiaohongshu-mcp/compose.yml), log in once by scanning the QR code, then set `FK_XHS_MCP_URL` and `FK_XHS_COOKIES`. Backfilling a profile scrolls it in a headless browser, so also run `uv run playwright install chromium`.

</details>

## MCP

The archive is exposed as an MCP server:

| Tool | What it does |
| --- | --- |
| `search` | Semantic or keyword search, filterable by author, source, platform, title, date and favorites |
| `list_items` | List posts by metadata, newest first |
| `list_sources` | List every source, including removed ones whose posts are still searchable |
| `get_item` | Read a post's summary, transcript (paged by chunk) or full text |
| `derived_article_guide` | The format an agent must follow to write a follow-up research article |
| `check_derived_article` | Validate a follow-up article without saving it |
| `publish_derived_article` | Publish (or update) a follow-up article under the post it digs into |

Follow-up articles are the only thing an agent can write. The format lives in [skills/fk-derived-article/SKILL.md](skills/fk-derived-article/SKILL.md). Data charts are ```` ```vis ```` JSON blocks that the site draws with [Bklit UI charts](https://ui.bklit.com) in its own palette. Flowcharts, structure and sequence diagrams are ```` ```mermaid ```` blocks drawn with [Pele](https://pele.run).

Over HTTP, from a running `fk serve`:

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

Or over stdio on the same machine: `{"command": "uv", "args": ["--directory", "/path/to/fk-ai-slop", "run", "fk", "mcp"]}`.

## Deployment

[deploy/](deploy) contains systemd user units for the server and the poll timer. Copy them to `~/.config/systemd/user/`, adjust the paths to your checkout, then:

```bash
systemctl --user daemon-reload
systemctl --user enable --now fk-ai-slop.service fk-ai-slop-poll.timer
```

To reach it from outside, put it behind any reverse proxy or tunnel. Visitors can read; only the admin can add sources, request summaries or change state.

## Demo data and screenshots

```bash
uv run python scripts/demo_data.py /tmp/fk-demo
FK_DATA_DIR=/tmp/fk-demo FK_EMBED_MODEL= uv run fk rebuild
FK_DATA_DIR=/tmp/fk-demo FK_EMBED_MODEL= FK_PORT=8097 ADMIN_KEY=demo uv run fk serve
# in another shell
uv run playwright install chromium
uv run python scripts/screenshots.py http://127.0.0.1:8097 demo docs/images
```

## Development

```bash
uv run fk serve                     # backend on :8090
cd frontend && npm run dev          # Vite dev server with hot reload
npm run lint                        # oxlint
```

Backend: FastAPI, SQLite (FTS5 + sqlite-vec), httpx, yt-dlp. Frontend: React 19, TanStack Query, Tailwind CSS 4, lucide icons; charts with [Bklit UI](https://ui.bklit.com) (source in `frontend/src/components/charts/`) and diagrams with [Pele](https://pele.run).

## Disclaimer

This is a personal archiving tool. Respect each platform's terms of service and the creators' copyright, keep polling rates modest, and don't republish content you don't own.

## License

[Apache-2.0](LICENSE)
