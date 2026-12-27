/** Demo-only host for the existing documentBusiness port; dialogs never write by themselves. */
import { openHostFormDialog } from './host-dialog.js'
import { hostFolderTrail } from './host-location-browser.js'

function folderPath(folder, visible) {
  return hostFolderTrail(folder, visible).map(item => item.name).join(' / ')
}

export function createDemoDocumentBusinessHost({ provider, getContext, isCurrent, getState, onChange, onStatus, onCommitted, uploadImport, ownerDocument = document }) {
  const actions = ['follow', 'favorite', 'pin', 'shortcut', 'move', 'duplicate', 'template', 'delete', 'transfer-ownership', 'create-folder', 'directory-import']
  const personal = ['follow', 'favorite', 'pin', 'shortcut']
  const labels = { follow: '关注', favorite: '收藏', pin: '置顶', shortcut: '添加快捷方式', move: '移动文档', duplicate: '创建副本', template: '转换为模板', delete: '删除文档', restore: '恢复文档', 'create-folder': '新建文件夹', 'directory-import': '导入为在线文档', 'transfer-ownership': '转移所有权' }
  let scope = null, key = null, unsubscribe = null, cancelChooser = null, busy = false, ready = false, disposed = false, importAbort = null
  const contextKey = value => value && JSON.stringify([value.principalId, value.generation, value.identity, value.authorization])
  const current = value => !disposed && value === scope && isCurrent(value)
  const pending = () => current(scope) ? provider.getPending() : []
  const snapshot = () => ready && current(scope) ? provider.getState() : null
  const changed = () => onChange?.()
  const notify = (value, message) => { if (current(value)) onStatus?.(message) }
  const closeChooser = () => { cancelChooser?.(); cancelChooser = null }
  const kindFor = action => action === 'delete' && snapshot()?.status === 'deleted' ? 'restore' : action
  function allowed(action) {
    const state = snapshot(), kind = kindFor(action)
    const capability = kind === 'transfer-ownership' ? 'canTransferOwnership' : kind === 'template' ? 'canConvertTemplate' : ['create-folder', 'directory-import'].includes(kind) ? 'canCreateFolder' : `can${kind[0]?.toUpperCase()}${kind.slice(1)}`
    return actions.includes(action) && (kind !== 'directory-import' || typeof uploadImport === 'function') && state?.capabilities?.[capability] === true &&
      (kind === 'restore' ? state.status === 'deleted' : state.status === 'active')
  }
  function sameSource(value, state) {
    const next = snapshot()
    return current(value) && next && ['principalId', 'revision', 'preferenceRevision', 'epoch', 'contentRevision', 'authzVersion'].every(field => next[field] === state[field])
  }
  const operationId = () => 'business-' + [...crypto.getRandomValues(new Uint8Array(16))].map(v => v.toString(16).padStart(2, '0')).join('')
  async function choose(kind, state, value) {
    let folders, visible, candidates, formats
    if (kind === 'directory-import') {
      formats = await provider.directoryImportFormats()
      if (!formats.length) { notify(value, '当前环境没有可用的文档导入格式。'); return null }
    }
    if (['shortcut', 'move', 'duplicate', 'create-folder', 'directory-import'].includes(kind)) {
      const available = await provider.folders()
      folders = available.filter(item => item.canWrite === true)
      visible = new Map(available.map(folder => [folder.id, folder]))
      if (!folders.length) { notify(value, '没有当前可写的目标目录；未执行操作。'); return null }
    }
    if (kind === 'transfer-ownership') {
      candidates = await provider.ownershipCandidates()
      if (candidates.revision !== state.revision || candidates.authzVersion !== state.authzVersion || candidates.eligibilityRevision !== state.ownershipEligibilityRevision || !candidates.items.length) {
        notify(value, '所有权候选或资格已变化；未执行操作。'); return null
      }
    }
    if (!sameSource(value, state)) return null
    const previous = ownerDocument.activeElement
    const confirmation = ['delete', 'transfer-ownership'].includes(kind) ? (kind === 'delete' ? '删除' : '转移') : null
    const dialogFields = []
    if (kind === 'duplicate') dialogFields.push({ type: 'input', name: 'name', label: '副本名称', required: true, maxLength: 100,
      preserveWhitespace: true, selectOnOpen: true, unselectedSuffix: ' 副本', value: `${state.title || '文档'} 副本` })
    if (kind === 'create-folder') dialogFields.push({ type: 'input', name: 'name', label: '文件夹名称', required: true, maxLength: 100 })
    if (folders) {
      const recent = folders.filter(item => item.lastUsedAt).sort((a, b) => Date.parse(b.lastUsedAt) - Date.parse(a.lastUsedAt))
      const recentIds = new Set(recent.map(item => item.id))
      const option = item => ({ value: item.id, label: folderPath(item, visible) })
      dialogFields.push({ type: 'location', name: 'folderId', label: '目标目录', required: true,
        options: [{ value: '', label: '请选择' }, ...recent.map(item => ({ ...option(item), group: '最近使用' })),
          ...folders.filter(item => !recentIds.has(item.id)).map(option)],
        browser: { visible, kind,
          documents: ['move', 'shortcut', 'duplicate'].includes(kind)
            ? [{ id: value.documentId, title: state.title, folderId: state.folderId }] : [],
          currentId: kind === 'move' ? state.folderId : undefined, statusInFooter: kind !== 'move' } })
    }
    if (formats) dialogFields.push(
      { type: 'select', name: 'format', label: '导入类型', required: true,
        options: [{ value: '', label: '请选择' }, ...formats.map(item => ({ value: item.format, label: item.format.toUpperCase() }))] },
      { type: 'file', name: 'file', label: '选择文件', required: true,
        accept: [...new Set(formats.flatMap(item => [item.mimeType, '.' + item.format]))].join(',') },
    )
    if (candidates) {
      dialogFields.push({ type: 'select', name: 'targetPrincipalId', label: '新所有者', required: true,
        options: [{ value: '', label: '请选择' }, ...candidates.items.map(item => ({ value: item.principalId, label: item.displayName }))] })
      dialogFields.push({ type: 'checkbox', name: 'removeOldOwner', label: '移除原所有者权限', value: false })
      dialogFields.push({ type: 'select', name: 'oldOwnerPerm', label: '保留原所有者权限', value: 'full_access',
        options: [{ value: 'full_access', label: '完整管理' }, { value: 'edit', label: '编辑' }, { value: 'view', label: '查看' }] })
    }
    if (confirmation) dialogFields.push({ type: 'input', name: 'confirmation', label: `输入“${confirmation}”确认`, required: true, autocomplete: 'off' })

    const position = kind === 'move' && folderPath(visible.get(state.folderId), visible)
    const chooser = openHostFormDialog({
      doc: ownerDocument,
      title: kind === 'move' ? `从 ${position || state.folderName || '当前位置'} 移动到` : kind === 'shortcut' ? '添加快捷方式到' : labels[kind],
      ariaLabel: kind === 'move' ? '移动到' : undefined,
      description: kind === 'move' ? undefined : state.title || value.documentId,
      fields: dialogFields,
      className: kind === 'move' ? 'larkdoc-location-dialog larkdoc-move-dialog larkdoc-location-motion'
        : kind === 'duplicate' ? 'larkdoc-location-dialog larkdoc-copy-dialog larkdoc-location-motion'
          : kind === 'shortcut' ? 'larkdoc-location-dialog larkdoc-shortcut-dialog larkdoc-location-motion'
            : ['create-folder', 'directory-import'].includes(kind) ? 'larkdoc-location-dialog larkdoc-copy-dialog' : '',
      disableWhenMissing: Boolean(folders),
      confirmText: '确定',
      cancelText: '取消',
      danger: kind === 'delete' || kind === 'transfer-ownership',
      // 焦点恢复放在下面：只有身份/上下文仍然有效时才还给触发者。
      returnFocus: false,
      validate: (input) => {
        if (confirmation && input.confirmation !== confirmation) return { field: 'confirmation', message: `请输入“${confirmation}”以确认` }
        if (folders && !folders.some(item => item.id === input.folderId)) return { field: 'folderId', message: '请选择可写的目标目录' }
        if (candidates && !candidates.items.some(item => item.principalId === input.targetPrincipalId)) return { field: 'targetPrincipalId', message: '请选择新所有者' }
        return null
      },
    })
    cancelChooser = () => chooser.close(null)
    const input = await chooser.result
    cancelChooser = null
    if (sameSource(value, state) && previous?.isConnected) previous.focus?.({ preventScroll: true })
    if (!input || !sameSource(value, state)) return null
    return {
      ...(folders ? { folderId: input.folderId } : {}),
      ...(formats ? { file: input.file, format: input.format, mimeType: formats.find(item => item.format === input.format)?.mimeType } : {}),
      ...(['duplicate', 'create-folder'].includes(kind) ? { name: kind === 'duplicate' ? input.name : input.name.trim() } : {}),
      ...(candidates ? { targetPrincipalId: input.targetPrincipalId, expectedAuthzVersion: candidates.authzVersion,
        expectedEligibilityRevision: candidates.eligibilityRevision, removeOldOwner: input.removeOldOwner,
        oldOwnerPerm: input.oldOwnerPerm, stayPut: true } : {}),
    }
  }
  async function publishOutcome(value, result) {
    if (!current(value)) return false
    if (result.status !== 'committed') { notify(value, '业务结果待确认；请查询原操作，不能重新提交。'); changed(); return false }
    notify(value, `${labels[result.kind] || '业务操作'}已提交。`)
    try { await provider.load() } catch { notify(value, '业务操作已提交，但当前读回尚未完成；请核对原操作。') }
    if (!current(value)) return false
    onCommitted?.(result)
    changed(); return true
  }
  return {
    get supportedActions() {
      if (busy) return []
      const original = pending()[0]
      if (!original) return actions.filter(action => !['create-folder', 'directory-import'].includes(action) && allowed(action))
      return provider.workspaceMoveReconciliation && ['move', 'shortcut', 'duplicate', 'create-folder'].includes(original.kind) && original.kind !== 'create-folder' && allowed(original.kind) ? [original.kind] : []
    },
    get pending() { return pending() },
    get folderAction() {
      const original = pending()[0]
      return !busy && (original ? original.kind === 'create-folder' ? 'recover' : null : allowed('create-folder') ? 'create' : null)
    },
    get importAction() {
      const original = pending()[0]
      return !busy && (original ? original.kind === 'directory-import' ? 'recover' : null : allowed('directory-import') ? 'create' : null)
    },
    get canRestore() { return allowed('delete') && kindFor('delete') === 'restore' && !busy && !pending().length },
    sync({ retryUnready = false } = {}) {
      const next = getContext(), nextKey = contextKey(next)
      if (disposed || nextKey === key && (!next || current(scope) && (!retryUnready || ready))) return
      unsubscribe?.(); unsubscribe = null; closeChooser(); importAbort?.abort(); scope = next; key = nextKey; ready = false
      changed()
      if (!next) { provider.reset('authorization-required'); changed(); return }
      unsubscribe = provider.subscribe(() => { if (current(next)) { closeChooser(); changed() } })
      void provider.load().then(() => { if (current(next)) { ready = true; changed() } }).catch(() => { notify(next, '文档业务信息未接通或当前无权读取。'); changed() })
    },
    async run(event) {
      const value = scope, action = event.action
      let state = snapshot()
      if (!current(value) || busy || !allowed(action) || event.actorId != null && event.actorId !== value.principalId || event.documentId != null && event.documentId !== value.documentId) return false
      const original = pending()[0]
      if (original) return provider.workspaceMoveReconciliation && ['move', 'shortcut', 'duplicate', 'create-folder', 'directory-import'].includes(original.kind) && action === original.kind ? this.query() : false
      const kind = kindFor(action)
      busy = true; changed()
      try {
        let source
        if (kind === 'duplicate') {
          await provider.load()
          state = snapshot(); source = getState()
          if (!current(value) || !allowed(action) || !source || source.status !== 'ready' || source.pending?.length || source.epoch !== state.epoch || source.revision !== state.contentRevision) {
            notify(value, '正文水位未确认，不能创建副本。'); return false
          }
        }
        const input = kind === 'template' ? { value: !state.isTemplate } : personal.includes(kind) && kind !== 'shortcut'
          ? { value: !state[kind === 'follow' ? 'followed' : kind === 'favorite' ? 'favorite' : 'pinned'] } : await choose(kind, state, value)
        if (input === null || !sameSource(value, state) || !allowed(action)) return false
        if (kind === 'directory-import') {
          const id = operationId()
          const name = input.file.name.replace(/\.[^.]+$/, '').trim().slice(0, 100) || '导入文档'
          const signal = (importAbort = new AbortController()).signal
          notify(value, '正在验证并转换文件…')
          const assetId = await uploadImport(input.file, input.mimeType, { signal, operationId: id + '-file' })
          if (!current(value) || signal.aborted || !allowed(action)) return false
          return await publishOutcome(value, await provider.importToFolder({ operationId: id, name, assetId, format: input.format, folderId: input.folderId }))
        }
        if (kind === 'move' && input.folderId === state.folderId) { notify(value, '文档已在所选位置。'); return true }
        const submitted = provider.execute({ kind, operationId: operationId(), expectedRevision: personal.includes(kind) ? state.preferenceRevision : state.revision, ...input,
          ...(kind === 'duplicate' ? { sourceEpoch: source.epoch, sourceRevision: source.revision } : {}) })
        changed()
        return await publishOutcome(value, await submitted)
      } catch (error) {
        if (kind === 'move' && (error?.code === 'PG_BUSINESS_CONFLICT' || error?.code === 'PG_BUSINESS_NOT_FOUND')) {
          try { if (current(value)) await provider.load() } catch { /* The next open still checks authorization. */ }
          notify(value, '目标位置或文档状态已变化，请重新选择。')
        } else if (kind === 'duplicate' && ['PG_BUSINESS_CONFLICT', 'PG_BUSINESS_NOT_FOUND'].includes(error?.code)) {
          notify(value, '创建副本失败，请重新选择目标位置。')
        } else if (kind === 'create-folder' && ['PG_BUSINESS_CONFLICT', 'PG_BUSINESS_NOT_FOUND'].includes(error?.code)) {
          notify(value, '新建文件夹失败，请重新选择目标位置。')
        } else if (kind === 'directory-import') {
          notify(value, '导入未完成。请检查文件类型及目录权限。')
        } else notify(value, '业务操作未确认完成；请核对权限或查询保留的原操作。')
        return false
      }
      finally { importAbort = null; busy = false; changed() }
    },
    async query() {
      const value = scope, original = pending()[0]
      if (!current(value) || busy || !original) return false
      busy = true; changed()
      try { return await publishOutcome(value, await provider.query(original.operationId)) }
      catch (error) {
        const rejected = ['duplicate', 'create-folder', 'directory-import'].includes(original.kind) && typeof error?.code === 'string' &&
          !pending().some(item => item.operationId === original.operationId)
        notify(value, rejected ? `${labels[original.kind]}失败，请重新选择目标位置。` : '原业务操作仍未确认或当前无权查询；原键保留。')
        return false
      }
      finally { busy = false; changed() }
    },
    destroy() { if (disposed) return; disposed = true; unsubscribe?.(); closeChooser(); importAbort?.abort(); scope = null; key = null; provider.reset('disposed'); changed() },
  }
}
