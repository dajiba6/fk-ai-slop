import { Link } from "react-router"
import { ChevronRight, Play, ScrollText, Telescope } from "lucide-react"

import type { DerivedParent, DerivedRef } from "@/lib/api"
import { clockSpan } from "@/lib/format"
import { cn } from "@/lib/utils"

/** Follow-up articles under the summary: a time pill that seeks, and a title that opens the article. */
export function DerivedList({
  items,
  onSeek,
  playable,
}: {
  items: DerivedRef[]
  onSeek: ((seconds: number) => void) | null
  /** False when the time pill scrolls the transcript rather than playing. */
  playable: boolean
}) {
  return (
    <section id="derived" className="mb-10 scroll-mt-20">
      <div className="flex items-baseline gap-2 font-sans text-xs font-bold tracking-widest text-accent-brand uppercase">
        延伸调查
        <span className="font-medium tracking-normal text-muted-foreground tabular-nums">{items.length}</span>
      </div>
      <ul className="divide-y divide-black/[0.06]">
        {items.map((d) => {
          const span = clockSpan(d.start, d.end)
          return (
            <li key={d.id} className="py-4">
              {span &&
                (onSeek ? (
                  <button
                    title={playable ? "从这里开始播放" : "在逐字稿中查看"}
                    onClick={() => onSeek(d.start!)}
                    className="mb-1.5 inline-flex items-center gap-1 rounded-full bg-accent-brand/10 py-0.5 pr-2 pl-1.5 font-sans text-xs font-semibold text-accent-brand tabular-nums hover:bg-accent-brand/15"
                  >
                    {playable ? <Play className="size-3 fill-current" /> : <ScrollText className="size-3" />}
                    {span}
                  </button>
                ) : (
                  <div className="mb-1.5 font-sans text-xs font-semibold text-muted-foreground tabular-nums">{span}</div>
                ))}
              <Link to={`/p/${d.id}`} className="group flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="font-serif text-[19px] leading-snug font-bold group-hover:text-accent-brand">
                    {d.title}
                  </div>
                  {d.subtitle && (
                    <p className="mt-1 line-clamp-2 text-[15px] leading-normal text-muted-foreground">{d.subtitle}</p>
                  )}
                </div>
                <ChevronRight className="mt-1 size-4 flex-none text-muted-foreground/60 group-hover:text-accent-brand" />
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** Above a derived article's title: where it came from, linked back to the exact moment. */
export function DerivedKicker({ parent }: { parent: DerivedParent }) {
  const span = clockSpan(parent.start, parent.end)
  return (
    <Link
      to={`/p/${parent.id}${parent.start != null ? `#t=${parent.start}` : ""}`}
      className="group mb-6 flex items-center gap-3 rounded-xl bg-card-soft p-2 pr-3 transition-colors hover:bg-black/[0.06]"
    >
      {parent.has_thumb ? (
        <img src={`/thumb/${parent.id}`} alt="" className="h-11 w-[66px] flex-none rounded-lg object-cover" />
      ) : (
        <span className="flex h-11 w-11 flex-none items-center justify-center rounded-lg bg-black/5 text-muted-foreground">
          <Telescope className="size-4" />
        </span>
      )}
      <div className="min-w-0 flex-1 text-sm leading-snug">
        <div className="text-xs text-muted-foreground">
          延伸自{span && <span className="tabular-nums"> · {span}</span>}
        </div>
        <div className="truncate font-semibold group-hover:text-accent-brand">{parent.title}</div>
      </div>
      <ChevronRight className="size-4 flex-none text-muted-foreground/60 group-hover:text-accent-brand" />
    </Link>
  )
}

/** In the transcript, where a derived article's stretch begins. */
export function DerivedChip({ item, className }: { item: DerivedRef; className?: string }) {
  return (
    <Link
      to={`/p/${item.id}`}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full bg-accent-brand/10 px-2.5 py-1 font-sans text-xs font-medium text-accent-brand no-underline hover:bg-accent-brand/15",
        className,
      )}
    >
      <Telescope className="size-3.5 flex-none" />
      <span className="truncate">延伸调查 · {item.title}</span>
    </Link>
  )
}
