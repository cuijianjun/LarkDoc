/**
 * 工具栏 —— 原生 DOM 版（`src/ui/` 积木 · 阶段 5 批次 2）。
 *
 * 与 `editor/ToolbarBar.vue` 是同一个 UI 的两套渲染（并存期结束后 SFC 删除）。
 * **结构即契约**：`scripts/verify-browser-toolbar.js` 51 条断言在逐字段量这里产出的
 * DOM —— 七个分组顺序、每个按钮的 `aria-label`/`title`、30px 盒模型、
 * 条件段的「真不在 DOM 里」、折叠段的 `display:none`，全都不能凭手感改。
 *
 * 三条规矩（与 `bubbleBar.js` 一致）：
 * 1. **结构即契约**：类名 / `role` / `aria-*` / 段序逐字段复刻 SFC；
 *    `v-if` → 真的 insert/remove（不是 `display:none`），
 *    `v-show` → `style.display`（保留节点与状态）。
 * 2. **一次建节点、之后只改属性**：`update(state)` 只写属性 / 类名 / style。
 *    只有「更多」弹层内容、marks 按钮表、图表类型表三处是动态列表，按签名重建。
 * 3. **同步定位**：节点同步插入 DOM，`getBoundingClientRect()` 立刻可量，
 *    不需要等一帧再定位（Vue 模板里那串 `$nextTick` 时序点就此消灭）。
 *
 * 与 SFC 的一处**刻意不同**：`header-actions` 是 Vue 插槽，原生层无法承接，
 * 所以调用方把一个 Vue 持有的宿主节点（`actionsHost`）传进来，本模块负责把它
 * 搬进 `.lark-doc-more-menu`；关菜单后由调用方挪回隐藏停泊位。
 * 这只是节点搬运，插槽内容始终由 Vue 渲染与更新。
 */

import { iconNode } from './icon'
import { createLazyView } from './lazy'
import { createHeadingMenu } from './headingMenu'
import { createSelect } from './select'
import { applyStyle, setAttr, setVisible, syncChildren } from './dom'

/** 分组定义：id / 类名 / 是否受 `toolbarEnabled()` 管。顺序即 DOM 顺序。 */
const GROUPS = [
  { id: 'history', cls: 'lark-doc-tools', gated: true },
  { id: 'headings', cls: 'lark-doc-tools lark-doc-heading-tool', gated: true },
  { id: 'marks', cls: 'lark-doc-tools', gated: true },
  { id: 'textStyle', cls: 'lark-doc-tools', gated: true },
  { id: 'blockStyle', cls: 'lark-doc-tools', gated: true },
  { id: 'insert', cls: 'lark-doc-tools', gated: true },
  { id: 'toolsEnd', cls: 'lark-doc-tools lark-doc-tools-end', gated: false },
]

const ALIGN_ORDER = ['left', 'center', 'right', 'justify']
const MARK_ICONS = {
  bold: 'mark-bold',
  italic: 'mark-italic',
  underline: 'mark-underline',
  strike: 'mark-strike',
  code: 'inlineCode',
  subscript: 'mark-subscript',
  superscript: 'mark-superscript',
  highlight: 'mark-highlight',
}

/**
 * @param {object} options
 * @param {object} [options.handlers] 全部交互回调（键名与 SFC 里的 `ed.xxx` 一一对应）
 * @param {HTMLElement|null} [options.actionsHost] Vue 持有的 `header-actions` 宿主节点
 * @param {object} [options.alignNames] `{ left: '左', … }`
 * @returns {{ el: HTMLDivElement, update(state: object): void, destroy(): void }}
 */
export function createToolbar(options = {}) {
  const handlers = options.handlers || {}
  const actionsHost = options.actionsHost || null
  const fileActions = options.fileActions
  const actionsPark = options.actionsPark
  let alignNames = options.alignNames || {}

  const call = (name, ...args) => {
    const fn = handlers[name]
    return typeof fn === 'function' ? fn(...args) : undefined
  }

  // ————————————————— 基础工厂 —————————————————

  /**
   * 工具按钮。`type` 必须是 button —— 否则在 `<form>` 里会被当提交按钮。
   * `preventDefault` 只在 SFC 里确实写了 `@mousedown.prevent` 的按钮上打开：
   * 撤销/重做/插入/图表这些在飞书里是会抢焦点的普通按钮，拦掉 mousedown 默认行为
   * 会让「点完按钮继续输入」的手感变样。
   */
  function makeButton(spec) {
    const button = document.createElement('button')
    button.type = 'button'
    if (spec.cls) button.className = spec.cls
    if (spec.label !== undefined) {
      button.setAttribute('aria-label', spec.label)
      button.setAttribute('title', spec.title === undefined ? spec.label : spec.title)
    } else if (spec.title !== undefined) {
      button.setAttribute('title', spec.title)
    }
    if (spec.icon) button.appendChild(iconNode(spec.icon, spec.iconSize || 16, spec.caret ? 'lark-doc-caret' : ''))
    if (spec.popup) button.setAttribute('aria-haspopup', spec.popup)
    if (spec.text) button.appendChild(document.createTextNode(spec.text))
    if (spec.preventDefault) button.addEventListener('mousedown', (event) => event.preventDefault())
    if (spec.onClick) button.addEventListener('click', (event) => spec.onClick(event))
    if (spec.onMouseEnter) button.addEventListener('mouseenter', () => spec.onMouseEnter())
    if (spec.onMouseLeave) button.addEventListener('mouseleave', () => spec.onMouseLeave())
    return button
  }

  // ————————————————— 外壳 —————————————————

  const el = document.createElement('div')
  el.className = 'lark-doc-toolbar'
  el.setAttribute('role', 'toolbar')
  el.setAttribute('aria-label', '文档工具栏')
  // `@mousedown="ed.rememberSelection"`：工具栏任何按下都要记住选区，
  // 后面的 `openLinkDialog` / `applyTextStyle` 才有选区可用。
  el.addEventListener('mousedown', () => call('rememberSelection'))

  const groupEls = {}
  GROUPS.forEach((group) => {
    const node = document.createElement('div')
    node.className = group.cls
    groupEls[group.id] = node
  })

  // ————————————————— ① 历史 —————————————————

  const undoButton = makeButton({ label: '撤销', icon: 'undo', onClick: () => call('run', 'undo') })
  const redoButton = makeButton({ label: '重做', icon: 'redo', onClick: () => call('run', 'redo') })
  groupEls.history.appendChild(undoButton)
  groupEls.history.appendChild(redoButton)

  // ————————————————— ② 标题级别 —————————————————

  /** 触发器内容是「当前块标签 + caret」，标签必须是文本节点（断言量 `textContent`）。 */
  const headingLabelNode = document.createTextNode('正文')
  const headingButton = document.createElement('button')
  headingButton.type = 'button'
  headingButton.setAttribute('aria-label', '标题级别')
  headingButton.setAttribute('title', '标题级别')
  headingButton.setAttribute('aria-expanded', 'false')
  headingButton.appendChild(headingLabelNode)
  headingButton.appendChild(iconNode('chevronDown', 12, 'lark-doc-caret'))
  headingButton.addEventListener('mouseenter', () => call('openHeadingMenuOnHover'))
  headingButton.addEventListener('mouseleave', () => call('scheduleHeadingMenuClose'))
  headingButton.addEventListener('click', () => call('toggleHeadingMenu'))
  groupEls.headings.appendChild(headingButton)

  const headingMenu = createHeadingMenu({
    ariaLabel: '标题级别',
    onChoose: (level) => call('setHeading', level),
    onKeepOpen: () => call('cancelPopupHoverClose', 'heading'),
    onScheduleClose: () => call('scheduleHeadingMenuClose'),
  })

  // ————————————————— ③ 行内格式（marks） —————————————————

  // 列表本身是动态的（`visibleMarks` 随配置变），按签名增量对齐：
  // 只有 id 序列变了才重建，重复 `update()` 零开销。
  let markButtons = []
  let markSignature = ''

  function syncMarks(list) {
    const signature = list.map((item) => item.id).join('|')
    if (signature === markSignature) return
    markSignature = signature
    markButtons.forEach((button) => { if (button.parentNode) button.parentNode.removeChild(button) })
    markButtons = list.map((item) => makeButton({
      cls: `lark-doc-mark-${item.id}`,
      label: item.label,
      icon: MARK_ICONS[item.id] || 'inlineCode',
      iconSize: 18,
      preventDefault: true,
      onClick: () => call('toggleMark', item.id),
    }))
    markButtons.forEach((button) => groupEls.marks.appendChild(button))
  }

  // ————————————————— ④ 文字样式 —————————————————

  const linkButton = makeButton({
    label: '设置链接',
    popup: 'dialog',
    icon: 'link',
    preventDefault: true,
    onClick: () => call('openLinkDialog'),
  })
  const fontSelect = createSelect({ ariaLabel: '字体', onChange: (value) => call('applyTextStyle', 'fontFamily', value) })
  const sizeSelect = createSelect({ ariaLabel: '字号', onChange: (value) => call('applyTextStyle', 'fontSize', value) })

  const colorLabel = document.createElement('label')
  colorLabel.className = 'lark-doc-color'
  colorLabel.setAttribute('title', '颜色')
  colorLabel.setAttribute('aria-haspopup', 'menu')
  colorLabel.setAttribute('aria-expanded', 'false')
  // `@mouseenter="ed.openColorPaletteOnHover"`：Vue 的方法引用写法会把原生事件当第一参传进去，
  // 而 `toggleColorPalette` 要靠 `event.currentTarget` 定位取色面板 —— 这里必须照样传。
  colorLabel.addEventListener('mouseenter', (event) => call('openColorPaletteOnHover', event))
  colorLabel.addEventListener('mouseleave', () => call('scheduleColorPaletteClose'))
  colorLabel.addEventListener('click', (event) => { event.preventDefault(); call('toggleColorPalette', 'textColor', event) })

  const colorLetter = document.createElement('span')
  colorLetter.className = 'lark-doc-color-letter lark-doc-color-letter-hl'
  colorLetter.setAttribute('aria-hidden', 'true')
  colorLetter.appendChild(iconNode('text-color', 18, 'lark-doc-color-icon'))
  const colorLetterText = document.createElement('span')
  colorLetterText.className = 'sr-only'
  colorLetterText.textContent = 'A'
  colorLetter.appendChild(colorLetterText)

  const textColorInput = document.createElement('input')
  textColorInput.type = 'color'
  textColorInput.setAttribute('aria-label', '文字颜色')
  textColorInput.addEventListener('focus', () => call('rememberSelection'))
  textColorInput.addEventListener('input', () => call('applyTextColor', textColorInput.value))

  const backgroundInput = document.createElement('input')
  backgroundInput.type = 'color'
  backgroundInput.setAttribute('aria-label', '背景颜色')
  backgroundInput.addEventListener('focus', () => call('rememberSelection'))
  backgroundInput.addEventListener('input', () => call('applyTextBackground', backgroundInput.value))

  colorLabel.appendChild(colorLetter)
  colorLabel.appendChild(iconNode('chevronDown', 12, 'lark-doc-caret lark-doc-color-arrow'))
  colorLabel.appendChild(textColorInput)
  colorLabel.appendChild(backgroundInput)

  groupEls.textStyle.appendChild(linkButton)
  groupEls.textStyle.appendChild(fontSelect.el)
  groupEls.textStyle.appendChild(sizeSelect.el)
  groupEls.textStyle.appendChild(colorLabel)

  // ————————————————— ⑤ 段落样式 —————————————————

  const lineHeightSelect = createSelect({ ariaLabel: '行高', onChange: (value) => call('applyLineHeight', value) })
  const alignButtons = ALIGN_ORDER.map((align) => makeButton({
    label: `对齐${alignNames[align] || align}`,
    icon: `align-${align}`,
    preventDefault: true,
    onClick: () => call('setAlign', align),
  }))
  const indentDecButton = makeButton({ label: '减少缩进', icon: 'indent-dec', preventDefault: true, onClick: () => call('changeIndent', -1) })
  const indentIncButton = makeButton({ label: '增加缩进', icon: 'indent-inc', preventDefault: true, onClick: () => call('changeIndent', 1) })
  const clearButton = makeButton({ label: '清除格式', icon: 'clear', preventDefault: true, onClick: () => call('clearFormatting') })

  groupEls.blockStyle.appendChild(lineHeightSelect.el)
  alignButtons.forEach((button) => groupEls.blockStyle.appendChild(button))
  groupEls.blockStyle.appendChild(indentDecButton)
  groupEls.blockStyle.appendChild(indentIncButton)
  groupEls.blockStyle.appendChild(clearButton)

  // ————————————————— ⑥ 插入 / 表格 / AI —————————————————

  const insertButton = makeButton({
    label: '插入',
    popup: 'menu',
    title: '插入内容',
    icon: 'plus',
    text: '插入',
    onClick: (event) => call('openCommandMenu', 'plus', event),
    onMouseEnter: () => call('cancelPopupHoverClose', 'command'),
    onMouseLeave: () => call('scheduleCommandMenuClose'),
  })
  insertButton.setAttribute('aria-haspopup', 'menu')
  const tableButton = makeButton({ label: '插入表格', icon: 'table', preventDefault: true, onClick: () => call('onTableToolbarClick'), onMouseEnter: () => call('openTablePickerOnHover'), onMouseLeave: () => call('scheduleTablePickerClose') })
  tableButton.appendChild(iconNode('chevronDown', 12, 'lark-doc-caret'))
  tableButton.setAttribute('aria-haspopup', 'menu')
  // 与「图表」同一口径：真下拉不叠原生 tips。`update()` 每帧都会重刷这条按钮的
  // `aria-label`（表内切成「表格工具」），若同时写 `title`，`tooltipTarget` 首次
  // 摘掉后会被重刷回来，悬停一秒又冒一个原生提示，和展开的面板打架。
  tableButton.removeAttribute('title')
  const diagramButton = makeButton({ label: '图表', title: '插入图表', icon: 'chart', text: '图表', onClick: () => call('toggleDiagramMenu'), onMouseEnter: () => call('openDiagramMenuOnHover'), onMouseLeave: () => call('scheduleDiagramMenuClose') })
  diagramButton.appendChild(iconNode('chevronDown', 12, 'lark-doc-caret'))
  diagramButton.setAttribute('aria-haspopup', 'menu')
  const aiButton = makeButton({ label: 'AI 助手', icon: 'sparkle', text: 'AI', popup: 'dialog', onClick: () => call('emitAiRequest', 'rewrite') })

  const diagramMenuHost = document.createElement('span')
  diagramMenuHost.style.display = 'contents'
  const diagramMenu = createLazyView(() => import('./diagramMenu'), 'createDiagramMenu', { host: diagramMenuHost, handlers }, {
    onReady: () => call('positionDiagramMenu'), onError: () => call('onDiagramError'),
  })

  groupEls.insert.appendChild(insertButton)
  groupEls.insert.appendChild(tableButton)
  groupEls.insert.appendChild(diagramButton)
  groupEls.insert.appendChild(aiButton)

  // ————————————————— ⑦ 收尾 —————————————————

  const toolsEndInner = document.createElement('span')
  toolsEndInner.className = 'lark-doc-tools-end-inner'

  const searchButton = makeButton({ label: '查找', icon: 'search', popup: 'dialog', onClick: () => call('openSearchPanel') })
  const outlineButton = makeButton({ label: '目录', icon: 'outline', onClick: () => call('toggleOutlineOpen') })
  const widthSelect = createSelect({ ariaLabel: '页面宽度', onChange: (value) => call('setWidthMode', value) })

  // 阅读 / 全屏 / 演示 三个是「切换类」按钮：标签随状态变，故在 update 里重写。
  const readingButton = makeButton({ label: '阅读模式', icon: 'reading', onClick: () => call('toggleReading') })
  const fullscreenButton = makeButton({ label: '全屏', icon: 'fullscreen', onClick: () => call('toggleFullscreen') })
  const slidesButton = makeButton({ label: '演示模式', icon: 'slides', onClick: () => call('toggleSlides') })
  const shortcutsButton = makeButton({ label: '快捷键帮助', icon: 'help-keyboard', popup: 'dialog', iconSize: 18, onClick: () => call('toggleHelpOpen') })

  toolsEndInner.appendChild(searchButton)
  toolsEndInner.appendChild(outlineButton)
  toolsEndInner.appendChild(widthSelect.el)
  toolsEndInner.appendChild(readingButton)
  toolsEndInner.appendChild(fullscreenButton)
  toolsEndInner.appendChild(slidesButton)
  toolsEndInner.appendChild(shortcutsButton)

  const moreButton = document.createElement('button')
  moreButton.type = 'button'
  moreButton.setAttribute('aria-label', '更多')
  moreButton.setAttribute('title', '更多工具')
  moreButton.setAttribute('aria-expanded', 'false')
  moreButton.appendChild(document.createTextNode('更多'))
  moreButton.appendChild(iconNode('chevronDown', 12, 'lark-doc-caret'))
  moreButton.addEventListener('mouseenter', () => call('openMoreMenuOnHover'))
  moreButton.addEventListener('mouseleave', () => call('scheduleMoreMenuClose'))
  moreButton.addEventListener('click', () => call('toggleMoreMenuGuarded'))

  const moreMenu = document.createElement('div')
  moreMenu.className = 'lark-doc-dropdown lark-doc-more-menu'
  moreMenu.setAttribute('role', 'menu')
  moreMenu.setAttribute('aria-label', '更多工具')
  moreMenu.addEventListener('mouseenter', () => call('cancelPopupHoverClose', 'more'))
  moreMenu.addEventListener('mouseleave', event => call('scheduleMoreMenuClose', event))
  const moreSections = document.createElement('div')
  moreSections.className = 'lark-doc-more-sections'
  moreMenu.appendChild(moreSections)
  const actionsTitle = document.createElement('div')
  actionsTitle.className = 'lark-doc-more-title'
  actionsTitle.textContent = '文档操作'

  groupEls.toolsEnd.appendChild(toolsEndInner)

  // ————————————————— 组装 —————————————————

  // 子节点的「有序增删」语义（`v-if`）由 `dom.js` 的 `syncChildren` 统一提供：
  // 已在正确位置的节点一律不动 —— 重新 `appendChild` 会在鼠标下补发 `mouseenter`，
  // 把刚被 Esc 关掉的「更多」弹层又打开（批次 2 踩过）。

  // 「更多」弹层内容：完全动态，按签名重建（它整段本来就在 `v-if` 里）。
  let moreSignature = ''

  function syncMoreSections(sections) {
    const signature = sections.map((section) => [
      section.id,
      section.items.map((item) => `${item.label}\u0002${item.icon || ''}\u0002${item.disabled ? 1 : 0}\u0002${item.checked}\u0002${item.radio}`).join('\u0001'),
    ].join('\u0003')).join('\u0004')
    if (signature === moreSignature) return
    moreSignature = signature
    moreSections.textContent = ''
    sections.forEach((section) => {
      const title = document.createElement('div')
      title.className = 'lark-doc-more-title'
      title.textContent = section.title
      moreSections.appendChild(title)
      section.items.forEach((item) => {
        const button = document.createElement('button')
        button.type = 'button'
        const role = item.radio ? 'menuitemradio' : typeof item.checked === 'boolean' ? 'menuitemcheckbox' : 'menuitem'
        button.setAttribute('role', role)
        if (role !== 'menuitem') button.setAttribute('aria-checked', String(!!item.checked))
        if (item.disabled) button.disabled = true
        if (item.checked) button.classList.add('lark-doc-more-active')
        button.addEventListener('mousedown', (event) => event.preventDefault())
        button.addEventListener('click', (event) => call('runMoreItem', item, event))
        const check = document.createElement('span')
        check.className = 'lark-doc-select-check'
        check.setAttribute('aria-hidden', 'true')
        if (item.checked) {
          check.classList.add('is-visible')
          check.appendChild(iconNode('check', 14, 'lark-doc-check-icon'))
          const checkText = document.createElement('span')
          checkText.className = 'sr-only'
          checkText.textContent = '✓'
          check.appendChild(checkText)
        }
        button.appendChild(check)
        if (item.icon) button.appendChild(iconNode(item.icon, 16, 'lark-doc-tool-icon'))
        button.appendChild(document.createTextNode(item.label))
        moreSections.appendChild(button)
      })
    })
  }

  /**
   * @param {object} state 见调用方 `toolbarUiMixin.buildToolbarState()`
   */
  function update(state) {
    const next = state || {}
    const enabled = next.groups || {}
    const disabled = !!next.readonly
    const collapsed = next.collapsed || []
    const textStyle = next.textStyle || {}
    const options = next.options || {}
    const features = next.features || {}
    const view = next.view || {}
    const active = next.active || {}
    const indent = next.indent || { level: 0, canIncrease: false }

    if (next.alignNames) alignNames = next.alignNames
    // 对齐按钮的文案由 alignNames 决定，换语言/换配置时要跟着变
    alignButtons.forEach((button, index) => {
      const label = `对齐${alignNames[ALIGN_ORDER[index]] || ALIGN_ORDER[index]}`
      setAttr(button, 'aria-label', label)
      setAttr(button, 'title', label)
    })

    syncChildren(el, GROUPS.map((group) => ({
      node: groupEls[group.id],
      on: !group.gated || enabled[group.id] !== false,
    })))
    // `v-show="!isGroupCollapsed(id)"` —— 折叠是「不占布局」而非「移出 DOM」。
    // ⚠️ `toolsEnd` 例外：模板里 v-show 挂在**内层 span** 上（见 ⑦），外层 div 不能隐藏，
    // 否则「更多」按钮跟着消失，被收纳的分组就再也打不开了。
    GROUPS.forEach((group) => {
      if (group.id === 'toolsEnd') return
      setVisible(groupEls[group.id], !collapsed.includes(group.id))
    })

    // ① 历史
    undoButton.disabled = disabled
    redoButton.disabled = disabled

    // ② 标题级别
    headingButton.disabled = disabled
    setAttr(headingButton, 'aria-expanded', next.heading && next.heading.open ? 'true' : 'false')
    const headingText = (next.heading && next.heading.label) || '正文'
    if (headingLabelNode.nodeValue !== headingText) headingLabelNode.nodeValue = headingText
    headingMenu.update(next.heading ? next.heading.level : null)
    if (next.heading && next.heading.open) applyStyle(headingMenu.el, next.heading.style)
    syncChildren(groupEls.headings, [
      { node: headingButton, on: true },
      { node: headingMenu.el, on: !!(next.heading && next.heading.open) },
    ])

    // ③ 行内格式
    const marks = next.marks || []
    syncMarks(marks)
    markButtons.forEach((button, index) => {
      const item = marks[index]
      if (!item) return
      button.disabled = disabled
      setAttr(button, 'aria-pressed', active[item.id] ? 'true' : 'false')
    })

    // ④ 文字样式
    linkButton.disabled = disabled || next.linkAllowed === false
    setAttr(linkButton, 'aria-pressed', active.link ? 'true' : 'false')
    fontSelect.update({ options: options.fontFamily, value: textStyle.fontFamily, disabled })
    sizeSelect.update({ options: options.fontSize, value: textStyle.fontSize, disabled })
    setAttr(colorLabel, 'aria-expanded', next.colorOpenFor === 'textColor' ? 'true' : 'false')
    if (colorLetter.style.color !== String(textStyle.textColor || '')) colorLetter.style.color = textStyle.textColor || ''
    const letterBackground = `linear-gradient(transparent 52%, ${textStyle.backgroundColor} 52%)`
    if (colorLetter.style.background !== letterBackground) colorLetter.style.background = letterBackground
    textColorInput.disabled = disabled
    backgroundInput.disabled = disabled
    // 原生 input 的 `value` 是**属性**语义：只在值真的变了才写，否则会把用户正在拖的
    // 系统取色器打断（每次 update 都写一遍 = 取色器抖动）。
    if (textStyle.textColor) {
      const textColor = String(textStyle.textColor).toLowerCase()
      if (textColorInput.value.toLowerCase() !== textColor) textColorInput.value = textStyle.textColor
    }
    if (textStyle.backgroundColor) {
      const backgroundColor = String(textStyle.backgroundColor).toLowerCase()
      if (backgroundInput.value.toLowerCase() !== backgroundColor) backgroundInput.value = textStyle.backgroundColor
    }

    // ⑤ 段落样式
    lineHeightSelect.update({ options: options.lineHeight, value: textStyle.lineHeight, disabled })
    alignButtons.forEach((button) => { button.disabled = disabled })
    indentDecButton.disabled = disabled || indent.level <= 0
    setAttr(indentDecButton, 'title', indent.level <= 0 ? '已在最外层' : '减少缩进')
    indentIncButton.disabled = disabled || !indent.canIncrease
    setAttr(indentIncButton, 'title', indent.canIncrease ? '增加缩进' : '当前内容块已达最大缩进层级')
    clearButton.disabled = disabled

    // ⑥ 插入 / 表格 / AI
    syncChildren(groupEls.insert, [
      { node: insertButton, on: features.insert !== false },
      { node: tableButton, on: features.tables !== false },
      { node: diagramButton, on: features.diagram === true },
      { node: aiButton, on: features.ai !== false },
      { node: diagramMenuHost, on: true },
    ])
    const tableLabel = active.table ? '表格工具' : '插入表格'
    setAttr(tableButton, 'aria-label', tableLabel)
    insertButton.disabled = disabled
    tableButton.disabled = disabled
    diagramButton.disabled = disabled
    aiButton.disabled = disabled
    setAttr(diagramButton, 'aria-expanded', next.diagram && next.diagram.open ? 'true' : 'false')
    setAttr(tableButton, 'aria-expanded', next.table && next.table.open ? 'true' : 'false')
    diagramMenu.update(next.diagram || { open: false })

    // ⑦ 收尾
    setVisible(toolsEndInner, !collapsed.includes('toolsEnd'))
    syncChildren(toolsEndInner, [
      { node: searchButton, on: features.search !== false },
      { node: outlineButton, on: features.outline !== false },
      { node: widthSelect.el, on: features.viewModes !== false },
      // 「阅读模式」还要 `modes.allow` 含 read —— 配置摘掉这一项后按钮点了也不会切。
      { node: readingButton, on: features.viewModes !== false && features.read !== false },
      { node: fullscreenButton, on: features.viewModes !== false },
      { node: slidesButton, on: features.viewModes !== false },
      { node: shortcutsButton, on: features.shortcuts !== false },
      // `v-if="!headerVisible && $slots['header-actions']"` —— 有没有插槽由调用方算好传进来
    ])

    setAttr(outlineButton, 'aria-expanded', view.outlineOpen ? 'true' : 'false')
    widthSelect.update({ options: options.widthMode, value: next.widthMode })

    const readingLabel = view.reading ? '退出阅读' : '阅读模式'
    setAttr(readingButton, 'aria-label', readingLabel)
    setAttr(readingButton, 'title', readingLabel)
    setAttr(readingButton, 'aria-pressed', view.reading ? 'true' : 'false')

    const fullscreenLabel = view.fullscreen ? '退出全屏' : '全屏'
    setAttr(fullscreenButton, 'aria-label', fullscreenLabel)
    setAttr(fullscreenButton, 'title', fullscreenLabel)
    setAttr(fullscreenButton, 'aria-pressed', view.fullscreen ? 'true' : 'false')

    const slidesLabel = view.slides ? '退出演示' : '演示模式'
    setAttr(slidesButton, 'aria-label', slidesLabel)
    setAttr(slidesButton, 'title', slidesLabel)
    setAttr(slidesButton, 'aria-pressed', view.slides ? 'true' : 'false')

    const more = next.more || {}
    el.classList.toggle('has-open-dropdown', !!(more.open || next.heading?.open || next.diagram?.open || next.table?.open))
    setAttr(moreButton, 'aria-expanded', more.open ? 'true' : 'false')
    if (moreMenu.isConnected && !more.open) moreMenu.dispatchEvent(new Event('close'))
    const filesTarget = next.filesInline ? groupEls.toolsEnd : more.files ? (more.open ? moreMenu : actionsPark) : null
    let focusedFileAction
    if (fileActions && filesTarget && fileActions.el.parentNode !== filesTarget) {
      const active = el.ownerDocument.activeElement
      if (fileActions.el.contains(active)) focusedFileAction = active
      fileActions.close()
      // 行内组由 syncChildren 插入到「更多」之前，避免先追加到尾端再移动。
      if (filesTarget !== groupEls.toolsEnd) filesTarget.appendChild(fileActions.el)
    }
    if (more.open) {
      const sections = more.sections || []
      syncMoreSections(sections)
      const grouped = sections.length > 0 && (more.headerActions || more.files)
      moreMenu.classList.toggle('has-document-actions', !!grouped)
      if (grouped && !actionsTitle.parentNode) moreSections.after(actionsTitle)
      if (!grouped) actionsTitle.remove()
      if (more.headerActions && actionsHost && actionsHost.parentNode !== moreMenu) moreMenu.appendChild(actionsHost)
    }
    // 先挂载以便测量，拿到锚点坐标后才展示，避免首帧出现在默认位置。
    applyStyle(moreMenu, more.style)
    moreMenu.style.visibility = more.style?.top ? '' : 'hidden'
    syncChildren(groupEls.toolsEnd, [
      { node: toolsEndInner, on: true },
      { node: fileActions?.el, on: !!next.filesInline },
      { node: moreButton, on: !!more.visible },
      { node: moreMenu, on: !!more.open },
    ])
    if (focusedFileAction) (filesTarget === actionsPark ? moreButton : focusedFileAction).focus({ preventScroll: true })
    syncTooltip()
  }

  GROUPS.forEach((group) => el.appendChild(groupEls[group.id]))
  const tooltip = createLazyView(() => import('./tooltip'), 'createTooltipLayer', { host: el })
  let tooltipAnchor = null
  const syncTooltip = () => tooltip.update({ open: !!tooltipAnchor, anchor: tooltipAnchor })
  /**
   * 「带下拉箭头的真下拉」判据 —— 只看结构，不看文案。
   *
   * caret 统一是 `chevronDown` 12px，类名分两族：`lark-doc-caret`（makeButton 的
   * `spec.caret`、正文块、颜色、插入表格、图表、更多）与 `lark-doc-select-caret`
   * （createSelect 的触发器），所以按 `[class*="caret"]` 一次覆盖。
   *
   * 这里刻意**不把** `aria-haspopup` / `aria-expanded` 当判据：
   *   - 「插入」弹的是命令菜单但按钮上没有箭头 → 用户要求给 tips；
   *   - 「目录」「文档操作」只是折叠面板的 `aria-expanded`，也不是下拉；
   *   - 表格 / 图表 / 正文 / 颜色是真下拉，靠 caret 这条已经拦住；
   *   - `aria-haspopup="dialog"` 的查找 / AI / 快捷键是纯图标，弹窗里没有替代文案，必须给 tips。
   * 曾经还有一条「`textContent` 含中文就跳过」，它把「插入」「图表」这类有中文标签的
   * 普通按钮一并排除了 —— 而前面已经把 `title` 摘走，结果是既没自绘 tips 也没原生提示。
   */
  const hasPopupCaret = node => !!node.querySelector('[class*="caret"]')
  const tooltipTarget = event => {
    const node = event.target.closest?.('button, [role=combobox], input[type=color]')
    if (!node || !el.contains(node)) return null
    if (node.title) { node.dataset.tooltipTitle = node.title; node.removeAttribute('title') }
    if (node.getAttribute('role') === 'combobox' || hasPopupCaret(node) || node.closest('[role="menu"]')) return null
    return node
  }
  const enterTip = event => { const node = tooltipTarget(event); if (!node || !node.contains(event.relatedTarget)) { tooltipAnchor = node; syncTooltip() } }
  const leaveTip = event => { const node = tooltipTarget(event); if (node && node === tooltipAnchor && !node.contains(event.relatedTarget)) { tooltipAnchor = null; syncTooltip() } }
  const hideTip = () => { if (tooltipAnchor) { tooltipAnchor = null; syncTooltip() } }
  const tooltipEvents = [['mouseover', enterTip], ['focusin', enterTip], ['mouseout', leaveTip], ['focusout', leaveTip], ['mousedown', hideTip]]
  tooltipEvents.forEach(([name, handler]) => el.addEventListener(name, handler))
  const tooltipWindow = el.ownerDocument.defaultView
  tooltipWindow.addEventListener('scroll', hideTip, true)
  tooltipWindow.addEventListener('resize', hideTip)
  el.ownerDocument.addEventListener('keydown', hideTip, true)

  return {
    el,
    update,
    destroy() {
      moreMenu.dispatchEvent(new Event('close'))
      tooltipEvents.forEach(([name, handler]) => el.removeEventListener(name, handler))
      tooltipWindow.removeEventListener('scroll', hideTip, true)
      tooltipWindow.removeEventListener('resize', hideTip)
      el.ownerDocument.removeEventListener('keydown', hideTip, true)
      tooltipAnchor = null; tooltip.destroy(); diagramMenu.destroy()
      // 插槽宿主是 Vue 的资产：交还调用方，不能跟着工具栏一起被丢掉
      if (actionsHost?.parentNode === moreMenu) moreMenu.removeChild(actionsHost)
      if (el.parentNode) el.parentNode.removeChild(el)
    },
  }
}
