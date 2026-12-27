import { replaceChildren } from '../utils/replaceChildren'
import { applyStyle, mountNode, setAttr, setText, syncChildren } from './dom'
import { mentionInitial } from '../core/blocks/mention'
import { safeUrl } from '../core/documentOperations'
import { createNetworkPolicy } from '../core/policy/network'
import { iconNode } from './icon'

function button(className, type = 'button') {
  const node = document.createElement('button')
  node.type = type
  node.className = className
  return node
}

export function createMentionPanel({ host, handlers = {} } = {}) {
  let root = null
  let state = {}
  let tabNodes = []
  let optionNodes = []
  let checkbox = null
  let confirm = null
  let hint = null
  let disposed = false, gesture = null, suppressClickUntil = 0
  const positions = new Map()
  const active = node => !disposed && state.open && root?.isConnected && root.contains(node)
  const choose = node => active(node) && Date.now() >= suppressClickUntil

  const clearAvatar = node => {
    node.__ldMentionAvatarKey = null
    const image = node.querySelector('.lark-doc-mention-avatar img')
    if (image) { image.removeAttribute('src'); image.remove() }
  }

  const build = () => {
    root = document.createElement('div')
    root.className = 'lark-doc-mention-panel'
    setAttr(root, 'role', 'dialog')
    setAttr(root, 'aria-label', '提及')
    root.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || !active(root)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        handlers.onCancel?.()
        return
      }
      const index = tabNodes.indexOf(event.target)
      if (index < 0 || event.ctrlKey || event.metaKey || event.altKey || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      event.stopPropagation()
      const count = tabNodes.length
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 :
        (index + (event.key === 'ArrowLeft' ? -1 : 1) + count) % count
      handlers.onKind?.(tabNodes[next].__ldMentionId)
      tabNodes[next]?.focus({ preventScroll: true })
    })

    const header = document.createElement('div')
    header.className = 'lark-doc-mention-mobile-header'
    const cancel = button('lark-doc-mention-cancel')
    setAttr(cancel, 'aria-label', '取消提及'); setText(cancel, '取消')
    cancel.addEventListener('mousedown', event => event.preventDefault())
    cancel.addEventListener('click', () => { if (active(cancel)) handlers.onCancel?.() })
    const title = document.createElement('h3')
    title.className = 'lark-doc-mention-mobile-title'
    header.append(cancel, title)

    const tabs = document.createElement('div')
    tabs.className = 'lark-doc-mention-tabs'
    setAttr(tabs, 'role', 'tablist')
    root.appendChild(tabs)

    const list = document.createElement('div')
    list.className = 'lark-doc-mention-list'
    setAttr(list, 'role', 'listbox')
    root.appendChild(list)
    const feedback = document.createElement('div')
    feedback.className = 'lark-doc-mention-feedback'
    const message = document.createElement('p')
    message.className = 'lark-doc-mention-empty'
    setAttr(message, 'role', 'status')
    feedback.append(message)
    const recovery = button('lark-doc-mention-retry')
    recovery.addEventListener('mousedown', event => event.preventDefault())
    recovery.addEventListener('click', () => {
      if (choose(recovery) && !state.loading) {
        if (state.pendingOperation) handlers.onQuery?.()
        else handlers.onRetry?.()
      }
    })
    list.addEventListener('scroll', () => {
      if (state.mobile && state.open && !state.loading) positions.set(state.kind, list.scrollTop)
    })
    list.addEventListener('pointerdown', event => {
      if (!state.mobile || !active(list) || (event.pointerType === 'mouse' && event.button !== 0)) return
      suppressClickUntil = 0
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY }
    })
    list.addEventListener('pointermove', event => {
      if (!gesture || gesture.id !== event.pointerId) return
      const dx = Math.abs(event.clientX - gesture.x), dy = Math.abs(event.clientY - gesture.y)
      if (dx > 16 || dy > 16) suppressClickUntil = Date.now() + 400
      if (dx > 40 && dx > dy * 1.25) event.preventDefault()
    })
    list.addEventListener('pointerup', event => {
      if (!gesture || gesture.id !== event.pointerId) return
      const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y
      gesture = null
      if (Math.abs(dx) > 16 || Math.abs(dy) > 16) suppressClickUntil = Date.now() + 400
      if (!active(list) || Math.abs(dx) < 40 || Math.abs(dx) <= Math.abs(dy) * 1.25) return
      const tabs = state.tabs || [], index = tabs.findIndex(tab => tab.id === state.kind)
      const next = tabs[index + (dx < 0 ? 1 : -1)]
      if (next) handlers.onKind?.(next.id)
    })
    list.addEventListener('pointercancel', () => { if (gesture) suppressClickUntil = Date.now() + 400; gesture = null })

    const footer = document.createElement('div')
    footer.className = 'lark-doc-mention-footer'
    const label = document.createElement('label')
    label.className = 'lark-doc-mention-notify'
    const preserveFocus = event => event.preventDefault()
    label.addEventListener('pointerdown', preserveFocus)
    label.addEventListener('mousedown', preserveFocus)
    checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    setAttr(checkbox, 'aria-label', '同时发送通知')
    checkbox.addEventListener('change', () => { if (active(checkbox)) handlers.onNotify?.(checkbox.checked) })
    const labelText = document.createElement('span')
    setText(labelText, '同时发送通知')
    label.append(checkbox, labelText)
    const grant = document.createElement('label')
    grant.className = label.className
    grant.addEventListener('pointerdown', preserveFocus)
    grant.addEventListener('mousedown', preserveFocus)
    const read = document.createElement('input')
    read.type = 'checkbox'
    read.addEventListener('change', () => { if (active(read)) handlers.onGrantRead?.(read.checked) })
    grant.append(read, '邀请阅读')
    confirm = button('lark-doc-mention-confirm')
    setText(confirm, '提及')
    confirm.addEventListener('mousedown', event => event.preventDefault())
    confirm.addEventListener('click', () => { if (choose(confirm)) handlers.onChoose?.() })
    footer.append(label, confirm)
    root.appendChild(footer)
    return { header, title, tabs, list, feedback, message, footer, recovery, notify: label, grant, read }
  }

  const refs = { tabs: null, list: null }
  const render = () => {
    if (!root) Object.assign(refs, build())
    root.classList.toggle('is-mobile', !!state.mobile)
    setText(refs.title, { user: '你可能想提及的人员', page: '你可能想提及的云文档', chat: '你可能想插入的群名片' }[state.kind] || '提及')
    setAttr(root, 'aria-label', state.mobile ? refs.title.textContent : '提及')
    const tabs = (state.tabs || []).map((tab, index) => {
      const node = tabNodes[index] || button('lark-doc-mention-tab')
      setAttr(node, 'role', 'tab')
      node.tabIndex = state.kind === tab.id ? 0 : -1
      setAttr(node, 'aria-selected', state.kind === tab.id ? 'true' : 'false')
      setText(node, tab.label)
      if (!node.__ldMentionBound) {
        node.__ldMentionBound = true
        node.addEventListener('mousedown', (event) => { if (event.button === 0) { event.preventDefault(); if (!state.mobile && active(node)) handlers.onKind?.(node.__ldMentionId) } })
        node.addEventListener('click', event => { if ((state.mobile || !event.detail) && active(node)) handlers.onKind?.(node.__ldMentionId) })
      }
      node.__ldMentionId = tab.id
      node.classList.toggle('is-active', state.kind === tab.id)
      return node
    })
    tabNodes = tabs
    syncChildren(refs.tabs, tabs.map((node) => ({ node, on: true })))

    const network = createNetworkPolicy(state.network)
    const options = (state.items || []).map((item, index) => {
      const node = optionNodes[index] || button('lark-doc-mention-row')
      setAttr(node, 'role', 'option')
      setAttr(node, 'aria-selected', index === state.activeIndex ? 'true' : 'false')
      node.classList.toggle('is-active', index === state.activeIndex)
      setAttr(node, 'data-kind', item.kind || 'user')
      if (!node.__ldMentionBound) {
        node.__ldMentionBound = true
        node.addEventListener('mousedown', (event) => { if (event.button === 0) { event.preventDefault(); if (!state.mobile && choose(node)) handlers.onChoose?.(node.__ldMentionItem) } })
        node.addEventListener('click', event => { if ((state.mobile || !event.detail) && choose(node)) handlers.onChoose?.(node.__ldMentionItem) })
        node.addEventListener('mouseenter', () => { if (!state.mobile && active(node)) handlers.onActive?.(node.__ldMentionIndex) })
      }
      node.__ldMentionItem = item
      node.__ldMentionIndex = index
      let avatar = node.querySelector('.lark-doc-mention-avatar')
      if (!avatar) { avatar = document.createElement('span'); avatar.className = 'lark-doc-mention-avatar'; avatar.setAttribute('aria-hidden', 'true'); node.appendChild(avatar) }
      const initial = mentionInitial(item.name)
      const src = safeUrl(item.avatar, true) && !item.avatar.includes('\\') && network.allows(item.avatar) ? item.avatar : ''
      const pageIcon = item.docType === 'file' ? 'block-file' : item.docType === 'sheet' ? 'insert-table' :
        item.docType === 'bitable' ? 'table' : 'library-document'
      const symbol = item.kind === 'page' ? pageIcon : item.kind === 'chat' ? 'members' : ''
      const avatarKey = JSON.stringify([item.kind, item.id, src, symbol])
      if (node.__ldMentionAvatarKey !== avatarKey) {
        clearAvatar(node)
        node.__ldMentionAvatarKey = avatarKey
        avatar.textContent = initial
        if (symbol && !src) replaceChildren(avatar, iconNode(symbol))
        else if (src) {
          const image = document.createElement('img')
          image.alt = ''
          image.addEventListener('error', () => {
            if (node.__ldMentionAvatarKey !== avatarKey || image.parentNode !== avatar) return
            image.removeAttribute('src')
            avatar.textContent = mentionInitial(node.__ldMentionItem?.name)
          })
          replaceChildren(avatar, image)
          image.setAttribute('src', src)
        }
      } else if (!avatar.querySelector('img, svg')) avatar.textContent = initial
      let main = node.querySelector('.lark-doc-mention-main')
      if (!main) { main = document.createElement('span'); main.className = 'lark-doc-mention-main'; node.appendChild(main) }
      let name = main.querySelector('.lark-doc-mention-row-name')
      if (!name) { name = document.createElement('span'); name.className = 'lark-doc-mention-row-name'; main.appendChild(name) }
      setText(name, item.name)
      let badge = main.querySelector('.lark-doc-mention-external')
      if (item.external === true) {
        if (!badge) { badge = document.createElement('span'); badge.className = 'lark-doc-mention-external'; main.insertBefore(badge, name.nextSibling) }
        setText(badge, '外部')
      } else badge?.remove()
      let dept = main.querySelector('.lark-doc-mention-row-dept')
      const updated = item.kind === 'page' && Number.isFinite(item.updatedAt) ? new Date(item.updatedAt) : null
      const tag = updated ? 'time' : 'span'
      if (dept && dept.localName !== tag) { dept.remove(); dept = null }
      if (updated || item.department) {
        if (!dept) { dept = document.createElement(tag); dept.className = 'lark-doc-mention-row-dept'; main.appendChild(dept) }
        if (updated) dept.dateTime = updated.toISOString()
        setText(dept, updated ? '更新于 ' + updated.toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short' }) : item.department)
      } else dept?.remove()
      return node
    })
    optionNodes.slice(options.length).forEach(clearAvatar)
    optionNodes = options
    syncChildren(refs.list, options.map(node => ({ node, on: true })))
    if (!options.length) {
      setText(refs.message, state.loading ? '搜索中…' : state.emptyText)
      setText(refs.recovery, state.pendingOperation ? '查询原请求' : '重新查询')
      syncChildren(refs.feedback, [{ node: refs.message, on: true }, { node: refs.recovery, on: !state.loading && !!(state.pendingOperation || state.retry) }])
    }
    const selected = state.items?.[state.activeIndex || 0]
    syncChildren(refs.footer, [{ node: refs.notify, on: state.mobile ? state.kind === 'user' : !!selected && (selected.kind || 'user') === 'user' }, { node: refs.grant, on: !!state.offerRead && (state.mobile ? state.kind === 'user' : selected?.kind === 'user') }, { node: confirm, on: !state.mobile }])
    syncChildren(root, [{ node: refs.header, on: !!state.mobile }, { node: refs.tabs, on: true },
      { node: refs.list, on: !!options.length }, { node: refs.feedback, on: !options.length }, { node: refs.footer, on: !state.mobile || state.kind === 'user' }])
    setAttr(refs.list, 'aria-busy', state.loading ? 'true' : 'false')
    if (state.mobile && !state.loading) refs.list.scrollTop = positions.get(state.kind) || 0
    const activeRow = options[state.activeIndex]
    if (!state.mobile && activeRow?.isConnected) {
      const listRect = refs.list.getBoundingClientRect(), rowRect = activeRow.getBoundingClientRect()
      if (rowRect.top < listRect.top) refs.list.scrollTop -= listRect.top - rowRect.top
      else if (rowRect.bottom > listRect.bottom) refs.list.scrollTop += rowRect.bottom - listRect.bottom
    }
    refs.read.checked = !!state.grantRead
    checkbox.checked = !!state.notify
    confirm.disabled = !options.length
    applyStyle(root, state.style || {})
  }

  return {
    el: root,
    update(patch = {}) {
      if (disposed) return
      if (state.mobile && state.open && !state.loading && refs.list) positions.set(state.kind, refs.list.scrollTop)
      if (patch.query !== undefined && patch.query !== state.query) positions.clear()
      state = { ...state, ...patch }
      if (!state.open) { positions.clear(); gesture = null; suppressClickUntil = 0; optionNodes.forEach(clearAvatar); hint?.remove(); if (root) mountNode(host, root, false); return }
      if (!root) { Object.assign(refs, build()); this.el = root }
      render()
      mountNode(host, root, true)
      if (!state.mobile && state.query === '') {
        if (!hint) {
          hint = host.ownerDocument.createElement('span')
          hint.className = 'lark-doc-mention-search-hint'
          hint.setAttribute('aria-hidden', 'true')
          hint.textContent = '搜索人、文档、群组'
        }
        applyStyle(hint, state.hintStyle || {})
        if (hint.parentNode !== host) host.append(hint)
      } else hint?.remove()
    },
    destroy() { disposed = true; positions.clear(); gesture = null; optionNodes.forEach(clearAvatar); hint?.remove(); if (root) mountNode(host, root, false); root = null; tabNodes = []; optionNodes = [] },
  }
}
