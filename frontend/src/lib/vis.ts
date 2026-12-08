/** "2025", "2025-03" or "2025-03-08" as a local date; anything else is null. */
export function parseTime(text: string) {
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(text)
  if (!match) return null
  return new Date(Number(match[1]), Number(match[2] ?? 1) - 1, Number(match[3] ?? 1))
}

/** How many ```vis charts and ```mermaid diagrams a Markdown body holds. */
export function countCharts(markdown: string) {
  return markdown.match(/^```(vis|mermaid)[ \t]*$/gm)?.length ?? 0
}

/** Resolves once `expected` charts inside `root` have drawn and finished their entrance animation. */
export function chartsSettled(root: ParentNode, expected: number, timeout = 10000) {
  if (!expected) return Promise.resolve()
  return new Promise<void>((resolve) => {
    const started = performance.now()
    const check = () => {
      const drawn = root.querySelectorAll("[data-vis-chart][data-vis-drawn], [data-vis-chart][data-vis-failed]").length
      if (drawn >= expected || performance.now() - started > timeout) setTimeout(resolve, 1600)
      else setTimeout(check, 150)
    }
    check()
  })
}
