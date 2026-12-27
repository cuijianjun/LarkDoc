/**
 * 工作区控制器 —— 持久化域。
 *
 * 落盘判定（feature 闸门 / autosave 配置 / 已初始化 / 存储错误 / 已销毁）、适配器
 * 安装与作用域快照、快照预算、手动与离页落盘、失败上报。方法以对象字面量形式
 * `Object.assign` 回 `WorkspaceController.prototype`，方法体与原来逐字相同。
 */
import { createPersistenceWorkspace, detectBrowserStorage, resolveLocalDraftScope, resolvePersistenceTarget } from '../providers/persistence'
import { createLarkDocConfig, isAutoSaveEnabled, resolveAutoSaveDelay } from '../components/lark-doc/larkDocConfig'
import { createDerivedSnapshot } from '../core/derive/snapshot'
import { DOCUMENT_SCHEMA_VERSION } from '../core/documentSchema'
import { LARGE_DOCUMENT_SIZE } from '../editor/documentStats'
import { logger } from '../utils/logger'

const localWrites = new Map()
const providerWrites = new WeakMap()

export const persistenceMethods = {
  record() {
    const session = this.getSession()
    const json = this.getJSON()
    const record = session ? session.getDocumentRecord({ title: this.state.title, content: json, revisionId: this.props.baselineRevision }) : null
    const base = record
      ? { title: record.title, json: record.content, documentId: record.documentId, schemaVersion: record.schemaVersion, revisionId: record.revisionId, updatedAt: record.updatedAt }
      : { title: this.state.title, json, schemaVersion: DOCUMENT_SCHEMA_VERSION }
    if (this.props.saveHtml) base.html = this.getHTML()
    const editor = this.getEditor()
    const doc = editor && editor.state && editor.state.doc
    if (doc) {
      const derived = createDerivedSnapshot(editor.storage?.larkDoc?.pagedView?.logicalDocument(doc) || doc)
      if (derived) base.derived = derived
    }
    return base
  },

  persistenceLabel() {
    if (this.persistenceTarget().kind === 'provider') return '宿主'
    return this.state.storageKind === 'memory' ? '内存' : '本地'
  },

  persistenceCaveat() {
    if (this.persistenceTarget().kind === 'provider') return ''
    return this.state.storageKind === 'memory' ? '（刷新即丢失，请先导出）' : ''
  },

  persistenceTarget() {
    const session = this.getSession()
    const target = resolvePersistenceTarget({ ...this.props, session, requireProvider: this.props.requireProvider || this._usedHostPersistence })
    if (target.kind === 'provider') this._usedHostPersistence = true
    if (target.kind === 'local') target.key = resolveLocalDraftScope({ ...this.props, session, explicitSession: Boolean(this.props.session) })
    return target
  },

  getWorkspace(target = this.persistenceTarget()) {
    if (!this.featureEnabled('persistence')) return null
    if (target.kind === 'provider') return target.provider
    if (target.kind !== 'local' || !target.key) return null
    const limit = this.state.editorConfig.limits.maxSnapshots
    if (this._localWorkspace?.key !== target.key || this._localWorkspace?.limit !== limit) {
      this.closeLocalWorkspace()
      const workspace = createPersistenceWorkspace({ ...detectBrowserStorage(this.getWindow()), maxSnapshots: limit,
        scope: target.key, schemaVersion: DOCUMENT_SCHEMA_VERSION })
      this._localWorkspace = { key: target.key, limit, workspace }
    }
    return this._localWorkspace.workspace
  },

  closeLocalWorkspace() {
    if (!this._localWorkspace) return
    const { key, workspace } = this._localWorkspace
    this._localWorkspace = null
    const pending = localWrites.get(key)
    if (pending) void pending.then(() => workspace.close(), () => workspace.close())
    else workspace.close()
  },

  persistenceIdentity() {
    const session = this.getSession()
    return JSON.stringify([session?.tenantId, this.props.tenantId, session?.documentId, this.props.documentId,
      session?.user?.id, this.props.user?.id, session?._identityGeneration, session?._privateIdentityGeneration, session?._authorizationGeneration])
  },

  _capturePersistenceScope() {
    const enabled = this.featureEnabled('persistence'), target = this.persistenceTarget()
    const workspace = enabled ? this.getWorkspace(target) : null
    const session = this.getSession(), editor = this.getEditor(), provider = session?.getProvider?.('persistence')
    const features = this.state.editorConfig.features, configured = this.props.persistence
    const captured = this.persistenceIdentity()
    let retired = false
    const stop = session?.on?.('provider-changed', event => { if (event?.name === 'persistence') retired = true })
    return { enabled, workspace, session, target, current: () => !retired && !this._disposed && !session?._destroyed && !editor?.isDestroyed
      && session === this.getSession() && editor === this.getEditor()
      && provider === session?.getProvider?.('persistence') && configured === this.props.persistence
      && target.kind === this.persistenceTarget().kind && target.key === this.persistenceTarget().key
      && features === this.state.editorConfig.features && enabled === this.featureEnabled('persistence')
      && (typeof session?._identityCurrent !== 'function' || session._identityCurrent())
      && (!this.props.session || !this.props.documentId || this.props.documentId === session?.documentId)
      && (!enabled || typeof session?.can !== 'function' || session.can('canView')) && captured === this.persistenceIdentity(),
    release: () => { if (typeof stop === 'function') stop() } }
  },

  callWorkspace(method, ...args) {
    const workspace = this.getWorkspace()
    if (!workspace || typeof workspace[method] !== 'function') throw new Error(`持久化适配器缺少 ${method} 方法`)
    return workspace[method](...args)
  },

  /**
   * 按当前 autosave 配置排一次落盘。返回是否真的排了定时器。
   * queueSave() 与 setAutoSave() 共用，保证「构造期配置」和「运行中热更」
   * 走的是同一套判定与延迟，不会出现两套口径。
   */
  _scheduleSaveTimer() {
    this.cancelScheduledSave()
    if (!this.featureEnabled('persistence') || !this.state.initialized || this.state.storageError || this._disposed) return false
    if (!isAutoSaveEnabled(this.state.editorConfig)) return false
    const scope = this._capturePersistenceScope()
    if (!scope.workspace || !scope.current() || this.isReadonly()) { scope.release(); return false }
    this._scheduledSaveScope = scope
    this.state.saveStatus = '等待本地保存…'
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null
      this._scheduledSaveScope = null
      if (scope.current()) void this.saveNow(false, true, scope)
      else scope.release()
    }, resolveAutoSaveDelay(this.state.editorConfig))
    return true
  },

  cancelScheduledSave() {
    clearTimeout(this._saveTimer)
    this._saveTimer = null
    this._scheduledSaveScope?.release()
    this._scheduledSaveScope = null
  },

  queueSave() {
    this.checkInitialization()
    if (!this.featureEnabled('persistence') || !this.state.initialized || this._disposed) return
    if (!this.markPersistenceDirty() || this.state.storageError) return
    if (!this._scheduleSaveTimer()) this.state.saveStatus = '自动保存已关闭'
  },

  markPersistenceDirty() {
    if (!this.featureEnabled('persistence') || this._disposed || !this.bodyBelongsToCurrentDocument()) return false
    const target = this.persistenceTarget()
    if (target.kind === 'none' || target.kind === 'local' && !target.key) return false
    this._persistenceDirty = { identity: this.persistenceIdentity(), destination: target.provider ?? target.key }
    return true
  },

  /**
   * 运行时调整自动保存：{ enabled?: boolean, delay?: number }。
   *
   * 只改 autosave 段，归一化复用构造期同一套 createLarkDocConfig（非法 delay
   * 回落 650、enabled 非 false 即 true）。已排队的定时器必须一起处理：
   * - 关掉时直接取消，否则「刚关闭却仍落一次盘」；
   * - 改延迟时从当前时刻按新值重新计时，否则新配置要等下一次编辑才生效。
   * 手动 save() / 离页 flush 不受影响。
   */
  setAutoSave(options = {}) {
    if (this._disposed) return this.getAutoSave()
    const patch = options && typeof options === 'object' ? options : {}
    const current = this.state.editorConfig?.autosave || {}
    this.state.editorConfig.autosave = createLarkDocConfig({ autosave: { ...current, ...patch } }).autosave
    // 只有在确实有待执行定时器时才动它：空闲状态改配置不该产生一次多余的落盘。
    if (this._saveTimer) {
      if (!this._scheduleSaveTimer()) this.state.saveStatus = '自动保存已关闭'
    }
    return this.getAutoSave()
  },

  /** 返回 { enabled（配置值）, delay, effective（叠加持久化总闸后的实际生效值） }。 */
  getAutoSave() {
    const config = this.state.editorConfig
    const autosave = config?.autosave || {}
    return {
      enabled: autosave.enabled !== false,
      delay: resolveAutoSaveDelay(config),
      effective: isAutoSaveEnabled(config) && Boolean(this.getWorkspace()),
    }
  },

  flushOnLeave() {
    const target = this.persistenceTarget(), dirty = this._persistenceDirty
    if (dirty && dirty.identity === this.persistenceIdentity() && dirty.destination === (target.provider ?? target.key)) void this.saveNow()
  },

  async saveNow(manual = false, deferred = false, scheduledScope) {
    this.checkInitialization()
    this.cancelScheduledSave()
    const editor = this.getEditor()
    let scope = scheduledScope
    let generation
    // 阅读视图仍可保存已有修改。宿主只读与会话权限独立拦截写入。
    const writable = () => !this.isReadonly() || manual && !this.props.readonly && !this.state.forcedReadonly
    try {
      if (this._disposed || !this.featureEnabled('persistence') || !this.state.initialized || !editor || !writable() ||
        this.state.importing || editor.storage?.larkDoc?.pagedImport || (!manual && this.state.storageError)) return false
      if (!this.bodyBelongsToCurrentDocument()) {
        if (manual) this.state.saveStatus = '请先载入当前文档正文'
        return false
      }
      scope ||= this._capturePersistenceScope()
      if (!scope.workspace || !scope.current() || scope.session?.can?.('canEdit') === false) return false
      generation = ++this._saveGeneration
      const permission = this._writeGeneration
      const body = editor.state.doc, title = this.state.title
      const current = () => permission === this._writeGeneration && scope.current() && writable() && scope.session?.can?.('canEdit') !== false
      const gate = deferred && editor.state?.doc?.content?.size > LARGE_DOCUMENT_SIZE && editor.storage?.larkDoc?.backgroundGate
      const record = gate ? null : this.record(), workspace = scope.workspace
      const key = scope.target.key || JSON.stringify([scope.session?.tenantId, scope.session?.documentId ?? this.props.documentId, scope.session?.user?.id])
      if (scope.target.kind === 'provider' && !providerWrites.has(workspace)) providerWrites.set(workspace, new Map())
      const writes = scope.target.kind === 'local' ? localWrites : providerWrites.get(workspace)
      const send = value => {
        if (!current() || deferred && !isAutoSaveEnabled(this.state.editorConfig)) return false
        return Promise.resolve(workspace.save(value)).then(() => true)
      }
      const persist = gate ? async () => {
        const valid = () => generation === this._saveGeneration && current() && isAutoSaveEnabled(this.state.editorConfig) &&
          body === editor.state.doc && title === this.state.title
        return await gate.wait(valid) && valid() ? send(this.record()) : false
      } : () => send(record)
      const previous = writes.get(key)
      const locks = scope.target.kind === 'local' && this.getNavigator()?.locks
      const pending = locks ? locks.request(`lark-doc:draft:${key}`, persist)
        : previous ? previous.then(persist, persist) : Promise.resolve(persist())
      writes.set(key, pending)
      let committed
      try { committed = await pending }
      finally { if (writes.get(key) === pending) writes.delete(key) }
      if (!committed || generation !== this._saveGeneration || !current()) return false
      if (body === editor.state.doc && title === this.state.title) this._persistenceDirty = false
      this.state.storageError = false
      this.state.storageKind = workspace.kind || ''
      const status = scope.target.kind === 'local' && workspace.durable ? '已存本地' : `已保存到${this.persistenceLabel()}`
      this.state.saveStatus = `${status}${this.persistenceCaveat()} ${new Date().toLocaleTimeString()}`
      logger.info('storage', 'lark-doc.draft.saved', { status: scope.target.kind, kind: this.state.storageKind })
      this.emit('save', { status: 'saved', manual, target: this.persistenceLabel(), kind: this.state.storageKind, savedAt: Date.now() })
      return true
    } catch (error) { if (generation === this._saveGeneration && !this._disposed && (!scope || scope.current())) this.storageFailure(error) }
    finally { scope?.release() }
  },

  storageFailure(error) {
    this.state.storageError = true
    this.state.saveStatus = error.message || '本地存储不可用，请导出当前文档'
    logger.warn('storage', 'lark-doc.storage.failed', { status: 'failed' })
    this.emit('save', { status: 'failed', message: this.state.saveStatus })
    this.emit('error', error)
  }
}
