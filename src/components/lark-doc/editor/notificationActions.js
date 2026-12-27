export async function locateNotificationTarget(target, current) {
  const root = this.$refs.root
  const focus = node => {
    if (!node) return
    node.tabIndex = -1
    node.focus({ preventScroll: true })
  }
  if (target.kind === 'document') {
    const content = this.editor?.view?.dom
    if (!content?.isConnected || !current()) return false
    content.scrollIntoView({ block: 'start' })
    focus(content)
    return true
  }
  if (target.kind === 'body') {
    if (target.mentionId) {
      const mention = [...(root?.querySelectorAll('[data-mention-id]') || [])]
        .find(node => node.dataset.mentionId === target.mentionId)
      if (!mention) return false
      mention.scrollIntoView({ block: 'center' })
      focus(mention)
      return true
    }
    const position = this.commentBlockPos(target.blockId)
    if (position < 0) return false
    this.scrollCommentIntoView(target.blockId)
    this.editor.commands.focus(position + 1, { scrollIntoView: false })
    return true
  }
  if (target.kind === 'suggestion') {
    const item = this.revisionPanels?.find(value => value.revisionId === target.revisionId)
    if (!item) return false
    this.activateRevision(item.revisionId)
    this.scrollRevisionIntoView(item)
    this.editor.commands.focus(item.from, { scrollIntoView: false })
    return true
  }
  if (!['comment', 'document-comment', 'comment-history'].includes(target.kind)) return false
  const provider = this.commentProvider()
  await this.loadComments()
  if (!current() || provider !== this.commentProvider()) return false
  const thread = this.commentThreads.find(value => value.id === target.threadId && !value.tombstone)
  if (!thread || (target.replyId && !thread.replies.some(reply => reply.id === target.replyId && !reply.tombstone))) return false
  const history = target.kind === 'comment-history'
  if (history) {
    if (!thread.resolved || !this.openCommentHistory({ currentTarget: this._notifyTrigger })) return false
  } else {
    if (thread.resolved || (target.kind === 'document-comment' ? thread.scope !== 'document' : !thread.bound || thread.scope === 'document')) return false
    if (target.kind === 'document-comment') {
      this.commentSidebarOpen = true
      this.commentHistorical = false
      this.commentHistory = false
    }
    this.activateComment(thread.id)
    if (thread.bound) this.scrollCommentIntoView(thread.blockId)
  }
  await this.$nextTick()
  if (!current() || provider !== this.commentProvider()) return false
  const area = history ? root.querySelector('.lark-doc-comment-history') : root
  const card = [...(area?.querySelectorAll('[data-comment-thread]') || [])].find(node => node.dataset.commentThread === thread.id)
  const destination = target.replyId ? [...(card?.querySelectorAll('[data-comment-reply]') || [])].find(node => node.dataset.commentReply === target.replyId) : card
  if (!destination) {
    if (history) this.closeCommentHistory()
    return false
  }
  destination?.scrollIntoView?.({ block: 'nearest' })
  focus(destination)
  return true
}

export async function activateNotification({ id, item, context, typedTarget, current }) {
  // 飞书 `messageClick` 的三条短路分支（307-19777）：评论已删 / 无权限 / 已解决时**不定位**，
  // 只弹提示。已读回执照旧先发出去 —— 用户确实看过这条通知了。
  const blocked = item.type === 'deleted' || item.status === 'deleted' ? '该条评论已被删除'
    : item.type === 'no-permission' || item.status === 'no-permission' ? '你没有查看这条评论的权限'
    : (item.resolved === true || item.status === 'resolved') && !(typedTarget && item.targetKind === 'comment-history') ? '该条评论已被解决' : ''
  if (blocked) {
    this.notifyActionError = blocked
    return null
  }
  if (typedTarget) {
    const target = await context.provider.openTarget(id)
    if (!current()) return null
    if (target?.kind !== item.targetKind || target.documentId !== context.documentId ||
      (item.threadId && target.threadId !== item.threadId) || !await this.openNotificationTarget(target, current)) {
      throw new Error('NOTIFICATION_TARGET_UNAVAILABLE')
    }
    if (!current()) return null
    this.closeNotify()
  } else if (item.threadId && typeof context.provider?.openThread === 'function') {
    const comments = this.commentProvider?.()
    const result = await context.provider.openThread(id)
    if (!current()) return null
    if (result === false || result === null) throw new Error('NOTIFICATION_TARGET_UNAVAILABLE')
    if (result?.target) {
      if (result.target.threadId !== item.threadId || typeof this.loadComments !== 'function' || typeof this.activateComment !== 'function') throw new Error('NOTIFICATION_TARGET_UNAVAILABLE')
      await this.loadComments()
      if (!current() || comments !== this.commentProvider?.()) return null
      const thread = this.commentThreads?.find(value => value.id === item.threadId && !value.tombstone)
      if (!thread) throw new Error('NOTIFICATION_TARGET_UNAVAILABLE')
      this.activateComment(thread.id)
      if (thread.bound) this.scrollCommentIntoView?.(thread.blockId)
      await this.$nextTick()
      if (!current() || comments !== this.commentProvider?.()) return null
      if (thread.scope === 'document') [...(this.$refs.root?.querySelectorAll('[data-comment-thread]') || [])].find(node => node.dataset.commentThread === thread.id)?.scrollIntoView?.({ block: 'nearest' })
    }
    this.closeNotify()
  }
  return true
}
