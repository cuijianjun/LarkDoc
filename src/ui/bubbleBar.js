import { replaceChildren } from '../utils/replaceChildren'
/**
 * 划词浮动工具条 —— 原生 DOM 版（阶段 5 批次 1 的落地件）。
 *
 * 原生 DOM 版选区浮层。桌面项顺序和飞书页面的实际工具栏一致：
 *
 *   飞书桌面将代码和分享收进更多，给高亮、分栏和缩进留位。默认档维持原顺序。
 *
 * 三条必须守住的规矩：
 * 1. **能力驱动**。按钮只在其功能已接入时呈现；搜索和翻译还会按当前权限/服务置灰。
 * 2. **一次建好，之后只改属性**。菜单开合只做 insert/remove，不重建节点：
 *    重建会丢焦点、让 160ms 悬停延时链断开、并让 caret 的 `flex: 0 0 12px` 抖动。
 * 3. **同步定位**。原生 DOM 插进去就能量，`placeMenu()` 立刻拿到真实宽高，
 *    所以旧版那三处「先开菜单、`$nextTick` 再定位」的时序点在这里消失。
 *
 * 纯视图层：不含任何编辑器状态。`update(state)` 的 state 由 `bubbleMenuMixin`
 * 算好（当前块的对齐/缩进/标题级别、各项 disabled 与 tooltip）。
 */

import { iconNode } from './icon'
import { createHeadingMenu } from './headingMenu'
import { editorCommentRailEdge, MENU_MARGIN, placeMenu } from './menuLayout'
import { configSignature } from './bubbleConfig'
import { bindHoverTips } from './hoverTips'

/** 对齐四项的顺序（与飞书一致：左 → 居中 → 右 → 两端）。 */
const ALIGN_ORDER = ['left', 'center', 'right', 'justify']

/** `bubbleSafeTop()` 没给值时退回视口边距（与该方法的缺省返回一致）。 */
const DEFAULT_SAFE_TOP = 8

/**
 * @param {HTMLElement} host 挂载点（`.lark-doc` 里的空 div；气泡条自身 `position: fixed`）
 * @param {object} options
 * @param {{ai:boolean, blockStyle:boolean, marks:Array, highlightAllowed:boolean}} options.config 特性快照
 * @param {object} options.handlers 全部回调，由 mixin 提供
 */
export function createBubbleBar(host, options = {}) {
  const { handlers = {} } = options
  let destroyed = false, mobileMore = false, moreOpen = false, activeConfig = options.config || {}
  const call = (name, ...args) => {
    if (destroyed || (name.startsWith('on') && !el.isConnected)) return
    const fn = handlers[name]; if (fn) return fn(...args)
  }
  const safeTop = () => {
    const value = call('safeTop')
    return typeof value === 'number' && isFinite(value) ? value : DEFAULT_SAFE_TOP
  }
  const commentRailEdge = () => activeConfig.mobile ? undefined : editorCommentRailEdge(host.closest('.lark-doc'))
  const placeBubbleMenu = (menu, trigger) => placeMenu(menu, trigger, safeTop(), { rightBoundary: commentRailEdge() })

  // ——————————————————— 根节点 ———————————————————
  const el = document.createElement('div')
  el.className = 'lark-doc-bubble'
  const count = document.createElement('span')
  count.className = 'lark-doc-bubble-count'
  el.setAttribute('role', 'toolbar')
  el.setAttribute('aria-label', '划词工具栏')
  // 等价旧模板根节点的 `@mousedown.prevent`：点气泡条（含内边距）不许把选区点塌。
  el.addEventListener('mousedown', (event) => event.preventDefault())
  el.addEventListener('pointerdown', event => {
    if (activeConfig.mobile && event.pointerType === 'touch' && event.target.closest('button')) event.preventDefault()
  })

  // ——————————————————— ① AI ———————————————————
  const aiButton = document.createElement('button')
  aiButton.type = 'button'
  aiButton.className = 'lark-doc-bubble-ai'
  aiButton.setAttribute('aria-label', '问问豆包')
  const doubaoIcon = iconNode('selection-ask-doubao', 18, 'lark-doc-bubble-doubao-icon')
  doubaoIcon.style.setProperty('--text-title', 'currentColor')
  aiButton.appendChild(doubaoIcon)
  const aiLabel = document.createElement('span')
  aiLabel.textContent = '问问豆包'
  aiButton.appendChild(aiLabel)
  aiButton.addEventListener('click', () => call('onAi'))

  const aiDivider = createDivider()

  // ——————————————————— ② 标题级别 ———————————————————
  const headingWrap = document.createElement('div')
  headingWrap.className = 'lark-doc-bubble-heading'
  headingWrap.addEventListener('mouseleave', () => call('onHeadingLeave'))

  const headingTrigger = document.createElement('button')
  headingTrigger.type = 'button'
  headingTrigger.className = 'lark-doc-bubble-heading-trigger'
  headingTrigger.setAttribute('aria-label', '文本样式')
  headingTrigger.setAttribute('aria-haspopup', 'menu')
  headingTrigger.setAttribute('aria-expanded', 'false')
  // 飞书口径：悬停 / 聚焦 / 点击三个入口都展开，无需二次点击。
  headingTrigger.addEventListener('mouseenter', () => call('onHeadingOpen'))
  headingTrigger.addEventListener('focus', () => call('onHeadingOpen'))
  headingTrigger.addEventListener('click', (event) => { event.preventDefault(); call('onHeadingOpen') })

  const headingIcon = iconNode('selection-text', 18)
  const headingLabel = document.createElement('span')
  headingTrigger.appendChild(headingIcon)
  headingTrigger.appendChild(iconNode('chevronDown', 12, 'lark-doc-bubble-caret lark-doc-caret'))
  headingWrap.appendChild(headingTrigger)

  // 与顶部工具栏**共用同一份菜单实现**（`createHeadingMenu`），观感不会再分叉。
  const headingMenu = createHeadingMenu({
    ariaLabel: '划词标题级别',
    onChoose: level => call('onHeadingChoose', level),
    canChoose: level => call('canChooseHeading', level),
    onStyle: id => call('onStyle', id),
    onResize: () => placeBubbleMenu(headingMenu.el, headingTrigger),
    onKeepOpen: () => call('onCancelHoverClose'),
    onScheduleClose: () => call('onHeadingLeave'),
  })

  // ——————————————————— ③ 缩进和对齐 ———————————————————
  const alignWrap = document.createElement('div')
  alignWrap.className = 'lark-doc-bubble-align'
  alignWrap.addEventListener('mouseenter', () => call('onAlignOpen'))
  alignWrap.addEventListener('mouseleave', () => call('onAlignLeave'))

  const alignTrigger = document.createElement('button')
  alignTrigger.type = 'button'
  alignTrigger.className = 'lark-doc-bubble-align-trigger'
  alignTrigger.setAttribute('aria-label', '缩进和对齐')
  alignTrigger.setAttribute('aria-haspopup', 'menu')
  alignTrigger.setAttribute('aria-expanded', 'false')
  alignTrigger.addEventListener('focus', () => call('onAlignOpen'))
  alignTrigger.addEventListener('click', (event) => { event.preventDefault(); call('onAlignOpen') })

  const alignIcon = iconNode('selection-align', 18)
  alignTrigger.appendChild(alignIcon)
  alignTrigger.appendChild(iconNode('chevronDown', 12, 'lark-doc-bubble-caret lark-doc-caret'))
  alignWrap.appendChild(alignTrigger)

  const alignMenu = document.createElement('div')
  alignMenu.className = 'lark-doc-bubble-align-menu'
  alignMenu.setAttribute('role', 'menu')
  alignMenu.setAttribute('aria-label', '划词缩进和对齐')
  alignMenu.addEventListener('mouseenter', () => call('onCancelHoverClose'))
  alignMenu.addEventListener('mouseleave', () => call('onAlignLeave'))

  // 四个对齐项：结构一次建好，文案与选中态每次 update 填。
  const alignRows = ALIGN_ORDER.map((id) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.setAttribute('role', 'menuitem')
    button.setAttribute('aria-pressed', 'false')
    button.addEventListener('mousedown', (event) => event.preventDefault())
    button.addEventListener('click', () => call('onAlignAction', id))

    const glyph = document.createElement('span')
    glyph.className = 'lark-doc-block-align-glyph'
    glyph.setAttribute('aria-hidden', 'true')
    const label = document.createElement('span')
    const check = document.createElement('span')
    check.className = 'lark-doc-block-align-check'
    check.setAttribute('aria-hidden', 'true')
    check.textContent = '✓'
    button.appendChild(glyph)
    button.appendChild(label)
    alignMenu.appendChild(button)
    return { id, button, glyph, label, check }
  })

  const separator = document.createElement('div')
  separator.className = 'lark-doc-block-submenu-divider'
  separator.setAttribute('role', 'separator')
  alignMenu.appendChild(separator)

  /** 缩进两行：结构同对齐行，但没有 `aria-pressed`（是动作不是状态）。 */
  const createIndentRow = (glyphText, labelText, action) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.setAttribute('role', 'menuitem')
    button.addEventListener('mousedown', (event) => event.preventDefault())
    button.addEventListener('click', () => call('onAlignAction', action))

    const glyph = document.createElement('span')
    glyph.className = 'lark-doc-block-align-glyph'
    glyph.setAttribute('aria-hidden', 'true')
    glyph.textContent = glyphText
    const label = document.createElement('span')
    label.textContent = labelText
    button.appendChild(glyph)
    button.appendChild(label)

    // 顶到上限时挂的问号说明（`aria-label="已达到最大缩进"`，断言会查）。
    const help = document.createElement('span')
    help.className = 'lark-doc-block-align-help'
    help.setAttribute('aria-label', '已达到最大缩进')
    help.textContent = '?'
    alignMenu.appendChild(button)
    return { button, help }
  }

  const increaseRow = createIndentRow('⇥', '增加缩进', 'increaseIndent')
  const decreaseRow = createIndentRow('⇤', '减少缩进', 'decreaseIndent')

  const midDivider = createDivider()

  // ——————————————————— ④ 行内格式 ———————————————————
  // 只在特性 / `marksAllow` 变化时才重建（签名比对），日常 update 只改 aria-pressed。
  let markSignature = ''
  let markRows = []

  // ——————————————————— ⑤ 颜色 ———————————————————
  const paletteButton = document.createElement('button')
  paletteButton.type = 'button'
  paletteButton.className = 'lark-doc-bubble-caret-button lark-doc-color'
  paletteButton.setAttribute('aria-label', '选择文字颜色')
  paletteButton.setAttribute('aria-haspopup', 'menu')
  paletteButton.setAttribute('aria-expanded', 'false')
  const colorLetter = document.createElement('span')
  colorLetter.className = 'lark-doc-color-letter'
  colorLetter.appendChild(iconNode('selection-font-color', 18, 'lark-doc-color-icon'))
  paletteButton.appendChild(colorLetter)
  paletteButton.appendChild(iconNode('chevronDown', 12, 'lark-doc-caret lark-doc-color-arrow'))
  const overPaletteArrow = (event) => paletteButton.getBoundingClientRect().right - event.clientX <= 20
  let paletteArrowHovered = false
  function hoverPalette(event) {
    const overArrow = overPaletteArrow(event)
    if (paletteArrowHovered === overArrow) return
    paletteArrowHovered = overArrow
    if (overArrow) call('onPaletteEnter', event)
    else call('onPaletteLeave')
  }
  paletteButton.addEventListener('mouseenter', hoverPalette)
  paletteButton.addEventListener('mousemove', hoverPalette)
  paletteButton.addEventListener('mouseleave', () => { paletteArrowHovered = false; call('onPaletteLeave') })
  paletteButton.addEventListener('click', (event) => {
    event.preventDefault()
    if (event.detail === 0 || overPaletteArrow(event) || !call('onApplyBackground')) call('onPalette', event)
  })

  const highlight = document.createElement('button')
  highlight.type = 'button'
  highlight.setAttribute('aria-label', '高亮')
  highlight.appendChild(iconNode('mark-highlight', 18))
  highlight.addEventListener('click', () => call('onToggleMark', 'highlight'))
  const indent = document.createElement('button')
  indent.type = 'button'
  indent.setAttribute('aria-label', '增加缩进')
  indent.appendChild(iconNode('indent-inc', 18))
  indent.addEventListener('click', () => call('onIndent'))

  const tailDivider = createDivider()
  const headingDivider = createDivider()

  // ——————————————————— ⑥ 选区操作 ———————————————————
  const linkButton = document.createElement('button')
  linkButton.type = 'button'
  linkButton.setAttribute('aria-label', '插入链接')
  linkButton.addEventListener('click', () => call('onLink'))
  linkButton.appendChild(iconNode('selection-link', 18))
  const moreTrigger = document.createElement('button')
  moreTrigger.type = 'button'
  moreTrigger.className = 'lark-doc-bubble-more-trigger'
  moreTrigger.setAttribute('aria-label', '更多')
  moreTrigger.setAttribute('aria-haspopup', 'menu')
  moreTrigger.setAttribute('aria-expanded', 'false')
  moreTrigger.appendChild(iconNode('selection-more', 18))
  const columnsTrigger = document.createElement('button')
  columnsTrigger.type = 'button'
  columnsTrigger.setAttribute('aria-label', '分栏')
  columnsTrigger.setAttribute('aria-haspopup', 'menu')
  columnsTrigger.setAttribute('aria-expanded', 'false')
  columnsTrigger.appendChild(iconNode('insert-columns', 18))
  let popupTrigger = moreTrigger
  for (const trigger of [moreTrigger, columnsTrigger]) {
    trigger.addEventListener('click', event => {
      if (moreOpen && trigger === popupTrigger) closeMoreMenu()
      else openMoreMenu(trigger, trigger === columnsTrigger && event.detail === 0)
    })
    trigger.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown' && !moreOpen) { event.preventDefault(); openMoreMenu(trigger, true) }
    })
  }
  const moreMenu = document.createElement('div')
  moreMenu.className = 'lark-doc-bubble-more-menu'
  moreMenu.setAttribute('role', 'menu')
  moreMenu.setAttribute('aria-label', '选区更多操作')
  moreMenu.addEventListener('mousedown', (event) => event.preventDefault())
  let moreCurrent
  const moreItems = [
    { label: '复制块链接', icon: 'selection-link', capability: 'canCopyAnchor', reason: '请选择可复制的单个块', handler: 'onCopyAnchor', feishu: true },
    { label: '翻译', icon: 'menu-translate', capability: 'canTranslate', reason: '当前未启用翻译服务', handler: 'onTranslate' },
    { label: '飞书内搜索', icon: 'search', capability: 'canWorkspaceSearch', reason: '当前文档库搜索不可用', handler: 'onWorkspaceSearch' },
    { label: '行内代码', icon: 'selection-code', capability: 'canCode', handler: 'onInlineCode', optional: true },
    { label: '分享选中文字', icon: 'selection-share', capability: 'canShare', handler: 'onShare', optional: true },
  ].map((item) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.setAttribute('role', 'menuitem')
    button.addEventListener('mousedown', (event) => event.preventDefault())
    button.addEventListener('click', () => {
      if (button.disabled || !button.isConnected) return
      const current = !moreCurrent || moreCurrent()
      closeMoreMenu()
      if (current) call(item.handler, moreTrigger)
    })
    button.appendChild(iconNode(item.icon, 16))
    const label = document.createElement('span')
    label.textContent = item.label
    button.appendChild(label)
    return { ...item, button }
  })
  const shareButton = document.createElement('button')
  shareButton.type = 'button'
  shareButton.setAttribute('aria-label', '分享选中文字')
  shareButton.addEventListener('click', () => call('onShare'))
  shareButton.appendChild(iconNode('selection-share', 18))
  const commentButton = document.createElement('button')
  commentButton.type = 'button'
  commentButton.setAttribute('aria-label', '添加评论')
  commentButton.appendChild(iconNode('selection-comment', 18))
  commentButton.addEventListener('click', () => call('onComment'))

  function updateMoreItems(config = {}) {
    moreItems.forEach((item) => {
      const enabled = config[item.capability] === true
      item.button.disabled = !enabled
      item.button.title = enabled ? item.label : item.reason
      item.button.setAttribute('aria-disabled', String(!enabled))
    })
  }

  function onMoreOutsidePointer(event) {
    const target = event.composedPath?.()[0] || event.target
    if (!moreOpen || moreMenu.contains(target) || popupTrigger.contains(target)) return
    closeMoreMenu()
  }

  function onMoreViewportChange() {
    if (moreOpen) placeBubbleMenu(moreMenu, popupTrigger)
  }

  function onMoreKeydown(event) {
    if (!moreOpen || event.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeMoreMenu(true)
      return
    }
    const enabledItems = [...moreMenu.querySelectorAll('button:not(:disabled)')]
    if (!enabledItems.length) return
    const current = enabledItems.indexOf(el.ownerDocument.activeElement)
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? enabledItems.length - 1
        : (current + (event.key === 'ArrowDown' ? 1 : -1) + enabledItems.length) % enabledItems.length
      enabledItems[next].focus()
    } else if (event.key === 'Tab') {
      closeMoreMenu()
    }
  }

  function openMoreMenu(trigger, focusFirst) {
    if (destroyed || !trigger.isConnected) return
    closeMoreMenu()
    popupTrigger = trigger
    const columns = trigger === columnsTrigger
    moreMenu.setAttribute('aria-label', columns ? '选择栏数' : '选区更多操作')
    if (columns) {
      const choose = call('onColumns')
      replaceChildren(moreMenu, ...activeConfig.columns.map(count => {
        const button = document.createElement('button')
        button.type = 'button'
        button.setAttribute('role', 'menuitem')
        button.textContent = count + '栏'
        button.addEventListener('click', () => {
          if (!button.isConnected) return
          closeMoreMenu()
          choose?.(count)
        })
        return button
      }))
    } else {
      moreCurrent = activeConfig.feishu && call('onMoreGuard')
      const items = moreItems.filter(item => item.optional ? activeConfig.feishu && activeConfig[item.capability] : !item.feishu || activeConfig.feishu)
      replaceChildren(moreMenu, ...items.map(item => item.button))
    }
    moreOpen = true
    trigger.setAttribute('aria-expanded', 'true')
    el.appendChild(moreMenu)
    placeBubbleMenu(moreMenu, trigger)
    el.ownerDocument.addEventListener('pointerdown', onMoreOutsidePointer, true)
    el.ownerDocument.addEventListener('keydown', onMoreKeydown, true)
    el.ownerDocument.addEventListener('scroll', onMoreViewportChange, true)
    el.ownerDocument.defaultView?.addEventListener('resize', onMoreViewportChange)
    if (focusFirst) moreMenu.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })
  }

  function closeMoreMenu(restoreFocus = false) {
    if (!moreOpen && !moreMenu.parentNode) return
    moreOpen = false
    moreCurrent = null
    popupTrigger.setAttribute('aria-expanded', 'false')
    el.ownerDocument.removeEventListener('pointerdown', onMoreOutsidePointer, true)
    el.ownerDocument.removeEventListener('keydown', onMoreKeydown, true)
    el.ownerDocument.removeEventListener('scroll', onMoreViewportChange, true)
    el.ownerDocument.defaultView?.removeEventListener('resize', onMoreViewportChange)
    moreMenu.remove()
    if (restoreFocus && popupTrigger.isConnected) popupTrigger.focus({ preventScroll: true })
  }

  function createDivider() {
    const span = document.createElement('span')
    span.className = 'lark-doc-bubble-divider'
    span.setAttribute('aria-hidden', 'true')
    return span
  }

  /**
   * 按特性快照拼装整条气泡条。
   * 只在创建时与**签名变化时**调用：拼出来的 `children` 就是断言里那 14 项。
   */
  function build(config) {
    const { ai, blockStyle, marks = [], highlightAllowed } = config || {}
    activeConfig = config || {}
    paletteArrowHovered = false
    closeMoreMenu()
    el.textContent = ''
    el.classList.toggle('is-mobile-selection', !!config?.mobile)
    el.classList.toggle('is-readonly-comment-selection', !config?.mobile && config?.readonly === true && config?.canComment === true)
    if (config?.mobile) { buildMobile(config); return }
    if (config?.readonly) {
      markRows = []
      if (config.canComment) {
        commentButton.disabled = false
        commentButton.title = '添加评论'
        commentButton.setAttribute('aria-disabled', 'false')
        el.appendChild(commentButton)
      }
      return
    }
    if (config?.columnOnly) {
      markRows = []
      if (blockStyle) el.appendChild(headingWrap)
      return
    }
    if (ai) {
      el.appendChild(aiButton)
      el.appendChild(aiDivider)
    }
    if (blockStyle) {
      el.appendChild(headingWrap)
      el.appendChild(headingDivider)
    }
    const justify = alignRows.find(row => row.id === 'justify').button
    if (config?.feishu) justify.remove()
    else if (!justify.parentNode) alignMenu.insertBefore(justify, separator)
    if (!config?.feishu || blockStyle) {
      el.appendChild(alignWrap)
      el.appendChild(midDivider)
    }

    const directMarks = config?.feishu ? marks.filter(item => item.id !== 'code') : marks
    markRows = directMarks.map((item) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.setAttribute('aria-label', item.label)
      button.setAttribute('aria-pressed', 'false')
      button.addEventListener('click', () => call('onToggleMark', item.id))
      const icon = {
        bold: 'selection-bold', strike: 'selection-strike', italic: 'selection-italic',
        underline: 'selection-underline', code: 'selection-code',
      }[item.id] || item.icon
      button.appendChild(iconNode(icon, 18))
      if (item.id === 'code' && config.canLink) el.appendChild(linkButton)
      el.appendChild(button)
      return { id: item.id, button }
    })
    if (config.canLink && !directMarks.some((item) => item.id === 'code')) el.appendChild(linkButton)

    if (highlightAllowed) {
      if (config.feishu) el.appendChild(highlight)
      el.appendChild(paletteButton)
    }
    if (config?.columns?.length) el.appendChild(columnsTrigger)
    if (config?.feishu && blockStyle) el.appendChild(indent)
    el.appendChild(tailDivider)
    el.appendChild(moreTrigger)
    if (!config.feishu && config.canShare) el.appendChild(shareButton)
    if (config.comment) {
      commentButton.disabled = config.canComment !== true
      commentButton.title = commentButton.disabled ? '当前没有添加评论的权限' : '添加评论'
      commentButton.setAttribute('aria-disabled', String(commentButton.disabled))
      el.appendChild(commentButton)
    }
    for (const button of el.querySelectorAll(':scope > button')) button.toggleAttribute('data-tooltip-none', !!config?.feishu)
    if (config?.feishu) commentButton.removeAttribute('title')
    updateMoreItems(config)
  }

  function mobileButton(label, aria, handler, allowed = true, reason = '') {
    const button = document.createElement('button')
    button.type = 'button'; button.textContent = label; button.setAttribute('aria-label', aria)
    button.disabled = !allowed; button.title = reason || aria
    button.addEventListener('click', () => {
      if (destroyed || button.disabled || !button.isConnected || !el.contains(button)) return
      if (typeof handler === 'function') handler()
      else call(handler)
    })
    el.appendChild(button)
    return button
  }

  function buildMobile(config) {
    markRows = []
    if (mobileMore) {
      mobileButton('飞书内搜索', '飞书内搜索', null, false, '未配置应用内搜索服务')
      mobileButton('网页搜索', '网页搜索', null, false, '未配置网页搜索服务')
      mobileButton('复制选区链接', '复制选区链接', null, false, '当前文档未提供选区链接服务')
      mobileButton('全选', '全选正文', 'onSelectAll')
      mobileButton('‹', '返回选区操作', () => { mobileMore = false; build(activeConfig) })
      return
    }
    if (config.readonly && config.ai) mobileButton('问问豆包', '问问豆包', 'onAi', config.canAi === true,
      config.aiUnavailableReason || '当前文档未配置只读问答服务')
    if (!config.readonly) mobileButton('剪切', '剪切选中文字', 'onCut', config.canCopy !== false)
    mobileButton('复制', '复制选中文字', 'onCopy', config.canCopy !== false)
    mobileButton('评论', '添加评论', 'onComment', config.canComment === true)
    mobileButton('分享', '分享选中文字', 'onShare', config.canShare === true)
    mobileButton('翻译', '翻译选中文字', 'onTranslate', config.canCopy !== false && config.canTranslate !== false)
    mobileButton('⋮', '更多选区操作', () => { mobileMore = true; build(activeConfig) })
  }

  // ——————————————————— 菜单开合 ———————————————————
  let headingOpen = false
  let alignOpen = false

  /** 无条件对账（不靠布尔短路）：`build()` 清过 children，重建后必须能重新挂回来。 */
  function reconcileHeading(open, level, styles) {
    headingOpen = !!open
    if (headingOpen) {
      if (headingMenu.el.parentNode !== headingWrap) headingWrap.appendChild(headingMenu.el)
      headingMenu.update(level, styles)
      placeBubbleMenu(headingMenu.el, headingTrigger)
    } else if (headingMenu.el.parentNode) {
      headingMenu.destroy()
    }
  }

  function reconcileAlign(open) {
    alignOpen = !!open
    if (alignOpen) {
      if (alignMenu.parentNode !== alignWrap) alignWrap.appendChild(alignMenu)
      placeBubbleMenu(alignMenu, alignTrigger)
    } else if (alignMenu.parentNode) {
      alignMenu.parentNode.removeChild(alignMenu)
    }
  }

  /**
   * 唯一的写入口。
   *
   * @param {object} state
   * @param {number} state.left 选区左缘（视口坐标）
   * @param {number} state.above 选区起点顶边
   * @param {number} state.below 选区终点底边
   * @param {string} state.headingValue 「正文」/「H2」
   * @param {boolean} state.headingOpen
   * @param {number|null} state.headingLevel
   * @param {boolean} state.alignOpen
   * @param {string} state.alignValue left|center|right|justify
   * @param {Array<{id:string,glyph:string,name:string,tooltip:string,active:boolean}>} state.alignItems
   * @param {boolean} state.canIncrease
   * @param {string} state.increaseTooltip
   * @param {boolean} state.canDecrease
   * @param {string} state.decreaseTooltip
   * @param {Array<{id:string,active:boolean}>} state.marks
   * @param {boolean} state.highlightActive
   */
  let focusedColumn
  function markColumn(column, line) {
    if (focusedColumn && (focusedColumn !== column || !line)) {
      focusedColumn.removeAttribute('data-column-focus')
      focusedColumn.style.removeProperty('--column-focus-top')
      focusedColumn.style.removeProperty('--column-focus-height')
    }
    focusedColumn = column && line ? column : null
    if (!focusedColumn) return
    column.dataset.columnFocus = 'empty'
    column.style.setProperty('--column-focus-top', line.offsetTop + 'px')
    column.style.setProperty('--column-focus-height', line.offsetHeight + 'px')
  }

  function update(state) {
    if (destroyed) return
    markColumn(activeConfig.columnOnly && !activeConfig.readonly ? state.column : null, state.emptyLine)
    if (!activeConfig.mobile && state.selectionCount > 0) {
      count.textContent = `${state.selectionCount}字`
      if (!count.parentNode) el.appendChild(count)
    } else count.remove()
    if (!el.parentNode) host.appendChild(el)
    const win = el.ownerDocument.defaultView
    const viewportWidth = el.ownerDocument.documentElement.clientWidth || win.innerWidth
    const railEdge = commentRailEdge()
    const rightEdge = Math.min(viewportWidth, railEdge ?? viewportWidth)
    el.style.maxWidth = railEdge == null ? '' : `${Math.max(0, rightEdge - 2 * MENU_MARGIN)}px`
    const { width, height } = el.getBoundingClientRect()
    const rightLimit = rightEdge - width - MENU_MARGIN
    const badgeHeight = count.parentNode ? 18 : 0
    const accessory = activeConfig.mobile && host.closest('.lark-doc')?.querySelector('.lark-doc-toolbar.is-mobile-accessory')
    const bottom = accessory ? Math.min(win.innerHeight, accessory.getBoundingClientRect().top || win.innerHeight) : win.innerHeight
    const bottomLimit = Math.max(8, bottom - height - badgeHeight - 8)
    const topLimit = Math.min(safeTop(), bottomLimit)
    const above = state.above - height - 8
    const top = Number.isFinite(above) && Number.isFinite(state.below)
      ? (above >= topLimit ? above : state.below + 8)
      : state.top
    el.style.left = `${Math.max(MENU_MARGIN, Math.min(state.left, rightLimit))}px`
    el.style.top = `${Math.max(topLimit, Math.min(top, bottomLimit))}px`
    paletteButton.setAttribute('aria-expanded', String(!!state.paletteOpen))
    if (state.textStyle) {
      colorLetter.style.color = state.textStyle.textColor || ''
      colorLetter.style.background = `linear-gradient(transparent 52%, ${state.textStyle.backgroundColor} 52%)`
    }

    highlight.hidden = !!state.empty
    highlight.style.display = state.empty ? 'none' : ''
    highlight.disabled = !!state.empty
    highlight.setAttribute('aria-pressed', String(!!state.highlightActive))
    indent.disabled = !state.canIncrease

    // ② 标题级别
    const showLevel = activeConfig.feishu && !state.empty && state.headingLevel
    headingLabel.textContent = showLevel ? 'H' + state.headingLevel : ''
    const label = showLevel ? headingLabel : headingIcon
    if (headingTrigger.firstChild !== label) headingTrigger.firstChild.replaceWith(label)
    headingTrigger.setAttribute('aria-expanded', state.headingOpen ? 'true' : 'false')
    if (activeConfig.mobile) { reconcileHeading(false, null); reconcileAlign(false); return }
    if (headingWrap.parentNode) reconcileHeading(state.headingOpen, state.headingLevel, state.styles)

    // ③ 缩进和对齐
    alignTrigger.setAttribute('aria-expanded', state.alignOpen ? 'true' : 'false')
    const items = state.alignItems || []
    alignRows.forEach((row, index) => {
      const item = items[index]
      if (!item) return
      row.glyph.textContent = item.glyph
      row.label.textContent = `${item.name}对齐`
      row.button.classList.toggle('active', !!item.active)
      row.button.setAttribute('aria-pressed', item.active ? 'true' : 'false')
      row.button.setAttribute('aria-description', item.tooltip)
      // 选中项的 ✓ 只插一次（等价 `v-if`），不重建按钮。
      if (item.active && !row.check.parentNode) row.button.appendChild(row.check)
      else if (!item.active && row.check.parentNode) row.check.remove()
    })

    applyIndentRow(increaseRow, !state.canIncrease, state.increaseTooltip)
    applyIndentRow(decreaseRow, !state.canDecrease, state.decreaseTooltip)
    reconcileAlign(state.alignOpen)

    // ④ 行内格式
    const markStates = state.marks || []
    markRows.forEach((row) => {
      const item = markStates.find((entry) => entry.id === row.id)
      row.button.setAttribute('aria-pressed', item && item.active ? 'true' : 'false')
    })

    // ⑤ 文字颜色
    paletteButton.setAttribute('aria-pressed', state.highlightActive ? 'true' : 'false')
  }

  function applyIndentRow(row, disabled, tooltip) {
    row.button.disabled = disabled
    row.button.setAttribute('aria-description', tooltip)
    if (disabled && !row.help.parentNode) row.button.appendChild(row.help)
    else if (!disabled && row.help.parentNode) row.help.remove()
  }

  /** 便宜的隐藏路径：不在文档里就等于 `v-if=false`（断言靠「查不到节点」判显隐）。 */
  function hide() {
    markColumn(null)
    paletteArrowHovered = false
    closeMoreMenu()
    if (mobileMore) { mobileMore = false; build(activeConfig) }
    reconcileHeading(false, null)
    reconcileAlign(false)
    if (el.parentNode) el.parentNode.removeChild(el)
  }

  build(options.config)
  markSignature = configSignature(options.config)
  /**
   * 图标提示。绑在 `el` 上而不是逐个按钮上：`build()` 会清空 children 重建，
   * `update()` 又按签名重建行内格式按钮，委托一次就不用管重建。
   * 纯图标（行内格式 / 高亮 / 复制 / 评论）出提示；带中文名的「问问AI」、
   * 带 caret 的标题级别与取色、带 `aria-haspopup` 的缩进对齐，按判据自动不出。
   */
  const tips = bindHoverTips(el)

  return {
    el,
    update,
    hide,
    /** @returns {boolean} 是否真的重建了（调用方据此决定要不要重排菜单） */
    setConfig(config) {
      if (destroyed) return false
      activeConfig = config || {}
      const signature = configSignature(config)
      if (signature === markSignature) return false
      markSignature = signature
      mobileMore = false
      build(config)
      return true
    },
    /** 供 `LarkDocEditor.onDocumentScroll` 的滚动重排复用。 */
    positionAlignMenu() { if (alignOpen) placeBubbleMenu(alignMenu, alignTrigger) },
    positionHeadingMenu() { if (headingOpen) placeBubbleMenu(headingMenu.el, headingTrigger) },
    positionMoreMenu() { if (moreOpen) placeBubbleMenu(moreMenu, popupTrigger) },
    destroy() {
      destroyed = true
      markColumn(null)
      closeMoreMenu()
      reconcileHeading(false, null)
      reconcileAlign(false)
      tips.destroy()
      headingMenu.destroy()
      if (el.parentNode) el.parentNode.removeChild(el)
    },
  }
}
