import { useEffect, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { useParams, useSearchParams } from "react-router"

import { ShareDocument } from "@/components/share"
import { api, type ItemDetail } from "@/lib/api"
import { useShareUrl } from "@/lib/hooks"
import { chartsSettled, countCharts } from "@/lib/vis"

/** Print layout of an item; the server loads it in headless Chromium and waits for data-print-ready. */
export function PrintPage() {
  const { id = "" } = useParams()
  const detail = useQuery({ queryKey: ["item", id], queryFn: () => api.get<ItemDetail>(`/api/items/${id}`) })
  const [params] = useSearchParams()
  const url = useShareUrl(id, params.get("base"))
  const [cover, setCover] = useState(true)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!detail.data) return
    const images = [...document.querySelectorAll("img")]
    const settled = (img: HTMLImageElement) =>
      new Promise((done) => {
        img.addEventListener("load", done)
        img.addEventListener("error", done)
      })
    const charts = detail.data.item.source_id === "derived" ? countCharts(detail.data.body) : 0
    Promise.all(images.map((img) => (img.complete ? null : settled(img))))
      .then(() => chartsSettled(document, charts))
      .then(() => setReady(true))
  }, [detail.data])

  if (detail.isError) return <p>{detail.error.message}</p>
  if (!detail.data) return null
  const { source, item } = detail.data
  return (
    <main data-print-ready={ready || undefined} className="bg-background">
      <title>{item.title}</title>
      <ShareDocument
        detail={detail.data}
        name={source?.name || item.author || item.site || "手动投递"}
        url={url}
        cover={
          cover && (
            <img
              src={`/thumb/${item.id}`}
              alt=""
              onError={() => setCover(false)}
              className="mb-8 max-h-[300px] w-full rounded-xl object-cover"
            />
          )
        }
      />
    </main>
  )
}
