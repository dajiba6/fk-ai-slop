// Reads a JSON array of Mermaid sources on stdin and prints, for each, null or why Pele can't draw it.
// The registered types must match src/components/mermaid-diagram.tsx.
import { PeleError, parse, register } from "pele/core"
import flowchart from "pele/diagrams/flowchart"
import mindmap from "pele/diagrams/mindmap"
import quadrantChart from "pele/diagrams/quadrantChart"
import sequence from "pele/diagrams/sequence"
import state from "pele/diagrams/state"
import timeline from "pele/diagrams/timeline"

register(flowchart, sequence, state, mindmap, timeline, quadrantChart)

let input = ""
for await (const chunk of process.stdin) input += chunk

const results = JSON.parse(input).map((source) => {
  try {
    parse(source)
    return null
  } catch (error) {
    return error instanceof PeleError ? error.message : String(error)
  }
})
process.stdout.write(JSON.stringify(results))
