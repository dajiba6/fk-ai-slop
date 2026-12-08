const COLORS = ["#3c7eeb", "#f5c542", "#f06292", "#34c38f", "#ff8a3d", "#8b6cf0"]
const COUNT = 140
const GRAVITY = 1100
const FALL_SPEED = 170
const LIFETIME = 5

type Piece = {
  x: number
  y: number
  vx: number
  vy: number
  w: number
  h: number
  color: string
  angle: number
  spin: number
  flip: number
  flipSpeed: number
  sway: number
  swaySpeed: number
}

/** Paper confetti that shoots out from a point (aimed up and to the left) and flutters down off the screen. */
export function burst(x: number, y: number) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
  const canvas = document.createElement("canvas")
  canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:60"
  document.body.append(canvas)
  const ctx = canvas.getContext("2d")
  if (!ctx) return canvas.remove()
  const ratio = window.devicePixelRatio || 1
  const resize = () => {
    canvas.width = innerWidth * ratio
    canvas.height = innerHeight * ratio
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  }
  resize()
  window.addEventListener("resize", resize)

  const pieces: Piece[] = Array.from({ length: COUNT }, () => {
    const direction = ((-92 - Math.random() * 70) * Math.PI) / 180
    const speed = 700 + Math.random() * 900
    return {
      x,
      y,
      vx: Math.cos(direction) * speed,
      vy: Math.sin(direction) * speed,
      w: 6 + Math.random() * 6,
      h: 3 + Math.random() * 4,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 10,
      flip: Math.random() * Math.PI * 2,
      flipSpeed: 6 + Math.random() * 8,
      sway: Math.random() * Math.PI * 2,
      swaySpeed: 2 + Math.random() * 3,
    }
  })

  let last = performance.now()
  let age = 0
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    age += dt
    ctx.clearRect(0, 0, innerWidth, innerHeight)
    let alive = 0
    for (const p of pieces) {
      // Air drag slows the launch quickly; once falling, paper drifts at a gentle terminal speed.
      p.vx *= Math.exp(-2.2 * dt)
      p.vy = Math.min(p.vy * Math.exp(-2.2 * dt) + GRAVITY * dt, FALL_SPEED)
      p.sway += p.swaySpeed * dt
      p.x += (p.vx + Math.sin(p.sway) * 40) * dt
      p.y += p.vy * dt
      p.angle += p.spin * dt
      p.flip += p.flipSpeed * dt
      if (p.y > innerHeight + 20) continue
      alive++
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.angle)
      ctx.scale(1, Math.cos(p.flip))
      ctx.globalAlpha = Math.min(1, (LIFETIME - age) / 0.6)
      ctx.fillStyle = p.color
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h)
      ctx.restore()
    }
    if (alive && age < LIFETIME) requestAnimationFrame(frame)
    else {
      window.removeEventListener("resize", resize)
      canvas.remove()
    }
  }
  requestAnimationFrame(frame)
}
