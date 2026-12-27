import { iconNode } from './icon'
import { collectDocuments, workspaceSearchHistory } from './workspaceSearchHistory'

/** Editor-only shortcut. Always recheck the current host's authorized documents before displaying local visit IDs. */
export function createRecentVisits({ host, trigger, scope, directory, openDocument, more }) {
  const doc = host.ownerDocument
  let panel, ticket, leaveTimer, opening = false
  let previewTimer, preview, previewRequest, fullName
  function clearPreview() {
    fullName?.remove()
    fullName = null
    previewRequest?.abort()
    previewRequest = null
    clearTimeout(previewTimer)
    preview?.remove()
    preview = null
  }
  function close(restore = false) {
    clearPreview()
    clearTimeout(leaveTimer)
    if (!panel) return
    ticket = null
    panel.remove()
    panel = null
    opening = false
    trigger.setAttribute('aria-expanded', 'false')
    if (restore) trigger.focus({ preventScroll: true })
  }
  function cancel() { clearTimeout(leaveTimer) }
  function leave() {
    cancel()
    leaveTimer = setTimeout(() => {
      if (!panel?.matches(':focus-within')) close()
    }, 160)
  }
  function button(label, run) {
    const node = doc.createElement('button')
    node.type = 'button'
    node.textContent = label
    node.addEventListener('click', event => { if (panel?.contains(node) && !opening) run(event) })
    return node
  }
  async function show(keyboard = false) {
    cancel()
    if (panel) { if (keyboard) panel.querySelector('button')?.focus(); return }
    if (!trigger.classList.contains('has-recent-visits') || trigger.disabled || !trigger.isConnected) return
    const owner = scope()
    if (!owner?.current()) return
    const request = ticket = { owner }
    const current = () => request === ticket && owner.current()
    panel = doc.createElement('section')
    panel.className = 'lark-doc-recent-visits'
    panel.setAttribute('aria-label', '最近访问')
    panel.style.left = Math.max(8, Math.min(trigger.getBoundingClientRect().left, doc.defaultView.innerWidth - 310)) + 'px'
    panel.style.top = trigger.getBoundingClientRect().bottom + 6 + 'px'
    const title = doc.createElement('strong'), status = doc.createElement('div')
    title.textContent = '最近访问'
    status.setAttribute('role', 'status')
    status.textContent = '加载中…'
    panel.append(title, status)
    panel.setAttribute('aria-busy', 'true')
    panel.addEventListener('scroll', clearPreview)
    panel.addEventListener('mouseenter', cancel)
    panel.addEventListener('mouseleave', leave)
    panel.addEventListener('focusout', leave)
    panel.addEventListener('focusin', cancel)
    host.append(panel)
    trigger.setAttribute('aria-expanded', 'true')
    async function open(id, newTab, resource) {
      if (!current()) return close()
      opening = true
      status.textContent = '正在打开文档…'
      let ok = false
      try {
        ok = resource ? await owner.provider.openSearchResource?.(resource, { newTab }) : await openDocument(id, { newTab })
      } catch { /* Show a retryable failure below. */ }
      if (request !== ticket) return
      opening = false
      if (!current() || ok === true) close()
      else status.textContent = '暂时无法打开该文档。'
    }
    try {
      const visits = await workspaceSearchHistory(doc.defaultView, owner).loadVisits()
      if (!current()) return
      const documents = new Map()
      if (visits.length) {
        const supplied = await directory()
        if (!current()) return
        const listing = supplied?.status === 'resolved' ? supplied : await owner.provider.searchDocuments({ query: '', ...(owner.provider.openSearchResource ? { recent: true } : {}) })
        if (!current()) return
        collectDocuments(listing.items, documents)
      }
      const rows = visits.filter(v => documents.has(v.id)).slice(0, 14)
      status.textContent = rows.length ? '' : '暂无最近访问记录'
      for (const { id } of rows) {
        const { displayName: name, thumbnail, resource } = documents.get(id)
        const row = doc.createElement('div')
        row.className = 'lark-doc-recent-row'
        const link = button(name, event => open(id, event.ctrlKey || event.metaKey, resource))
        const tooltip = doc.createElement('span')
        tooltip.className = 'lark-doc-recent-fullname'
        tooltip.setAttribute('aria-hidden', 'true')
        const showTitle = () => {
          if (request !== ticket) return
          if (!current()) return close()
          clearPreview()
          // 缩略图只能由授权宿主提供。取消悬停后即使宿主忽略取消也不再展示。
          if (thumbnail || owner.provider?.recentPreview) {
            previewTimer = setTimeout(async () => {
              if (request !== ticket || !row.isConnected) return
              if (!current()) return close()
              const controller = previewRequest = new AbortController()
              let source = thumbnail
              if (!source) {
                try { source = await owner.provider.recentPreview(id, controller.signal) } catch { return }
              }
              if (controller.signal.aborted || request !== ticket || !row.isConnected) return
              if (!current()) return close()
              if (typeof source !== 'string' || source.length > 512000 || !/^data:image\/(?:png|jpeg|webp);base64,/i.test(source)) return
              const box = row.getBoundingClientRect(), edge = panel.getBoundingClientRect()
              const img = preview = doc.createElement('img')
              img.className = 'lark-doc-recent-preview'
              img.alt = ''
              img.style.left = (edge.right + 305 < doc.defaultView.innerWidth ? edge.right + 5 : Math.max(0, edge.left - 305)) + 'px'
              img.style.top = (box.top + box.height / 2 - 84.5) + 'px'
              img.onerror = () => img.remove()
              img.src = source
              host.append(img)
            }, 450)
          }
          if (link.scrollWidth > link.clientWidth) {
            tooltip.textContent = name
            fullName = tooltip
            host.append(tooltip)
            const box = link.getBoundingClientRect()
            tooltip.style.left = Math.max(8, Math.min(box.left, doc.defaultView.innerWidth - tooltip.offsetWidth - 8)) + 'px'
            tooltip.style.top = Math.max(8, box.top - tooltip.offsetHeight - 2) + 'px'
          }
        }
        row.addEventListener('mouseenter', showTitle)
        row.addEventListener('mouseleave', clearPreview)
        row.addEventListener('focusout', clearPreview)
        link.addEventListener('focus', showTitle)
        const external = button('', () => open(id, true, resource))
        external.setAttribute('aria-label', '在新标签页打开：' + name)
        external.append(iconNode('open-external', 14))
        row.append(iconNode('library-document', 14), link, external)
        panel.append(row)
      }
      panel.append(button('更多...', () => {
        if (!current()) return close()
        close()
        more()
      }))
    } catch {
      if (!current()) return
      status.textContent = '暂时无法加载'
      panel.append(button('重试', () => { close(); show(true) }))
    } finally {
      if (request === ticket) {
        if (!current()) close()
        else {
          panel.removeAttribute('aria-busy')
          if (keyboard) panel.querySelector('button')?.focus()
        }
      }
    }
  }
  trigger.addEventListener('mouseenter', () => show())
  trigger.addEventListener('mouseleave', leave)
  trigger.addEventListener('click', () => close(), true)
  trigger.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown' || !trigger.classList.contains('has-recent-visits')) return
    event.preventDefault()
    show(true)
  })
  return {
    close,
    update(enabled) {
      if (!enabled || (ticket && !ticket.owner.current())) close()
      trigger.classList.toggle('has-recent-visits', enabled)
      if (enabled) trigger.setAttribute('aria-expanded', String(!!panel))
      else trigger.removeAttribute('aria-expanded')
    },
    outside(event) { if (panel && !event.composedPath().includes(panel) && !event.composedPath().includes(trigger)) close() },
    escape() { if (panel) { close(true); return true } return false },
  }
}
