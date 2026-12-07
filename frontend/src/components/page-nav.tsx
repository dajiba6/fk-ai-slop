import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { ArrowLeft, type LucideIcon } from "lucide-react"

import { readHomeSpot } from "@/lib/home-spot"
import { ICON_BUTTON, ICON_BUTTON_ACTIVE, cn } from "@/lib/utils"

/** `id` is the DOM id of the section's element on the page. */
export type PageSection = { id: string; label: string; icon: LucideIcon }

/** Fixed bottom bar for long posts: back, plus a jump to each section on the page. */
export function PageNav({ sections, offset }: { sections: PageSection[]; offset: number }) {
  const navigate = useNavigate()
  const [active, setActive] = useState<string | null>(null)
  // While a jump animates, the target stays highlighted instead of every section it passes.
  const jumping = useRef<number | null>(null)
  const ids = sections.map((section) => section.id).join(" ")

  useEffect(() => {
    let frame = 0
    const release = () => {
      if (jumping.current == null) return
      clearTimeout(jumping.current)
      jumping.current = null
    }
    const sync = () => {
      frame = 0
      if (jumping.current != null) return
      const line = window.innerHeight * 0.35
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4
      let current: string | null = null
      for (const id of ids.split(" ")) {
        const el = document.getElementById(id)
        if (el && (atBottom || el.getBoundingClientRect().top <= line)) current = id
      }
      setActive(current)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(sync)
    }
    sync()
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("scrollend", release)
    window.addEventListener("wheel", release, { passive: true })
    window.addEventListener("touchstart", release, { passive: true })
    return () => {
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("scrollend", release)
      window.removeEventListener("wheel", release)
      window.removeEventListener("touchstart", release)
      cancelAnimationFrame(frame)
      release()
    }
  }, [ids])

  const jump = (id: string) => {
    const el = document.getElementById(id)
    if (!el) return
    if (jumping.current != null) clearTimeout(jumping.current)
    jumping.current = window.setTimeout(() => (jumping.current = null), 1500)
    setActive(id)
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - offset, behavior: "smooth" })
  }

  return (
    <nav className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-3 pb-[max(12px,env(safe-area-inset-bottom))]">
      <div className="scrollbar-none pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-black/5 bg-background/90 p-1 shadow-[0_4px_20px_rgba(0,0,0,0.08)] backdrop-blur">
        <button
          title="返回"
          aria-label="返回"
          onClick={() => {
            const spot = readHomeSpot()
            navigate(spot ? { pathname: "/", search: spot.search } : "/", {
              state: spot ? { restoreHome: true } : undefined,
            })
          }}
          className={ICON_BUTTON}
        >
          <ArrowLeft />
        </button>
        {sections.length > 1 && (
          <>
            <span className="mx-1 h-4 w-px flex-none bg-black/10" />
            {sections.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                title={label}
                aria-label={label}
                aria-current={active === id}
                onClick={() => jump(id)}
                className={cn(ICON_BUTTON, active === id && ICON_BUTTON_ACTIVE)}
              >
                <Icon />
              </button>
            ))}
          </>
        )}
      </div>
    </nav>
  )
}
