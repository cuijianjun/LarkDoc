/**
 * 工作区控制器 —— 模板与历史域。
 *
 * 模板选择器开关、套用模板、快照列表 / 创建 / 恢复。
 */
import { validateDocument } from '../components/lark-doc/documentOperations'
import { migrateRecordContent } from '../core/migrations'
import { validateDerivedSnapshot } from '../core/derive/snapshot'
import { logger } from '../utils/logger'
import { downloadText } from '../utils/download'

export const templateMethods = {
  applyTemplate(id) {
    if (!this.featureEnabled('templates') || !id || !this.writable()) return false
    const template = this.state.templateItems.find(item => item.id === id)
    if (!template || !this.confirm('替换当前正文？可用撤销恢复正文；建议先保存快照。')) return false
    this.closeAI()
    this.setContent(template.html)
    this.state.title = template.title
    this.queueSave()
    return true
  },

  openTemplatePicker() {
    if (!this.featureEnabled('templates') || !this.writable()) return
    this.state.historyOpen = false
    this.state.aiOpen = false
    this.state.templateQuery = ''
    this.state.templateOpen = true
    if (this.host.nextTick) this.host.nextTick(() => this.host.focusTemplateSearch?.())
  },

  closeTemplatePicker() {
    this.state.templateOpen = false
    this.state.templateQuery = ''
    this.focus()
  },

  chooseTemplate(id) {
    if (this.applyTemplate(id)) this.closeTemplatePicker()
  },

  async toggleHistory() {
    if (!this.featureEnabled('history') || !this.getWorkspace()) return
    this.state.historyOpen = !this.state.historyOpen
    if (!this.state.historyOpen) return
    const scope = this._capturePersistenceScope()
    try {
      if (!scope.current()) { this.state.historyOpen = false; return }
      this._snapshotOwner = { identity: this.persistenceIdentity(), destination: scope.target.provider ?? scope.target.key }
      const snapshots = await scope.workspace.snapshots()
      if (scope.current()) this.state.snapshots = snapshots
    } catch (error) { if (scope.current()) this.storageFailure(error) }
    finally { scope.release() }
  },

  checkSnapshotOwner() {
    const target = this.persistenceTarget(), owner = this._snapshotOwner
    if (owner && owner.identity === this.persistenceIdentity() && owner.destination === (target.provider ?? target.key) &&
      this.getSession()?.can?.('canView') !== false) return
    this.state.snapshots = []
    this.state.historyOpen = false
  },

  async createSnapshot() {
    if (!this.featureEnabled('history') || !this.writable() || !this.bodyBelongsToCurrentDocument()) return
    const scope = this._capturePersistenceScope()
    try {
      if (!scope.workspace || !scope.current()) return
      await scope.workspace.snapshot(this.record())
      if (!scope.current()) return
      const snapshots = await scope.workspace.snapshots()
      if (!scope.current()) return
      this.state.snapshots = snapshots
      this.state.notice = `快照已保存到${this.persistenceLabel()}`
      logger.info('storage', 'lark-doc.snapshot.created', { itemCount: this.state.snapshots.length })
    } catch (error) { if (scope.current()) this.storageFailure(error) }
    finally { scope.release() }
  },

  async restoreSnapshot(id) {
    if (!this.featureEnabled('history') || !this.writable()) return
    const scope = this._capturePersistenceScope()
    try {
      if (!scope.workspace || !scope.current()) return
      const editor = this.getEditor()
      const body = editor.state.doc, title = this.state.title
      const entry = await scope.workspace.restore(id)
      if (!scope.current() || !this.writable() || body !== editor.state.doc || title !== this.state.title) return
      const json = validateDocument(migrateRecordContent(entry.json, entry.schemaVersion), editor.schema)
      if (!this.confirm('恢复此快照并替换当前正文？恢复后可撤销正文。')) return
      if (!scope.current()) return
      this.closeAI()
      this.applyStoredContent(json, validateDerivedSnapshot(entry.derived, json)?.outline)
      if (!scope.current()) return
      this.state.title = entry.title
      this.state.notice = '已恢复快照，可撤销正文'
      this.queueSave()
    } catch (error) { if (scope.current()) this.state.notice = error.message }
    finally { scope.release() }
  },

  async readLocalDraft({ legacy = false, source } = {}) {
    const scope = this._capturePersistenceScope()
    try {
      if (scope.target.kind !== 'local' || !scope.workspace || !scope.current()) return null
      const entry = await (legacy ? scope.workspace.loadLegacy(source) : scope.workspace.load())
      return scope.current() ? entry : null
    } finally { scope.release() }
  },

  async restoreLocalDraft({ legacy = false, source } = {}) {
    const scope = this._capturePersistenceScope()
    try {
      if (scope.target.kind !== 'local' || !scope.workspace || !scope.current() || !this.writable()) return false
      const editor = this.getEditor(), body = editor.state.doc, title = this.state.title
      const entry = await (legacy ? scope.workspace.loadLegacy(source) : scope.workspace.load())
      if (!scope.current() || !this.writable() || body !== editor.state.doc || title !== this.state.title) return false
      if (!entry) { this.state.notice = '暂无可恢复的草稿'; return false }
      const json = validateDocument(migrateRecordContent(entry.json, entry.schemaVersion), editor.schema)
      const documentId = this.props.documentId || scope.session?.documentId
      if (!this.host.confirm || !this.confirm(`将草稿「${entry.title}」恢复到当前文档（${documentId}）？`) || !scope.current()) return false
      this.closeAI()
      this.applyStoredContent(json, validateDerivedSnapshot(entry.derived, json)?.outline, { baselineRevision: legacy ? null : entry.revisionId ?? null })
      if (!scope.current()) return false
      this.state.title = entry.title
      this.state.notice = '已恢复草稿，可撤销正文'
      this.queueSave()
      return await this.saveNow(true) === true
    } catch (error) { if (scope.current()) this.state.notice = error.message; return false }
    finally { scope.release() }
  },

  async exportLegacyDraft() {
    try {
      const entry = await this.readLocalDraft({ legacy: true })
      if (!entry) { this.state.notice = '暂无旧草稿'; return }
      downloadText(JSON.stringify(entry, null, 2), 'lark-doc-legacy-draft.json', 'application/json')
    } catch (error) { if (!this._disposed) this.state.notice = error.message }
  }
}
