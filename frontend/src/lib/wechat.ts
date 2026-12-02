import { useEffect } from "react"

import { api } from "@/lib/api"
import { useSite } from "@/lib/hooks"

type ShareData = { title: string; desc: string; link: string; imgUrl: string }
type Wx = {
  config: (options: Record<string, unknown>) => void
  ready: (callback: () => void) => void
  error: (callback: (result: unknown) => void) => void
  updateAppMessageShareData: (data: ShareData) => void
  updateTimelineShareData: (data: Omit<ShareData, "desc">) => void
}

const SDK = "https://res.wx.qq.com/open/js/jweixin-1.6.0.js"
const inWechat = /MicroMessenger/i.test(navigator.userAgent)
// iOS WeChat validates the signature against the URL the page was first opened with, not the current route.
const entryUrl = location.href.split("#")[0]
const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent)

let sdk: Promise<Wx> | null = null

function loadSdk() {
  sdk ??= new Promise<Wx>((resolve, reject) => {
    const script = document.createElement("script")
    script.src = SDK
    script.onload = () => resolve((window as unknown as { wx: Wx }).wx)
    script.onerror = () => {
      sdk = null
      reject(new Error("微信 JS-SDK 加载失败"))
    }
    document.head.append(script)
  })
  return sdk
}

async function applyShare(data: ShareData) {
  const wx = await loadSdk()
  const url = ios ? entryUrl : location.href.split("#")[0]
  const signature = await api.get<Record<string, unknown>>(`/api/wechat/sign?url=${encodeURIComponent(url)}`)
  wx.config({
    ...signature,
    debug: new URLSearchParams(location.search).has("wxdebug"),
    jsApiList: ["updateAppMessageShareData", "updateTimelineShareData"],
  })
  wx.error((result) => console.warn("wechat config failed", result))
  wx.ready(() => {
    wx.updateAppMessageShareData(data)
    wx.updateTimelineShareData({ title: data.title, link: data.link, imgUrl: data.imgUrl })
  })
}

/** Inside WeChat, make "send to friend" / "share to moments" show this title, description and image. */
export function useWechatShare(share: { title: string; desc?: string; path: string; image?: string } | null) {
  const site = useSite().data
  const enabled = inWechat && !!site?.features.wechat
  const base = site?.public_url || location.origin
  const title = share?.title
  const desc = share?.desc || site?.name || ""
  const path = share?.path
  const image = share?.image || "/logo.png"
  useEffect(() => {
    if (!enabled || !title || !path) return
    applyShare({ title, desc, link: `${base}${path}`, imgUrl: `${base}${image}` }).catch((error) =>
      console.warn("wechat share failed", error),
    )
  }, [enabled, base, title, desc, path, image])
}
