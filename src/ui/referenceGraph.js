import { replaceChildren } from '../utils/replaceChildren'
/**
 * 文档关系图全屏页（飞书真机第 125/127 版逐字 1:1）。
 *
 * 原生 DOM，风格与 referencePanel.js 一致：语义类名 ld-ref-*、零字面 hex、
 * 不依赖固定坐标。拓扑与搜索数据经 provider 注入，缺失时走样例/空态。
 */
import { iconNode } from './icon'
import { REFERENCE_PANEL_TEXT as T, SAMPLE_GRAPH } from '../providers/referencePanel'
import { createReferencePanel, referenceTypeIcon } from './referencePanel'

const SVG_NS = 'http://www.w3.org/2000/svg'

function el(doc, tag, className, text) {
  const node = doc.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function svgEl(doc, tag, attrs) {
  const node = doc.createElementNS(SVG_NS, tag)
  Object.keys(attrs || {}).forEach((k) => node.setAttribute(k, String(attrs[k])))
  return node
}

function highlight(doc, text, query) {
  const frag = doc.createDocumentFragment()
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  String(text).split(new RegExp('(' + escaped + ')', 'gi')).forEach((part, i) => {
    frag.append(i % 2 ? el(doc, 'em', '', part) : part)
  })
  return frag
}

function suggestion(doc, item, query) {
  const row = el(doc, 'button', 'ld-ref-suggest-item')
  row.type = 'button'
  const title = el(doc, 'span', 'ld-ref-suggest-title')
  title.append(referenceTypeIcon(doc, item.type || 'doc'), highlight(doc, item.title || '未命名文档', query))
  if (Array.isArray(item.tags)) {
    for (const tag of item.tags) title.append(el(doc, 'span', 'ld-ref-suggest-tag', tag))
  }
  row.append(title)
  const summary = item.summary || item.snippet
  if (summary) {
    const excerpt = el(doc, 'span', 'ld-ref-suggest-summary')
    excerpt.append(highlight(doc, summary, query))
    row.append(excerpt)
  }
  const meta = item.meta || [item.owner?.name || item.owner, item.openedAt || item.modifiedAt].filter(Boolean).join(' · ')
  if (meta) row.append(el(doc, 'span', 'ld-ref-suggest-meta', meta))
  return row
}

function renderGraph(doc, graph, open) {
  const svg = svgEl(doc, 'svg', { viewBox: '0 0 800 460', class: 'ld-ref-graph-svg', 'aria-label': T.graphTitle })
  const nodes = graph?.nodes || []
  const center = { x: 400, y: 230 }
  const positions = nodes.map((_, i) => {
    const angle = (Math.PI * 2 * i) / Math.max(nodes.length, 1) - Math.PI / 2
    return { x: center.x + Math.cos(angle) * 200, y: center.y + Math.sin(angle) * 150 }
  })
  positions.forEach((p) => {
    svg.appendChild(svgEl(doc, 'line', { x1: center.x, y1: center.y, x2: p.x, y2: p.y, class: 'ld-ref-edge' }))
  })
  nodes.forEach((node, i) => {
    const p = positions[i]
    const classes = node.color === 'teal' ? 'ld-ref-node-teal' : node.color === 'yellow' ? 'ld-ref-node-yellow' : 'ld-ref-node-blue'
    const group = svgEl(doc, 'g')
    if (open) {
      group.setAttribute('role', 'button')
      group.setAttribute('tabindex', '0')
      group.setAttribute('aria-label', node.label || '文档')
      group.addEventListener('dblclick', () => open(node))
      group.addEventListener('keydown', event => {
        if (event.isComposing || !['Enter', ' '].includes(event.key)) return
        event.preventDefault()
        open(node)
      })
    }
    group.appendChild(svgEl(doc, 'circle', { cx: p.x, cy: p.y, r: 6, class: classes }))
    const label = svgEl(doc, 'text', { x: p.x + 10, y: p.y + 4, class: 'ld-ref-node-label' })
    label.textContent = node.label || '文档'
    group.appendChild(label)
    svg.appendChild(group)
  })
  svg.appendChild(svgEl(doc, 'circle', { cx: center.x, cy: center.y, r: 8, class: 'ld-ref-node-center' }))
  const centerLabel = svgEl(doc, 'text', { x: center.x + 14, y: center.y + 4, class: 'ld-ref-node-label' })
  centerLabel.textContent = graph?.center?.label || T.graphTitle
  svg.appendChild(centerLabel)
  return svg
}

function legend(doc) {
  const bar = el(doc, 'div', 'ld-ref-graph-legend')
  const current = el(doc, 'span', 'ld-ref-legend-item')
  const dot = el(doc, 'span', 'ld-ref-legend-ab')
  dot.textContent = '●'
  current.append(dot, document.createTextNode(T.legendCurrent))
  const by = el(doc, 'span', 'ld-ref-legend-item')
  const ab1 = el(doc, 'span', 'ld-ref-legend-ab'); ab1.textContent = 'AB'
  by.append(ab1, document.createTextNode(T.legendBy))
  const to = el(doc, 'span', 'ld-ref-legend-item')
  const ab2 = el(doc, 'span', 'ld-ref-legend-ab'); ab2.textContent = 'AB'
  to.append(ab2, document.createTextNode(T.legendTo))
  bar.append(current, by, to, el(doc, 'span', 'ld-ref-legend-item', T.legendDoubleClick), el(doc, 'span', 'ld-ref-legend-item', T.legendMore))
  return bar
}

/**
 * @param {object} options
 * @param {object} options.provider referencePanelProvider
 * @param {object} options.entryState 进入前视图状态（scrollTop / tab）
 * @param {() => void} options.onClose 返回文档
 * @param {(item:*) => void} options.onOpenReference 双击/点击引用项
 */
export function createReferenceGraph({ provider, current = () => true, entryState = {}, onClose = () => {}, onOpenReference = () => {} } = {}) {
  const doc = typeof document !== 'undefined' ? document : null
  const root = el(doc, 'div', 'ld-ref-graph')
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-label', T.graphTitle)

  const header = el(doc, 'header', 'ld-ref-graph-header')
  const back = el(doc, 'button', 'ld-ref-graph-back')
  back.type = 'button'
  back.appendChild(iconNode('reference-back', 18))
  back.setAttribute('aria-label', '返回文档')
  header.appendChild(back)
  header.appendChild(el(doc, 'h3', 'ld-ref-graph-title', T.graphTitle))

  const searchWrap = el(doc, 'div', 'ld-ref-graph-search')
  const input = el(doc, 'input')
  input.type = 'text'
  input.placeholder = T.graphSearch
  input.setAttribute('aria-label', T.graphSearch)
  const searchIco = iconNode('search', 14, 'ld-ref-graph-search-ico')
  const clear = el(doc, 'button', 'ld-ref-graph-search-clear')
  clear.type = 'button'
  clear.appendChild(iconNode('close', 12))
  clear.setAttribute('aria-label', '清空搜索')
  clear.hidden = true
  searchWrap.append(searchIco, input, clear)
  header.appendChild(searchWrap)

  const canvas = el(doc, 'div', 'ld-ref-graph-canvas')
  const suggest = el(doc, 'div', 'ld-ref-graph-suggest')
  suggest.hidden = true
  canvas.append(suggest)

  let graph = null, closed = false, searchToken = 0
  function close() {
    if (closed) return
    closed = true
    searchToken++
    onClose(entryState)
  }
  function open(item) {
    if (closed || !current()) return
    onOpenReference(item)
    close()
  }
  async function loadGraph() {
    if (!current()) return
    try {
      const data = await (provider?.getGraph?.() ?? SAMPLE_GRAPH)
      if (closed || !current()) return
      const sample = data?.sample === true
      canvas.insertBefore(renderGraph(doc, data, sample ? null : open), suggest)
      graph = data
      if (sample) canvas.appendChild(el(doc, 'p', 'ld-ref-graph-status', '示例关系图'))
    } catch {
      if (closed || !current()) return
      const error = el(doc, 'p', 'ld-ref-graph-status', '关系图加载失败，请返回后重试。')
      error.setAttribute('role', 'alert')
      canvas.appendChild(error)
    }
  }
  loadGraph()
  const unsubscribe = provider?.onReferenceAccessChanged?.(close)

  let composing = false, lastQuery = ''
  async function runSearch(event) {
    if (closed || !current()) return
    const q = composing || event?.isComposing ? '' : input.value.trim()
    clear.hidden = !input.value
    if (q && q === lastQuery) return
    lastQuery = q
    const token = ++searchToken
    replaceChildren(suggest)
    suggest.hidden = true
    if (!q) return
    try {
      const results = await provider?.searchDocs?.(q)
      if (token !== searchToken || !current()) return
      if (!results?.length) suggest.append(el(doc, 'p', 'ld-ref-suggest-empty', '未能找到相关结果'))
      else for (const item of results) {
        const row = suggestion(doc, item, q)
        row.addEventListener('click', () => { if (token === searchToken) open(item) })
        suggest.append(row)
      }
    } catch {
      if (token !== searchToken || !current()) return
      lastQuery = ''
      const retry = el(doc, 'button', 'ld-ref-suggest-item', '搜索失败，点击重试')
      retry.type = 'button'
      retry.addEventListener('click', () => { input.focus(); runSearch() })
      replaceChildren(suggest, retry)
    }
    suggest.hidden = false
  }
  input.addEventListener('compositionstart', () => { composing = true; runSearch() })
  input.addEventListener('compositionend', () => { composing = false; runSearch() })
  input.addEventListener('input', runSearch)
  clear.addEventListener('click', () => { input.value = ''; runSearch(); input.focus() })
  back.addEventListener('click', close)
  root.addEventListener('keydown', event => {
    if (event.isComposing || composing || event.keyCode === 229) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (suggest.hidden || (event.target !== input && !suggest.contains(event.target))) return
      const next = event.key === 'ArrowDown'
      const target = event.target === input ? next ? suggest.firstElementChild : suggest.lastElementChild
        : (next ? event.target.nextElementSibling : event.target.previousElementSibling) || input
      if (!target?.matches('button, input')) return
      event.preventDefault()
      target.focus()
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  })

  root.append(header, canvas, legend(doc))
  return {
    node: root,
    getGraph: () => graph,
    getEntryState: () => ({ ...entryState }),
    focus() { input.focus({ preventScroll: true }) },
    destroy() { closed = true; searchToken++; unsubscribe?.(); root.remove() },
  }
}

/** 独立挂载关系图到宿主（供 UI API 调用）。 */
export function openReferenceGraph({ host, provider, entryState, onClose, onOpenReference }) {
  const view = createReferenceGraph({ provider, entryState, onClose, onOpenReference })
  ;(host || document.body).appendChild(view.node)
  view.focus()
  return view
}

// re-export 供调用方按需取面板模块（避免循环依赖时重复 import provider 文案）。
export { createReferencePanel }
