import { paragraphAuthors, can, compactDesktop, currentBusinessState, feishuDesktop, dispatchWorkspaceImport, documentMenuChildren, documentMenuItems, documentPreferences,
  referenceDocumentMenuChildren, referenceDocumentMenuItems, supportsDocumentAction as host, translationLanguages } from './documentMenuView'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { createMentionId } from '../../../core/blocks/mention'
import { referencePanelState, saveReferenceVisibility } from '../../../providers/referencePanel'

/** 「显示引用列表」开关：读 provider 实际值 → 弹显示/隐藏确认 modal → 写入 provider（无 provider 时走宿主 intent；都无则降级提示）。 */
export async function runReferenceVisibilityToggle(ed, current = () => true) {
  const ref = referencePanelState(ed)
  if (!current() || !ref.current() || ed._referenceVisibilityPending?.current() || ed._referenceVisibilityDialog) return false
  if (!ref.usable) {
    ed.showDocumentToast?.('当前文档未接入引用列表服务，无法切换显示引用列表。', 'info')
    return false
  }
  const next = !ref.checked
  async function submit(skipPrompt) {
    if (!current()) return false
    const saved = await saveReferenceVisibility(ed, ref, next, skipPrompt)
    if (saved && current()) ed.closeTopbarMore?.()
    return saved
  }
  if (!next && ref.skipPrompt) return submit(false)
  const { createReferenceVisibilityDialog } = await import('../../../ui/referencePanel')
  if (!current() || !ref.current() || ed._referenceVisibilityDialog) return false
  const host = ed.$refs?.root || ed.$el || (typeof document !== 'undefined' ? document.body : null)
  if (!host) return false
  return new Promise(resolve => {
    const finish = result => { ed._referenceVisibilityDialog = null; resolve(result) }
    const dialog = createReferenceVisibilityDialog({
      kind: next ? 'show' : 'hide', host,
      onCancel: () => finish(false),
      onConfirm: skip => finish(submit(skip)),
    })
    ed._referenceVisibilityDialog = { destroy() { dialog.destroy(); finish(false) } }
  })
}

function documentPanelScope(ed, service, valid = () => true) {
  const { session, editor, onDocumentAction } = ed
  const doc = editor.state.doc, opener = ed._topbarMoreTrigger
  const provider = service && session?.getProvider?.(service)
  const documentId = session?.documentId, actorId = session?.user?.id, tenantId = session?.tenantId
  const identity = session?._privateIdentityGeneration, auth = session?._authorizationGeneration
  const current = () => !ed._isDestroyed && !ed._isBeingDestroyed && ed.nativeScopeValid !== false &&
    !ed.versionPreviewPageId && ed.editor === editor && !editor.isDestroyed && editor.state.doc === doc &&
    ed.session === session && !session?._destroyed && session?.documentId === documentId && session?.tenantId === tenantId &&
    session?.user?.id === actorId && session?._privateIdentityGeneration === identity && session?._authorizationGeneration === auth &&
    ed.onDocumentAction === onDocumentAction && (!service || session?.getProvider?.(service) === provider) && can(ed, 'canView') &&
    ed.$refs.root.dataset.themePreset === 'feishu' && ed.$el.ownerDocument.defaultView.innerWidth > 760 && valid()
  const listeners = []
  let closed = false
  function close() {
    if (closed) return
    closed = true
    listeners.splice(0).forEach(off => off())
    if (service && current() && opener?.isConnected) opener.focus({ preventScroll: true })
  }
  function check() {
    if (!closed && !current()) close()
    return !closed
  }
  function bind(key, destroy) {
    ed[key]?.destroy()
    ed[key] = { destroy: close, check }
    listeners.push(() => { ed[key] = null; destroy() })
    for (const event of ['identity', 'capabilities', 'editor', 'provider-changed', 'comments-reset']) {
      const off = session?.on?.(event, check)
      if (typeof off === 'function') listeners.push(off)
    }
    const win = ed.$el.ownerDocument.defaultView
    win.addEventListener('resize', check)
    listeners.push(() => win.removeEventListener('resize', check))
    editor.on?.('update', check)
    listeners.push(() => editor.off?.('update', check))
  }
  return { doc, provider, documentId, actorId, tenantId, bind, close, check }
}

async function toggleParagraphAuthors(ed) {
  if (ed._paragraphAuthors) { ed._paragraphAuthors.destroy(); return true }
  const source = paragraphAuthors(ed)
  if (!source) return false
  const scope = documentPanelScope(ed, null, () => paragraphAuthors(ed) === source)
  if (!scope.check()) return false
  let names = source
  if (typeof source === 'function') {
    const ticket = ed._authorRead = {}
    try { names = await source() } catch { names = null }
    if (ticket !== ed._authorRead || !scope.check()) return false
    if (!names || typeof names !== 'object' || Array.isArray(names)) {
      ed.showDocumentToast?.('段落作者暂不可用，请稍后重试', 'info')
      return false
    }
  }
  const marked = []
  scope.doc.descendants((node, pos) => {
    const id = node.isTextblock && node.attrs.blockId
    if (!id || !Object.prototype.hasOwnProperty.call(names, id) || typeof names[id] !== 'string' || !names[id].trim()) return
    marked.push(Decoration.node(pos, pos + node.nodeSize, { 'data-paragraph-author': names[id] }))
  })
  if (!marked.length) { ed.showDocumentToast?.('暂无可显示的段落作者', 'info'); return false }
  // 直接更新视图装饰。动态注册插件会重建协同视图，令当前正文和刚读取的署名失效。
  const { view } = ed.editor
  const previous = view.props.decorations
  const labels = DecorationSet.create(scope.doc, marked)
  const decorations = state => {
    const base = previous?.(state)
    if (state.doc !== scope.doc) return base ?? null
    if (!base) return labels
    const combined = labels.find()
    base.forEachSet(set => combined.push(...set.find()))
    return DecorationSet.create(state.doc, combined)
  }
  view.setProps({ decorations })
  ed.topbarMoreShowAuthor = true
  scope.bind('_paragraphAuthors', () => {
    if (!view.isDestroyed && view.props.decorations === decorations) view.setProps({ decorations: previous })
    ed.topbarMoreShowAuthor = false
  })
  return true
}

async function openDocumentApps(ed, actionCurrent) {
  const manager = can(ed, 'canManagePermission')
  const scope = documentPanelScope(ed, 'documentApp', () => can(ed, 'canManagePermission') === manager)
  const { provider, documentId, actorId, tenantId, check, close } = scope
  const { createDocumentAppsDialog } = await import('../../../ui/dialogs')
  if (!actionCurrent() || !check()) return false
  const available = !!(documentId && actorId && provider)
  const embedded = provider?.capabilities?.provider === 'documentApp'
  const pending = ed._documentAppWrites || (ed._documentAppWrites = new Map())
  const key = id => JSON.stringify([tenantId, documentId, actorId, id])
  let revision = 0, items = [], busy = false, query = ''
  const canChange = item => !busy && !pending.has(key(item.appId)) && ed.writable() &&
    ed.session.can('canManagePermission') && item.canManage !== false &&
    typeof provider?.[item.installed ? 'uninstall' : 'install'] === 'function'
  const invoke = (method, input) => embedded ? provider[method]({ actorId, tenantId }, { documentId, ...input })
    : method === 'list' ? provider.list(documentId) : provider[method](documentId, input.query ?? input.appId)
  function render(message) {
    if (check()) view.update(items, message, canChange, busy)
  }
  async function search(value) {
    if (!check() || busy || !available) return
    const ticket = ++revision
    query = value.trim()
    items = []
    const method = query || !provider.list ? 'search' : 'list'
    if (typeof provider[method] !== 'function') return render('当前服务不支持搜索')
    render('正在加载…')
    let result
    try { result = await invoke(method, { query, operationIds: [...pending.values()].filter(op => op.scope === key('')).map(op => op.id) }) }
    catch { /* 读取失败保留搜索词 */ }
    if (ticket !== revision || !check()) return
    if (!Array.isArray(result)) return render('无法读取文档应用，请按回车重试')
    const unique = new Map()
    for (const item of result) {
      if (!item || typeof item.appId !== 'string' || !item.appId.trim() || typeof item.name !== 'string' ||
          !item.name.trim() || typeof item.installed !== 'boolean') continue
      unique.set(item.appId, unique.has(item.appId) ? null : item)
    }
    items = Array.from(unique.values()).filter(Boolean)
    for (const item of items) {
      const op = pending.get(key(item.appId))
      if (op && (op.installed === item.installed || (item.operationId === op.id && item.operationStatus === 'rejected'))) pending.delete(key(item.appId))
    }
    render(items.some(item => pending.has(key(item.appId))) ? '操作结果待确认，请重新打开核对' : items.length ? '' : '暂无匹配的文档应用')
  }
  async function change(item) {
    if (!check() || !items.includes(item) || !canChange(item)) return
    const installed = !item.installed, id = createMentionId(), appId = item.appId
    pending.set(key(appId), { id, installed, scope: key('') })
    busy = true
    render('正在处理…')
    let result
    try { result = await invoke(installed ? 'install' : 'uninstall', { appId, idempotencyKey: id }) }
    catch (error) {
      const rejected = error?.providerResult
      if (rejected?.status === 'rejected' && rejected.allowed !== false && ![401, 403].includes(Number(rejected.code)) &&
          (rejected.operationId == null || rejected.operationId === id)) result = false
    }
    busy = false
    if (result === false && pending.get(key(appId))?.id === id) pending.delete(key(appId))
    if (!check()) return
    if (result === false) return render('操作未完成，请重试')
    await search(query)
  }
  const view = createDocumentAppsDialog({ host: ed.$refs.dialogHost || ed.$el, close, search, change, available })
  scope.bind('_documentAppDialog', view.destroy)
  if (available) search('')
  else render('当前文档未接入应用目录')
  return true
}

// notify 是插入意图，只有当前文档的通知服务能证明送达。
async function openMentionList(ed, actionCurrent) {
  const { doc, provider, documentId, actorId, tenantId, bind, close, check } = documentPanelScope(ed, 'mention')
  const { createDocumentMentionsDialog } = await import('../../../ui/dialogs')
  if (!actionCurrent() || !check()) return false
  const people = new Map(), instances = new Map()
  doc.descendants(node => {
    if (node.type.name !== 'mention' || node.attrs.kind !== 'user') return
    const { id, name, mentionId } = node.attrs
    if (mentionId) instances.set(mentionId, instances.has(mentionId) ? null : id)
    if (typeof id === 'string' && id.trim() && !people.has(id)) people.set(id, name || id)
  })
  const pending = ed._mentionNotifications || (ed._mentionNotifications = new Map())
  const key = id => JSON.stringify([tenantId, documentId, actorId, id])
  const context = { documentId, actorId, tenantId }
  const available = !!(actorId && documentId && provider?.list)
  const statuses = new Map(), notifyable = new Map()
  const embedded = provider?.capabilities?.provider === 'mention'
  let allInScope = false
  let allowed = false, busy = false
  const writable = () => allowed && ed.writable() && can(ed, 'canEdit')
  function render(message = '') {
    if (!check()) return
    const rows = Array.from(people, ([id, name]) => ({ id, name, notifyable: notifyable.has(id),
      notified: pending.has(key(id)) ? undefined : statuses.get(id) }))
    view.update(rows, message, !busy && writable() && typeof provider?.notify === 'function',
      !busy && writable() && allInScope && typeof provider?.notifyAll === 'function')
  }
  async function request(ids) {
    if (busy || !check() || !available) return
    const method = !ids ? 'list' : ids.single ? 'notify' : 'notifyAll'
    const userIds = ids?.users
    if (userIds && (!writable() || !userIds.length || typeof provider[method] !== 'function' ||
        (method === 'notifyAll' && !allInScope) || userIds.some(id => !notifyable.has(id) || !people.has(id) || statuses.get(id) !== false || pending.has(key(id))))) return
    const operationId = userIds && createMentionId()
    userIds?.forEach(id => pending.set(key(id), operationId))
    busy = true
    render(userIds ? '正在发送…' : '正在读取通知状态…')
    let result
    try {
      const operationIds = [...new Set([...people.keys()].map(id => pending.get(key(id))).filter(Boolean))]
      if (embedded) {
        result = await provider[method](context, userIds ? { documentId, userIds, idempotencyKey: operationId,
          mentionIds: userIds.map(id => notifyable.get(id)) } : { documentId, operationIds })
      } else if (method === 'notify') result = await provider.notify(documentId, notifyable.get(userIds[0]))
      else if (method === 'notifyAll') result = await provider.notifyAll(documentId)
      else result = await provider.list(documentId)
      if (userIds && result === undefined && check()) {
        result = embedded ? await provider.list(context, { documentId, operationIds }) : await provider.list(documentId)
      }
      if (Array.isArray(result)) result = { ...context, operationId, canNotify: true, items: result }
    } catch (error) {
      const rejection = error?.providerResult
      if (rejection?.status === 'rejected' && rejection.canNotify === true && rejection.allowed !== false &&
          rejection.documentId === documentId && rejection.actorId === actorId && (!tenantId || rejection.tenantId === tenantId) &&
          rejection.operationId === operationId && ![401, 403].includes(Number(rejection.code))) result = false
    }
    busy = false
    if (userIds && result === false) {
      for (const id of userIds) if (pending.get(key(id)) === operationId) pending.delete(key(id))
      return render('通知未发送，请重试')
    }
    if (!check()) return
    if (!result || result.allowed === false || result.ok === false || ['deny', 'approval_required', 'error', 'failed', 'rejected', 401, 403].includes(result.status) ||
        [401, 403].includes(Number(result.code)) || result.documentId !== documentId || result.actorId !== actorId || !Array.isArray(result.items) ||
        (tenantId && result.tenantId !== tenantId) || (userIds && result.operationId !== operationId)) {
      allowed = false
      return render(userIds ? '通知结果待确认，请重新打开核对' : '通知状态读取失败，请重新打开核对')
    }
    allowed = result.canNotify === true
    statuses.clear()
    notifyable.clear()
    const entries = result.items.map(item => {
      if (!item?.target) return item
      const { id, target, status, notifyable } = item
      return { userId: target.id, mentionId: id, notifyable: notifyable === true && !!id,
        notified: status === 'notified' ? true : status === 'unnotified' ? false : undefined }
    })
    const seen = new Set()
    for (const item of entries) {
      if (!people.has(item?.userId)) continue
      const id = item.userId
      // 缺失或冲突的回执不允许作为「未通知」重发。
      if (instances.get(item.mentionId) !== id || seen.has(item.mentionId) || typeof item.notified !== 'boolean' ||
          (statuses.has(id) && statuses.get(id) !== item.notified)) {
        statuses.set(id, undefined)
        continue
      }
      seen.add(item.mentionId)
      statuses.set(id, item.notified)
      if (item.notifyable === true && typeof item.mentionId === 'string' && item.mentionId.trim()) notifyable.set(id, item.mentionId)
    }
    for (const item of entries) {
      const id = item?.userId
      if (statuses.get(id) === undefined) continue
      if (item.notified || (item.operationStatus === 'rejected' && item.operationId === pending.get(key(id)))) pending.delete(key(id))
    }
    // 直连 notifyAll 无名单参数，名单不完整或尚有未确认写入时不得调用。
    allInScope = embedded || (seen.size === instances.size && entries.length === seen.size &&
      entries.every(item => item.notified === true || item.notifyable === true) &&
      [...people.keys()].every(id => !pending.has(key(id)) && statuses.get(id) !== undefined))
    render(userIds?.some(id => pending.has(key(id))) ? '通知结果待确认，请重新打开核对' : '')
  }
  const view = createDocumentMentionsDialog({ host: ed.$refs.dialogHost || ed.$el, close, request })
  bind('_mentionsDialog', view.destroy)
  if (available && people.size) request()
  else render(people.size ? '未接入通知服务，送达状态待确认' : '')
  return true
}

export async function runReferenceDocumentMenuAction(ed, id, value, event, current = () => true) {
  if (id === 'translate' && (ed.larkDocConfig?.features?.translation === false || ed.contentCopyAllowed?.() === false)) return false
  const item = referenceDocumentMenuItems(ed).find(item => item.id === id)
    || referenceDocumentMenuChildren(ed, 'permissions').concat(referenceDocumentMenuChildren(ed, 'more')).find(item => item.id === id)
    || (id === 'create' && compactDesktop(ed) && can(ed, 'canView') && (ed.versionPreviewPageId || ed.writable()) && host(ed, 'create') ? { id } : null)
    || (id === 'version-trash' && ed.compactHeader && ed.versionCanManageTrash ? { id } : null)
  if (!item || item.disabled || item.enabled === false || !current()) return false
  if (item.native && id === 'authors') return toggleParagraphAuthors(ed)
  if (item.native && id === 'applications') return openDocumentApps(ed, current)
  if (id === 'mentions' && item.kind !== 'host') return openMentionList(ed, current)
  if (id === 'references') return runReferenceVisibilityToggle(ed, current)
  if (id === 'translate' && typeof ed.openTranslationMode === 'function') {
    const opened = !!ed.openTranslationMode(value || 'en')
    if (host(ed, 'translate')) {
      await ed.onDocumentAction(Object.freeze({ action: 'translate', type: value ?? 'en',
        documentId: ed.session?.documentId ?? null, actorId: ed.session?.user?.id ?? null }))
    }
    return current() && opened
  }
  if (item.preferenceIntent) return updateDocumentPreference(ed, item, value, current)
  if (id === 'mode') {
    if (!(ed.modeOptions || []).some(item => item.id === value)) return false
    ed.setMode(value)
  } else if (id === 'length-limit' && ed.compactHeader) {
    if (!referenceDocumentMenuChildren(ed, id).some(item => item.value === value)) return false
    ed.larkDocConfig.limits.maxLength = value
  } else if (id === 'import') {
    if (!referenceDocumentMenuChildren(ed, id).some(format => format.value === value)) return false
    return dispatchWorkspaceImport(ed, value)
  } else if (id === 'create' && ed.compactHeader && value === 'import') {
    if (!referenceDocumentMenuChildren(ed, id).some(item => item.value === value && item.enabled)) return false
    return ed.$emit('workspace-import')
  } else if (id === 'notifications') ed.toggleNotify(event)
  else if (id === 'presentation') { if (ed.toggleSlides() === false) return false }
  else if (id === 'ai') ed.$emit('ai-request', 'chat')
  else if (['information', 'page-settings'].includes(id) && item.kind !== 'host') return typeof ed.openDocumentInformation === 'function' && ed.openDocumentInformation(id, current)
  else if (id === 'workspace-search' || id === 'create' || id === 'translate' || item.kind === 'host' || (['follow', 'template'].includes(id) && host(ed, id))) {
    if (id === 'create') {
      if (!referenceDocumentMenuChildren(ed, 'create').some(item => item.value === value && item.enabled)) return false
      if (compactDesktop(ed) && !host(ed, 'create')) {
        const row = ed.createMenuRows.find(item => item.id === value)
        ed.closeTopbarMore()
        ed.onCreateMenuItem(row)
        return true
      }
    }
    if (!host(ed, id === 'workspace-search' ? 'search' : id)) return false
    if (id === 'translate' && value !== undefined && !translationLanguages.some(([code]) => code === value)) return false
    const result = await ed.onDocumentAction(Object.freeze({ action: id === 'workspace-search' ? 'search' : id,
      ...(value === undefined ? {} : { type: value }), documentId: ed.session?.documentId ?? null, actorId: ed.session?.user?.id ?? null }))
    if (result === false || !current()) return false
  } else return runDocumentMenuAction(ed, id, value, event, current)
  return current()
}

async function updateDocumentPreference(ed, item, intent, current) {
  const visible = item.preferenceIntent
  if (!intent || intent.provider !== visible.provider || intent.session !== visible.session || intent.key !== visible.key) return false
  const session = ed.session, provider = session.getProvider('documentBusiness'), id = item.id
  const { field, capability, added, removed, revision = 'preferenceRevision' } = documentPreferences[id]
  const desktop = feishuDesktop(ed)
  const state = currentBusinessState(ed, provider?.getState()), original = provider?.getPending()[0]
  const docId = session.documentId, principalId = session.user?.id
  const active = () => current() && !ed.versionPreviewPageId && (!desktop || feishuDesktop(ed) && ed.nativeScopeValid !== false) &&
    ed.session === session && session.getProvider('documentBusiness') === provider &&
    session.documentId === docId && session.user?.id === principalId && can(ed, 'canView')
  if (!active() || state?.status !== 'active' || state.capabilities?.[capability] !== true ||
    typeof state[field] !== 'boolean' || (original && original.kind !== id)) return false
  const value = !state[field]
  if (desktop && id === 'template' && !original && ed._referenceMoreTicket) {
    // 只临时改变开关。模板标签和使用入口仍须等待业务服务确认。
    ed._referenceMoreTicket.template = { value, active }
    ed.topbarMoreRevision += 1
  }
  let receipt
  try {
    receipt = original ? await provider.query(original.operationId) : await provider.execute({
      kind: id,
      operationId: 'business-' + Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join(''),
      expectedRevision: state[revision], value,
    })
  } catch (error) {
    if (error?.code === 'PG_BUSINESS_CONFLICT' && active()) {
      try { await provider.load() } catch { /* The next authorized read can refresh the state. */ }
      if (active()) ed.showDocumentToast?.(id === 'template' ? '模板状态已更新，请核对后再操作。' : '个人偏好已更新，请核对后再操作。', 'info')
      return false
    }
  }
  if (!active()) return false
  if (receipt?.status !== 'committed' || receipt.kind !== id) {
    if (id === 'pin') ed.showDocumentToast?.(provider.getPending()[0]?.kind === id
      ? '置顶结果待确认，请查询上次置顶操作。' : '置顶操作未完成，请重试。', 'info')
    if (id === 'template') ed.showDocumentToast?.(provider.getPending()[0]?.kind === id
      ? '模板状态待确认，请查询上次模板操作。' : '转换操作未完成，请重试。', 'info')
    return false
  }
  let latest
  try { latest = currentBusinessState(ed, await provider.load()) } catch { /* An acknowledged write can outlive this read. */ }
  if (!active()) return false
  const confirmed = latest?.status === 'active' && latest[revision] === receipt.revision &&
    typeof latest[field] === 'boolean' && (original || latest[field] === value)
  if (confirmed) {
    const message = latest[field] ? added : desktop && id === 'favorite' ? '已从“收藏”中移除' : removed
    if (desktop && id === 'pin') ed.showDocumentToast?.(message, 'pin')
    else if (message) ed.showDocumentToast?.(message)
  } else ed.showDocumentToast?.(latest ? '操作已提交，请以当前文档状态为准。' : '操作已提交，暂时无法读取最新状态。', 'info')
  return true
}

export async function runDocumentMenuAction(ed, id, value, event, current = () => true) {
  if (id === 'translate' && (ed.larkDocConfig?.features?.translation === false || ed.contentCopyAllowed?.() === false)) return false
  if (id === 'version-trash' && ed.compactHeader && can(ed, 'canView') && ed.versionCanManageTrash && current()) {
    ed.closeHeaderMenu()
    await ed.openVersionPanel({ kind: 'saved' })
    return current() && ed.versionPanelOpen && ed.openVersionTrash()
  }
  const item = documentMenuItems(ed).find(item => item.id === id) || documentMenuChildren(ed, 'permissions').concat(documentMenuChildren(ed, 'more')).find(item => item.id === id) || (id === 'information-host' && host(ed, id) && ['访问记录', '操作记录', '隐私设置'].includes(value) ? { id } : null)
  if (!item || item.disabled || (!can(ed, 'canView') && !(id === 'delete' && item.kind === 'business'))) return false
  if (id === 'translate' && typeof ed.openTranslationMode === 'function') {
    ed.closeHeaderMenu()
    return !!ed.openTranslationMode(value || 'en')
  }
  if (item.kind === 'submenu' && value === undefined) return false
  if (id === 'save-version') return ed.openSaveVersion(ed._topbarMoreTrigger || event?.currentTarget, current)
  if (id === 'widgets') return ed.runDocumentWidget(value, event, current)
  ed.closeHeaderMenu()
  if (item.preferenceIntent) return updateDocumentPreference(ed, item, value, current)
  if (item.kind === 'business') return 'business:' + (id === 'delete' && ed.session.getProvider('documentBusiness').getState()?.status === 'deleted' ? 'restore' : id)
  if (id === 'theme') {
    if (!['default', 'feishu-light', 'feishu-dark'].includes(value)) return false
    const controller = ed.$el?._larkDocTheme
    if (!controller) return false
    controller.setTheme(value === 'feishu-dark' ? 'dark' : 'light', 'auto', value === 'default' ? 'default' : 'feishu')
  }
  else if (id === 'width') { if (!['standard', 'wide', 'full'].includes(value)) return false; ed.setWidthMode(value) }
  else if (id === 'presentation') { if (!['document', 'slides', 'resume'].includes(value)) return false; ed.startPresentation(value) }
  else if (id === 'search') ed.openSearch('replace')
  else if (id === 'download') {
    if (!documentMenuChildren(ed, id).some(item => item.value === value)) return false
    if (['word', 'pdf', 'markdown'].includes(value)) {
      const returnFocus = event?.detail === 0 && compactDesktop(ed) ? ed._topbarMoreTrigger : null
      ed.openExportDialog(value, returnFocus)
    }
    else return (await ed.$emit('workspace-export', value)) === true
  }
  else if (id === 'print') {
    if (!ed.compactHeader) return printEditorDocument(ed, current)
    const scope = await ed.openPrintOptionsDialog?.()
    if (scope === null) return false
    if (scope === 'withComments' && typeof ed.submitLocalExport === 'function') {
      await ed.submitLocalExport('pdf', 'withComments')
      return true
    }
    return (await ed.$emit('workspace-export', 'print')) === true
  }
  else if (id === 'history') await ed.openVersionPanel()
  else if (id === 'saved-versions') {
    if (ed.compactHeader) return current() && ed.enterVersionPreview(value)
    await ed.openVersionPanel({ kind: 'saved' })
    if (!current() || !ed.versionPanelOpen || !ed.versionList.some(version => version.id === value)) return false
    await ed.selectVersion(value)
  }
  else if (id === 'manage-members') ed.openCollaboratorManage()
  else if (id === 'permission-settings') ed.openPermissionDialog()
  else if (id === 'history-comments') {
    if (!ed.openCommentHistory({ currentTarget: ed._topbarMoreTrigger || event?.currentTarget })) return false
  }
  else if (id === 'information' || id === 'mentions') return id
  else if (id === 'references') return runReferenceVisibilityToggle(ed, current)
  else if (host(ed, id)) {
    const intent = { action: id, documentId: ed.session?.documentId ?? null, actorId: ed.session?.user?.id ?? null }
    if (id === 'information-host') intent.tab = value
    if (item.kind === 'switch') intent.enabled = !item.checked
    if (await ed.onDocumentAction(Object.freeze(intent)) === false) return false
  }
  else return false
  return true
}

async function printEditorDocument(ed, allowed = () => true) {
  const editor = ed.editor, session = ed.session, principal = session?.user?.id, generation = session?._privateIdentityGeneration
  if (!ed.featureEnabled('importExport') || !ed.exportCanExport || !can(ed, 'canView') || !editor || editor.isDestroyed) return false
  const current = () => allowed() && !ed._isDestroyed && editor === ed.editor && !editor.isDestroyed && session === ed.session && principal === session?.user?.id && generation === session?._privateIdentityGeneration
  const scope = await ed.openPrintOptionsDialog?.()
  if (scope === null || !current()) return false
  if (scope === 'withComments' || typeof session?.getProvider?.('authorization')?.authorizeExport === 'function') {
    if (typeof ed.submitLocalExport !== 'function') return false
    await ed.submitLocalExport('pdf', scope || 'contentOnly')
    return true
  }
  const folded = Array.from(editor.storage.larkDoc?.folded || [])
  folded.forEach(id => editor.commands.toggleLarkDocFoldById(id))
  ed.$nextTick(() => {
    try { if (current() && can(ed, 'canView') && can(ed, 'canExport')) window.print() }
    finally { if (current()) folded.forEach(id => editor.commands.toggleLarkDocFoldById(id)) }
  })
  return true
}
