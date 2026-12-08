import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { curveMonotoneX } from "d3-shape"

import { Area } from "@/components/charts/area"
import { AreaChart } from "@/components/charts/area-chart"
import { Bar } from "@/components/charts/bar"
import { BarChart } from "@/components/charts/bar-chart"
import { BarXAxis } from "@/components/charts/bar-x-axis"
import { BarYAxis } from "@/components/charts/bar-y-axis"
import { ComposedChart } from "@/components/charts/composed-chart"
import { FunnelChart } from "@/components/charts/funnel-chart"
import { Grid } from "@/components/charts/grid"
import { Line } from "@/components/charts/line"
import { LineChart } from "@/components/charts/line-chart"
import { PieCenter } from "@/components/charts/pie-center"
import { PieChart } from "@/components/charts/pie-chart"
import { PieSlice } from "@/components/charts/pie-slice"
import { RadarArea } from "@/components/charts/radar-area"
import { RadarAxis } from "@/components/charts/radar-axis"
import { RadarChart } from "@/components/charts/radar-chart"
import { RadarGrid } from "@/components/charts/radar-grid"
import { RadarLabels } from "@/components/charts/radar-labels"
import { SankeyChart, SankeyLink, SankeyNode, SankeyTooltip } from "@/components/charts/sankey"
import { SeriesBar } from "@/components/charts/series-bar"
import { ChartTooltip, type TooltipRow } from "@/components/charts/tooltip"
import { XAxis } from "@/components/charts/x-axis"
import { YAxis } from "@/components/charts/y-axis"
import { parseTime } from "@/lib/vis"

type Row = Record<string, unknown>
type Series = { type?: string; data?: unknown[]; axisYTitle?: string }
type Spec = {
  type?: string
  title?: string
  subtitle?: string
  axisXTitle?: string
  axisYTitle?: string
  data?: unknown
  stack?: boolean
  innerRadius?: number
  max?: number
  categories?: unknown[]
  series?: Series[]
}
type Drawing = { chart: ReactNode; legend?: string[]; above?: string; below?: string }

const PLOT = { top: 16, right: 24, bottom: 36, left: 40 }

const color = (i: number) => `var(--chart-${(i % 5) + 1})`
const compact = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 })
const plain = new Intl.NumberFormat("zh-CN", { maximumSignificantDigits: 4 })
const number = (value: unknown) =>
  typeof value !== "number" ? "" : Math.abs(value) >= 10000 ? compact.format(value) : plain.format(value)

function rows(data: unknown): Row[] {
  return Array.isArray(data) ? data.filter((row): row is Row => !!row && typeof row === "object") : []
}

/** Long rows `{x, value, group}` become one row per x with a `s<i>` column per group. */
function pivot(data: Row[], x: string, fallback: string) {
  const groups: string[] = []
  const byX = new Map<string, Row>()
  for (const row of data) {
    const group = row.group == null ? fallback : String(row.group)
    if (!groups.includes(group)) groups.push(group)
    const at = String(row[x])
    const line = byX.get(at) ?? { label: at }
    line[`s${groups.indexOf(group)}`] = row.value
    byX.set(at, line)
  }
  return { table: [...byX.values()], groups, keys: groups.map((_, i) => `s${i}`) }
}

/** Time rows also need a Date for the axis; the written label is kept for display. */
function timed(table: Row[]) {
  const out = table.map((row) => ({ ...row, date: parseTime(String(row.label)) }))
  return out.every((row) => row.date) ? out.sort((a, b) => a.date!.getTime() - b.date!.getTime()) : null
}

const tooltipRows = (keys: string[], groups: string[]) => (point: Row): TooltipRow[] =>
  keys.map((key, i) => ({ color: color(i), label: groups[i], value: number(point[key]) }))

function draw(spec: Spec): Drawing | null {
  const data = rows(spec.data)
  const unit = spec.axisYTitle || "数值"
  switch (spec.type) {
    case "line":
    case "area": {
      const { table, groups, keys } = pivot(data, "time", unit)
      const series = timed(table)
      if (!series) return null
      const tooltip = <ChartTooltip rows={tooltipRows(keys, groups)} />
      const axes = (
        <>
          <Grid horizontal />
          <XAxis />
          <YAxis formatValue={number} />
          {tooltip}
        </>
      )
      const chart =
        spec.type === "line" ? (
          <LineChart data={series} aspectRatio="" margin={PLOT} style={{ height: 260 }}>
            {axes}
            {keys.map((key, i) => (
              <Line key={key} dataKey={key} stroke={color(i)} curve={curveMonotoneX} strokeWidth={2} />
            ))}
          </LineChart>
        ) : (
          <AreaChart data={series} aspectRatio="" margin={PLOT} style={{ height: 260 }} stacked={!!spec.stack && keys.length > 1}>
            {axes}
            {keys.map((key, i) => (
              <Area key={key} dataKey={key} fill={color(i)} stroke={color(i)} curve={curveMonotoneX} strokeWidth={2} fillOpacity={0.3} />
            ))}
          </AreaChart>
        )
      return { chart, legend: keys.length > 1 ? groups : undefined, above: spec.axisYTitle, below: spec.axisXTitle }
    }
    case "column":
    case "bar": {
      const { table, groups, keys } = pivot(data, "category", unit)
      const horizontal = spec.type === "bar"
      const stacked = !!spec.stack && keys.length > 1
      const band = stacked || keys.length === 1 ? 34 : 14 * keys.length + 16
      const height = horizontal ? Math.min(640, Math.max(160, table.length * band + 48)) : 260
      const longest = Math.max(...table.map((row) => String(row.label).length))
      return {
        legend: keys.length > 1 ? groups : undefined,
        above: horizontal ? undefined : spec.axisYTitle,
        below: horizontal ? spec.axisYTitle : spec.axisXTitle,
        chart: (
          <div style={{ height }}>
            <BarChart data={table} xDataKey="label" aspectRatio="" className="h-full"
              orientation={horizontal ? "horizontal" : "vertical"} stacked={stacked}
              margin={horizontal ? { top: 8, right: 16, bottom: 32, left: Math.min(140, Math.max(40, longest * 12 + 14)) } : { ...PLOT, top: 8 }}>
              <Grid horizontal={!horizontal} vertical={horizontal} />
              {keys.map((key, i) => (
                <Bar key={key} dataKey={key} fill={color(i)} lineCap={stacked ? "butt" : "round"}
                  showValue valueLabelFormatter={number} valueLabelPosition="top"
                  valueLabelOrientation={horizontal || stacked || keys.length === 1 ? "horizontal" : "vertical"} />
              ))}
              {horizontal ? <BarYAxis /> : null}
              <BarXAxis formatValue={number} showAllLabels={!horizontal && table.length <= 8} />
              <ChartTooltip rows={tooltipRows(keys, groups)} />
            </BarChart>
          </div>
        ),
      }
    }
    case "pie": {
      const slices = data.map((row, i) => ({ label: String(row.category), value: Number(row.value), color: color(i) }))
      const total = slices.reduce((sum, slice) => sum + slice.value, 0)
      const size = 240
      const inner = typeof spec.innerRadius === "number" ? Math.min(0.8, Math.max(0, spec.innerRadius)) : 0
      return {
        legend: slices.map((slice) => `${slice.label} ${total ? Math.round((slice.value / total) * 100) : 0}%`),
        chart: (
          <div className="flex justify-center">
            <PieChart data={slices} size={size} innerRadius={(inner * size) / 2} padAngle={0.02} cornerRadius={inner ? 4 : 0}>
              {slices.map((slice, i) => <PieSlice key={slice.label} index={i} />)}
              {inner ? <PieCenter defaultLabel="合计" /> : null}
            </PieChart>
          </div>
        ),
      }
    }
    case "radar": {
      const max = typeof spec.max === "number" && spec.max > 0 ? spec.max : 100
      const { table, groups, keys } = pivot(data, "name", unit)
      const metrics = table.map((row, i) => ({ key: `m${i}`, label: String(row.label) }))
      const areas = keys.map((key, i) => ({
        label: groups[i],
        color: color(i),
        values: Object.fromEntries(table.map((row, m) => [`m${m}`, (Math.max(0, Number(row[key] ?? 0)) / max) * 100])),
      }))
      return {
        legend: keys.length > 1 ? groups : undefined,
        chart: (
          <div className="mx-auto" style={{ height: 300, maxWidth: 340 }}>
            <RadarChart data={areas} metrics={metrics} margin={44}>
              <RadarGrid max={max} />
              <RadarAxis />
              <RadarLabels fontSize={11} offset={14} />
              {areas.map((area, i) => <RadarArea key={area.label} index={i} />)}
            </RadarChart>
          </div>
        ),
      }
    }
    case "dual-axes": {
      const series = Array.isArray(spec.series) ? spec.series : []
      const categories = Array.isArray(spec.categories) ? spec.categories : []
      if (series.length < 2 || !categories.length) return null
      const keys = series.map((_, i) => `s${i}`)
      const groups = series.map((line, i) => line.axisYTitle || `系列 ${i + 1}`)
      const table = timed(categories.map((category, at) =>
        Object.fromEntries([["label", String(category)], ...series.map((line, i) => [keys[i], line.data?.[at]])])))
      if (!table) return null
      return {
        legend: groups,
        chart: (
          <ComposedChart data={table} aspectRatio="" margin={{ ...PLOT, right: 40 }} style={{ height: 260 }}>
            <Grid horizontal />
            {series.map((line, i) =>
              line.type === "column" ? (
                <SeriesBar key={keys[i]} dataKey={keys[i]} yAxisId={i ? "right" : "left"} fill={color(i)} radius={4} />
              ) : (
                <Line key={keys[i]} dataKey={keys[i]} yAxisId={i ? "right" : "left"} stroke={color(i)} curve={curveMonotoneX} strokeWidth={2} />
              ))}
            <XAxis />
            <YAxis yAxisId="left" formatValue={number} />
            <YAxis yAxisId="right" orientation="right" formatValue={number} />
            <ChartTooltip rows={tooltipRows(keys, groups)} />
          </ComposedChart>
        ),
      }
    }
    case "funnel": {
      const stages = data.map((row) => ({ label: String(row.category), value: Number(row.value), displayValue: number(row.value) }))
      return {
        chart: (
          <div style={{ height: 260 }}>
            <FunnelChart data={stages} color={color(0)} layers={2} showPercentage showValues showLabels
              formatPercentage={(pct) => `${Math.round(pct)}%`} style={{ height: "100%" }} />
          </div>
        ),
      }
    }
    case "sankey": {
      const names: string[] = []
      const index = (name: unknown) => {
        const key = String(name)
        if (!names.includes(key)) names.push(key)
        return names.indexOf(key)
      }
      const links = data.map((row) => ({ source: index(row.source), target: index(row.target), value: Number(row.value) }))
      const side = Math.min(96, Math.max(...names.map((name) => name.length)) * 13 + 16)
      return {
        chart: (
          <div style={{ height: 320 }}>
            <SankeyChart data={{ nodes: names.map((name) => ({ name })), links }} aspectRatio="" className="h-full"
              margin={{ top: 8, right: side, bottom: 16, left: side }} nodeWidth={12} nodePadding={36}>
              <SankeyLink />
              <SankeyNode />
              <SankeyTooltip />
            </SankeyChart>
          </div>
        ),
      }
    }
    default:
      return null
  }
}

function Fallback() {
  return (
    <div data-vis-chart data-vis-failed className="vis-chart rounded-lg bg-card-soft px-4 py-6 text-center text-sm text-muted-foreground">
      图表无法显示
    </div>
  )
}

class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <Fallback /> : this.props.children
  }
}

/** One ```vis block: a JSON chart spec drawn with Bklit charts in the site palette. */
export default function VisChart({ source }: { source: string }) {
  const spec = useMemo(() => {
    try {
      const parsed: unknown = JSON.parse(source)
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Spec) : null
    } catch {
      return null
    }
  }, [source])
  const drawing = useMemo(() => (spec ? draw(spec) : null), [spec])
  const box = useRef<HTMLDivElement>(null)
  const [drawn, setDrawn] = useState(false)

  // Printing and share images wait for every chart to put something on screen.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const look = () => {
      if (el.querySelector("svg path, svg rect")) {
        setDrawn(true)
        observer.disconnect()
      }
    }
    const observer = new MutationObserver(look)
    observer.observe(el, { childList: true, subtree: true })
    look()
    return () => observer.disconnect()
  }, [drawing])

  if (!spec || !drawing) return <Fallback />
  return (
    <Guard>
      <figure ref={box} data-vis-chart data-vis-drawn={drawn || undefined} className="vis-chart">
        <figcaption>
          <div className="vis-title">{spec.title}</div>
          {spec.subtitle && <div className="vis-subtitle">{spec.subtitle}</div>}
        </figcaption>
        {drawing.legend && (
          <ul className="vis-legend">
            {drawing.legend.map((label, i) => (
              <li key={label}>
                <span style={{ background: color(i) }} />
                {label}
              </li>
            ))}
          </ul>
        )}
        {drawing.above && <div className="vis-axis">{drawing.above}</div>}
        {drawing.chart}
        {drawing.below && <div className="vis-axis text-center">{drawing.below}</div>}
      </figure>
    </Guard>
  )
}
