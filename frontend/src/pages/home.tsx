import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { Link, useLocation, useSearchParams } from "react-router"
import { Check, EyeOff, LayoutGrid, ListTodo, Shuffle, Star, ThumbsDown, Users, X, type LucideIcon } from "lucide-react"

import { Avatar } from "@/components/avatar"
import { FeedGrid, FeedSkeleton } from "@/components/feed"
import {
  captureHomeSpot,
  homeCard,
  isHomeReturn,
  pinHomeCard,
  setHomePin,
  writeHomeSpot,
  readHomeSpot,
  type HomeSpot,
} from "@/lib/home-spot"
import { useAdmin, usePagedFeed, useSources } from "@/lib/hooks"
import { ICON_BUTTON as PILL, ICON_BUTTON_ACTIVE as PILL_ACTIVE, cn } from "@/lib/utils"

function Pills({
  links,
  extra,
  panel,
}: {
  links: { to: string; label: string; icon: LucideIcon; active: boolean }[]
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
        className="scrollbar-none flex gap-1 overflow-x-auto"
        style={{ maskImage: fade, WebkitMaskImage: fade }}
      >
        {links.map((link) => (
          <Link
            key={link.to}
            to={link.to}
            data-active={link.active}
            title={link.label}
            aria-label={link.label}
            className={cn(PILL, link.active && PILL_ACTIVE)}
          >
            <link.icon />
          </Link>
        ))}
        {extra}
      </nav>
      {panel}
    </div>
  )
}

export function HomePage() {
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const admin = useAdmin()
  const [picking, setPicking] = useState(false)
  const filterBox = useRef<HTMLDivElement>(null)
  const [returnSpot] = useState<HomeSpot | null>(() => (isHomeReturn(location.state) ? readHomeSpot() : null))
  const skipRecord = useRef(returnSpot !== null)
  const settled = useRef(false)
  const visitKey = useRef<string | null>(null)
  const correcting = useRef(false)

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
  const selected = source.split(",").filter(Boolean)
  const sources = useSources()
  const feed = usePagedFeed("/api/feed", { tab, source, shuffle })
  const pages = feed.data?.pages.length ?? 0
  const firstId = feed.items[0]?.id
  const returning = returnSpot !== null && location.search === returnSpot.search
  const anchorReady = returning && feed.items.some((item) => item.id === returnSpot.anchorId)

  const record = useCallback(() => {
    if (skipRecord.current) return
    const spot = captureHomeSpot(location.search, pages, filterBox.current)
    if (spot) writeHomeSpot(spot)
  }, [location.search, pages])

  useEffect(() => {
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        record()
      })
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", onScroll)
      record()
    }
  }, [record])

  useEffect(() => {
    record()
  }, [record, feed.items.length, firstId])

  const pending = feed.isPending
  const fetchingNext = feed.isFetchingNextPage
  const hasNext = feed.hasNextPage
  const fetchNext = feed.fetchNextPage
  useEffect(() => {
    if (!returnSpot || location.search !== returnSpot.search || settled.current || pending || fetchingNext) return
    if (anchorReady || pages >= returnSpot.pages || !hasNext) {
      if (!anchorReady) skipRecord.current = false
      return
    }
    void fetchNext()
  }, [returnSpot, location.search, pages, anchorReady, pending, fetchingNext, hasNext, fetchNext])

  useLayoutEffect(() => {
    if (!returnSpot || location.search !== returnSpot.search || settled.current) {
      setHomePin(null)
      return
    }
    const apply = () => {
      const placed = pinHomeCard(returnSpot)
      if (placed) skipRecord.current = false
      return placed
    }
    setHomePin(apply)
    // The navigation commit lets scroll restoration run after this effect; HomeReturnScroll pins then.
    // A later commit, once the card's page has loaded, has to pin itself.
    const sameVisit = visitKey.current === location.key
    visitKey.current = location.key
    if (sameVisit && anchorReady) apply()
    return () => setHomePin(null)
  }, [returnSpot, location.key, location.search, anchorReady])

  useEffect(() => {
    if (returnSpot && location.search === returnSpot.search && homeCard(returnSpot.anchorId)) settled.current = true
  }, [returnSpot, anchorReady, location.key, location.search])

  useEffect(() => {
    if (!returnSpot || location.search !== returnSpot.search || !anchorReady || correcting.current) return
    const feedEl = document.querySelector("[data-home-feed]")
    if (!feedEl) return
    correcting.current = true
    let own = false
    const correct = () => {
      own = true
      pinHomeCard(returnSpot)
      own = false
    }
    const onScroll = () => {
      if (!own) end()
    }
    const observer = new ResizeObserver(correct)
    const end = () => {
      observer.disconnect()
      window.removeEventListener("scroll", onScroll)
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    observer.observe(feedEl)
    const timer = window.setTimeout(end, 1500)
    return () => {
      clearTimeout(timer)
      end()
    }
  }, [returnSpot, anchorReady, location.search])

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
      icon: LayoutGrid,
      active: tab === "all",
    },
    ...(admin
      ? [
          {
            to: href({ tab: "unread" }),
            label: "未看",
            icon: EyeOff,
            active: tab === "unread",
          },
          {
            to: href({ tab: "later" }),
            label: "稍后看",
            icon: ListTodo,
            active: tab === "later",
          },
          {
            to: href({ tab: "favorite" }),
            label: "收藏",
            icon: Star,
            active: tab === "favorite",
          },
          {
            to: href({ tab: "useless" }),
            label: "没用",
            icon: ThumbsDown,
            active: tab === "useless",
          },
        ]
      : []),
  ]

  const creators = sources.data ?? []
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
                s.removed && !on && "text-muted-foreground",
                on && "border-foreground bg-foreground/5 font-semibold text-foreground hover:border-foreground",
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
    <main
      className="mx-auto max-w-[1440px] px-4 pt-2 pb-24 sm:px-6"
      onPointerDownCapture={record}
    >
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
                  title={creatorLabel}
                  aria-label={creatorLabel}
                  className={cn(PILL, (picking || selected.length > 0) && PILL_ACTIVE)}
                >
                  <Users />
                  {selected.length > 0 && (
                    <span className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-foreground text-[10px] font-semibold text-background">
                      {selected.length}
                    </span>
                  )}
                </button>
              )}
              <button
                onClick={reshuffle}
                title={shuffle ? "重新洗牌" : "随机排列"}
                aria-label={shuffle ? "重新洗牌" : "随机排列"}
                className={cn(PILL, shuffle && PILL_ACTIVE)}
              >
                <Shuffle />
              </button>
              {shuffle && (
                <button onClick={() => setShuffle(null)} title="按时间排序" aria-label="按时间排序" className={PILL}>
                  <X />
                </button>
              )}
            </>
          }
        />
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
          ) : tab === "useless" ? (
            "还没有标记为没用的内容。"
          ) : selected.length ? (
            "选中的博主还没有内容。"
          ) : (
            <>
              还没有内容。到
              <Link to="/admin" className="underline underline-offset-4">
                来源
              </Link>
              添加频道、UP 主、苹果播客或 RSS。
            </>
          )}
        </p>
      )}
    </main>
  )
}
