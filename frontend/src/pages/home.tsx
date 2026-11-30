import { useEffect, useRef, useState, type ReactNode } from "react"
import { Link, useSearchParams } from "react-router"
import { useQuery } from "@tanstack/react-query"
import { Check, ChevronDown, Shuffle, X } from "lucide-react"

import { Avatar } from "@/components/avatar"
import { FeedGrid, FeedSkeleton } from "@/components/feed"
import { api, type TopicCount } from "@/lib/api"
import { useAdmin, usePagedFeed, useSources } from "@/lib/hooks"
import { cn } from "@/lib/utils"

const PILL =
  "inline-flex h-10 flex-none items-center gap-1.5 rounded-full border px-[18px] text-sm font-medium whitespace-nowrap hover:border-[#c8c8c8]"
const PILL_ACTIVE = "border-foreground bg-foreground font-semibold text-background hover:border-foreground"

function Pills({
  links,
  extra,
  panel,
}: {
  links: { to: string; label: string; active: boolean }[]
  extra?: ReactNode
  panel?: ReactNode
}) {
  const strip = useRef<HTMLElement>(null)
  const [edges, setEdges] = useState({ start: true, end: true })

  const sync = () => {
    const el = strip.current
    if (!el) return
    const start = el.scrollLeft <= 4
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4
    setEdges((old) => (old.start === start && old.end === end ? old : { start, end }))
  }
  useEffect(sync)

  useEffect(() => {
    const el = strip.current
    if (!el) return
    const active = el.querySelector<HTMLElement>("[data-active=true]")
    if (active) el.scrollLeft = active.offsetLeft - (el.clientWidth - active.offsetWidth) / 2
  }, [links.length])

  useEffect(() => {
    const el = strip.current
    if (!el) return
    const wheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      const max = el.scrollWidth - el.clientWidth
      if ((event.deltaY < 0 && el.scrollLeft <= 0) || (event.deltaY > 0 && el.scrollLeft >= max)) return
      event.preventDefault()
      el.scrollLeft += event.deltaY
    }
    const resize = new ResizeObserver(sync)
    resize.observe(el)
    el.addEventListener("scroll", sync, { passive: true })
    el.addEventListener("wheel", wheel, { passive: false })
    return () => {
      resize.disconnect()
      el.removeEventListener("scroll", sync)
      el.removeEventListener("wheel", wheel)
    }
  }, [])

  const fade = `linear-gradient(to right, ${edges.start ? "#000" : "transparent"}, #000 48px, #000 calc(100% - 48px), ${edges.end ? "#000" : "transparent"})`
  return (
    <div className="relative py-2">
      <nav
        ref={strip}
        className="scrollbar-none flex gap-2 overflow-x-auto"
        style={{ maskImage: fade, WebkitMaskImage: fade }}
      >
        {links.map((link) => (
          <Link key={link.to} to={link.to} data-active={link.active} className={cn(PILL, link.active && PILL_ACTIVE)}>
            {link.label}
          </Link>
        ))}
        {extra}
      </nav>
      {panel}
    </div>
  )
}

export function HomePage() {
  const [params, setParams] = useSearchParams()
  const admin = useAdmin()
  const [picking, setPicking] = useState(false)
  const filterBox = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!picking) return
    const close = (event: PointerEvent) => {
      if (!filterBox.current?.contains(event.target as Node)) setPicking(false)
    }
    document.addEventListener("pointerdown", close)
    return () => document.removeEventListener("pointerdown", close)
  }, [picking])
  const tab = params.get("tab") ?? "all"
  const source = params.get("source") ?? ""
  const shuffle = params.get("shuffle") ?? ""
  const topic = params.get("topic") ?? ""
  const selected = source.split(",").filter(Boolean)
  const sources = useSources()
  const topics = useQuery({ queryKey: ["topics"], queryFn: () => api.get<TopicCount[]>("/api/topics") })
  const feed = usePagedFeed("/api/feed", { tab, source, shuffle, topic })

  const setShuffle = (seed: string | null) => {
    const next = new URLSearchParams(params)
    if (seed) next.set("shuffle", seed)
    else next.delete("shuffle")
    setParams(next)
    window.scrollTo({ top: 0 })
  }
  const reshuffle = () => setShuffle(Math.random().toString(36).slice(2, 8))

  const href = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    const text = next.toString()
    return text ? `/?${text}` : "/"
  }
  const links = [
    {
      to: href({ tab: null }),
      label: "全部",
      active: tab === "all",
    },
    ...(admin
      ? [
          {
            to: href({ tab: "unread" }),
            label: "未看",
            active: tab === "unread",
          },
          {
            to: href({ tab: "later" }),
            label: "稍后看",
            active: tab === "later",
          },
          {
            to: href({ tab: "favorite" }),
            label: "收藏",
            active: tab === "favorite",
          },
        ]
      : []),
  ]

  const creators = (sources.data ?? []).filter((s) => !s.removed || selected.includes(s.id))
  const setSelected = (ids: string[]) => {
    const next = new URLSearchParams(params)
    if (ids.length) next.set("source", ids.join(","))
    else next.delete("source")
    setParams(next)
  }
  const toggle = (id: string) =>
    setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  const creatorLabel =
    selected.length === 0
      ? "博主"
      : selected.length === 1
        ? (creators.find((s) => s.id === selected[0])?.name ?? "博主")
        : `博主 · ${selected.length}`

  const panel = picking && (
    <div className="absolute inset-x-0 top-full z-30 mt-2 rounded-2xl border bg-background p-3 shadow-lg sm:right-auto sm:w-[560px]">
      <div className="flex flex-wrap gap-2">
        {creators.map((s) => {
          const on = selected.includes(s.id)
          return (
            <button
              key={s.id}
              onClick={() => toggle(s.id)}
              aria-pressed={on}
              className={cn(
                "inline-flex h-9 items-center gap-2 rounded-full border py-1 pr-3.5 pl-1.5 text-sm hover:border-[#c8c8c8]",
                on && "border-foreground bg-foreground/5 font-semibold hover:border-foreground",
              )}
            >
              <Avatar name={s.name} seed={s.id} className="size-6 text-[11px]" />
              {s.name}
              {on && <Check className="size-4" />}
            </button>
          )
        })}
      </div>
      {selected.length > 0 && (
        <div className="mt-3 flex items-center gap-4 text-sm text-muted-foreground">
          <span>已选 {selected.length} 位</span>
          <button onClick={() => setSelected([])} className="hover:text-foreground">
            清空
          </button>
        </div>
      )}
    </div>
  )

  return (
    <main className="mx-auto max-w-[1440px] px-4 pt-2 pb-24 sm:px-6">
      <div
        ref={filterBox}
        className="sticky top-16 z-20 -mx-4 mb-3 bg-background/95 px-4 backdrop-blur sm:-mx-6 sm:px-6"
      >
        <Pills
          links={links}
          panel={panel}
          extra={
            <>
              {creators.length > 0 && (
                <button
                  onClick={() => setPicking(!picking)}
                  aria-expanded={picking}
                  className={cn(PILL, selected.length > 0 && PILL_ACTIVE)}
                >
                  {creatorLabel}
                  <ChevronDown className={cn("size-4 transition-transform", picking && "rotate-180")} />
                </button>
              )}
              {shuffle ? (
                <span className={cn(PILL, PILL_ACTIVE, "gap-0 pr-1.5")}>
                  <button onClick={reshuffle} title="重新洗牌" className="inline-flex items-center gap-1.5">
                    <Shuffle className="size-4" />
                    随机
                  </button>
                  <button
                    onClick={() => setShuffle(null)}
                    aria-label="按时间排序"
                    title="按时间排序"
                    className="ml-1.5 flex size-7 items-center justify-center rounded-full hover:bg-background/20"
                  >
                    <X className="size-4" />
                  </button>
                </span>
              ) : (
                <button onClick={reshuffle} title="随机排列" className={PILL}>
                  <Shuffle className="size-4" />
                  随机
                </button>
              )}
            </>
          }
        />
        {(topics.data?.length ?? 0) > 0 && (
          <nav className="scrollbar-none flex gap-1.5 overflow-x-auto pb-2">
            {topics.data!.map((t) => {
              const on = t.tag === topic
              return (
                <Link
                  key={t.tag}
                  to={href({ topic: on ? null : t.tag })}
                  aria-pressed={on}
                  className={cn(
                    "inline-flex h-7 flex-none items-center gap-1 rounded-full px-3 text-xs whitespace-nowrap text-muted-foreground hover:text-foreground",
                    on ? "bg-accent-brand/10 font-semibold text-accent-brand hover:text-accent-brand" : "bg-card-soft",
                  )}
                >
                  #{t.tag}
                  <span className="tabular-nums opacity-60">{t.n}</span>
                </Link>
              )
            })}
          </nav>
        )}
      </div>
      {feed.isPending ? (
        <FeedSkeleton />
      ) : feed.isError ? (
        <p className="py-16 text-center text-muted-foreground">{feed.error.message}</p>
      ) : feed.items.length ? (
        <FeedGrid
          items={feed.items}
          hasMore={feed.hasNextPage}
          loadingMore={feed.isFetchingNextPage}
          onMore={() => feed.fetchNextPage()}
        />
      ) : (
        <p className="py-16 text-center text-muted-foreground">
          {tab === "later" ? (
            "还没有标记“稍后看”的内容。"
          ) : tab === "unread" ? (
            "都看完了。"
          ) : tab === "favorite" ? (
            "还没有收藏的内容。"
          ) : topic ? (
            `筛选条件下没有「${topic}」的内容。`
          ) : selected.length ? (
            "选中的博主还没有内容。"
          ) : (
            <>
              还没有内容。到
              <Link to="/admin" className="underline underline-offset-4">
                来源
              </Link>
              添加频道、UP 主或 RSS。
            </>
          )}
        </p>
      )}
    </main>
  )
}
