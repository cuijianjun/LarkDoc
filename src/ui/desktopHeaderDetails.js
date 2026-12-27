import { replaceChildren } from '../utils/replaceChildren'
/** Desktop-only presence and document information use the authorized, current-document data. */
import { setText, syncChildren } from './dom'
import { bindHoverTips } from './hoverTips'
import { iconNode } from './icon'
import { wrap } from './icons'
import { MENU_GAP, MENU_MARGIN, placeMenu } from './menuLayout'
import { isEmojiGlyph } from '../core/emoji/identity'

const titleGlyphs = [
  ['bolt', '闪电', 'M9 1.5 3 9h4l-.5 5.5L13 7H9z'], ['layers', '层叠', 'm1.5 5 6.5-3 6.5 3L8 8zM2 8l6 3 6-3M2 11l6 3 6-3'],
  ['cloud', '云朵', 'M5 12.5a3 3 0 1 1 .2-6 3.5 3.5 0 0 1 6.5.9 2.6 2.6 0 0 1 .1 5.1z'], ['game', '游戏', 'M5 4.5h6l2.8 4.8c1 2-1 3.6-2.6 2.3l-1.1-1.1H6l-1.2 1.1c-1.6 1.3-3.6-.3-2.6-2.3zM5 6.5v2.5M3.8 7.8h2.4m4.8.1h.1'],
  ['home', '主页'], ['screen', '屏幕', 'M2 3h12v8H2zM1 13h14'], ['tag', '标签', 'm2 8 6-6h6v6l-6 6zM11 5h.1'], ['calendar', '日历', 'M2 3.5h12v10H2zM2 6.5h12M5 2v3m6-3v3'],
  ['block-task', '任务'], ['clock', '时钟', 'M14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0ZM8 4v4l2 1.2'], ['cube', '方块', 'm8 1.8 5.8 3.2v6L8 14.2 2.2 11V5zM2.2 5 8 8.2l5.8-3.2M8 8.2v6'], ['block-code', '代码'],
  ['diagram-pie', '饼图'], ['gauge', '仪表盘', 'M2 11a6 6 0 1 1 12 0M8 10l3-3M7 11a1 1 0 1 0 2 0 1 1 0 0 0-2 0Z'], ['target', '靶心', 'M13.4 6a6 6 0 1 1-3.5-3.5M10.6 7.5A2.7 2.7 0 1 1 8.5 5.4M8 8l6-6'], ['curve', '曲线', 'M2 2v12h12M4 10c2-8 4-8 6-1 1 3 2 2 4-1'],
  ['trend', '趋势', 'm2 12 4-5 3 3 5-6M10 4h4v4'], ['bars', '柱状图', 'M1.5 14h13M3 14V9h2.5v5M7 14V6h2.5v8m1.5 0V3h2.5v11'], ['barcode', '条码', 'M2 3v10m2-10v10m2.6-10v10M9 3v10m2-10v10m3-10v10'], ['share-globe', '地球'],
  ['aperture', '光圈', 'M14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0ZM5 3l5 5m3-3L7 7m6 4-5-1m1 4L6 9m-3 2 3-5'], ['chart', '服务'], ['devices', '设备', 'M4 3h10v8h-3m-2 2h3M2 7h5v7H2z'], ['camera', '相机', 'M2 5h3l1-2h4l1 2h3v8H2zM10 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z'],
  ['mic', '麦克风', 'M6 4a2 2 0 0 1 4 0v4a2 2 0 0 1-4 0zm-2 4a4 4 0 1 0 8 0m-4 4v2m-2 0h4'], ['plane', '航班', 'm2 9 2 3 10-3c1-1 .5-2.5-1-2.2l-3 1-3-4-2 1 1.5 4-2 .6L3 8zM2 14h12'],
  ['world', '地球仪', 'M11 6.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM11 2a6 6 0 0 1-8 9.3m4 1.2V15m-3 0h6'], ['bulb', '创意', 'M6 12c0-3-2.5-3.5-2.5-6a4.5 4.5 0 0 1 9 0c0 2.5-2.5 3-2.5 6zM6.5 14h3'],
  ['cup', '咖啡', 'M3 7h8v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm8 0h1.5a1.5 1.5 0 0 1 0 3H11M2 14h12M7 2c-2 2 3 2 1 4'], ['mail', '邮件', 'M2 4h12v8H2zm0 0 6 4.6L14 4'], ['compass', '指南针', 'M14 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-4-2-1.3 2.7L6 10l1.3-2.7z'], ['factory', '工厂', 'M2 14V3h3v5l5-3v3l4-2v8zm7 0v-3h2v3'],
  ['heart', '爱心', 'M8 13 2.8 8a3.3 3.3 0 0 1 4.7-4.7L8 4l.5-.7A3.3 3.3 0 0 1 13.2 8z'], ['bell', '通知'], ['palette', '调色板'], ['trophy', '奖杯', 'M5 2h6v5a3 3 0 0 1-6 0zm0 2H2v1a3 3 0 0 0 3 3m6-4h3v1a3 3 0 0 1-3 3m-3 2v3m-3 0h6'], ['doc-grid', '网格'], ['mode-edit', '批注'], ['flow', '流程图'],
  ['library-document', '文档'], ['outline', '清单'], ['reading', '书籍'], ['board', '画板'], ['image', '图片'], ['sparkle', '闪光'],
]
const titleArt = Object.fromEntries(titleGlyphs.filter(([, , path]) => path).map(([id, , path]) => [id, wrap(`<path d="${path}"/>`)]))
titleArt['emoji-face'] = wrap('<circle cx="8" cy="8" r="6"/><path d="M5.5 9.4a2.8 2.8 0 0 0 5 0M5.7 6h.1m4.4 0h.1"/>')
titleArt.paw = wrap('<path d="M4.6 12c0-1.5 1.7-3.5 3.4-3.5s3.4 2 3.4 3.5c0 1.1-1 1.8-2.1 1.4a4.3 4.3 0 0 0-2.6 0c-1.1.4-2.1-.3-2.1-1.4Z"/><ellipse cx="3.8" cy="7" rx="1.2" ry="1.6"/><ellipse cx="12.2" cy="7" rx="1.2" ry="1.6"/><ellipse cx="6.6" cy="4.6" rx="1.1" ry="1.7"/><ellipse cx="9.4" cy="4.6" rx="1.1" ry="1.7"/>')
titleArt.fruit = wrap('<path d="M8 5c-4-2.7-6.8.9-4.6 5.8C5 14.3 6.7 13.4 8 13c1.3.4 3 .9 4.6-2.2C14.8 5.9 12 2.3 8 5Zm0 0C7.8 3.7 8.4 2.2 10.7 2"/>')
titleArt['remove-icon'] = wrap('<path d="M2 2l12 12M2 8c1.1-1.6 2.5-2.8 4.2-3.3m2.2-.4c2.2.2 4 1.7 5.6 3.7-.5.7-1.1 1.3-1.7 1.8M9.6 11.5C6.6 12.3 4 10.7 2 8"/>')
const tones = [['peach', '蜜桃'], ['sunset', '暖橙'], ['rose', '玫瑰'], ['grape', '紫藤'], ['aurora', '极光'], ['ocean', '海蓝'], ['mint', '薄荷'], ['forest', '森林']]
const emojiSections = [
  ['最近', 'clock', '笑脸'], ['表情符号', 'emoji-face', '笑脸', '人体'], ['动物', 'paw', '野生动物'], ['食物', 'fruit', '食物饮料'],
  ['地点', 'share-globe', '旅游地点'], ['活动', 'game', '个人活动'], ['物件', 'bulb', '物件'], ['符号', 'block-code', '人的符号', '旗帜'],
]
const gradient = tone => `linear-gradient(135deg,var(--ld-cover-${tone}-from),var(--ld-cover-${tone}-to))`

export function createDesktopHeaderDetails({ el, paperHost, titleInput, paperHeader, paperHeading, paperTitle, paperMetaRow, paperMeta, membersButton }) {
  const document = el.ownerDocument
  let state = {}, disposed = false, factsSignature = ''
  const makeButton = (label, className, action) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = className
    button.textContent = label
    button.addEventListener('click', action)
    return button
  }
  const titleActions = document.createElement('div')
  titleActions.className = 'lark-doc-paper-title-actions'
  const addFeedback = document.createElement('span')
  addFeedback.setAttribute('role', 'status')
  const chooseIcon = makeButton('添加图标', 'lark-doc-paper-title-action', event => {
    if (!el.closest('.lark-doc[data-theme-preset="feishu"]')) return toggleIconPicker(event)
    if (!disposed && state.open && chooseIcon.isConnected && currentIcon === null) saveIcon(isEmojiGlyph('🐴') ? '🐴' : '🌳', true)
  })
  chooseIcon.prepend(iconNode('add-title-icon', 16))
  const addCover = makeButton('添加封面', 'lark-doc-paper-title-action', () => state.addTitleCover?.())
  addCover.prepend(iconNode('image', 16))
  const restoreInformation = makeButton('显示文档信息', 'lark-doc-paper-title-action', () => {
    informationHidden = false
    savePaperInformation()
    update(state)
    paperSettingsTrigger.focus({ preventScroll: true })
  })
  restoreInformation.prepend(iconNode('document-details', 16))
  const titleIcon = makeButton('', 'lark-doc-paper-title-icon', toggleIconPicker)
  titleIcon.setAttribute('aria-label', '更换图标')
  for (const trigger of [chooseIcon, titleIcon]) {
    trigger.setAttribute('aria-haspopup', 'dialog')
    trigger.setAttribute('aria-expanded', 'false')
    trigger.addEventListener('keydown', dismissPickerOnEscape)
    trigger.addEventListener('focusout', dismissPickerOnBlur)
  }
  const picker = document.createElement('div')
  picker.className = 'lark-doc-paper-icon-picker'
  picker.setAttribute('role', 'dialog')
  picker.setAttribute('aria-label', '选择文档图标')
  const feedback = document.createElement('p')
  feedback.setAttribute('role', 'status')
  const removeIcon = makeButton('移除', 'lark-doc-paper-icon-remove', () => saveIcon(null))
  removeIcon.prepend(iconNode('remove-icon', 16, '', titleArt))
  const pickerHeader = document.createElement('div'), pickerTools = document.createElement('div')
  const pickerResults = document.createElement('div'), categoryBar = document.createElement('div')
  const search = document.createElement('input'), searchBox = document.createElement('label')
  pickerHeader.className = 'lark-doc-paper-icon-header'
  pickerTools.className = 'lark-doc-paper-icon-tools'
  pickerResults.className = 'lark-doc-paper-icon-results'
  categoryBar.className = 'lark-doc-paper-icon-categories'
  search.type = 'search'
  search.placeholder = '搜索'
  search.setAttribute('aria-label', '搜索表情')
  searchBox.append(iconNode('search', 17), search)
  const emojiTab = makeButton('表情符号', '', () => selectTab(true))
  const iconTab = makeButton('图标', '', () => selectTab(false))
  const random = makeButton('', '', () => {
    const choices = availableEmoji().filter(item => item.glyph !== currentIcon)
    const choice = choices[Math.floor(Math.random() * choices.length)]
    if (choice) saveIcon(choice.glyph)
  })
  random.setAttribute('aria-label', '随机选择表情')
  random.appendChild(iconNode('shuffle', 17))
  pickerHeader.append(emojiTab, iconTab, removeIcon)
  pickerTools.append(searchBox, random)
  categoryBar.setAttribute('role', 'group')
  categoryBar.setAttribute('aria-label', '表情分类')
  picker.append(pickerHeader, pickerTools, categoryBar, pickerResults, feedback)
  let pickerAnchor, iconRequest, currentIcon, currentGlyph, catalog, category = emojiSections[0], emojiMode = true
  let tone = tones[0][0]
  let recent = []

  function availableEmoji() {
    if (!catalog) return []
    return search.value.trim() ? catalog.searchEmoji(search.value) : category.slice(2).flatMap(name => catalog.searchEmoji('', name))
  }

  for (const section of emojiSections) {
    const [label, icon] = section
    const button = makeButton('', '', () => { category = section; search.value = ''; renderPickerResults() })
    button.setAttribute('aria-label', label)
    button.title = label
    button.appendChild(iconNode(icon, 19, '', titleArt))
    categoryBar.appendChild(button)
  }

  const toneLabel = document.createElement('p'), toneRow = document.createElement('div')
  toneLabel.textContent = '选择颜色'
  toneRow.className = 'lark-doc-paper-icon-tones'
  toneRow.setAttribute('role', 'group')
  toneRow.setAttribute('aria-label', '选择颜色')
  for (const [value, label] of tones) {
    const button = makeButton('', '', () => { tone = value; paintTones() })
    button.setAttribute('aria-label', label)
    button.title = label
    button.style.backgroundImage = gradient(value)
    toneRow.appendChild(button)
  }
  function paintTones() {
    Array.from(toneRow.children).forEach((button, index) => button.setAttribute('aria-pressed', String(tones[index][0] === tone)))
  }

  function iconGrid(options, emoji, label) {
    const section = document.createElement('div'), grid = document.createElement('div')
    if (label) {
      const heading = document.createElement('p')
      heading.textContent = label
      section.appendChild(heading)
    }
    grid.className = `lark-doc-paper-icon-options${emoji ? '' : ' is-glyphs'}`
    for (const [value, name] of options) {
      const button = makeButton(emoji ? value : '', '', () => saveIcon(emoji || tone === tones[0][0] ? value : `${value}@${tone}`))
      button.setAttribute('aria-label', name)
      button.title = name
      button.setAttribute('aria-pressed', String(value === currentGlyph))
      if (!emoji) button.appendChild(iconNode(value, 20, '', titleArt))
      grid.appendChild(button)
    }
    section.appendChild(grid)
    return section
  }

  function renderPickerResults() {
    pickerTools.hidden = categoryBar.hidden = !emojiMode
    emojiTab.setAttribute('aria-pressed', String(emojiMode))
    iconTab.setAttribute('aria-pressed', String(!emojiMode))
    replaceChildren(pickerResults)
    pickerResults.scrollTop = 0
    if (!emojiMode) { paintTones(); pickerResults.append(toneLabel, toneRow, iconGrid(titleGlyphs, false, '选择图标')); return }
    if (!catalog) return
    const results = availableEmoji()
    random.disabled = !results.some(item => item.glyph !== currentIcon)
    if (!search.value.trim() && category === emojiSections[0] && recent.length) {
      pickerResults.appendChild(iconGrid(recent.map(glyph => [glyph, catalog.findEmojiByGlyph(glyph).label]), true, '最近'))
    }
    if (results.length) pickerResults.appendChild(iconGrid(results.map(({ glyph, label }) => [glyph, label]), true, search.value.trim() ? '' : category === emojiSections[0] ? '表情符号' : category[0]))
    else pickerResults.appendChild(makeEmptyResults())
    for (const button of categoryBar.children) button.setAttribute('aria-pressed', String(!search.value.trim() && button.getAttribute('aria-label') === category[0]))
  }

  function makeEmptyResults() {
    const empty = document.createElement('p')
    empty.textContent = '没有匹配的表情'
    return empty
  }

  function selectTab(nextEmojiMode) {
    emojiMode = nextEmojiMode
    renderPickerResults()
  }

  search.addEventListener('input', event => { if (!event.isComposing) renderPickerResults() })
  search.addEventListener('compositionend', renderPickerResults)

  async function toggleIconPicker(event) {
    if (!state.writeTitleIcon || !state.open) return
    if (pickerAnchor) { closeIconPicker(true); return }
    if (iconRequest) return
    closeAuthors()
    closePersonCard()
    paperSettings.open = false
    pickerAnchor = event.currentTarget
    const anchor = pickerAnchor
    pickerAnchor.setAttribute('aria-expanded', 'true')
    removeIcon.hidden = currentIcon === null
    setText(feedback, '')
    search.value = ''
    category = emojiSections[0]
    tone = currentIcon?.split('@')[1] || tones[0][0]
    random.disabled = !catalog
    selectTab(!titleGlyphs.some(([value]) => value === currentGlyph))
    paperHeader.appendChild(picker)
    placeMenu(picker, pickerAnchor)
    const activeTab = emojiMode ? emojiTab : iconTab
    activeTab.focus({ preventScroll: true })
    if (catalog) return
    try {
      const nextCatalog = await import('../core/emoji/catalog')
      if (pickerAnchor !== anchor || catalog) return
      catalog = nextCatalog
      if (emojiMode) renderPickerResults()
    } catch { if (pickerAnchor === anchor) setText(feedback, '表情加载失败，请关闭后重试。') }
  }

  function closeIconPicker(restoreFocus = false) {
    if (!pickerAnchor) return
    pickerAnchor.setAttribute('aria-expanded', 'false')
    pickerAnchor = null
    picker.remove()
    if (restoreFocus) (currentIcon === null ? chooseIcon : titleIcon).focus({ preventScroll: true })
  }

  async function saveIcon(value, direct = false) {
    if (iconRequest || (!direct && !pickerAnchor) || !state.writeTitleIcon) return
    addFeedback.remove()
    const request = iconRequest = {}
    picker.setAttribute('aria-busy', 'true')
    let saved = false
    try { saved = await state.writeTitleIcon(value) === true } catch { /* Keep the picker available to retry. */ }
    if (iconRequest !== request) return
    iconRequest = null
    picker.removeAttribute('aria-busy')
    if (direct) {
      if (!saved && chooseIcon.isConnected) {
        addFeedback.textContent = '图标未能保存，请重试。'
        titleActions.append(addFeedback)
      } else if (saved && titleIcon.isConnected) titleIcon.focus({ preventScroll: true })
      return
    }
    if (saved) {
      if (catalog?.findEmojiByGlyph(value)) recent = [value, ...recent.filter(glyph => glyph !== value)].slice(0, 10)
      closeIconPicker(true)
    }
    else if (pickerAnchor) setText(feedback, '图标未能保存，请重试。')
  }

  function dismissPickerOnEscape(event) {
    if (pickerAnchor && event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) {
      event.stopPropagation()
      closeIconPicker(true)
    }
  }

  function dismissPickerOnBlur(event) {
    const next = event.relatedTarget
    if (pickerAnchor && next && !picker.contains(next) && !pickerAnchor.contains(next)) closeIconPicker()
  }

  picker.addEventListener('keydown', dismissPickerOnEscape)
  picker.addEventListener('focusout', dismissPickerOnBlur)
  const paperSettings = document.createElement('details'), paperSettingsTrigger = document.createElement('summary'), paperSettingsMenu = document.createElement('div')
  paperSettings.className = 'lark-doc-paper-info-settings'
  paperSettingsTrigger.setAttribute('aria-label', '选择要展示的文档信息')
  paperSettingsTrigger.appendChild(iconNode('document-details', 16))
  paperSettingsMenu.className = 'lark-doc-paper-info-menu'
  paperSettingsMenu.setAttribute('aria-label', '文档信息显示选项')
  const paperSettingsTitle = document.createElement('p')
  paperSettingsTitle.textContent = '选择要展示的文档信息'
  paperSettingsMenu.appendChild(paperSettingsTitle)
  paperSettings.append(paperSettingsTrigger, paperSettingsMenu)
  let paperSettingsCloseTimer
  paperSettingsTrigger.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') paperSettings.open = true
  })
  paperSettingsTrigger.addEventListener('click', event => {
    if (event.pointerType === 'mouse' || (!event.pointerType && event.detail && document.defaultView.matchMedia?.('(hover: hover)')?.matches)) event.preventDefault()
  })
  paperSettings.addEventListener('pointerenter', () => clearTimeout(paperSettingsCloseTimer))
  paperSettings.addEventListener('pointerleave', event => {
    if (event.pointerType !== 'mouse' || !paperSettings.open) return
    clearTimeout(paperSettingsCloseTimer)
    paperSettingsCloseTimer = setTimeout(() => {
      if (!paperSettings.querySelector(':focus-visible')) paperSettings.open = false
    }, 160)
  })
  paperSettings.addEventListener('toggle', () => {
    if (!paperSettings.open) return
    closeAuthors()
    closePersonCard()
    const anchor = paperSettingsTrigger.getBoundingClientRect()
    const { width, height } = paperSettingsMenu.getBoundingClientRect()
    if (anchor.left >= width + MENU_MARGIN + MENU_GAP) {
      paperSettingsMenu.style.left = `${anchor.left - width - MENU_GAP}px`
      const center = anchor.top + (anchor.height - height) / 2
      paperSettingsMenu.style.top = `${Math.max(MENU_MARGIN, Math.min(center, document.defaultView.innerHeight - height - MENU_MARGIN))}px`
    } else placeMenu(paperSettingsMenu, paperSettingsTrigger)
  })
  paperSettings.addEventListener('keydown', event => {
    if (event.key === 'Escape' && paperSettings.open) { event.stopPropagation(); paperSettings.open = false; paperSettingsTrigger.focus() }
  })
  const dismissPaperSettings = event => {
    const target = event.composedPath?.()[0] || event.target
    const root = paperHeader.getRootNode()
    if (root.mode === 'closed' && target === root.host) return
    if (!paperSettings.contains(target)) paperSettings.open = false
    if (pickerAnchor && !picker.contains(target) && !pickerAnchor.contains(target)) closeIconPicker()
    if (!authorPanel.contains(target) && !editAuthors.contains(target)) closeAuthors()
    if (personAnchor && !personCard.contains(target) && !personAnchor.contains(target)) closePersonCard()
  }
  paperSettings.ownerDocument.addEventListener('pointerdown', dismissPaperSettings)
  let metadataRequest, paperScope, paperInformationKey, informationHidden = false, visibleInformation
  const paperFields = [['author', '作者'], ['createdAt', '创建时间'], ['visitors', '访问人数'], ['visits', '访问次数'],
    ['likes', '点赞总数'], ['comments', '评论总数'], ['modifiedAt', '最近修改时间']]
  function savePaperInformation() {
    if (!paperInformationKey) return
    try {
      document.defaultView.localStorage.setItem(paperInformationKey, JSON.stringify({ fields: [...visibleInformation], hidden: informationHidden }))
    } catch (_) { /* 存储不可用时继续使用当前页面的选择。 */ }
  }
  function restorePaperInformation(docId, actorId) {
    paperInformationKey = docId && actorId ? `lark-doc:paper-information:${paperScope}` : null
    visibleInformation = new Set(['author', 'modifiedAt'])
    informationHidden = false
    if (!paperInformationKey) return
    try {
      const saved = JSON.parse(document.defaultView.localStorage.getItem(paperInformationKey))
      if (!Array.isArray(saved?.fields)) return
      visibleInformation = new Set(paperFields.map(([field]) => field).filter(field => saved.fields.includes(field)))
      informationHidden = saved.hidden === true
    } catch (_) { /* 保留默认显示设置。 */ }
  }
  const paperChoices = paperFields.map(([field, text]) => {
    const label = document.createElement('label'), input = document.createElement('input'), indicator = document.createElement('span')
    input.type = 'checkbox'
    indicator.className = 'lark-doc-paper-info-eye'
    const show = iconNode('visibility', 16), hide = iconNode('visibility-off', 16)
    indicator.append(show, hide)
    input.addEventListener('change', () => {
      if (input.checked) visibleInformation.add(field); else visibleInformation.delete(field)
      savePaperInformation()
      update(state)
    })
    label.append(input, document.createTextNode(text), indicator); paperSettingsMenu.appendChild(label)
    return input
  })
  const hideInformation = document.createElement('button')
  hideInformation.type = 'button'
  hideInformation.textContent = '隐藏文档信息'
  hideInformation.addEventListener('click', () => {
    informationHidden = true
    savePaperInformation()
    paperSettings.open = false
    update(state)
    restoreInformation.focus({ preventScroll: true })
  })
  paperSettingsMenu.appendChild(hideInformation)
  const authorGroup = document.createElement('div'), authorNames = document.createElement('span')
  authorGroup.className = 'lark-doc-paper-authors'
  authorNames.className = 'lark-doc-paper-author-names'
  const editAuthors = makeButton('', 'lark-doc-paper-authors-edit', toggleAuthors)
  editAuthors.setAttribute('aria-label', '编辑作者')
  editAuthors.setAttribute('aria-haspopup', 'dialog')
  editAuthors.setAttribute('aria-expanded', 'false')
  editAuthors.append(iconNode('mode-edit', 14))
  authorGroup.append(authorNames)
  const authorPanel = document.createElement('div'), authorSearch = document.createElement('input')
  const authorOptions = document.createElement('div'), authorStatus = document.createElement('p')
  authorPanel.className = 'lark-doc-paper-author-picker'
  authorPanel.setAttribute('role', 'dialog')
  authorPanel.setAttribute('aria-label', '编辑文档作者')
  authorSearch.type = 'search'
  authorSearch.placeholder = '添加作者'
  authorSearch.setAttribute('aria-label', '添加作者')
  authorOptions.className = 'lark-doc-paper-author-options'
  authorStatus.setAttribute('role', 'status')
  authorPanel.append(authorSearch, authorOptions, authorStatus)
  let authorState, authorRequest, authorSignature
  const personCard = document.createElement('div')
  personCard.className = 'lark-doc-paper-person-card'
  personCard.setAttribute('role', 'dialog')
  personCard.setAttribute('aria-label', '人员信息')
  personCard.tabIndex = -1
  let personAnchor, personViewportEvents, personButtons = new Map()

  function authorBadge(name) {
    const badge = document.createElement('span')
    badge.className = 'lark-doc-document-author-avatar'
    badge.setAttribute('aria-hidden', 'true')
    badge.textContent = Array.from(name).slice(-2).join('')
    return badge
  }

  let personId, personDetails
  function authorProfile(source, id) {
    return id && source.headerAction && source.documentMetadata?.authors?.find?.(person => person?.id === id)
  }
  function authorDetails(profile) {
    return profile && JSON.stringify([profile.name, profile.signature, profile.department])
  }
  function closePersonCard(restoreFocus = false) {
    if (!personAnchor) return
    const anchor = personAnchor
    personAnchor = null
    personId = personDetails = null
    personViewportEvents.abort()
    anchor.setAttribute('aria-expanded', 'false')
    personCard.remove()
    if (restoreFocus && anchor.isConnected) anchor.focus({ preventScroll: true })
  }

  function positionPersonCard(event) {
    if (!personAnchor || event?.target === personCard) return
    const box = personAnchor.getBoundingClientRect()
    if (!personAnchor.isConnected || box.bottom < 0 || box.top > document.defaultView.innerHeight) closePersonCard()
    else placeMenu(personCard, box)
  }

  function togglePersonCard(anchor, name, role, id) {
    if (personAnchor === anchor) { closePersonCard(true); return }
    closePersonCard()
    closeAuthors()
    closeIconPicker()
    paperSettings.open = false
    const details = document.createElement('div'), label = document.createElement('strong'), relation = document.createElement('span')
    label.textContent = name
    relation.textContent = role
    details.append(label, relation)
    const profile = authorProfile(state, id)
    personId = id
    personDetails = authorDetails(profile)
    if (profile) {
      const status = document.createElement('span')
      status.setAttribute('role', 'status')
      const actionButton = (label, action, data) => {
        const button = makeButton(label, 'lark-doc-person-action', async () => {
          const run = state.headerAction?.(action)
          if (!run || !button.isConnected || button.disabled) return
          button.disabled = true
          let ok = false
          try { ok = await run({ authorId: id, ...data?.() }) === true } catch { /* 保留输入 */ }
          if (!button.isConnected) return
          status.textContent = ok ? (action === 'author-signature' ? '已保存' : '') : '操作未确认'
          button.disabled = false
        })
        button.disabled = !state.headerAction(action)
        details.append(button)
      }
      if (state.currentUser?.id === id && state.headerAction('author-signature')) {
        const input = document.createElement('input')
        input.setAttribute('aria-label', '签名')
        input.value = profile.signature || ''
        details.append(input)
        actionButton('保存签名', 'author-signature', () => ({ signature: input.value.trim() }))
      } else if (profile.signature) details.append(String(profile.signature))
      if (profile.department) details.append('部门 · ' + profile.department)
      actionButton('消息', 'author-message')
      actionButton('OKR 查看详情', 'author-okr')
      actionButton('复制个人链接', 'author-copy-link')
      details.append(status)
    }
    replaceChildren(personCard, authorBadge(name), details)
    personAnchor = anchor
    anchor.setAttribute('aria-expanded', 'true')
    paperHeader.appendChild(personCard)
    personViewportEvents = new document.defaultView.AbortController()
    const { signal } = personViewportEvents, root = paperHeader.getRootNode()
    document.defaultView.addEventListener('resize', positionPersonCard, { signal })
    document.addEventListener('scroll', positionPersonCard, { capture: true, signal })
    if (root !== document) root.addEventListener('scroll', positionPersonCard, { capture: true, signal })
    positionPersonCard()
    personCard.focus({ preventScroll: true })
  }

  function dismissPersonCardOnEscape(event) {
    if (!personAnchor || event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return
    event.stopPropagation()
    closePersonCard(true)
  }

  function dismissPersonCardOnBlur(event) {
    const next = event.relatedTarget
    if (personAnchor && next && next !== personAnchor && !personCard.contains(next)) closePersonCard()
  }

  personCard.addEventListener('keydown', dismissPersonCardOnEscape)
  personCard.addEventListener('focusout', dismissPersonCardOnBlur)

  function closeAuthors(restoreFocus = false) {
    if (!authorPanel.isConnected) return
    authorPanel.remove()
    editAuthors.setAttribute('aria-expanded', 'false')
    if (restoreFocus && editAuthors.isConnected) editAuthors.focus({ preventScroll: true })
  }

  function toggleAuthors() {
    if (!authorState || !editAuthors.isConnected) return
    if (authorPanel.isConnected) { closeAuthors(true); return }
    closePersonCard()
    closeIconPicker()
    paperSettings.open = false
    setText(authorStatus, '')
    authorSearch.value = ''
    paperHeader.appendChild(authorPanel)
    editAuthors.setAttribute('aria-expanded', 'true')
    renderAuthorOptions()
    authorSearch.focus({ preventScroll: true })
  }

  function renderAuthorOptions() {
    if (!authorState || !authorPanel.isConnected) return
    const { selected, candidates } = authorState
    const query = authorSearch.value.trim().toLowerCase()
    const visible = query ? [...new Map([...selected, ...candidates].map(person => [person.id, person])).values()]
      .filter(person => `${person.name} ${person.id}`.toLowerCase().includes(query)) : selected
    replaceChildren(authorOptions, ...visible.map(({ id, name }) => {
      const chosen = selected.some(person => person.id === id)
      const option = makeButton(name, 'lark-doc-paper-author-option', () => saveAuthor(id))
      option.setAttribute('aria-pressed', String(chosen))
      option.disabled = !!authorRequest
      option.prepend(authorBadge(name))
      if (chosen) option.append(iconNode('check', 15))
      return option
    }))
    if (!visible.length) {
      const message = document.createElement('p')
      message.textContent = query ? '没有匹配的作者' : '搜索用户以添加作者'
      authorOptions.appendChild(message)
    }
    placeMenu(authorPanel, authorGroup)
  }

  async function saveAuthor(id) {
    if (authorRequest || !authorState || !authorPanel.isConnected) return
    const request = authorRequest = {}
    const ids = authorState.selected.map(person => person.id)
    setText(authorStatus, '')
    renderAuthorOptions()
    authorSearch.focus({ preventScroll: true })
    let saved = false
    try { saved = await state.writeDocumentAuthors(ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id]) }
    catch { /* The current selection stays visible until the host accepts a change. */ }
    if (request !== authorRequest) return
    authorRequest = null
    if (!authorPanel.isConnected) return
    if (!saved) setText(authorStatus, '作者保存失败，请重试。')
    renderAuthorOptions()
  }

  authorSearch.addEventListener('input', event => { if (!event.isComposing) renderAuthorOptions() })
  authorSearch.addEventListener('compositionend', renderAuthorOptions)
  const dismissAuthorsOnEscape = event => {
    if (authorPanel.isConnected && event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) {
      event.stopPropagation()
      closeAuthors(true)
    }
  }
  authorPanel.addEventListener('keydown', dismissAuthorsOnEscape)
  editAuthors.addEventListener('keydown', dismissAuthorsOnEscape)
  authorPanel.addEventListener('focusout', event => {
    if (event.relatedTarget && !authorPanel.contains(event.relatedTarget) && event.relatedTarget !== editAuthors) closeAuthors()
  })

  const peers = document.createElement('div')
  peers.className = 'lark-doc-online-peers'
  peers.setAttribute('aria-label', '在线协作者')
  let peerSignature = ''

  function stopMetadata() {
    const ticket = metadataRequest
    metadataRequest = null
    clearTimeout(ticket?.timer)
    ticket?.off?.()
  }

  function onMetadataChange(ticket, change) {
    if (disposed || metadataRequest !== ticket) return
    if (change && !ticket.denied) {
      ticket.editors.add(change.editorId)
      if (ticket.editors.size > 100) ticket.editors.delete(ticket.editors.values().next().value)
      if (!ticket.modifiedAt || Date.parse(change.committedAt) > Date.parse(ticket.modifiedAt)) ticket.modifiedAt = change.committedAt
      update(state)
      return
    }
    ticket.dirty = true
    if (!ticket.pending) {
      clearTimeout(ticket.timer)
      ticket.timer = setTimeout(() => { void readMetadata(ticket) }, 1000)
    }
  }

  async function readMetadata(ticket) {
    ticket.timer = null
    if (metadataRequest !== ticket) return
    ticket.pending = true
    ticket.dirty = false
    try {
      const value = await ticket.read()
      if (metadataRequest === ticket && value) { ticket.value = value; ticket.denied = false; update(state) }
    } catch (error) {
      if (metadataRequest === ticket && [401, 403, 404].includes(error?.status)) {
        ticket.denied = true; ticket.value = null; ticket.modifiedAt = null; ticket.editors.clear()
        update(state)
      }
    } finally {
      ticket.pending = false
      if (ticket.dirty) onMetadataChange(ticket)
    }
  }

  let summary, summarySource, summaryHidden = false
  function updateSummary(next) {
    const changed = state.mobileContextKey !== next.mobileContextKey || state.mobileHostHandler !== next.mobileHostHandler ||
      state.mobileAuthority !== next.mobileAuthority || summarySource !== next.documentMetadata?.summary
    summarySource = next.documentMetadata?.summary
    if (changed) summaryHidden = false
    const visible = next.open && next.summaryEnabled && !next.translationMode?.open && !summaryHidden
    if (!visible || changed || state.compactHeader !== next.compactHeader) {
      summary?.remove()
      summary = null
    }
    if (!visible) return
    if (summary) return summary.sync(next)
    const block = document.createElement('section')
    block.className = 'lark-doc-document-summary'
    block.setAttribute('aria-label', 'AI 速览')
    const body = document.createElement('p'), status = document.createElement('span')
    status.setAttribute('role', 'status')
    let text = typeof next.documentMetadata?.summary === 'string' ? next.documentMetadata.summary : ''
    let pending
    const sync = current => {
      const canUpdate = !!current.headerAction?.('document-summary')
      if (!canUpdate && pending) {
        pending = null
        status.textContent = ''
      }
      refresh.disabled = !!pending || !canUpdate
      copy.disabled = !!pending || !text.trim() || !current.copySummary
    }
    const expand = makeButton('展开', '', () => {
      expand.hidden = true
      body.hidden = refresh.hidden = copy.hidden = false
      block.classList.add('is-expanded')
      if (!text.trim() && !refresh.disabled) refresh.click()
      if (!refresh.disabled) refresh.focus()
      else close.focus()
    })
    const refresh = makeButton('更新', '', async () => {
      const run = state.headerAction?.('document-summary')
      if (!run || summary?.block !== block || refresh.disabled) return
      if (document.activeElement === refresh) close.focus()
      const request = pending = {}
      sync(state)
      status.textContent = '正在生成 AI 速览...'
      let result
      try { result = await run() } catch { /* 保留原摘要 */ }
      if (summary?.block !== block || !block.isConnected || pending !== request) return
      if (typeof result?.text === 'string' && result.text.trim()) {
        text = body.textContent = result.text
        status.textContent = ''
      } else status.textContent = '更新失败'
      pending = null
      sync(state)
    })
    const copy = makeButton('复制', '', async () => {
      if (summary?.block !== block || copy.disabled) return
      const original = text
      let copied = false
      try { copied = await state.copySummary?.(text) } catch { /* 复制被拒绝 */ }
      if (summary?.block === block && original === text && !pending) status.textContent = copied ? '已复制' : '复制失败'
    })
    const close = makeButton('关闭', '', () => {
      if (summary?.block !== block) return
      summary.remove(); summary = null; summaryHidden = true
      if (state.compactHeader) paperTitle.focus()
      else titleInput.focus()
    })
    body.textContent = text
    body.hidden = refresh.hidden = copy.hidden = true
    for (const [button, icon] of [[refresh, 'refresh'], [copy, 'copy'], [close, 'close']]) {
      const label = document.createElement('span')
      label.className = 'sr-only'
      label.textContent = button.textContent
      button.setAttribute('aria-label', label.textContent)
      replaceChildren(button, iconNode(icon, 16), label)
    }
    sync(next)
    block.append('AI 速览', body, status, expand, refresh, copy, close)
    const tips = bindHoverTips(block)
    summary = { block, sync, remove() { tips.destroy(); block.remove() } }
    if (next.compactHeader) paperMetaRow.after(block)
    else paperHost?.insertBefore(block, paperHost.querySelector('.lark-doc-editor-content'))
  }

  function update(next) {
    updateSummary(next)
    if (state.mobileContextKey !== next.mobileContextKey || state.mobileHostHandler !== next.mobileHostHandler ||
      state.mobileAuthority !== next.mobileAuthority || (personAnchor &&
        personDetails !== authorDetails(authorProfile(next, personId)))) closePersonCard()
    state = next
    if (!state.open || !state.compactHeader) {
      paperMetaRow.hidden = false
      clearTimeout(paperSettingsCloseTimer)
      paperSettings.open = false
      closeIconPicker()
      closePersonCard()
      closeAuthors(); authorState = null
      iconRequest = null; picker.removeAttribute('aria-busy')
      stopMetadata(); factsSignature = ''; paperSettings.remove(); peers.remove(); titleActions.remove(); titleIcon.remove()
      return
    }
    const online = [...new Map((state.collaborationUsers || []).filter(user => user.id && user.name && user.avatarVisible !== false)
      .map(user => [user.id, user])).values()]
    const peerList = online.length > 1 ? online : []
    const limit = state.peerLimit ?? 4
    const signature = JSON.stringify([limit, peerList.map(user => [user.id, user.name, user.colorIndex])])
    if (peerSignature !== signature) {
      peerSignature = signature
      replaceChildren(peers, ...peerList.slice(0, limit).map(user => {
        const avatar = document.createElement('span'), tip = document.createElement('span')
        avatar.className = `lark-doc-online-peer lark-doc-peer-color-${[0, 1, 2].includes(user.colorIndex) ? user.colorIndex : 0}`
        avatar.tabIndex = 0
        avatar.setAttribute('aria-label', `${user.name}，在线`)
        tip.className = 'lark-doc-header-tip'; tip.setAttribute('aria-hidden', 'true'); tip.textContent = user.name
        avatar.append(document.createTextNode(Array.from(user.name).slice(0, 2).join('')), tip)
        return avatar
      }))
      if (peerList.length > limit) peers.append(document.createTextNode(`+${peerList.length - limit}`))
    }
    if (peerList.length) { if (peers.nextSibling !== membersButton) el.insertBefore(peers, membersButton) } else peers.remove()

    const authority = state.mobileAuthority
    const tenant = typeof authority?.getScope === 'function' ? authority.getScope()?.tenantId : null
    const scope = JSON.stringify([tenant ?? null, state.currentDocumentId, state.currentUser?.id])
    if (paperScope !== scope) {
      clearTimeout(paperSettingsCloseTimer)
      closeIconPicker()
      closePersonCard()
      closeAuthors(); authorState = null; authorRequest = null
      iconRequest = null; picker.removeAttribute('aria-busy')
      recent = []
      paperScope = scope
      stopMetadata()
      restorePaperInformation(state.currentDocumentId, state.currentUser?.id)
      paperSettings.open = false
    }
    if (!state.readDocumentMetadata) stopMetadata()
    else if (!metadataRequest || metadataRequest.key !== state.mobileContextKey || metadataRequest.authority !== authority) {
      stopMetadata()
      const ticket = metadataRequest = { key: state.mobileContextKey, authority, read: state.readDocumentMetadata, editors: new Set() }
      ticket.off = state.subscribeDocumentMetadata?.(change => onMetadataChange(ticket, change))
      void readMetadata(ticket)
    }
    const information = metadataRequest?.value
    const metadata = state.documentMetadata || {}
    const canEditDetails = state.documentDetailsEditable ?? !state.readonly
    const emoji = isEmojiGlyph(metadata.titleIcon)
    const [glyph, savedTone, extra] = typeof metadata.titleIcon === 'string' ? metadata.titleIcon.split('@') : []
    const knownGlyph = extra === undefined && titleGlyphs.some(([value]) => value === glyph)
      && (savedTone === undefined || tones.some(([value]) => value === savedTone))
    const nextIcon = emoji || knownGlyph ? metadata.titleIcon : null
    if (currentIcon !== nextIcon) {
      currentIcon = nextIcon
      currentGlyph = emoji ? nextIcon : knownGlyph ? glyph : null
      titleIcon.classList.toggle('is-glyph', !!knownGlyph)
      titleIcon.style.backgroundImage = knownGlyph ? gradient(savedTone || tones[0][0]) : ''
      replaceChildren(titleIcon, ...(nextIcon === null ? [] : [emoji ? document.createTextNode(nextIcon) : iconNode(glyph, 23, '', titleArt)]))
    }
    if (!state.writeTitleIcon) {
      closeIconPicker()
      iconRequest = null; picker.removeAttribute('aria-busy')
    }
    titleIcon.disabled = !state.writeTitleIcon
    if (currentIcon !== null && titleIcon.parentNode !== paperHeading) paperHeading.insertBefore(titleIcon, paperTitle)
    else if (currentIcon === null) titleIcon.remove()
    const direct = !!el.closest('.lark-doc[data-theme-preset="feishu"]')
    if (direct) { chooseIcon.removeAttribute('aria-haspopup'); chooseIcon.removeAttribute('aria-expanded') }
    else { chooseIcon.setAttribute('aria-haspopup', 'dialog'); chooseIcon.setAttribute('aria-expanded', String(pickerAnchor === chooseIcon)) }
    syncChildren(titleActions, [{ node: chooseIcon, on: !!state.writeTitleIcon && currentIcon === null },
      { node: addCover, on: !!state.addTitleCover }, { node: restoreInformation, on: canEditDetails && informationHidden }])
    if (titleActions.childElementCount && titleActions.parentNode !== paperHeader) paperHeader.prepend(titleActions)
    else if (!titleActions.childElementCount) titleActions.remove()
    const authors = Array.isArray(metadata.authors) ? metadata.authors : [metadata.author || { id: information?.creatorId, name: information?.creatorName || information?.creatorId }]
    const canWriteAuthors = canEditDetails && typeof state.writeDocumentAuthors === 'function' &&
      (Array.isArray(metadata.authors) || !!information || !state.readDocumentMetadata) &&
      authors.every(person => !person?.name || typeof person.id === 'string')
    if (!canWriteAuthors || informationHidden || !visibleInformation.has('author')) {
      closeAuthors(); authorState = null; authorSignature = null
    } else {
      const validPerson = person => person && typeof person.id === 'string' && typeof person.name === 'string' && person.name.trim()
      authorState = { selected: authors.filter(validPerson), candidates: Array.isArray(metadata.authorCandidates) ? metadata.authorCandidates.filter(validPerson) : [] }
      const signature = JSON.stringify(authorState)
      if (signature !== authorSignature) { authorSignature = signature; renderAuthorOptions() }
    }
    const people = new Map(), authorsWithoutIds = new Set()
    for (const person of authors) {
      const name = typeof person?.name === 'string' ? person.name.trim() : ''
      if (!name) continue
      if (!person.id) authorsWithoutIds.add(name.toLowerCase())
      people.set(person.id || name, { id: person.id || name, name, edited: false })
    }
    const savedEditors = new Set(information?.editorIds || [])
    const newEditors = [...(metadataRequest?.editors || [])].filter(id => !savedEditors.has(id))
    for (const id of [...newEditors, ...savedEditors].slice(0, 100)) {
      if (!people.has(id) && !authorsWithoutIds.has(id.toLowerCase())) people.set(id, { id, name: id, edited: true })
    }
    const peopleToShow = [...people.values()]
    const liveStamp = metadataRequest?.modifiedAt
    const stamp = metadata.modifiedAt ?? (liveStamp && (!information?.updatedAt || Date.parse(liveStamp) > Date.parse(information.updatedAt))
      ? liveStamp : information?.updatedAt)
    const modified = stamp == null ? null : new Date(stamp)
    const today = new Date(), yesterday = new Date(today)
    yesterday.setDate(today.getDate() - 1)
    const bodyTime = !modified || !Number.isFinite(modified.getTime()) ? '' : modified.toDateString() === today.toDateString()
      ? '今天修改' : modified.toDateString() === yesterday.toDateString() ? '昨天修改' : `${modified.toLocaleDateString('zh-CN')}修改`
    const values = { author: peopleToShow[0]?.name || !!canWriteAuthors, modifiedAt: bodyTime, createdAt: information?.createdAt ? new Date(information.createdAt).toLocaleDateString('zh-CN') : '',
      ...information?.interaction }
    const facts = JSON.stringify([peopleToShow, values, [...visibleInformation], informationHidden, !!canWriteAuthors])
    if (facts !== factsSignature) {
      factsSignature = facts
      const nodes = []
      paperFields.forEach(([key, label], index) => {
        paperChoices[index].checked = visibleInformation.has(key)
        paperChoices[index].disabled = values[key] == null || values[key] === '' || values[key] === false
        if (informationHidden || !visibleInformation.has(key) || paperChoices[index].disabled) return
        if (key === 'author') {
          const buttons = new Map()
          for (const { id, name, edited } of peopleToShow) {
            const key = JSON.stringify([id, name, edited]), role = edited ? '编辑过正文' : '文档作者'
            let person = personButtons.get(key)
            if (!person) {
              person = makeButton('', 'lark-doc-paper-author', event => togglePersonCard(event.currentTarget, name, role, id))
              if (edited) {
                person.classList.add('is-body-editor')
                person.title = `${name} · ${role}`
              }
              person.setAttribute('aria-haspopup', 'dialog')
              person.setAttribute('aria-expanded', 'false')
              person.addEventListener('keydown', dismissPersonCardOnEscape)
              person.addEventListener('focusout', dismissPersonCardOnBlur)
              const author = document.createElement('span')
              author.className = 'lark-doc-document-author-name'
              author.textContent = name
              person.append(authorBadge(name), author)
            }
            buttons.set(key, person)
          }
          personButtons = buttons
          syncChildren(authorNames, [...buttons.values()].map(node => ({ node, on: true })))
          authorGroup.classList.toggle('is-empty', !buttons.size)
          syncChildren(authorGroup, [{ node: authorNames, on: !!buttons.size }, { node: editAuthors, on: !!canWriteAuthors }])
          if (authorGroup.childElementCount) nodes.push(authorGroup)
        } else {
          const value = document.createElement(key === 'modifiedAt' ? 'time' : 'span')
          if (key === 'modifiedAt') {
            value.className = 'lark-doc-paper-modified'
          }
          value.textContent = key === 'modifiedAt' ? values[key] : `${label} ${values[key]}`
          nodes.push(value)
        }
      })
      syncChildren(paperMeta, nodes.map(node => ({ node, on: true })))
      positionPersonCard()
    }
    const time = paperMeta.querySelector('.lark-doc-paper-modified')
    if (time && time.dateTime !== modified.toISOString()) {
      time.dateTime = modified.toISOString()
      time.title = modified.toLocaleString('zh-CN')
    }
    paperMetaRow.hidden = informationHidden
    if (!canEditDetails || informationHidden) { paperSettings.open = false; paperSettings.remove() }
    else if (paperSettings.parentNode !== paperMetaRow) paperMetaRow.prepend(paperSettings)
  }
  return { update, togglePersonCard, destroy() {
    summary?.remove(); summary = null
    disposed = true
    stopMetadata()
    clearTimeout(paperSettingsCloseTimer)
    closeIconPicker()
    closeAuthors()
    closePersonCard()
    authorRequest = null
    iconRequest = null
    document.removeEventListener('pointerdown', dismissPaperSettings)
    paperSettings.remove(); peers.remove(); titleActions.remove(); titleIcon.remove()
  } }
}
