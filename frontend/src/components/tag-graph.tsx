import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react"
import { Maximize2, Minus, Plus } from "lucide-react"

import { cn } from "@/lib/utils"

export type GraphNode = { id: string; kind: "topic" | "entity" | "item"; label: string }
export type GraphLink = { source: string; target: string }

type SimNode = GraphNode & { x: number; y: number; vx: number; vy: number; degree: number; pinned: boolean }
type View = { k: number; x: number; y: number }
type Frame = { nodes: SimNode[]; byId: Map<string, SimNode>; links: [SimNode, SimNode][] }

const EMPTY: Frame = { nodes: [], byId: new Map(), links: [] }

/** A render copy of the simulation, so a frame never changes under React while the layout keeps moving. */
function snapshot(sim: Frame): Frame {
  const nodes = sim.nodes.map((n) => ({ ...n }))
  const byId = new Map(nodes.map((n) => [n.id, n]))
  return { nodes, byId, links: sim.links.map(([a, b]) => [byId.get(a.id)!, byId.get(b.id)!]) }
}

const COLORS = { topic: "#3c7eeb", entity: "#a78bfa", item: "#737373" }
const LINK_LENGTH = 60
const MIN_ALPHA = 0.004

function radius(node: SimNode) {
  if (node.kind === "topic") return 7 + Math.sqrt(node.degree) * 2
  if (node.kind === "entity") return 4 + Math.sqrt(node.degree) * 1.3
  return 4.5
}

function charge(node: SimNode) {
  return node.kind === "topic" ? 900 : node.kind === "entity" ? 260 : 90
}

/** One step of a small force layout: pairwise repulsion, springs along links and a pull to the centre. */
function step(nodes: SimNode[], links: [SimNode, SimNode][], alpha: number) {
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i]
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const d2 = Math.max(dx * dx + dy * dy, 30)
      if (d2 > 250_000) continue
      const f = (alpha * (charge(a) + charge(b))) / 2 / d2
      a.vx -= dx * f
      a.vy -= dy * f
      b.vx += dx * f
      b.vy += dy * f
    }
  }
  for (const [a, b] of links) {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const d = Math.sqrt(dx * dx + dy * dy) || 1
    const f = ((d - LINK_LENGTH) / d) * 0.12 * alpha
    a.vx += dx * f
    a.vy += dy * f
    b.vx -= dx * f
    b.vy -= dy * f
  }
  for (const node of nodes) {
    node.vx -= node.x * 0.012 * alpha
    node.vy -= node.y * 0.012 * alpha
    if (node.pinned) {
      node.vx = node.vy = 0
      continue
    }
    node.vx *= 0.6
    node.vy *= 0.6
    node.x += node.vx
    node.y += node.vy
  }
}

export function TagGraph({
  nodes,
  links,
  active,
  selected,
  onNodeClick,
  className,
}: {
  nodes: GraphNode[]
  links: GraphLink[]
  /** Nodes to keep at full strength; everything else is dimmed. Null means no filter. */
  active: Set<string> | null
  selected: Set<string>
  onNodeClick: (node: GraphNode) => void
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const sim = useRef<Frame & { alpha: number }>({ ...EMPTY, alpha: 0 })
  const frameId = useRef(0)
  const settleFit = useRef(false)
  const [frame, setFrame] = useState<Frame>(EMPTY)
  const [panning, setPanning] = useState(false)
  const [size, setSize] = useState({ width: 800, height: 560 })
  const [view, setView] = useState<View>({ k: 1, x: 400, y: 280 })
  const [hovered, setHovered] = useState<string | null>(null)
  const haloId = `halo${useId().replace(/[^\w-]/g, "")}`
  const gesture = useRef<
    | { type: "drag"; id: string; x: number; y: number; moved: boolean }
    | { type: "pan"; x: number; y: number; view: View; moved: boolean }
    | null
  >(null)

  const run = () => {
    if (frameId.current) return
    const tick = () => {
      const s = sim.current
      step(s.nodes, s.links, s.alpha)
      s.alpha *= 0.985
      setFrame(snapshot(s))
      frameId.current = s.alpha > MIN_ALPHA || gesture.current?.type === "drag" ? requestAnimationFrame(tick) : 0
      if (!frameId.current && settleFit.current) {
        settleFit.current = false
        fit(box.current?.clientWidth ?? 800, box.current?.clientHeight ?? 560)
      }
    }
    frameId.current = requestAnimationFrame(tick)
  }

  const fit = (width: number, height: number) => {
    const s = sim.current.nodes
    if (!s.length) return
    const xs = s.map((n) => n.x)
    const ys = s.map((n) => n.y)
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const k = Math.min(2, Math.max(0.2, Math.min(width / (x1 - x0 + 120), height / (y1 - y0 + 120))))
    setView({ k, x: width / 2 - ((x0 + x1) / 2) * k, y: height / 2 - ((y0 + y1) / 2) * k })
  }

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const graphKey = useMemo(() => nodes.map((n) => n.id).join("|") + "#" + links.length, [nodes, links])

  useEffect(() => {
    const previous = sim.current.byId
    const degree = new Map<string, number>()
    for (const link of links) {
      degree.set(link.source, (degree.get(link.source) ?? 0) + 1)
      degree.set(link.target, (degree.get(link.target) ?? 0) + 1)
    }
    const fresh = previous.size === 0
    const simNodes = nodes.map((node, i): SimNode => {
      const old = previous.get(node.id)
      const angle = i * 2.399963
      const r = 30 * Math.sqrt(i + 1)
      return {
        ...node,
        x: old?.x ?? Math.cos(angle) * r,
        y: old?.y ?? Math.sin(angle) * r,
        vx: 0,
        vy: 0,
        degree: degree.get(node.id) ?? 0,
        pinned: false,
      }
    })
    const byId = new Map(simNodes.map((n) => [n.id, n]))
    const simLinks = links.flatMap((l): [SimNode, SimNode][] => {
      const a = byId.get(l.source)
      const b = byId.get(l.target)
      return a && b ? [[a, b]] : []
    })
    sim.current = { nodes: simNodes, byId, links: simLinks, alpha: fresh ? 1 : 0.5 }
    if (fresh) {
      for (let i = 0; i < 220; i++) {
        step(simNodes, simLinks, sim.current.alpha)
        sim.current.alpha *= 0.985
      }
      fit(box.current?.clientWidth ?? 800, box.current?.clientHeight ?? 560)
      settleFit.current = true
    }
    setFrame(snapshot(sim.current))
    run()
    return () => {
      cancelAnimationFrame(frameId.current)
      frameId.current = 0
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphKey])

  useEffect(() => {
    const el = svg.current
    if (!el) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      settleFit.current = false
      const rect = el.getBoundingClientRect()
      const px = event.clientX - rect.left
      const py = event.clientY - rect.top
      setView((v) => {
        const k = Math.min(4, Math.max(0.15, v.k * Math.exp(-event.deltaY * 0.0015)))
        return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k }
      })
    }
    el.addEventListener("wheel", wheel, { passive: false })
    return () => el.removeEventListener("wheel", wheel)
  }, [])

  const zoom = (factor: number) =>
    setView((v) => {
      const k = Math.min(4, Math.max(0.15, v.k * factor))
      const cx = size.width / 2
      const cy = size.height / 2
      return { k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k }
    })

  const toGraph = (event: PointerEvent) => {
    const rect = svg.current!.getBoundingClientRect()
    return { x: (event.clientX - rect.left - view.x) / view.k, y: (event.clientY - rect.top - view.y) / view.k }
  }

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    const id = (event.target as Element).closest("[data-node]")?.getAttribute("data-node")
    svg.current?.setPointerCapture(event.pointerId)
    gesture.current = id
      ? { type: "drag", id, x: event.clientX, y: event.clientY, moved: false }
      : { type: "pan", x: event.clientX, y: event.clientY, view, moved: false }
    setPanning(!id)
  }

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const g = gesture.current
    if (!g) return
    const dx = event.clientX - g.x
    const dy = event.clientY - g.y
    if (!g.moved && dx * dx + dy * dy < 16) return
    g.moved = true
    settleFit.current = false
    if (g.type === "pan") {
      setView({ ...g.view, x: g.view.x + dx, y: g.view.y + dy })
      return
    }
    const node = sim.current.byId.get(g.id)
    if (!node) return
    const point = toGraph(event)
    node.x = point.x
    node.y = point.y
    node.pinned = true
    sim.current.alpha = Math.max(sim.current.alpha, 0.3)
    run()
  }

  const onPointerUp = () => {
    const g = gesture.current
    gesture.current = null
    setPanning(false)
    if (g?.type !== "drag") return
    const node = sim.current.byId.get(g.id)
    if (!node) return
    node.pinned = false
    if (!g.moved) onNodeClick(node)
  }

  const neighbours = useMemo(() => {
    if (!hovered) return null
    const out = new Set([hovered])
    for (const [a, b] of frame.links) {
      if (a.id === hovered) out.add(b.id)
      if (b.id === hovered) out.add(a.id)
    }
    return out
  }, [hovered, frame.links])
  const lit = (id: string) => (neighbours ? neighbours.has(id) : active ? active.has(id) : true)
  const hoverNode = hovered ? frame.byId.get(hovered) : undefined
  const drawOrder = [...frame.nodes].sort((a, b) => (a.kind === "item" ? 0 : 1) - (b.kind === "item" ? 0 : 1))

  return (
    <div ref={box} className={cn("relative overflow-hidden rounded-xl bg-card-soft", className)}>
      <svg
        ref={svg}
        width={size.width}
        height={size.height}
        className="block touch-none select-none"
        style={{ cursor: panning ? "grabbing" : "grab" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => setHovered(null)}
      >
        <defs>
          <filter id={haloId} x="-1" y="-1" width="3" height="3">
            <feGaussianBlur stdDeviation="3.5" />
          </filter>
        </defs>
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          {frame.links.map(([a, b], i) => {
            const on = lit(a.id) && lit(b.id)
            // Item-to-item links only join a derived article to the item it was written about.
            const derived = a.kind === "item" && b.kind === "item"
            return (
              <line
                key={i}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={derived ? "#3c7eeb" : on && (neighbours || active) ? "#3c7eeb" : "#bdbdbd"}
                strokeOpacity={on ? (derived || neighbours || active ? 0.7 : 0.45) : 0.08}
                strokeWidth={(derived ? 1.6 : 1) / Math.sqrt(view.k)}
                strokeDasharray={derived ? `${4 / view.k} ${3 / view.k}` : undefined}
              />
            )
          })}
          {drawOrder.map((node) => {
            const r = radius(node)
            const on = lit(node.id)
            const picked = selected.has(node.id)
            const tag = node.kind !== "item"
            return (
              <g
                key={node.id}
                data-node={node.id}
                transform={`translate(${node.x},${node.y})`}
                opacity={on ? 1 : 0.15}
                className="cursor-pointer"
                onPointerEnter={() => !gesture.current && setHovered(node.id)}
                onPointerLeave={() => !gesture.current && setHovered(null)}
              >
                <circle r={r + 6} fill="transparent" />
                {picked && (
                  <circle className="glow-halo pointer-events-none" r={Math.max(r + 5, 12)} fill={COLORS[node.kind]} filter={`url(#${haloId})`} />
                )}
                <circle
                  r={r}
                  fill={COLORS[node.kind]}
                  fillOpacity={node.kind === "item" ? 0.75 : 1}
                  stroke="#fff"
                  strokeWidth={1.2}
                />
                {tag && (
                  <text
                    y={r + (picked ? 5 : 0) + 12 / Math.min(view.k, 1.4)}
                    textAnchor="middle"
                    fontSize={(node.kind === "topic" ? 12 : 10.5) / Math.min(view.k, 1.4)}
                    fontWeight={node.kind === "topic" || picked ? 600 : 400}
                    fill={picked ? (node.kind === "topic" ? "#1f5fcf" : "#6d28d9") : node.kind === "topic" ? "#1f3f78" : "#5b5b5b"}
                    stroke="#f5f5f5"
                    strokeWidth={3 / Math.min(view.k, 1.4)}
                    paintOrder="stroke"
                    className="pointer-events-none"
                  >
                    {node.kind === "topic" ? `#${node.label}` : node.label}
                  </text>
                )}
              </g>
            )
          })}
        </g>
      </svg>
      {hoverNode?.kind === "item" && (
        <div
          className="pointer-events-none absolute z-10 max-w-64 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-md"
          style={{
            left: Math.min(hoverNode.x * view.k + view.x + 12, size.width - 260),
            top: hoverNode.y * view.k + view.y + 12,
          }}
        >
          {hoverNode.label}
        </div>
      )}
      <div className="absolute right-3 bottom-3 flex overflow-hidden rounded-lg border bg-background shadow-sm">
        <button type="button" onClick={() => zoom(1.25)} className="p-1.5 hover:bg-accent" aria-label="放大">
          <Plus className="size-4" />
        </button>
        <button type="button" onClick={() => zoom(0.8)} className="border-x p-1.5 hover:bg-accent" aria-label="缩小">
          <Minus className="size-4" />
        </button>
        <button type="button" onClick={() => fit(size.width, size.height)} className="p-1.5 hover:bg-accent" aria-label="适应窗口">
          <Maximize2 className="size-4" />
        </button>
      </div>
    </div>
  )
}
