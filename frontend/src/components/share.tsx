import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react"
import { createPortal } from "react-dom"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { domToBlob } from "modern-screenshot"
import { Dialog } from "radix-ui"
import { renderSVG } from "uqr"
import { toast } from "sonner"
import { FileText, Image as ImageIcon, Link2, Loader2, Share2, X } from "lucide-react"

import { ChartPre } from "@/components/chart-block"
import type { ItemDetail } from "@/lib/api"
import { chartsSettled, countCharts } from "@/lib/vis"
import { useShareUrl } from "@/lib/hooks"
import { PLATFORM_LABEL, clock, niceDate } from "@/lib/format"
import { ICON_BUTTON } from "@/lib/utils"

const WIDTH = 750
// Stay under browser canvas limits (Safari caps area at ~16.7M px, Chrome caps a side at 32767 px).
const MAX_AREA = 16_000_000
const MAX_SIDE = 32_000
const EXCERPT = 280

function PlainLink({ href, children }: ComponentProps<"a">) {
  if (href?.startsWith("#t=")) {
    return <span className="font-sans text-[0.8em] font-semibold text-muted-foreground tabular-nums">{children}</span>
  }
  return <span className="underline underline-offset-3">{children}</span>
}

function loads(src: string) {
  return new Promise<boolean>((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img.naturalWidth > 0)
    img.onerror = () => resolve(false)
    img.src = src
  })
}

function metaLine(detail: ItemDetail, name: string) {
  const { item } = detail
  return [name, niceDate(item.published, item.date_approx), clock(item.duration), PLATFORM_LABEL[item.platform]]
    .filter(Boolean)
    .join(" · ")
}

const isDerived = (detail: ItemDetail) => detail.item.source_id === "derived"

/** A derived article in full, else the full summary, else a short excerpt. */
function highlights(detail: ItemDetail) {
  const { summary, paragraphs, body } = detail
  if (isDerived(detail)) return body.trim()
  if (summary?.trim()) return summary.trim()
  const text = (paragraphs.map((p) => p.text).join("") || body).replace(/\s+/g, " ").trim()
  return text.length > EXCERPT ? `${text.slice(0, EXCERPT)}……` : text
}

function ShareCard({ detail, cover, name, url }: { detail: ItemDetail; cover: boolean; name: string; url: string }) {
  const { item, summary } = detail
  const qr = `data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(url, { border: 0, ecc: "M" }))}`
  const text = highlights(detail)
  const derived = isDerived(detail)
  return (
    <div style={{ width: WIDTH }} className="bg-background px-12 pt-12 pb-10 text-foreground">
      {cover && <img src={`/thumb/${item.id}`} alt="" className="mb-8 max-h-[440px] w-full rounded-xl object-cover" />}
      <h1 className="font-serif text-[34px] leading-tight font-bold tracking-tight">{item.title}</h1>
      {item.subtitle && <p className="mt-3 font-serif text-xl leading-snug text-foreground/70">{item.subtitle}</p>}
      <div className="mt-4 text-sm text-muted-foreground">{metaLine(detail, name)}</div>

      {text && (
        <section className="prose-reading mt-8 rounded-xl bg-card-soft px-6 py-5 text-[17px]">
          <div className="mb-2 font-sans text-xs font-bold tracking-widest text-accent-brand uppercase">
            {derived ? "延伸调查" : summary ? "AI 总结" : "内容摘录"}
          </div>
          <Markdown remarkPlugins={[remarkGfm]} components={{ a: PlainLink, pre: ChartPre }}>
            {text}
          </Markdown>
        </section>
      )}

      <footer className="mt-10 flex items-center gap-5 border-t pt-6">
        <img src={qr} alt="" className="size-24 flex-none" />
        <div className="min-w-0">
          <div className="text-base font-semibold">{derived ? "扫码阅读全文" : "扫码查看全文和逐字稿"}</div>
          <div className="mt-1 text-xs break-all text-muted-foreground">{url}</div>
        </div>
      </footer>
    </div>
  )
}

/** Everything about an item on one page: the source of the PDF export. */
export function ShareDocument({
  detail,
  name,
  url,
  cover,
}: {
  detail: ItemDetail
  name: string
  url: string
  cover: ReactNode
}) {
  const { item, summary, paragraphs, body } = detail
  return (
    <article className="text-foreground">
      {cover}
      <h1 className="font-serif text-[30px] leading-tight font-bold tracking-tight">{item.title}</h1>
      {item.subtitle && <p className="mt-3 font-serif text-lg leading-snug text-foreground/70">{item.subtitle}</p>}
      <div className="mt-3 text-sm text-muted-foreground">{metaLine(detail, name)}</div>
      <div className="mt-1 text-xs break-all text-muted-foreground">{url}</div>

      {summary && (
        <section className="prose-reading mt-8 rounded-xl bg-card-soft px-6 py-5 text-[15px]">
          <div className="mb-2 font-sans text-xs font-bold tracking-widest text-accent-brand uppercase">AI 总结</div>
          <Markdown remarkPlugins={[remarkGfm]} components={{ a: PlainLink }}>
            {summary}
          </Markdown>
        </section>
      )}

      {body.trim() && (
        <section className="prose-reading mt-10 text-[15px]">
          <Markdown remarkPlugins={[remarkGfm]} components={{ a: PlainLink, pre: ChartPre }}>
            {body}
          </Markdown>
        </section>
      )}

      {paragraphs.length > 0 && (
        <section className="prose-reading mt-10 text-[15px]">
          <h2 className="!mt-0 font-sans">逐字稿</h2>
          {paragraphs.map((p) => (
            <div key={p.start}>
              {p.heading && <h3>{p.heading}</h3>}
              <p>
                <span className="mr-2 font-sans text-[12px] font-semibold text-muted-foreground tabular-nums">
                  {clock(p.start)}
                </span>
                {p.text}
              </p>
            </div>
          ))}
        </section>
      )}
    </article>
  )
}

function fileName(title: string, ext: string) {
  return `${title.replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 60) || "share"}.${ext}`
}

async function deliver(blob: Blob, title: string, ext: string) {
  const file = new File([blob], fileName(title, ext), { type: blob.type })
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title })
    } catch (error) {
      if ((error as Error).name !== "AbortError") throw error
    }
    return
  }
  const url = URL.createObjectURL(file)
  const link = document.createElement("a")
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function linkText(detail: ItemDetail, name: string, url: string) {
  const { item } = detail
  const blocks = [
    `【${item.title.trim()}】\n${metaLine(detail, name)}`,
    item.subtitle?.trim(),
    isDerived(detail) ? url : `AI 总结和逐字稿：\n${url}`,
  ]
  return blocks.filter(Boolean).join("\n\n")
}

async function copyText(text: string) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text)
    return
  }
  const area = document.createElement("textarea")
  area.value = text
  area.style.cssText = "position:fixed;top:0;left:0;opacity:0"
  document.body.append(area)
  area.select()
  const ok = document.execCommand("copy")
  area.remove()
  if (!ok) throw new Error("浏览器不允许写入剪贴板")
}

type Busy = "image" | "pdf" | null

function Option({
  icon,
  title,
  hint,
  busy,
  disabled,
  onClick,
}: {
  icon: ReactNode
  title: string
  hint: string
  busy: boolean
  disabled: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center gap-4 rounded-xl px-3 py-3 text-left transition-colors hover:bg-foreground/5 disabled:pointer-events-none disabled:opacity-50"
    >
      <span className="flex size-10 flex-none items-center justify-center rounded-full bg-foreground/[0.06] [&_svg]:size-[18px]">
        {busy ? <Loader2 className="animate-spin" /> : icon}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </button>
  )
}

export function ShareButton({ detail, name }: { detail: ItemDetail; name: string }) {
  const { item } = detail
  const url = useShareUrl(item.id)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<Busy>(null)
  const [card, setCard] = useState<{ cover: boolean } | null>(null)
  const node = useRef<HTMLDivElement>(null)

  const fail = (what: string, error: unknown) => toast.error(`${what}失败：${(error as Error).message}`)

  const shareImage = async () => {
    setBusy("image")
    setCard({ cover: await loads(`/thumb/${item.id}`) })
  }

  const shareLink = async () => {
    try {
      await copyText(linkText(detail, name, url))
      toast.success("链接已复制，可以直接粘贴到微信")
      setOpen(false)
    } catch (error) {
      fail("复制链接", error)
    }
  }

  const sharePdf = async () => {
    setBusy("pdf")
    try {
      const response = await fetch(`/api/items/${item.id}/pdf`)
      if (!response.ok) {
        const data = await response.json().catch(() => null)
        throw new Error(data?.detail || data?.error || `HTTP ${response.status}`)
      }
      await deliver(await response.blob(), item.title, "pdf")
      setOpen(false)
    } catch (error) {
      fail("生成 PDF ", error)
    } finally {
      setBusy(null)
    }
  }

  useEffect(() => {
    if (!card) return
    let cancelled = false
    ;(async () => {
      try {
        await document.fonts.ready
        const target = node.current?.firstElementChild as HTMLElement | null
        if (!target) return
        await chartsSettled(target, isDerived(detail) ? countCharts(detail.body) : 0)
        if (cancelled) return
        const w = target.offsetWidth
        const h = target.offsetHeight
        const scale = Math.max(0.5, Math.min(2, MAX_SIDE / h, Math.sqrt(MAX_AREA / (w * h))))
        const blob = await domToBlob(target, {
          scale,
          type: "image/png",
          backgroundColor: "#ffffff",
          filter: (el) => !(el instanceof Element && el.classList.contains("pele-zoom")),
        })
        if (!cancelled) {
          await deliver(blob, item.title, "png")
          setOpen(false)
        }
      } catch (error) {
        fail("生成分享图", error)
      } finally {
        if (!cancelled) {
          setCard(null)
          setBusy(null)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [card, detail, item.title])

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !busy && setOpen(next)}>
      <Dialog.Trigger asChild>
        <button title="分享" aria-label="分享" className={ICON_BUTTON}>
          <Share2 />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 rounded-t-2xl bg-background p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-lg duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-bottom-4 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom-4 sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[380px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:p-5">
          <div className="mb-2 flex items-center justify-between px-3">
            <Dialog.Title className="text-base font-semibold">分享</Dialog.Title>
            <Dialog.Close
              aria-label="关闭"
              disabled={!!busy}
              className="-mr-2 flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
            >
              <X className="size-4" />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">选择分享方式</Dialog.Description>
          <Option
            icon={<ImageIcon />}
            title="截图"
            hint="标题和 AI 总结生成一张图片，附全文二维码"
            busy={busy === "image"}
            disabled={!!busy}
            onClick={shareImage}
          />
          <Option
            icon={<Link2 />}
            title="链接"
            hint="复制标题和链接，粘贴到聊天里"
            busy={false}
            disabled={!!busy}
            onClick={shareLink}
          />
          <Option
            icon={<FileText />}
            title="PDF"
            hint="总结和逐字稿全文，发送不压缩"
            busy={busy === "pdf"}
            disabled={!!busy}
            onClick={sharePdf}
          />
        </Dialog.Content>
      </Dialog.Portal>
      {card &&
        createPortal(
          <div ref={node} aria-hidden style={{ position: "fixed", top: 0, left: -100000, pointerEvents: "none" }}>
            <ShareCard detail={detail} cover={card.cover} name={name} url={url} />
          </div>,
          document.body,
        )}
    </Dialog.Root>
  )
}
