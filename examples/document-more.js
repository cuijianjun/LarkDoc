import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { drag, dragEnable } from 'd3-drag'
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation } from 'd3-force'
import { select } from 'd3-selection'
import { zoom, zoomIdentity } from 'd3-zoom'
import { installHostDialogStyles } from './host-dialog.js'
import { iconNode } from '../src/ui/icon.js'
import './document-more.css'

const authorKey = new PluginKey('larkdocHostAuthors')
let nextReferenceHelpId = 0
const referenceGraphStep = 196

function branchPositions(width, height, root, ids, edges, anchor) {
  const step = referenceGraphStep, marginX = 100, marginY = 52
  const columns = Math.floor((width - 2 * marginX) / step) + 1
  const rows = Math.floor((height - 2 * marginY) / step) + 1
  if (columns < 3 || rows < 3 || ids.size > columns * rows) return null
  const fits = ([x, y]) => x >= marginX && x <= width - marginX && y >= marginY && y <= height - marginY
  const start = anchor ? anchor.map(Math.round) : null
  const origin = start && fits(start) ? start : [Math.round(width / 2), Math.round(height / 2)]
  const positions = new Map([[root, origin]]), occupied = new Set([origin.join(',')])
  const neighbors = new Map([...ids.keys()].map(id => [id, []]))
  for (const { from, to } of edges) {
    if (!neighbors.has(from) || !neighbors.has(to)) continue
    neighbors.get(from).push([to, 1])
    neighbors.get(to).push([from, -1])
  }
  const queue = [root]
  for (const id of queue) {
    const [x, y] = positions.get(id)
    for (const [peer, direction] of neighbors.get(id)) {
      if (positions.has(peer)) continue
      // 先沿引用方向，再从这一段关系本身向上下分支展开。
      const slots = [[direction, 0], [0, 1], [0, -1], [direction, 1], [direction, -1],
        [-direction, 0], [-direction, 1], [-direction, -1]]
      const point = slots.map(([dx, dy]) => [x + dx * step, y + dy * step])
        .find(candidate => fits(candidate) && !occupied.has(candidate.join(',')))
      if (!point) return null
      positions.set(peer, point)
      occupied.add(point.join(','))
      queue.push(peer)
    }
  }
  return positions.size === ids.size ? positions : null
}

export function createDocumentMore({ host, editor, current, port = {} }) {
  const dom = host.ownerDocument
  const returnFocus = () => host.querySelector('.lark-doc-more-btn')?.focus({ preventScroll: true })
  const node = (tag, text) => {
    const result = dom.createElement(tag)
    if (text !== undefined) result.textContent = text
    return result
  }
  const button = (text, run, style = '') => {
    const result = node('button', text)
    result.type = 'button'; result.className = ('larkdoc-host-btn ' + style).trim()
    result.addEventListener('click', run)
    return result
  }
  let dialog, stopDialog, previousFocus, graphCloseTimer, enabledAuthors = false, destroyed = false, savingReferences = false
  const alive = () => !destroyed && current()
  const references = port.references
  const footer = references && node('section')
  const referenceId = footer ? `larkdoc-references-${++nextReferenceHelpId}` : ''
  const referenceGroups = () => [references.backlinks ?? [], references.mentioned ?? []]
  let referenceTab = references?.mentioned?.length ? 1 : 0
  let referenceRequest, referenceGeneration = 0, referenceError = false, referenceLoaded = !references?.load
  let refreshAfterRequest = false, refreshOpenGraph
  const dismissReferenceHelp = event => {
    if (event.isComposing || event.key !== 'Escape' || !alive() || footer.hidden) return
    footer.querySelector('.larkdoc-reference-help:is(:hover, :focus-within)')?.classList.add('is-dismissed')
  }
  if (footer) {
    footer.className = 'larkdoc-document-references'
    footer.setAttribute('aria-label', '引用列表')
    const paper = host.querySelector('.lark-doc-paper')
    paper?.insertBefore(footer, paper.querySelector(':scope > .lark-doc-comment-layer'))
    dom.addEventListener('keydown', dismissReferenceHelp, true)
  }

  function closeDialog(restore = true) {
    if (!dialog) return
    const active = dialog
    clearTimeout(graphCloseTimer); graphCloseTimer = null
    dialog = null; stopDialog?.(); stopDialog = null
    active.remove()
    if (restore && alive()) {
      if (previousFocus?.isConnected && !previousFocus.closest('[hidden]')) previousFocus.focus({ preventScroll: true })
      else returnFocus()
    }
    previousFocus = null
  }
  function requestDialogClose() {
    if (!dialog?.classList.contains('larkdoc-reference-graph') || !dom.defaultView.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      closeDialog()
      return
    }
    if (graphCloseTimer) return
    const leaving = dialog
    leaving.classList.add('is-exiting')
    leaving.addEventListener('animationend', event => {
      if (dialog === leaving && event.animationName === 'larkdoc-reference-exit') closeDialog()
    })
    graphCloseTimer = setTimeout(() => { if (dialog === leaving) closeDialog() }, 350)
  }
  function openDialog(title, side = false) {
    closeDialog(false)
    installHostDialogStyles(dom)
    previousFocus = dom.activeElement
    const active = dialog = node('dialog')
    active.className = 'larkdoc-host-dialog larkdoc-more-dialog' + (side ? ' is-side' : '')
    active.setAttribute('aria-label', title)
    const heading = node('h2', title), close = button('×', requestDialogClose)
    close.setAttribute('aria-label', '关闭')
    const header = node('header'); header.append(heading, close)
    const body = node('section')
    active.append(header, body); dom.body.append(active)
    active.addEventListener('cancel', event => { event.preventDefault(); if (!event.isComposing) requestDialogClose() })
    active.showModal()
    return { active, body }
  }
  function openApplications() {
    const { active, body } = openDialog('文档应用', true)
    const search = node('input')
    search.type = 'search'; search.placeholder = '搜索应用名称'
    search.setAttribute('aria-label', search.placeholder)
    const status = node('p', port.searchApplications ? '应用获授权后，可以对这份文档执行自动化操作。' : '当前宿主尚未接入应用目录。')
    status.setAttribute('role', 'status')
    const results = node('div'), controls = node('div'), permission = node('select')
    permission.setAttribute('aria-label', '应用权限')
    for (const [value, label] of [['read', '可阅读'], ['edit', '可编辑']]) {
      const option = node('option', label); option.value = value; permission.append(option)
    }
    let selected, lookup, lookupTimer, adding
    const activeView = () => alive() && dialog === active
    stopDialog = () => { clearTimeout(lookupTimer); lookup?.abort(); adding?.abort() }
    const submit = button('添加', async () => {
      if (!activeView() || !selected || adding || !port.addApplication) return
      const app = selected, role = permission.value, operation = adding = new AbortController()
      search.disabled = permission.disabled = submit.disabled = true
      results.querySelectorAll('button').forEach(row => { row.disabled = true })
      try {
        const receipt = await port.addApplication({ appId: app.id, permission: role, signal: operation.signal })
        if (!activeView() || operation.signal.aborted) return
        if (receipt?.status !== 'added' || receipt.appId !== app.id || receipt.permission !== role) throw Error('APP_ADD_UNCONFIRMED')
        selected = null; controls.hidden = true; results.replaceChildren()
        status.textContent = `已添加 ${app.name}`
      } catch {
        if (activeView() && !operation.signal.aborted) status.textContent = '未能确认应用已添加，请重试。'
      } finally {
        if (activeView()) {
          adding = null; search.disabled = permission.disabled = false; submit.disabled = !selected
          results.querySelectorAll('button').forEach(row => { row.disabled = row.dataset.installed === 'true' })
        }
      }
    }, 'is-primary')
    controls.className = 'larkdoc-more-application-controls'
    controls.append(permission, submit); controls.hidden = true
    body.append(search, status, results, controls)
    search.disabled = !port.searchApplications
    search.focus()
    search.addEventListener('input', () => {
      clearTimeout(lookupTimer); lookup?.abort(); lookup = null
      const query = search.value.trim()
      results.replaceChildren(); selected = null; controls.hidden = true
      status.textContent = query ? '正在搜索…' : '应用获授权后，可以对这份文档执行自动化操作。'
      if (!query) return
      const operation = lookup = new AbortController()
      lookupTimer = setTimeout(async () => {
        const show = () => activeView() && lookup === operation && !operation.signal.aborted
        try {
          const entries = await port.searchApplications({ query, signal: operation.signal })
          if (!show()) return
          if (!Array.isArray(entries)) throw Error('APP_DIRECTORY_UNAVAILABLE')
          const apps = entries.filter(app => typeof app?.id === 'string' && app.id && typeof app.name === 'string' && app.name).slice(0, 50)
          status.textContent = apps.length ? '' : '未能找到相关结果'
          for (const app of apps) {
            const row = button(app.name + (app.installed ? ' · 已添加' : ''), () => {
              selected = app; permission.value = 'read'; controls.hidden = false
              submit.disabled = !port.addApplication
              permission.focus()
            })
            row.classList.add('larkdoc-more-app-result'); row.disabled = app.installed === true
            row.dataset.installed = String(row.disabled)
            results.append(row)
          }
        } catch { if (show()) status.textContent = '无法搜索应用，请重新输入后重试。' }
      }, 200)
    })
    return true
  }

  function referenceLink(label, href, documentId) {
    if (typeof href !== 'string' || !href) return node('span', label)
    try {
      const url = new URL(href, dom.baseURI)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return node('span', label)
      // A live reference has no native URL activation before the target access check.
      if (documentId && references.open) {
        const open = () => references.open(documentId, url.href, () => {
          invalidateReferences()
          void refreshReferences()
        })
        const link = button(label, open)
        link.setAttribute('role', 'link')
        link.addEventListener('auxclick', event => { if (event.button === 1) open() })
        return link
      }
      const link = node('a', label); link.href = url.href
      link.target = '_blank'; link.rel = 'noopener noreferrer'
      link.addEventListener('click', event => { if (!alive()) event.preventDefault() })
      return link
    } catch { return node('span', label) }
  }
  function refreshReferences(trailing = false) {
    if (!alive() || !references?.load) return Promise.resolve(alive())
    if (referenceRequest) {
      refreshAfterRequest ||= trailing
      return referenceRequest
    }
    const generation = referenceGeneration
    referenceRequest = (async () => {
      let next, failed = false
      try { next = await references.load() } catch { failed = true }
      if (!alive() || generation !== referenceGeneration) return false
      const before = referenceGroups()
      const groups = [next?.backlinks || [], next?.mentioned || []]
      const changed = JSON.stringify(before) !== JSON.stringify(groups)
      if (!referenceLoaded && groups[1].length) referenceTab = 1
      const mustRender = changed || !referenceLoaded || referenceError !== failed || references.partial !== next?.partial
      referenceLoaded = true; referenceError = failed
      references.backlinks = groups[0]; references.mentioned = groups[1]; references.partial = next?.partial
      if (mustRender) {
        const returnFromGraph = changed && dialog?.classList.contains('larkdoc-reference-graph')
        if (returnFromGraph) closeDialog(false)
        renderReferences()
        if (returnFromGraph) footer.querySelector('[aria-haspopup="dialog"]')?.focus({ preventScroll: true })
      }
      if (!failed) void refreshOpenGraph?.()
      return !failed
    })().finally(() => {
      if (generation !== referenceGeneration) return
      referenceRequest = null
      if (refreshAfterRequest) {
        refreshAfterRequest = false
        void refreshReferences()
      }
    })
    return referenceRequest
  }
  function invalidateReferences() {
    if (!references?.load) return
    referenceGeneration++
    referenceRequest = null
    refreshAfterRequest = false
    referenceLoaded = referenceError = false
    references.backlinks = []; references.mentioned = []; references.partial = false
    const returnFromGraph = dialog?.classList.contains('larkdoc-reference-graph')
    if (returnFromGraph) closeDialog(false)
    renderReferences()
    if (returnFromGraph && alive()) returnFocus()
  }
  function renderReferences() {
    if (!footer) return
    footer.hidden = !alive() || !references.visible
    footer.replaceChildren()
    if (footer.hidden) return
    const heading = node('header')
    const tabs = node('div'), help = node('div'), controls = node('div'), results = node('div')
    const entries = referenceGroups()
    tabs.className = 'larkdoc-reference-tabs'; tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', '引用方向')
    results.className = 'larkdoc-reference-results'
    results.id = `${referenceId}-list`; results.setAttribute('role', 'tabpanel')
    const showTab = index => {
      referenceTab = index
      tabButtons.forEach((tab, position) => {
        tab.setAttribute('aria-selected', String(position === index)); tab.tabIndex = position === index ? 0 : -1
      })
      results.replaceChildren()
      results.setAttribute('aria-labelledby', tabButtons[index].id)
      if (referenceError) {
        const retry = button('重新加载', () => void refreshReferences())
        results.append(node('p', '暂时无法读取引用关系'), retry)
        return
      }
      if (!entries[index].length) {
        results.append(node('p', !referenceLoaded ? '正在读取引用关系…' : references.partial ? '部分引用暂未加载' :
          index === 0 ? '本文暂未被其它文档引用' : '本文暂无引用的文档'))
        return
      }
      for (const entry of entries[index]) {
        const link = referenceLink(entry.title, entry.href, entry.docId)
        link.classList.add('larkdoc-reference-link')
        link.prepend(iconNode('library-document', 16))
        if (!entry.context) { results.append(link); continue }
        const details = node('details'), summary = node('summary')
        summary.append(link)
        details.append(summary, referenceLink(entry.context, entry.contextHref))
        results.append(details)
      }
      if (references.partial) results.append(node('p', '部分引用暂未加载'))
    }
    const names = ['反向引用', '本文引用']
    const tabButtons = names.map((title, index) => {
      const tab = button(`${title} (${entries[index].length})`, () => showTab(index))
      tab.id = `${referenceId}-tab-${index}`; tab.setAttribute('role', 'tab'); tab.setAttribute('aria-controls', results.id)
      return tab
    })
    tabs.addEventListener('keydown', event => {
      if (event.isComposing || !tabButtons.includes(event.target) || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      const index = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - referenceTab
      showTab(index); tabButtons[index].focus()
    })
    const explanation = node('span', '反向引用显示引用了本文档的其它文档。')
    const trigger = button('', () => help.classList.remove('is-dismissed'))
    explanation.id = `${referenceId}-help`
    trigger.setAttribute('aria-label', '了解反向引用'); trigger.setAttribute('aria-describedby', explanation.id)
    trigger.append(iconNode('menu-help', 12))
    help.className = 'larkdoc-reference-help'; explanation.setAttribute('role', 'tooltip')
    help.addEventListener('pointerenter', () => help.classList.remove('is-dismissed'))
    help.addEventListener('focusin', () => help.classList.remove('is-dismissed'))
    help.append(trigger, explanation)
    tabs.append(tabButtons[0], help, tabButtons[1])
    controls.className = 'larkdoc-reference-tools'
    const graph = button('关系图', async () => {
      if ((references.loadGraph || await refreshReferences()) && alive() && references.visible) openReferenceGraph(footer.querySelector('[aria-haspopup="dialog"]'))
    })
    graph.setAttribute('aria-haspopup', 'dialog'); graph.prepend(iconNode('reference-graph', 14))
    graph.disabled = !referenceLoaded || referenceError
    const hide = button('', () => { void setReferenceVisibility(false) })
    hide.setAttribute('aria-label', '隐藏引用列表')
    hide.append(iconNode('workspace-search-clear', 16))
    hide.hidden = typeof references.setVisible !== 'function'
    controls.append(graph, hide); heading.append(tabs, controls); footer.append(heading, results)
    showTab(referenceTab)
  }
  function openReferenceGraph(trigger) {
    if (!alive() || dialog?.classList.contains('larkdoc-reference-graph')) return
    const { active, body } = openDialog('文档关系图')
    previousFocus = trigger || previousFocus
    active.classList.add('larkdoc-reference-graph')
    const header = active.querySelector('header'), close = header.querySelector('button')
    close.setAttribute('aria-label', '返回文档'); close.replaceChildren(iconNode('reference-back', 20)); header.prepend(close)
    header.querySelector('h2').prepend(iconNode('reference-graph', 18))
    const search = node('input'), graph = node('div'), stage = node('div'), scene = node('div')
    const legend = node('p', '当前选择的文档　 ·　 A 被 B 引用　 ·　 A 引用 B　 ·　 双击打开文档')
    const status = node('p')
    status.className = 'larkdoc-reference-graph-status'
    status.setAttribute('role', 'status')
    search.type = 'search'; search.placeholder = '搜索'; search.setAttribute('aria-label', '搜索')
    const searchBox = node('div'); searchBox.className = 'larkdoc-reference-graph-search'
    searchBox.append(iconNode('workspace-search-field', 16), search)
    const svg = tag => dom.createElementNS('http://www.w3.org/2000/svg', tag)
    const edges = svg('svg'); edges.setAttribute('aria-hidden', 'true')
    stage.className = 'larkdoc-reference-graph-stage'
    stage.tabIndex = 0
    stage.setAttribute('role', 'group')
    stage.setAttribute('aria-label', '关系图画布，方向键平移，加号和减号缩放，0 复位')
    scene.className = 'larkdoc-reference-graph-scene'
    scene.append(edges, graph)
    stage.append(scene, status); header.append(searchBox); body.append(stage, legend)
    graph.className = 'larkdoc-reference-graph-nodes'
    const root = references.sourceId ?? referenceId
    const nodes = new Map()
    let selected = root, relationships = [], positions, renderedGraphKey
    let graphPending = false, graphTrailing = false, edgeFrame, motionEnds = 0
    const activeGraph = () => alive() && dialog === active && !active.classList.contains('is-exiting')
    const view = dom.defaultView
    const reducedMotion = view.matchMedia('(prefers-reduced-motion: reduce)')
    const stageSelection = select(stage)
    const scaleLimits = [0.5, 2]
    let camera = zoomIdentity, simulation, cameraSource, activeNode, lastTouchDrag
    // 原有弹层入场会缩放 HTML 容器。D3 的 HTML pointer 坐标在落位后才与画布一致。
    const canStartGesture = () => activeGraph() && Math.abs(stage.getBoundingClientRect().width - stage.offsetWidth) < 0.5
    const controls = node('div')
    controls.className = 'larkdoc-reference-graph-zoom'
    controls.setAttribute('role', 'group'); controls.setAttribute('aria-label', '画布缩放')
    const zoomOut = node('button', '−'), resetView = node('button', '100%'), zoomIn = node('button', '+')
    for (const [button, label] of [[zoomOut, '缩小'], [resetView, '重置画布'], [zoomIn, '放大']]) {
      button.type = 'button'
      button.setAttribute('aria-label', label)
      button.title = label
      controls.append(button)
    }
    body.append(controls)
    const cameraBehavior = zoom()
      .extent(() => [[0, 0], [stage.clientWidth, stage.clientHeight]])
      .scaleExtent(scaleLimits)
      .clickDistance(4)
      .filter(event => {
        if (!canStartGesture() || activeNode || event.button) return false
        if (cameraSource && cameraSource !== event.type) return false
        if (event.type === 'wheel') return !!positions || event.ctrlKey
        if (event.type === 'touchstart') {
          return !!positions && Array.from(event.touches).every(({ target }) =>
            stage.contains(target) && !target.closest?.('[data-reference-node]'))
        }
        return !event.ctrlKey && !event.target.closest('[data-reference-node]')
      })
      .on('start', event => {
        cameraSource = event.sourceEvent?.type
        stage.classList.toggle('is-panning', cameraSource === 'mousedown')
      })
      .on('zoom', event => {
        camera = event.transform
        scene.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.k})`
        resetView.textContent = `${Math.round(camera.k * 100)}%`
        zoomOut.disabled = camera.k <= scaleLimits[0]
        zoomIn.disabled = camera.k >= scaleLimits[1]
      })
      .on('end', () => {
        cameraSource = undefined
        stage.classList.remove('is-panning')
      })
    stageSelection.call(cameraBehavior).on('dblclick.zoom', null)
    const adjustZoom = direction => stageSelection.call(cameraBehavior.scaleBy, 2 ** (0.2 * direction))
    const resetCamera = () => stageSelection.call(cameraBehavior.transform, zoomIdentity)
    zoomOut.addEventListener('click', () => adjustZoom(-1))
    zoomIn.addEventListener('click', () => adjustZoom(1))
    resetView.addEventListener('click', resetCamera)
    stage.addEventListener('keydown', event => {
      if (event.target !== stage || event.ctrlKey || event.metaKey || event.altKey) return
      const pan = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[event.key]
      if (pan) stageSelection.call(cameraBehavior.translateBy, pan[0] / camera.k, pan[1] / camera.k)
      else if (event.key === '+' || event.key === '=') adjustZoom(1)
      else if (event.key === '-' || event.key === '−') adjustZoom(-1)
      else if (event.key === '0') resetCamera()
      else return
      event.preventDefault()
    })
    stage.addEventListener('focusin', event => {
      if (!positions || !event.target.matches('[data-reference-node]') || activeNode) return
      const item = event.target.getBoundingClientRect(), area = stage.getBoundingClientRect()
      const clipDelta = (start, end, min, max) => start < min ? min - start : end > max ? max - end : 0
      const dx = clipDelta(item.left, item.right, area.left + 4, area.right - 4)
      const dy = clipDelta(item.top, item.bottom, area.top + 4, area.bottom - 4)
      const scale = area.width / stage.offsetWidth * camera.k
      if (scale && (dx || dy)) stageSelection.call(cameraBehavior.translateBy, dx / scale, dy / scale)
    })
    function writePosition(id, x, y) {
      const item = nodes.get(id)
      item.style.setProperty('--larkdoc-reference-x', `${x}px`)
      item.style.setProperty('--larkdoc-reference-y', `${y}px`)
    }
    function stopSimulation() {
      simulation?.stop()
      simulation = undefined
    }
    const scenePoint = (item, area, scale) => [
      (item.left + item.width / 2 - area.left) / scale,
      (item.top + item.height / 2 - area.top) / scale,
    ]
    const nodeDrag = drag()
      .container(stage)
      .clickDistance(4)
      .filter(event => !!positions && canStartGesture() && !cameraSource && !activeNode && !event.ctrlKey && !event.button)
      .subject((event, id) => {
        if (activeNode) return null
        const item = nodes.get(id), rect = item.getBoundingClientRect(), area = stage.getBoundingClientRect()
        return { item, mouse: event.identifier === 'mouse', x: rect.left + rect.width / 2 - area.left, y: rect.top + rect.height / 2 - area.top }
      })
      .on('start', event => {
        activeNode = event.subject
        lastTouchDrag = undefined
      })
      .on('drag', (event, id) => {
        const subject = event.subject
        if (!positions || activeNode !== subject || nodes.get(id) !== subject.item || !activeGraph()) return
        if (!subject.moved) {
          if (Math.hypot(event.x - subject.x, event.y - subject.y) <= 4) return
          subject.moved = true
          stopSimulation()
          // 从当前渲染帧接管，避免在选中布局的过渡中拖动时跳位。
          if (graph.classList.contains('is-relayout')) {
            const area = scene.getBoundingClientRect(), scale = area.width / scene.offsetWidth
            for (const [key, item] of nodes) {
              if (!item.hidden) positions.set(key, scenePoint(item.getBoundingClientRect(), area, scale))
            }
            for (const [key, [x, y]] of positions) writePosition(key, x, y)
          }
          graph.classList.remove('is-relayout')
          motionEnds = 0
          if (!reducedMotion.matches) {
            const particles = [...positions].map(([key, [x, y]]) => ({ id: key, x, y }))
            subject.particle = particles.find(particle => particle.id === id)
            const links = relationships.filter(({ from, to }) => positions.has(from) && positions.has(to))
              .map(({ from, to }) => ({ source: from, target: to }))
            simulation = forceSimulation(particles)
              .alpha(0.3)
              .alphaTarget(0.16)
              .force('link', forceLink(links).id(particle => particle.id).distance(referenceGraphStep))
              .force('charge', forceManyBody())
              .force('center', forceCenter(
                particles.reduce((sum, particle) => sum + particle.x, 0) / particles.length,
                particles.reduce((sum, particle) => sum + particle.y, 0) / particles.length,
              ).strength(0.08))
              .force('collision', forceCollide(84))
              .on('tick', () => {
                for (const { id: key, x, y } of particles) {
                  positions.set(key, [x, y])
                  writePosition(key, x, y)
                }
                drawEdges()
              })
            subject.simulation = simulation
          }
        }
        const scale = stage.getBoundingClientRect().width / stage.offsetWidth
        const [x, y] = camera.invert([event.x / scale, event.y / scale])
        if (subject.particle && subject.simulation === simulation) {
          subject.particle.x = subject.particle.fx = x
          subject.particle.y = subject.particle.fy = y
        }
        positions.set(id, [x, y])
        writePosition(id, x, y)
        drawEdges()
      })
      .on('end', event => {
        const subject = event.subject
        if (activeNode !== subject) return
        activeNode = undefined
        if (!subject.mouse && subject.moved) lastTouchDrag = { item: subject.item, time: view.performance.now() }
        const { particle, simulation: draggedSimulation } = subject
        if (particle && draggedSimulation === simulation) {
          particle.fx = particle.fy = null
          simulation.alphaTarget(0)
        }
      })
    function drawModel(model) {
      const title = references.title || '当前文档'
      const key = JSON.stringify([title, model])
      // 后台刷新返回相同关系时保留按钮身份，双击不会被中途重建打断。
      if (key === renderedGraphKey) return
      renderedGraphKey = key
      const hadFocus = graph.contains(dom.activeElement) ? dom.activeElement.dataset.referenceNode : null
      if (activeNode && !activeNode.mouse) activeNode = undefined
      nodes.clear()
      relationships = model.edges
      const levels = new Map([[root, 0]])
      for (const { from, to } of relationships) {
        if (to === root) levels.set(from, -1)
        if (from === root && !levels.has(to)) levels.set(to, 1)
      }
      for (const { from, to } of relationships) {
        if (!levels.has(to) && Math.abs(levels.get(from)) === 1) levels.set(to, levels.get(from) * 2)
        if (!levels.has(from) && Math.abs(levels.get(to)) === 1) levels.set(from, levels.get(to) * 2)
      }
      if (!levels.has(selected)) selected = root
      const depth = [...levels.values()].some(level => Math.abs(level) === 2) ? 2 : 1
      const columns = Array.from({ length: 2 * depth + 1 }, () => {
        const column = node('div')
        column.className = 'larkdoc-reference-graph-direction'
        return column
      })
      graph.style.setProperty('--larkdoc-reference-columns', columns.length)
      const entries = [{ id: root, title }, ...model.nodes]
      for (const entry of entries) {
        const id = entry.id ?? entry.docId ?? entry.href, level = levels.get(id)
        if (level === undefined || nodes.has(id)) continue
        const target = id === root ? null : referenceLink(entry.title, entry.href, entry.docId)
        const item = node('button')
        item.type = 'button'
        item.dataset.referenceNode = id
        item.dataset.referenceDepth = Math.abs(level)
        item.append(iconNode('library-document', 16), node('span', entry.title))
        const open = () => { if (activeGraph() && target && target.tagName !== 'SPAN') target.click() }
        item.addEventListener('dblclick', open)
        item.addEventListener('click', event => {
          if (!activeGraph()) return
          const touchClick = event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents
          if (touchClick && lastTouchDrag?.item === item && view.performance.now() - lastTouchDrag.time < 400) {
            lastTouchDrag = undefined
            return
          }
          if (selected !== id) {
            selected = id
            placeGraph(true)
          }
          drawEdges()
          if (event.detail === 0 || touchClick) open()
        })
        select(item).datum(id).call(nodeDrag).style('touch-action', null)
        nodes.set(id, item)
        columns[level + depth].append(item)
      }
      graph.replaceChildren(...columns)
      placeGraph()
      filter()
      if (hadFocus) (nodes.get(hadFocus) || search).focus({ preventScroll: true })
      status.textContent = model.partial ? '部分关系暂未加载' : ''
    }
    const drawEdges = () => {
      const viewport = scene.getBoundingClientRect()
      const scale = viewport.width / scene.offsetWidth
      if (!scale || !viewport.width) return
      const center = rect => scenePoint(rect, viewport, scale)
      const neighbors = new Set([selected])
      const rects = new Map()
      for (const [id, item] of nodes) if (!item.hidden) rects.set(id, item.getBoundingClientRect())
      const lines = dom.createDocumentFragment()
      for (const { from, to } of relationships) {
        if (!rects.has(from) || !rects.has(to)) continue
        if (from === selected) neighbors.add(to)
        if (to === selected) neighbors.add(from)
        const start = center(rects.get(from)), targetBox = rects.get(to), end = center(targetBox)
        const angle = Math.atan2(end[1] - start[1], end[0] - start[0])
        const offset = Math.min(targetBox.width / (2 * Math.abs(Math.cos(angle))), targetBox.height / (2 * Math.abs(Math.sin(angle)))) / scale + 2
        const tip = [end[0] - offset * Math.cos(angle), end[1] - offset * Math.sin(angle)]
        const head = direction => [tip[0] - 5 * Math.cos(direction), tip[1] - 5 * Math.sin(direction)]
        const line = svg('path')
        line.setAttribute('d', `M${start.join(' ')} L${tip.join(' ')} M${head(angle - .48).join(' ')} L${tip.join(' ')} L${head(angle + .48).join(' ')}`)
        line.classList.add(to === selected ? 'is-backlink' : from === selected ? 'is-outbound' : 'is-dimmed')
        lines.append(line)
      }
      for (const [id, item] of nodes) {
        item.setAttribute('aria-pressed', String(id === selected))
        item.classList.toggle('is-dimmed', !neighbors.has(id))
      }
      edges.replaceChildren(lines)
    }
    function placeGraph(keepClickedPosition = false) {
      if (!nodes.size || keepClickedPosition && !positions) return
      let anchor = positions?.get(selected)
      if (keepClickedPosition) {
        const area = scene.getBoundingClientRect(), item = nodes.get(selected).getBoundingClientRect()
        const scale = area.width / scene.offsetWidth
        if (scale) anchor = scenePoint(item, area, scale)
      }
      const next = branchPositions(stage.clientWidth, stage.clientHeight, selected, nodes, relationships, anchor)
      if (!next && keepClickedPosition) return
      stopSimulation()
      if (positions && !next) resetCamera()
      const animate = keepClickedPosition && next && !reducedMotion.matches
      stage.classList.toggle('is-spatial', !!next)
      graph.classList.toggle('is-branch-layout', !!next)
      graph.classList.toggle('is-relayout', !!animate)
      for (const [id, [x, y]] of next || []) writePosition(id, x, y)
      positions = next
      motionEnds = animate ? view.performance.now() + 220 : 0
      if (animate) queueEdges()
    }
    const queueEdges = () => {
      if (edgeFrame !== undefined || !activeGraph()) return
      edgeFrame = view.requestAnimationFrame(time => {
        edgeFrame = undefined
        drawEdges()
        if (time < motionEnds) queueEdges()
        else graph.classList.remove('is-relayout')
      })
    }
    const resize = new view.ResizeObserver(() => { if (activeGraph()) { placeGraph(); queueEdges() } })
    resize.observe(stage)
    graph.addEventListener('scroll', queueEdges, { passive: true })
    stopDialog = () => {
      stopSimulation()
      stageSelection.on('.zoom', null)
      if (cameraSource === 'mousedown') select(view).on('mousemove.zoom mouseup.zoom', null)
      if (activeNode?.mouse) select(view).on('mousemove.drag mouseup.drag', null)
      if (cameraSource === 'mousedown' || activeNode?.mouse) dragEnable(view)
      resize.disconnect(); view.cancelAnimationFrame(edgeFrame)
      refreshOpenGraph = null
    }
    const matches = () => Array.from(nodes).filter(([id, item]) => id !== root && !item.hidden).map(([, item]) => item)
    const filter = () => {
      const query = search.value.trim().toLocaleLowerCase()
      for (const [id, item] of nodes) item.hidden = id !== root && !item.textContent.toLocaleLowerCase().includes(query)
      drawEdges()
    }
    search.addEventListener('input', event => { if (!event.isComposing) filter() })
    search.addEventListener('compositionend', filter)
    search.addEventListener('keydown', event => {
      if (event.isComposing) return
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const links = matches()
        links[event.key === 'ArrowUp' ? links.length - 1 : 0]?.focus()
      } else if (event.key === 'Enter') {
        event.preventDefault()
        matches()[0]?.click()
      }
    })
    if (references.loadGraph) {
      async function refreshGraph() {
        if (!activeGraph()) return
        if (graphPending) { graphTrailing = true; return }
        graphPending = true
        if (!nodes.size) status.textContent = '正在读取关系图…'
        try {
          const model = await references.loadGraph()
          if (activeGraph()) drawModel(model)
        } catch {
          if (!activeGraph()) return
          const hadFocus = graph.contains(dom.activeElement)
          renderedGraphKey = undefined
          stopSimulation()
          if (activeNode && !activeNode.mouse) activeNode = undefined
          positions = null
          resetCamera()
          stage.classList.remove('is-spatial')
          nodes.clear(); graph.replaceChildren(); edges.replaceChildren()
          if (hadFocus) search.focus()
          status.textContent = '暂时无法读取关系图'
        } finally {
          graphPending = false
          if (graphTrailing && activeGraph()) { graphTrailing = false; void refreshGraph() }
        }
      }
      refreshOpenGraph = refreshGraph
      void refreshOpenGraph()
    } else {
      const [backlinks, mentioned] = referenceGroups()
      drawModel({
        nodes: [...backlinks, ...mentioned],
        edges: [...backlinks.map(entry => ({ from: entry.docId ?? entry.href, to: root })),
          ...mentioned.map(entry => ({ from: root, to: entry.docId ?? entry.href }))],
      })
    }
    close.focus()
  }
  async function changeReferences(visible, skipConfirmation = false) {
    if (!alive() || savingReferences || typeof references?.setVisible !== 'function') return false
    savingReferences = true
    try {
      if (await references.setVisible({ visible, skipConfirmation }) !== true || !alive()) return false
      renderReferences()
      return true
    } catch { return false }
    finally { savingReferences = false }
  }
  function setReferenceVisibility(visible) {
    if (visible === references.visible) return true
    if (visible || references.skipConfirmation) {
      return changeReferences(visible, references.skipConfirmation).then(changed => {
        if (changed && footer.hidden && alive()) returnFocus()
        return changed
      })
    }
    const { active, body } = openDialog('是否隐藏引用列表？')
    const check = node('input'), label = node('label'), actions = node('footer'), status = node('p')
    check.type = 'checkbox'; label.append(check, dom.createTextNode('不再提示'))
    status.setAttribute('role', 'status')
    const cancel = button('取消', () => closeDialog())
    const confirm = button('隐藏', async () => {
      if (confirm.disabled) return
      confirm.disabled = true
      try {
        if (await changeReferences(false, check.checked) && dialog === active) closeDialog()
        else if (dialog === active) status.textContent = '无法隐藏引用列表，请重试。'
      } catch { if (dialog === active) status.textContent = '无法隐藏引用列表，请重试。' }
      finally { confirm.disabled = false }
    }, 'is-primary')
    body.append(node('p', references.load ? '隐藏后只影响自己的视图。可在「更多 → 显示引用列表」重新开启。' :
      '隐藏后，协作者将无法查看引用列表。可在「更多 → 显示引用列表」重新开启。'), label, status)
    actions.append(cancel, confirm); active.append(actions); cancel.focus()
    return true
  }
  function showAuthors(enabled) {
    if (!editor || editor.isDestroyed || !port.blockAuthors) return false
    if (enabled === enabledAuthors) return true
    if (enabled) {
      const decorations = doc => {
        const list = []
        doc.descendants((block, position) => {
          const name = block.isTextblock && port.blockAuthors.get(block.attrs.blockId)
          if (typeof name !== 'string' || !name) return
          list.push(Decoration.node(position, position + block.nodeSize, { 'data-host-block-author': name.slice(0, 128) }))
        })
        return DecorationSet.create(doc, list)
      }
      editor.registerPlugin(new Plugin({
        key: authorKey,
        state: { init: (_, state) => decorations(state.doc), apply: (tr, old) => tr.docChanged ? decorations(tr.doc) : old },
        props: { decorations: state => authorKey.getState(state) },
      }))
    } else editor.unregisterPlugin(authorKey)
    enabledAuthors = enabled
    return true
  }

  renderReferences()
  return {
    current: alive,
    refreshReferences,
    invalidateReferences,
    supportedActions: ['applications', ...(references ? ['references'] : []), ...(port.blockAuthors ? ['authors'] : []), ...(port.offline ? ['offline'] : [])],
    getMenuState(action) {
      if (action === 'authors') return { checked: enabledAuthors, available: Boolean(port.blockAuthors), title: port.blockAuthors ? undefined : '当前宿主尚未接入段落作者数据' }
      if (action === 'offline') return typeof port.offline?.setEnabled === 'function'
        ? { checked: port.offline.enabled, available: true }
        : { available: false, title: '当前宿主尚未接入离线缓存和同步' }
      if (action === 'references') return { checked: references?.visible === true, available: typeof references?.setVisible === 'function' }
    },
    run({ action, enabled }) {
      if (!alive()) return false
      if (action === 'applications') return openApplications()
      if (action === 'authors') return showAuthors(enabled === true)
      if (action === 'references' && references) return setReferenceVisibility(typeof enabled === 'boolean' ? enabled : !references.visible)
      if (action === 'offline' && typeof port.offline?.setEnabled === 'function') {
        const wanted = enabled === true
        return Promise.resolve(port.offline.setEnabled(wanted)).then(ok => alive() && ok === true && port.offline.enabled === wanted)
      }
      return false
    },
    destroy() {
      destroyed = true; closeDialog(false); showAuthors(false)
      if (footer) { dom.removeEventListener('keydown', dismissReferenceHelp, true); footer.remove() }
    },
  }
}

export function createLocalDocumentMorePort({ href, sourcePage }) {
  const application = { id: 'demo-doc-assistant', name: '演示文档助手' }
  let installed = false
  const target = new URL(href)
  target.searchParams.set('mockPage', sourcePage ? 'references' : 'reference-source')
  target.hash = ''
  const context = new URL(target)
  context.hash = 'mock-more-body'
  const peer = { title: sourcePage ? '引用演示文档' : '引用来源演示', href: target.href }
  const references = {
    visible: true, skipConfirmation: false,
    title: sourcePage ? '引用来源演示' : '引用演示文档',
    backlinks: [{ ...peer, context: '本文中的示例引用', contextHref: context.href }],
    mentioned: [peer],
    setVisible({ visible, skipConfirmation }) {
      references.visible = visible
      references.skipConfirmation = skipConfirmation
      return true
    },
  }
  return {
    references,
    blockAuthors: new Map([['mock-more-body', '演示作者']]),
    searchApplications({ query }) {
      return [application].filter(app => app.name.includes(query)).map(app => ({ ...app, installed }))
    },
    addApplication({ appId, permission }) {
      if (appId !== application.id || !['read', 'edit'].includes(permission)) return null
      installed = true
      return { status: 'added', appId, permission }
    },
  }
}
