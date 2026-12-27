import { replaceChildren } from '../utils/replaceChildren'
/**
 * 文档尾引用关系面板（飞书真机第 125/127 版逐字 1:1）。
 *
 * 原生 DOM 积木，风格与 dialogs.js / notifications.js 一致：语义类名 ld-ref-*、
 * 全部颜色走 --ld-* token（本模块零字面 hex），不依赖固定坐标。
 *
 * 数据/偏好经 referencePanelProvider 注入；未注入时走 provider 的空态默认。
 */
import { iconNode, setIcon } from './icon'
import { REFERENCE_PANEL_TEXT as T } from '../providers/referencePanel'

const SVG_NS = 'http://www.w3.org/2000/svg'

function el(doc, tag, className, text) {
  const node = doc.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/** 反向引用空态插画：灰白文档页 + 蓝/青绿双飘带 + 灰蓝云朵（形态取自真机，色走 token）。 */
function emptyIllustration(doc) {
  const wrap = doc.createElementNS(SVG_NS, 'svg')
  wrap.setAttribute('viewBox', '0 0 75 67')
  wrap.setAttribute('width', '75')
  wrap.setAttribute('height', '67')
  wrap.setAttribute('aria-hidden', 'true')
  wrap.classList.add('ld-ref-empty-art')
  const page = doc.createElementNS(SVG_NS, 'rect')
  page.setAttribute('x', '14'); page.setAttribute('y', '6'); page.setAttribute('width', '40'); page.setAttribute('height', '52')
  page.setAttribute('rx', '3'); page.setAttribute('class', 'ld-ref-art-page')
  wrap.appendChild(page)
  const lines = [[22, 20, 26], [22, 30, 20], [22, 40, 24]]
  lines.forEach(([x, y, w]) => {
    const line = doc.createElementNS(SVG_NS, 'rect')
    line.setAttribute('x', String(x)); line.setAttribute('y', String(y)); line.setAttribute('width', String(w)); line.setAttribute('height', '2.5')
    line.setAttribute('rx', '1.25'); line.setAttribute('class', 'ld-ref-art-line')
    wrap.appendChild(line)
  })
  const ribbon = doc.createElementNS(SVG_NS, 'path')
  ribbon.setAttribute('d', 'M8 44c-6 6-4 16 5 16 4 0 7-2 9-5')
  ribbon.setAttribute('class', 'ld-ref-art-ribbon-blue')
  wrap.appendChild(ribbon)
  const ribbon2 = doc.createElementNS(SVG_NS, 'path')
  ribbon2.setAttribute('d', 'M62 30c7 4 8 13 2 17-3 2-6 2-9 1')
  ribbon2.setAttribute('class', 'ld-ref-art-ribbon-teal')
  wrap.appendChild(ribbon2)
  const cloud = doc.createElementNS(SVG_NS, 'path')
  cloud.setAttribute('d', 'M4 20a6 6 0 0 1 11-3 7 7 0 0 1 13 2 5 5 0 0 1-2 9H10a6 6 0 0 1-6-8Z')
  cloud.setAttribute('class', 'ld-ref-art-cloud')
  wrap.appendChild(cloud)
  return wrap
}

export function referenceTypeIcon(doc, kind) {
  const span = el(doc, 'span', 'ld-ref-item-icon')
  const name = kind === 'sheet' ? 'insert-table' : kind === 'doc' ? 'library-document' : 'share-link'
  setIcon(span, name, 16)
  span.classList.add(kind === 'sheet' ? 'is-sheet' : kind === 'slide' ? 'is-slide' : 'is-doc')
  return span
}

/**
 * @param {object} options
 * @param {object} options.provider referencePanelProvider
 * @param {(action:string, payload?:*) => void} options.onAction 动作出口（无宿主则给降级提示）
 */
export function createReferencePanel({ provider, current = () => true, onAction = () => {} } = {}) {
  const doc = typeof document !== 'undefined' ? document : null
  const root = el(doc, 'section', 'ld-ref-panel')
  root.setAttribute('role', 'region')
  root.setAttribute('aria-label', '引用列表')

  const header = el(doc, 'div', 'ld-ref-header')
  const tabs = el(doc, 'div', 'ld-ref-tabs')
  const tabBack = el(doc, 'button', 'ld-ref-tab', T.tabBacklinks(0))
  const tabForward = el(doc, 'button', 'ld-ref-tab is-active', T.tabForward(0))
  tabBack.type = tabForward.type = 'button'
  tabBack.setAttribute('data-tab', 'backlinks')
  tabForward.setAttribute('data-tab', 'forward')
  tabs.append(tabBack, tabForward)
  const info = el(doc, 'span', 'ld-ref-info')
  info.appendChild(iconNode('menu-info', 14))
  info.setAttribute('aria-label', '引用说明')
  const actions = el(doc, 'div', 'ld-ref-actions')
  const graphBtn = el(doc, 'button', 'ld-ref-graph-btn', '关系图')
  graphBtn.type = 'button'
  graphBtn.appendChild(iconNode('reference-graph', 15, 'ld-ref-graph-ico'))
  graphBtn.setAttribute('aria-label', '打开文档关系图')
  const divider = el(doc, 'span', 'ld-ref-divider')
  const closeBtn = el(doc, 'button', 'ld-ref-close')
  closeBtn.type = 'button'
  closeBtn.appendChild(iconNode('close', 14))
  closeBtn.setAttribute('aria-label', '隐藏引用列表')
  actions.append(graphBtn, divider, closeBtn)
  header.append(tabs, info, actions)

  const body = el(doc, 'div', 'ld-ref-body')

  let state = { tab: 'forward', backlinks: [], forward: [] }
  let modalHost = null
  let generation = 0, destroyed = false, failed = false

  function renderBody() {
    replaceChildren(body)
    if (failed) {
      const error = el(doc, 'div', 'ld-ref-empty-text', '引用列表加载失败。')
      error.setAttribute('role', 'alert')
      const retry = el(doc, 'button', 'ld-ref-tab', '重试')
      retry.type = 'button'
      retry.addEventListener('click', load)
      error.append(retry)
      body.append(error)
      return
    }
    const items = state[state.tab]
    if (state.tab === 'backlinks' && !items.length) {
      const empty = el(doc, 'div', 'ld-ref-empty')
      empty.appendChild(emptyIllustration(doc))
      empty.appendChild(el(doc, 'p', 'ld-ref-empty-text', T.emptyBacklinks))
      body.appendChild(empty)
      return
    }
    const list = el(doc, 'div', 'ld-ref-list')
    items.forEach((item) => {
      const row = el(doc, 'button', 'ld-ref-item')
      row.type = 'button'
      row.appendChild(referenceTypeIcon(doc, item.type || 'doc'))
      row.appendChild(el(doc, 'span', 'ld-ref-item-title', item.title || '未命名文档'))
      row.addEventListener('click', () => !destroyed && current() && body.contains(row) && onAction('open-reference', item))
      list.appendChild(row)
    })
    if (!items.length) {
      list.appendChild(el(doc, 'p', 'ld-ref-empty-text', '本文暂无引用其它文档'))
    }
    body.appendChild(list)
  }

  function render() {
    tabBack.textContent = T.tabBacklinks(state.backlinks.length)
    tabForward.textContent = T.tabForward(state.forward.length)
    tabBack.classList.toggle('is-active', state.tab === 'backlinks')
    tabForward.classList.toggle('is-active', state.tab === 'forward')
    renderBody()
  }

  async function load() {
    if (destroyed || !current()) return
    const token = ++generation
    body.setAttribute('aria-busy', 'true')
    state = { ...state, backlinks: [], forward: [] }
    render()
    replaceChildren(body)
    try {
      const data = await provider?.getReferences?.()
      if (token !== generation || !current()) return
      state = { ...state, backlinks: data?.backlinks || [], forward: data?.forward || [] }
      failed = false
    } catch {
      if (token !== generation || !current()) return
      failed = true
    }
    body.removeAttribute('aria-busy')
    render()
  }

  tabBack.addEventListener('click', () => { state.tab = 'backlinks'; render() })
  tabForward.addEventListener('click', () => { state.tab = 'forward'; render() })
  graphBtn.addEventListener('click', () => !destroyed && onAction('open-reference-graph'))
  closeBtn.addEventListener('click', () => !destroyed && onAction('hide-reference-panel', { host: modalHost || root.ownerDocument?.body }))

  root.append(header, body)
  const unsubscribe = provider?.onReferencesChanged?.(load)
  load()

  return {
    node: root,
    setModalHost(host) { modalHost = host },
    setReferences(data) {
      generation++
      failed = false
      body.removeAttribute('aria-busy')
      state = { ...state, ...data }
      render()
    },
    getState() { return { ...state } },
    destroy() {
      if (destroyed) return
      destroyed = true
      generation++
      if (typeof unsubscribe === 'function') unsubscribe()
      root.remove()
    },
  }
}

/**
 * 隐藏/显示引用列表确认 modal（逐字文案来自 provider 常量）。
 * @param {'hide'|'show'} kind
 */
export function createReferenceVisibilityDialog({ kind, host, onConfirm, onCancel }) {
  const doc = host?.ownerDocument || (typeof document !== 'undefined' ? document : null)
  const isHide = kind === 'hide'
  const backdrop = el(doc, 'div', 'ld-ref-modal-backdrop')
  backdrop.setAttribute('role', 'presentation')
  const section = el(doc, 'section', 'ld-ref-modal')
  section.setAttribute('role', 'dialog')
  section.setAttribute('aria-modal', 'true')
  section.setAttribute('aria-label', isHide ? T.hideTitle : T.showTitle)

  const title = el(doc, 'h3', 'ld-ref-modal-title', isHide ? T.hideTitle : T.showTitle)
  const close = el(doc, 'button', 'ld-ref-modal-close')
  close.type = 'button'
  close.appendChild(iconNode('close', 16))
  close.setAttribute('aria-label', '关闭')
  title.appendChild(close)
  const bodyText = el(doc, 'p', 'ld-ref-modal-body', isHide ? T.hideBody : T.showBody)
  section.append(title, bodyText)

  const footer = el(doc, 'footer', 'ld-ref-modal-footer')
  if (isHide) {
    const noPrompt = el(doc, 'label', 'ld-ref-modal-check')
    const checkbox = el(doc, 'input')
    checkbox.type = 'checkbox'
    noPrompt.append(checkbox, document.createTextNode(T.noMorePrompt))
    footer.appendChild(noPrompt)
  }
  const cancel = el(doc, 'button', 'ld-ref-modal-btn', T.cancel)
  const confirm = el(doc, 'button', 'ld-ref-modal-btn is-primary', isHide ? T.hide : T.show)
  cancel.type = confirm.type = 'button'
  footer.append(cancel, confirm)
  section.appendChild(footer)
  backdrop.appendChild(section)

  let settled = false
  const opener = doc.activeElement
  const closeWith = (fn) => (event) => {
    event?.preventDefault()
    if (settled) return
    settled = true
    backdrop.remove()
    if (fn && opener?.isConnected) opener.focus({ preventScroll: true })
    if (fn === onConfirm && section.querySelector('input')?.checked) fn?.(true)
    else fn?.()
  }
  cancel.addEventListener('click', closeWith(onCancel))
  confirm.addEventListener('click', closeWith(onConfirm))
  close.addEventListener('click', closeWith(onCancel))
  backdrop.addEventListener('mousedown', (event) => { if (event.target === backdrop) closeWith(onCancel)(event) })
  backdrop.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.stopPropagation(); closeWith(onCancel)(event) }
  })

  const target = host || doc.body
  target?.appendChild(backdrop)
  cancel.focus?.({ preventScroll: true })
  return {
    node: backdrop,
    destroy: closeWith(null),
  }
}
