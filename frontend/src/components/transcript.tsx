import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"

import type { Paragraph } from "@/lib/api"
import { clock } from "@/lib/format"
import { cn } from "@/lib/utils"

type Chapter = { start: number; title: string | null }

const SUMMARY_HEADING = /^##\s+(.+?)\s*\[[\d:]+\]\(#t=(\d+)\)\s*$/gm

/** The video's own chapters first, then the AI summary's sections, then plain time marks. */
function chaptersFor(paragraphs: Paragraph[], summary: string | null, duration: number): Chapter[] {
  const own = paragraphs.filter((p) => p.heading).map((p) => ({ start: p.start, title: p.heading }))
  if (own.length >= 2) return own
  const fromSummary = [...(summary ?? "").matchAll(SUMMARY_HEADING)]
    .map((match) => ({ start: Number(match[2]), title: match[1] }))
    .sort((a, b) => a.start - b.start)
  if (fromSummary.length >= 2) return fromSummary
  const step = duration > 40 * 60 ? 300 : duration > 15 * 60 ? 120 : 60
  const marks: Chapter[] = []
  for (let start = 0; start < duration; start += step) marks.push({ start, title: null })
  return marks.length >= 3 ? marks : []
}

/** Index of the paragraph that holds `seconds`. */
function paragraphAt(paragraphs: Paragraph[], seconds: number) {
  let index = 0
  paragraphs.forEach((p, i) => {
    if (p.start <= seconds + 0.5) index = i
  })
  return index
}

function keepVisible(container: HTMLElement | null, el: HTMLElement | undefined, horizontal = false) {
  if (!container || !el) return
  if (horizontal) {
    const left = el.offsetLeft
    if (left < container.scrollLeft || left + el.offsetWidth > container.scrollLeft + container.clientWidth)
      container.scrollLeft = left - (container.clientWidth - el.offsetWidth) / 2
    return
  }
  const top = el.offsetTop
  if (top < container.scrollTop || top + el.offsetHeight > container.scrollTop + container.clientHeight)
    container.scrollTop = top - (container.clientHeight - el.offsetHeight) / 2
}

export function TranscriptBlock({
  paragraphs,
  summary,
  duration,
  onSeek,
  badge,
  maxHeight,
}: {
  paragraphs: Paragraph[]
  summary: string | null
  duration: number | null | undefined
  onSeek: ((seconds: number) => void) | null
  badge?: string
  maxHeight?: string
}) {
  const end = duration || paragraphs[paragraphs.length - 1]?.start || 0
  const chapters = useMemo(() => chaptersFor(paragraphs, summary, end), [paragraphs, summary, end])
  const chapterParagraph = useMemo(
    () => chapters.map((chapter) => paragraphAt(paragraphs, chapter.start)),
    [chapters, paragraphs],
  )
  // A titled chapter's heading sits above the paragraph it starts in.
  const headingAt = useMemo(() => {
    const map = new Map<number, Chapter>()
    chapters.forEach((chapter, i) => {
      if (chapter.title && !map.has(chapterParagraph[i])) map.set(chapterParagraph[i], chapter)
    })
    return map
  }, [chapters, chapterParagraph])

  const text = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLElement>(null)
  const chips = useRef<HTMLDivElement>(null)
  const blocks = useRef<(HTMLElement | null)[]>([])
  const railItems = useRef<(HTMLButtonElement | null)[]>([])
  const chipItems = useRef<(HTMLButtonElement | null)[]>([])
  const [active, setActive] = useState(0)

  useEffect(() => {
    const box = text.current
    if (!box || chapters.length === 0) return
    let frame = 0
    const sync = () => {
      frame = 0
      const top = box.scrollTop + 40
      let current = 0
      chapterParagraph.forEach((at, i) => {
        const el = blocks.current[at]
        if (el && el.offsetTop <= top) current = i
      })
      setActive(current)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(sync)
    }
    sync()
    box.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      box.removeEventListener("scroll", onScroll)
      cancelAnimationFrame(frame)
    }
  }, [chapters, chapterParagraph])

  useEffect(() => {
    keepVisible(rail.current, railItems.current[active] ?? undefined)
    keepVisible(chips.current, chipItems.current[active] ?? undefined, true)
  }, [active])

  const jump = (i: number) => {
    const el = blocks.current[chapterParagraph[i]]
    if (el && text.current) text.current.scrollTo({ top: el.offsetTop - 8, behavior: "smooth" })
  }

  const hasRail = chapters.length > 0
  const style: CSSProperties = { maxHeight: maxHeight ?? "min(68vh, 600px)" }

  return (
    <section className="overflow-hidden rounded-xl bg-card-soft">
      <div className="flex items-center gap-2 border-b border-black/5 px-4 py-3">
        <h2 className="font-sans text-base font-bold">逐字稿</h2>
        {badge && <span className="rounded bg-black/5 px-1.5 py-px text-xs font-medium">{badge}</span>}
      </div>
      {hasRail && (
        <div ref={chips} className="scrollbar-none relative flex gap-1.5 overflow-x-auto border-b border-black/5 px-3 py-2 sm:hidden">
          {chapters.map((chapter, i) => (
            <button
              key={chapter.start}
              ref={(el) => {
                chipItems.current[i] = el
              }}
              onClick={() => jump(i)}
              className={cn(
                "h-[30px] max-w-[15em] flex-none truncate rounded-full bg-background px-3 text-[12.5px] text-muted-foreground",
                i === active && "bg-foreground text-background",
              )}
            >
              {chapter.title ?? clock(chapter.start)}
            </button>
          ))}
        </div>
      )}
      <div className="flex" style={style}>
        {hasRail && (
          <nav
            ref={rail}
            className={cn(
              "scrollbar-none relative hidden flex-none overflow-y-auto border-r border-black/5 p-1.5 sm:block",
              chapters.some((c) => c.title) ? "w-[168px]" : "w-[84px]",
            )}
          >
            {chapters.map((chapter, i) => (
              <button
                key={chapter.start}
                ref={(el) => {
                  railItems.current[i] = el
                }}
                onClick={() => jump(i)}
                className={cn(
                  "block w-full rounded-lg px-2.5 py-[7px] text-left text-[13px] leading-snug text-muted-foreground hover:bg-black/[0.04] hover:text-foreground",
                  i === active && "bg-background font-semibold text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)] hover:bg-background",
                )}
              >
                <span
                  className={cn(
                    "block text-[11px] font-normal text-[#a3a3a3] tabular-nums",
                    i === active && "text-accent-brand",
                    !chapter.title && "text-[12.5px]",
                  )}
                >
                  {clock(chapter.start)}
                </span>
                {chapter.title}
              </button>
            ))}
          </nav>
        )}
        <div
          ref={text}
          className={cn("prose-reading relative min-w-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-2", hasRail ? "pb-[40vh]" : "pb-4")}
        >
          {paragraphs.map((p, i) => {
            const chapter = headingAt.get(i)
            return (
              <div
                key={p.start}
                ref={(el) => {
                  blocks.current[i] = el
                }}
              >
                {chapter?.title && (
                  <h3 className={cn("!mb-1 font-sans !text-[13px]", i === 0 ? "!mt-2" : "!mt-7")}>
                    {chapter.title}
                    <span className="ml-1.5 font-medium text-muted-foreground tabular-nums">{clock(chapter.start)}</span>
                  </h3>
                )}
                <p className="!mb-0 py-2.5">
                  {onSeek ? (
                    <a
                      href={`#t=${Math.floor(p.start)}`}
                      onClick={(event) => {
                        event.preventDefault()
                        onSeek(Math.floor(p.start))
                      }}
                      className="mr-2 font-sans text-[13px] font-semibold text-accent-brand no-underline tabular-nums"
                    >
                      {clock(p.start)}
                    </a>
                  ) : (
                    <span className="mr-2 font-sans text-[13px] font-semibold text-muted-foreground tabular-nums">
                      {clock(p.start)}
                    </span>
                  )}
                  {p.text}
                </p>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
