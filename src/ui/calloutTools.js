/**
 * CalloutTools 原生 DOM 积木（阶段 5-G）。
 *
 * 颜色工具条定位在正文纸张内，表情面板挂在编辑器根节点避免被正文裁切。
 */
import { replaceChildren } from '../utils/replaceChildren'
import { applyStyle, mountNode, setAttr, syncChildren } from './dom'
import { iconNode } from './icon'
import { ICONS, wrap } from './icons'
import { editorChromeSafeTop, placeMenu } from './menuLayout'
import { CALLOUT_COLOR_OPTIONS } from './palette'

const SEP = '\u0001'
const DEFAULT_CALLOUT_COLOR = CALLOUT_COLOR_OPTIONS[0].value
const DEFAULT_CALLOUT_BACKGROUND = CALLOUT_COLOR_OPTIONS[1].value
const CALLOUT_EMOJI_ICONS = {
  recent: wrap('<circle cx="8" cy="8" r="5.6"/><path d="M8 4.8V8l2.2 1.4"/>'),
  smileys: wrap('<circle cx="8" cy="8" r="5.6"/><path d="M5.4 9.5a3 3 0 0 0 5.2 0M6 6.4h.3m3.4 0h.3"/>'),
  people: ICONS['rev-avatar'],
  nature: wrap('<path d="M13.5 2.5C9 2.4 4 3.9 4 8.5a3.5 3.5 0 0 0 3.5 3.5c4.6 0 6.1-5 6-9.5ZM2.5 13.5 9 7"/>'),
  food: wrap('<path d="M3 5.7h8v3.7a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3ZM11 6h1a1.8 1.8 0 0 1 0 3.6h-1M2.5 14h10"/>'),
  travel: ICONS['share-embed-compass'],
  activity: wrap('<circle cx="8" cy="8" r="5.6"/><path d="M2.5 8h11M8 2.5v11M4 4c2.8 2 2.8 6 0 8m8-8c-2.8 2-2.8 6 0 8"/>'),
  objects: ICONS['block-callout'],
  symbols: ICONS.inlineCode,
  flags: wrap('<path d="M4 14V2.5h8l-1.6 3.1L12 8.7H4"/>'),
  random: wrap('<path d="m9.5 2.8 3.9 2.3-3.9 2.3V2.8ZM2.4 5.1h1.7c4 0 3.8 5.8 7.3 5.8h2m-11 0h1.7c1.1 0 2-.4 2.6-1.2m4.7-4.6h2m-2.5 3.9 2.5 1.9-2.5 1.9"/>'),
}

function button(label, title, onClick) {
  const node = document.createElement('button')
  node.type = 'button'
  node.setAttribute('aria-label', label)
  if (title) node.title = title
  node.textContent = title === label ? '↻' : label
  node.addEventListener('mousedown', (event) => event.preventDefault())
  node.addEventListener('click', onClick)
  return node
}

function colorLabel(title, glyph, target, onOpen, onInput) {
  const label = document.createElement('label')
  label.title = title
  label.setAttribute('aria-haspopup', 'menu')
  label.addEventListener('mousedown', (event) => event.preventDefault())
  label.addEventListener('click', (event) => {
    event.preventDefault()
    onOpen(target, event)
  })
  const span = document.createElement('span')
  span.setAttribute('aria-hidden', 'true')
  span.textContent = glyph
  const input = document.createElement('input')
  input.type = 'color'
  input.setAttribute('aria-label', title)
  input.addEventListener('input', () => onInput(input.value))
  label.append(span, input)
  label.__ldInput = input
  return label
}

function createPicker(handlers) {
  const picker = document.createElement('div')
  picker.className = 'lark-doc-callout-emoji-picker'
  picker.setAttribute('role', 'menu')
  picker.setAttribute('aria-label', '高亮块图标')
  picker.tabIndex = -1

  const head = document.createElement('div')
  head.className = 'lark-doc-callout-emoji-head'
  const searchLabel = document.createElement('label')
  searchLabel.className = 'lark-doc-callout-emoji-search'
  const searchIcon = iconNode('search', 16)
  searchIcon.setAttribute('aria-hidden', 'true')
  const search = document.createElement('input')
  search.type = 'search'
  picker.addEventListener('mousedown', event => { if (event.target !== search) event.preventDefault() })
  search.setAttribute('aria-label', '搜索高亮块图标')
  search.placeholder = '搜索表情名称'
  search.addEventListener('input', () => handlers.onQuery(search.value))
  picker.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    if (event.isComposing || event.keyCode === 229) return
    event.preventDefault()
    if (search.value) {
      handlers.onQuery('')
      search.focus({ preventScroll: true })
    } else handlers.onClose()
  })
  searchLabel.append(searchIcon, search)
  const random = button('随机高亮块图标', '随机高亮块图标', () => handlers.onRandom())
  random.className = 'lark-doc-callout-emoji-random'
  const randomIcon = iconNode('random', 18, '', CALLOUT_EMOJI_ICONS)
  randomIcon.setAttribute('aria-hidden', 'true')
  replaceChildren(random, randomIcon)
  head.append(searchLabel, random)

  const tabs = document.createElement('div')
  tabs.className = 'lark-doc-callout-emoji-tabs'
  tabs.setAttribute('role', 'tablist')
  tabs.setAttribute('aria-label', '高亮块图标分类')
  tabs.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    const buttons = Array.from(tabs.children)
    const index = buttons.indexOf(event.target)
    if (index < 0) return
    event.preventDefault()
    const next = buttons[(index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length]
    next.click()
    next.focus()
  })
  const grid = document.createElement('div')
  grid.className = 'lark-doc-callout-emoji-grid'
  grid.setAttribute('role', 'group')
  grid.setAttribute('aria-label', '表情列表')
  picker.append(head, tabs, grid)
  picker.__ld = { search, tabs, grid, tabNodes: [], tabSig: '' }
  return picker
}

export function createCalloutTools({ host, handlers = {} } = {}) {
  const root = document.createElement('div')
  root.className = 'lark-doc-callout-tools'
  root.setAttribute('role', 'toolbar')
  root.setAttribute('aria-label', '高亮块工具')
  root.addEventListener('mousedown', (event) => event.preventDefault())

  const labels = [
    colorLabel('高亮块文字颜色', 'A', 'calloutColor', handlers.onPalette, (value) => handlers.onColor && handlers.onColor('color', value)),
    colorLabel('高亮块背景颜色', '◉', 'calloutBackground', handlers.onPalette, (value) => handlers.onColor && handlers.onColor('backgroundColor', value)),
    colorLabel('高亮块边框颜色', '▔', 'calloutBorder', handlers.onPalette, (value) => handlers.onColor && handlers.onColor('borderColor', value)),
  ]
  const emojiButton = button('更换高亮块图标', '', () => handlers.onToggleEmoji?.(emojiButton))
  emojiButton.textContent = '☺'
  emojiButton.setAttribute('aria-haspopup', 'menu')
  const reset = button('恢复高亮块默认样式', '', () => handlers.onReset && handlers.onReset())
  reset.textContent = '↺'
  const remove = button('删除高亮块', '', () => handlers.onDelete && handlers.onDelete())
  remove.textContent = '⌫'
  const styles = [...labels, emojiButton, reset, remove]
  let expanded = false
  const tool = (label, icon, click) => {
    const node = button(label, '', click)
    replaceChildren(node, iconNode(icon, 18))
    return node
  }
  const palette = tool('高亮块样式', 'palette', () => {
    if (state.emojiOpen) handlers.onToggleEmoji?.()
    expanded = !expanded
    paintTools()
  })
  const actions = [
    tool('复制链接', 'link', () => state.actions?.copy?.()),
    tool('引用', 'block-quote', () => state.actions?.reference?.()),
    tool('评论', 'mode-comment', () => state.actions?.comment?.()),
  ]
  function paintTools() {
    const active = state.actions
    palette.setAttribute('aria-expanded', String(expanded))
    actions[0].disabled = !active?.copy
    actions[1].disabled = !active?.reference
    actions[2].disabled = !active?.comment
    const tools = active ? [palette, ...(expanded ? styles : actions)] : [...styles]
    syncChildren(root, tools.map(node => ({ node, on: true })))
  }
  root.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !expanded || state.emojiOpen || event.isComposing) return
    event.preventDefault(); event.stopPropagation()
    expanded = false; paintTools(); palette.focus()
  })


  const picker = createPicker(handlers)
  const panelHost = host.closest('.lark-doc') || host
  const { grid, tabs, search } = picker.__ld
  const state = { visible: false, emojiOpen: false, query: '', categories: [], items: [] }
  let selected = 'recent'
  let requestedCategory = null
  let motion

  function selectCategory(key) {
    selected = key
    picker.__ld.tabNodes.forEach(tab => {
      const current = tab.dataset.category === key
      setAttr(tab, 'aria-selected', String(current))
      tab.tabIndex = current ? 0 : -1
      if (current) {
        const offset = tab.offsetLeft - tabs.scrollLeft
        if (offset < 0) tabs.scrollLeft += offset
        else if (offset + tab.offsetWidth > tabs.clientWidth) tabs.scrollLeft += offset + tab.offsetWidth - tabs.clientWidth
      }
    })
  }

  function jumpToCategory(key) {
    const section = Array.from(grid.children).find(node => node.dataset.category === key)
    if (section) grid.scrollTop = section.offsetTop
    selectCategory(key)
  }

  grid.addEventListener('scroll', () => {
    if (!state.emojiOpen || state.query.trim()) return
    let active = grid.firstElementChild
    for (const section of grid.children) {
      if (section.offsetTop > grid.scrollTop + 1) break
      active = section
    }
    if (grid.scrollTop > 0 && grid.scrollHeight - grid.clientHeight - grid.scrollTop < 1) active = grid.lastElementChild
    if (active && active.dataset.category !== selected) selectCategory(active.dataset.category)
  })

  function updateTabs(next) {
    const categories = [{ key: 'recent', label: '最近使用' }, ...(next.groups || [])]
    const signature = categories.map(({ key, label }) => key + ':' + label).join(SEP)
    const data = picker.__ld
    if (signature !== data.tabSig) {
      data.tabSig = signature
      data.tabNodes = categories.map(({ key, label }) => {
        const tab = document.createElement('button')
        tab.type = 'button'
        tab.role = 'tab'
        tab.dataset.category = key
        tab.setAttribute('aria-label', label)
        const icon = iconNode(key, 18, '', CALLOUT_EMOJI_ICONS)
        icon.setAttribute('aria-hidden', 'true')
        tab.appendChild(icon)
        tab.title = label
        tab.addEventListener('click', () => {
          if (state.query.trim()) {
            requestedCategory = key
            handlers.onQuery('')
          } else jumpToCategory(key)
        })
        return tab
      })
      syncChildren(data.tabs, data.tabNodes.map((node) => ({ node, on: true })))
      selectCategory(selected)
    }
  }

  function section(key, label, items, emptyText) {
    const wrapper = document.createElement('section')
    if (key) wrapper.dataset.category = key
    if (label) {
      const title = document.createElement('div')
      title.className = 'lark-doc-callout-emoji-group-label'
      title.textContent = label
      wrapper.appendChild(title)
    }
    const tiles = document.createElement('div')
    tiles.className = 'lark-doc-callout-emoji-tiles'
    for (const item of items) {
      const node = button(item.label, item.label, () => handlers.onEmoji(item.glyph))
      node.setAttribute('role', 'menuitem')
      node.textContent = ''
      node.__ldItem = item
      const span = document.createElement('span')
      span.className = 'lark-doc-callout-emoji-item'
      span.setAttribute('aria-hidden', 'true')
      span.textContent = item.glyph
      node.appendChild(span)
      tiles.appendChild(node)
    }
    if (!items.length && emptyText) {
      const empty = document.createElement('p')
      empty.className = 'lark-doc-callout-emoji-empty'
      empty.textContent = emptyText
      tiles.appendChild(empty)
    }
    wrapper.appendChild(tiles)
    return wrapper
  }

  function updateItems(next, queryChanged) {
    const data = picker.__ld
    const catalogChanged = data.items !== next.items || queryChanged
    const recentChanged = data.recentItems !== next.recentItems
    if (!catalogChanged && !recentChanged) return
    data.items = next.items
    data.recentItems = next.recentItems
    const activeItem = picker.ownerDocument.activeElement?.__ldItem
    if (next.query.trim()) {
      if (catalogChanged) replaceChildren(grid, section(null, '', next.items, '没有匹配的表情'))
    } else {
      const recent = section('recent', '最近使用', next.recentItems, '暂无最近使用')
      if (catalogChanged || grid.firstElementChild?.dataset.category !== 'recent') {
        replaceChildren(grid, recent, ...next.groups.map(({ key, label }) => section(key, label, next.items.filter(item => item.category === label))))
      } else {
        const previous = grid.firstElementChild, before = previous.offsetHeight
        const scrolledPastRecent = grid.scrollTop >= before
        previous.replaceWith(recent)
        if (scrolledPastRecent) grid.scrollTop += recent.offsetHeight - before
      }
    }
    if (activeItem && !grid.contains(picker.ownerDocument.activeElement)) {
      Array.from(grid.querySelectorAll('button')).find(node => node.__ldItem?.value === activeItem.value)?.focus({ preventScroll: true })
    }
  }

  function paintToolbar(next) {
    applyStyle(root, next.style)
    labels[0].__ldInput.value = next.color || DEFAULT_CALLOUT_COLOR
    labels[1].__ldInput.value = next.backgroundColor || DEFAULT_CALLOUT_BACKGROUND
    labels[2].__ldInput.value = next.borderColor || DEFAULT_CALLOUT_COLOR
  }

  function animatePicker(open) {
    motion?.cancel()
    setAttr(picker, 'inert', open ? null : '')
    const finish = () => { if (!open && !state.emojiOpen) picker.remove() }
    if (!picker.animate || picker.ownerDocument.defaultView.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      finish()
      return
    }
    const frames = [{ opacity: 0, transform: 'translateY(3px)' }, { opacity: 1, transform: 'translateY(0)' }]
    motion = picker.animate(open ? frames : frames.reverse(), { duration: open ? 140 : 100, easing: 'ease-out' })
    motion.onfinish = finish
  }

  return {
    el: root,
    update(next = {}) {
      const wasOpen = state.emojiOpen, previousAnchor = state.anchor
      const queryChanged = next.query !== state.query
      if (!next.visible || next.actions?.node !== state.actions?.node) expanded = false
      if (next.emojiOpen && next.actions) expanded = true
      Object.assign(state, next)
      paintTools()
      mountNode(host, root, !!state.visible)
      if (state.visible) paintToolbar(state)
      if (previousAnchor && (previousAnchor !== state.anchor || !state.emojiOpen)) setAttr(previousAnchor, 'aria-expanded', 'false')
      if (!state.emojiOpen) {
        if (wasOpen) animatePicker(false)
        return
      }
      if (!state.anchor) state.anchor = emojiButton
      const opened = !wasOpen || previousAnchor !== state.anchor
      if (opened) {
        selected = 'recent'
        requestedCategory = null
      }
      setAttr(state.anchor, 'aria-expanded', 'true')
      mountNode(panelHost, picker, true)
      if (search.value !== state.query) search.value = state.query
      updateTabs(state)
      updateItems(state, queryChanged)
      placeMenu(picker, state.anchor, editorChromeSafeTop(panelHost), { side: 'right', gap: 9 })
      if (opened || queryChanged) {
        if (state.query.trim()) grid.scrollTop = 0
        else jumpToCategory(requestedCategory || selected)
        requestedCategory = null
      }
      if (opened) {
        animatePicker(true)
        picker.focus({ preventScroll: true })
      }
    },
    destroy() {
      motion?.cancel()
      picker.remove()
      if (root.parentNode) root.parentNode.removeChild(root)
    },
  }
}
