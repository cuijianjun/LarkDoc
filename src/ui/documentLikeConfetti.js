import { DOCUMENT_LIKE_CONFETTI_COLORS } from './palette'

const desktopWaves = [
  [0.1, 30, 0.92, 100, 0.7],
  [0.2, 60, 0.91, 120, 0.85],
  [0.8, 90, 0.90, 80, 1],
]
const touchWaves = [
  [0.1, 20, 0.92, 100, 0.6],
  [0.2, 40, 0.91, 120, 0.7],
  [0.8, 60, 0.90, 80, 0.85],
]

export function playDocumentLikeConfetti(button, { delay, hoverTime, mobile }) {
  const doc = button.ownerDocument, win = doc.defaultView
  const motion = win.matchMedia?.('(prefers-reduced-motion: reduce)')
  let canvas, frame
  function stop() {
    win.clearTimeout(timer)
    win.cancelAnimationFrame(frame)
    canvas?.remove()
    canvas = undefined
  }
  const timer = win.setTimeout(() => {
    if (doc.hidden || !button.isConnected || motion?.matches) return
    const bounds = button.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return
    const originX = bounds.left + bounds.width / 2, originY = bounds.top - 10
    canvas = doc.createElement('canvas')
    canvas.className = 'lark-doc-document-like-confetti'
    canvas.setAttribute('aria-hidden', 'true')
    Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '10000' })
    const context = canvas.getContext('2d')
    if (!context) { stop(); return }
    canvas.width = win.innerWidth
    canvas.height = win.innerHeight
    doc.body.append(canvas)

    const intensity = Math.min(hoverTime / 5000, 1)
    const count = Math.floor(60 + 180 * intensity)
    const speed = Math.floor(mobile ? 24 + 28 * intensity : 26 + 44 * intensity)
    const particles = (mobile ? touchWaves : desktopWaves).flatMap(([share, spread, decay, duration, scale]) => {
      const waveCount = Math.floor(count * share)
      return Array.from({ length: waveCount }, (_, index) => {
        const angle = (-90 + (Math.random() - 0.5) * spread) * Math.PI / 180
        const velocity = speed * (0.5 + Math.random())
        return {
          vx: Math.cos(angle) * velocity, vy: Math.sin(angle) * velocity, decay, duration, scale,
          wobble: Math.random() * 10, wobbleSpeed: Math.min(0.11, 0.05 + Math.random() * 0.1),
          color: DOCUMENT_LIKE_CONFETTI_COLORS[(waveCount - index - 1) % DOCUMENT_LIKE_CONFETTI_COLORS.length],
        }
      })
    })
    const launchTime = win.performance.now()
    const draw = now => {
      if (!canvas || doc.hidden || !button.isConnected || motion?.matches ||
        canvas.width !== win.innerWidth || canvas.height !== win.innerHeight) { stop(); return }
      const tick = Math.floor(Math.max(0, now - launchTime) * 60 / 1000) + 1
      if (tick > 120) { stop(); return }
      context.clearRect(0, 0, canvas.width, canvas.height)
      for (const particle of particles) {
        const progress = (tick - 1) / particle.duration
        if (progress >= 1) continue
        const distance = (1 - particle.decay ** tick) / (1 - particle.decay)
        const wobble = particle.wobble + tick * particle.wobbleSpeed
        const radius = particle.scale * 6
        const x = originX + particle.vx * distance, y = originY + particle.vy * distance + 3 * tick
        context.globalAlpha = 1 - progress
        context.fillStyle = particle.color
        context.beginPath()
        context.ellipse(x, y, Math.abs(Math.cos(wobble)) * radius, Math.abs(Math.sin(wobble)) * radius, wobble * Math.PI / 10, 0, Math.PI * 2)
        context.fill()
      }
      frame = win.requestAnimationFrame(draw)
    }
    frame = win.requestAnimationFrame(draw)
  }, delay)
  return stop
}
