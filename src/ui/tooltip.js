import { replaceChildren } from '../utils/replaceChildren'
/** Shared, non-interactive tooltip. Content is always rendered as plain text. */
export function createTooltip({ host, delay = 150, placement = 'auto', variant }) {
  const owner = host.ownerDocument, win = owner.defaultView
  const tip = owner.createElement('div')
  tip.className = 'lark-doc-tooltip'
  if (variant) tip.dataset.variant = variant
  tip.id = `lark-doc-tip-${Math.random().toString(36).slice(2)}`
  tip.setAttribute('role', 'tooltip')
  const bindings = new Set()
  let anchor = null, read = null, timer = null, destroyed = false
  const hide = () => {
    win.clearTimeout(timer); timer = null
    if (anchor) {
      const ids = (anchor.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== tip.id)
      if (ids.length) anchor.setAttribute('aria-describedby', ids.join(' '))
      else anchor.removeAttribute('aria-describedby')
    }
    anchor = null; read = null; tip.remove()
  }
  const render = () => {
    timer = null
    if (destroyed || !anchor?.isConnected) { hide(); return }
    const nativeTitle = anchor.getAttribute('title')
    if (nativeTitle) { anchor.dataset.tooltipTitle = nativeTitle; anchor.removeAttribute('title') }
    const content = read()
    if (content === null || content === false) { hide(); return }
    const data = content || {}
    const a = anchor.getBoundingClientRect()
    if (a.width <= 0 || a.height <= 0) { hide(); return }
    const title = data.title || anchor.dataset.tooltipTitle || anchor.getAttribute('aria-label') || anchor.textContent
    replaceChildren(tip)
    for (const line of [title + (data.shortcut ? ` (${data.shortcut})` : ''), data.markdown && `Markdown: ${data.markdown}`, data.description]) {
      if (!line) continue
      const row = owner.createElement('div'); row.textContent = line; tip.appendChild(row)
    }
    const fullscreen = owner.fullscreenElement
    const container = fullscreen?.contains(anchor) ? fullscreen : host.closest('.lark-doc') || host
    container.appendChild(tip)
    const ids = new Set((anchor.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean))
    ids.add(tip.id); anchor.setAttribute('aria-describedby', [...ids].join(' '))
    const b = tip.getBoundingClientRect()
    const onLeft = placement === 'left' && a.left - b.width >= 18
    tip.classList.toggle('is-left', onLeft)
    const onRight = placement === 'right' && a.right + b.width + 18 <= win.innerWidth
    tip.classList.toggle('is-right', onRight)
    if (onLeft || onRight) {
      const centerY = a.top + a.height / 2
      const top = Math.max(8, Math.min(centerY - b.height / 2, win.innerHeight - b.height - 8))
      tip.classList.remove('is-below')
      tip.style.left = `${onRight ? a.right + 10 : a.left - b.width - 10}px`
      tip.style.top = `${top}px`
      tip.style.setProperty('--ld-tip-arrow', `${centerY - top}px`)
      return
    }
    const center = a.left + a.width / 2
    const left = Math.max(8, Math.min(center - b.width / 2, win.innerWidth - b.width - 8))
    let below
    if (placement === 'bottom') {
      const gap = 10, padding = 8, viewportHeight = win.innerHeight
      const belowTop = a.bottom + gap, aboveTop = a.top - b.height - gap
      const fitsBelow = belowTop + b.height <= viewportHeight - padding
      const fitsAbove = aboveTop >= padding
      const belowSpace = viewportHeight - padding - a.bottom - gap
      const aboveSpace = a.top - padding - gap
      below = fitsBelow || (!fitsAbove && belowSpace >= aboveSpace)
    } else below = a.top < b.height + 12
    tip.classList.toggle('is-below', below)
    tip.style.left = `${left}px`
    const top = below ? a.bottom + 10 : a.top - b.height - 10
    tip.style.top = placement === 'bottom'
      ? `${Math.max(8, Math.min(top, win.innerHeight - b.height - 8))}px`
      : `${Math.max(8, top)}px`
    tip.style.setProperty('--ld-tip-arrow', `${Math.max(10, Math.min(b.width - 10, center - left))}px`)
  }
  const show = (element, getContent = () => ({})) => {
    if (destroyed || anchor === element) return
    hide(); anchor = element; read = getContent
    // Remove native titles before their browser timer can create a second tip.
    if (element.title) { element.dataset.tooltipTitle = element.title; element.removeAttribute('title') }
    timer = win.setTimeout(render, delay)
  }
  win.addEventListener('scroll', hide, true)
  win.addEventListener('resize', hide)
  owner.addEventListener('keydown', hide, true)
  return {
    show, hide,
    refresh() { if (anchor && !timer) render() },
    bind(element, getContent = () => ({}), enabled = () => true) {
      const enter = () => { if (enabled()) show(element, getContent) }
      const leave = () => { if (anchor === element) hide() }
      const events = [['mouseenter', enter], ['focus', enter], ['mouseleave', leave], ['blur', leave], ['mousedown', leave]]
      events.forEach(([name, handler]) => element.addEventListener(name, handler))
      const unbind = () => { leave(); events.forEach(([name, handler]) => element.removeEventListener(name, handler)); bindings.delete(unbind) }
      bindings.add(unbind)
      return unbind
    },
    destroy() { destroyed = true; hide(); [...bindings].forEach(unbind => unbind()); win.removeEventListener('scroll', hide, true); win.removeEventListener('resize', hide); owner.removeEventListener('keydown', hide, true) },
  }
}

/** The toolbar keeps only delegation in the initial graph; content loads on demand. */
export function createTooltipLayer({ host }) {
  const tip = createTooltip({ host })
  let anchor = null
  return {
    update(state = {}) {
      const next = state.open ? state.anchor : null
      if (next !== anchor) { anchor = next; if (next) tip.show(next); else tip.hide() }
      else tip.refresh()
    },
    destroy() { tip.destroy() },
  }
}
