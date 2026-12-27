import { replaceChildren } from '../utils/replaceChildren'
/** 首屏目录；低频版本和评论面板单独按需加载。 */
import { applyStyle, mountNode, setAttr, setText, syncChildren } from './dom'
import { iconNode } from './icon'
import { createTooltip } from './tooltip'
import { bindHoverTips } from './hoverTips'

/** 统一取 handler：缺项静默（与 `dialogs.js` 同口径，漏接线不该炸在渲染里）。 */
function handlerCaller(handlers) {
  return (name, ...args) => {
    const fn = handlers[name]
    return typeof fn === 'function' ? fn(...args) : undefined
  }
}

// 面板开合走 `mountNode(host, el, on)`（只增删自己这一棵，`dom.js`），**不是
// `syncChildren`** —— 历史层 / 版本提示 / 评论层共用同一个 `panelHost`，用后者会互相摘除。

/* ═══════════════════════════ ① 目录侧栏 ═══════════════════════════ */

/**
 * 目录侧栏（`OutlinePanel.vue`）。
 *
 * 宿主必须是 `.lark-doc-body` 里的 `ref="outlineHost"`（带 `display: contents`）：
 * `aside` 的 `flex: 0 0 210px` / `position: sticky` 都要求它是那层 flex 的直接子项。
 *
 * 条目按 `pos` 缓存：折叠 / 展开只改类名与条目集合，节点本身复用。
 * `hasChildren` 决定首格是折叠钮还是占位 span —— 两个节点都建好，用
 * `syncChildren` 二选一，等价于模板里的 `v-if` / `v-else`。
 *
 * state: `{ open, empty, pending, active, items: [{ pos, text, level, hasChildren, collapsed }] }`
 */
export function createOutlinePanel(options = {}) {
  const host = options.host || null
  const call = handlerCaller(options.handlers || {})

  const state = { open: false, empty: true, pending: false, active: -1, items: [] }

  const el = document.createElement('aside')
  el.className = 'lark-doc-outline'
  el.setAttribute('aria-label', '文档目录')

  // 头部只有一枚收起钮，**没有「目录」标题文字**：飞书 `.catalogue` 顶部 `padding-top: 54px`
  // 之下第一子项就是 `.catalogue__pin`（4/54 起、34×40、内衬 `10px 0 6px`），量 `textContent`
  // 为空、顶部 60px 内无任何文字节点。
  const heading = document.createElement('div')
  heading.className = 'lark-doc-outline-heading'
  const closeButton = document.createElement('button')
  closeButton.type = 'button'
  closeButton.setAttribute('aria-label', '收起目录')
  // 收起图标 18×18（飞书 `.catalogue__pin-btn-unpin` 的 `background-size: contain` 真身尺寸，
  // 早先传 14 且图标名未收录，`iconNode` 只回了空 span —— E2E 量到 0×0、`svg:false`。
  closeButton.appendChild(iconNode('outline-collapse', 18))
  const tips = bindHoverTips(heading)
  const fullTitle = createTooltip({ host: host || el, placement: 'right', delay: 180 })
  closeButton.addEventListener('click', () => { tips.hide(); call('onToggleOpen') })
  heading.appendChild(closeButton)

  // 空态：必须是 `aside` 的**直系** `<p>`（断言读 `:scope > p`）。
  const emptyNode = document.createElement('p')
  emptyNode.textContent = '添加标题后自动生成目录'

  /** @type {Map<number, ReturnType<typeof createItemNode>>} */
  const itemNodes = new Map()

  function createItemNode(pos, linked) {
    const root = document.createElement('div')
    root.className = 'lark-doc-outline-item'
    if (pos === -1) root.dataset.outlineDocumentTitle = ''

    const toggle = document.createElement('button')
    toggle.type = 'button'
    // 紧凑桌面目录使用 10px 的参考 SVG，其他布局保留现有三角。
    const arrow = document.createElement('span')
    arrow.className = 'lark-doc-outline-arrow'
    arrow.setAttribute('aria-hidden', 'true')
    arrow.appendChild(iconNode('outline-branch', 10))
    toggle.appendChild(arrow)
    toggle.addEventListener('click', () => call('onToggle', pos))

    const placeholder = document.createElement('span')
    placeholder.className = 'lark-doc-outline-toggle-placeholder'
    placeholder.setAttribute('aria-hidden', 'true')

    const jump = document.createElement(linked ? 'a' : 'button')
    if (!linked) jump.type = 'button'
    jump.addEventListener('click', event => {
      if (!state.open || state.pending || !jump.isConnected) { event.preventDefault(); return }
      if (linked && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return
      event.preventDefault()
      call('onJump', pos)
    })

    const unbind = fullTitle.bind(jump, () => !state.pending && jump.closest('[data-theme-preset="feishu"]') &&
      jump.scrollWidth > jump.clientWidth ? { title: jump.textContent } : null)
    return { root, toggle, arrow, placeholder, jump, unbind }
  }

  function render() {
    const slots = [
      { node: heading, on: true },
      { node: emptyNode, on: !!state.empty },
    ]
    const alive = new Set()
    state.items.forEach((item) => {
      alive.add(item.pos)
      let entry = itemNodes.get(item.pos)
      const linked = !state.pending && /^#(?:top|share-[A-Za-z0-9_-]{1,64})$/.test(item.href)
      if (!entry || linked !== (entry.jump.tagName === 'A')) {
        entry?.unbind()
        entry = createItemNode(item.pos, linked)
        itemNodes.set(item.pos, entry)
      }
      const { root, toggle, arrow, placeholder, jump } = entry
      const depth = Math.min(item.level - 1, 5)
      applyStyle(root, { paddingLeft: `calc(${depth} * var(--ld-outline-indent, 10px))` })
      root.classList.toggle('is-first-level', depth === 0)
      const active = item.pos === state.active
      if (item.hasChildren) {
        toggle.classList.toggle('active', active)
        setAttr(toggle, 'aria-label', `${item.collapsed ? '展开' : '收起'}目录：${item.text || '标题'}`)
        setAttr(toggle, 'aria-expanded', String(!item.collapsed))
        setAttr(toggle, 'title', item.collapsed ? '展开目录' : '收起目录')
        arrow.classList.toggle('is-collapsed', !!item.collapsed)
      }
      jump.classList.toggle('active', active)
      setAttr(jump, 'aria-current', active ? 'location' : null)
      if (linked) setAttr(jump, 'href', item.href)
      else jump.disabled = !!state.pending
      // 未 pending 时**不输出** title（模板里是 `undefined`），断言会量 null。
      setAttr(jump, 'title', state.pending ? '正文还在载入，稍后可跳转' : null)
      if (item.icon) {
        const icon = document.createElement('span')
        icon.textContent = item.icon
        replaceChildren(jump, icon, ' ' + (item.text || '无标题'))
      } else setText(jump, item.text || '无标题')
      syncChildren(root, [
        { node: toggle, on: !!item.hasChildren },
        { node: placeholder, on: !item.hasChildren },
        { node: jump, on: true },
      ])
      slots.push({ node: root, on: true })
    })
    // 折叠掉的 pos 从缓存里删掉，别让它跟着文档一直长。
    Array.from(itemNodes.keys()).forEach((pos) => {
      if (!alive.has(pos)) { itemNodes.get(pos).unbind(); itemNodes.delete(pos) }
    })
    syncChildren(el, slots)
  }

  function update(patch) {
    Object.assign(state, patch || {})
    mountNode(host, el, !!state.open)
    if (!state.open) { tips.hide(); fullTitle.hide(); return }
    render()
    fullTitle.refresh()
  }

  return {
    el,
    update,
    destroy() { fullTitle.destroy(); tips.destroy(); el.remove() },
  }
}

