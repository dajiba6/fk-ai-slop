const KEY = "fk-home-spot"

export type HomeSpot = {
  search: string
  anchorId: string
  anchorTop: number
  pages: number
}

export function readHomeSpot(): HomeSpot | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return null
    const spot = JSON.parse(raw) as HomeSpot
    if (typeof spot.search !== "string" || typeof spot.anchorId !== "string" || !spot.anchorId) return null
    if (!Number.isFinite(spot.anchorTop) || !Number.isFinite(spot.pages) || spot.pages < 1) return null
    return spot
  } catch {
    return null
  }
}

export function writeHomeSpot(spot: HomeSpot) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(spot))
  } catch {
    // Private mode or a full disk: the next visit simply opens the homepage at the top.
  }
}

export function isHomeReturn(state: unknown): boolean {
  return typeof state === "object" && state !== null && (state as { restoreHome?: boolean }).restoreHome === true
}

/** The visible card closest to the top, below the sticky filter bar. Heights change as images load, so the card id is the stable position. */
export function captureHomeSpot(search: string, pages: number, filter: HTMLElement | null): HomeSpot | null {
  if (pages < 1) return null
  const line = filter?.getBoundingClientRect().bottom ?? 0
  let best: { id: string; top: number } | null = null
  for (const el of document.querySelectorAll<HTMLElement>("[data-home-card]")) {
    const id = el.dataset.homeCard
    if (!id) continue
    const rect = el.getBoundingClientRect()
    if (rect.bottom <= line + 1 || rect.top >= window.innerHeight) continue
    if (!best || rect.top < best.top) best = { id, top: rect.top }
  }
  if (!best) return null
  return { search, anchorId: best.id, anchorTop: best.top, pages }
}

let pin: (() => boolean) | null = null

export function setHomePin(next: (() => boolean) | null) {
  pin = next
}

/** Called from a layout effect that runs after scroll restoration has reset the new visit to the top. */
export function runHomePin() {
  pin?.()
}

export function homeCard(id: string) {
  return document.querySelector<HTMLElement>(`[data-home-card="${CSS.escape(id)}"]`)
}

export function pinHomeCard(spot: HomeSpot): boolean {
  const el = homeCard(spot.anchorId)
  if (!el) return false
  const delta = el.getBoundingClientRect().top - spot.anchorTop
  if (Math.abs(delta) > 1) window.scrollBy(0, delta)
  return true
}
