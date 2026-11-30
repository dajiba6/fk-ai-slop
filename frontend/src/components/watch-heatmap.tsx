import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react"
import { useQuery } from "@tanstack/react-query"
import { X } from "lucide-react"

import { api, type WatchStats } from "@/lib/api"
import { cn } from "@/lib/utils"

const WEEKS = 53
const CELL = 12
const LEVELS = ["bg-[#e6e6e6]", "bg-[#cfe0fb]", "bg-[#8fb6f4]", "bg-[#5a93ee]", "bg-[#2a63c4]"]
const SLICE_COLORS = ["#3c7eeb", "#f59e0b", "#10b981", "#ef4444", "#8b5cf6", "#ec4899", "#14b8a6"]
const OTHER_COLOR = "#a3a3a3"
const MAX_SLICES = 6
const WEEKDAYS = ["", "一", "", "三", "", "五", ""]

type Day = { key: string; date: Date; total: number; sources: Map<string, number> }
type Slice = { id: string; name: string; n: number; color: string }

function dayKey(date: Date) {
  const m = String(date.getMonth() + 1).padStart(2, "0")
  const d = String(date.getDate()).padStart(2, "0")
  return `${date.getFullYear()}-${m}-${d}`
}

function level(n: number, max: number) {
  if (!n) return 0
  return Math.min(4, Math.ceil((n / Math.max(max, 1)) * 4))
}

function slicesOf(day: Day, names: Record<string, string>): Slice[] {
  const sorted = [...day.sources].sort((a, b) => b[1] - a[1])
  const top = sorted.slice(0, MAX_SLICES).map(([id, n], i) => ({
    id, n, name: names[id] ?? id, color: SLICE_COLORS[i % SLICE_COLORS.length],
  }))
  const rest = sorted.slice(MAX_SLICES).reduce((sum, [, n]) => sum + n, 0)
  return rest ? [...top, { id: "other", name: "其他", n: rest, color: OTHER_COLOR }] : top
}

function arc(cx: number, cy: number, r: number, start: number, end: number) {
  const point = (angle: number) => [cx + r * Math.sin(angle), cy - r * Math.cos(angle)]
  const [x1, y1] = point(start)
  const [x2, y2] = point(end)
  return `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${end - start > Math.PI ? 1 : 0} 1 ${x2} ${y2} Z`
}

function Pie({ slices, total }: { slices: Slice[]; total: number }) {
  const size = 120
  const r = size / 2
  if (slices.length === 1) {
    return (
      <svg width={size} height={size} className="shrink-0">
        <circle cx={r} cy={r} r={r} fill={slices[0].color} />
      </svg>
    )
  }
  const ends = slices.map((_, i) =>
    slices.slice(0, i + 1).reduce((sum, s) => sum + s.n, 0) / total * Math.PI * 2)
  return (
    <svg width={size} height={size} className="shrink-0">
      {slices.map((slice, i) => (
        <path key={slice.id} d={arc(r, r, r, ends[i - 1] ?? 0, ends[i])} fill={slice.color} stroke="#fff" strokeWidth={1.5} />
      ))}
    </svg>
  )
}

function DayPopover({ day, names, anchor, onClose }: {
  day: Day
  names: Record<string, string>
  anchor: { x: number; y: number }
  onClose: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [left, setLeft] = useState(anchor.x)
  useLayoutEffect(() => {
    const width = box.current?.offsetWidth ?? 0
    const parent = box.current?.offsetParent as HTMLElement | null
    const limit = (parent?.clientWidth ?? width) - width - 8
    setLeft(Math.max(8, Math.min(anchor.x - width / 2, limit)))
  }, [anchor.x])
  useEffect(() => {
    const close = (event: PointerEvent) => {
      const target = event.target as HTMLElement
      if (!box.current?.contains(target) && !target.closest("[data-heat-cell]")) onClose()
    }
    const escape = (event: KeyboardEvent) => event.key === "Escape" && onClose()
    document.addEventListener("pointerdown", close)
    document.addEventListener("keydown", escape)
    return () => {
      document.removeEventListener("pointerdown", close)
      document.removeEventListener("keydown", escape)
    }
  }, [onClose])
  const slices = slicesOf(day, names)
  const label = day.date.toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "short" })
  return (
    <div
      ref={box}
      style={{ left, top: anchor.y + 8 }}
      className="absolute z-30 w-[300px] animate-in rounded-2xl border bg-background p-4 shadow-lg fade-in-0 zoom-in-95"
    >
      <div className="flex items-center justify-between">
        <div className="text-sm font-semibold">{label} · 看了 {day.total} 个</div>
        <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground" aria-label="关闭">
          <X className="size-4" />
        </button>
      </div>
      <div className="mt-3 flex items-center gap-4">
        <Pie slices={slices} total={day.total} />
        <ul className="min-w-0 flex-1 space-y-1.5 text-xs">
          {slices.map((slice) => (
            <li key={slice.id} className="flex items-center gap-1.5">
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: slice.color }} />
              <span className="min-w-0 flex-1 truncate" title={slice.name}>{slice.name}</span>
              <span className="tabular-nums text-muted-foreground">{Math.round((slice.n / day.total) * 100)}%</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

export function WatchHeatmap() {
  const stats = useQuery({ queryKey: ["watch-stats"], queryFn: () => api.get<WatchStats>("/api/admin/watch-stats") })
  const [picked, setPicked] = useState<{ key: string; x: number; y: number } | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const wrap = useRef<HTMLDivElement>(null)

  const { weeks, days, max, total, active } = useMemo(() => {
    const days = new Map<string, Day>()
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const first = new Date(today)
    first.setDate(first.getDate() - today.getDay() - (WEEKS - 1) * 7)
    const weeks: Day[][] = []
    for (let w = 0; w < WEEKS; w++) {
      const week: Day[] = []
      for (let d = 0; d < 7; d++) {
        const date = new Date(first)
        date.setDate(first.getDate() + w * 7 + d)
        if (date > today) break
        const day = { key: dayKey(date), date, total: 0, sources: new Map<string, number>() }
        days.set(day.key, day)
        week.push(day)
      }
      weeks.push(week)
    }
    let total = 0
    for (const view of stats.data?.views ?? []) {
      const day = days.get(dayKey(new Date(view.at)))
      if (!day) continue
      day.total += 1
      day.sources.set(view.source, (day.sources.get(view.source) ?? 0) + 1)
      total += 1
    }
    const counts = [...days.values()].map((d) => d.total)
    return { weeks, days, max: Math.max(0, ...counts), total, active: counts.filter(Boolean).length }
  }, [stats.data])

  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth
  }, [stats.data])

  // A label needs about three columns; the partial first month is dropped when the next one follows too soon.
  const starts = weeks.flatMap((week, i) => {
    const start = week[0]?.date
    const previous = weeks[i - 1]?.[0]?.date
    return start && (!previous || start.getMonth() !== previous.getMonth()) ? [i] : []
  })
  const months = weeks.map((week, i) => {
    const at = starts.indexOf(i)
    if (at < 0 || (starts[at + 1] ?? WEEKS) - i < 3) return ""
    return `${week[0].date.getMonth() + 1}月`
  })

  const pick = (day: Day, event: MouseEvent<HTMLButtonElement>) => {
    if (!day.total || !wrap.current) return
    if (picked?.key === day.key) return setPicked(null)
    const cell = event.currentTarget.getBoundingClientRect()
    const base = wrap.current.getBoundingClientRect()
    setPicked({ key: day.key, x: cell.left - base.left + cell.width / 2, y: cell.bottom - base.top })
  }
  const pickedDay = picked ? days.get(picked.key) : undefined

  return (
    <section ref={wrap} className="relative mt-6 rounded-xl bg-card-soft p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="font-semibold">刷视频热力图</div>
        <div className="text-xs text-muted-foreground">
          近一年看了 {total} 个，活跃 {active} 天{max ? `，单日最多 ${max} 个` : ""}
        </div>
      </div>
      <div ref={scroller} className="scrollbar-none -m-1 mt-2 overflow-x-auto p-1">
        <div className="inline-flex gap-[3px] text-[10px] text-muted-foreground">
          <div className="flex flex-col gap-[3px] pt-4 pr-1">
            {WEEKDAYS.map((label, i) => (
              <div key={i} style={{ height: CELL }} className="leading-[12px]">{label}</div>
            ))}
          </div>
          {weeks.map((week, w) => (
            <div key={w} className="flex flex-col gap-[3px]" style={{ width: CELL }}>
              <div className="h-[13px] overflow-visible whitespace-nowrap">{months[w]}</div>
              {week.map((day) => (
                <button
                  key={day.key}
                  type="button"
                  data-heat-cell
                  onClick={(event) => pick(day, event)}
                  title={`${day.key}：${day.total} 个`}
                  style={{ width: CELL, height: CELL }}
                  className={cn(
                    "rounded-[3px] transition-shadow",
                    LEVELS[level(day.total, max)],
                    day.total ? "cursor-pointer hover:ring-2 hover:ring-[#3c7eeb]/40" : "cursor-default",
                    picked?.key === day.key && "ring-2 ring-[#3c7eeb]",
                  )}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-2 flex items-center justify-end gap-1 text-[10px] text-muted-foreground">
        少
        {LEVELS.map((cls) => <span key={cls} style={{ width: CELL - 2, height: CELL - 2 }} className={cn("rounded-[2px]", cls)} />)}
        多
      </div>
      {pickedDay && picked && (
        <DayPopover
          key={picked.key}
          day={pickedDay}
          names={stats.data?.sources ?? {}}
          anchor={picked}
          onClose={() => setPicked(null)}
        />
      )}
    </section>
  )
}