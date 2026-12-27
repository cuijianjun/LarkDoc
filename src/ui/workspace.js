/**
 * 工作台外壳 —— 原生 DOM 版（阶段 5 批次 5G）。
 *
 * 持久化、模板、导入导出和 AI 业务状态由 WorkspaceController 持有；本模块只负责
 * 把一份 state 渲染成 DOM，并通过 handlers 把用户动作交回工作台。
 */

import { createSelect } from './select'
import { iconNode } from './icon'
import { mountNode, setAttr, setText, syncChildren } from './dom'
import { createWorkspacePanels } from './workspacePanels'
import { LARK_DOC_IMPORT_FORMATS } from '../components/lark-doc/larkDocConfig'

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
  const canImport = () => state.importEnabled && !state.readonly && !state.importing && state.importAccept
  const panels = createWorkspacePanels({
    host: panelHost, handlers, pickImport,
    closeImport() { state.importOpener = null; panels.update(state) },
  })

  function pickImport(accept = state.importAccept) {
    if (!canImport()) return false
    importInput.accept = accept
    importInput.click()
    return true
  }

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
    placeholder: '模板',
    onChange: value => call(handlers, 'applyTemplate', value),
  })
  // 导入 / 导出是两个独立入口：显隐各由 config.importExport.importEnabled /
  // exportEnabled 决定，文案与 accept 也跟着配置走（默认值仍是不传配置时的老样子）。
  const importButton = button('导入', () => pickImport())
  const importStatus = document.createElement('div')
  const importProgress = document.createElement('span')
  importProgress.className = 'lark-doc-import-progress'
  importProgress.setAttribute('role', 'status')
  importProgress.setAttribute('aria-live', 'polite')
  const retryImport = button('重试失败项', () => call(handlers, 'retryImport'))
  const rollbackImport = button('回滚导入', () => call(handlers, 'rollbackImport'))
  const importInput = document.createElement('input')
  importInput.className = 'lark-doc-file-input'
  importInput.type = 'file'
  importInput.setAttribute('aria-label', '导入文档')
  importInput.addEventListener('change', event => call(handlers, 'importDocument', event))
  const exportSelect = createSelect({
    ariaLabel: '导出文档格式',
    placeholder: '导出',
    onChange: value => call(handlers, 'exportDocument', value),
  })
  const historyButton = button('本地快照', () => call(handlers, 'toggleHistory'))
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
    const statusHost = state.compactHeader ? importStatus : header
    const feedback = [
      { node: saveStatus, on: visible('saveStatus', !state.compactHeader || !!state.storageError) },
      { node: importProgress, on: !!state.importEnabled && !!state.importProgressState },
      { node: retryImport, on: !!state.importEnabled && !!state.importProgressState?.canRetry },
      { node: rollbackImport, on: !!state.importEnabled && !!state.importProgressState?.canRollback },
    ]
    if (state.compactHeader) syncChildren(importStatus, feedback)
    mountNode(noticeHost, importStatus, state.compactHeader && feedback.some(item => item.on))
    syncChildren(header, [
      { node: localBadge, on: visible('localBadge') },
      { node: maxLengthSelect.el, on: visible('maxLength') },
      ...(statusHost === header ? feedback : []),
      { node: saveButton, on: visible('save', state.persistenceEnabled) },
      { node: templateSelect.el, on: visible('templates', state.templatesEnabled) },
      { node: fileActions, on: !state.fullscreen && (importVisible || exportVisible) },
      { node: historyButton, on: visible('localHistory', state.localSnapshotsAvailable ?? state.historyEnabled) },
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

  function update(next = {}) {
    const previousImportAccept = state.importAccept
    Object.assign(state, next)
    // 未细分导入/导出开关时沿用工作台总开关，不能让两个入口默认消失。
    state.importEnabled = next.importEnabled ?? state.importExportEnabled
    state.exportEnabled = next.exportEnabled ?? state.importExportEnabled
    const versions = versionActions.filter(action => action.key === 'commentHistory' ? state.commentHistoryAvailable : state.historyEnabled)
    const moreActionsVisible = syncHeader(versions)
    if (headerHost) mountNode(headerHost, header, true)
    mountNode(noticeHost, notice, !!state.notice)
    if (!canImport() || !state.importOpener?.isConnected) state.importOpener = null
    panels.update(state)

    maxLengthSelect.update({ options: state.maxLengthOptions, value: state.maxLength })
    const saveVersionDisabled = !state.versionCanCreate || state.importing
    versionActions[0].button.disabled = saveVersionDisabled
    versionMenu.update({ value: '', options: versions.map(({ value, label }) => ({ value, label, disabled: value === 'save-version' && saveVersionDisabled })) })
    saveStatus.classList.toggle('is-error', !!state.storageError)
    setText(saveStatus, state.saveStatus)
    setDisabled(saveButton, state.readonly || state.importing)
    setAttr(saveButton, 'aria-description', state.persistenceLabel ? `保存到${state.persistenceLabel}` : null)
    templateSelect.update({ options: state.templateOptions, value: '', disabled: state.readonly || state.importing })
    setDisabled(importButton, state.readonly || state.importing)
    const progress = state.importProgressState
    setText(importButton, state.importing ? (progress ? `导入中 ${progress.progress || 0}%` : '导入中…') : (state.importLabel || '导入'))
    setText(importProgress, progress ? (progress.failed ? `导入 ${progress.progress}% · 失败 ${progress.failed} 项` : `导入 ${progress.progress}% · ${progress.completed}/${progress.total}`) : '')
    setDisabled(retryImport, state.importing || typeof handlers.retryImport !== 'function')
    setDisabled(rollbackImport, state.importing || typeof handlers.rollbackImport !== 'function')
    if (state.importAccept !== previousImportAccept) importInput.accept = state.importAccept || ''
    exportSelect.update({ options: state.exportOptions, value: '' })
    setAttr(historyButton, 'aria-expanded', state.historyOpen ? 'true' : 'false')
    setAttr(historyButton, 'title', '本地快照')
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
    requestImportFormat(value) {
      if (!canImport()) return false
      const format = LARK_DOC_IMPORT_FORMATS.find(item => item.value === value)
      if (!format) return false
      const allowed = state.importAccept.split(',')
      const accept = format.extensions.map(ext => `.${ext}`).filter(ext => allowed.includes(ext)).join(',')
      return !!accept && pickImport(accept)
    },
    requestImport(opener) {
      if (!canImport()) return false
      if (!opener || !panelHost?.isConnected || !document.defaultView?.HTMLDialogElement?.prototype.showModal) return pickImport()
      state.importOpener = opener
      panels.update(state)
      return true
    },
    focusTemplateSearch() { panels.focusTemplateSearch() },
    focusImageAI() { panels.focusImageAI() },
    destroy() {
      clearTimeout(noticeTimer)
      versionMenu.destroy()
      maxLengthSelect.destroy()
      templateSelect.destroy()
      exportSelect.destroy()
      panels.destroy()
      header.remove()
      importStatus.remove()
      notice.remove()
    },
  }
}
