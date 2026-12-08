import { lazy, Suspense, type ComponentProps } from "react"
import type { Element, Text } from "hast"

function Unavailable() {
  return (
    <div data-vis-chart data-vis-failed className="vis-chart rounded-lg bg-card-soft px-4 py-6 text-center text-sm text-muted-foreground">
      图表加载失败，刷新页面再试
    </div>
  )
}

const VisChart = lazy(() => import("@/components/vis-chart").catch(() => ({ default: Unavailable })))
const MermaidDiagram = lazy(() => import("@/components/mermaid-diagram").catch(() => ({ default: Unavailable })))

/** react-markdown `pre`: ```vis and ```mermaid fences become a chart or diagram, loaded on demand; any other fence stays code. */
export function ChartPre({ node, ...props }: ComponentProps<"pre"> & { node?: Element }) {
  const code = node?.children[0]
  const classes = code?.type === "element" && code.tagName === "code" ? code.properties.className : null
  const kind = Array.isArray(classes) ? (["vis", "mermaid"] as const).find((name) => classes.includes(`language-${name}`)) : undefined
  if (code?.type === "element" && kind) {
    const source = code.children.map((child) => (child as Text).value ?? "").join("")
    return (
      <Suspense fallback={<div className="vis-chart h-[340px] animate-pulse rounded-lg bg-card-soft" />}>
        {kind === "vis" ? <VisChart source={source} /> : <MermaidDiagram source={source} />}
      </Suspense>
    )
  }
  return <pre {...props} />
}
