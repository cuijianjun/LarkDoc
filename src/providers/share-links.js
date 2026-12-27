/* global globalThis */
import { SHARE_POLICY_LABELS, SHARE_POLICY_SWITCHES } from '../components/lark-doc/editor/shareContent'

const organizationSubjectKinds = ['group', 'department', 'user-group', 'agent']

export function validateShareMembers(members, subjectKinds) {
  if (new Set(members.map(member => member.principalId)).size !== members.length || members.some(member =>
    member.kind !== 'user' && (!organizationSubjectKinds.includes(member.kind) || !subjectKinds.includes(member.kind)))) throw new Error('INVALID_SHARE_MEMBERS')
}

export function normalizeShareCandidates(candidates, hostDirectory, subjectKinds, browsing = false) {
  const kinds = ['user', ...organizationSubjectKinds.filter(kind => hostDirectory && subjectKinds?.includes(kind))]
  const items = new Map()
  for (const item of candidates) {
    const kind = item?.kind || (!hostDirectory ? 'user' : null)
    const browseOnly = item?.browseOnly === true
    if (typeof item?.principalId !== 'string' || !/^[A-Za-z0-9._-]{1,128}(?![\s\S])/.test(item.principalId) ||
      (browseOnly ? !hostDirectory || !browsing || kind !== 'department' : !kinds.includes(kind)) ||
      typeof item.displayName !== 'string' || !item.displayName || item.displayName.length > 128) continue
    const existing = items.get(item.principalId)
    if (existing && (existing.kind !== kind || (existing.browseOnly === true) !== browseOnly)) throw new Error('AMBIGUOUS_SHARE_SUBJECT')
    items.set(item.principalId, { principalId: item.principalId, displayName: item.displayName, kind,
      ...(browseOnly ? { browseOnly } : {}),
      ...(typeof item.department === 'string' && item.department.length <= 128 ? { department: item.department } : {}),
      ...(item.isExternal === true ? { isExternal: true } : {}),
      ...(Number.isSafeInteger(item.memberCount) && item.memberCount > 0 ? { memberCount: item.memberCount } : {}) })
  }
  return Array.from(items.values())
}

export async function remoteShareDirectory(session, kind, query, parent, includeOwner = false) {
  const provider = session.getProvider('authorization')
  const subjectKinds = Array.isArray(provider?.shareSubjectKinds) ? provider.shareSubjectKinds : []
  const unavailable = shareMessage => Object.assign(new Error('SHARE_DIRECTORY_UNAVAILABLE'), { shareMessage })
  if (kind === 'members') {
    if (typeof provider?.listMembers !== 'function') throw unavailable('协作者服务尚未接入')
    const [result, information] = await Promise.all([
      session.listMembers(),
      includeOwner && typeof provider.documentInformation === 'function'
        ? Promise.resolve().then(() => provider.documentInformation('read', 'information')).catch(() => null)
        : null,
    ])
    if (subjectKinds.length) validateShareMembers(result.members, subjectKinds)
    const ownerId = information?.ownerId
    const owner = ownerId && result.members.find(member => member.principalId === ownerId)
    const items = owner ? [{ ...owner, isOwner: true, displayName: information.ownerName || owner.displayName },
      ...result.members.filter(member => member !== owner)] : result.members
    return { status: 'ready', items, authzVersion: result.authzVersion }
  }
  const hostDirectory = typeof provider?.searchShareCandidates === 'function'
  if (!hostDirectory && typeof provider?.resolveMentions !== 'function') throw unavailable('协作者搜索服务尚未接入')
  if (!query && (!hostDirectory || provider.shareInviteOptions?.browse !== true)) throw unavailable('组织架构服务尚未接入')
  const result = hostDirectory ? await session.searchShareCandidates({ query, ...(!query ? { parent: parent ?? null } : {}) }) :
    await session.resolveMentions({ query, kinds: ['user'] })
  if (result?.status !== 'resolved' || !Array.isArray(result.candidates) || result.candidates.length > 100) {
    return { status: 'blocked', items: [], error: '协作者目录暂不可用。' }
  }
  return { status: 'ready', items: normalizeShareCandidates(result.candidates, hostDirectory, subjectKinds, !query), error: '' }
}

export async function remoteSharePolicy(ui, action, id, value) {
  const state = ui.sharePolicy, provider = ui.session?.getProvider?.('authorization')
  if (!ui.permissionDialogOpen || !ui.shareCan('canView') || !ui.shareCan('canManagePermission')) return false
  if (action === 'load') {
    if (typeof provider?.getSharingSettings !== 'function' || state.operationId) return false
    const current = ui.shareReadCurrent('policy')
    ui.sharePolicy = { status: 'loading', snapshot: null, operationId: '', error: '' }
    try {
      const snapshot = await provider.getSharingSettings()
      if (current()) ui.sharePolicy = { status: 'ready', snapshot, operationId: '', error: '' }
    } catch {
      if (current()) ui.sharePolicy = { status: 'failed', snapshot: null, operationId: '', error: '无法读取权限设置，请重试。' }
    }
    return
  }

  const setting = action === 'set'
  const code = Object.prototype.hasOwnProperty.call(SHARE_POLICY_SWITCHES, id)
    ? (typeof value === 'boolean' ? value : undefined)
    : Object.keys(SHARE_POLICY_LABELS).find(key => SHARE_POLICY_LABELS[key] === value)
  if (setting ? state.status !== 'ready' || !state.snapshot?.canManage || !globalThis.crypto?.randomUUID ||
    code === undefined || !state.snapshot.supported?.[id]?.includes(code) || state.snapshot.values[id] === code
    : state.status !== 'unknown' || !state.operationId) return false

  const operationId = setting ? `sharing-settings-${globalThis.crypto.randomUUID()}` : state.operationId
  const current = ui.shareReadCurrent('policy', false)
  const wait = '设置结果待确认，请查询原操作。'
  ui.sharePolicy = { ...state, status: 'saving', operationId, error: '' }
  try {
    const snapshot = setting ? await provider.requestSharingSettings({ operationId, expectedRevision: state.snapshot.settingsRevision, changes: { [id]: code } })
      : await provider.querySharingSettingsOperation(operationId)
    if (!current()) return false
    if (!ui.shareCan('canView') || !ui.shareCan('canManagePermission')) {
      ui.sharePolicy = { ...state, snapshot: null, status: 'unknown', operationId, error: wait }
      return false
    }
    ui.sharePolicy = { status: 'ready', snapshot, operationId: '', error: '' }
    if (typeof snapshot.values?.allowExternalSharing === 'boolean' &&
      snapshot.values.allowExternalSharing !== state.snapshot?.values?.allowExternalSharing) void ui.loadShareLink?.()
    return true
  } catch (error) {
    if (!current()) return false
    const rejected = setting && (error.status === 'rejected' || Number.isInteger(error.status) && error.status >= 400 && error.status < 500)
    ui.sharePolicy = { ...state, status: rejected ? 'failed' : 'unknown', operationId: rejected ? '' : operationId,
      error: rejected ? '设置未保存，请刷新权限后重试。' : wait }
    return false
  }
}

export async function remoteShareQr(ui, type, current, loadEncoder) {
  const [link, { encodeQrMatrix }] = await Promise.all([ui.shareLinkAction('url'), loadEncoder()])
  if (!current() || !link || ui.shareLinkState?.revision !== link.revision) return false
  const { url, revision } = link
  const qr = encodeQrMatrix(url)
  if (!qr) return false
  ui.shareQr = {
    url, type, size: qr.size, modules: qr.modules,
    title: type === 'wechat' ? '分享到微信' : '扫码分享',
    revision,
  }
  return true
}

/* Cold manager port; authentication, CSRF and finite transport stay in authorization.send. */
export function createShareLinkPort(context) {
  const { tenantId, docId, send, tenantUrl, requireCapability, operationId, error, contextChanged, decimal, digest, nextRevision } = context
  const records = new Map(), recovery = new Map(), retired = new Set()
  let floor = '0', generation = 0
  const invalid = () => error('SHARE_LINK_INVALID')
  const compare = (a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)
  const id = value => typeof value === 'string' && /^[A-Za-z0-9._-]{1,128}(?![\s\S])/.test(value)
  const linkId = value => typeof value === 'string' && /^sl_[A-Za-z0-9_-]{43}(?![\s\S])/.test(value)
  const pending = () => [...records.values(), ...recovery.values()].find(record => ['pending', 'unknown'].includes(record.status))
  const required = record => Object.assign(error('SHARE_LINK_QUERY_REQUIRED', 'unknown'), { operationId: record.operationId })
  function snapshot(raw) {
    if (!raw || raw.tenantId !== tenantId || raw.docId !== docId || !decimal(raw.revision) || !['collaborators', 'public'].includes(raw.audience) ||
      typeof raw.enabled !== 'boolean' || !['read', 'edit'].includes(raw.permission) || raw.canManage !== true || raw.organizationBypass !== 'unavailable' ||
      typeof raw.cryptoReady !== 'boolean' || typeof raw.passwordAvailable !== 'boolean' ||
      (raw.audience === 'collaborators' ? raw.enabled || raw.linkId !== null : !linkId(raw.linkId)) ||
      (raw.passwordAvailable ? !raw.enabled || !raw.cryptoReady || typeof raw.password !== 'string' || raw.password.length < 8 || raw.password.length > 18 || /[^\x21-\x7e]/.test(raw.password) || Number(/[a-z]/i.test(raw.password)) + Number(/[0-9]/.test(raw.password)) + Number(/[^a-z0-9]/i.test(raw.password)) < 2 : raw.password !== null)) throw invalid()
    if (compare(raw.revision, floor) < 0) throw error('SHARE_LINK_STALE')
    const result = { tenantId, docId, revision: raw.revision, audience: raw.audience, enabled: raw.enabled, permission: raw.permission,
      linkId: raw.linkId, password: raw.password, passwordAvailable: raw.passwordAvailable, cryptoReady: raw.cryptoReady, canManage: true, organizationBypass: 'unavailable' }
    return result
  }
  function current(record) { if (records.get(record.operationId) !== record) throw contextChanged(record.operationId) }
  async function execute(record, querying) {
    current(record); requireCapability('canManagePermission')
    try {
      const path = `operations/${encodeURIComponent(record.operationId)}?${new URLSearchParams({ commandType: 'share-link', ...(record.requestHash ? { requestHash: record.requestHash } : {}) })}`
      const { status, data } = querying ? await send(path, undefined, true, tenantUrl) : await send('share-link-operations', record.body, true)
      current(record); requireCapability('canManagePermission')
      if (status === 200 && data?.status === 'committed') {
        const link = snapshot(data.link)
        if (data.operationId !== record.operationId || !digest(data.requestHash) || record.requestHash && record.requestHash !== data.requestHash ||
          data.committedRevision !== nextRevision(record.expectedRevision) || compare(link.revision, data.committedRevision) < 0 || typeof data.replayed !== 'boolean') throw invalid()
        floor = link.revision; record.requestHash = data.requestHash; record.status = 'committed'; recovery.delete(record.operationId)
        return { status: 'committed', operationId: record.operationId, requestHash: data.requestHash, committedRevision: data.committedRevision, link, replayed: data.replayed }
      }
      if (!querying && (status >= 400 && status < 500 || ['SHARE_LINK_CRYPTO_UNAVAILABLE', 'SHARE_LINK_BUSY'].includes(data?.code))) throw error(data?.code || 'SHARE_LINK_REJECTED', status)
      if (data?.status === 'unknown' && data.operationId === record.operationId && data.requestHash !== undefined) {
        if (!digest(data.requestHash) || record.requestHash && data.requestHash !== record.requestHash) throw invalid()
        record.requestHash = data.requestHash
      }
      throw error('SHARE_LINK_UNKNOWN', status)
    } catch (cause) {
      current(record)
      const rejected = !querying && (cause.status >= 400 && cause.status < 500 || ['SHARE_LINK_CRYPTO_UNAVAILABLE', 'SHARE_LINK_BUSY'].includes(cause.code))
      record.status = rejected ? 'rejected' : 'unknown'
      throw Object.assign(cause, { operationId: record.operationId, httpStatus: cause.status, status: record.status })
    } finally { delete record.body }
  }
  return {
    async get() {
      requireCapability('canManagePermission'); const prior = pending(); if (prior) throw required(prior)
      const epoch = generation, result = snapshot(await send('share-link')); if (epoch !== generation) throw contextChanged(); requireCapability('canManagePermission'); floor = result.revision; return result
    },
    request(input = {}) {
      requireCapability('canManagePermission'); const prior = pending(); if (prior) throw required(prior)
      const key = input.operationId === undefined ? operationId('share-link') : input.operationId, changes = input.changes
      if (!id(key) || !decimal(input.expectedRevision) || !changes || typeof changes !== 'object' || Array.isArray(changes) || !Object.keys(changes).length ||
        Object.keys(changes).some(k => !['audience', 'enabled', 'permission', 'password'].includes(k)) ||
        changes.audience !== undefined && !['collaborators', 'public'].includes(changes.audience) || changes.enabled !== undefined && typeof changes.enabled !== 'boolean' ||
        changes.permission !== undefined && !['read', 'edit'].includes(changes.permission) || changes.password !== undefined && typeof changes.password !== 'string') throw invalid()
      if (retired.has(key)) throw contextChanged(key)
      if (records.has(key) || recovery.has(key)) throw required(records.get(key) || recovery.get(key))
      const body = { operationId: key, expectedRevision: input.expectedRevision, changes: { ...changes } }
      const record = { operationId: key, expectedRevision: input.expectedRevision, body, requestHash: null, status: 'pending' }
      records.set(key, record); return execute(record, false)
    },
    query(key) {
      let record = records.get(key) || recovery.get(key)
      if (!record) { if (retired.has(key)) throw contextChanged(key); throw error('SHARE_LINK_OPERATION_NOT_FOUND') }
      if (!records.has(key)) { record = { ...record }; records.set(key, record) }
      return execute(record, true)
    },
    operation(key) { const record = key ? records.get(key) || recovery.get(key) : pending(); return record ? { operationId: record.operationId, status: record.status, requestHash: record.requestHash } : null },
    canRecover: key => recovery.has(key),
    reset(reason) {
      generation++
      const keep = reason === 'authorization-required'
      if (!keep) { recovery.forEach((_, key) => retired.add(key)); recovery.clear(); floor = '0' }
      records.forEach((record, key) => {
        delete record.body
        if (keep && ['pending', 'unknown', 'committed'].includes(record.status)) recovery.set(key, { ...record, status: record.status === 'committed' ? 'committed' : 'unknown' })
        else retired.add(key)
      }); records.clear()
    },
  }
}

/* Public unlock uses a separate host transport with an opaque browser binding cookie. */
export function createShareLinkAccessPort({ send, operationId, error, digest, decimal }) {
  let record = null, generation = 0
  const invalid = () => error('SHARE_LINK_INVALID')
  async function execute(current, querying) {
    const epoch = generation
    try {
      const response = querying ? await send(`share-link-access-operations/${encodeURIComponent(current.operationId)}?${new URLSearchParams({ linkId: current.linkId, ...(current.requestHash ? { requestHash: current.requestHash } : {}) })}`) : await send('share-link-access-operations', current.body)
      if (record !== current || epoch !== generation) throw error('SHARE_LINK_CONTEXT_CHANGED')
      const { status, data } = response
      if (!querying && ['SHARE_LINK_CRYPTO_UNAVAILABLE', 'SHARE_LINK_BUSY', 'SHARE_LINK_RATE_LIMIT'].includes(data?.code)) { current.status = 'rejected'; throw error(data.code, status) }
      if (data?.operationId !== current.operationId) throw invalid()
      if (data.requestHash !== undefined) { if (!digest(data.requestHash) || current.requestHash && current.requestHash !== data.requestHash) throw invalid(); current.requestHash = data.requestHash }
      if (status === 200 && data.status === 'committed') {
        if (!current.requestHash || typeof data.principalId !== 'string' || !/^guest-link-[a-f0-9]{40}(?![\s\S])/.test(data.principalId) || !decimal(data.linkRevision) || data.linkRevision === '0' || typeof data.expiresAt !== 'string' || !Number.isFinite(Date.parse(data.expiresAt)) || typeof data.csrfToken !== 'string' || !/^[A-Za-z0-9_-]{43}(?![\s\S])/.test(data.csrfToken) || data.token !== undefined) throw invalid()
        current.status = 'committed'; return { status: 'committed', operationId: current.operationId, requestHash: current.requestHash, principalId: data.principalId, expiresAt: data.expiresAt, linkRevision: data.linkRevision, csrfToken: data.csrfToken }
      }
      if (data.status === 'denied' && data.code === 'SHARE_LINK_DENIED' || !querying && [400,404,429].includes(status)) { current.status = 'rejected'; throw error(data.code || 'SHARE_LINK_DENIED', status) }
      if (!querying && ['SHARE_LINK_CRYPTO_UNAVAILABLE', 'SHARE_LINK_BUSY'].includes(data.code)) { current.status = 'rejected'; throw error(data.code, status) }
      throw error('SHARE_LINK_UNKNOWN', status)
    } catch (cause) {
      if (record !== current || epoch !== generation) throw error('SHARE_LINK_CONTEXT_CHANGED')
      if (current.status !== 'rejected') current.status = 'unknown'
      throw Object.assign(cause, { status: current.status, operationId: current.operationId })
    } finally { delete current.body }
  }
  return {
    request({ linkId, password } = {}) {
      if (record && ['pending', 'unknown'].includes(record.status)) throw error('SHARE_LINK_QUERY_REQUIRED')
      if (typeof linkId !== 'string' || !/^sl_[A-Za-z0-9_-]{43}(?![\s\S])/.test(linkId) || password !== undefined && (typeof password !== 'string' || password.length > 18)) throw invalid()
      const key = operationId('share-link-access'); record = { operationId: key, linkId, requestHash: null, status: 'pending', body: { operationId: key, linkId, ...(password === undefined ? {} : { password }) } }
      return execute(record, false)
    },
    query() { if (!record) throw error('SHARE_LINK_QUERY_REQUIRED'); return execute(record, true) },
    operation() { return record ? { operationId: record.operationId, status: record.status, requestHash: record.requestHash } : null },
    reset() { generation++; record = null },
  }
}

export function shareLinkUrl(documentUrl, linkId) {
  const url = new URL(documentUrl)
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || /^\/editor\/v1(?:\/|$)/.test(url.pathname) || !/^(?:sl|ol)_[A-Za-z0-9_-]{43}(?![\s\S])/.test(linkId)) throw Error('SHARE_LINK_INVALID')
  const params = new URLSearchParams(url.hash.slice(1))
  if (params.get('larkDocument') !== '1' || !params.get('tenantId') || !params.get('docId') || ['larkDocument', 'tenantId', 'docId'].some(key => params.getAll(key).length !== 1) || [...params.keys()].some(key => !['larkDocument', 'tenantId', 'docId'].includes(key))) throw Error('SHARE_LINK_INVALID')
  params.set('shareLink', linkId); url.hash = params.toString(); return url.href
}

function securePassword() {
  const pools = ['abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!@#$%^&*'], all = pools.join(''), bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  const chars = pools.map((pool, index) => pool.charAt(bytes[index] % pool.length))
  for (let index = 3; index < 8; index++) chars.push(all.charAt(bytes[index] % all.length))
  for (let index = 7; index > 0; index--) { const other = bytes[index + 8] % (index + 1), value = chars[index]; chars[index] = chars[other]; chars[other] = value }
  return chars.join('')
}

/* Manager UI logic stays in the cold chunk; the editor's eager mixin only dispatches user actions. */
export async function remoteShareLinkAction(ed, action, input) {
  const scope = ed.remoteShareScope(), provider = scope.provider
  if (!scope.current() || typeof provider?.shareLink !== 'function') return null
  const apply = state => {
    ed.shareLinkState = state; ed.secureLinkEnabled = state.enabled; ed.secureLinkPassword = state.password || ''
    ed.shareLinkPerm = state.permission === 'edit' ? '可编辑' : '可阅读'
    ed._shareLinkSnapshotOwner = scope.owner
    // Keep only an actor-bound label for the collapsed header, never link credentials.
    const text = state.audience === 'collaborators' ? '仅协作者可访问' : ed.shareScopeText
    ed._shareScopeHint = { text, current: scope.displayOwner }
  }
  if (action === 'toggle') {
    if (ed.shareLinkBusy || ed.shareLinkPending || !ed.shareLinkState) return null
    if (!ed.secureLinkEnabled && !ed.shareLinkState.cryptoReady) return null
    if (!ed.secureLinkEnabled) { ed.secureLinkConfirmOpen = true; return null }
    return remoteShareLinkAction(ed, 'save', { enabled: false })
  }
  if (action === 'confirm') {
    ed.secureLinkConfirmOpen = false
    const password = securePassword()
    const permission = ed.shareLinkState?.audience === 'collaborators' ? 'read' : undefined
    return remoteShareLinkAction(ed, 'save', { audience: 'public', enabled: true, password, ...(permission ? { permission } : {}) })
  }
  if (action === 'random') {
    if (ed.passwordDialogOpen) ed.passwordDraft = securePassword()
    return null
  }
  if (action === 'password') return remoteShareLinkAction(ed, 'save', { password: input })
  if (action === 'permission') return remoteShareLinkAction(ed, 'save', { permission: input === '可编辑' ? 'edit' : 'read' })
  if (action === 'audience') {
    const changes = input === 'public'
      ? { audience: 'public', ...(['tenant', 'partner'].includes(ed.shareLinkState?.audience) ? { permission: 'read' } : {}) }
      : { audience: ['tenant', 'partner'].includes(input) ? input : 'collaborators', enabled: false }
    return remoteShareLinkAction(ed, 'save', changes)
  }
  if (ed.shareLinkBusy) return null
  const token = {}; ed._shareLinkToken = token; ed.shareLinkBusy = true; ed.shareLinkError = ''
  const current = () => ed._shareLinkToken === token && scope.current()
  try {
    let result
    const pending = ed.shareLinkPending || (await provider.shareLink('operation'))?.operationId
    if (!current()) return null
    if (action === 'save') {
      if (pending || !ed.shareLinkState || (input?.enabled === true || input?.password !== undefined) && !ed.shareLinkState.cryptoReady) { ed.shareLinkPending = pending || ''; return null }
      result = await provider.shareLink('request', { expectedRevision: ed.shareLinkState.revision, changes: input })
    } else if (action === 'copy' || action === 'copy-password' || action === 'url') {
      if (pending) { ed.shareLinkPending = pending; return null }
      const state = await provider.shareLink('get'), documentUrl = await scope.session.getShareLink()
      if (!current()) return null
      apply(state)
      const url = state.linkId ? shareLinkUrl(documentUrl, state.linkId) : documentUrl
      if (action === 'url') return { url, revision: state.revision }
      if ((state.enabled || action === 'copy-password') && !state.passwordAvailable) { ed.shareLinkError = '请先开启链接分享并确认密码服务可用。'; return null }
      return {
        url,
        password: state.enabled ? state.password : '',
        audience: state.audience,
        permission: state.permission,
      }
    } else {
      if (pending) { ed.shareLinkPending = pending; result = await provider.shareLink('query', pending) }
      else result = await provider.shareLink('get')
    }
    if (!current()) return null
    if (!result || action === 'save' && result.status !== 'committed') throw Error('SHARE_LINK_INVALID')
    apply(result.status === 'committed' ? result.link : result); ed.shareLinkPending = ''
    if (action === 'save') {
      ed.closePasswordDialog()
      ed.showShareToast('success', '链接权限已更新')
      void scope.session.refreshCapabilities?.(true)?.catch(() => {})
    }
    return result
  } catch (cause) {
    if (current()) {
      ed.shareLinkState = null; ed.secureLinkEnabled = false; ed.secureLinkPassword = ''
      if (cause.status === 'unknown' && cause.operationId) ed.shareLinkPending = cause.operationId
      ed.shareLinkError = ed.shareLinkPending ? '链接操作待确认，请核对原操作。' : cause.code === 'SHARE_LINK_CRYPTO_UNAVAILABLE' ? '链接加密服务尚未配置。'
        : cause.httpStatus === 409 || cause.status === 409 || /CONFLICT|STALE/.test(cause.code || '') ? '链接版本已变化，请重新载入后再设置。' : '链接设置未能完成，请重新载入。'
      ed.showShareToast('warning', ed.shareLinkError)
    }
    return null
  } finally {
    if (ed._shareLinkToken === token) {
      ed.shareLinkBusy = false
      if (current() && (action === 'load' || action === 'save') && ed.shareQr && ed.shareLinkState &&
        ed.shareQr.revision !== ed.shareLinkState.revision) void ed.showShareQrCode?.(ed.shareQr.type)
    }
  }
}
