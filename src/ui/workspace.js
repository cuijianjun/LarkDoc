/**
 * 工作台外壳 —— 原生 DOM 版（阶段 5 批次 5G）。
 *
 * LarkDocWorkspace.vue 继续持有持久化、模板、导入导出和 AI 业务状态；本模块只负责
 * 把一份 state 渲染成 DOM，并通过 handlers 把用户动作交回工作台。这样不会把工作台
 * 业务重写成第二份状态机，也不会让阶段 7 的 renderer 收尾和主壳迁移混在一起。
 */

import { createSelect } from './select'
import { iconNode } from './icon'
import { mountNode, setAttr, setText, syncChildren } from './dom'
import { createLazyView } from './lazy'

function call(handlers, name, ...args) {
  const handler = handlers[name]
  return typeof handler === 'function' ? handler(...args) : undefined
}

function button(label, onClick, className = '') {
  const node = document.createElement('button')
  node.type = 'button'
  if (className) node.className = className
  if (label !== undefined) node.textContent = label
  if (onClick) node.addEventListener('click', onClick)
  return node
}

function closeButton(label, onClick) {
  const node = button('', onClick)
  node.setAttribute('aria-label', label)
  node.appendChild(iconNode('close', 14))
  return node
}

function setDisabled(node, disabled) {
  node.disabled = !!disabled
}

export function createWorkspace(options = {}) {
  const headerHost = options.headerHost || null
  const panelHost = options.panelHost || null
  const noticeHost = options.noticeHost || panelHost
  const handlers = options.handlers || {}
  const state = {}
  const owned = []

  const header = document.createElement('div')
  header.className = 'lark-doc-workspace-actions'
  const localBadge = document.createElement('span')
  localBadge.className = 'lark-doc-local-badge'
  localBadge.textContent = '本地 Demo'
  const maxLengthSelect = createSelect({
    ariaLabel: '字数上限',
    onChange: value => call(handlers, 'setMaxLength', value),
  })
  const saveStatus = document.createElement('span')
  saveStatus.className = 'lark-doc-save-status'
  saveStatus.setAttribute('role', 'status')
  const saveButton = button('保存', () => call(handlers, 'save'))
  const templateSelect = createSelect({
    ariaLabel: '选择文档模板',
    title: '选择本地模板',
    placeholder: '模板',
    onChange: value => call(handlers, 'applyTemplate', value),
  })
  // 导入 / 导出是两个独立入口：显隐各由 config.importExport.importEnabled /
  // exportEnabled 决定，文案与 accept 也跟着配置走（默认值仍是不传配置时的老样子）。
  const importButton = button('导入', () => importInput.click())
  const importInput = document.createElement('input')
  importInput.className = 'lark-doc-file-input'
  importInput.type = 'file'
  importInput.accept = '.html,.htm,.json,.md,.markdown,.docx'
  importInput.setAttribute('aria-label', '导入文档')
  importInput.addEventListener('change', event => call(handlers, 'importDocument', event))
  const exportSelect = createSelect({
    ariaLabel: '导出文档格式',
    title: '导出文档',
    placeholder: '导出',
    onChange: value => call(handlers, 'exportDocument', value),
  })
  const fileActions = document.createElement('div')
  fileActions.className = 'lark-doc-workspace-file-actions'
  const versionActions = [
    { value: 'save-version', label: '另存为版本', key: 'saveVersion', handler: 'openSaveVersion' },
    { value: 'history', label: '历史记录', key: 'versionHistory', handler: 'openVersionHistory' },
    { value: 'comments-history', label: '历史评论', key: 'commentHistory', handler: 'openCommentHistory' },
  ]
  versionActions.forEach(action => { action.button = button(action.label, () => call(handlers, action.handler)) })
  const versionMenu = createSelect({
    ariaLabel: '文档更多操作', placeholder: '⋯', menuMinWidth: 200,
    onChange: value => {
      versionMenu.update({ value: '' })
      call(handlers, versionActions.find(action => action.value === value)?.handler)
    },
  })
  function syncHeader(versions) {
    const inMore = state.headerVisible === false
    const visible = (key, enabled = true) => !!enabled && (!inMore || state.headerActionsInMore?.[key] !== false)
    const importVisible = visible('import', state.importEnabled)
    const exportVisible = visible('export', state.exportEnabled)
    syncChildren(fileActions, [
      { node: importButton, on: importVisible },
      { node: importInput, on: importVisible },
      { node: exportSelect.el, on: exportVisible },
    ])
    if (!exportVisible || (!state.fullscreen && fileActions.parentNode !== header)) exportSelect.close()
    syncChildren(header, [
      { node: localBadge, on: visible('localBadge') },
      { node: maxLengthSelect.el, on: visible('maxLength') },
      { node: saveStatus, on: visible('saveStatus') },
      { node: saveButton, on: visible('save', state.persistenceEnabled) },
      { node: templateSelect.el, on: visible('templates', state.templatesEnabled) },
      { node: fileActions, on: !state.fullscreen && (importVisible || exportVisible) },
      { node: versionMenu.el, on: !inMore && versions.length > 0 },
      ...versionActions.map(action => ({
        node: action.button,
        on: inMore && visible(action.key, versions.includes(action)),
      })),
    ])
    return inMore && header.childElementCount > 0
  }

  const notice = document.createElement('div')
  notice.className = 'lark-doc-notice'
  notice.setAttribute('role', 'status')
  const successIcon = iconNode('check', 14, 'lark-doc-notice-success')
  const noticeText = document.createElement('span')
  let noticeTimer
  let lastNotice
  const noticeClose = closeButton('关闭提示', () => call(handlers, 'clearNotice'))
  notice.appendChild(noticeText)
  notice.appendChild(noticeClose)

  owned.push(header, notice)
  const panels = createLazyView(() => import('./workspacePanels'), 'createWorkspacePanels', { host: panelHost, handlers }, {
    isOpen: state => !!((state.templateOpen && state.templatesEnabled) || (state.historyOpen && state.historyEnabled) || (state.aiOpen && state.aiEnabled)),
    onError: () => call(handlers, 'onLoadError'),
  })

  function update(next = {}) {
    Object.assign(state, next)
    const versions = versionActions.filter(action => action.key === 'commentHistory' ? state.commentHistoryAvailable : state.historyEnabled)
    const moreActionsVisible = syncHeader(versions)
    if (headerHost) mountNode(headerHost, header, true)
    mountNode(noticeHost, notice, !!state.notice)
    panels.update(state)

    maxLengthSelect.update({ options: state.maxLengthOptions, value: state.maxLength })
    const saveVersionDisabled = !state.versionCanCreate || state.importing
    versionActions[0].button.disabled = saveVersionDisabled
    versionMenu.update({ value: '', options: versions.map(({ value, label }) => ({ value, label, disabled: value === 'save-version' && saveVersionDisabled })) })
    saveStatus.classList.toggle('is-error', !!state.storageError)
    setText(saveStatus, state.saveStatus)
    setDisabled(saveButton, state.readonly || state.importing)
    // 保存目标只用于读屏补充，入口保持「保存」。
    setAttr(saveButton, 'aria-description', state.persistenceLabel ? `保存到${state.persistenceLabel}` : null)
    templateSelect.update({ options: state.templateOptions, value: '', disabled: state.readonly || state.importing })
    setDisabled(importButton, state.readonly || state.importing)
    setText(importButton, state.importLabel || '导入')
    setAttr(importButton, 'aria-busy', state.importing ? 'true' : null)
    if (state.importAccept) importInput.accept = state.importAccept
    exportSelect.update({ options: state.exportOptions, value: '' })

    setText(noticeText, state.notice)
    if (lastNotice !== state.notice) {
      lastNotice = state.notice
      clearTimeout(noticeTimer)
      const imported = state.notice === '导入完成'
      notice.classList.toggle('is-import-success', imported)
      if (imported) notice.insertBefore(successIcon, noticeText)
      else successIcon.remove()
      if (imported) noticeTimer = setTimeout(() => call(handlers, 'clearNotice', '导入完成'), 3000)
    }
    return moreActionsVisible
  }

  return {
    el: header,
    fileActions: { el: fileActions, close: exportSelect.close },
    update,
    focusTemplateSearch() { panels.focusTemplateSearch() },
    focusImageAI() { panels.focusImageAI() },
    destroy() {
      clearTimeout(noticeTimer)
      versionMenu.destroy()
      maxLengthSelect.destroy()
      templateSelect.destroy()
      exportSelect.destroy()
      panels.destroy()
      owned.forEach(node => { if (node.parentNode) node.parentNode.removeChild(node) })
    },
  }
}
