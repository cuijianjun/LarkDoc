import { replaceChildren } from '../utils/replaceChildren'
/**
 * 历史评论从顶栏展开，复用评论回复的只读渲染和已有线程操作。
 */

import { applyStyle, syncChildren } from './dom'
import { iconNode } from './icon'
import { createTooltip } from './tooltip'

const permissionHint = '仅支持可编辑文档的用户查看'

/**
 * @param {object} options
 * @param {(item: object) => Node[]} options.buildReplies 回复流重建
 * @param {(...args: any[]) => any} options.call 面板 handler 调用器
 * @param {Document} options.ownerDocument 用于 capture 监听外点
 */
export function createCommentHistory(options) {
  const { buildReplies, call, ownerDocument, host } = options

  const history = document.createElement('section')
  history.className = 'lark-doc-comment-history'
  history.setAttribute('role', 'dialog')
  history.setAttribute('aria-label', '历史评论')
  history.tabIndex = -1
  const head = document.createElement('header')
  head.className = 'lark-doc-comment-history-head'
  const heading = document.createElement('h2')
  heading.textContent = '历史评论'
  const info = document.createElement('button')
  info.type = 'button'
  info.className = 'lark-doc-comment-history-info'
  info.setAttribute('aria-label', '历史评论查看权限')
  info.appendChild(iconNode('info', 16))
  head.append(heading, info)
  const list = document.createElement('div')
  list.className = 'lark-doc-comment-history-list'
  const empty = document.createElement('div')
  empty.className = 'lark-doc-comment-history-empty'
  const illustration = document.createElement('div')
  illustration.className = 'lark-doc-comment-history-illustration'
  illustration.setAttribute('aria-hidden', 'true')
  illustration.appendChild(iconNode('check', 28))
  const emptyText = document.createElement('div')
  emptyText.className = 'lark-doc-comment-history-empty-text'
  emptyText.textContent = '在这可查看所有已解决的评论'
  empty.append(illustration, emptyText)
  const loadState = document.createElement('div')
  loadState.className = 'lark-doc-comment-history-load'
  const loadMessage = document.createElement('p')
  loadMessage.setAttribute('role', 'status')
  const reload = document.createElement('button')
  reload.type = 'button'
  reload.textContent = '重新加载'
  reload.addEventListener('click', () => call('onReloadHistory'))
  loadState.append(loadMessage, reload)
  history.append(head, list)

  const nodes = new Map()
  const groups = new Map()
  const groupLabels = { resolved: '已解决评论', archived: '已归档评论' }
  function historyGroup(key) {
    let group = groups.get(key)
    if (!group) {
      const root = document.createElement('div')
      root.className = 'lark-doc-comment-history-group'
      root.dataset.commentHistoryGroup = key
      root.setAttribute('role', 'group')
      root.setAttribute('aria-label', groupLabels[key])
      const title = document.createElement('div')
      title.className = 'lark-doc-comment-history-group-title'
      title.textContent = groupLabels[key]
      const items = document.createElement('div')
      items.className = 'lark-doc-comment-history-group-items'
      root.append(title, items)
      group = { root, items }
      groups.set(key, group)
    }
    return group
  }
  let listening = false
  let trigger = null
  let tooltip = null
  const viewport = ownerDocument.defaultView
  const root = host?.getRootNode()
  const privateRoot = root?.mode === 'closed' ? root : null
  const hasOpenConfirmation = () => !!host?.closest('.lark-doc')?.querySelector('.lark-doc-confirm-layer')

  function place() {
    const rect = trigger?.isConnected ? trigger.getBoundingClientRect() : null
    const width = Math.max(0, Math.min(362, viewport.innerWidth - 16))
    const right = rect?.right || viewport.innerWidth - 16
    const top = Math.max(8, Math.min(rect?.bottom ? rect.bottom + 5 : 48, viewport.innerHeight - 104))
    Object.assign(history.style, {
      left: `${Math.max(8, Math.min(viewport.innerWidth - width - 8, right - width))}px`,
      top: `${top}px`,
      width: `${width}px`,
      maxHeight: `${Math.max(0, Math.min(568, viewport.innerHeight - top - 8))}px`,
    })
    history.style.setProperty('--ld-comment-history-room', history.style.maxHeight)
  }

  function dismiss(event) {
    if (privateRoot && event.currentTarget === ownerDocument && event.target === privateRoot.host) return
    const source = event.composedPath()[0]
    if (source?.closest?.('[data-lark-doc-image-ui], .lark-doc-confirm-layer') || hasOpenConfirmation()) return
    if (event.type === 'keydown') {
      // FR-652：历史评论弹层不响应 Escape 关闭，只拦截冒泡避免带走外层编辑器快捷键。
      if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault()
        event.stopPropagation()
      }
    } else if (!event.composedPath().includes(history)) call('onCloseHistory')
  }
  function listen(on) {
    if (listening === on) return
    listening = on
    for (const type of ['pointerdown', 'keydown']) {
      ownerDocument[on ? 'addEventListener' : 'removeEventListener'](type, dismiss, true)
      privateRoot?.[on ? 'addEventListener' : 'removeEventListener'](type, dismiss, true)
    }
    viewport[on ? 'addEventListener' : 'removeEventListener']('resize', place)
    if (on) {
      tooltip = createTooltip({ host: history })
      tooltip.bind(info, () => ({ title: permissionHint }))
    } else {
      tooltip?.destroy()
      tooltip = null
    }
  }

  function resolvedRow(entry, item) {
    if (entry.resolved) return
    entry.resolved = document.createElement('div')
    entry.resolved.className = 'lark-doc-comment-history-resolved'
    const label = document.createElement('span')
    entry.resolvedLabel = label
    entry.reopen = document.createElement('button')
    entry.reopen.type = 'button'
    entry.reopen.className = 'lark-doc-comment-history-reopen'
    entry.reopen.textContent = '重新打开'
    entry.reopen.addEventListener('click', () => {
      if (entry.reopen.isConnected && !entry.reopen.hidden && !entry.reopen.disabled) call('onControl', 'reopen', item.id)
    })
    const actions = document.createElement('span')
    actions.className = 'lark-doc-comment-history-actions'
    const split = document.createElement('span')
    split.className = 'lark-doc-comment-history-split'
    split.setAttribute('aria-hidden', 'true')
    entry.historySplit = split
    entry.remove = document.createElement('button')
    entry.remove.type = 'button'
    entry.remove.className = 'lark-doc-comment-history-delete'
    entry.remove.setAttribute('aria-label', '删除评论线程')
    entry.remove.appendChild(iconNode('trash', 16))
    entry.unbindDeleteTooltip = tooltip?.bind(entry.remove, () => ({ title: entry.deleteHint }))
    entry.remove.addEventListener('click', async () => {
      if (!entry.remove.isConnected || entry.remove.disabled) return
      history.focus({ preventScroll: true })
      const removed = await call('onDeleteThread', item.id, entry.deleteRevision)
      if (!history.isConnected || hasOpenConfirmation()) return
      if (removed === true) history.focus({ preventScroll: true })
      else if (entry.remove.isConnected && !entry.remove.disabled) entry.remove.focus({ preventScroll: true })
    })
    actions.append(entry.reopen, split, entry.remove)
    entry.resolved.append(label, actions)
  }

  /**
   * @param {{ historyOpen?: boolean, historyStyle?: object, historyTrigger?: HTMLElement, historyItems?: object[] }} state
   */
  function render(state) {
    if (!state.historyOpen) {
      if (listening) {
        listen(false)
        nodes.clear()
        replaceChildren(list)
        trigger = null
      }
      return
    }
    const opening = !listening
    trigger = state.historyTrigger || null
    listen(true)
    applyStyle(history, state.historyStyle)
    place()
    if (opening) {
      list.scrollTop = 0
      const openerMenu = trigger?.classList.contains('lark-doc-more-btn')
        ? (trigger.getRootNode().activeElement || ownerDocument.activeElement)?.closest('.lark-doc-topbar-more') : null
      queueMicrotask(() => {
        if (!listening || !history.isConnected) return
        const active = history.getRootNode().activeElement
        if (active === ownerDocument.body || active === trigger || openerMenu?.contains(active)) history.focus({ preventScroll: true })
      })
    }
    const focused = list.contains(history.getRootNode().activeElement)
    const alive = new Set()
    const buckets = { resolved: [], archived: [] }
    ;(state.historyItems || []).forEach((item) => {
      alive.add(item.id)
      let entry = nodes.get(item.id)
      if (!entry) {
        const root = document.createElement('div')
        root.className = 'lark-doc-comment-panel lark-doc-comment-history-item'
        root.dataset.commentThread = item.id
        root.setAttribute('role', 'listitem')
        const quote = document.createElement('span')
        quote.className = 'lark-doc-comment-quote'
        const replies = document.createElement('div')
        replies.className = 'lark-doc-comment-replies'
        entry = { root, quote, replies }
        nodes.set(item.id, entry)
      }
      entry.root.setAttribute('aria-label', item.orphaned ? '原文已被删除' : '已解决的评论')
      const quote = item.documentOnly ? '全文评论' : item.quote
      entry.quote.textContent = quote
      entry.quote.title = quote
      resolvedRow(entry, item)
      entry.resolvedLabel.textContent = item.orphaned ? '原文已被删除' : '已解决此评论'
      entry.reopen.hidden = item.orphaned === true
      entry.historySplit.hidden = entry.reopen.hidden
      entry.reopen.disabled = !item.canReopen
      entry.deleteRevision = item.deleteRevision
      entry.remove.disabled = !item.canDelete || item.deleteBusy
      entry.reopen.setAttribute('aria-disabled', String(!item.canReopen))
      entry.remove.setAttribute('aria-disabled', String(entry.remove.disabled))
      entry.remove.setAttribute('aria-busy', String(!!item.deleteBusy))
      entry.deleteHint = item.deleteBusy ? '删除中…' : item.canDelete ? '删除评论' : '当前评论服务不支持删除线程或没有删除权限'
      const signature = JSON.stringify(item.replies || [])
      if (entry.repliesSignature !== signature) {
        entry.repliesSignature = signature
        syncChildren(entry.replies, buildReplies(item).map((node) => ({ node, on: true })))
      }
      syncChildren(entry.root, [{ node: entry.resolved, on: true }, { node: entry.quote, on: !!quote }, { node: entry.replies, on: true }])
      buckets[item.group === 'archived' ? 'archived' : 'resolved'].push(entry.root)
    })
    for (const [id, entry] of nodes) {
      if (alive.has(id)) continue
      entry.unbindDeleteTooltip?.()
      entry.root.remove()
      nodes.delete(id)
    }
    const rendered = ['resolved', 'archived'].filter(key => buckets[key].length).map((key) => {
      const group = historyGroup(key)
      syncChildren(group.items, buckets[key].map((node) => ({ node, on: true })))
      return group.root
    })
    list.setAttribute('role', rendered.length ? 'list' : 'presentation')
    const status = state.historyStatus
    history.setAttribute('aria-busy', String(status === 'loading'))
    reload.hidden = status !== 'error'
    loadMessage.textContent = status === 'error' ? '暂时无法读取历史评论。' : '正在加载历史评论…'
    syncChildren(list, (rendered.length ? rendered : [status ? loadState : empty]).map((node) => ({ node, on: true })))
    if (focused && (!list.contains(history.getRootNode().activeElement) || (reload.hidden && history.getRootNode().activeElement === reload))) {
      history.focus({ preventScroll: true })
    }
  }

  function destroy() {
    listen(false)
    nodes.clear()
    history.remove()
  }

  return { history, render, destroy }
}
