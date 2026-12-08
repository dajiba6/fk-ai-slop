import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"
import { useNavigate, useSearchParams } from "react-router"
import { X } from "lucide-react"

import { FeedGrid, FeedSkeleton } from "@/components/feed"
import { TagGraph, type GraphLink, type GraphNode } from "@/components/tag-graph"
import { api, type TagGraph as TagData, type TaggedItem } from "@/lib/api"
import { cn } from "@/lib/utils"

const topicKey = (tag: string) => `t:${tag}`
const entityKey = (name: string) => `e:${name}`

function matches(item: TaggedItem, topics: string[], entities: string[], any: boolean) {
  const checks = [...topics.map((t) => item.topics.includes(t)), ...entities.map((e) => item.entities.includes(e))]
  return any ? checks.some(Boolean) : checks.every(Boolean)
}

function Chip({ label, count, on, kind, disabled, onClick }: {
  label: string
  count: number
  on: boolean
  kind: "topic" | "entity"
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "inline-flex h-8 items-center gap-1 rounded-full border px-3 text-sm whitespace-nowrap",
        disabled
          ? "cursor-default border-border text-muted-foreground"
          : "hover:border-[#c8c8c8]",
        !disabled && on && "glow-chip",
        !disabled && on && kind === "topic" && "border-accent-brand bg-accent-brand/10 font-semibold text-accent-brand hover:border-accent-brand",
        !disabled && on && kind === "entity" && "border-violet-400 bg-violet-50 font-semibold text-violet-700 hover:border-violet-400",
      )}
    >
      {kind === "topic" ? `#${label}` : label}
      <span className={cn("text-xs tabular-nums", disabled ? "opacity-80" : "opacity-55")}>{count}</span>
    </button>
  )
}

export function TagsPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const data = useQuery({ queryKey: ["tags"], queryFn: () => api.get<TagData>("/api/tags") })
  const pickedTopics = params.getAll("t")
  const pickedEntities = params.getAll("e")
  const any = params.get("mode") === "any"
  const showEntities = params.get("entities") !== "0"
  const picking = pickedTopics.length + pickedEntities.length > 0

  const update = (change: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(params)
    change(next)
    setParams(next, { replace: true, preventScrollReset: true })
  }
  const toggle = (key: "t" | "e", value: string) =>
    update((next) => {
      const values = next.getAll(key)
      next.delete(key)
      for (const v of values.includes(value) ? values.filter((x) => x !== value) : [...values, value]) next.append(key, v)
    })

  const payload = data.data
  const keptEntities = pickedEntities.join("\n")
  const { topicCounts, entityCounts, topics, sharedEntities, nodes, links } = useMemo(() => {
    const topicCounts = new Map<string, number>()
    const entityCounts = new Map<string, number>()
    for (const item of payload?.items ?? []) {
      for (const t of item.topics) topicCounts.set(t, (topicCounts.get(t) ?? 0) + 1)
      for (const e of item.entities) entityCounts.set(e, (entityCounts.get(e) ?? 0) + 1)
    }
    const topics = (payload?.topics ?? []).filter((t) => topicCounts.has(t))
    // An entity named by a single item links nothing; it stays reachable from that item's page.
    const kept = new Set(keptEntities.split("\n"))
    const sharedEntities = [...entityCounts]
      .filter(([name, n]) => n >= 2 || kept.has(name))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name]) => name)

    const nodes: GraphNode[] = topics.map((t) => ({ id: topicKey(t), kind: "topic", label: t }))
    if (showEntities) nodes.push(...sharedEntities.map((e): GraphNode => ({ id: entityKey(e), kind: "entity", label: e })))
    const visible = new Set(nodes.map((n) => n.id))
    const links: GraphLink[] = []
    const present = new Set((payload?.items ?? []).map((item) => item.id))
    const children = (payload?.items ?? []).filter((item) => item.derived_from && present.has(item.derived_from))
    const related = new Set(children.flatMap((item) => [item.id, item.derived_from!]))
    for (const item of payload?.items ?? []) {
      const own = [...item.topics.map(topicKey), ...item.entities.map(entityKey)].filter((id) => visible.has(id))
      if (!own.length && !related.has(item.id)) continue
      nodes.push({ id: `i:${item.id}`, kind: "item", label: item.title })
      for (const id of own) links.push({ source: `i:${item.id}`, target: id })
    }
    for (const item of children) links.push({ source: `i:${item.id}`, target: `i:${item.derived_from}` })
    return { topicCounts, entityCounts, topics, sharedEntities, nodes, links }
  }, [payload, showEntities, keptEntities])

  const items = data.data?.items ?? []
  const matched = picking ? items.filter((item) => matches(item, pickedTopics, pickedEntities, any)) : items
  const selected = new Set([...pickedTopics.map(topicKey), ...pickedEntities.map(entityKey)])
  const active = picking ? new Set([...selected, ...matched.map((item) => `i:${item.id}`)]) : null

  const onNodeClick = (node: GraphNode) => {
    if (node.kind === "item") navigate(`/p/${node.id.slice(2)}`)
    else toggle(node.kind === "topic" ? "t" : "e", node.label)
  }

  if (data.isError) return <p className="py-24 text-center text-muted-foreground">{data.error.message}</p>

  return (
    <main className="mx-auto max-w-[1440px] px-4 pt-6 pb-24 sm:px-6">
      <title>标签</title>
      <h1 className="font-serif text-3xl font-bold">标签</h1>

      <div className="mt-5 flex flex-wrap gap-2">
        {topics.map((t) => (
          <Chip key={t} kind="topic" label={t} count={topicCounts.get(t) ?? 0}
            on={pickedTopics.includes(t)} onClick={() => toggle("t", t)} />
        ))}
      </div>
      {sharedEntities.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {sharedEntities.map((e) => (
            <Chip key={e} kind="entity" label={e} count={entityCounts.get(e) ?? 0}
              on={pickedEntities.includes(e)} disabled={!showEntities} onClick={() => toggle("e", e)} />
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
        <label className="inline-flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={showEntities}
            onChange={(event) => update((next) => (event.target.checked ? next.delete("entities") : next.set("entities", "0")))}
          />
          显示人物 / 公司 / 产品
        </label>
        {picking && (
          <>
            <div className="inline-flex overflow-hidden rounded-full border text-xs">
              {[["all", "同时满足"], ["any", "满足任一"]].map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => update((next) => (mode === "any" ? next.set("mode", "any") : next.delete("mode")))}
                  className={cn("px-3 py-1", (mode === "any") === any && "bg-foreground font-semibold text-background")}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => update((next) => ["t", "e", "mode"].forEach((k) => next.delete(k)))}
              className="inline-flex items-center gap-1 hover:text-foreground"
            >
              <X className="size-3.5" /> 清空选择
            </button>
          </>
        )}
        <span className="ml-auto flex items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1"><i className="size-2.5 rounded-full bg-[#3c7eeb]" />主题</span>
          {showEntities && <span className="inline-flex items-center gap-1"><i className="size-2.5 rounded-full bg-[#a78bfa]" />人物 / 公司 / 产品</span>}
          <span className="inline-flex items-center gap-1"><i className="size-2 rounded-full bg-[#737373]" />内容</span>
          <span className="inline-flex items-center gap-1"><i className="w-3.5 border-t-[1.5px] border-dashed border-[#3c7eeb]" />延伸调查</span>
        </span>
      </div>

      {data.isPending ? (
        <div className="mt-4 h-[420px] animate-pulse rounded-xl bg-card-soft sm:h-[560px]" />
      ) : nodes.length ? (
        <TagGraph
          className="mt-4 h-[420px] sm:h-[560px]"
          nodes={nodes}
          links={links}
          active={active}
          selected={selected}
          onNodeClick={onNodeClick}
        />
      ) : (
        <p className="mt-4 rounded-xl bg-card-soft py-24 text-center text-muted-foreground">
          还没有带标签的内容。生成 AI 总结时会自动打上标签。
        </p>
      )}

      {!data.isPending && (
        <h2 className="mt-10 mb-4 text-lg font-bold">
          {picking ? `筛选出 ${matched.length} 条` : `全部 ${items.length} 条`}
        </h2>
      )}
      {data.isPending ? (
        <div className="mt-10"><FeedSkeleton /></div>
      ) : matched.length ? (
        <FeedGrid items={matched} hasMore={false} loadingMore={false} onMore={() => {}} />
      ) : (
        <p className="py-12 text-center text-muted-foreground">没有同时带这些标签的内容，试试「满足任一」。</p>
      )}
    </main>
  )
}
