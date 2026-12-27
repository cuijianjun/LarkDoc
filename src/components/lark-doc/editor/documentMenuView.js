import { aiNetworkAllows, createNetworkPolicy } from '../../../core/policy/network'
import { normalizeAIProvider } from '../ai'
import { isExportEnabled, isImportEnabled, LARK_DOC_IMPORT_FORMATS, resolveExportOptions, resolveImportAccept, resolveImportFormatId } from '../larkDocConfig'
import { referenceVisibilityModel } from '../../../providers/referencePanel'
export { referenceVisibilityModel }
// Shared presentation of the observed document menu. Business-owned actions are UI intents,
// never local substitutes for a Java grant, move, deletion or persisted preference.
// 图标用 `menu-*`（= 飞书 `data-icon` 原图，见 icons.js）。桌面端「更多」菜单的同一批图标
// 由 topbarMoreMixin 引，两份表指向同一组图标名，避免同一项在两个入口长成两副样子。
const definitions = [
  ['width', '页宽设置', 'menu-width', 'submenu'], ['presentation', '演示模式', 'menu-presentation', 'submenu'],
  ['follow', '关注文档更新', 'menu-follow', 'host'], ['search', '查找和替换', 'menu-find'],
  ['shortcut', '添加快捷方式到', 'menu-shortcut', 'host'], ['move', '移动到', 'menu-move', 'host'],
  ['pin', '添加到“置顶”', 'menu-pin', 'host'], ['favorite', '添加到收藏', 'menu-favorite', 'host'],
  ['template', '转换为模板', 'menu-template', 'host'], ['duplicate', '创建副本', 'menu-duplicate', 'host'],
  ['download', '下载为', 'menu-download', 'submenu'], ['translate', '翻译为英语', 'menu-translate', 'host'],
  ['print', '打印', 'menu-print'], ['save-version', '另存为版本', 'menu-save-version'],
  ['saved-versions', '查看已存版本', 'menu-versions', 'submenu'], ['permissions', '文档权限', 'menu-permission', 'submenu'],
  ['widgets', '文档小组件', 'menu-widgets', 'submenu'], ['information', '文档信息', 'menu-info'],
  ['mentions', '提及的人', 'menu-mention'], ['history', '历史记录', 'menu-history'],
  ['history-comments', '历史评论', 'menu-history-comments'], ['more', '更多', 'menu-more', 'submenu'],
  ['theme', '主题', 'sparkle', 'submenu'], ['delete', '删除', 'menu-delete', 'host'],
]
const separators = new Set(['follow', 'shortcut', 'template', 'print', 'save-version', 'permissions', 'widgets', 'information', 'more'])
const desktopDividers = new Set(['presentation', 'search', 'favorite', 'translate', 'print', 'permissions', 'history-comments'])
export const shortcutHelp = '添加后支持从不同位置展示并链接到原始内容'
export const feishuDividers = ['presentation', 'slides', 'search', 'find', 'favorite', 'translate', 'widgets', 'history-comments']
export const feishuDesktop = ed => !ed.versionPreviewPageId && ed.$refs?.root?.dataset?.themePreset === 'feishu' &&
  ed.$el?.ownerDocument.defaultView?.innerWidth > 760
export const historyBlockedBySidebar = ed => feishuDesktop(ed) && ed.commentSidebarOpen
export const can = (ed, capability) => !ed.session || typeof ed.session.can !== 'function' || ed.session.can(capability)
export const supportsDocumentAction = (ed, action) => typeof ed.onDocumentAction === 'function' &&
  (!Array.isArray(ed.onDocumentAction.supportedActions) || ed.onDocumentAction.supportedActions.includes(action))
export const host = supportsDocumentAction
export const compactDesktop = ed => ed.compactHeader && ed.$el?.ownerDocument.defaultView?.innerWidth > 760

export function paragraphAuthors(ed) {
  const metadata = ed.onDocumentAction?.documentMetadata
  if (!ed.session?.documentId || metadata?.documentId !== ed.session.documentId ||
      !ed.session.user?.id || metadata.actorId !== ed.session.user.id || !can(ed, 'canView')) return null
  return metadata.paragraphAuthors
}

export function dispatchWorkspaceImport(ed, value) {
  const opener = ed._topbarMoreTrigger
  ed.closeTopbarMore()
  if (opener?.isConnected) opener.focus({ preventScroll: true })
  return ed.$emit('workspace-import-format', value)
}
export const documentPreferences = {
  pin: { field: 'pinned', capability: 'canPin', query: '查询上次置顶操作', added: '已置顶', removed: '已取消置顶' },
  favorite: { field: 'favorite', capability: 'canFavorite', query: '查询上次收藏操作', added: '已收藏', removed: '已取消收藏' },
  follow: { field: 'followed', capability: 'canFollow', query: '查询上次关注操作' },
  template: { field: 'isTemplate', capability: 'canConvertTemplate', revision: 'revision', query: '查询上次模板操作', added: '转换成功，可一键使用或分享' },
}
export const translationLanguages = [['en', '英语'], ['zh', '简体中文'], ['zh-Hant', '繁体中文']]

/** 浏览器窄屏文档菜单；首组来自同一顶栏能力，正文选区分享不在这里路由。 */
export function referenceDocumentMenuItems(ed) {
  const readable = can(ed, 'canView')
  const adapter = normalizeAIProvider(ed.aiProvider)
  const aiAllowed = adapter && (adapter.kind !== 'endpoint' || aiNetworkAllows(adapter.endpoint || adapter.baseURL,
    createNetworkPolicy(ed.larkDocConfig?.network), ed.$el?.ownerDocument.defaultView?.location?.href))
  const modeLabel = ['编辑', '修订', '阅读'].includes(ed.modeLabel) ? `${ed.modeLabel}模式` : ed.modeLabel || '编辑模式'
  const desktop = compactDesktop(ed)
  const feishu = desktop && feishuDesktop(ed)
  const writable = readable && ed.writable()
  const create = { id: 'create', label: '新建', icon: 'plus', kind: 'submenu', disabled: !writable || (!host(ed, 'create') && !ed.compactHeader) }
  const hasNamed = Boolean(ed.topbarNamedVersions?.length)
  const documentItems = documentMenuItems(ed)
  const desktopActions = desktop && !ed.versionPreviewPageId ? [
    ...(writable && referenceDocumentMenuChildren(ed, 'create').some(item => item.enabled) ? [create] : []),
    { id: 'import', label: '导入', icon: 'upload', kind: 'submenu', disabled: !writable || !can(ed, 'canEdit') || ed.importing ||
      !isImportEnabled(ed.larkDocConfig) || !resolveImportAccept(ed.larkDocConfig) },
  ] : []
  const items = desktop ? documentItems
    .filter(item => item.id !== 'theme' && (item.id !== 'saved-versions' || hasNamed))
    .flatMap(item => [
      ...(item.id === 'download' ? desktopActions : []),
      { ...item, separator: false, separatorAfter: feishu ? feishuDividers.includes(item.id)
        : desktopDividers.has(item.id) || item.id === (hasNamed ? 'saved-versions' : 'save-version') },
    ]) : [
    { id: 'mode', label: modeLabel, icon: 'mode-edit', kind: 'submenu', disabled: !readable || !ed.modeOptions?.length },
    { id: 'ai', label: '问问AI', icon: 'block-quote', disabled: !readable || !ed.featureEnabled('ai') || !aiAllowed || !ed.writable() },
    { id: 'notifications', label: '通知', icon: 'bell', disabled: !readable || ed.notifyCurrent?.(ed.notificationContext?.()) !== true },
    { id: 'workspace-search', label: '搜索', icon: 'search', separator: true, kind: 'host', disabled: !readable || !host(ed, 'search') },
    create,
    ...documentItems.flatMap(item => [
      { ...item, separator: item.id === 'width' || item.separator },
      ...(item.id === 'information' ? [{ id: 'page-settings', label: '页面设置', icon: 'block-text', disabled: !readable }] : []),
    ]),
    ...(ed.compactHeader ? [{ id: 'length-limit', label: '字数上限', icon: 'block-text', kind: 'submenu', disabled: !writable }] : []),
  ]
  return items.map(item => {
    if (feishu && item.id === 'shortcut') item = { ...item, help: shortcutHelp }
    if (item.id === 'presentation') item = { ...item, kind: 'item' }
    if (item.id === 'mentions') {
      const native = !host(ed, item.id) && ed.$refs?.root?.dataset?.themePreset === 'feishu' && !ed.versionPreviewPageId &&
        ed.$el?.ownerDocument.defaultView.innerWidth > 760 && !!ed.editor?.state?.doc?.descendants
      item = { ...item, kind: native ? 'item' : 'host', disabled: item.disabled || (!native && !host(ed, item.id)),
        hint: '查看正文中提及的人，逐个或批量发送通知。' }
    }
    if (['information', 'page-settings'].includes(item.id) && host(ed, item.id)) item = { ...item, kind: 'host' }
    // 业务 Provider 的 chooser/确认界面尚未挂载时，不把 business intent 当完成执行。
    if (item.kind === 'business') {
      if (host(ed, item.id)) item = { ...item, kind: 'host' }
      else item = { ...item, disabled: true }
    }
    return { ...item, kind: ['follow', 'template'].includes(item.id) ? 'switch' : item.id === 'translate' ? 'submenu' : item.kind || 'item',
      action: 'document:' + item.id, enabled: !item.disabled,
      affordance: item.kind === 'submenu' || item.id === 'translate' ? 'arrow' : 'none',
      title: item.id === 'history-comments' && historyBlockedBySidebar(ed) ? '请先收起评论侧栏'
        : item.disabled ? '当前文档未配置此功能或当前身份无权限。' : item.id === 'follow' ? '' : item.label }
  })
}

export function referenceDocumentMenuChildren(ed, id) {
  if (id === 'mode') return (ed.modeOptions || []).map(item => ({ id: item.id, value: item.id, label: item.label, action: 'document:mode', checked: ed.mode === item.id }))
  if (id === 'import') {
    if (!compactDesktop(ed) || !ed.writable() || !can(ed, 'canEdit') || ed.importing || !isImportEnabled(ed.larkDocConfig)) return []
    return LARK_DOC_IMPORT_FORMATS.filter(format => resolveImportFormatId(ed.larkDocConfig, format.extensions[0]) === format.value)
      .map(({ value, label }) => ({ id, value, label, action: 'document:import', enabled: true }))
  }
  if (id === 'create') {
    const desktop = compactDesktop(ed)
    const canCreate = !ed.compactHeader || host(ed, 'create') || (desktop && !Array.isArray(ed.onDocumentAction?.supportedActions))
    return (ed.createMenuRows || []).filter(item => item.kind === 'item' && (item.id !== 'import' || !desktop)).map(item => ({
      ...item, value: item.id, action: 'document:create',
      ...(ed.compactHeader && item.id === 'import' ? { children: undefined, arrow: false } : {}),
      enabled: ed.compactHeader && item.id === 'import' ? isImportEnabled(ed.larkDocConfig) && !ed.importing : item.enabled !== false && canCreate,
    }))
  }
  if (id === 'length-limit' && ed.compactHeader) return (ed.maxLengthOptions || []).map(item => ({
    id, ...item, checked: item.value === ed.larkDocConfig.limits.maxLength, action: 'document:length-limit',
  }))
  const items = documentMenuChildren(ed, id)
  if (id === 'more' && compactDesktop(ed)) {
    const readable = can(ed, 'canView')
    items.push(
      ...(!ed.topbarNamedVersions?.length ? [versionTrashItem(ed)] : []),
      { id: 'page-settings', label: '页面设置', disabled: !readable, kind: host(ed, 'page-settings') ? 'host' : 'item' },
      { id: 'larkdoc-theme', label: '主题', kind: 'group' },
      ...documentMenuChildren(ed, 'theme').map(item => ({ ...item, disabled: !readable })),
      { id: 'larkdoc-length', label: '字数上限', kind: 'group' },
      ...referenceDocumentMenuChildren(ed, 'length-limit').map(item => ({ ...item, disabled: !readable || !ed.writable() })),
    )
  }
  return items.map(item => {
    if (item.kind === 'business') item = { ...item, kind: 'host', disabled: item.disabled || !host(ed, item.id) }
    return { ...item, action: 'document:' + item.id, enabled: item.disabled !== true, affordance: 'none' }
  })
}

export function currentBusinessState(ed, state) {
  if (!feishuDesktop(ed)) return state
  return ed.nativeScopeValid !== false && state?.docId && state.docId === ed.session?.documentId &&
    state.principalId && state.principalId === ed.session?.user?.id ? state : null
}

export function documentPreference(ed, id, label, port, business) {
  const preference = documentPreferences[id]
  if (!port || !preference) return null
  business = currentBusinessState(ed, business)
  const readable = can(ed, 'canView')
  const pending = readable && business ? port.getPending?.()?.[0] : null
  const querying = pending?.kind === id
  const preview = id === 'template' && ed.topbarMoreBusy && ed._referenceMoreTicket?.template
  const allowed = business?.status === 'active' && business.capabilities?.[preference.capability] === true &&
    typeof business[preference.field] === 'boolean' && readable && (!pending || querying)
  const checked = allowed && preview && preview.active() ? preview.value : readable && business?.[preference.field] === true
  if (querying) label = preference.query
  else if (checked && id === 'favorite') label = '取消收藏'
  else if (checked && id === 'pin') label = compactDesktop(ed) || feishuDesktop(ed) ? '从“置顶”移除' : '取消置顶'
  const session = ed.session
  return { label, kind: id === 'template' || id === 'follow' ? 'switch' : 'personal-preference', checked, disabled: !allowed,
    preferenceIntent: { provider: port, session, key: JSON.stringify([session.documentId, session.user?.id,
      session._privateIdentityGeneration, session._authorizationGeneration, id, querying ? pending.operationId : null,
      querying ? null : business?.[preference.revision || 'preferenceRevision']]) } }
}

export function documentMenuItems(ed, business = ed.session?.getProvider?.('documentBusiness')?.getState()) {
  const port = ed.session?.getProvider?.('documentBusiness')
  return definitions.filter(([id]) => (id !== 'translate' || ed.larkDocConfig?.features?.translation !== false) &&
    (id !== 'history-comments' || !ed._mobileEditorMedia?.matches) &&
    (id !== 'save-version' || ed.compactHeader) && (id !== 'history' || can(ed, 'canEdit'))).map(([id, label, icon, kind = 'item']) => {
    const preference = documentPreference(ed, id, label, port, business)
    if (preference) return { id, icon, ...preference, separator: separators.has(id) }
    let allowed = can(ed, 'canView')
    if (id === 'translate') allowed = allowed && ed.contentCopyAllowed?.() !== false
    if (kind === 'host') allowed = allowed && host(ed, id)
    if (['download', 'print'].includes(id)) allowed = allowed && ed.exportCanExport === true
    if (ed.compactHeader && id === 'download') allowed = allowed && documentMenuChildren(ed, id).length > 0
    if (ed.compactHeader && id === 'print') allowed = allowed && isExportEnabled(ed.larkDocConfig) && ed.larkDocConfig.importExport.exportFormats.includes('print')
    if (['history', 'saved-versions'].includes(id)) allowed = allowed && Boolean(ed.versionProvider)
    if (id === 'save-version') allowed = allowed && ed.versionCanSave === true
    if (id === 'widgets') allowed = allowed && !!ed.documentWidgetItems?.length
    if (id === 'search') allowed = allowed && ed.featureEnabled('search')
    if (id === 'history-comments') allowed = allowed && !historyBlockedBySidebar(ed) && ed.commentCanViewHistory?.() === true
    if (['width', 'presentation'].includes(id)) allowed = allowed && ed.toolbarEnabled('viewModes')
    let checked
    if (port && ['shortcut', 'move', 'duplicate', 'delete'].includes(id)) {
      kind = 'business'; const restore = id === 'delete' && business?.status === 'deleted'
      const flag = restore ? 'canRestore' : `can${id[0].toUpperCase()}${id.slice(1)}`
      allowed = !!business?.capabilities?.[flag] && (restore || can(ed, 'canView'))
      if (restore) label = '恢复文档'
      if (port.workspaceMoveReconciliation && ['move', 'shortcut', 'duplicate'].includes(id) && port.getPending()[0]?.kind === id) {
        label = id === 'move' ? '查询上次移动操作' : id === 'shortcut' ? '查询上次快捷方式操作' : '恢复上次副本操作'
      }
    }
    return { id, label, icon, kind, checked, separator: separators.has(id), disabled: !allowed }
  })
}

export function documentThemeChoice(root) {
  return root?.getAttribute('data-theme-preset') === 'feishu' ? (root.getAttribute('data-theme') === 'dark' ? 'feishu-dark' : 'feishu-light') : 'default'
}

const versionTrashItem = ed => ({ id: 'version-trash', label: '版本回收站', disabled: !ed.versionCanManageTrash,
  title: ed.versionCanManageTrash ? undefined : ed.versionTrashReason })

export function documentMenuChildren(ed, id, appearance, business = ed.session?.getProvider?.('documentBusiness')?.getState()) {
  if (id === 'widgets') return ed.documentWidgetItems || []
  if (id === 'translate') return translationLanguages.map(([value, label]) => ({ id, value, label }))
  if (id === 'theme') return [['default', '经典绿色'], ['feishu-light', '飞书浅色'], ['feishu-dark', '飞书暗色']].map(([value, label]) => ({ id: 'theme', value, label, checked: value === (appearance || documentThemeChoice(ed.$el)) }))
  if (id === 'width') return [['standard', '默认'], ['wide', '较宽'], ['full', '全宽']].map(([value, label]) => ({ id: 'width', value, label, checked: ed.widthMode === value }))
  if (id === 'download') {
    const formats = [['word', 'Word', 'docx'], ['pdf', 'PDF', 'print'], ['markdown', 'Markdown', 'md']]
    if (!ed.compactHeader) return formats.map(([value, label]) => ({ id, value, label }))
    const config = ed.larkDocConfig
    if (!isExportEnabled(config)) return []
    const native = formats.filter(([, , key]) => config.importExport.exportFormats.includes(key)).map(([value, label]) => ({ id, value, label }))
    return native.concat(resolveExportOptions(config)
      .filter(item => ['html', 'json', 'txt'].includes(item.value)).map(item => ({ id, ...item, title: item.hint })))
  }
  if (id === 'presentation') return [{ id: 'presentation', value: 'document', label: '文档模式' }, { id: 'presentation', value: 'slides', label: '幻灯片模式' }, ...(ed.lastSlideIndex > 0 ? [{ id: 'presentation', value: 'resume', label: '回到上次演示位置' }] : [])]
  if (id === 'saved-versions') {
    const list = compactDesktop(ed) || feishuDesktop(ed) ? ed.topbarNamedVersions : ed.versionList
    const versions = (list || []).map(version => ({ id, value: version.id, label: version.label }))
    if (ed.compactHeader || feishuDesktop(ed)) versions.push(versionTrashItem(ed))
    return versions
  }
  if (id === 'permissions') {
    const session = ed.session, port = session?.getProvider?.('documentBusiness')
    const desktop = feishuDesktop(ed)
    const manage = ed.shareCan('canManagePermission') && (!desktop || ed.shareCan('canView'))
    const available = port ? business?.capabilities?.canTransferOwnership === true && typeof port.ownershipCandidates === 'function'
      : host(ed, 'transfer-ownership') && manage
    const transfer = { id: 'transfer-ownership', label: '转移所有权', kind: port ? 'business' : 'host', disabled: !available }
    if (desktop) {
      const handler = ed.onDocumentAction, actor = session?.user?.id, documentId = session?.documentId
      const auth = session?._authorizationGeneration, identity = session?._privateIdentityGeneration
      transfer.disabled ||= !manage || !actor || !documentId || !Array.isArray(handler?.supportedActions) ||
        !host(ed, transfer.id) || handler.getMenuState?.(transfer.id)?.available === false ||
        !!port && (business?.status !== 'active' || business.docId !== documentId || business.ownerId !== actor)
      transfer.transferCurrent = () => !transfer.disabled && feishuDesktop(ed) && handler === ed.onDocumentAction &&
        session === ed.session && session.user?.id === actor && session.documentId === documentId &&
        session._authorizationGeneration === auth && session._privateIdentityGeneration === identity &&
        session.getProvider?.('documentBusiness') === port
    }
    return [{ id: 'manage-members', label: '管理协作者', disabled: !manage },
      { id: 'permission-settings', label: '权限设置', disabled: !manage }, transfer]
  }
  if (id === 'more') return [
    ['applications', '添加文档应用'], ['references', '显示引用列表', 'switch'],
    ['authors', '在段落前显示作者', 'switch'], ['offline', '设为离线可使用', 'switch'], ['report', '举报'],
  ].map(([id, label, kind]) => {
    const state = ed.onDocumentAction?.getMenuState?.(id)
    if ((id === 'applications' || id === 'authors') && !host(ed, id) && ed.$refs?.root?.dataset?.themePreset === 'feishu' &&
        !ed.versionPreviewPageId && ed.$el?.ownerDocument.defaultView.innerWidth > 760 && ed.editor?.state?.doc) {
      const disabled = !can(ed, 'canView') || state?.available === false || (id === 'authors' && !paragraphAuthors(ed))
      return { id, label, kind, native: true, disabled, checked: kind === 'switch' ? !!ed._paragraphAuthors : undefined }
    }
    if (id === 'references') {
      // 开关态与可用性同源：宿主 getMenuState 优先，回退 provider 实际值；无 provider/宿主仍可点，由 action 给出降级提示。
      const ref = referenceVisibilityModel(ed)
      return { id, label, kind, checked: ref.checked, enabled: true, title: ref.title }
    }
    const unknownOffline = id === 'offline' && feishuDesktop(ed) && typeof state?.checked !== 'boolean'
    return { id, label, kind, checked: kind === 'switch' ? state?.checked === true : undefined,
      disabled: !host(ed, id) || state?.available === false || unknownOffline,
      title: state?.title || (unknownOffline ? '无法获取离线状态' : undefined) }
  })
  return []
}

export function documentStatistics(ed) {
  if (!can(ed, 'canView') || !ed.editor || ed.editor.isDestroyed) return null
  const text = ed.editor.getText(), json = ed.editor.getJSON()
  return { words: ed.wordCount, characters: Array.from(text.replace(/\n/g, '')).length, bytes: new TextEncoder().encode(JSON.stringify(json)).length, headings: ed.outline?.length || 0 }
}
