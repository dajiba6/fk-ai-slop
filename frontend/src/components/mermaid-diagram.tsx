import { useEffect, useRef, useState } from "react"
import { mount, register } from "pele/core"
import flowchart from "pele/diagrams/flowchart"
import mindmap from "pele/diagrams/mindmap"
import quadrantChart from "pele/diagrams/quadrantChart"
import sequence from "pele/diagrams/sequence"
import stateDiagram from "pele/diagrams/state"
import timeline from "pele/diagrams/timeline"

register(flowchart, sequence, stateDiagram, mindmap, timeline, quadrantChart)

/** One ```mermaid block drawn by Pele in the site palette; readers can pinch or double-click to zoom wide ones. */
export default function MermaidDiagram({ source }: { source: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<"drawn" | "failed" | null>(null)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const diagram = mount(el, source, {
      links: false,
      images: false,
      zoom: { labels: { zoomIn: "放大", zoomOut: "缩小", reset: "还原" } },
      onRender: () => setStatus("drawn"),
      onError: () => setStatus((now) => now ?? "failed"),
    })
    return () => diagram.destroy()
  }, [source])

  return (
    <figure
      data-vis-chart
      data-vis-drawn={status === "drawn" || undefined}
      data-vis-failed={status === "failed" || undefined}
      className="vis-chart mermaid-diagram"
    >
      <div ref={box} />
    </figure>
  )
}
