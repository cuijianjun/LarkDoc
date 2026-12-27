import { replaceChildren } from '../utils/replaceChildren'
/**
 * Pure DOM table picker, link form, shortcut drawer and web embed popover.
 * Factories retain stable controls and attach/remove their surfaces on update().
 * Formula editing lives with its core NodeView and uses the source anchored editor.
 */

import { applyStyle, setAttr, syncChildren } from './dom'
import { iconNode } from './icon'
import { DRAWER_GROUPS } from './shortcutGroups'
import { normalizeLinkUrl } from '../core/documentOperations'
import { TRANSLATION_LANGUAGES } from './translationLanguages'

/** 表格选择器网格：9 列 × 9 行（对应 SFC 的 `v-for="n in 81"`）。 */
const GRID_COLUMNS = 9
const GRID_ROWS = 9

/**
 * `:value` —— 与 Vue 一致走 DOM property，且**只在真的变了才写**。
 * 每次 `update()` 都无脑赋值会把光标踢到末尾（输入到一半的公式会跳到行尾）。
 */
function setInputValue(input, value) {
  if (!input) return
  const text = value === null || value === undefined ? '' : String(value)
  if (input.value !== text) input.value = text
}

/** `@keydown.enter.prevent` —— 只认 Enter，阻止默认（否则弹窗内会触发按钮的隐式提交）。 */
function onEnter(node, run) {
  node.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    run()
  })
}

/**
 * 关闭钮（header 里的那枚）：`type=button` + `aria-label` + 图标。
 * 一律显式 `type="button"`，与 SFC 逐字段一致（`button.type` 会反射成属性）。
 */
function closeButtonNode(label, iconSize) {
  const button = document.createElement('button')
  button.type = 'button'
  button.setAttribute('aria-label', label)
  button.appendChild(iconNode('close', iconSize))
  return button
}

/**
 * 居中弹窗外壳：`.lark-doc-dialog-backdrop` > `section.lark-doc-dialog`。
 *
 * `@click.self` → 原生没有修饰符，比 `event.target === backdrop`：点弹窗内部时
 * target 是子节点，不关。
 */
function createDialogShell(label, onClose) {
  const backdrop = document.createElement('div')
  backdrop.className = 'lark-doc-dialog-backdrop'
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) onClose()
  })

  const section = document.createElement('section')
  section.className = 'lark-doc-dialog'
  section.setAttribute('role', 'dialog')
  section.setAttribute('aria-modal', 'true')
  section.setAttribute('aria-label', label)
  backdrop.appendChild(section)
  return { backdrop, section }
}

/**
 * `<header><strong>{title}</strong>[middle…]<button aria-label=…>×</button></header>`
 *
 * 表格选择器要在 strong 与「×」之间插一个 `span.lark-doc-table-grid-size`
 * （CSS 用 `margin-left: auto` 把它推到中间，断言量的 `sizeRightGap === 12`
 * 来自 `header` 的 `gap`），其余三个只有 strong + 关闭钮。
 */
function createDialogHeader(options) {
  const header = document.createElement('header')
  const strong = document.createElement('strong')
  strong.textContent = options.title
  const button = closeButtonNode(options.closeLabel, options.iconSize || 14)
  button.addEventListener('click', options.onClose)
  header.appendChild(strong)
  ;(options.middle || []).forEach((node) => header.appendChild(node))
  header.appendChild(button)
  return { header, button }
}

/** 手机划词翻译：只呈现 Provider 返回值，不向正文回写。 */
export function createSelectionTranslationDialog({ host, handlers = {} } = {}) {
  let destroyed = false, state = {}, choosingLanguage = false
  const call = (name, ...args) => { if (!destroyed && el.isConnected) return handlers[name]?.(...args) }
  const { backdrop: el, section } = createDialogShell('翻译', () => { if (choosingLanguage) closeLanguages(); else call('onClose') })
  el.classList.add('lark-doc-selection-translation-backdrop')
  section.classList.add('lark-doc-selection-translation')
  const { header } = createDialogHeader({ title: '翻译', closeLabel: '关闭翻译', iconSize: 20, onClose: () => call('onClose') })
  section.appendChild(header)
  const card = document.createElement('div'); card.className = 'lark-doc-selection-translation-card'
  const sourceLabel = document.createElement('span'); sourceLabel.textContent = '原文'
  const source = document.createElement('div')
  const resultLabel = document.createElement('span'); resultLabel.textContent = '译文'
  const result = document.createElement('div'); result.setAttribute('aria-live', 'polite')
  card.append(sourceLabel, source, resultLabel, result); section.appendChild(card)
  const message = document.createElement('p'); message.setAttribute('role', 'status'); section.appendChild(message)
  const action = (label, icon, run) => {
    const button = document.createElement('button'); button.type = 'button'
    button.className = 'lark-doc-selection-translation-action'
    const text = document.createElement('span'); text.textContent = label
    button.append(text, iconNode(icon, 22)); button.addEventListener('click', () => { if (!destroyed && el.isConnected && !button.disabled) run() })
    section.appendChild(button); return button
  }
  const copy = action('复制译文', 'copy', () => call('onCopy'))
  const languageButton = action('切换语种', 'translate', () => {
    choosingLanguage = true; section.hidden = true; el.appendChild(languagePage)
    languageButton.setAttribute('aria-expanded', 'true')
    languageList.scrollTop = 0
    languageClose.focus({ preventScroll: true })
  })
  languageButton.setAttribute('aria-expanded', 'false')
  const languagePage = document.createElement('section'); languagePage.className = 'lark-doc-selection-translation-languages'
  languagePage.setAttribute('role', 'dialog'); languagePage.setAttribute('aria-modal', 'true'); languagePage.setAttribute('aria-label', '将内容翻译为')
  const { header: languageHeader, button: languageClose } = createDialogHeader({ title: '将内容翻译为', closeLabel: '关闭语种选择', iconSize: 20, onClose: () => {
    if (!destroyed && choosingLanguage && languagePage.isConnected) closeLanguages()
  } })
  const languageList = document.createElement('div'); languageList.className = 'lark-doc-selection-translation-language-list'
  for (const [value, label] of TRANSLATION_LANGUAGES) {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = label; button.dataset.language = value
    button.addEventListener('click', () => {
      if (destroyed || !choosingLanguage || !languagePage.isConnected) return
      closeLanguages(); call('onLanguage', value)
    })
    languageList.appendChild(button)
  }
  languagePage.append(languageHeader, languageList)
  function closeLanguages() {
    choosingLanguage = false; languagePage.remove(); section.hidden = false; languageButton.setAttribute('aria-expanded', 'false')
    if (!destroyed && el.isConnected) languageButton.focus({ preventScroll: true })
  }
  action('翻译反馈', 'edit', () => { message.textContent = '当前文档未配置翻译反馈服务。'; message.hidden = false })
  const onKey = event => {
    if (event.key !== 'Escape' || !el.isConnected) return
    event.preventDefault()
    if (choosingLanguage) closeLanguages()
    else call('onClose')
  }
  el.ownerDocument.addEventListener('keydown', onKey)
  return {
    el,
    update(next) {
      if (destroyed) return
      state = next || {}
      source.textContent = state.source || ''; result.textContent = state.result || ''
      message.textContent = state.message || ''; message.hidden = !state.message
      result.setAttribute('aria-busy', String(!!state.busy))
      copy.disabled = !!state.busy || !state.result
      languageList.querySelectorAll('button').forEach(button => setAttr(button, 'aria-current', button.dataset.language === (state.language || 'en') ? 'true' : null))
      if (!el.parentNode) host?.appendChild(el)
    },
    destroy() { if (destroyed) return; destroyed = true; el.ownerDocument.removeEventListener('keydown', onKey); el.remove() },
  }
}

/** Import confirmation never blocks the renderer's task queue. */
export function createImportConfirmation({ host, message, fileName }) {
  const owner = host.ownerDocument, previous = owner.activeElement
  let settle, settled = false
  const result = new Promise(resolve => { settle = resolve })
  const close = accepted => {
    if (settled) return
    settled = true
    el.remove()
    if (previous?.isConnected) previous.focus({ preventScroll: true })
    settle(accepted)
  }
  const { backdrop: el, section } = createDialogShell('导入并替换正文', () => close(false))
  section.classList.add('lark-doc-import-confirm')
  const { header, button: dismiss } = createDialogHeader({ title: '导入文档', closeLabel: '取消导入', onClose: () => close(false) })
  dismiss.classList.add('lark-doc-import-confirm-close')
  const text = owner.createElement('p')
  text.id = `lark-doc-import-description-${Math.random().toString(36).slice(2)}`
  text.textContent = message
  section.setAttribute('aria-describedby', text.id)
  const file = owner.createElement('div')
  file.className = 'lark-doc-import-confirm-file'
  if (fileName) file.textContent = fileName
  const footer = owner.createElement('footer')
  const cancel = owner.createElement('button'), accept = owner.createElement('button')
  cancel.type = accept.type = 'button'
  cancel.textContent = '取消'; accept.textContent = '导入并替换'
  accept.className = 'primary'
  cancel.addEventListener('click', () => close(false))
  accept.addEventListener('click', () => close(true))
  footer.append(cancel, accept); section.appendChild(header)
  if (fileName) section.appendChild(file)
  section.append(text, footer)
  const controls = [dismiss, cancel, accept]
  el.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(false) }
    if (event.key === 'Tab') {
      event.preventDefault()
      const index = controls.indexOf(owner.activeElement)
      controls[(index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length].focus()
    }
  })
  host.appendChild(el)
  cancel.focus({ preventScroll: true })
  return { result, destroy: () => close(false) }
}

/**
 * FR-642 打印前防误触层：单一模态单选 `仅打印正文`（默认）/ `打印正文及评论`，
 * 确认才返回范围；取消 / 关闭 / Escape / 点遮罩解析 `null`，调用方不得打印。
 * 返回 Promise 形态与 `createImportConfirmation` 一致，不阻塞渲染队列。
 */
export function createPrintOptionsDialog({ host }) {
  const owner = host.ownerDocument, previous = owner.activeElement
  let settle, settled = false
  const result = new Promise(resolve => { settle = resolve })
  const close = value => {
    if (settled) return
    settled = true
    el.remove()
    if (previous?.isConnected) previous.focus({ preventScroll: true })
    settle(value)
  }
  const { backdrop: el, section } = createDialogShell('打印选项', () => close(null))
  section.classList.add('lark-doc-print-options-dialog')
  const { header, button: dismiss } = createDialogHeader({ title: '打印选项', closeLabel: '关闭打印选项', iconSize: 20, onClose: () => close(null) })
  dismiss.classList.add('lark-doc-print-options-close')
  const group = owner.createElement('div')
  group.className = 'lark-doc-print-options-group'
  group.setAttribute('role', 'radiogroup')
  group.setAttribute('aria-label', '打印范围')
  const options = [['contentOnly', '仅打印正文'], ['withComments', '打印正文及评论']]
  let selected = 'contentOnly'
  const radios = options.map(([value, label], index) => {
    const row = owner.createElement('label')
    row.className = 'lark-doc-print-options-option'
    const input = owner.createElement('input')
    input.type = 'radio'
    input.name = 'lark-doc-print-options-scope'
    input.value = value
    input.checked = index === 0
    input.addEventListener('change', () => { if (input.checked) selected = value })
    const text = owner.createElement('span')
    text.textContent = label
    row.append(input, text)
    group.appendChild(row)
    return input
  })
  const footer = owner.createElement('footer')
  footer.className = 'lark-doc-print-options-footer'
  const actions = owner.createElement('div')
  actions.className = 'lark-doc-print-options-actions'
  const cancel = owner.createElement('button'), confirm = owner.createElement('button')
  cancel.type = confirm.type = 'button'
  cancel.textContent = '取消'; cancel.className = 'lark-doc-print-options-cancel'
  confirm.textContent = '确认'; confirm.className = 'primary lark-doc-print-options-confirm'
  cancel.addEventListener('click', () => close(null))
  confirm.addEventListener('click', () => close(selected))
  actions.append(confirm, cancel)
  footer.appendChild(actions)
  section.append(header, group, footer)
  const controls = [dismiss, ...radios, cancel, confirm]
  el.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(null) }
    if (event.key === 'Tab') {
      event.preventDefault()
      const index = controls.indexOf(owner.activeElement)
      controls[(index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length].focus()
    }
  })
  host.appendChild(el)
  radios[0].focus({ preventScroll: true })
  return { result, destroy: () => close(null) }
}

function bindNameDialogKeys(backdrop, section, input, submit, close) {
  const owner = backdrop.ownerDocument
  backdrop.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) {
      if (event.key === 'Enter' || event.key === 'Escape') event.stopPropagation()
      return
    }
    if (event.key === 'Enter' && event.target === input) { event.preventDefault(); event.stopPropagation(); submit() }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
    if (event.key === 'Tab') {
      const controls = [...section.querySelectorAll('input,button')].filter(control => !control.disabled)
      const first = controls[0], last = controls[controls.length - 1]
      if (event.shiftKey && owner.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && owner.activeElement === last) { event.preventDefault(); first?.focus() }
    }
  })
}

export function createChatCard({ host, chat, close, join }) {
  const { backdrop, section } = createDialogShell('群名片', close)
  const { header, button } = createDialogHeader({ title: '群名片', closeLabel: '关闭群名片', onClose: close })
  const note = document.createElement('p'), footer = document.createElement('footer')
  const action = document.createElement('button')
  note.setAttribute('role', 'status')
  note.textContent = chat.name
  action.type = 'button'
  action.disabled = chat.canJoin !== true || chat.joined === true
  action.textContent = chat.pending ? '加入结果待确认' : chat.joined === true ? '已加入' : chat.canJoin === true ? '加入群聊' : '不可加入'
  action.addEventListener('click', async () => {
    if (action.disabled) return
    action.disabled = true
    action.textContent = await join() ? '已加入' : '加入结果待确认'
  })
  footer.append(action)
  section.append(header, note, footer)
  section.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); close() }
    if (event.key === 'Tab') {
      event.preventDefault()
      if (event.target === button && !action.disabled) action.focus()
      else button.focus()
    }
  })
  host.append(backdrop)
  button.focus()
  return () => backdrop.remove()
}

export function createDocumentAppsDialog({ host, close, search, change, available }) {
  const owner = host.ownerDocument
  const { backdrop, section } = createDialogShell('文档应用', close)
  section.classList.add('lark-doc-widget-dialog', 'lark-doc-template-save-dialog')
  const { header, button: dismiss } = createDialogHeader({ title: '文档应用', closeLabel: '关闭文档应用', onClose: close })
  const input = owner.createElement('input'), note = owner.createElement('p')
  input.type = 'search'; input.placeholder = '搜索应用名称'; input.setAttribute('aria-label', input.placeholder)
  input.disabled = !available
  note.textContent = '添加后，文档应用可根据权限对文档进行自动化操作'
  const list = owner.createElement('div'), status = owner.createElement('p')
  list.className = 'lark-doc-widget-list'; status.setAttribute('role', 'status')
  let composing = false, timer, confirm = null
  const submit = () => { clearTimeout(timer); if (!composing) search(input.value) }
  const queue = () => {
    clearTimeout(timer)
    if (!composing) timer = setTimeout(submit, 180)
  }
  input.addEventListener('compositionstart', () => { composing = true; clearTimeout(timer) })
  input.addEventListener('compositionend', () => { composing = false; queue() })
  input.addEventListener('input', queue)
  bindNameDialogKeys(backdrop, section, input, submit, close)
  section.append(header, input, note, list, status)
  host.appendChild(backdrop); (available ? input : dismiss).focus({ preventScroll: true })
  return {
    update(items, message, canChange, busy) {
      if (list.contains(owner.activeElement)) input.focus({ preventScroll: true })
      input.readOnly = busy
      status.textContent = message
      replaceChildren(list)
      confirm = null
      for (const item of items) {
        const row = owner.createElement('div'), text = owner.createElement('div'), name = owner.createElement('strong')
        const description = owner.createElement('p'), button = owner.createElement('button')
        name.textContent = item.name
        description.textContent = [item.provider, item.description].filter(Boolean).join(' · ')
        const verb = item.installed ? '移除' : '添加'
        button.type = 'button'; button.disabled = !canChange(item)
        button.textContent = verb
        button.setAttribute('aria-label', verb + item.name)
        button.addEventListener('click', () => {
          if (confirm === button) { change(item); return }
          confirm?.reset()
          confirm = button
          button.textContent = '确认' + verb
          button.setAttribute('aria-label', '确认' + verb + item.name)
          button.reset = () => { button.textContent = verb; button.setAttribute('aria-label', verb + item.name) }
        })
        text.append(name, description); row.append(text, button); list.append(row)
      }
    },
    destroy() { clearTimeout(timer); backdrop.remove() },
  }
}

export function createDocumentMentionsDialog({ host, close, request }) {
  const owner = host.ownerDocument
  const { backdrop, section } = createDialogShell('提及的人', close)
  section.classList.add('lark-doc-widget-dialog', 'lark-doc-template-save-dialog')
  const { header, button: dismiss } = createDialogHeader({ title: '提及的人', closeLabel: '关闭提及的人', onClose: close })
  const navigation = owner.createElement('div'), list = owner.createElement('div'), status = owner.createElement('p')
  navigation.className = 'lark-doc-widget-navigation'; list.className = 'lark-doc-widget-list'
  status.setAttribute('role', 'status')
  let rows = [], sent = false, single = false, batch = false
  const button = (text, click) => {
    const node = owner.createElement('button')
    node.type = 'button'; node.textContent = text; node.addEventListener('click', click)
    return node
  }
  const tabs = ['未通知', '已通知'].map((label, index) => button(label, () => { sent = !!index; paint() }))
  const waiting = () => rows.filter(row => row.notified === false && row.notifyable).map(row => row.id)
  const all = button('全部通知', () => request({ users: waiting() }))
  function paint() {
    const restore = list.contains(owner.activeElement) || owner.activeElement === all
    tabs.forEach((tab, index) => tab.setAttribute('aria-pressed', String(sent === !!index)))
    const count = rows.filter(row => row.notified === false).length
    tabs[0].textContent = count ? '未通知 (' + count + ')' : '未通知'
    all.disabled = sent || !batch || !waiting().length
    replaceChildren(list)
    const visible = rows.filter(row => (row.notified === true) === sent)
    if (!visible.length) list.textContent = sent ? '暂无已通知的人' : '暂无未通知的人'
    for (const { id, name, notified, notifyable } of visible) {
      const row = owner.createElement('div'), label = owner.createElement('span')
      label.textContent = name
      row.append(label)
      if (notified === undefined) row.append('状态待确认')
      if (notified === false) {
        const send = button('通知', () => request({ single: true, users: [id] }))
        send.setAttribute('aria-label', '通知' + name); send.disabled = !single || !notifyable
        row.append(send)
      }
      list.append(row)
    }
    if (restore) tabs[Number(sent)].focus({ preventScroll: true })
  }
  bindNameDialogKeys(backdrop, section, null, null, close)
  navigation.append(...tabs, all); section.append(header, navigation, list, status)
  host.appendChild(backdrop); dismiss.focus({ preventScroll: true })
  return {
    update(items, message, canNotify, canNotifyAll) {
      rows = items; single = canNotify; batch = canNotifyAll
      status.textContent = message
      paint()
    },
    destroy() { backdrop.remove() },
  }
}

/** 模板保存只在宿主确认落盘后关闭；取消会由桥接层中止未完成的请求。 */
export function createInlineEmojiDialog({ host, search, onChoose, onClose }) {
  const owner = host.ownerDocument
  const dialog = owner.createElement('dialog')
  dialog.className = 'lark-doc-dialog lark-doc-inline-emoji-dialog'
  dialog.setAttribute('aria-label', '插入表情')
  const { header } = createDialogHeader({ title: '插入表情', closeLabel: '关闭表情面板', onClose: () => dialog.close() })
  const input = owner.createElement('input')
  input.type = 'search'
  input.placeholder = '搜索表情'
  input.setAttribute('aria-label', '搜索表情')
  const grid = owner.createElement('div')
  grid.className = 'lark-doc-inline-emoji-grid'
  const render = () => {
    replaceChildren(grid)
    const matches = search(input.value.trim()).slice(0, 72)
    if (!matches.length) {
      const empty = owner.createElement('p')
      empty.textContent = '没有匹配的表情'
      grid.appendChild(empty)
      return
    }
    for (const { value, label, glyph } of matches) {
      const button = owner.createElement('button')
      button.type = 'button'
      button.setAttribute('aria-label', label)
      button.textContent = glyph
      button.addEventListener('click', () => { onChoose(value); dialog.close() })
      grid.appendChild(button)
    }
  }
  input.addEventListener('input', render)
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape' && (event.isComposing || event.keyCode === 229)) { event.preventDefault(); event.stopPropagation() }
  })
  dialog.addEventListener('close', () => { dialog.remove(); onClose() }, { once: true })
  dialog.append(header, input, grid)
  host.appendChild(dialog)
  render()
  dialog.showModal()
  input.focus({ preventScroll: true })
  return () => dialog.remove()
}

/** 模板保存只在宿主确认落盘后关闭；取消会由桥接层中止未完成的请求。 */
export function createTemplateSaveDialog({ host, name = '', handlers = {} }) {
  const owner = host.ownerDocument
  let destroyed = false, busy = false
  const close = () => handlers.onClose?.()
  const { backdrop, section } = createDialogShell('保存为模板', close)
  section.classList.add('lark-doc-template-save-dialog')
  const { header } = createDialogHeader({ title: '保存为模板', closeLabel: '取消保存模板', onClose: close })
  const label = owner.createElement('label'), input = owner.createElement('input')
  const desktop = host.closest('[data-theme-preset="feishu"]') && owner.defaultView.innerWidth > 760
  label.textContent = desktop ? '模板名' : '模板名称'
  if (desktop) input.placeholder = '请输入模板名'
  input.setAttribute('aria-label', label.textContent); input.maxLength = 100; input.value = name
  label.appendChild(input)
  const description = owner.createElement('p')
  description.textContent = desktop ? '此模板可作为部分内容插入到文档，提升编辑效率' : '将当前区块保存为模板，正文保持不变。模板由当前应用保存和管理。'
  const error = owner.createElement('p'); error.setAttribute('role', 'alert')
  const footer = owner.createElement('footer'), cancel = owner.createElement('button'), save = owner.createElement('button')
  cancel.type = save.type = 'button'; cancel.textContent = '取消'; save.textContent = '保存'
  save.className = 'primary'
  cancel.addEventListener('click', close)
  const sync = () => {
    if (busy && owner.activeElement === save) cancel.focus({ preventScroll: true })
    input.readOnly = busy; save.disabled = busy || !input.value.trim(); save.textContent = busy ? '保存中…' : '保存'
  }
  const submit = async () => {
    if (destroyed || busy || !input.value.trim() || handlers.isCurrent?.() === false) return
    busy = true; error.textContent = ''; sync()
    try {
      const saved = await handlers.onSave?.(input.value.trim())
      if (!destroyed && handlers.isCurrent?.() !== false && saved) close()
    } catch (failure) {
      if (!destroyed && handlers.isCurrent?.() !== false) error.textContent = failure?.message || '模板保存失败，请重试'
    } finally { if (!destroyed) { busy = false; sync() } }
  }
  input.addEventListener('input', sync); save.addEventListener('click', submit)
  bindNameDialogKeys(backdrop, section, input, submit, close)
  footer.append(cancel, save); section.append(header, description, label, error, footer)
  host.appendChild(backdrop); sync(); input.focus(); input.select()
  return { destroy() { destroyed = true; backdrop.remove() } }
}

/**
 * 另存为版本 Dialog —— 结构与飞书 `SaveVersionDialog` 逐格对齐（420 × 242）：
 *
 *   header 72  `padding: 24px 20px 24px 24px`，标题 16/24 500「保存 今天 HH:mm 的文档版本」，右缘 28 × 28 关闭钮
 *   body        `padding: 0 24px` + `margin-bottom: 24px`；label 22 高「版本名称」→ 间隔 8 → 输入盒 372 × 32
 *   input       盒 radius 6、边框 `--ld-input-border`（聚焦转 `--ld-brand-chrome`）、内衬 `4px 8px 4px 11px`
 *               内含原生 input / 12 × 12 clear 图标 / 计数 tag（`#EFF0F1` 底 + `#646A73` 字，radius 4，`0 6px`）
 *   footer 56   `padding: 0 24px 24px`，按钮组 `row-reverse`：`确定`(filled 80 × 32) 在右、`取消`(outlined) 在左
 *
 * 三处口径来自实测：计数用**原始长度**（`"   "` 显示 `3/1000`）、`确定` 的可用性用 `trim()`（全空格仍禁用）、
 * 无错误行时该行不占位（飞书默认态 `err: []`）。
 *
 * 同一套壳也承载「重命名版本」：飞书那两个对话框的真身类名都是 `ud__modal save-version-dialog`
 * （420×242、标题 + 「版本名称」+ `N/1000` + 确定/取消，2026-11-23 Playwright 实测
 * `cls: "ud__dialog__content ud__modal save-version-dialog"`），所以这里不另写一份壳，
 * 只把标题与关闭钮的读屏文案开成入参。
 */
export function createSaveVersionDialog({ host, name, title, maxLength, handlers, dismissLabel = '关闭另存为版本', disableUnchanged = false }) {
  const owner = host.ownerDocument
  let destroyed = false, busy = false
  const close = () => { if (!busy) handlers.onClose?.() }
  const { backdrop, section } = createDialogShell(title, close)
  section.classList.add('lark-doc-save-version-dialog')

  const header = owner.createElement('header')
  header.className = 'lark-doc-save-version-header'
  const heading = owner.createElement('strong')
  heading.className = 'lark-doc-save-version-title'
  heading.textContent = title
  const dismiss = closeButtonNode(dismissLabel, 20)
  dismiss.className = 'lark-doc-save-version-close'
  dismiss.addEventListener('click', close)
  header.append(heading, dismiss)

  const body = owner.createElement('div')
  body.className = 'lark-doc-save-version-body'
  const field = owner.createElement('div')
  field.className = 'lark-doc-save-version-field'
  const caption = owner.createElement('span')
  caption.className = 'lark-doc-save-version-label'
  caption.textContent = '版本名称'
  const box = owner.createElement('div')
  box.className = 'lark-doc-save-version-input'
  const input = owner.createElement('input')
  input.setAttribute('aria-label', '版本名称'); input.maxLength = maxLength; input.value = name
  input.placeholder = '请输入名称'
  const clear = owner.createElement('span')
  clear.className = 'lark-doc-save-version-clear'
  clear.setAttribute('role', 'button')
  clear.setAttribute('aria-label', '清空版本名称')
  clear.appendChild(iconNode('close', 12))
  const count = owner.createElement('span')
  count.className = 'lark-doc-save-version-count'
  const counter = owner.createElement('span')
  counter.className = 'lark-doc-save-version-count-current'
  const limit = owner.createElement('span')
  limit.className = 'lark-doc-save-version-count-limit'
  count.append(counter, limit)
  box.append(input, clear, count)
  field.append(caption, box)
  const error = owner.createElement('p')
  error.className = 'lark-doc-save-version-error'; error.setAttribute('role', 'alert')
  body.append(field, error)

  const footer = owner.createElement('footer')
  footer.className = 'lark-doc-save-version-footer'
  const actions = owner.createElement('div')
  actions.className = 'lark-doc-save-version-actions'
  const cancel = owner.createElement('button'), save = owner.createElement('button')
  cancel.type = save.type = 'button'; cancel.textContent = '取消'
  cancel.className = 'lark-doc-save-version-cancel'
  save.className = 'primary lark-doc-save-version-confirm'
  cancel.addEventListener('click', close)
  actions.append(save, cancel)
  footer.appendChild(actions)

  const sync = () => {
    const pending = handlers.isPending?.()
    counter.textContent = String(input.value.length)
    limit.textContent = `/${input.maxLength > 0 ? input.maxLength : 0}`
    clear.hidden = !input.value
    error.hidden = !error.textContent
    if (busy && owner.activeElement === save) input.focus({ preventScroll: true })
    cancel.disabled = dismiss.disabled = busy
    input.readOnly = Boolean(busy || pending)
    const label = input.value.trim()
    save.disabled = busy || !label || (disableUnchanged && label === name.trim()) || Boolean(pending && handlers.canQuery?.() !== true)
    save.textContent = busy ? (pending ? '查询中…' : '保存中…') : pending ? '查询原操作' : '确定'
  }
  const submit = async () => {
    if (destroyed || save.disabled || handlers.isCurrent?.() === false) return
    busy = true; error.textContent = ''; sync()
    try {
      const saved = await handlers.onSave?.(input.value.trim())
      if (!destroyed && handlers.isCurrent?.() !== false && saved) handlers.onClose?.()
    } catch (failure) {
      if (!destroyed && handlers.isCurrent?.() !== false) error.textContent = failure?.message || '版本保存失败，请重试'
    } finally { if (!destroyed) { busy = false; sync() } }
  }
  clear.addEventListener('click', () => {
    if (destroyed || input.readOnly) return
    input.value = ''
    sync(); input.focus({ preventScroll: true })
  })
  input.addEventListener('input', sync); save.addEventListener('click', submit)
  bindNameDialogKeys(backdrop, section, input, submit, close)
  section.append(header, body, footer)
  host.appendChild(backdrop); sync(); input.focus()
  input.select()
  return { destroy() { destroyed = true; backdrop.remove() } }
}

export function openDocumentWidgetsDialog(editorHost, value, opener, context, actionCurrent) {
  const { editor, session, key, identity, authorization } = context
  const current = () => !editorHost._isBeingDestroyed && !editorHost._isDestroyed && editorHost.editor === editor && !editor.isDestroyed &&
    editorHost.session === session && editorHost.documentWidgetStorageKey() === key && session?._privateIdentityGeneration === identity &&
    session?._authorizationGeneration === authorization && session?.can?.('canView') !== false
  if (!current() || !actionCurrent()) return false
  editorHost.closeDocumentWidgets()
  const listeners = []
  const close = () => {
    editorHost.closeDocumentWidgets()
    if (current() && opener?.isConnected) opener.focus({ preventScroll: true })
  }
  const view = createDocumentWidgetsDialog({
    host: editorHost.$refs?.dialogHost || editorHost.$el,
    widgets: editorHost.availableDocumentWidgets(),
    initialView: value,
    installed: () => editorHost.installedDocumentWidgets(),
    onClose: close,
    setInstalled: (id, enabled) => {
      if (!current() || !editorHost.availableDocumentWidgets().some(widget => widget.id === id)) return false
      const all = new Set(editorHost.installedDocumentWidgets())
      if (enabled) all.add(id)
      else all.delete(id)
      const installed = Array.from(all)
      editorHost.$el.ownerDocument.defaultView.localStorage.setItem(key, JSON.stringify(installed))
      editorHost.documentWidgetPreferences = { key, installed }
      return true
    },
  })
  for (const event of ['identity', 'capabilities', 'editor']) {
    const off = session?.on?.(event, () => { if (!current()) editorHost.closeDocumentWidgets() })
    if (typeof off === 'function') listeners.push(off)
  }
  editorHost._documentWidgetsDialog = { destroy() { listeners.forEach(off => off()); view.destroy() } }
  return true
}

function createDocumentWidgetsDialog({ host, widgets, initialView, installed, setInstalled, onClose }) {
  const owner = host.ownerDocument
  const { backdrop, section } = createDialogShell('管理小组件', onClose)
  section.classList.add('lark-doc-widget-dialog', 'lark-doc-template-save-dialog')
  const { header, button: dismiss } = createDialogHeader({ title: '管理小组件', closeLabel: '关闭小组件管理', onClose })
  const navigation = owner.createElement('div'), list = owner.createElement('div'), status = owner.createElement('p')
  status.setAttribute('role', 'status')
  let view = initialView
  const views = [['discover', '更多小组件'], ['manage', '已添加']]
  const buttons = views.map(([id, label]) => {
    const button = owner.createElement('button')
    button.type = 'button'; button.textContent = label
    button.addEventListener('click', () => { view = id; render() })
    return button
  })
  function render() {
    const active = new Set(installed())
    buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(views[index][0] === view)))
    const rows = widgets.filter(widget => view === 'discover' || active.has(widget.id))
    replaceChildren(list, ...rows.map(widget => {
      const row = owner.createElement('div'), text = owner.createElement('div'), label = owner.createElement('strong')
      const description = owner.createElement('p'), button = owner.createElement('button')
      const enabled = active.has(widget.id)
      label.textContent = widget.label; description.textContent = widget.description
      button.type = 'button'; button.textContent = enabled ? '移除' : '添加'; button.setAttribute('aria-label', button.textContent + widget.label)
      button.addEventListener('click', () => {
        try {
          if (!setInstalled(widget.id, !enabled)) return
          status.textContent = enabled ? `已移除${widget.label}` : `已添加${widget.label}`
          render()
          const nextLabel = (enabled ? '添加' : '移除') + widget.label
          const next = Array.from(list.querySelectorAll('button')).find(item => item.getAttribute('aria-label') === nextLabel)
          ;(next || buttons[view === 'discover' ? 0 : 1]).focus({ preventScroll: true })
        } catch (_) { status.textContent = '当前浏览器无法保存小组件设置' }
      })
      text.append(label, description); row.append(text, button)
      return row
    }))
    if (!rows.length) list.textContent = '暂无已添加的小组件'
  }
  backdrop.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() }
    if (event.key === 'Tab') {
      const controls = section.querySelectorAll('button')
      if (event.shiftKey && owner.activeElement === controls[0]) { event.preventDefault(); controls[controls.length - 1].focus() }
      else if (!event.shiftKey && owner.activeElement === controls[controls.length - 1]) { event.preventDefault(); controls[0].focus() }
    }
  })
  navigation.append(...buttons); section.append(header, navigation, list, status)
  navigation.className = 'lark-doc-widget-navigation'; list.className = 'lark-doc-widget-list'
  host.appendChild(backdrop); render(); dismiss.focus({ preventScroll: true })
  return { destroy() { backdrop.remove() } }
}

/**
 * 表格选择器（`TablePickerDialog.vue`）。
 *
 * 🔴 稳态是 **1 × 1**，不是 3 × 3：打开时先把 hover 复位成 3×3，紧跟着聚焦网格首格，
 * 首格的 `focus` 又调一次 `preview(1, 1)`。原生化照抄这条链路 —— `focusTableGrid()`
 * 必须由外层的 `tablePicker` watcher 在 `update()` 之后同步调用，别改成「直接推 1×1」，
 * 那样首格就没有焦点，`measureTablePicker()` 的 `firstFocused` 会红。
 */
export function createTablePickerDialog(options = {}) {
  const handlers = options.handlers || {}
  const host = options.host || null
  const call = (name, ...args) => {
    const fn = handlers[name]
    return typeof fn === 'function' ? fn(...args) : undefined
  }

  const state = { open: false, rows: 3, cols: 3, style: null }

  const el = document.createElement('div')
  el.className = 'lark-doc-table-picker'
  el.setAttribute('role', 'dialog')
  el.setAttribute('aria-label', '插入表格')
  // 从按钮移进面板不该判成「离开」—— 与「图表」下拉同一条 hover 接力。
  el.addEventListener('mouseenter', () => call('onHoverIn'))
  el.addEventListener('mouseleave', () => call('onHoverOut'))
  // Esc 只在焦点落在网格里时才会到这儿（焦点在正文时由全局 `onWindowKeydown` 收）。
  el.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return
    event.stopPropagation()
    call('onClose', true)
  })

  // 三段竖排照飞书原版：标题独占一行、网格、尺寸贴右下。
  const title = document.createElement('p')
  title.className = 'lark-doc-table-picker-title'
  title.textContent = '插入支持富文本的表格'

  const sizeLabel = document.createElement('span')
  sizeLabel.className = 'lark-doc-table-grid-size'

  const grid = document.createElement('div')
  grid.className = 'lark-doc-table-grid'
  const cells = []
  for (let index = 0; index < GRID_COLUMNS * GRID_ROWS; index += 1) {
    const row = Math.floor(index / GRID_COLUMNS) + 1
    const col = (index % GRID_COLUMNS) + 1
    const cell = document.createElement('button')
    cell.type = 'button'
    // 口径照抄 SFC：先列后行，且都是「数字 + 行/列」的中文单位。
    cell.setAttribute('aria-label', `${col}行${row}列`)
    // mouseenter 与 focus 走同一个入口：键盘 Tab 与鼠标划过都要预览。
    cell.addEventListener('mouseenter', () => call('onPreview', row, col))
    cell.addEventListener('focus', () => call('onPreview', row, col))
    cell.addEventListener('click', () => call('onInsert', row, col))
    cells.push(cell)
    grid.appendChild(cell)
  }

  el.appendChild(title)
  el.appendChild(grid)
  el.appendChild(sizeLabel)

  function render() {
    const text = `${state.cols} × ${state.rows}`
    if (sizeLabel.textContent !== text) sizeLabel.textContent = text
    cells.forEach((cell, index) => {
      const row = Math.floor(index / GRID_COLUMNS) + 1
      const col = (index % GRID_COLUMNS) + 1
      cell.classList.toggle('is-preview', row <= state.rows && col <= state.cols)
    })
  }

  function update(patch) {
    Object.assign(state, patch || {})
    if (!state.open) {
      if (el.parentNode) el.parentNode.removeChild(el)
      return
    }
    if (host && el.parentNode !== host) host.appendChild(el)
    // 落点由外层 `positionTablePicker()` 算好推进来；没有就不写，交给 CSS 的兜底位置。
    applyStyle(el, state.style)
    render()
  }

  return {
    el,
    update,
    /** 打开即聚焦首格 —— 稳态 1×1 就靠这条 `focus` 链。 */
    focusTableGrid() { if (cells[0] && el.parentNode) cells[0].focus() },
    destroy() { if (el.parentNode) el.parentNode.removeChild(el) },
  }
}

/** 原生公式插入对话框；保留条件错误行的真实插入/移除语义。 */
export function createMathDialog(options = {}) {
  const handlers = options.handlers || {}
  const host = options.host || null
  const call = (name, ...args) => typeof handlers[name] === 'function' ? handlers[name](...args) : undefined
  const state = { open: false, value: '', error: '' }
  const onClose = () => call('onClose')
  const { backdrop: el, section } = createDialogShell('插入公式', onClose, { closeOnEsc: true })
  const { header } = createDialogHeader({ title: '插入公式', closeLabel: '关闭对话框', iconSize: 14, onClose })
  const label = document.createElement('label'); label.appendChild(document.createTextNode('LaTeX '))
  const input = document.createElement('input'); input.setAttribute('aria-label', 'LaTeX 公式'); input.setAttribute('placeholder', '例如 x^2 + y^2')
  input.addEventListener('input', event => call('onInput', event.target.value)); onEnter(input, () => call('onSubmit')); label.appendChild(input)
  const errorNode = document.createElement('p'); errorNode.setAttribute('role', 'alert'); errorNode.className = 'lark-doc-error'
  const submit = document.createElement('button'); submit.type = 'button'; submit.textContent = '插入'; submit.addEventListener('click', () => call('onSubmit'))
  function render() {
    syncChildren(section, [{ node: header, on: true }, { node: label, on: true }, { node: errorNode, on: !!state.error }, { node: submit, on: true }])
    setInputValue(input, state.value); if (state.error && errorNode.textContent !== state.error) errorNode.textContent = state.error
  }
  function update(patch) {
    Object.assign(state, patch || {})
    if (!state.open) { if (el.parentNode) el.parentNode.removeChild(el); return }
    if (host && el.parentNode !== host) host.appendChild(el); render()
  }
  return { el, update, focusInput() { if (el.parentNode) input.focus() }, destroy() { if (el.parentNode) el.parentNode.removeChild(el) } }
}

/**
 * 链接对话框（`LinkDialog.vue`）—— 两形态共用一层外壳。
 *
 * 插入/编辑沿用同一份文本和地址；只对现有链接提供移除，触屏可直接取消。
 */
export function createLinkDialog({ host, handlers = {} } = {}) {
  const el = document.createElement('div')
  el.className = 'lark-doc-link-dialog'
  el.setAttribute('role', 'dialog')
  el.setAttribute('aria-label', '设置链接')
  const state = {}
  const submit = () => { if (state.open && normalizeLinkUrl(valueInput.value)) handlers.onApply?.() }
  const close = () => { if (state.open) handlers.onClose?.() }
  function input(label, name, placeholder, onInput) {
    const row = document.createElement('label')
    const caption = document.createElement('span')
    caption.textContent = label
    const field = document.createElement('input')
    field.setAttribute('aria-label', name)
    field.placeholder = placeholder
    field.spellcheck = false
    field.addEventListener('input', event => { if (state.open) onInput?.(event.target.value) })
    field.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return
      event.preventDefault(); submit()
    })
    row.append(caption, field)
    el.appendChild(row)
    return field
  }
  const textInput = input('文本', '链接文本', '输入文本', handlers.onTextInput)
  const valueInput = input('链接', '链接地址', '粘贴或输入链接', handlers.onValueInput)
  const apply = document.createElement('button')
  apply.type = 'button'
  apply.textContent = '确认'
  apply.className = 'lark-doc-link-dialog-apply'
  apply.addEventListener('click', submit)
  const actions = document.createElement('footer'), cancel = document.createElement('button'), remove = document.createElement('button')
  actions.className = 'lark-doc-link-dialog-actions'
  cancel.type = remove.type = 'button'; cancel.textContent = '取消'; remove.textContent = '移除链接'
  cancel.addEventListener('click', close)
  remove.addEventListener('click', () => { if (state.open && !remove.disabled && !remove.hidden) handlers.onRemove?.() })
  actions.append(remove, cancel, apply); el.appendChild(actions)
  el.addEventListener('keydown', event => {
    if (!state.open || event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return
    event.preventDefault()
    event.stopPropagation()
    close()
  })
  return {
    el,
    update(patch) {
      Object.assign(state, patch)
      if (!state.open) { el.remove(); return }
      el.classList.toggle('is-only-link', !!state.onlyAddress)
      if (host && el.parentNode !== host) host.appendChild(el)
      setInputValue(textInput, state.text)
      setInputValue(valueInput, state.value)
      apply.disabled = !normalizeLinkUrl(state.value)
      valueInput.setAttribute('aria-invalid', String(apply.disabled && Boolean(state.value?.trim())))
      remove.disabled = !state.linkActive || !!state.insertMode; remove.hidden = remove.disabled
      const win = el.ownerDocument.defaultView
      const rect = el.getBoundingClientRect()
      const anchor = state.anchor || { left: (win.innerWidth - rect.width) / 2, top: win.innerHeight / 2, bottom: win.innerHeight / 2 }
      el.style.left = `${Math.max(8, Math.min(anchor.left, win.innerWidth - rect.width - 8))}px`
      el.style.top = `${Math.max(8, anchor.bottom + rect.height + 4 <= win.innerHeight ? anchor.bottom + 4 : anchor.top - rect.height - 4)}px`
    },
    focusFirstField() { if (el.parentNode) (!state.onlyAddress && state.insertMode && !textInput.value.trim() ? textInput : valueInput).focus() },
    destroy() { state.open = false; el.remove() },
  }
}

/**
 * 快捷键帮助抽屉（`HelpDialog.vue`）。
 *
 * 数据源是 `./shortcutGroups` 的 `DRAWER_GROUPS`（= `SHORTCUT_GROUPS` + `MARKDOWN_GROUPS`），
 * 全程静态 —— 所以分组在工厂里一次建好，`update()` 只管开合，连 `syncChildren` 都不用。
 * 结构是 `.lark-doc-drawer-mask` > `aside.lark-doc-drawer.lark-doc-help-drawer`
 * > `header.lark-doc-drawer-head` + `div.lark-doc-drawer-body` > N × `section.lark-doc-kbd-group`。
 */
export function createHelpDrawer(options = {}) {
  const handlers = options.handlers || {}
  const host = options.host || null
  const win = host?.ownerDocument.defaultView || document.defaultView
  const call = (name, ...args) => {
    const fn = handlers[name]
    return typeof fn === 'function' ? fn(...args) : undefined
  }

  const state = { open: false, docked: false }
  let motion

  const onClose = () => call('onClose')
  const el = document.createElement('div')
  el.className = 'lark-doc-drawer-mask'
  el.addEventListener('click', (event) => {
    if (event.target === el && !state.docked) onClose()
  })

  const drawer = document.createElement('aside')
  const motionQuery = 'inert' in drawer
    ? win.matchMedia?.('(min-width: 761px) and (prefers-reduced-motion: no-preference)')
    : null
  drawer.className = 'lark-doc-drawer lark-doc-help-drawer'
  drawer.setAttribute('role', 'dialog')
  drawer.setAttribute('aria-modal', 'true')
  drawer.setAttribute('aria-label', '快捷键帮助')
  el.appendChild(drawer)

  const head = document.createElement('header')
  head.className = 'lark-doc-drawer-head'
  const title = document.createElement('strong')
  title.textContent = '快捷键'
  // 关闭钮尺寸照 SFC 传 16（16 图标 + 24 框，但实测落地 26×26，见文件头）。
  const closeBtn = closeButtonNode('关闭快捷键帮助', 16)
  closeBtn.className = 'lark-doc-drawer-close'
  closeBtn.addEventListener('click', onClose)
  head.appendChild(title)
  head.appendChild(closeBtn)

  const body = document.createElement('div')
  body.className = 'lark-doc-drawer-body'
  const shortcutIcons = {
    编辑模式: 'mode-edit', 修订模式: 'mode-suggest', 阅读模式: 'mode-read', 撤销: 'undo', 重做: 'redo',
    高级搜索: 'workspace-search-filter', 查找: 'search', 查找和替换: 'refresh', 提及和插入: 'plus',
    评论: 'selection-comment', 复制选区链接: 'link', 新建文档: 'library-document', 加粗: 'mark-bold',
    斜体: 'mark-italic', 删除线: 'mark-strike', 下划线: 'mark-underline', 插入链接: 'link', 代码: 'inlineCode',
  }
  function renderGroup(group, feishu) {
    const section = document.createElement('section')
    section.className = 'lark-doc-kbd-group'
    const groupTitle = document.createElement('h4')
    groupTitle.className = 'lark-doc-kbd-title'
    groupTitle.textContent = group.title
    section.appendChild(groupTitle)
    group.items.forEach((row) => {
      const rowEl = document.createElement('div')
      rowEl.className = 'lark-doc-kbd-row'
      const name = document.createElement('span')
      name.className = 'lark-doc-kbd-name'
      name.textContent = row[0]
      const key = document.createElement('kbd')
      key.className = 'lark-doc-kbd-key'
      key.textContent = feishu ? row[1].replace(/Ctrl/g, 'Control') : row[1]
      if (feishu) {
        const glyph = iconNode(shortcutIcons[row[0]] || 'help-keyboard', 16)
        glyph.setAttribute('aria-hidden', 'true')
        rowEl.append(glyph)
      }
      rowEl.appendChild(name)
      rowEl.appendChild(key)
      section.appendChild(rowEl)
    })
    body.appendChild(section)
  }

  function renderShortcuts() {
    replaceChildren(body)
    if (!host?.closest('.lark-doc[data-theme-preset="feishu"]')) {
      DRAWER_GROUPS.forEach(group => renderGroup(group, false))
      return
    }
    const markdown = DRAWER_GROUPS[DRAWER_GROUPS.length - 1]
    const rows = DRAWER_GROUPS.slice(0, -1).flatMap(group => group.items)
    const order = ['编辑模式', '修订模式', '阅读模式', '撤销', '重做', '高级搜索', '查找', '查找和替换', '提及和插入', '评论', '复制选区链接', '查看快捷键', '新建文档', '加粗', '斜体']
    const rank = name => order.includes(name) ? order.indexOf(name) : order.length
    rows.sort((a, b) => rank(a[0]) - rank(b[0]))
    renderGroup({ title: '键盘快捷键', items: rows }, true)
    renderGroup(markdown, true)
  }
  renderShortcuts()

  drawer.appendChild(head)
  drawer.appendChild(body)

  function positionDock(event) {
    if (event?.target?.nodeType && drawer.contains(event.target)) return
    const header = options.getHeader?.()?.getBoundingClientRect()
    const bounds = header?.width ? header : host?.closest('.lark-doc')?.getBoundingClientRect()
    const right = Math.max(0, Math.min(win.innerWidth, bounds?.right ?? win.innerWidth))
    const width = Math.max(0, right - Math.max(0, bounds?.left ?? 0))
    el.style.top = `${Math.max(0, Math.min(header?.bottom || 0, win.innerHeight))}px`
    el.style.right = `${win.innerWidth - right}px`
    drawer.style.maxWidth = `min(92vw, ${width}px)`
  }

  function unwatchDock() {
    win.removeEventListener('resize', positionDock)
    win.removeEventListener('scroll', positionDock, true)
    motionQuery?.removeEventListener?.('change', settleOnPreferenceChange)
    el.style.top = ''
    el.style.right = ''
    drawer.style.maxWidth = ''
  }

  function cancelMotion() {
    motion?.cancel()
    motion = null
  }

  function detachDrawer() {
    cancelMotion()
    unwatchDock()
    el.remove()
  }

  function canAnimate() {
    return state.docked && el.isConnected && typeof drawer.animate === 'function' && motionQuery?.matches
  }

  function settleMotion() {
    if (state.open) cancelMotion()
    else detachDrawer()
  }

  function settleOnPreferenceChange() {
    if (motion && !canAnimate()) settleMotion()
  }

  function animateDrawer(open) {
    const shown = { transform: 'translateX(0)', opacity: 1 }
    const hidden = { transform: 'translateX(100%)', opacity: 0 }
    let start = open ? hidden : shown
    if (motion) {
      const { transform, opacity } = win.getComputedStyle(drawer)
      start = { transform, opacity }
      cancelMotion()
    }
    const animation = drawer.animate([start, open ? shown : hidden], {
      duration: open ? 300 : 200,
      easing: 'cubic-bezier(0.34, 0.69, 0.1, 1)',
      fill: 'both',
    })
    motion = animation
    animation.onfinish = () => {
      if (motion === animation) settleMotion()
    }
  }

  function update(patch) {
    const wasOpen = state.open
    Object.assign(state, patch || {})
    if (!state.open) {
      if (!wasOpen) return
      drawer.inert = true
      if (canAnimate()) animateDrawer(false)
      else detachDrawer()
      return
    }
    if (host && el.parentNode !== host) host.appendChild(el)
    drawer.inert = false
    el.classList.toggle('is-docked', state.docked)
    setAttr(drawer, 'aria-modal', state.docked ? null : 'true')
    if (state.docked) {
      win.addEventListener('resize', positionDock)
      win.addEventListener('scroll', positionDock, true)
      motionQuery?.addEventListener?.('change', settleOnPreferenceChange)
      positionDock()
    } else unwatchDock()
    if (!canAnimate()) cancelMotion()
    else if (!wasOpen) animateDrawer(true)
  }

  return {
    el,
    update,
    focusClose(previous) {
      if (!el.parentNode) return
      const active = el.getRootNode().activeElement || el.ownerDocument.activeElement
      if (previous === undefined || previous === active) closeBtn.focus({ preventScroll: true })
    },
    destroy() { state.open = false; detachDrawer() },
  }
}

/**
 * 内嵌网页「粘贴链接」浮层（`EmbedLinkDialog.vue` / P3-07）。
 *
 * 🔴 与上面三个弹窗的四处**故意不同**（原 SFC 文件头已写成红线，这里照抄）：
 * 1. 不套 `.lark-doc-dialog-backdrop`，落点由外部算好的 `position` 给（贴插入位置浮出）。
 * 2. **不绑 Esc**：实测 Esc ×1 / ×2 都关不掉，只认「点外部」与「点 ×」。
 * 3. 确认时**静默拒绝**：填空 / 填非法只是不落块、浮层留着，唯一反馈是「确认」按钮
 *    底色变浅（`.is-rejected`）。别优化成红字报错。
 * 4. 外壳是普通 div：只有 `role="dialog"`，**没有** `aria-modal` —— 非模态，读屏不该当弹窗。
 */
export function createEmbedDialog(options = {}) {
  const handlers = options.handlers || {}
  const host = options.host || null
  const call = (name, ...args) => {
    const fn = handlers[name]
    return typeof fn === 'function' ? fn(...args) : undefined
  }

  const state = { open: false, title: '', placeholder: '', value: '', rejected: false, position: null }

  const el = document.createElement('div')
  el.className = 'lark-doc-embed-dialog'
  el.setAttribute('role', 'dialog')

  // 关闭钮是**首个子节点**（不是 header 里的第三段），顺序照 SFC。
  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'lark-doc-embed-dialog-close'
  closeBtn.setAttribute('aria-label', '关闭内嵌网页链接')
  closeBtn.appendChild(iconNode('close', 14))
  closeBtn.addEventListener('click', () => call('onClose'))

  // `<header><strong>{{ ed.embedDialogTitle }}</strong></header>` —— strong 必须真挂进
  // header，否则 `<header>` 是空壳、`aria-label` 用的同一份文案在 DOM 里读不到。
  const header = document.createElement('header')
  const title = document.createElement('strong')
  header.appendChild(title)

  const input = document.createElement('input')
  input.className = 'lark-doc-embed-dialog-input'
  input.type = 'text'
  input.setAttribute('aria-label', '内嵌网页链接')
  input.addEventListener('input', (event) => call('onInput', event.target.value))
  onEnter(input, () => call('onApply'))

  const footer = document.createElement('footer')
  const helpButton = document.createElement('button')
  helpButton.type = 'button'
  helpButton.className = 'lark-doc-embed-dialog-help'
  helpButton.textContent = '如何获取链接'
  helpButton.addEventListener('click', () => call('onHelp', 'howto'))

  const actions = document.createElement('div')
  actions.className = 'lark-doc-embed-dialog-actions'
  const sampleButton = document.createElement('button')
  sampleButton.type = 'button'
  sampleButton.className = 'lark-doc-embed-dialog-sample'
  sampleButton.textContent = '查看示例'
  sampleButton.addEventListener('click', () => call('onHelp', 'example'))
  const confirmButton = document.createElement('button')
  confirmButton.type = 'button'
  confirmButton.className = 'lark-doc-embed-dialog-confirm'
  confirmButton.textContent = '确认'
  confirmButton.addEventListener('click', () => call('onApply'))
  actions.appendChild(sampleButton)
  actions.appendChild(confirmButton)

  footer.appendChild(helpButton)
  footer.appendChild(actions)

  el.appendChild(closeBtn)
  el.appendChild(header)
  el.appendChild(input)
  el.appendChild(footer)

  function render() {
    // `:aria-label="ed.embedDialogTitle"` + header 里的同一个标题（两处共用一份文案）。
    setAttr(el, 'aria-label', state.title)
    input.setAttribute('aria-invalid', String(!!state.rejected))
    if (title.textContent !== state.title) title.textContent = state.title || ''
    setAttr(input, 'placeholder', state.placeholder)
    setInputValue(input, state.value)
    confirmButton.classList.toggle('is-rejected', !!state.rejected)
    // `:style="ed.embedDialogPos"` —— 替换语义，整体覆盖 left/top。
    applyStyle(el, state.position)
  }

  function update(patch) {
    Object.assign(state, patch || {})
    if (!state.open) {
      if (el.parentNode) el.parentNode.removeChild(el)
      return
    }
    if (host && el.parentNode !== host) host.appendChild(el)
    render()
  }

  return {
    el,
    update,
    focusInput() { if (el.parentNode) input.focus() },
    destroy() { if (el.parentNode) el.parentNode.removeChild(el) },
  }
}
