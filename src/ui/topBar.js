import { replaceChildren } from '../utils/replaceChildren'
/**
 * 顶部标题栏 —— 原生 DOM 版（`src/ui/` 积木 · 阶段 5 批次 2）。
 *
 * 与 `editor/TopBar.vue` 是同一个界面的两套渲染（并存期结束后 SFC 删除）。
 * 逐字段复刻三段结构：
 *
 *   ① `div.lark-doc-brand[aria-label="文档"]` —— 文本 `'✦ '` + `<span>文档</span>`
 *   ② `div.lark-doc-title-wrap` —— `input[aria-label="文档标题"]` + `span.lark-doc-title-sub`
 *   ③ `div.lark-doc-header-actions` —— 共享下拉 `span.lark-doc-select.lark-doc-mode-select` + 插槽宿主
 *
 * 三条规矩同 `toolbar.js`。这里额外两条：
 *
 * - **整行是 `v-if`**：`layout.headerVisible === false` 时 `<header>` 必须真的不在
 *   DOM 里（断言量顶栏隐藏时的安全线是 51 而非 64，多留一个空 header 就会改变
 *   `bubbleSafeTop()` 之外的每一处布局）。
 * - **模式切换走共享下拉原语**（`ui/select.js`，与工具栏「字号」同一套交互与 UI）：
 *   hover 即开 / 移开 150ms 关 / 键盘 ↑↓ Enter Esc / 外部点击关 / 下方放不下翻转，
 *   弹层 `position: fixed`（`.lark-doc-header-actions` 是 `overflow-x: auto`，absolute
 *   会被裁掉）。所以本模块**不再自己管开合与坐标**，只把选项表推给 select；
 *   容器宽度靠 `menuMinWidth`（210，飞书实测 421 device @2x）撑，贴右边界时由 select 自己夹取。
 *   旧的手搓按钮 / 菜单（`toggleModeMenu(anchor)` + `modeMenuPos`）已删除 ——
 *   别把「自己算 fixed 坐标」那套再加回来，那正是两套下拉观感不一致的根源。
 *
 * `header-actions` 是 Vue 插槽，原生层接不住：调用方把 Vue 持有的宿主节点
 * （`actionsHost`）传进来，本模块把它 append 在 mode-switch **之后**（两者并存，
 * 历史上有一次「用 slot 替换掉 mode-switch」的改法让宿主控件全消失）。
 */

import { createTooltip } from './tooltip'
import { createSelect } from './select'
import { lockPageScroll, mountNode, setAttr, setText } from './dom'
import { iconNode, setIcon } from './icon'
import { createScrollNavigator } from './scrollNavigator'
import { createTopBarMenus } from './topBarMenus'
import { createTopBarVersion } from './topBarVersion'
import { createTopBarTranslation } from './topBarTranslation'
import { createDesktopHeaderDetails } from './desktopHeaderDetails'
import { TOPBAR_MORE_CAPABILITY } from '../components/lark-doc/editor/constants'
import { MODE_ICONS, MODE_MENU_MIN_WIDTH } from '../components/lark-doc/editor/docModes'
import { createLazyView } from './lazy'
import { createRecentVisits } from './recentVisits'
import { workspaceSearchHistory } from './workspaceSearchHistory'

/** 缺省副标题（`effectiveReadonly` 为假时的文案）。 */
const SUB_EDITABLE = '单人编辑'
const SUB_READONLY = '阅读中'

const DEFAULT_TITLE_PLACEHOLDER = '未命名文档'
const activeMoreMenus = new WeakMap()

/**
 * @param {object} options
 * @param {HTMLElement} options.host 插入到哪个元素里（`.lark-doc` 的 `<section>`）
 * @param {HTMLElement} [options.anchor] 插在它前面；不给则 append 到末尾
 * @param {object} [options.handlers] 回调表
 * @param {((id: string) => void)|null} [options.handlers.updateTitle] 入参是输入框的 `value`
 * @param {((id: string) => void)|null} [options.handlers.setMode] 下拉里选中某个模式
 * @param {HTMLElement|null} [options.actionsHost] Vue 持有的 `header-actions` 宿主节点
 * @param {HTMLElement|null} [options.paperHost] Native mobile document-title host
 * @returns {{ el: HTMLElement, update(state: object): void, destroy(): void }}
 */
export function createTopBar(options = {}) {
  const handlers = options.handlers || {}
  const host = options.host || null
  const scrollNavigator = host ? createScrollNavigator({ host: options.overlayHost || host }) : null
  // 插入位置：`anchor` 为真时插在它**前面**（模板里的空 div 只是挂载点），
  // 不套一层包裹 div —— 包裹会把 sticky 的包含块压成顶栏自身高度，滚动时就不再吸附。
  const anchor = options.anchor || null
  const actionsHost = options.actionsHost || null
  const paperTitle = document.createElement('h1')
  paperTitle.className = 'lark-doc-mobile-document-title'
  // 翻译态「原文和译文」的英文标题行：独立节点，不进 `paperTitle`（标题编辑/搜索高亮只认中文节点）。
  const translationTitleEn = document.createElement('div')
  translationTitleEn.className = 'lark-doc-translation-title-en'
  translationTitleEn.hidden = true
  const verification = document.createElement('details')
  verification.className = 'lark-doc-translation-check'
  const verificationLabel = document.createElement('summary')
  verificationLabel.textContent = '翻译校验助手'
  verification.append(verificationLabel, '0 处翻译可能不准确，建议人工校验。如修改原文，系统将自动重新翻译。', document.createElement('br'), '暂无可校验的翻译内容')
  // 正文大标题与顶栏 `titleInput` 同源：飞书里这行标题可以直接点进去改。
  // `plaintext-only` 与 docModes 的可编辑区判定同口径，粘贴只进纯文本。
  paperTitle.setAttribute('data-placeholder', DEFAULT_TITLE_PLACEHOLDER)
  paperTitle.setAttribute('role', 'textbox')
  paperTitle.setAttribute('aria-label', '文档标题')
  paperTitle.setAttribute('contenteditable', 'false')
  paperTitle.spellcheck = false
  paperTitle.addEventListener('beforeinput', (event) => {
    // 标题恒单行：回车不插换行（飞书按下回车是进正文，这里至少不能撑成两行）。
    if (event.inputType === 'insertParagraph' || event.inputType === 'insertLineBreak') event.preventDefault()
  })
  paperTitle.addEventListener('input', () => {
    let value = paperTitle.textContent
    const limit = latestState.titleLength
    if (typeof limit === 'number' && limit >= 0 && value.length > limit) {
      value = value.slice(0, limit)
      paperTitle.textContent = value
      const range = document.createRange(), selection = window.getSelection()
      range.selectNodeContents(paperTitle); range.collapse(false)
      selection.removeAllRanges(); selection.addRange(range)
    }
    call('updateTitle', value)
  })
  let titleSearch = { text: '', matches: [], index: -1 }
  let paintedTitleSearch = false
  const paperTitleFocused = () => paperTitle.getRootNode().activeElement === paperTitle
  function paintPaperTitle(title) {
    const { text, matches, index } = titleSearch
    const highlighted = text === title && matches.length > 0
    if (!highlighted) {
      if (paintedTitleSearch || paperTitle.textContent !== title) paperTitle.textContent = title
      paintedTitleSearch = false
      return
    }
    const parts = []
    let offset = 0
    matches.forEach(({ from, to }, at) => {
      parts.push(title.slice(offset, from))
      const hit = paperTitle.ownerDocument.createElement('span')
      hit.className = at === index ? 'lark-doc-search-hit lark-doc-search-active' : 'lark-doc-search-hit'
      hit.textContent = title.slice(from, to)
      parts.push(hit)
      offset = to
    })
    replaceChildren(paperTitle, ...parts, title.slice(offset))
    paintedTitleSearch = true
  }
  paperTitle.addEventListener('blur', () => paintPaperTitle(String(latestState.title ?? '')))
  const paperHeader = document.createElement('section'), paperHeading = document.createElement('div'), paperMeta = document.createElement('div')
  const paperMetaRow = document.createElement('div')
  paperHeader.className = 'lark-doc-mobile-document-header'; paperHeading.className = 'lark-doc-mobile-document-heading'; paperMeta.className = 'lark-doc-mobile-document-meta'
  paperMetaRow.className = 'lark-doc-paper-meta-row'
  paperMetaRow.appendChild(paperMeta)
  const documentOutline = document.createElement('button')
  const outlinePin = document.createElement('div'); outlinePin.className = 'lark-doc-document-outline-pin'
  documentOutline.type = 'button'; documentOutline.className = 'lark-doc-document-outline-trigger'
  documentOutline.setAttribute('aria-label', '文内目录'); documentOutline.setAttribute('aria-haspopup', 'dialog')
  documentOutline.appendChild(iconNode('outline', 18))
  documentOutline.addEventListener('click', () => {
    if (disposed || documentOutline.disabled || !documentOutline.isConnected) return
    const reopen = (outlineSource === 'float' || outlineDismissed) && latestState.outlineOpen
    releaseFloatOutline(); floatOutlineScope = null; outlineSource = 'paper'; outlineDismissed = false
    if (reopen) syncDocumentOutline(); else call('toggleOutline')
  })
  const outlinePopup = document.createElement('nav')
  outlinePopup.className = 'lark-doc-document-outline-popover'; outlinePopup.setAttribute('aria-label', '文内目录标题列表'); outlinePopup.setAttribute('role', 'dialog')
  let outlineSignature = '', outlineSource = 'paper', outlineDismissed = false, floatOutlineScope = null, floatOutlineActive = null, floatOutlineSignature = '', unlockFloatOutline = null
  const floatOutlineLayer = document.createElement('div'); floatOutlineLayer.className = 'lark-doc-float-outline-layer'
  const floatOutlineMask = document.createElement('button'); floatOutlineMask.type = 'button'; floatOutlineMask.className = 'lark-doc-float-outline-mask'; floatOutlineMask.setAttribute('aria-label', '关闭目录遮罩')
  const floatOutlineSheet = document.createElement('section'); floatOutlineSheet.className = 'lark-doc-float-outline-sheet'
  floatOutlineSheet.setAttribute('role', 'dialog'); floatOutlineSheet.setAttribute('aria-modal', 'true'); floatOutlineSheet.setAttribute('aria-label', '目录')
  const floatOutlineHead = document.createElement('header'), floatOutlineTitle = document.createElement('h2'), floatOutlineClose = document.createElement('button')
  floatOutlineTitle.textContent = '目录'; floatOutlineClose.type = 'button'; floatOutlineClose.textContent = '×'; floatOutlineClose.setAttribute('aria-label', '关闭目录')
  floatOutlineHead.append(floatOutlineClose, floatOutlineTitle)
  const floatOutlineList = document.createElement('nav'); floatOutlineList.className = 'lark-doc-float-outline-list'; floatOutlineList.setAttribute('aria-label', '目录标题列表')
  floatOutlineSheet.append(floatOutlineHead, floatOutlineList); floatOutlineLayer.append(floatOutlineMask, floatOutlineSheet)
  floatOutlineMask.addEventListener('click', event => { if (!floatOutlineLayer.isConnected) return; event.preventDefault(); event.stopPropagation(); dismissFloatOutline(true) })
  floatOutlineClose.addEventListener('click', () => { if (floatOutlineLayer.isConnected && floatOutlineCurrent()) dismissFloatOutline(true) })
  outlinePin.appendChild(documentOutline); paperHeading.append(outlinePin, paperTitle, translationTitleEn); paperHeader.append(paperHeading, paperMetaRow)
  // 顶栏分享按钮文字：手机与参考壳恒「分享」；桌面按权限态取「分享」或「分享只读链接」
  // （需求 05 §128：无管理权限时降级为只复制链接，而不是置灰）。
  const membersText = () => (window.innerWidth <= 760 || latestState.referenceMobileMenu === true)
    ? '分享' : (latestState.membersText || latestState.membersLabel || '分享只读链接')
  const syncMobileTitle = () => {
    const mobile = window.innerWidth <= 760
    const showBreadcrumbEntry = latestState.referenceMobileMenu || latestState.outlineVisible !== false
    if (!showBreadcrumbEntry) { outlineButton.remove(); breadcrumbArrow.remove() }
    if (mobile) {
      if (showBreadcrumbEntry && outlineButton.parentNode !== breadcrumb) breadcrumb.prepend(outlineButton, breadcrumbArrow)
      if (titleLine.parentNode !== breadcrumb) breadcrumb.appendChild(titleLine)
      if (breadcrumb.parentNode !== titleWrap) titleWrap.prepend(breadcrumb)
      if (modifiedLine.parentNode !== titleWrap) titleWrap.appendChild(modifiedLine)
    } else {
      if (showBreadcrumbEntry && outlineButton.parentNode !== el) el.insertBefore(outlineButton, brand)
      if (titleLine.parentNode !== titleWrap) titleWrap.prepend(titleLine)
      breadcrumb.remove(); modifiedLine.remove()
    }
    const shareLabel = membersText()
    setText(membersLabel, shareLabel)
    mountNode(membersButton, membersIcon, !mobile && latestState.compactHeader)
    if (membersIcon.parentNode === membersButton && membersButton.firstChild !== membersIcon) membersButton.prepend(membersIcon)
    if (options.paperHost && !latestState.versionPreview?.open && (mobile || latestState.compactHeader)) {
      const body = options.paperHost.querySelector('.lark-doc-editor-content')
      if (paperHeader.parentNode !== options.paperHost || paperHeader.nextSibling !== body) options.paperHost.insertBefore(paperHeader, body)
      options.paperHost.classList.toggle('has-mobile-title', mobile)
    } else { paperHeader.remove(); options.paperHost?.classList.remove('has-mobile-title') }
    syncDocumentOutline()
  }
  let translationHeader = null
  // 翻译态回调名 → `state.translationMode.actions` 的方法名（动作通道零改 nativeEditorHost）。
  const TRANSLATION_ACTION_CALLS = {
    translationInsertAll: 'insertAll',
    translationToggleLanguageMenu: 'toggleLanguageMenu',
    translationCloseLanguageMenu: 'closeLanguageMenu',
    translationSelectLanguage: 'selectLanguage',
    translationExit: 'close',
    translationOpenPreferences: 'openPreferences',
  }
  // 打开其它顶栏弹层时先把翻译语言下拉收掉（互斥）。
  const TRANSLATION_MENU_DISMISS_CALLS = new Set([
    'closeOtherTopbarPopups', 'toggleCreateMenu', 'toggleNotify', 'toggleTopbarMore',
    'toggleVersionIndicator', 'toggleSharePopover', 'toggleOutline', 'openSearch',
  ])
  const call = (name, ...args) => {
    if (disposed) return
    if (name === 'toggleTopbarMore') {
      moreDismissed = false
      allowMoreFocus = true
      moreTrigger = args[0]?.currentTarget || moreTrigger
    }
    if (translationHeader) {
      const actionName = TRANSLATION_ACTION_CALLS[name]
      if (actionName) {
        if (name === 'translationToggleLanguageMenu') handlers.closeOtherTopbarPopups?.('translation')
        const action = latestState.translationMode?.actions?.[actionName]
        if (typeof action === 'function') return action(...args)
      } else if (TRANSLATION_MENU_DISMISS_CALLS.has(name)) {
        translationHeader.closeMenu()
        const closeLanguageMenu = latestState.translationMode?.actions?.closeLanguageMenu
        if (typeof closeLanguageMenu === 'function') closeLanguageMenu()
      }
    }
    const fn = handlers[name]
    return typeof fn === 'function' ? fn(...args) : undefined
  }

  // ——————————————————— 根节点（v-if） ———————————————————
  const el = document.createElement('header')
  el.className = 'lark-doc-topbar'

  // ——————————————————— ① 品牌 ———————————————————
  const brand = document.createElement('div')
  brand.className = 'lark-doc-brand'
  brand.setAttribute('aria-label', '文档')
  // 模板里是 `✦ <span>文档</span>`：星号是裸文本节点，不能塞进 span。
  brand.appendChild(document.createTextNode('✦ '))
  const brandText = document.createElement('span')
  brandText.textContent = '文档'
  brand.appendChild(brandText)

  // ——————————————————— ② 标题 ———————————————————
  const titleWrap = document.createElement('div')
  titleWrap.className = 'lark-doc-title-wrap'
  const titleInput = document.createElement('input')
  let renameHint = false
  const renameTip = createTooltip({ host: host || el })
  for (const node of [paperTitle, titleInput]) {
    renameTip.bind(node, () => renameHint && document.activeElement !== node ? { title: '单击此处重命名' } : false)
    node.addEventListener('focus', renameTip.hide)
  }
  titleInput.setAttribute('aria-label', '文档标题')
  titleInput.setAttribute('placeholder', DEFAULT_TITLE_PLACEHOLDER)
  titleInput.addEventListener('input', (event) => call('updateTitle', event.target.value))
  function bindTitleCommit(field, read) {
    let edit
    field.addEventListener('focus', () => { edit = { title: read(), revision: call('titleMetadataRevision'), dirty: false } })
    field.addEventListener('input', () => { if (edit) edit.dirty = true })
    field.addEventListener('blur', () => {
      const previous = edit
      edit = undefined
      const title = read()
      if (previous?.dirty && title !== previous.title) call('commitTitle', { title, expectedMetadataRevision: previous.revision })
    })
  }
  bindTitleCommit(paperTitle, () => paperTitle.textContent)
  bindTitleCommit(titleInput, () => titleInput.value)
  const titleSub = document.createElement('span')
  titleSub.className = 'lark-doc-title-sub'
  titleSub.textContent = SUB_EDITABLE
  const titleLine = document.createElement('div')
  titleLine.className = 'lark-doc-title-line'
  const titlePin = document.createElement('button')
  titlePin.type = 'button'
  titlePin.className = 'lark-doc-title-pin'
  const pinTip = createTooltip({ host: host || el, delay: 500, placement: 'bottom' })
  let pinHint = ''
  pinTip.bind(titlePin, () => ({ title: pinHint }), () => !!pinHint)
  const pinOutline = iconNode('menu-pin', 14)
  const pinSolid = iconNode('pin-solid', 14)
  titlePin.append(pinOutline, pinSolid)
  titlePin.addEventListener('click', event => {
    const pin = latestState.titlePin
    if (disposed || !titlePin.isConnected || !pin || pin.disabled || latestState.topbarMoreBusy) return
    call('toggleTitlePin', pin.preferenceIntent, event)
  })
  const templateBadge = document.createElement('span')
  templateBadge.className = 'lark-doc-template-badge'
  templateBadge.textContent = '模板'
  const templateBanner = document.createElement('div')
  templateBanner.className = 'lark-doc-template-banner'
  const templateBannerText = document.createElement('div')
  templateBannerText.className = 'lark-doc-template-banner-text'
  const templateDescription = document.createElement('span')
  const templateAuthor = document.createElement('span')
  templateAuthor.className = 'lark-doc-template-author'
  const templateBefore = document.createTextNode(''), templateAfter = document.createTextNode('')
  templateDescription.append(templateBefore, templateAuthor, templateAfter)
  templateBannerText.append(iconNode('menu-template', 16), templateDescription)
  const templateActions = document.createElement('div')
  templateActions.className = 'lark-doc-template-actions'
  const useTemplate = document.createElement('button')
  useTemplate.type = 'button'
  const openTemplateResult = document.createElement('a')
  openTemplateResult.target = '_blank'
  openTemplateResult.rel = 'noopener noreferrer'
  openTemplateResult.textContent = '打开新文档'
  templateActions.append(useTemplate)
  templateBanner.append(templateBannerText, templateActions)
  useTemplate.addEventListener('click', () => {
    if (!disposed && useTemplate.isConnected && !useTemplate.disabled && latestState.templateBanner) {
      call('useDocumentTemplate', latestState.templateBanner)
    }
  })
  titleLine.appendChild(titleInput)
  titleWrap.append(titleLine, titleSub)

  // ——————————————————— ③ 右侧动作区 ———————————————————
  const headerActions = document.createElement('div')
  headerActions.className = 'lark-doc-header-actions'

  // 模式切换 = 共享下拉原语（与工具栏「字号」同一套交互 / 同一套弹层 UI）。
  // 只传口径：`className` 给宿主换皮、`menuMinWidth` 让三项标题+副标题一行放得下、
  // `icon` 由 update 推（编辑/修订/阅读三枚图标不同）。开合 / 定位 / Esc 全在 select 里。
  const modeSelect = createSelect({
    ariaLabel: '文档模式',
    className: 'lark-doc-mode-select',
    menuMinWidth: MODE_MENU_MIN_WIDTH,
    menuClassName: 'lark-doc-mode-menu',
    caret: 'mode-caret',
    checkIcon: 'mode-check',
    checkSize: 16,
    menuHost: () => window.innerWidth > 760 ? options.overlayHost : null,
    onOpen: () => call('closeOtherTopbarPopups', 'mode'),
    onChange: (id) => call('setMode', id),
  })
  // 触发按钮本体：`update()` 只负责往里推选项，`aria-haspopup` 这类语义按「能否切换」摘挂，
  // 所以在这里留一个引用（select 的第一个子节点恒为 trigger）。
  const modeTrigger = modeSelect.el.firstElementChild

  function actionButton(className, label, icon, popup, handler, size = 16) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = className
    button.setAttribute('aria-label', label)
    if (popup) button.setAttribute('aria-haspopup', popup)
    button.appendChild(iconNode(icon, size))
    if (handler) button.addEventListener('click', event => call(handler, event))
    return button
  }
  const createButton = actionButton('lark-doc-create-btn', '新建', 'plus', 'menu', 'toggleCreateMenu')
  const searchButton = actionButton('lark-doc-topbar-search', '查找', 'search', 'dialog', null, 18)
  let searchRequest = null, visitedContext = null, lastVisit = null
  const searchHost = options.overlayHost || host || el
  const searchUi = createLazyView(() => import('./workspaceSearch'), 'createWorkspaceSearch', {
    host: searchHost, trigger: searchButton, directory: () => call('libraryDirectory'),
    openDocument: (id, options) => call('openLibraryDocument', id, options), onClose: closeWorkspaceSearch,
  }, { onError() { closeWorkspaceSearch(); call('showPopupLoadError', '搜索'); searchButton.focus() } })
  function closeWorkspaceSearch() {
    searchRequest = null; searchUi.update({ open: false }); searchButton.setAttribute('aria-expanded', 'false')
  }
  function workspaceSearchScope() {
    if (disposed || !latestState.searchEnabled || !latestState.libraryEnabled || latestState.headerVisible === false) return null
    const scope = call('libraryScope')
    return scope?.current() ? scope : null
  }
  function canOpenWorkspaceSearch() { return !!workspaceSearchScope() }
  function openWorkspaceSearch(advanced = false, opener = searchButton, query = '') {
    const scope = workspaceSearchScope()
    if (!scope) return false
    recentVisits.close()
    call('closeOtherTopbarPopups', 'search')
    searchRequest = { open: true, scope, opener, advanced, query: String(query || '') }
    searchButton.setAttribute('aria-expanded', 'true'); searchUi.update(searchRequest)
    return true
  }
  searchButton.addEventListener('click', event => {
    if (!openWorkspaceSearch()) call('openSearch', event)
  })
  // 铃铛 18px：飞书顶栏这枚图标的字形实测 12×13.5 CSS，比同排的 16px 图标大一号。
  const notifyButton = actionButton('lark-doc-notify-btn', '当前文档通知', 'bell', 'dialog', 'toggleNotify', 18)
  const notifyTip = createTooltip({ host: host || el, placement: 'bottom', variant: 'notification' })
  const canHintNotify = () => latestState.compactHeader && window.innerWidth > 760 && !notifyButton.disabled &&
    !latestState.notifyOpen && !!notifyButton.closest('.lark-doc[data-theme-preset="feishu"]')
  notifyTip.bind(notifyButton, () => ({ title: '当前文档通知' }), canHintNotify)
  const notifyDot = document.createElement('span')
  notifyDot.className = 'lark-doc-notify-dot'
  const moreButton = actionButton('lark-doc-more-btn', '更多', 'more', 'menu', 'toggleTopbarMore')
  const backToSourceButton = actionButton('lark-doc-version-preview-back', '回到源文档', 'version-preview-exit', null, 'exitVersionPreview', 14)
  backToSourceButton.appendChild(document.createTextNode('回到源文档'))
  // 模式切换是标题栏动作区的第一项；宿主动作紧随其后，创建/通知/更多再按
  // 飞书文档的常用操作顺序排列。这样宿主按钮不会被新增原生入口挤到模式之后。
  headerActions.append(modeSelect.el, createButton, notifyButton, moreButton)

  // Mobile keeps a single header row. Reuse the actual action nodes in an
  // overflow popover, so modes, host actions and notification state stay live.
  let mobileOpen = false, mobileRelease = null, disposed = false
  const homeButton = actionButton('lark-doc-mobile-home', '我的文档库', 'mobile-home', null, 'openHome', 16)
  const recentVisits = createRecentVisits({
    host: searchHost, trigger: homeButton, scope: workspaceSearchScope,
    directory: () => call('libraryDirectory'), openDocument: (id, opts) => call('openLibraryDocument', id, opts),
    more: () => openWorkspaceSearch(true, homeButton),
  })
  const versionHeader = createTopBarVersion({
    el, host: host || el, overlayHost: options.overlayHost || host || el, call, actionButton,
    headerActions, searchButton, moreButton, homeButton,
  })
  let latestState = {}, moreTrigger = null, moreDismissed = false, allowMoreFocus = true
  translationHeader = createTopBarTranslation({
    el, host: host || el, overlayHost: options.overlayHost || host || el, call, actionButton,
    headerActions, searchButton, moreButton,
  })
  const outlineButton = actionButton('lark-doc-mobile-outline', '文档库', 'more', 'dialog', null, 20)
  outlineButton.addEventListener('click', () => { if (!outlineButton.disabled) { if (latestState.referenceMobileMenu) void openLibrary(); else call('toggleOutline') } })
  const headingButton = actionButton('lark-doc-mobile-heading-action', '文档大纲', 'outline', 'dialog', 'toggleOutline')
  const phoneOutline = () => window.innerWidth <= 760 && window.matchMedia?.('(max-width: 760px) and (pointer: coarse)').matches === true
  function floatOutlineCurrent() {
    const scope = floatOutlineScope
    return !disposed && !!scope && phoneOutline() && latestState.headerVisible !== false && latestState.outlineVisible !== false && !latestState.outlinePending
      && scope.context === latestState.mobileContextKey && scope.content === latestState.documentContent
      && scope.authority === latestState.mobileAuthority && scope.handler === latestState.mobileHostHandler
  }
  function releaseFloatOutline() {
    floatOutlineLayer.remove(); floatOutlineSignature = ''
    unlockFloatOutline?.(); unlockFloatOutline = null
  }
  function dismissFloatOutline(notify = true, focus = true) {
    const current = floatOutlineCurrent()
    releaseFloatOutline(); floatOutlineScope = null; outlineSource = 'paper'; outlineDismissed = true
    if (notify && current && latestState.outlineOpen) call('toggleOutline')
    if (focus && current) scrollNavigator?.focus()
  }
  function openFloatOutline(pos) {
    if (disposed || !phoneOutline() || latestState.outlineVisible === false || latestState.headerVisible === false || latestState.outlinePending) return
    outlineSource = 'float'; outlineDismissed = false; floatOutlineActive = pos
    floatOutlineScope = { context: latestState.mobileContextKey, content: latestState.documentContent, authority: latestState.mobileAuthority, handler: latestState.mobileHostHandler }
    if (!latestState.outlineOpen) call('toggleOutline'); else syncDocumentOutline()
  }
  function syncFloatOutline() {
    const items = latestState.outlineItems || [], scope = floatOutlineScope
    const active = items.some(item => item.pos === floatOutlineActive) ? floatOutlineActive : latestState.activeHeading
    const signature = JSON.stringify([scope.context, active, items.map(item => [item.pos, item.level, item.text])])
    if (signature !== floatOutlineSignature) {
      floatOutlineSignature = signature; replaceChildren(floatOutlineList)
      for (const item of items) {
        const row = document.createElement('button'); row.type = 'button'; row.textContent = item.text || '无标题'; row.dataset.headingPos = String(item.pos)
        row.style.paddingLeft = `${20 + Math.max(0, item.level - 1) * 14}px`
        row.classList.toggle('is-active', item.pos === active); setAttr(row, 'aria-current', item.pos === active ? 'location' : null)
        row.addEventListener('click', () => {
          if (!row.isConnected || scope !== floatOutlineScope || !floatOutlineCurrent()) return
          const navigate = latestState.onOutlineHeading
          dismissFloatOutline(true); navigate?.(item.pos)
        })
        floatOutlineList.appendChild(row)
      }
      if (!items.length) { const empty = document.createElement('p'); empty.textContent = '暂无标题'; floatOutlineList.appendChild(empty) }
    }
    const opening = !floatOutlineLayer.isConnected
    const overlay = options.overlayHost || host
    if (overlay && floatOutlineLayer.parentNode !== overlay) overlay.appendChild(floatOutlineLayer)
    if (!unlockFloatOutline) {
      const targets = [floatOutlineLayer.ownerDocument.body, latestState.documentContent?.closest('.lark-doc-main')].filter(Boolean)
      const release = [...new Set(targets)].map(lockPageScroll)
      unlockFloatOutline = () => release.reverse().forEach(unlock => unlock())
    }
    if (opening) floatOutlineClose.focus({ preventScroll: true })
  }
  function syncDocumentOutline() {
    if (latestState.outlineVisible === false) {
      dismissFloatOutline(false, false)
      outlineDismissed = false
      outlinePin.remove()
      outlinePopup.remove()
      outlineSignature = ''
      return
    }
    if (outlineSource === 'float' && latestState.outlineOpen && floatOutlineCurrent()) {
      setAttr(documentOutline, 'aria-expanded', 'false')
      if (outlinePin.parentNode !== paperHeading) paperHeading.prepend(outlinePin)
      outlinePopup.remove(); outlineSignature = ''; syncFloatOutline(); return
    }
    releaseFloatOutline()
    if (!latestState.outlineOpen) { outlineSource = 'paper'; floatOutlineScope = null; outlineDismissed = false }
    const open = !disposed && window.innerWidth <= 760 && !outlineDismissed && paperHeader.isConnected && latestState.outlineOpen
    setAttr(documentOutline, 'aria-expanded', String(!!open))
    if (!open) { if (outlinePin.parentNode !== paperHeading) paperHeading.prepend(outlinePin); outlinePopup.remove(); outlineSignature = ''; return }
    const items = latestState.outlineItems || []
    const signature = `${latestState.mobileContextKey}|${latestState.title}|${latestState.outlinePending}|${latestState.activeHeading}|${items.map(item => `${item.pos}:${item.level}:${item.text}`).join('|')}`
    if (signature !== outlineSignature) {
      outlineSignature = signature; replaceChildren(outlinePopup, outlinePin)
      const context = latestState.mobileContextKey
      const choose = (button, pos) => {
        if (disposed || !outlinePopup.isConnected || !button.isConnected || context !== latestState.mobileContextKey || latestState.outlinePending) return
        const action = pos === null ? latestState.onOutlineStart : latestState.onOutlineHeading
        call('toggleOutline'); action?.(pos)
      }
      const root = document.createElement('button')
      root.type = 'button'; root.className = 'lark-doc-document-outline-root'; root.textContent = latestState.title || DEFAULT_TITLE_PLACEHOLDER
      root.disabled = !!latestState.outlinePending
      root.addEventListener('click', () => choose(root, null)); outlinePopup.appendChild(root)
      for (const item of items) {
        const row = document.createElement('button')
        row.type = 'button'; row.textContent = item.text || '无标题'; row.dataset.headingPos = String(item.pos)
        row.style.paddingLeft = `${Math.max(0, item.level - 1) * 14 + 12}px`
        row.classList.toggle('is-active', item.pos === latestState.activeHeading)
        row.disabled = !!latestState.outlinePending
        row.addEventListener('click', () => choose(row, item.pos)); outlinePopup.appendChild(row)
      }
    }
    if (outlinePopup.parentNode !== paperHeader) paperHeader.appendChild(outlinePopup)
  }
  const ask = document.createElement('button')
  ask.type = 'button'
  ask.className = 'lark-doc-document-chat'
  ask.setAttribute('data-tooltip-none', '')
  const askIcon = iconNode('selection-ask-doubao', 18)
  const askCount = document.createElement('span')
  askCount.className = 'lark-doc-document-chat-count'
  ask.append(askIcon, '问问豆包')
  ask.onclick = () => { if (ask.isConnected) latestState.openDocumentChat?.() }
  const avatarButton = actionButton('lark-doc-mobile-avatar', '未登录', '', null)
  let accountMenu, editDialog
  const editRequests = new Map()
  const pendingLanguages = new Set()
  const requestKey = () => JSON.stringify([latestState.tenantId, latestState.currentDocumentId, latestState.currentUser?.id])
  function refreshLanguages() {
    if (!accountMenu) return
    const disabled = pendingLanguages.has(requestKey()) || !latestState.headerAction?.('set-language')
    for (const row of accountMenu.querySelectorAll('[data-language]')) {
      row.setAttribute('aria-pressed', String(row.dataset.language === latestState.mobileHostHandler?.language))
      row.disabled = disabled
    }
  }
  function closeAccount(focus = false) {
    if (!accountMenu) return
    accountMenu.remove()
    accountMenu = null
    avatarButton.setAttribute('aria-expanded', 'false')
    document.removeEventListener('pointerdown', outsideAccount, true)
    document.removeEventListener('focusin', outsideAccount, true)
    if (focus) avatarButton.focus()
  }
  function outsideAccount(event) {
    const path = event.composedPath()
    if (!path.includes(avatarButton) && !path.includes(accountMenu)) closeAccount()
  }
  avatarButton.onclick = event => {
    if (!avatarButton.classList.contains('has-account')) return call('openProfile', event)
    if (accountMenu) return closeAccount(true)
    const menu = accountMenu = document.createElement('div')
    menu.className = 'lark-doc-account-menu'
    menu.setAttribute('role', 'dialog')
    menu.setAttribute('aria-label', '个人菜单')
    const theme = (el.closest('.lark-doc') || host)?._larkDocTheme
    const action = latestState.headerAction
    const main = document.createElement('div'), sub = document.createElement('div')
    menu.append(main, sub)
    const themes = { light: '浅色', dark: '深色', system: '跟随系统' }
    const currentTheme = () => {
      const current = theme?.getTheme?.()
      return current?.theme === 'host' ? current.resolved?.theme : current?.theme
    }
    const languageKey = requestKey()
    let target = main, submenuTrigger
    const add = (label, run, checked) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = label
      button.disabled = !run
      if (checked != null) button.setAttribute('aria-pressed', String(checked))
      button.onclick = async () => {
        if (menu !== accountMenu || !button.isConnected || !run || menu.hasAttribute('aria-busy')) return
        menu.querySelector('[role="status"]')?.remove()
        menu.setAttribute('aria-busy', 'true')
        let ok
        try {
          const result = run()
          ok = result?.then ? await result : result
        } catch { ok = false }
        menu.removeAttribute('aria-busy')
        if (menu !== accountMenu) return
        if (ok === true) closeAccount(true)
        else if (ok !== 'submenu' && (ok !== undefined || button.isConnected)) {
          let error = menu.querySelector('[role="status"]')
          if (!error) { error = document.createElement('span'); error.setAttribute('role', 'status'); main.append(error) }
          error.textContent = '操作未确认'
          if (button.dataset.language && button.isConnected && document.activeElement === submenuTrigger) button.focus()
        }
      }
      target.append(button)
      return button
    }
    function collapse(focus) {
      const previous = submenuTrigger
      previous?.setAttribute('aria-expanded', 'false')
      submenuTrigger = null
      sub.hidden = true
      replaceChildren(sub)
      if (focus) previous?.focus()
    }
    function render(page, focus = true, trigger) {
      if (trigger) {
        if (menu !== accountMenu || !trigger.isConnected) return
        if (trigger === submenuTrigger && !focus) return
        collapse(false)
        submenuTrigger = trigger
        trigger.setAttribute('aria-expanded', 'true')
      }
      target = page ? sub : main
      sub.hidden = !page
      replaceChildren(sub)
      if (!page) replaceChildren(main)
      if (page === 'appearance') {
        const current = currentTheme()
        for (const [value, label] of Object.entries(themes))
          add(label, theme?.setTheme && (() => { theme.setTheme(value); return true }), current === value)
      } else if (page === 'language') {
        const languages = { 'zh-CN': '简体中文', 'zh-HK': '繁體中文（中國香港）', 'zh-TW': '繁體中文（中國台灣）', en: 'English', ja: '日本語', id: 'Bahasa Indonesia', ms: 'Bahasa Melayu', de: 'Deutsch', es: 'Español', fr: 'Français', it: 'Italiano', 'pt-BR': 'Português (Brasil)', vi: 'Tiếng Việt', ru: 'Русский', th: 'ไทย', ko: '한국어' }
        for (const [language, label] of Object.entries(languages)) {
          const choose = async () => {
            const run = latestState.headerAction?.('set-language')
            if (!run || pendingLanguages.has(languageKey)) return false
            if (sub.contains(document.activeElement)) submenuTrigger.focus()
            pendingLanguages.add(languageKey)
            refreshLanguages()
            try { return await run({ language }) }
            finally {
              pendingLanguages.delete(languageKey)
              if (languageKey === requestKey()) refreshLanguages()
            }
          }
          add(label, choose).dataset.language = language
        }
        refreshLanguages()
      } else {
        const user = latestState.currentUser
        const profile = add(user.name, latestState.profileEnabled && (() => { closeAccount(); call('openProfile', event) }))
        profile.className = 'lark-doc-account-profile'
        for (const text of [user.organization, user.verified === true && '已认证']) {
          if (typeof text !== 'string' || !text.trim()) continue
          const detail = document.createElement('span')
          detail.textContent = text
          profile.append(detail)
        }
        for (const [label, key] of [['外观', 'appearance'], ['语言', 'language']]) {
          const button = add(label, () => { render(key, true, button); return 'submenu' })
          button.setAttribute('aria-haspopup', 'true')
          button.setAttribute('aria-expanded', 'false')
          const current = key === 'appearance' && themes[currentTheme()]
          if (current) {
            button.dataset.current = current
            button.setAttribute('aria-label', label + '，' + current)
          }
          button.onmouseenter = () => { if (!menu.hasAttribute('aria-busy')) render(key, false, button) }
        }
        for (const [key, name] of [['admin', '飞书管理后台'], ['settings', '设置'], ['help', '帮助中心'], ['logout', '退出登录']])
          add(name, action?.(key))
      }
      if (focus) (target.querySelector('[aria-pressed=true]:enabled') || target.querySelector('button:enabled'))?.focus()
    }
    menu.onkeydown = e => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Escape' || (e.key === 'ArrowRight' && submenuTrigger)) {
        if (submenuTrigger) collapse(true)
        else closeAccount(true)
      } else if (e.key === 'ArrowLeft' && e.target.hasAttribute('aria-haspopup')) {
        e.target.click()
      } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
        const rows = [...(sub.contains(e.target) ? sub : main).querySelectorAll('button:enabled')]
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 :
          (rows.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
        rows[next]?.focus()
      } else return
      e.preventDefault()
      e.stopPropagation()
    }
    avatarButton.setAttribute('aria-expanded', 'true')
    el.append(menu)
    document.addEventListener('pointerdown', outsideAccount, true)
    document.addEventListener('focusin', outsideAccount, true)
    render()
  }

  function closeEditRequest() {
    if (!editDialog) return
    editDialog.close?.()
    editDialog.remove()
    editDialog = null
  }
  const requestRecipient = state => JSON.stringify([state.requestOwnerId, state.requestOwner])
  function openEditRequest() {
    if (disposed || !latestState.requestEdit || window.innerWidth <= 760 || editDialog) return
    const dialog = editDialog = document.createElement('dialog')
    dialog.className = 'lark-doc-edit-request'
    dialog.setAttribute('aria-label', '申请权限')
    dialog.innerHTML = '<header><strong>申请权限</strong><button type="button" aria-label="关闭"></button></header><p></p><textarea aria-label="备注" placeholder="备注（选填）" maxlength="500"></textarea><div role="status"></div><footer><button type="button">取消</button><button type="button">申请</button></footer>'
    const [exit, cancel, send] = dialog.querySelectorAll('button')
    const note = dialog.querySelector('textarea'), status = dialog.querySelector('[role=status]')
    exit.append(iconNode('close', 20))
    dialog.querySelector('p').textContent = '你将向 ' + (latestState.requestOwner || '文档管理员') + ' 申请 编辑权限'
    const run = latestState.headerAction?.('request-edit')
    const key = requestKey(), editPending = editRequests.get(key)
    const recipient = requestRecipient(latestState)
    const previousRequest = '负责人已变更，请先确认此前申请的状态'
    status.textContent = editPending ? (editPending.recipient === recipient ? editPending.status : previousRequest)
      : (run ? '' : '当前未接入权限申请服务')
    note.disabled = !!editPending
    send.disabled = !run || !!editPending
    exit.onclick = cancel.onclick = dialog.oncancel = () => { closeEditRequest(); moreButton.focus() }
    send.onclick = async () => {
      if (!run || send.disabled || editRequests.has(key) || key !== requestKey() || editDialog !== dialog) return
      const request = { recipient, status: '申请中…' }
      editRequests.set(key, request)
      send.disabled = note.disabled = true
      status.textContent = request.status
      let result
      try { result = await run({ message: note.value.trim() }) } catch { /* 结果未知时不重发 */ }
      if (result === false) editRequests.delete(key)
      request.status = result === true ? '已提交申请' : result === false ? '申请失败，请重试' : '申请结果待确认，请勿重复提交'
      if (editDialog && key === requestKey()) {
        editDialog.querySelector('[role=status]').textContent = requestRecipient(latestState) === recipient
          ? request.status : editRequests.has(key) ? previousRequest : ''
        editDialog.querySelector('footer button:last-child').disabled = editRequests.has(key) || !latestState.headerAction?.('request-edit')
        editDialog.querySelector('textarea').disabled = editRequests.has(key)
      }
    }
    searchHost.append(dialog)
    if (dialog.showModal) dialog.showModal()
    else dialog.setAttribute('open', '')
    note.focus()
  }
  const avatarBadge = document.createElement('span')
  avatarBadge.className = 'lark-doc-mobile-avatar-badge'
  replaceChildren(avatarButton, avatarBadge)
  const membersButton = actionButton('lark-doc-mobile-members', '管理成员', 'share-globe', 'dialog', 'openMembers', 16)
  const membersIcon = membersButton.firstChild, membersLabel = document.createElement('span')
  const membersTip = document.createElement('span')
  membersTip.className = 'lark-doc-header-tip'
  membersTip.setAttribute('aria-hidden', 'true')
  membersButton.append(membersLabel, membersTip)
  const desktopDetails = createDesktopHeaderDetails({ el, paperHost: options.paperHost, titleInput, paperHeader, paperHeading, paperTitle, paperMetaRow, paperMeta, membersButton })
  const breadcrumb = document.createElement('div'), modifiedLine = document.createElement('span'), headerDivider = document.createElement('span')
  breadcrumb.className = 'lark-doc-mobile-breadcrumb'; modifiedLine.className = 'lark-doc-mobile-modified'; headerDivider.className = 'lark-doc-mobile-header-divider'
  const breadcrumbArrow = iconNode('chevron-right', 14, 'lark-doc-mobile-breadcrumb-arrow')
  headerDivider.setAttribute('aria-hidden', 'true')
  const mobileButton = document.createElement('button')
  mobileButton.type = 'button'
  mobileButton.className = 'lark-doc-mobile-actions-toggle'
  mobileButton.setAttribute('aria-label', '更多文档操作')
  mobileButton.setAttribute('aria-haspopup', 'menu')
  mobileButton.appendChild(iconNode('more', 26))
  const mobileBackdrop = document.createElement('div')
  mobileBackdrop.className = 'lark-doc-mobile-actions-backdrop'
  mobileBackdrop.setAttribute('aria-hidden', 'true')
  const mobileCancel = document.createElement('button')
  mobileCancel.type = 'button'
  mobileCancel.className = 'lark-doc-mobile-actions-cancel'
  mobileCancel.setAttribute('aria-label', '取消文档操作')
  mobileCancel.textContent = '取消'
  const focusableActions = () => [...headerActions.querySelectorAll('button, input, select, [tabindex="0"]')].filter(node => !node.disabled && node.getAttribute('aria-disabled') !== 'true' && !node.closest('[hidden]') && getComputedStyle(node).display !== 'none' && getComputedStyle(node).visibility !== 'hidden')
  function setMobileOpen(open, restoreFocus = false) {
    if (disposed && open) return
    if (!open && mobileOpen) {
      modeSelect.close()
      actionsHost?.dispatchEvent(new Event('lark-doc-actions-dismiss'))
    }
    mobileOpen = open
    const modal = open && window.innerWidth <= 760
    el.classList.toggle('is-mobile-actions-open', open)
    mobileButton.setAttribute('aria-expanded', String(open))
    headerActions.setAttribute('aria-label', '文档操作')
    headerActions.setAttribute('role', modal ? 'dialog' : 'group')
    setAttr(headerActions, 'aria-modal', modal ? 'true' : null)
    mountNode(el, mobileBackdrop, modal)
    mountNode(headerActions, mobileCancel, modal)
    if (modal && !mobileRelease) {
      const nodes = [el.ownerDocument.body, el.closest('.lark-doc')?.querySelector('.lark-doc-main')].filter(Boolean)
      const release = [...new Set(nodes)].map(lockPageScroll)
      mobileRelease = () => release.reverse().forEach(unlock => unlock())
    } else if (!modal && mobileRelease) { mobileRelease(); mobileRelease = null }
    if (modal) focusableActions()[0]?.focus()
    if (restoreFocus) mobileButton.focus()
  }
  const cancelMobile = () => setMobileOpen(false, true)
  const closeBackdrop = event => { event.preventDefault(); event.stopPropagation(); cancelMobile() }
  mobileCancel.addEventListener('click', cancelMobile)
  mobileBackdrop.addEventListener('click', closeBackdrop)
  setMobileOpen(false)
  const referenceLayer = document.createElement('section'), referenceMask = document.createElement('div'), referenceSheet = document.createElement('div'), referenceItems = document.createElement('div'), referenceStatus = document.createElement('p')
  referenceLayer.className = 'lark-doc-mobile-reference-menu'; referenceLayer.setAttribute('role', 'dialog'); referenceLayer.setAttribute('aria-modal', 'true'); referenceLayer.setAttribute('aria-label', '更多文档操作')
  referenceMask.className = 'lark-doc-mobile-reference-mask'; referenceSheet.className = 'lark-doc-mobile-reference-sheet'; referenceItems.className = 'lark-doc-mobile-reference-items'; referenceStatus.setAttribute('role', 'status')
  const referenceCancel = document.createElement('button'); referenceCancel.type = 'button'; referenceCancel.textContent = '取消'; referenceCancel.setAttribute('aria-label', '取消更多操作')
  let referenceRelease, referenceGeneration = 0, referenceBusy = null
  function setReferenceOpen(open, restore = false) {
    referenceGeneration++
    referenceBusy = null; referenceItems.querySelectorAll('button').forEach(button => { button.disabled = false })
    if (open && !disposed) {
      closeLibrary(); setMobileOpen(false); setText(referenceStatus, '')
      ;(options.overlayHost || host || el).append(referenceLayer)
      const locks = [...new Set([document.body, host?.querySelector('.lark-doc-main')].filter(Boolean))].map(lockPageScroll)
      referenceRelease?.(); referenceRelease = () => locks.reverse().forEach(fn => fn())
      mobileButton.setAttribute('aria-expanded', 'true'); referenceItems.querySelector('button')?.focus()
    } else { referenceLayer.remove(); referenceRelease?.(); referenceRelease = null; mobileButton.setAttribute('aria-expanded', String(mobileOpen)); if (restore) mobileButton.focus() }
  }
  [['open-in-app', '用飞书打开'], ['report', '举报']].forEach(([id, label]) => {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = label
    button.addEventListener('click', async () => {
      if (disposed || !referenceLayer.isConnected || referenceBusy !== null) return
      const ticket = ++referenceGeneration, owner = latestState.mobileHostHandler, context = latestState.mobileContextKey
      referenceBusy = ticket; setText(referenceStatus, '正在处理…'); referenceStatus.tabIndex = -1; referenceStatus.focus()
      referenceItems.querySelectorAll('button').forEach(item => { item.disabled = true })
      try {
        const result = await call('mobileHostAction', id)
        if (disposed || !referenceLayer.isConnected || ticket !== referenceGeneration || owner !== latestState.mobileHostHandler || context !== latestState.mobileContextKey) return
        if (result === true) setReferenceOpen(false, true)
        else setText(referenceStatus, typeof owner === 'function' ? '操作未完成，请重试。' : id === 'report' ? '宿主尚未接入举报服务。' : '宿主尚未配置飞书打开方式。')
      } catch { if (!disposed && referenceLayer.isConnected && ticket === referenceGeneration) setText(referenceStatus, '操作未完成，请重试。') }
      finally { if (referenceBusy === ticket) { referenceBusy = null; referenceItems.querySelectorAll('button').forEach(item => { item.disabled = false }); if (referenceLayer.isConnected && (document.activeElement === referenceStatus || document.activeElement === document.body)) button.focus() } }
    }); referenceItems.append(button)
  })
  referenceCancel.addEventListener('click', () => setReferenceOpen(false, true)); referenceMask.addEventListener('click', () => setReferenceOpen(false, true))
  referenceSheet.append(referenceItems, referenceStatus, referenceCancel); referenceLayer.append(referenceMask, referenceSheet)
  referenceLayer.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setReferenceOpen(false, true) }
    if (event.key === 'Tab') {
      const buttons = [...referenceLayer.querySelectorAll('button:not(:disabled)')], index = buttons.indexOf(document.activeElement)
      if (event.shiftKey ? index <= 0 : index === buttons.length - 1) { event.preventDefault(); buttons[event.shiftKey ? buttons.length - 1 : 0]?.focus() }
    }
  })
  let library, libraryOpening
  function closeLibrary() {
    libraryOpening = null
    outlineButton.removeAttribute('aria-busy')
    library?.close(false)
  }
  async function openLibrary() {
    if (disposed || libraryOpening || window.innerWidth > 760) return
    const scope = call('libraryScope')
    if (!scope?.current()) return
    if (library) return library.open(scope)
    const opening = libraryOpening = { scope, owner: latestState.mobileHostHandler }
    outlineButton.setAttribute('aria-busy', 'true')
    const current = () => libraryOpening === opening && !disposed && scope.current() && opening.owner === latestState.mobileHostHandler &&
      latestState.referenceMobileMenu && latestState.headerVisible !== false && !outlineButton.disabled && window.innerWidth <= 760
    try {
      const { createMobileLibrary } = await import('./mobileLibrary')
      if (!current()) return
      library = createMobileLibrary({ host: options.overlayHost || host || el, trigger: outlineButton,
        directory: () => call('libraryDirectory'), openDocument: id => call('openLibraryDocument', id),
        onOpen: open => outlineButton.setAttribute('aria-expanded', String(open)), openSdk: () => { setReferenceOpen(false); setMobileOpen(true) } })
      library.update(latestState)
      library.open(scope)
    } catch (error) {
      if (current()) call('showPopupLoadError', '文档库', 'warning')
    } finally {
      if (libraryOpening === opening) {
        libraryOpening = null
        outlineButton.removeAttribute('aria-busy')
      }
    }
  }
  outlineButton.addEventListener('keydown', event => {
    if (event.key === 'Escape' && libraryOpening) { event.preventDefault(); event.stopPropagation(); closeLibrary() }
  })
  mobileButton.addEventListener('click', event => { if (disposed) return; if (latestState.referenceMobileMenu) { if (typeof handlers.toggleTopbarMore === 'function') call('toggleTopbarMore', event); else setReferenceOpen(!referenceLayer.isConnected) } else setMobileOpen(!mobileOpen) })
  mobileButton.addEventListener('keydown', event => { if (latestState.referenceMobileMenu && event.shiftKey && event.key === 'Enter') { event.preventDefault(); setReferenceOpen(false); setMobileOpen(true) } })
  headerActions.addEventListener('click', event => {
    const button = event.target.closest('button')
    // Host controls can own nested menus inside actionsHost. Keep their parent
    // visible; only the editor's portal actions dismiss this overflow layer.
    const portalAction = [createButton, notifyButton, moreButton, headingButton].includes(button) || button?.classList.contains('lark-doc-comment-entry-button')
    if (mobileOpen && window.innerWidth <= 760 && portalAction) setMobileOpen(false)
  })
  const closeMobileOutside = event => {
    if (mobileOpen && !el.contains(event.target)) setMobileOpen(false)
    if (floatOutlineLayer.isConnected) {
      if (!floatOutlineLayer.contains(event.target)) dismissFloatOutline(true)
    } else if (outlinePopup.isConnected && !outlinePopup.contains(event.target) && !documentOutline.contains(event.target)) call('toggleOutline')
  }
  const closeMobileEscape = event => {
    if (mobileOpen && window.innerWidth <= 760 && event.key === 'Tab' && !event.defaultPrevented) {
      const items = focusableActions(), first = items[0], last = items[items.length - 1]
      if ((event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last)) {
        event.preventDefault(); (event.shiftKey ? last : first)?.focus(); return
      }
    }
    if (mobileOpen && event.key === 'Escape' && !event.defaultPrevented) {
      // An open child popup consumes the first Escape. Once closed, capture
      // the next Escape before its trigger's stopPropagation handler.
      if (headerActions.querySelector('[aria-haspopup][aria-expanded="true"]')) return
      event.preventDefault(); event.stopPropagation(); setMobileOpen(false, true)
    }
  }
  document.addEventListener('pointerdown', closeMobileOutside)
  const closeDocumentOutline = event => {
    if (floatOutlineLayer.isConnected) {
      if (event.defaultPrevented || event.isComposing) return
      const dialog = event.target.closest?.('[role="dialog"], [role="alertdialog"]')
      if (dialog && dialog !== floatOutlineSheet) return
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismissFloatOutline(true); return }
      if (event.key === 'Tab') {
        const choices = [...floatOutlineSheet.querySelectorAll('button:not(:disabled)')], index = choices.indexOf(document.activeElement)
        if (index < 0 || (event.shiftKey ? index === 0 : index === choices.length - 1)) {
          event.preventDefault(); choices[event.shiftKey ? choices.length - 1 : 0]?.focus({ preventScroll: true })
        }
      }
      return
    }
    if (event.key === 'Escape' && !event.isComposing && outlinePopup.isConnected) {
      event.preventDefault(); event.stopPropagation(); call('toggleOutline'); documentOutline.focus({ preventScroll: true })
    }
  }
  document.addEventListener('keydown', closeDocumentOutline)
  el.addEventListener('keydown', closeMobileEscape, true)
  let desktopViewport = window.innerWidth > 760
  const resizeMobile = () => {
    recentVisits.close()
    if (disposed) return
    const desktop = window.innerWidth > 760
    if (floatOutlineScope && !phoneOutline()) dismissFloatOutline(false, false)
    if (desktop) {
      if (mobileOpen) setMobileOpen(false, true)
      setReferenceOpen(false)
      if (libraryOpening) closeLibrary()
    }
    if (desktop !== desktopViewport) {
      desktopViewport = desktop
      modeSelect.close()
      update(latestState)
    } else {
      syncMobileTitle()
      library?.update(latestState)
    }
    if (latestState.createMenuOpen || latestState.topbarMoreOpen || latestState.notifyOpen) options.onMenusReady?.()
  }
  window.addEventListener('resize', resizeMobile)

  const menuDocument = el.ownerDocument
  const moreTriggerNode = () => moreTrigger || (window.innerWidth <= 760 ? mobileButton : moreButton)
  const menusVisible = state => state.headerVisible !== false && (state.createMenuOpen || (state.topbarMoreOpen && !moreDismissed))
  const menusUi = createTopBarMenus({ host: options.overlayHost || null, el, refs: options.refs || {},
    mobileButton, moreButton, createButton, call, activeMoreMenus, moreTriggerNode, capabilities: TOPBAR_MORE_CAPABILITY,
    openEditRequest, readState: () => latestState, isDisposed: () => disposed, getMobileOpen: () => mobileOpen,
    getMoreDismissed: () => moreDismissed, setMoreDismissed: value => { moreDismissed = value },
    canFocusOnOpen: () => allowMoreFocus,
    onReady: () => { if (!disposed && menusVisible(latestState)) options.onMenusReady?.() },
  })
  const pendingMoreToken = {}
  let pendingMoreOpen = false, pendingCreateOpen = false
  const trackPendingFocus = event => {
    if (!disposed && !menusUi.el && pendingMoreOpen && !moreTriggerNode().contains(event.target)) allowMoreFocus = false
  }
  function dismissPendingMore(restoreFocus = false) {
    if (disposed || !pendingMoreOpen) return
    moreDismissed = true; pendingMoreOpen = false
    if (activeMoreMenus.get(menuDocument) === pendingMoreToken) activeMoreMenus.delete(menuDocument)
    menusUi.update({ ...latestState, moreDismissed: true })
    setAttr(mobileButton, 'aria-expanded', String(mobileOpen)); setAttr(moreButton, 'aria-expanded', 'false')
    call('closeTopbarMore')
    if (restoreFocus && moreTriggerNode().isConnected) moreTriggerNode().focus({ preventScroll: true })
  }
  const closePendingOutside = event => {
    recentVisits.outside(event)
    if (searchRequest && !searchUi.el?.open && !searchButton.contains(event.target)) closeWorkspaceSearch()
    if (disposed || menusUi.el) return
    if (!moreTriggerNode().contains(event.target)) dismissPendingMore()
  }
  const closePendingEscape = event => {
    if (disposed || event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
    const owner = el.closest('.lark-doc'), targetOwner = event.target.closest?.('.lark-doc')
    if (targetOwner && targetOwner !== owner) return
    if (recentVisits.escape()) { event.preventDefault(); return }
    if (event.target.closest?.('dialog[open], [role="dialog"], [role="listbox"]')) return
    if (searchRequest && !searchUi.el?.open) { event.preventDefault(); event.stopPropagation(); closeWorkspaceSearch(); return }
    if (menusUi.el) return
    if (pendingMoreOpen && activeMoreMenus.get(menuDocument) === pendingMoreToken) {
      event.preventDefault(); event.stopPropagation(); dismissPendingMore(true)
    } else if (pendingCreateOpen && el.contains(event.target)) {
      event.preventDefault(); event.stopPropagation(); pendingCreateOpen = false
      menusUi.update({ ...latestState, createMenuOpen: false, moreDismissed })
      call('closeCreateMenu'); (window.innerWidth <= 760 ? mobileButton : createButton).focus()
    }
  }
  menuDocument.addEventListener('pointerdown', closePendingOutside)
  menuDocument.addEventListener('keydown', closePendingEscape)
  menuDocument.addEventListener('focusin', trackPendingFocus)

  el.append(homeButton, headerDivider, outlineButton)
  el.appendChild(brand)
  el.appendChild(titleWrap)
  el.appendChild(headerActions)
  el.append(avatarButton, membersButton)
  el.appendChild(mobileButton)

  // ——————————————————— 状态推入 ———————————————————
  // `modes.allow` 是否给了不止一项。只有一项时：按钮退化成静态文字（禁用 + 藏 caret）。
  let switchable = true
  let stopMeasuring = null

  function trackToolbarOffset(stacked) {
    if (!stacked) {
      stopMeasuring?.()
      stopMeasuring = null
      return
    }
    if (!host || stopMeasuring) return
    const measure = () => host.style.setProperty('--ld-titlebar-height', `${el.getBoundingClientRect().height}px`)
    const win = el.ownerDocument.defaultView
    const observer = win.ResizeObserver ? new win.ResizeObserver(measure) : null
    measure()
    if (observer) observer.observe(el, { box: 'border-box' })
    else win.addEventListener('resize', measure)
    stopMeasuring = () => {
      observer?.disconnect()
      win.removeEventListener('resize', measure)
      host.style.removeProperty('--ld-titlebar-height')
    }
  }

  /**
   * 唯一写入口。`state` 由 `toolbarUiMixin` 算好，字段与 `TopBar.vue` 里读的
   * `ed.xxx` 一一对应：`headerVisible` / `title` / `titleLength` / `readonly` /
   * `mode` / `modeVisible` / `modeLabel` / `modeIcon` / `modeSwitchable` / `modeOptions`。
   */
  function update(state = {}) {
    if (disposed) return
    if (state.topbarMoreOpen && !latestState.topbarMoreOpen) allowMoreFocus = true
    if (state.topbarMoreOpen === false) moreDismissed = false
    setText(referenceItems.querySelector('button'), state.mobileOpenInAppLabel || '用飞书打开')
    const changedAccount = state.mobileContextKey !== latestState.mobileContextKey ||
      state.mobileHostHandler !== latestState.mobileHostHandler || state.mobileAuthority !== latestState.mobileAuthority
    if (accountMenu && (['id', 'name', 'organization', 'verified'].some(key => state.currentUser?.[key] !== latestState.currentUser?.[key]) ||
      state.tenantId !== latestState.tenantId || state.currentDocumentId !== latestState.currentDocumentId)) closeAccount()
    if (changedAccount || state.headerVisible === false || window.innerWidth <= 760 || state.versionPreview?.open || state.translationMode?.open) {
      closeAccount(); closeEditRequest()
    }
    if (editDialog && (!state.requestEdit || requestRecipient(state) !== requestRecipient(latestState) ||
      state.currentDocumentId !== latestState.currentDocumentId || state.tenantId !== latestState.tenantId ||
      state.currentUser?.id !== latestState.currentUser?.id)) closeEditRequest()
    if (referenceLayer.isConnected && (state.headerVisible === false || state.referenceMobileMenu !== latestState.referenceMobileMenu || state.mobileContextKey !== latestState.mobileContextKey || state.mobileHostHandler !== latestState.mobileHostHandler || state.mobileAuthority !== latestState.mobileAuthority)) setReferenceOpen(false)
    if (floatOutlineScope && (state.mobileContextKey !== floatOutlineScope.context || state.documentContent !== floatOutlineScope.content || state.mobileAuthority !== floatOutlineScope.authority || state.mobileHostHandler !== floatOutlineScope.handler || state.headerVisible === false || state.outlineVisible === false || state.outlinePending)) dismissFloatOutline(false, false)
    if (libraryOpening && (!libraryOpening.scope.current() || libraryOpening.owner !== state.mobileHostHandler ||
      state.headerVisible === false || !state.referenceMobileMenu || !state.libraryEnabled)) closeLibrary()
    latestState = state
    scrollNavigator?.update({ content: state.documentContent, contextKey: state.mobileContextKey,
      enabled: state.headerVisible !== false && state.outlineVisible !== false && !state.outlinePending,
      items: state.outlineItems || [], headingElement: state.headingElement, onHeading: state.onOutlineHeading,
      onOutline: pos => openFloatOutline(pos),
    })
    setAttr(mobileButton, 'aria-expanded', String(referenceLayer.isConnected || mobileOpen || (!!state.topbarMoreOpen && !moreDismissed)))
    setAttr(mobileButton, 'aria-label', state.referenceMobileMenu ? '更多文档操作' : '文档操作')
    if (state.referenceMobileMenu) el.insertBefore(headerDivider, outlineButton.parentNode === el ? outlineButton : titleWrap)
    else headerDivider.remove()
    host?.classList.toggle('has-reference-mobile-menu', state.referenceMobileMenu === true)
    library?.update(state)
    mountNode(headerActions, headingButton, state.referenceMobileMenu === true && state.outlineVisible !== false)
    setAttr(headingButton, 'aria-expanded', String(!!state.outlineOpen)); headingButton.disabled = state.outlineVisible === false
    const focusedAction = mobileOpen && headerActions.contains(document.activeElement) ? document.activeElement : null
    // ① 整行 v-if：挂/摘都按锚点定位，插在锚点之前（锚点始终留在原地）
    const visible = state.headerVisible !== false
    // 版本预览态：整条顶栏换 `当前版本：<名> ⌄` + 「回到源文档」「复制版本链接」，
    // 编辑类入口（模式切换 / 新建 / 通知 / 宿主动作区）全部不出现。
    const preview = state.versionPreview || {}
    const previewOpen = preview.open === true
    const translation = state.translationMode || {}
    const translationOpen = translation.open === true && visible && !previewOpen
    el.classList.toggle('is-translation-mode', translationOpen)
    const compactDesktop = state.compactHeader && window.innerWidth > 760
    const desktopVersion = previewOpen && compactDesktop
    el.classList.toggle('is-desktop-version', desktopVersion)
    if (!visible) {
      setMobileOpen(false)
      modeSelect.close()
    }
    homeButton.disabled = state.homeEnabled !== true
    membersButton.disabled = state.membersEnabled !== true
    setText(membersTip, state.membersHint || '')
    host?.classList.toggle('has-mobile-members-entry', visible && !membersButton.disabled && typeof handlers.openMembers === 'function')
    membersButton.setAttribute('aria-label', window.innerWidth <= 760 && state.referenceMobileMenu ? '分享文档' : state.membersLabel || '分享只读链接')
    mountNode(headerActions, searchButton, state.compactHeader && state.searchEnabled && !translationOpen && (!previewOpen || preview.ready))
    const workspaceSearch = state.libraryEnabled && !previewOpen && !translationOpen
    const feishu = !!el.closest('.lark-doc[data-theme-preset="feishu"]') || !!host?.matches('.lark-doc[data-theme-preset="feishu"]')
    recentVisits.update(!!(feishu && visible && compactDesktop && workspaceSearch && state.searchEnabled && state.homeEnabled))
    setAttr(searchButton, 'title', feishu && workspaceSearch ? '搜索 （⌘ + J）' : null)
    searchButton.classList.toggle('is-workspace-search', !!workspaceSearch)
    setIcon(searchButton.firstElementChild, workspaceSearch ? 'workspace-search-entry' : 'search', 18)
    searchButton.setAttribute('aria-label', state.libraryEnabled ? '搜索' : '查找')
    setAttr(searchButton, 'aria-expanded', state.libraryEnabled ? String(!!searchRequest) : null)
    if (searchRequest && (!visible || !state.searchEnabled || !state.libraryEnabled || !searchRequest.scope.current())) closeWorkspaceSearch()
    if (state.libraryEnabled && state.currentDocumentId && !previewOpen && !translationOpen && visible && state.mobileContextKey !== visitedContext) {
      const scope = call('libraryScope')
      if (scope?.current()) {
        const actor = scope.session.user?.id
        if (lastVisit?.session !== scope.session || lastVisit?.actor !== actor || lastVisit?.id !== state.currentDocumentId) {
          workspaceSearchHistory(searchHost.ownerDocument.defaultView, scope).recordVisit(state.currentDocumentId,
            state.documentMetadata?.documentId === state.currentDocumentId ? state.documentMetadata.modifiedAt : undefined)
          lastVisit = { session: scope.session, actor, id: state.currentDocumentId }
        }
        visitedContext = state.mobileContextKey
      }
    }
    setAttr(membersButton, 'aria-haspopup', state.membersHasPopup === true ? 'dialog' : null)
    setAttr(membersButton, 'aria-expanded', state.membersHasPopup === true ? String(state.membersExpanded === true) : null)
    const currentUser = state.currentUser?.id ? state.currentUser : null
    const userName = currentUser ? String(currentUser.name || '我') : ''
    setText(avatarBadge, Array.from(userName)[0] || '')
    avatarButton.setAttribute('aria-label', userName ? `当前用户：${userName}` : '未登录')
    const account = !!(window.innerWidth > 760 && feishu && currentUser && !previewOpen && !translationOpen)
    if (!account) closeAccount()
    else refreshLanguages()
    const chatCount = state.currentUser?.documentChatCount
    const hasCount = Number.isSafeInteger(chatCount) && chatCount >= 0
    setText(askCount, hasCount ? String(chatCount) : '')
    const prefix = hasCount ? askCount : askIcon
    if (ask.firstChild !== prefix) ask.firstChild.replaceWith(prefix)
    mountNode(headerActions, ask, !!(visible && window.innerWidth > 760 && feishu && !previewOpen && !translationOpen && state.openDocumentChat))
    avatarButton.classList.toggle('has-account', account)
    avatarButton.disabled = !currentUser || (!account && state.profileEnabled !== true)
    setAttr(avatarButton, 'aria-haspopup', account ? 'dialog' : null)
    setAttr(avatarButton, 'aria-expanded', account ? String(!!accountMenu) : null)
    setAttr(outlineButton, 'aria-expanded', String(state.referenceMobileMenu ? !!library?.el.isConnected : !!state.outlineOpen))
    setAttr(outlineButton, 'aria-label', state.referenceMobileMenu ? '文档库' : '文档目录')
    outlineButton.disabled = state.referenceMobileMenu ? state.libraryEnabled !== true : state.outlineVisible === false
    if (host) {
      if (visible && el.parentNode !== host) host.insertBefore(el, anchor || null)
      else if (!visible && el.parentNode) el.parentNode.removeChild(el)
    }
    // 插槽宿主固定紧跟模式切换。每次 update 都对齐一次而不是只在构造时搬：
    // 顶栏隐藏期间调用方会把宿主搬回停泊位（否则 DOM 更新会落进游离子树），
    // 重新显示时必须搬回来，否则宿主控件整块消失。
    el.classList.toggle('is-compact-header', state.compactHeader === true)
    if (visible && actionsHost && !state.compactHeader && !previewOpen && !translationOpen) {
      const hostAnchor = modeSelect.el.parentNode === headerActions ? modeSelect.el.nextSibling : headerActions.firstChild
      if (actionsHost.parentNode !== headerActions || actionsHost.previousSibling !== modeSelect.el) headerActions.insertBefore(actionsHost, hostAnchor || null)
    }
    const desktopSource = compactDesktop && !previewOpen
    setIcon(moreButton.firstElementChild, desktopSource ? 'menu-more' : 'more', desktopSource ? 18 : 16)
    const hideCreate = desktopSource && !(feishu && state.headerCreate && !state.readonly && !translationOpen)
    const createMenuOpen = !hideCreate && !!state.createMenuOpen
    if (hideCreate && state.createMenuOpen) {
      latestState = { ...state, createMenuOpen: false }
      call('closeCreateMenu')
    }
    setAttr(createButton, 'aria-expanded', String(createMenuOpen))
    createButton.disabled = state.hostCreateEnabled === false || (!desktopVersion && !!state.readonly)
    if (desktopVersion && !createButton.disabled) {
      if (createButton.parentNode !== headerActions) headerActions.appendChild(createButton)
    } else if (previewOpen || hideCreate || translationOpen) createButton.remove()
    else if (createButton.parentNode !== headerActions) headerActions.insertBefore(createButton, notifyButton.parentNode === headerActions ? notifyButton : moreButton)
    notifyButton.disabled = !!state.notifyDisabled
    setAttr(notifyButton, 'aria-disabled', String(notifyButton.disabled))
    setAttr(notifyButton, 'data-capability', 'canView')
    setAttr(notifyButton, 'aria-expanded', String(!notifyButton.disabled && !!state.notifyOpen))
    const unread = notifyButton.disabled ? 0 : Math.max(0, Number(state.notifyUnreadCount) || 0)
    setText(notifyDot, unread > 99 ? '99+' : unread)
    mountNode(notifyButton, notifyDot, unread > 0)
    setAttr(moreButton, 'aria-expanded', String(!!state.topbarMoreOpen && !moreDismissed))
    moreButton.style.display = translationOpen ? 'none' : ''
    menusUi.update({ ...latestState, moreDismissed })
    const nextPendingMore = !menusUi.el && visible && !!state.topbarMoreOpen && !moreDismissed
    if (nextPendingMore && !pendingMoreOpen) activeMoreMenus.set(menuDocument, pendingMoreToken)
    if (!nextPendingMore && activeMoreMenus.get(menuDocument) === pendingMoreToken) activeMoreMenus.delete(menuDocument)
    pendingMoreOpen = nextPendingMore
    pendingCreateOpen = !menusUi.el && visible && createMenuOpen && (!state.readonly || (desktopVersion && state.hostCreateEnabled === true))

    // ② 标题：只在真变了才写 value，否则用户输入时光标会被重置到末尾
    const title = state.title == null ? '' : String(state.title)
    // 空标题交给 CSS 的 `:empty::before` 画占位符；正在输入时不回写，否则光标跳尾。
    if (!paperTitleFocused() && paperTitle.textContent !== title) paintPaperTitle(title)
    mountNode(paperHeader, verification, translationOpen && translation.verify)
    if (!translationOpen) verification.open = false
    const translationTitle = translationOpen
      ? String(translation.titleEnglish ?? '') : ''
    if (translationTitleEn.textContent !== translationTitle) translationTitleEn.textContent = translationTitle
    translationTitleEn.hidden = translationTitle === ''
    const onlyTitle = translation.display === 'only' && !!translationTitle
    paperTitle.hidden = onlyTitle
    translationTitleEn.title = onlyTitle ? title : ''
    const metadata = state.documentMetadata || {}, author = typeof metadata.author?.name === 'string' ? metadata.author.name.trim() : ''
    const modifiedAt = metadata.modifiedAt
    const stamp = typeof modifiedAt === 'number' ? modifiedAt : Date.parse(modifiedAt)
    const modified = Number.isFinite(stamp) && stamp > 0 ? new Date(stamp) : null
    let recent = '未提供', bodyTime = '修改时间未提供'
    if (modified) {
      const elapsed = Math.max(0, Date.now() - stamp), minutes = Math.floor(elapsed / 60000), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24)
      recent = minutes < 1 ? '刚刚' : minutes < 60 ? `${minutes}分钟前` : hours < 24 ? `${hours}小时前` : days < 7 ? `${days}天前` : modified.toLocaleDateString('zh-CN')
      bodyTime = modified.toDateString() === new Date().toDateString() ? '今天修改' : `${modified.toLocaleDateString('zh-CN')}修改`
    }
    setText(modifiedLine, `最近修改：${recent}`)
    if (!compactDesktop) {
      const authorBadge = document.createElement('span'), authorLabel = document.createElement('span'), metaDivider = document.createElement('span'), modifiedLabel = document.createElement('span')
      authorBadge.className = 'lark-doc-document-author-avatar'; authorBadge.setAttribute('aria-hidden', 'true'); authorBadge.textContent = author ? Array.from(author).slice(-2).join('') : '?'
      authorLabel.className = 'lark-doc-document-author-name'; authorLabel.textContent = author || '作者未提供'; metaDivider.className = 'lark-doc-document-meta-divider'; metaDivider.setAttribute('aria-hidden', 'true'); modifiedLabel.className = 'lark-doc-document-modified'; modifiedLabel.textContent = bodyTime
      replaceChildren(paperMeta, authorBadge, authorLabel, metaDivider, modifiedLabel)
    }
    const showSummary = state.summaryEnabled && window.innerWidth > 760 && !translationOpen
    desktopDetails.update({ ...state, peerLimit: feishu && window.innerWidth > 760 && state.titlePin ? (state.titlePin.checked ? 3 : 2) : 4, open: visible && !previewOpen && (compactDesktop || showSummary) })
    syncMobileTitle()
    const pin = state.titlePin
    const nextHint = visible && compactDesktop && feishu && !previewOpen && !translationOpen && pin && !pin.disabled && !state.topbarMoreBusy
      && !pin.checked ? '添加到"置顶"' : ''
    if (nextHint !== pinHint) pinTip.hide()
    pinHint = nextHint
    const template = visible && !previewOpen ? state.templateBanner : null
    const restorePinFocus = !pin && titlePin.getRootNode().activeElement === titlePin
    titleLine.classList.toggle('has-affordance', !!pin || !!template?.active)
    mountNode(titleLine, templateBadge, template?.active === true)
    mountNode(titleLine, titlePin, !!pin)
    if (templateBadge.isConnected && templateBadge.nextSibling !== titlePin && titlePin.parentNode === titleLine) {
      titleLine.insertBefore(templateBadge, titlePin)
    }
    if (anchor) mountNode(anchor, templateBanner, !!template)
    if (template) {
      const ownerName = template.active && template.ownerName
      setText(templateBefore, ownerName ? '该模板归 ' : template.active ? '这是一份文档模板，可用于创建新文档' : template.retryOpen ? '新文档已创建' : '此模板有待确认的创建操作')
      setText(templateAuthor, ownerName ? '@' + ownerName : '')
      setText(templateAfter, ownerName ? ' 所有，可一键使用或分享' : '')
      setText(useTemplate, template.retry ? '查询上次创建' : template.retryOpen ? '重试打开新文档' : '使用该模板')
      useTemplate.disabled = state.topbarMoreBusy === true || !template.enabled
      setAttr(openTemplateResult, 'href', template.newDocumentUrl || null)
      mountNode(templateActions, openTemplateResult, !!template.newDocumentUrl)
    }
    if (pin) {
      const label = pin.checked && pin.label === '从“置顶”移除' ? '取消置顶' : pin.label
      setAttr(titlePin, 'title', feishu && window.innerWidth > 760 ? null : label)
      setAttr(titlePin, 'aria-label', label)
      setAttr(titlePin, 'aria-pressed', String(pin.checked))
      setAttr(titlePin, 'aria-disabled', String(pin.disabled || state.topbarMoreBusy === true))
      mountNode(titlePin, pinOutline, !pin.checked)
      mountNode(titlePin, pinSolid, pin.checked)
    }
    if (titleInput.value !== title) titleInput.value = title
    setAttr(titleInput, 'maxlength', state.titleLength == null ? null : state.titleLength)
    const readonly = Boolean(state.readonly)
    const titleReadonly = readonly || state.titleReadonly === true
    renameHint = !!(visible && window.innerWidth > 760 && feishu && !titleReadonly && !translationOpen && !previewOpen)
    if (!renameHint) renameTip.hide()
    setAttr(titleInput, 'readonly', titleReadonly ? '' : null)
    if (restorePinFocus && visible && !previewOpen && titleInput.isConnected) titleInput.focus({ preventScroll: true })
    // 正文大标题同源可编辑：只读时摘掉 contenteditable 并收回焦点，
    // 可编辑时用 `plaintext-only`（粘贴只进纯文本，与顶栏 input 同口径）。
    const editable = titleReadonly ? 'false' : 'plaintext-only'
    setAttr(paperTitle, 'aria-readonly', titleReadonly ? 'true' : null)
    setAttr(paperTitle, 'tabindex', titleReadonly && compactDesktop && showSummary ? '-1' : null)
    if (paperTitle.getAttribute('contenteditable') !== editable) {
      paperTitle.setAttribute('contenteditable', editable)
      if (titleReadonly && paperTitleFocused()) paperTitle.blur()
    }
    const sub = readonly && !state.importing ? SUB_READONLY : SUB_EDITABLE
    if (titleSub.textContent !== sub) titleSub.textContent = sub

    // 隐藏时摘掉整个控件，不留按钮或间距占位；重新显示仍排在宿主动作之前。
    if (state.modeVisible !== false && !previewOpen && !translationOpen) {
      if (modeSelect.el.parentNode !== headerActions) headerActions.insertBefore(modeSelect.el, headerActions.firstChild)
    } else {
      modeSelect.close()
      if (modeSelect.el.parentNode) modeSelect.el.parentNode.removeChild(modeSelect.el)
    }

    // ②' 版本预览态落地：标题位换成 `当前版本：<名> ⌄`，右侧补两枚胶囊。
    // titleWrap 用内联 display 收起（不动 DOM 位置，`referenceMobileMenu` 的插锚点还靠它）。
    el.classList.toggle('is-version-preview', previewOpen)
    titleWrap.style.display = previewOpen || translationOpen ? 'none' : ''
    if (previewOpen) {
      notifyButton.remove()
      if (actionsHost?.parentNode === headerActions) actionsHost.remove()
      if (backToSourceButton.parentNode !== headerActions) headerActions.insertBefore(backToSourceButton, moreButton)
    } else if (translationOpen) {
      notifyButton.remove()
      if (actionsHost?.parentNode === headerActions) actionsHost.remove()
    } else if (notifyButton.parentNode !== headerActions) headerActions.insertBefore(notifyButton, moreButton)
    if (!visible || !notifyButton.isConnected || !canHintNotify()) notifyTip.hide()
    if (!previewOpen) backToSourceButton.remove()
    versionHeader.update({ preview, desktopVersion, open: previewOpen && visible && !translationOpen })
    translationHeader.update({
      open: translationOpen,
      language: translation.language,
      more: feishu && compactDesktop && translationOpen ? translation.more || translation.actions : null,
      menuOpen: translation.menuOpen === true,
      display: translation.display,
    })

    // ③ 模式下拉：选项表 / 当前值 / 前导图标 / 禁用态一次推完，开合与坐标不归这里管。
    const label = state.modeLabel == null ? '' : String(state.modeLabel)
    const items = Array.isArray(state.modeOptions) ? state.modeOptions : []
    switchable = state.modeSwitchable !== false
    modeSelect.update({
      options: items.map((item) => ({ value: item.id, label: item.label, hint: item.hint,
        ...(state.compactHeader ? { icon: MODE_ICONS[item.id] } : {}) })),
      value: state.mode,
      disabled: !switchable,
      icon: state.modeIcon || '',
      ariaLabel: `切换文档模式，当前${label}`,
    })
    // 只有一项可选：不给「可切换」的语义（aria-haspopup 摘掉 + 藏 caret），
    // 但**不加 disabled 的灰**（.is-static 在 CSS 里把 opacity 拉回 1）。
    setAttr(modeTrigger, 'aria-haspopup', switchable ? 'listbox' : null)
    if (modeSelect.el.classList.contains('is-static') !== !switchable) modeSelect.el.classList.toggle('is-static', !switchable)
    if (mobileOpen && window.innerWidth <= 760 && focusedAction && !focusableActions().includes(focusedAction)) focusableActions()[0]?.focus()
    trackToolbarOffset(visible && state.stackToolbar)
  }

  function destroy() {
    if (disposed) return
    trackToolbarOffset(false)
    dismissFloatOutline(false, false)
    recentVisits.close()
    scrollNavigator?.destroy()
    closeLibrary(); library?.destroy(); setReferenceOpen(false); searchUi.destroy()
    setMobileOpen(false)
    disposed = true
    closeAccount(); closeEditRequest()
    pinTip.destroy()
    notifyTip.destroy()
    renameTip.destroy()
    desktopDetails.destroy()
    host?.classList.remove('has-mobile-members-entry')
    host?.classList.remove('has-reference-mobile-menu')
    paperHeader.remove(); translationTitleEn.remove(); outlinePopup.remove(); options.paperHost?.classList.remove('has-mobile-title')
    mobileCancel.removeEventListener('click', cancelMobile)
    mobileBackdrop.removeEventListener('click', closeBackdrop)
    window.removeEventListener('resize', resizeMobile)
    document.removeEventListener('pointerdown', closeMobileOutside)
    document.removeEventListener('keydown', closeDocumentOutline)
    menuDocument.removeEventListener('pointerdown', closePendingOutside)
    menuDocument.removeEventListener('keydown', closePendingEscape)
    menuDocument.removeEventListener('focusin', trackPendingFocus)
    if (activeMoreMenus.get(menuDocument) === pendingMoreToken) activeMoreMenus.delete(menuDocument)
    el.removeEventListener('keydown', closeMobileEscape, true)
    // 插槽宿主是调用方的财产：先交还，再摘自己（否则 Vue 更新时会找不到节点）。
    if (actionsHost && actionsHost.parentNode === headerActions) headerActions.removeChild(actionsHost)
    modeSelect.destroy()
    menusUi.destroy()
    templateBanner.remove()
    versionHeader.destroy()
    translationHeader.destroy()
    if (el.parentNode) el.parentNode.removeChild(el)
  }

  return {
    closeModeMenu: () => modeSelect.close(),
    closeWorkspaceSearch: () => { if (searchRequest) closeWorkspaceSearch() },
    canOpenWorkspaceSearch,
    openWorkspaceSearch,
    hasPaperTitle: () => paperTitle.isConnected && !paperTitle.closest('[hidden]'),
    showTitleSearch(text, matches, index) {
      if (!matches.length && !titleSearch.matches.length) return
      const active = index < matches.length ? index : -1
      if (titleSearch.text === text && titleSearch.matches === matches && titleSearch.index === active) return
      titleSearch = { text, matches, index: active }
      if (!paperTitleFocused()) paintPaperTitle(String(latestState.title ?? ''))
    },
    scrollToPaperTitle: () => paperTitle.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }),
    el, update, destroy, togglePersonCard: desktopDetails.togglePersonCard,
  }
}
