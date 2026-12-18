import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate, useParams } from "react-router"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { toast } from "sonner"
import {
  Bot,
  Check,
  ExternalLink,
  FileText,
  Headphones,
  Image as ImageIcon,
  Info,
  ListTodo,
  Loader2,
  MonitorPlay,
  Pin,
  PinOff,
  ScrollText,
  Sparkles,
  Star,
  Telescope,
  ThumbsDown,
  Trash2,
} from "lucide-react"

import { Avatar } from "@/components/avatar"
import { ChartPre } from "@/components/chart-block"
import { DerivedKicker, DerivedList } from "@/components/derived"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { PageNav, type PageSection } from "@/components/page-nav"
import { Player, type PlayerHandle } from "@/components/player"
import { ShareButton } from "@/components/share"
import { TranscriptBlock, type TranscriptHandle } from "@/components/transcript"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { api, type ItemDetail, type ItemStatus } from "@/lib/api"
import { useAdmin, useSite } from "@/lib/hooks"
import { PLATFORM_LABEL, TRANSCRIPT_LABEL, clock, niceDate } from "@/lib/format"
import { playDone, unlockSound } from "@/lib/sound"
import { useWechatShare } from "@/lib/wechat"
import { ICON_BUTTON, ICON_BUTTON_ACTIVE, cn } from "@/lib/utils"

const WORKING = ["pending", "asr_queued", "asr_running"]

const JOB_ACTIVE = ["queued", "running"]

function snapshot(status: ItemStatus) {
  return JSON.stringify([status.transcript, status.body_status, status.summary, status.summary_job])
}

function detailSnapshot(detail: ItemDetail) {
  return snapshot({
    transcript: detail.item.transcript ?? null,
    body_status: detail.item.body_status ?? null,
    summary: detail.summary != null,
    summary_job: detail.summary_job?.status ?? null,
  })
}

/** Poll the cheap status endpoint while background work runs; refetch the item once anything changes. */
function useLiveDetail(id: string) {
  const client = useQueryClient()
  const detail = useQuery({ queryKey: ["item", id], queryFn: () => api.get<ItemDetail>(`/api/items/${id}`) })
  const data = detail.data
  const busy =
    !!data &&
    (WORKING.includes(data.item.transcript ?? "") ||
      data.item.body_status === "pending" ||
      JOB_ACTIVE.includes(data.summary_job?.status ?? ""))
  const status = useQuery({
    queryKey: ["item-status", id],
    queryFn: () => api.get<ItemStatus>(`/api/items/${id}/status`),
    enabled: busy,
    refetchInterval: 5000,
  })
  useEffect(() => {
    if (data && status.data && snapshot(status.data) !== detailSnapshot(data)) {
      client.invalidateQueries({ queryKey: ["item", id] })
    }
  }, [client, data, id, status.data])
  return detail
}

function seekLink(onSeek: ((seconds: number) => void) | null) {
  return function MarkdownLink({ href, children, ...rest }: ComponentProps<"a">) {
    const match = href?.match(/^#t=(\d+)/)
    if (match && !onSeek) {
      return <span className="font-sans text-[0.8em] font-semibold text-muted-foreground tabular-nums">{children}</span>
    }
    if (match && onSeek) {
      return (
        <a
          href={href}
          onClick={(event) => {
            event.preventDefault()
            onSeek(Number(match[1]))
          }}
          className="font-sans text-[0.8em] font-semibold text-accent-brand no-underline tabular-nums"
        >
          {children}
        </a>
      )
    }
    return (
      <a href={href} target="_blank" rel="noopener" {...rest}>
        {children}
      </a>
    )
  }
}

/** A derived article's time links open its parent at that moment; site links stay in the app. */
function derivedLink(parentId: string) {
  return function MarkdownLink({ href, children, ...rest }: ComponentProps<"a">) {
    const match = href?.match(/^#t=(\d+)/)
    if (match) {
      return (
        <Link
          to={`/p/${parentId}#t=${match[1]}`}
          className="font-sans text-[0.8em] font-semibold text-accent-brand no-underline tabular-nums"
        >
          {children}
        </Link>
      )
    }
    if (href?.startsWith("/p/")) return <Link to={href}>{children}</Link>
    return (
      <a href={href} target="_blank" rel="noopener" {...rest}>
        {children}
      </a>
    )
  }
}

function TableBox(props: ComponentProps<"table">) {
  return (
    <div className="table-box">
      <table {...props} />
    </div>
  )
}

/** Derived articles always caption their images; the alt text doubles as the caption. */
function Figure({ alt, ...props }: ComponentProps<"img">) {
  return (
    <span className="figure">
      <img alt={alt} loading="lazy" {...props} />
      {alt && <span className="caption">{alt}</span>}
    </span>
  )
}

function OriginalNote({ id, href }: { id: string; href: string }) {
  const [broken, setBroken] = useState(false)
  return (
    <a
      id="original"
      href={href}
      target="_blank"
      rel="noopener"
      className="relative mx-auto mb-8 block max-w-sm scroll-mt-20 overflow-hidden rounded-lg bg-[#e8e8e8]"
    >
      {!broken && (
        <img src={`/thumb/${id}`} alt="" className="w-full" onError={() => setBroken(true)} />
      )}
      <span
        className={
          broken
            ? "flex items-center gap-1.5 px-4 py-3 text-sm font-semibold"
            : "absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/70 px-4 pt-10 pb-3 text-sm font-semibold text-white"
        }
      >
        <ExternalLink className="size-4" /> 在小红书打开
      </span>
    </a>
  )
}

export function PostPage() {
  const { id = "" } = useParams()
  // A fresh page per item, so following a link to another item re-reads its #t= start.
  return <Post key={id} id={id} />
}

function Post({ id }: { id: string }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const detail = useLiveDetail(id)
  const admin = useAdmin()
  const features = useSite().data?.features
  const player = useRef<PlayerHandle>(null)
  const playerBox = useRef<HTMLDivElement>(null)
  const [pinned, setPinned] = useState(false)
  const [playerHeight, setPlayerHeight] = useState(0)
  const [initialSeek] = useState(() => {
    const match = location.hash.match(/^#t=(\d+)/)
    return match ? Number(match[1]) : undefined
  })

  const shared = detail.data?.item
  useWechatShare(
    shared
      ? {
          title: shared.title,
          desc: shared.subtitle,
          path: `/p/${id}`,
          image: shared.has_thumb ? `/thumb/${id}` : undefined,
        }
      : null,
  )

  useEffect(() => {
    const box = playerBox.current
    if (!pinned || !box) return
    const observer = new ResizeObserver(() => setPlayerHeight(box.offsetHeight))
    observer.observe(box)
    return () => observer.disconnect()
  }, [pinned])

  const refresh = () => client.invalidateQueries({ queryKey: ["item", id] })

  const flag = useMutation({
    mutationFn: ({ name, on }: { name: "read" | "later" | "favorite" | "useless"; on: boolean }) =>
      api.post<{ on: boolean; hooks: string[] }>(`/api/items/${id}/flags/${name}`, { on }),
    onMutate: async ({ name, on }) => {
      await client.cancelQueries({ queryKey: ["item", id] })
      const previous = client.getQueryData<ItemDetail>(["item", id])
      const exclusive =
        name === "useless" && on ? { favorite: false, later: false } : name === "favorite" && on ? { useless: false } : {}
      client.setQueryData<ItemDetail>(["item", id], (old) => (old ? { ...old, ...exclusive, [name]: on } : old))
      return { previous }
    },
    onSuccess: (data, { name, on }) => {
      client.invalidateQueries({ queryKey: ["/api/feed"] })
      if (data.hooks.length) toast.success(`已触发 ${data.hooks.join("、")}`)
      if (name === "useless" && on) {
        refresh()
        client.invalidateQueries({ queryKey: ["summaries"] })
      }
    },
    onError: (error, _variables, context) => {
      if (context?.previous) client.setQueryData(["item", id], context.previous)
      toast.error(error.message)
    },
  })
  const action = useMutation({
    mutationFn: (name: "summarize" | "transcribe") => api.post(`/api/items/${id}/${name}`),
    // Stay pending until the refetched item shows the queued job, so the button never flips back in between.
    onSuccess: () => Promise.all([refresh(), client.invalidateQueries({ queryKey: ["summaries"] })]),
    onError: (error) => toast.error(error.message),
  })
  const remove = useMutation({
    mutationFn: () => api.delete<{ ok: boolean; hooks: string[] }>(`/api/derived/${id}`),
    onSuccess: (data) => {
      const parent = client.getQueryData<ItemDetail>(["item", id])?.derived_from?.id
      client.removeQueries({ queryKey: ["item", id] })
      client.invalidateQueries({ queryKey: ["/api/feed"] })
      if (parent) client.invalidateQueries({ queryKey: ["item", parent] })
      toast.success(data.hooks.length ? `已删除，已触发 ${data.hooks.join("、")}` : "已删除")
      navigate(parent ? `/p/${parent}` : "/", { replace: true })
    },
    onError: (error) => toast.error(error.message),
  })

  // Opening a post counts as read, and joins the private viewing history.
  const autoRead = useRef<string | null>(null)
  const noted = useRef<string | null>(null)
  const loaded = detail.data
  useEffect(() => {
    if (!admin || !loaded || autoRead.current === id) return
    autoRead.current = id
    if (!loaded.read) flag.mutate({ name: "read", on: true })
  }, [admin, flag, id, loaded])
  useEffect(() => {
    if (!admin || !loaded || noted.current === id) return
    noted.current = id
    api.post(`/api/history/${id}`).then(() => {
      client.invalidateQueries({ queryKey: ["/api/history"] })
    }).catch(() => {})
  }, [admin, client, id, loaded])

  const awaitingSummary = useRef<string | null>(null)
  const summaryReady = loaded?.summary != null
  const summaryFailed = loaded?.summary_job?.status === "failed"
  useEffect(() => {
    if (awaitingSummary.current !== id) return
    if (summaryReady) playDone()
    if (summaryReady || summaryFailed) awaitingSummary.current = null
  }, [id, summaryReady, summaryFailed])
  useEffect(() => {
    if (summaryReady || summaryFailed) client.invalidateQueries({ queryKey: ["summaries"] })
  }, [client, summaryReady, summaryFailed])
  const requestSummary = useCallback(() => {
    unlockSound()
    awaitingSummary.current = id
    action.mutate("summarize")
  }, [action, id])

  // Opening a video that has no summary starts one, the same way the button does.
  const autoSummary = useRef<string | null>(null)
  useEffect(() => {
    if (!admin || !loaded || !features || autoSummary.current === id) return
    autoSummary.current = id
    const status = loaded.summary_job?.status ?? ""
    if (loaded.summary || loaded.useless || loaded.item.kind !== "video" || features.summary === false) return
    if (JOB_ACTIVE.includes(status) || status === "failed") return
    requestSummary()
  }, [admin, features, id, loaded, requestSummary])

  // A #t= link into an item with no player (Xiaohongshu) lands on that moment of the transcript.
  const transcriptBox = useRef<TranscriptHandle>(null)
  const revealed = useRef(false)
  useEffect(() => {
    if (revealed.current || initialSeek == null || !loaded || loaded.item.platform !== "xiaohongshu") return
    revealed.current = true
    if (loaded.paragraphs.length) requestAnimationFrame(() => transcriptBox.current?.reveal(initialSeek))
  }, [initialSeek, loaded])

  const seek = (seconds: number) => {
    player.current?.seek(seconds)
    const box = playerBox.current
    if (box && !pinned) {
      const rect = box.getBoundingClientRect()
      if (rect.bottom < 0 || rect.top > window.innerHeight) box.scrollIntoView({ behavior: "smooth" })
    }
  }

  if (detail.isPending) {
    return (
      <main className="mx-auto max-w-[728px] space-y-4 px-5 pt-10">
        <Skeleton className="h-10 w-4/5" />
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="aspect-video w-full" />
      </main>
    )
  }
  if (detail.isError) {
    return <p className="py-24 text-center text-muted-foreground">{detail.error.message}</p>
  }

  const {
    item,
    source,
    topics,
    entities,
    body,
    paragraphs,
    summary,
    summary_job: summaryJob,
    derived,
    derived_from: parent,
    read,
    later,
    favorite,
    useless,
  } = detail.data
  const name = source?.name || item.author || item.site || "手动投递"
  const summarizing = JOB_ACTIVE.includes(summaryJob?.status ?? "") || action.isPending
  const linkOnly = item.platform === "xiaohongshu"
  const isDerived = item.source_id === "derived"
  const hasPlayer = item.kind === "video" && !linkOnly
  const reveal = (seconds: number) => transcriptBox.current?.reveal(seconds)
  const timeSeek = hasPlayer ? seek : paragraphs.length ? reveal : null
  const components = { a: seekLink(timeSeek), table: TableBox }
  const bodyComponents = parent
    ? { a: derivedLink(parent.id), table: TableBox, img: Figure, pre: ChartPre }
    : components
  const hasTranscript = item.kind === "video"
  const sections: PageSection[] = [
    hasPlayer && (item.audio_url ? { id: "player", label: "音频", icon: Headphones } : { id: "player", label: "视频", icon: MonitorPlay }),
    linkOnly && (item.kind === "video"
      ? { id: "original", label: "视频", icon: MonitorPlay }
      : { id: "original", label: "原帖", icon: ImageIcon }),
    summary && { id: "summary", label: "AI 总结", icon: Bot },
    derived.length > 0 && { id: "derived", label: "延伸调查", icon: Telescope },
    item.kind === "article" && { id: "body", label: "正文", icon: FileText },
    item.kind !== "article" && !linkOnly && body.trim() && { id: "body", label: "节目简介", icon: Info },
    hasTranscript && { id: "transcript", label: "逐字稿", icon: ScrollText },
  ].filter((section): section is PageSection => Boolean(section))

  const transcript = paragraphs.length ? (
    <TranscriptBlock
      ref={transcriptBox}
      paragraphs={paragraphs}
      summary={summary}
      duration={item.duration}
      onSeek={linkOnly ? null : seek}
      derived={derived}
      maxHeight={pinned && playerHeight ? `max(280px, calc(100dvh - ${playerHeight + 64 + 24 + 64}px))` : undefined}
    />
  ) : (
    <section className="prose-reading">
      <h2 className="!mt-0 font-sans">逐字稿</h2>
      <p className="font-sans text-base text-muted-foreground">
          {TRANSCRIPT_LABEL[item.transcript ?? ""] ?? item.transcript}
          {item.transcript_note && `（${item.transcript_note}）`}
          {admin && WORKING.includes(item.transcript ?? "") && "，完成后页面会自动更新。"}
          {admin && features?.asr !== false && ["none", "failed", "n/a"].includes(item.transcript ?? "") && (
            <Button
              size="sm"
              variant="outline"
              className="ml-3 rounded-full"
              disabled={action.isPending}
              onClick={() => action.mutate("transcribe")}
            >
              {action.isPending && action.variables === "transcribe" && <Loader2 className="animate-spin" />}
              {linkOnly ? "提取逐字稿" : "语音转写"}
            </Button>
          )}
      </p>
    </section>
  )

  return (
    <main className="mx-auto max-w-[728px] px-5 pt-8 pb-28">
      <title>{item.title}</title>
      <header className="mb-8">
        {parent && <DerivedKicker parent={parent} />}
        <h1 className="font-serif text-[32px] leading-tight font-bold tracking-tight sm:text-[40px]">{item.title}</h1>
        {item.subtitle && <p className="mt-3 font-serif text-xl leading-snug text-foreground/70">{item.subtitle}</p>}
        <div className="mt-6 flex items-center gap-3">
          <Link to={`/s/${item.source_id}`}>
            <Avatar name={name} seed={item.source_id} className="size-10 text-base" />
          </Link>
          <div className="text-sm">
            <Link to={`/s/${item.source_id}`} className="font-semibold hover:underline">
              {name}
            </Link>
            <div className="text-muted-foreground">
              {[niceDate(item.published, item.date_approx), clock(item.duration), PLATFORM_LABEL[item.platform]]
                .filter(Boolean)
                .join(" · ")}
            </div>
          </div>
        </div>
        {topics.length + entities.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-1.5 text-xs">
            {topics.map((tag) => (
              <Link
                key={tag}
                to={`/tags?t=${encodeURIComponent(tag)}`}
                className="rounded-full bg-accent-brand/10 px-2.5 py-1 font-medium text-accent-brand hover:bg-accent-brand/15"
              >
                #{tag}
              </Link>
            ))}
            {entities.map((name) => (
              <Link
                key={name}
                to={`/tags?e=${encodeURIComponent(name)}`}
                className="rounded-full bg-card-soft px-2.5 py-1 text-muted-foreground hover:text-foreground"
              >
                {name}
              </Link>
            ))}
          </div>
        )}
        <div className="mt-4 -ml-2.5 flex flex-wrap gap-1">
          {admin && (
            <>
              <button
                title={read ? "已看" : "标记已看"}
                aria-label={read ? "已看" : "标记已看"}
                aria-pressed={read}
                className={cn(ICON_BUTTON, read && ICON_BUTTON_ACTIVE)}
                onClick={() => flag.mutate({ name: "read", on: !read })}
              >
                <Check />
              </button>
              <button
                title={later ? "已加入稍后看" : "稍后看"}
                aria-label={later ? "已加入稍后看" : "稍后看"}
                aria-pressed={later}
                className={cn(ICON_BUTTON, later && ICON_BUTTON_ACTIVE)}
                onClick={() => flag.mutate({ name: "later", on: !later })}
              >
                <ListTodo />
              </button>
              <button
                title={favorite ? "已收藏" : "收藏"}
                aria-label={favorite ? "已收藏" : "收藏"}
                aria-pressed={favorite}
                className={cn(ICON_BUTTON, favorite && ICON_BUTTON_ACTIVE)}
                onClick={() => flag.mutate({ name: "favorite", on: !favorite })}
              >
                <Star className={cn(favorite && "fill-current")} />
              </button>
              <button
                title={useless ? "已标记没用" : "没用"}
                aria-label={useless ? "已标记没用" : "没用"}
                aria-pressed={useless}
                className={cn(ICON_BUTTON, useless && ICON_BUTTON_ACTIVE)}
                onClick={() => flag.mutate({ name: "useless", on: !useless })}
              >
                <ThumbsDown className={cn(useless && "fill-current")} />
              </button>
              {!summary &&
                !isDerived &&
                features?.summary !== false &&
                (!linkOnly || item.kind === "video" || body.trim() || paragraphs.length > 0) && (
                  <button
                    title={summarizing ? "正在生成总结" : "生成总结"}
                    aria-label={summarizing ? "正在生成总结" : "生成总结"}
                    className={cn(ICON_BUTTON, summarizing && "ai-shimmer")}
                    disabled={summarizing}
                    aria-busy={summarizing}
                    onClick={requestSummary}
                  >
                    {summarizing ? <Loader2 className="animate-spin" /> : <Sparkles />}
                  </button>
                )}
            </>
          )}
          {!isDerived && (
            <a href={item.url} target="_blank" rel="noopener" title="原链接" aria-label="原链接" className={ICON_BUTTON}>
              <ExternalLink />
            </a>
          )}
          <ShareButton detail={detail.data} name={name} />
          {admin && isDerived && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <button title="删除" aria-label="删除" className={ICON_BUTTON} disabled={remove.isPending}>
                  {remove.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />}
                </button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>删除这篇延伸调查？</AlertDialogTitle>
                  <AlertDialogDescription>文章、图片和索引都会删掉，原内容不受影响。删除后无法恢复。</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="flex-row justify-end">
                  <AlertDialogCancel>取消</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" onClick={() => remove.mutate()}>删除</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </header>

      {item.kind === "video" && !linkOnly && (
        <div ref={playerBox} id="player" className={cn("mb-8 scroll-mt-20 bg-background", pinned && "sticky top-16 z-20 pb-2")}>
          <Player
            ref={player}
            platform={item.platform}
            videoId={item.native_id}
            audioUrl={item.audio_url}
            initialSeek={initialSeek}
          />
          <button
            onClick={() => setPinned(!pinned)}
            className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            title="阅读逐字稿时把播放器固定在顶部"
          >
            {pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
            {pinned ? "取消固定" : "固定播放器"}
          </button>
        </div>
      )}

      {linkOnly && <OriginalNote id={item.id} href={item.url} />}

      {summary ? (
        <section id="summary" className="prose-reading mb-10 rounded-xl bg-card-soft px-6 py-5 text-[17px]">
          <div className="mb-2 font-sans text-xs font-bold tracking-widest text-accent-brand uppercase">AI 总结</div>
          <Markdown remarkPlugins={[remarkGfm]} components={components}>
            {summary}
          </Markdown>
        </section>
      ) : summaryJob?.status === "failed" ? (
        <p className="mb-8 rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">
          总结生成失败：{summaryJob.error}
        </p>
      ) : null}

      {derived.length > 0 && <DerivedList items={derived} onSeek={timeSeek} playable={hasPlayer} />}

      {linkOnly ? (
        <section>
          {body.trim() && <p className="whitespace-pre-line text-foreground/80">{body}</p>}
          {item.kind === "video" && (
            <div id="transcript" className={body.trim() ? "mt-10" : undefined}>
              {transcript}
            </div>
          )}
        </section>
      ) : item.kind === "article" ? (
        <section id="body" className="prose-reading">
          {body.trim() ? (
            <Markdown remarkPlugins={[remarkGfm]} components={bodyComponents}>
              {body}
            </Markdown>
          ) : (
            <p className="text-muted-foreground">
              {item.body_status === "failed" ? "正文抓取失败，请看原链接。" : "正在抓取正文…"}
            </p>
          )}
        </section>
      ) : (
        <>
          {body.trim() && (
            <section id="body" className="prose-reading mb-10">
              <h2 className="!mt-0 font-sans">节目简介</h2>
              <Markdown remarkPlugins={[remarkGfm]} components={components}>
                {body.replace(/\n/g, "  \n")}
              </Markdown>
            </section>
          )}
          <div id="transcript">{transcript}</div>
        </>
      )}
      <PageNav sections={sections} offset={76 + (pinned ? playerHeight : 0)} />
    </main>
  )
}
