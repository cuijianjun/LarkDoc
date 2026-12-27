/** Private interactions that are reachable from the mounted comment UI. */
import { loadReactionCatalog } from '../../../core/comments/reactionCatalog'

function startMentionPicker(vm, target, value, caret, allowed) {
  if (!allowed() || typeof value !== 'string' || !vm.commentRemote) return vm.commentMentionPicker = null
  const to = Number.isInteger(caret) ? Math.max(0, Math.min(caret, value.length)) : value.length
  const prefix = value.slice(0, to)
  const person = /[@＠]([^\s@＠]*)$/u.exec(prefix)
  const reference = /\[\[([^[\]\n]*)$/u.exec(prefix)
  const mention = person && (!reference || person.index > reference.index)
  const match = mention ? person : reference
  const session = vm.session, provider = session?.getProvider?.('authorization'), handler = vm.onDocumentAction
  if (!match || (mention && !target.scope && typeof session?.resolveMentions !== 'function')) return vm.commentMentionPicker = null
  const identity = session?._privateIdentityGeneration, authorization = session?._authorizationGeneration
  const doc = session?.documentId, actor = session?.user?.id, edit = vm.commentEditingReply
  vm.commentMentionPicker = { ...target, kind: mention ? 'mention' : 'reference', query: match[1],
    from: to - match[0].length, to, candidates: [], index: 0, status: 'loading', operationId: null }
  const token = vm.commentMentionPicker
  const current = () => vm.commentMentionPicker === token && vm.session === session && provider === session?.getProvider?.('authorization') &&
    session?._privateIdentityGeneration === identity && session?._authorizationGeneration === authorization &&
    vm.commentRemote && !session?._destroyed && session?.documentId === doc && session?.user?.id === actor &&
    (!target.scope?.startsWith('edit/') || edit === vm.commentEditingReply) &&
    allowed() && (!!mention || handler === vm.onDocumentAction)
  token.canInsert = (draft, candidate) => current() && draft === value && token.candidates.some(item =>
    item.docId === candidate.docId && item.principalId === candidate.principalId && item.displayName === candidate.displayName && item.name === candidate.name)
  const resolve = original => resolveMentionPicker(token, () => resolveCommentCandidates(token, session, provider, handler, original), current)
  token.retry = () => token.status === 'error' || (['unknown', 'blocked'].includes(token.status) && token.operationId) ? resolve(!!token.operationId) : null
  return resolve(false)
}

function resolveCommentCandidates(token, session, provider, host, retry) {
  const documents = async () => {
    if (typeof provider?.searchDocuments !== 'function') return null
    const result = await provider.searchDocuments({ query: token.query })
    return { status: 'resolved', items: result.items }
  }
  if (token.kind === 'reference') {
    return Promise.resolve(host?.({ action: 'resolve-document-references', query: token.query, sourceDocumentId: session?.documentId || null, actorId: session?.user?.id || null }))
      .then(result => result?.status ? result : documents())
  }
  const people = () => retry && token.operationId
    ? session.queryMentionResolution({ operationId: token.operationId })
    : session.resolveMentions({ query: token.query })
  if (!provider?.searchDocuments) return people()
  return Promise.allSettled([people(), documents()]).then(([directory, pages]) => {
    const result = directory.value
    const documents = (pages.value?.items || []).filter(item => item?.docId).slice(0, 8)
    const unresolved = directory.status === 'rejected' ? directory.reason : result
    if (['unknown', 'blocked'].includes(unresolved?.status)) {
      return { status: unresolved.status, operationId: unresolved.operationId, documents }
    }
    const candidates = result?.status === 'resolved' ? (result.candidates || []).filter(item => item?.principalId).slice(0, documents.length ? 6 : 8) : []
    candidates.push(...documents)
    if (candidates.length) return { status: 'resolved', candidates, operationId: unresolved?.operationId }
    if (directory.status === 'rejected') throw directory.reason
    if (pages.status === 'rejected' && result?.status === 'resolved') throw pages.reason
    return result
  })
}

async function resolveMentionPicker(token, request, current) {
  if (!current()) return null
  token.status = 'loading'; token.candidates = []
  try {
    const result = await request()
    if (!current()) return null
    if (token.operationId && result?.operationId !== token.operationId) {
      token.status = 'unknown'
      return token
    }
    if (token.kind !== 'reference') token.operationId = result?.operationId || token.operationId
    if (result?.status === 'resolved') {
      token.candidates = (result.candidates || result.items || []).filter(item => item && (item.docId || token.kind !== 'reference' && item.principalId)).slice(0, 14)
      token.index = token.candidates.length ? 0 : -1; token.status = token.candidates.length ? 'ready' : 'empty'
    } else {
      if (result?.status === 'rejected') token.operationId = null
      token.status = ['blocked', 'unknown'].includes(result?.status) ? result.status : 'error'
      token.candidates = result?.documents || []
      token.index = token.candidates.length ? 0 : -1
    }
  } catch (error) {
    if (!current()) return null
    if (token.operationId && error?.operationId !== token.operationId) {
      token.status = 'unknown'
      return token
    }
    if (token.kind !== 'reference') token.operationId = error?.operationId || token.operationId
    if (error?.status === 'rejected') token.operationId = null
    token.status = ['blocked', 'unknown'].includes(error?.status) ? error.status : 'error'
  }
  return token
}

export function createCommentInteraction(dependencies) {
  const { documentMentionScope, commentDraftText, COMMENT_MORE_MENU, COMMENT_REPLY_MENU, normalizeCommentMetadata, COMMENT_VIEWPORT_MARGIN, createCommentOperationId } = dependencies
  const methods = {
    beginDocumentCommentReply(threadId, replyId, { mention = false } = {}) {
      if (!this.commentCan('canView') || !this.commentAllowed('create')) return false
      const thread = this.commentThreads.find(item => item.id === threadId && !item.tombstone)
      const reply = thread?.replies.find(item => item.id === replyId && !item.tombstone)
      if (!reply?.author?.id) return false
      const target = { principalId: reply.author.id, displayName: reply.author.name || reply.author.id, visibility: thread.visibility }
      if (mention) {
        const prior = this.commentDocumentReplyTarget, draft = this.commentDocumentDraft || ''
        const mentions = this.commentDocumentMentions || [], references = this.commentDocumentReferences || []
        const prefix = `@${target.displayName} `, oldPrefix = prior?.mentionPrefix
        const replace = oldPrefix && draft.startsWith(oldPrefix) && mentions.some(item =>
          item.from === 0 && item.to === oldPrefix.length - 1 && item.principalId === prior.principalId) ? oldPrefix.length : 0
        const shift = item => ({ ...item, from: item.from + prefix.length - replace, to: item.to + prefix.length - replace })
        this.setCommentDocumentDraft(prefix + draft.slice(replace), [
          { principalId: target.principalId, from: 0, to: prefix.length - 1, displayName: target.displayName },
          ...mentions.filter(item => item.from >= replace).map(shift),
        ], references.filter(item => item.from >= replace).map(shift))
        if (thread.visibility !== 'private' && !this.currentCommentMentionReadAccess?.()?.readers) this.loadCommentMentionReadAccess?.('document')
        target.mentionPrefix = prefix
      }
      this.commentDocumentReplyTarget = target
      return true
    },
    quoteDocumentComment(threadId, replyId) {
      const thread = this.commentThreads.find(item => item.id === threadId && item.scope === 'document' && !item.tombstone)
      const reply = thread?.replies.find(item => item.id === replyId && !item.tombstone)
      if (!reply || !this.commentAllowed('reply', threadId) || !this.beginDocumentCommentReply(threadId, replyId)) return false
      const prefix = `> ${this.commentAuthorName(reply.author)}：${reply.content}\n\n`
      const shift = item => ({ ...item, from: item.from + prefix.length, to: item.to + prefix.length })
      this.setCommentDocumentDraft(prefix + (this.commentDocumentDraft || ''), (this.commentDocumentMentions || []).map(shift), (this.commentDocumentReferences || []).map(shift))
      this.closeCommentMenus()
      this.commentMobileScope = 'document'; this.commentHistorical = false
      this.refreshPanels?.()
      const current = this.commentOperationCurrent()
      this.$nextTick(() => { if (current() && this.commentCan('canView')) this.$el.querySelector('.lark-doc-document-composer-input')?.focus() })
      return true
    },
    async submitDocumentComment(visibility) {
      const text = this.commentDocumentDraft
      if (!text.trim() && !this.commentDraftImages('document').length || !this.commentDocumentCanSubmit()) return null
      const draftMentions = this.commentDocumentMentions, draftReferences = this.commentDocumentReferences
      const replyTarget = this.commentDocumentReplyTarget
      const submittedImages = this.submittedCommentImageIds('document')
      const { mentions, references } = normalizeCommentMetadata(text, draftMentions, draftReferences)
      const participants = visibility === 'private' ? [...new Set(mentions.map(value => value.principalId))].filter(id => id !== this.commentAuthor.id) : []
      const result = await (references.length ? this.createDocumentComment(text, visibility, participants, mentions, references) : mentions.length ? this.createDocumentComment(text, visibility, participants, mentions) : this.createDocumentComment(text, visibility))
      if (result) {
        if (this.commentDocumentDraft === text && this.commentDocumentMentions === draftMentions &&
          this.commentDocumentReferences === draftReferences && this.commentDocumentReplyTarget === replyTarget) {
          this.cancelDocumentCommentDraft(submittedImages)
        } else this.clearCommentDraftImages('document', submittedImages)
      }
      return result
    },
    beginEditComment(threadId, replyId) {
      if (!this.commentAllowed('edit', threadId, replyId)) return
      const thread = (this.commentThreads || []).find(item => item.id === threadId)
      const reply = thread && thread.replies.find(item => item.id === replyId)
      if (!reply) return
      this.cancelCommentEdit()
      // 已存附件在编辑态是「已就绪草稿」：带 id 才能用 × 移除（`onRemoveAttachment` 传的就是 id），
      // 带 status=ready 才会被 `commentDraftAssetIds` 收进本次提交。
      this.$set(this.commentImageDrafts, 'edit/' + threadId + '/' + replyId, (reply.attachments || []).map((asset, index) => ({
        ...asset, id: asset.assetId || (asset.attchId != null ? 'attch-' + asset.attchId : 'saved-' + index), status: 'ready',
        previewUrl: this.commentImageUrl(thread, reply, asset), previewOwned: false,
      })))
      let metadata = { mentions: [], references: [] }
      try { metadata = normalizeCommentMetadata(reply.content, reply.mentions || [], reply.references || [], true) } catch { /* Invalid legacy ranges remain plain text. */ }
      this.commentEditGeneration = (this.commentEditGeneration || 0) + 1
      this.commentEditingReply = { threadId, replyId, generation: this.commentEditGeneration, originalReplyRevision: reply.replyRevision, originalAssets: (reply.attachments || []).map(asset => asset.assetId), ...(reply.references?.length ? { originalReferences: true } : {}) }
      this.setCommentEditContent(reply.content, metadata.mentions, metadata.references)
      if (metadata.mentions.length && thread.visibility !== 'private' && !this.currentCommentMentionReadAccess?.()?.readers) {
        this.loadCommentMentionReadAccess?.(`edit/${threadId}/${replyId}`)
      }
    },
    async saveEditedComment() {
      const value = this.commentEditingReply
      if (!value || !this.commentAllowed('edit', value.threadId, value.replyId)) return null
      const scope = 'edit/' + value.threadId + '/' + value.replyId
      if (this.commentHasUnfinishedPrivateImages(scope)) return null
      const content = this.commentEditContent, draftMentions = this.commentEditMentions, draftReferences = this.commentEditReferences
      const draftImages = this.commentImageDrafts?.[scope]
      const assetIds = this.commentDraftAssetIds(scope), remote = this.commentProvider()?.isRemote
      // 原来有图、草稿里一张没剩 = 用户主动移除，要显式发空附件，否则服务端按「本次没提交附件」保留原图。
      const cleared = !assetIds.length && Boolean(value.originalAssets?.length)
      if (!content.trim() && !assetIds.length && !cleared) return null
      const local = remote ? [] : this.commentDraftAttachments(scope)
      const attachmentPayload = remote ? (assetIds.length || cleared ? { assetIds } : {})
        : (local.length ? { attachments: local, ...(assetIds.length ? { assetIds } : {}) } : cleared ? { attachments: [] } : {})
      const { mentions, references } = normalizeCommentMetadata(content, draftMentions, draftReferences)
      const privateComment = this.commentThreads?.find(thread => thread.id === value.threadId)?.visibility === 'private'
      const mentionPayload = this.commentMentionReadPayload(scope, mentions, privateComment)
      if (!mentionPayload) return null
      const result = await this.runCommentWrite('editReply', { threadId: value.threadId, replyId: value.replyId, content, ...mentionPayload, ...(remote ? {} : { author: this.commentAuthor }), ...(references.length || value.originalReferences ? { references } : {}), ...attachmentPayload }, 'editCommentReply')
      if (result && this.commentEditingReply === value && this.commentEditContent === content &&
        this.commentEditMentions === draftMentions && this.commentEditReferences === draftReferences &&
        this.commentImageDrafts?.[scope] === draftImages) this.cancelCommentEdit()
      return result
    },
    async setCommentParticipants(threadId, participants, expectedRevision) {
      if (!this.commentAllowed('participants', threadId)) return null
      return this.runCommentWrite('setParticipants', { threadId, participants, ...(expectedRevision === undefined ? {} : { expectedRevision }) }, 'setCommentParticipants')
    },
    async updateCommentMentionPicker(threadId, value, caret) {
      return startMentionPicker(this, { threadId }, value, caret, () => threadId && this.commentAllowed('reply', threadId))
    },
    async updateDocumentMentionPicker(scope, value, caret) {
      if (!documentMentionScope(scope)) return this.commentMentionPicker = null
      const [, threadId = '', replyId = ''] = scope.split('/')
      return startMentionPicker(this, { scope, threadId, replyId }, value, caret, () =>
        this.commentCan('canComment') && (!scope.startsWith('edit/') || this.commentAllowed('edit', threadId, replyId)))
    },
    retryCommentMentionPicker(scope) {
      const token = this.commentMentionPicker
      if (!token || (token.scope ? token.scope !== scope || !this.commentCan('canComment') : scope !== `reply/${token.threadId}` || !this.commentAllowed('reply', token.threadId))) return false
      return token.retry?.() || false
    },
    documentMentionKeydown(scope, key) {
      const picker = this.commentMentionPicker
      if (!picker || picker.scope !== scope) return false
      if (key === 'Escape') { this.commentMentionPicker = null; return true }
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        const size = picker.candidates.length
        if (!size) return true
        picker.index = (picker.index + (key === 'ArrowDown' ? 1 : -1) + size) % size
        return true
      }
      if (key === 'Enter' && picker.candidates[picker.index]) { this.chooseDocumentMention(picker.candidates[picker.index]); return true }
      return false
    },
    chooseDocumentMention(candidate) {
      const picker = this.commentMentionPicker
      if (!picker || !documentMentionScope(picker.scope) || (!candidate?.docId && (picker.kind === 'reference' || !candidate?.principalId))) return false
      const edit = picker.scope.startsWith('edit/'), selection = picker.scope === 'selection'
      const content = edit ? this.commentEditContent : selection ? this.commentCreateDraft : this.commentDocumentDraft
      if (picker.canInsert && !picker.canInsert(content, candidate)) return false
      const label = candidate.displayName || candidate.name || candidate.principalId || candidate.docId
      const inserted = candidate.docId ? label : '@' + label, next = content.slice(0, picker.from) + inserted + content.slice(picker.to)
      const shift = inserted.length - (picker.to - picker.from)
      const priorMentions = (edit ? this.commentEditMentions : selection ? this.commentCreateMentions : this.commentDocumentMentions) || [], mentions = [...priorMentions.filter(item => item.to <= picker.from), ...priorMentions.filter(item => item.from >= picker.to).map(item => ({ ...item, from: item.from + shift, to: item.to + shift }))]
      const priorReferences = (edit ? this.commentEditReferences : selection ? this.commentCreateReferences : this.commentDocumentReferences) || [], references = [...priorReferences.filter(item => item.to <= picker.from), ...priorReferences.filter(item => item.from >= picker.to).map(item => ({ ...item, from: item.from + shift, to: item.to + shift }))]
      if (candidate.docId) references.push({ docId: candidate.docId, from: picker.from, to: picker.from + inserted.length, displayName: label, readable: candidate.readable !== false })
      else mentions.push({ principalId: candidate.principalId, from: picker.from, to: picker.from + inserted.length })
      mentions.sort((left, right) => left.from - right.from); references.sort((left, right) => left.from - right.from)
      if (edit) this.setCommentEditContent(next, mentions, references)
      else if (selection) this.setCommentCreateDraft(next, mentions, references)
      else this.setCommentDocumentDraft(next, mentions, references)
      if (!candidate.docId) this.loadCommentMentionReadAccess?.(picker.scope)
      this.commentMentionPicker = null; return true
    },
    commentMentionKeydown(threadId, key) {
      const picker = this.commentMentionPicker
      if (!picker || picker.scope || picker.threadId !== threadId) return false
      if (key === 'Escape') { this.commentMentionPicker = null; return true }
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        const size = picker.candidates.length
        if (!size) return true
        picker.index = (picker.index + (key === 'ArrowDown' ? 1 : -1) + size) % size
        return true
      }
      if (key === 'Enter' && picker.candidates[picker.index]) { this.chooseCommentMention(picker.candidates[picker.index]); return true }
      return false
    },
    chooseCommentMention(candidate) {
      const picker = this.commentMentionPicker
      if (!picker || picker.scope || (!candidate?.principalId && !candidate?.docId) || picker.threadId === undefined) return false
      const content = commentDraftText(this.commentDrafts, picker.threadId)
      if (picker.canInsert && !picker.canInsert(content, candidate)) return false
      const label = candidate.displayName || candidate.name || candidate.principalId || candidate.docId
      const inserted = candidate.docId ? label : '@' + label
      const next = content.slice(0, picker.from) + inserted + content.slice(picker.to)
      const shift = inserted.length - (picker.to - picker.from)
      const prior = (this.commentDraftMentions[picker.threadId] || []).filter(item => item.to <= picker.from).map(item => ({ ...item }))
      const suffix = (this.commentDraftMentions[picker.threadId] || []).filter(item => item.from >= picker.to).map(item => ({ ...item, from: item.from + shift, to: item.to + shift }))
      const references = (this.commentDraftReferences[picker.threadId] || []).filter(item => item.to <= picker.from || item.from >= picker.to)
        .map(item => item.from >= picker.to ? { ...item, from: item.from + shift, to: item.to + shift } : { ...item })
      const range = { from: picker.from, to: picker.from + inserted.length, displayName: label }
      if (candidate.docId) {
        references.push({ ...range, docId: candidate.docId, readable: candidate.readable !== false })
        references.sort((left, right) => left.from - right.from)
      }
      else prior.push({ ...range, principalId: candidate.principalId })
      this.setCommentDraft(picker.threadId, next, [...prior, ...suffix], references)
      if (!candidate.docId) this.loadCommentMentionReadAccess?.(`reply/${picker.threadId}`)
      this.commentMentionPicker = null
      return true
    },
    toggleCommentPrivate(threadId) {
      if (!threadId) return
      const provider = this.commentProvider()
      if (!provider?.isRemote && this.commentThreads.find(thread => thread.id === threadId)?.scope === 'document') {
        if (!this.commentAllowed('visibility', threadId)) return false
        if (typeof provider?.setVisibility !== 'function') { this.commentMessage = '当前本地评论服务不支持更改可见范围'; return false }
        return this.runCommentWrite('setVisibility', { threadId, visibility: this.commentPrivate(threadId) ? 'document' : 'private' }, 'setCommentVisibility')
      }
      if (provider?.isRemote) {
        if (!this.commentAllowed('visibility', threadId)) return null
        return this.runCommentWrite('setVisibility', { threadId, visibility: this.commentPrivate(threadId) ? 'document' : 'private' }, 'setCommentVisibility')
      }
      this.commentMessage = '当前服务仅支持全文私有评论。'
      return false
    },
    toggleCommentMoreMenu(threadId, event) {
      this.resetCommentParticipants()
      this.commentMoreThreadId = this.commentMoreThreadId === threadId ? '' : threadId
      this._commentMoreMenuAnchor = this.commentMoreThreadId && event && event.currentTarget || null
      this.commentMoreMenuPosition = this.commentMoreThreadId ? this.commentMenuPosition(event, COMMENT_MORE_MENU.width, COMMENT_MORE_MENU.height) : null
      if (this.commentRemote && this.commentMoreThreadId) this.loadCommentFollowPreference(threadId)
    },
    toggleCommentReplyMenu(threadId, commentId, event) {
      const same = this.commentMenuThreadId === threadId && this.commentMenuCommentId === commentId
      this.commentMenuThreadId = same ? '' : threadId
      this.commentMenuCommentId = same ? '' : commentId
      this._commentReplyMenuAnchor = !same && event && event.currentTarget || null
      this.commentReplyMenuPosition = same ? null : this.commentMenuPosition(event, COMMENT_REPLY_MENU.width, COMMENT_REPLY_MENU.height)
    },
    commentMenuPosition(event, width, height, localFloating = false) {
      const anchor = event && event.currentTarget
      if ((!this.commentRemote && !localFloating) || !anchor || typeof anchor.getBoundingClientRect !== 'function') return null
      this.updateCommentLayerBounds()
      const rect = anchor.getBoundingClientRect()
      const viewport = this.commentViewport()
      const layerTop = Number.isFinite(this.commentLayerTop) && this.commentLayerTop < viewport.height
        ? this.commentLayerTop : COMMENT_VIEWPORT_MARGIN
      const floor = Math.max(COMMENT_VIEWPORT_MARGIN, Math.min(layerTop, viewport.height - 32))
      return {
        left: Math.max(COMMENT_VIEWPORT_MARGIN, Math.min(rect.right - width, viewport.width - width - COMMENT_VIEWPORT_MARGIN)),
        top: Math.max(floor, Math.min(rect.bottom + 4, viewport.height - height - COMMENT_VIEWPORT_MARGIN)),
      }
    },
    commentFloatingMenuStyle(position) {
      return this.commentRemote && position ? { position: 'fixed', left: `${position.left}px`, top: `${position.top}px`, right: 'auto', maxHeight: `calc(100vh - ${position.top + COMMENT_VIEWPORT_MARGIN}px)`, overflowY: 'auto' } : null
    },
    restoreCommentReplyFocus(threadId, replyId, anchor) {
      const current = this.commentOperationCurrent()
      const root = this.$el, doc = root?.ownerDocument
      const focused = () => {
        const tree = root?.getRootNode?.()
        let active = tree?.activeElement || doc?.activeElement
        while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
        return tree?.host && active === tree.host ? null : active
      }
      const owner = focused()
      if (!root || (owner && owner !== doc.body && owner !== doc.documentElement && !root.contains(owner))) return
      this.refreshPanels?.()
      this.$nextTick(() => {
        if (!current() || !this.commentCan('canView')) return
        const active = focused()
        if (active && active !== owner && active !== doc.body && active !== doc.documentElement) return
        const thread = [...root.querySelectorAll('[data-comment-thread]')].find(node => node.dataset.commentThread === threadId)
        const reply = thread && [...thread.querySelectorAll('[data-comment-reply]')].find(node => node.dataset.commentReply === replyId)
        const target = anchor?.isConnected && root.contains(anchor) ? anchor : reply?.querySelector('[data-comment-reply-control="more"]')
        target?.focus({ preventScroll: true })
      })
    },
    openCommentReaction(threadId, replyId, event) {
      if (!this.commentAllowed('react', threadId, replyId)) return
      const doc = this.$el?.ownerDocument
      const view = doc?.defaultView || (typeof window !== 'undefined' ? window : null)
      const anchor = event && event.currentTarget
      const rect = anchor?.getBoundingClientRect?.() || this.$el?.getBoundingClientRect?.()
      const below = rect && view && rect.top < 358 && view.innerHeight - rect.bottom > rect.top
      const position = rect && view ? {
        left: Math.max(8, Math.min(view.innerWidth - 354, rect.right - 346)),
        top: Math.max(8, Math.min(view.innerHeight - 350, below ? rect.bottom + 8 : rect.top - 350)),
        ...(below ? { below: true } : {}),
      } : null
      this.closeCommentMenus()
      this._commentReactionAnchor = anchor
      this.commentReactionContext = { threadId, replyId, position }
      const context = this.commentReactionContext
      if (!this.commentReactionCatalog) {
        void loadReactionCatalog().then((catalog) => {
          if (this.commentReactionContext !== context) return
          this.commentReactionCatalog = catalog
        }, () => {
          if (this.commentReactionContext !== context) return
          this.commentReactionContext = { ...context, catalogFailed: true }
        })
      }
      // Native DOM hosts do not always flush Vue-style watchers for this
      // transient state. Refresh immediately so a mobile tap mounts the
      // picker before a subsequent pointer/scroll event can dismiss it.
      this.refreshPanels?.(true)
    },
    commentFollowAllowed(threadId) {
      return this.commentCan('canView') && Boolean(this.commentFollowPreference(threadId)) && !this.commentFollowBusy && !this.commentPendingFollowOperation
    },
    async changeCommentFollow(threadId, kind) {
      if (!this.commentFollowAllowed(threadId)) return null
      const provider = this.commentProvider()
      const prior = this.commentFollowPreference(threadId)
      const method = kind === 'mute' ? 'setMuted' : prior.following ? 'unfollow' : 'follow'
      const sessionMethod = kind === 'mute' ? 'muteComment' : prior.following ? 'unfollowComment' : 'followComment'
      const input = { threadId, expectedRevision: prior.preferenceRevision, ...(kind === 'mute' ? { value: !prior.muted } : {}) }
      const generation = this.commentLoadGeneration
      const current = this.commentOperationCurrent()
      this.commentFollowBusy = true
      try {
        if (provider.isRemote) input.operationId = createCommentOperationId()
        const result = this.session && typeof this.session[sessionMethod] === 'function'
          ? await this.session[sessionMethod](input) : await provider[method](input)
        if (!current() || !this.commentCan('canView') || provider !== this.commentProvider()) return null
        this.commentFollowReadGeneration++
        if (generation === this.commentLoadGeneration) this.$set(this.commentFollowPreferences, threadId, result)
        else await this.loadCommentFollowPreference(threadId)
        return current() && this.commentCan('canView') && provider === this.commentProvider() ? result : null
      } catch (error) {
        if (!current()) return null
        await this.clearUnavailableCommentView(error)
        if (current()) {
          if (error.status === 'unknown' && error.operationId) { this.commentPendingFollowOperation = error.operationId; this._commentPendingFollowProvider = provider }
          this.commentMessage = error.status === 'unknown' ? '关注偏好尚未确认，请查询原操作。' : '评论不可见、无权访问或偏好未保存。'
        }
        return null
      } finally { if (current()) this.commentFollowBusy = false }
    },
    async queryPendingCommentFollow() {
      if (!this.commentPendingFollowOperation || this.commentFollowBusy || !this.commentCan('canView')) return null
      const provider = this._commentPendingFollowProvider || this.commentProvider()
      const current = this.commentOperationCurrent()
      this.commentFollowBusy = true
      try {
        const result = await provider.queryFollowOperation(this.commentPendingFollowOperation)
        if (!current() || !this.commentCan('canView')) return null
        this.commentFollowReadGeneration++
        this.commentPendingFollowOperation = ''; this._commentPendingFollowProvider = null
        if (provider === this.commentProvider() && this.commentCan('canView')) this.$set(this.commentFollowPreferences, result.threadId, result)
        this.commentMessage = '原关注偏好已确认。'
        return result
      } catch (error) {
        if (!current()) return null
        await this.clearUnavailableCommentView(error)
        if (current()) this.commentMessage = '原关注偏好仍未确认；评论不可见时无法查询。'
        return null
      } finally { if (current()) this.commentFollowBusy = false }
    },
    beginCommentTranslation(threadId, replyId, language) {
      if (!this.commentCan('canView') || this.commentTranslationBusy) return
      const thread = this.commentThreads.find(item => item.id === threadId && !item.tombstone)
      const reply = thread && thread.replies.find(item => item.id === replyId && !item.tombstone)
      if (!reply) return
      // 飞书：翻译只替换展示，原文留在 provider 记录里。服务只提供一次性译文时直接取，
      // 长任务链路（远端 requestTranslation + 待确认查询）仍走下面的独立面板。
      const provider = this.commentProvider()
      const mobile = this._mobileEditorMedia?.matches
      const targetLanguage = language || (mobile ? this._preferredTranslationLanguage || 'en' : undefined)
      if (typeof provider?.translateReply === 'function' && provider.isRemote !== true) return this.translateCommentReply(threadId, replyId, targetLanguage)
      if (this.commentPendingTranslationOperation) { this.commentMessage = '请先查询原翻译请求，避免替换未确认的来源。'; return }
      if (typeof reply.replyRevision !== 'string') return
      this.commentTranslationContext = { threadId, replyId, sourceRevision: reply.replyRevision }
      this.commentTranslationLanguage = targetLanguage || 'zh-CN'
      this.commentTranslationState = null
      if ((mobile || language) && typeof provider?.requestTranslation === 'function') return this.submitCommentTranslation()
    },
    async translateCommentReply(threadId, replyId, targetLanguage) {
      const provider = this.commentProvider(), current = this.commentOperationCurrent()
      const reply = this.commentThreads.find(item => item.id === threadId && !item.tombstone)?.replies.find(item => item.id === replyId && !item.tombstone)
      if (!reply || typeof provider?.translateReply !== 'function') return null
      this.commentTranslationBusy = true
      try {
        const result = await provider.translateReply({ threadId, commentId: replyId, author: this.commentAuthor, ...(targetLanguage ? { targetLanguage } : {}) })
        if (!current() || !this.commentCan('canView') || provider !== this.commentProvider()) return null
        const content = typeof result?.content === 'string' ? result.content : ''
        if (!content) { this.commentMessage = result?.message || '翻译失败，请重试'; return null }
        this.$set(this.commentTranslations, `${threadId}:${replyId}`, { source: reply.content, content })
        return result
      } catch (error) {
        if (!current()) return null
        await this.clearUnavailableCommentView(error)
        if (current() && this.commentCan('canView')) this.commentMessage = error?.code || error?.message || '翻译失败，请重试'
        return null
      } finally { if (current()) this.commentTranslationBusy = false }
    },
  }
  return { methods }
}
