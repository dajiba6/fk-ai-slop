import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type Ref,
} from "react"

import { DerivedChip } from "@/components/derived"
import type { DerivedRef, Paragraph } from "@/lib/api"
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

function ChapterButton({
  chapter,
  active,
  className,
  ...props
}: ComponentProps<"button"> & { chapter: Chapter; active: boolean }) {
  return (
    <button
      {...props}
      className={cn(
        "block rounded-lg px-2.5 py-[7px] text-left text-[13px] leading-snug text-muted-foreground hover:bg-black/[0.04] hover:text-foreground",
        active && "bg-background font-semibold text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)] hover:bg-background",
        className,
      )}
    >
      <span
        className={cn(
          "block text-[11px] font-normal text-[#a3a3a3] tabular-nums",
          active && "text-accent-brand",
          !chapter.title && "text-[12.5px]",
        )}
      >
        {clock(chapter.start)}
      </span>
      {chapter.title && <span className="title">{chapter.title}</span>}
    </button>
  )
}

/** "1.2 万字" / "3,400 字"; mostly-Latin transcripts count words (词) instead of characters. */
function lengthLabel(paragraphs: Paragraph[]) {
  let cjk = 0
  let latin = 0
  for (const p of paragraphs) {
    cjk += p.text.match(/[\u3400-\u9fff\uf900-\ufaff]/g)?.length ?? 0
    latin += p.text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)?.length ?? 0
  }
  const count = cjk + latin
  if (!count) return null
  const unit = latin > cjk ? "词" : "字"
  return count >= 10000 ? `${(count / 10000).toFixed(1)} 万${unit}` : `${count.toLocaleString()} ${unit}`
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

/** Without a player, a time link brings the transcript to that moment instead. */
export type TranscriptHandle = { reveal: (seconds: number) => void }

export function TranscriptBlock({
  paragraphs,
  summary,
  duration,
  onSeek,
  maxHeight,
  derived = [],
  ref,
}: {
  paragraphs: Paragraph[]
  summary: string | null
  duration: number | null | undefined
  onSeek: ((seconds: number) => void) | null
  maxHeight?: string
  derived?: DerivedRef[]
  ref?: Ref<TranscriptHandle>
}) {
  const length = useMemo(() => lengthLabel(paragraphs), [paragraphs])
  // Paragraphs a derived article covers get a quiet rule; its link sits where the stretch begins.
  const spans = useMemo(() => {
    const timed = derived.filter((d) => d.start != null && d.end != null)
    const startsAt = new Map<number, DerivedRef[]>()
    for (const d of timed) {
      const at = paragraphAt(paragraphs, d.start!)
      startsAt.set(at, [...(startsAt.get(at) ?? []), d])
    }
    const covered = paragraphs.map((p, i) =>
      timed.some((d) => (p.start >= d.start! || paragraphAt(paragraphs, d.start!) === i) && p.start < d.end!),
    )
    return { startsAt, covered }
  }, [derived, paragraphs])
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
  // While a jump animates, the target stays highlighted instead of every chapter it passes.
  const jumping = useRef<{ top: number; timer: number } | null>(null)

  useEffect(() => {
    const box = text.current
    if (!box || chapters.length === 0) return
    let frame = 0
    const release = () => {
      if (!jumping.current) return
      clearTimeout(jumping.current.timer)
      jumping.current = null
    }
    const sync = () => {
      frame = 0
      if (jumping.current) {
        if (Math.abs(box.scrollTop - jumping.current.top) < 2) release()
        return
      }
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
    box.addEventListener("scrollend", release)
    box.addEventListener("wheel", release, { passive: true })
    box.addEventListener("touchstart", release, { passive: true })
    return () => {
      box.removeEventListener("scroll", onScroll)
      box.removeEventListener("scrollend", release)
      box.removeEventListener("wheel", release)
      box.removeEventListener("touchstart", release)
      cancelAnimationFrame(frame)
      release()
    }
  }, [chapters, chapterParagraph])

  useEffect(() => {
    keepVisible(rail.current, railItems.current[active] ?? undefined)
    keepVisible(chips.current, chipItems.current[active] ?? undefined, true)
  }, [active])

  const scrollToParagraph = (index: number, chapter: number) => {
    const box = text.current
    const el = blocks.current[index]
    if (!box || !el) return
    const top = Math.max(0, Math.min(el.offsetTop - 8, box.scrollHeight - box.clientHeight))
    if (jumping.current) clearTimeout(jumping.current.timer)
    jumping.current = { top, timer: window.setTimeout(() => (jumping.current = null), 1500) }
    setActive(chapter)
    box.scrollTo({ top, behavior: "smooth" })
  }
  const jump = (i: number) => scrollToParagraph(chapterParagraph[i], i)

  const section = useRef<HTMLElement>(null)
  const [flash, setFlash] = useState<number | null>(null)
  const flashTimer = useRef(0)
  useEffect(() => () => clearTimeout(flashTimer.current), [])
  useImperativeHandle(ref, () => ({
    reveal(seconds) {
      const index = paragraphAt(paragraphs, seconds)
      let chapter = 0
      chapterParagraph.forEach((at, i) => {
        if (at <= index) chapter = i
      })
      section.current?.scrollIntoView({ behavior: "smooth", block: "start" })
      scrollToParagraph(index, chapter)
      setFlash(index)
      clearTimeout(flashTimer.current)
      flashTimer.current = window.setTimeout(() => setFlash(null), 1800)
    },
  }))

  const hasRail = chapters.length > 0
  const style: CSSProperties = { maxHeight: maxHeight ?? "min(68vh, 600px)" }

  return (
    <section ref={section} className="scroll-mt-20 overflow-hidden rounded-xl bg-card-soft">
      <div className="flex items-center gap-2 border-b border-black/5 px-4 py-3">
        <h2 className="font-sans text-base font-bold">逐字稿</h2>
        {length && <span className="rounded bg-black/5 px-1.5 py-px text-xs font-medium tabular-nums">{length}</span>}
      </div>
      {hasRail && (
        <div ref={chips} className="scrollbar-none relative flex gap-1 overflow-x-auto border-b border-black/5 p-1.5 sm:hidden">
          {chapters.map((chapter, i) => (
            <ChapterButton
              key={chapter.start}
              ref={(el) => {
                chipItems.current[i] = el
              }}
              chapter={chapter}
              active={i === active}
              onClick={() => jump(i)}
              className={cn("flex-none [&_.title]:line-clamp-2", chapter.title ? "w-[10.5em]" : "w-auto")}
            />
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
              <ChapterButton
                key={chapter.start}
                ref={(el) => {
                  railItems.current[i] = el
                }}
                chapter={chapter}
                active={i === active}
                onClick={() => jump(i)}
                className="w-full"
              />
            ))}
          </nav>
        )}
        <div
          ref={text}
          className={cn("prose-reading relative min-w-0 flex-1 overflow-y-auto px-5 pt-2", hasRail ? "pb-[40vh]" : "pb-4")}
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
                {spans.startsAt.get(i)?.map((d) => <DerivedChip key={d.id} item={d} className="mt-3" />)}
                <p
                  className={cn(
                    "!mb-0 py-2.5 transition-colors duration-700",
                    spans.covered[i] && "-ml-3.5 border-l-2 border-accent-brand/30 pl-3",
                    flash === i && "bg-accent-brand/10",
                  )}
                >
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
