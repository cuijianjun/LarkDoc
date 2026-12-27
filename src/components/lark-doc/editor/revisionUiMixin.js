/** RevisionPanel 原生渲染接线层。 */
import { createLazyView } from '../../../ui/lazy'
import { createCommentOperationId } from '../../../providers/comments'
import { collectRevisions } from '../../../core/blocks/revision'

function discussionScope(ed) {
  const handler = ed.onDocumentAction, session = ed.session, editor = ed.editor
  const documentId = session?.documentId, actorId = session?.user?.id
  const generation = session?._privateIdentityGeneration, auth = session?._authorizationGeneration
  const supports = key => typeof handler === 'function' && Array.isArray(handler.supportedActions) && handler.supportedActions.includes(key)
  const current = () => !!documentId && !!actorId && !!editor && !editor.isDestroyed && ed.editor === editor &&
    ed.$refs?.root?.dataset?.themePreset === 'feishu' && !ed._isDestroyed && !ed._isBeingDestroyed && !ed.exportOpen &&
    !ed.revisionReadonly && !ed.versionPreviewPageId && ed.nativeScopeValid !== false &&
    handler === ed.onDocumentAction && session === ed.session && !session._destroyed &&
    session.documentId === documentId && session.user?.id === actorId && session._privateIdentityGeneration === generation &&
    session._authorizationGeneration === auth && session.can('canView') && ed.featureEnabled('comments') && supports('read-revision-thread')
  if (!current()) return null
  const pending = ed._revisionReplyOperations || (ed._revisionReplyOperations = new Map())
  const operationKey = id => JSON.stringify([session.tenantId, documentId, actorId, id])
  const present = revisionId => current() && collectRevisions(editor.state.doc).some(item => item.revisionId === revisionId)
  const canReply = () => current() && ed.commentCan('canComment') && supports('reply-revision')
  return {
    key: JSON.stringify([documentId, actorId, generation, auth, canReply()]), handler, session, editor, current, canReply,
    maxSize: Math.min(ed.larkDocConfig?.limits?.maxImageSize || 20 * 1024 * 1024, 20 * 1024 * 1024),
    pending: id => pending.get(operationKey(id)),
    async request(revisionId, reply) {
      if (!present(revisionId) || (reply && !canReply())) return false
      const key = operationKey(revisionId)
      let operationId = pending.get(key)
      if (reply) {
        if (operationId) return null
        try { operationId = createCommentOperationId() } catch { return false }
        pending.set(key, operationId)
      }
      const result = await handler({ ...reply, action: reply ? 'reply-revision' : 'read-revision-thread', documentId, actorId, revisionId,
        ...(operationId ? { operationId } : {}) })
      if (reply && result === false && pending.get(key) === operationId) pending.delete(key)
      if (!present(revisionId)) return null
      if (result === false) return false
      if (result?.documentId !== documentId || result.revisionId !== revisionId || typeof result.threadId !== 'string' ||
        !result.threadId || (reply && result.threadId !== reply.threadId) || !Array.isArray(result.replies)) return null
      if (operationId && pending.get(key) === operationId) {
        if (result.replies.some(item => item?.operationId === operationId || item?.id === operationId) ||
          (result.operationId === operationId && result.operationStatus === 'accepted')) pending.delete(key)
        else if (result.operationId === operationId && result.operationStatus === 'rejected') {
          pending.delete(key)
          if (reply) return false
        } else if (reply) return null
      }
      return result
    },
  }
}

export default {
  watch: {
    revisionPanels: { deep: true, handler() { this.refreshRevisionPanels() } },
    revisionActiveId() { this.refreshRevisionPanels() },
    revisionHoverId() { this.refreshRevisionPanels() },
    interactionMode() { this.refreshRevisionPanels() },
    exportOpen() { this.refreshRevisionPanels() },
  },
  methods: {
    mountRevisionPanels() {
      if (this._revisionUi) return
      const host = this.$refs.revisionHost
      if (!host) return
      this._revisionUi = createLazyView(() => import('../../../ui/revision'), 'createRevisionPanels', {
        host,
        handlers: {
          onEnter: (id) => this.enterRevisionPanel(id),
          onLeave: () => this.leaveRevisionPanel(),
          onButton: (id, revisionId) => { if (!this.exportOpen) this.runRevisionButton(id, revisionId) },
        },
      }, { onError: () => { this.error = '界面暂时无法打开，请关闭后重试' }, isOpen: state => !!state.items?.length })
      this.refreshRevisionPanels()
    },
    buildRevisionPanelsState() {
      return {
        discussion: this.revisionPanels.length ? discussionScope(this) : null,
        title: this.revisionPanelTitle,
        readonly: this.revisionReadonly,
        buttons: this.revisionButtons,
        // Export owns the modal surface. Preserve the selected revision and
        // document history while its contextual controls are temporarily absent.
        items: (this.exportOpen ? [] : this.revisionPanels).map((item) => ({
          id: item.revisionId,
          author: this.revisionAuthorName(item.author),
          summary: this.revisionSummaryOf(item),
          style: this.revisionPanelStyle(item),
          height: this.revisionPanelBoxHeight(item),
          active: this.revisionPanelActive(item),
          disabled: this.revisionButtons.filter((button) => !button.split && this.revisionButtonDisabled(button.id, item.revisionId)).map((button) => button.id),
        })),
      }
    },
    refreshRevisionPanels() {
      if (!this._revisionUi) return
      this._revisionUi.update(this.buildRevisionPanelsState())
    },
    destroyRevisionPanels() {
      if (!this._revisionUi) return
      this._revisionUi.destroy(); this._revisionUi = null
    },
  },
}
