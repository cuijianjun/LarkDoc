import { replaceChildren } from '../utils/replaceChildren'
/** FR-035. The captured account cannot create a translation in this picker. */
export function openTranslationLocations(host, source, onClose) {
  const doc = host.ownerDocument
  const dialog = doc.createElement('dialog')
  dialog.className = 'lark-doc-translation-locations'
  dialog.setAttribute('aria-label', '另存为文档')
  const button = (label, action) => {
    const node = doc.createElement('button')
    node.type = 'button'
    node.textContent = label
    node.addEventListener('click', action)
    return node
  }
  let noticeTimer
  const close = () => {
    if (!dialog.isConnected) return
    clearTimeout(noticeTimer)
    dialog.close?.()
    dialog.remove()
    onClose()
  }
  const heading = doc.createElement('header')
  const dismiss = button('×', close)
  dismiss.setAttribute('aria-label', '关闭')
  heading.append('另存为文档', dismiss)
  const search = doc.createElement('input')
  search.type = 'search'
  search.placeholder = '搜索目标位置'
  search.setAttribute('aria-label', search.placeholder)
  const body = doc.createElement('section')
  const side = doc.createElement('nav')
  const main = doc.createElement('div')
  const recent = doc.createElement('div')
  const tree = doc.createElement('div')
  // A native modal covers the document toast stack. Keep the notice in its top layer.
  const stack = doc.createElement('div')
  stack.className = 'lark-doc-toast-stack'
  const status = doc.createElement('div')
  status.className = 'lark-doc-doc-toast'
  status.dataset.tone = 'info'
  stack.appendChild(status)
  status.setAttribute('role', 'alert')
  const footer = doc.createElement('footer')
  let rows = [], selected, shared = false
  const current = () => dialog.isConnected && source.valid?.() !== false
  const location = folder => {
    const item = button(folder.name, () => {
      if (!current()) return
      selected = folder
      status.textContent = ''
      render()
    })
    item.dataset.location = folder.id
    item.setAttribute('aria-pressed', String(folder === selected))
    return item
  }
  function render() {
    replaceChildren(recent)
    const history = rows.filter(row => row.lastUsedAt).sort((a, b) => Date.parse(b.lastUsedAt) - Date.parse(a.lastUsedAt))
    if (!shared && history.length) recent.append('最近位置', ...history.slice(0, 9).map(location))
    const roots = rows.filter(row => !row.parentId)
    replaceChildren(tree)
    if (shared || !roots.length) { tree.textContent = '当前列表暂无内容'; return }
    const expanded = new Set()
    for (let row = selected; row && !expanded.has(row.id); row = rows.find(parent => parent.id === row.parentId)) expanded.add(row.id)
    for (const row of rows) {
      if (!row.parentId || expanded.has(row.parentId)) {
        const node = location(row)
        if (row.parentId) node.className = 'is-child'
        tree.appendChild(node)
      }
    }
  }
  for (const label of ['我的文档库', '与我分享']) {
    const tab = button(label, () => {
      shared = label === '与我分享'
      selected = null
      status.textContent = ''
      for (const item of side.children) item.setAttribute('aria-pressed', String(item === tab))
      render()
    })
    tab.setAttribute('aria-pressed', String(!side.childElementCount))
    side.appendChild(tab)
  }
  footer.append(button('取消', close), button('确定', () => {
    if (!current()) { close(); return }
    clearTimeout(noticeTimer)
    noticeTimer = setTimeout(() => { status.textContent = '' }, 3000)
    status.textContent = '无法创建到该位置，请联系文档所有者申请该页面及子页面的编辑权限'
  }))
  main.append(search, recent, tree)
  body.append(side, main)
  dialog.append(heading, body, footer, stack)
  dialog.addEventListener('cancel', event => { event.preventDefault(); close() })
  dialog.addEventListener('keydown', event => {
    event.stopPropagation()
    if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); close() }
  })
  host.appendChild(dialog)
  if (dialog.showModal) dialog.showModal()
  else dialog.open = true
  search.focus()
  tree.textContent = '正在读取位置…'
  async function load() {
    try {
      const folders = await source.locations?.()
      if (!current()) { close(); return }
      rows = Array.isArray(folders) ? folders.filter(row => row?.id && typeof row.name === 'string') : []
      render()
    } catch {
      if (current()) tree.textContent = '位置读取失败，请关闭后重试'
      else close()
    }
  }
  void load()
  return { close, current }
}
