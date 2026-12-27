/** Private native panel presentation. No model or public command is initialized here. */
/* global BigInt */
import { commentMentionSegments, commentRichContentSegments } from '../../../core/comments/mentions'
import { findEmojiByGlyph, normalizeEmojiGlyph } from '../../../core/emoji/catalog'
import { isReactionEmoji, isCommentThumbsUp } from '../../../core/comments/reaction-ids'
import { commentTranslationActions } from './commentTranslation'
import { commentLauncher } from './commentMixinShared'
import { createNetworkPolicy } from '../../../core/policy/network'
import { uploadCommentImageFiles as uploadImages, queryPendingCommentImage as queryImage, addCommentAttachments as addAttachments, retryCommentAttachment as retryAttachment, previewCommentAttachment as previewAttachment, closeCommentAttachmentViewer as closeAttachmentViewer } from './commentImages'
import { referencePanelState, saveReferenceVisibility } from '../../../providers/referencePanel'

const reactionIsMine = (reaction, author) => typeof reaction?.reactedByMe === 'boolean' ? reaction.reactedByMe : !!reaction?.users?.includes(author?.id)

function archiveTime(thread) {
  const updated = typeof thread.updatedAt === 'string' ? Date.parse(thread.updatedAt) : thread.updatedAt
  return Number.isFinite(updated) ? updated : thread.createdAt
}

function commentReactionRows(ed, thread, reply) {
  if (reply.tombstone) return []
  const author = ed.commentAuthor, pending = ed.commentReactionPending
  let reactions = reply.reactions || []
  if (pending?.threadId === thread.id && pending.replyId === reply.id) {
    const previous = reactions.find(item => item.emoji === pending.emoji)
    const mine = reactionIsMine(previous, author)
    if (mine !== pending.active) {
      const previousCount = String(previous?.count ?? previous?.users?.length ?? 0)
      const count = (/^[0-9]+$/.test(previousCount) ? BigInt(previousCount) : BigInt(0)) + (pending.active ? BigInt(1) : BigInt(-1))
      const changed = { emoji: pending.emoji, count: count.toString(), reactedByMe: pending.active }
      reactions = previous ? reactions.flatMap(item => item === previous ? (count > BigInt(0) ? [changed] : []) : [item]) : [...reactions, changed]
    }
  }
  if (!reactions.length) return []
  const selfName = ed.commentDraftAuthorName?.() || ed.commentAuthorName(author)
  return reactions.map(reaction => {
    const count = reaction.count ?? reaction.users?.length ?? 0
    const reactedByMe = reactionIsMine(reaction, author)
    const people = Array.isArray(reaction.users)
      ? reaction.users.map(id => id === author?.id ? selfName : id === reply.author?.id ? ed.commentAuthorName(reply.author) : id).join('\u3001')
      : reactedByMe && String(count) === '1' ? selfName : count > 0 ? `${count} 人` : ''
    return { ...reaction, count, reactedByMe, people, label: ed.commentReactionLabel?.(reaction.emoji) || reaction.emoji,
      canReact: ed.commentAllowed('react', thread.id, reply.id) }
  })
}

// A displayed menu belongs to the exact readable reply and identity that opened it.
// Clipboard and confirmation callbacks must not reinterpret an old node as a new actor.
function mobileCommentMenuScope(ed, threadId, replyId) {
  const thread = ed.commentThreads?.find(item => item.id === threadId && !item.tombstone)
  const reply = thread?.replies.find(item => item.id === replyId && !item.tombstone)
  if (!reply || !ed.commentCan('canView')) return null
  const textOf = value => value.richContent ? commentRichContentSegments(value.richContent).map(segment => segment.text).join('') : value.content || ''
  const text = textOf(reply), provider = ed.commentProvider(), session = ed.session
  const current = ed.commentOperationCurrent(), load = ed.commentLoadGeneration, identity = ed.commentIdentityGeneration
  const authorization = session?._authorizationGeneration, publicIdentity = session?._identityGeneration
  const revision = reply.replyRevision, threadRevision = thread.threadRevision, author = reply.author?.id, visibility = thread.visibility
  return { text, key: JSON.stringify([session?.documentId, session?.user?.id, identity, load, authorization, publicIdentity, session?._privateIdentityGeneration, session?._commentGeneration, ed.commentOperationGeneration, revision, threadRevision]),
    current: () => {
      const liveThread = ed.commentThreads?.find(item => item.id === threadId && !item.tombstone)
      const liveReply = liveThread?.replies.find(item => item.id === replyId && !item.tombstone)
      return !!liveReply && current() && identity === ed.commentIdentityGeneration && load === ed.commentLoadGeneration && provider === ed.commentProvider()
        && authorization === session?._authorizationGeneration && publicIdentity === session?._identityGeneration
        && ed.featureEnabled?.('comments') !== false && ed.commentCan('canView')
        && visibility === liveThread.visibility && author === liveReply.author?.id
        && revision === liveReply.replyRevision && threadRevision === liveThread.threadRevision && text === textOf(liveReply)
    } }
}

const MOBILE_COMMENT_ACTIONS = [
  { id: 'reply', label: '回复', icon: 'mode-comment' },
  { id: 'copy', label: '复制', icon: 'copy' },
  { id: 'edit', label: '编辑', icon: 'edit' },
  { id: 'translate', label: '翻译', icon: 'translate' },
  { id: 'delete', label: '删除', icon: 'trash' },
  { id: 'report', label: '举报', glyph: '⚠︎' },
]

const COMMENT_CONTROL_ICONS = Object.freeze({
  'go-next': 'rev-next',
  'go-previous': 'rev-prev',
  copyAnchor: 'link',
  resolve: 'rev-accept',
  more: '',
})
const SIDEBAR_COMMENT_ICONS = Object.freeze({
  'go-next': 'comment-next',
  'go-previous': 'comment-previous',
  copyAnchor: 'selection-link',
  resolve: 'comment-resolve',
})

const DOCUMENT_COMMENT_ICONS = [{"viewBox":"0 0 14 14","paths":[{"d":"M1.75 12.833h-.583a.29.29 0 01-.292-.291V4.958a.292.292 0 01.292-.291h.583a.292.292 0 01.292.291v7.584a.292.292 0 01-.292.291zm7-8.167h2.501c1.74 0 2.14 1.536 1.74 2.688l-1.74 4.582a1.237 1.237 0 01-1.196.902H3.204a.293.293 0 01-.292-.291v-7.59a.292.292 0 01.292-.291h.6a.583.583 0 00.477-.248L6.702.973c.164-.26.607-.46 1.078-.246.708.322 1.554 1.025 1.554 2.19 0 .44-.195 1.023-.585 1.749z","rule":null}]},{"viewBox":"0 0 24 24","paths":[{"d":"M16.25 19.511 13.5 22.5c-.401.438-.957.68-1.5.68s-.967-.137-1.523-.68L7.75 19.511 3 19.5c-1.1-.011-2-.9-2-2v-13c0-1.1.9-2 2-2h18c1.1 0 2 .9 2 2v13c0 1.1-.9 1.989-2 2l-4.75.011ZM5.5 10.5v1a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-1a1 1 0 0 0-1-1h-1a1 1 0 0 0-1 1Zm6-1a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-1a1 1 0 0 0-1-1h-1Zm5 0a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-1a1 1 0 0 0-1-1h-1Z","rule":null}]},{"viewBox":"0 0 24 24","paths":[{"d":"M1 12c0 6.075 4.925 11 11 11s11-4.925 11-11S18.075 1 12 1 1 5.925 1 12Zm14.794-2.674a.994.994 0 0 1 1.405.01.994.994 0 0 1 .01 1.404c-1.888 1.886-3.776 3.77-5.66 5.659a1.001 1.001 0 0 1-1.418 0c-.984-.986-1.97-1.971-2.956-2.956a.993.993 0 0 1 .01-1.403.992.992 0 0 1 1.403-.012l2.252 2.252 4.954-4.954Z","rule":null}]},{"viewBox":"0 0 24 24","paths":[{"d":"M5.5 11.75a1.75 1.75 0 1 1-3.5 0 1.75 1.75 0 0 1 3.5 0Zm8.225 0a1.75 1.75 0 1 1-3.5 0 1.75 1.75 0 0 1 3.5 0Zm8.275 0a1.75 1.75 0 1 1-3.5 0 1.75 1.75 0 0 1 3.5 0Z","rule":null}]}]

const COMMENT_REPLY_ICONS = Object.freeze({ emoji: 'sparkle', quote: 'block-quote', more: '' })

const COMMENT_CONTROL_LABELS = Object.freeze({
  'go-next': '下一条评论',
  'go-previous': '上一条评论',
  copyAnchor: '复制锚点',
  resolve: '解决评论',
  more: '更多',
})
const COMMENT_CONTROL_HINTS = Object.freeze({
  'go-next': '下一个 (↓)', 'go-previous': '上一个 (↑)', copyAnchor: '复制链接', resolve: '解决并隐藏',
})

const COMMENT_REPLY_CONTROL_LABELS = Object.freeze({ emoji: '添加表情回复', quote: '引用回复', more: '更多菜单' })
const DESKTOP_DOCUMENT_CONTROLS = [
  { id: 'emoji', label: '添加表情回复', icon: 'comment-reaction-filled', iconSize: 14 },
  { id: 'document-reply', label: '回复全文评论', icon: 'comment-quote-filled', iconSize: 14 },
  { id: 'resolve', label: '解决评论', icon: 'document-comment-resolve', iconSize: 14, hint: '解决并隐藏' },
  { id: 'more', label: '更多菜单', icon: 'menu-more', iconSize: 14 },
]

/** 单条回复的渲染数据：线程卡与历史弹层共用同一份字段。
 * 纯投影：`buildCommentState` 只带一个纯 `this` 对象调进来（见 passive-panels-lazy
 * 与 overlays-native 的契约），所以不能挂在展示器 `methods` 桶里靠兄弟方法取数据。 */
function commentReplyState(item, reply) {
        const menuScope = this._mobileEditorMedia?.matches ? mobileCommentMenuScope(this, item.id, reply.id) : null
        const desktopDocument = this.compactHeader && !menuScope && item.scope === 'document' && !item.resolved
        const translated = this.commentTranslationState
        const inlineTranslation = desktopDocument && translated?.status === 'ready' && translated.translatedText &&
          translated.threadId === item.id && translated.replyId === reply.id && this.commentTranslationIsCurrent?.(translated)
        const desktopRail = this.compactHeader && !this._mobileEditorMedia?.matches && !this._imageCommentScope && item.scope === 'selection' && !item.resolved
        const translationLanguages = (desktopDocument || desktopRail) ? this.commentProvider?.()?.translationLanguages : undefined
        const feishu = this.$refs?.root?.dataset?.themePreset === 'feishu'
        const railTranslateChinese = desktopRail && translationLanguages?.includes('zh-CN') !== false &&
          (!feishu || translationLanguages?.includes('en') === false)
        const menus = desktopDocument ? [
          { id: 'edit', label: '编辑' },
          ...(!feishu ? [{ id: 'copy-link', label: '复制链接' }] : []),
          { id: 'translate', label: '翻译为英语', submenu: true },
          { id: 'delete', label: '删除' },
          { id: 'report', label: '举报' },
          ...(this.commentMenuItems || []).filter(menu => menu.id === 'generate-ai-reply'),
        ] : this.commentMenuItems || []
        return {
          mobileMenu: !!this._mobileEditorMedia?.matches,
          menuScope,
          quickReactions: menuScope ? ['\u{1F44D}', '\u2764\uFE0F', '\u{1F604}', '\u{1F44F}', '\u{1F389}', '\u{1F440}'].map(findEmojiByGlyph).filter(Boolean).map(emoji => ({
            emoji: emoji.glyph, label: emoji.label,
            active: reactionIsMine(reply.reactions?.find(reaction => normalizeEmojiGlyph(reaction.emoji) === normalizeEmojiGlyph(emoji.glyph)), this.commentAuthor),
          })) : [],
          id: reply.id,
          controls: desktopDocument ? DESKTOP_DOCUMENT_CONTROLS
            .filter(control => control.id !== 'resolve' || item.replies[0]?.id === reply.id)
            .map(control => ({ ...control, iconSize: 14, disabled: reply.tombstone || (control.id === 'resolve' && !this.commentAllowed('resolve', item.id)) })) : null,
          tombstone: reply.tombstone === true,
          canReact: this.commentAllowed('react', item.id, reply.id),
          reactionDisabledReason: this.commentAllowed('react', item.id, reply.id) ? '' : '当前无表情回复权限或评论服务不可用',
          canReply: this.commentAllowed('reply', item.id),
          name: this.commentAuthorName(reply.author),
          time: this.commentTimeAt(reply.createdAt, desktopRail),
          body: reply.content,
          // 与基线一致：译文只替换展示，原文仍留在 provider 记录里；来源一改即回落。
          translation: inlineTranslation ? { source: reply.content, content: translated.translatedText }
            : this.commentTranslations?.[`${item.id}:${reply.id}`] || null,
          richSegments: !reply.tombstone && reply.richContent ? commentRichContentSegments(reply.richContent) : null,
          segments: reply.tombstone ? [{ text: '评论已删除' }] : commentMentionSegments(reply.content || '', reply.mentions || [], reply.references || []).map(segment => ({
            ...segment,
            ...(segment.principalId ? { isSelf: segment.principalId === this.commentAuthor?.id } : {}),
          })),
          edited: reply.editedAt != null,
          reactions: commentReactionRows(this, item, reply),
          editing: !!this.commentEditingReply && this.commentEditingReply.threadId === item.id && this.commentEditingReply.replyId === reply.id,
          attachments: reply.tombstone || !this.commentCan('canView') ? [] : (reply.attachments || []).map(asset => {
            const privateAsset = this.commentProvider?.()?.privateAttachments === true
            const imageKey = privateAsset ? this.commentImageKey(item, reply, asset) : ''
            const reason = imageKey && this.commentImageErrors?.[imageKey]
            return { attchId: asset.attchId, name: asset.name || asset.fileName || '评论图片',
              url: privateAsset ? this.commentImageUrl(item, reply, asset) : asset.url || '',
              imageKey, blocked: asset.blocked === true, blockedReason: asset.blockedReason || '', retryable: Boolean(reason) }
          }),
          menuOpen: this.commentMenuThreadId === item.id && this.commentMenuCommentId === reply.id,
          menus: this._mobileEditorMedia?.matches ? this.mobileCommentMenuItems(item, reply, menuScope) : menus.map((menu) => {
            // 置灰有两层：作用域能力（`commentMenuDisabled`）与**这一条**回复的具体原因
            // （`commentMenuDisabledReason`：举报自己、翻译服务未接通…）。只取前者的话，
            // 后者只能挂在 title 上 —— 菜单看着可点，`runCommentMenuItem` 却在点下去之后
            // 才拦下来，等于把「为什么不能点」放在动作之后说。
            const reason = menu.id === 'copy-link' && this.commentRemote && typeof this.commentProvider?.()?.getLink !== 'function'
              ? '当前评论服务未提供规范评论链接' : this.commentMenuDisabledReason?.(menu, reply) || ''
            return {
              id: menu.id,
              label: desktopRail && menu.id === 'translate' ? (railTranslateChinese ? '翻译为简体中文' : '翻译为英语') : menu.label,
              submenu: !!menu.submenu,
              languageMenu: (desktopDocument || desktopRail) && menu.id === 'translate',
              translationLanguages: menu.id === 'translate' ? translationLanguages : undefined,
              translationDefault: railTranslateChinese && menu.id === 'translate' ? 'zh-CN' : undefined,
              visible: this.commentMenuVisible(menu, reply, item.id),
              disabled: reason !== '' || this.commentMenuDisabled?.(menu, reply) === true,
              reason,
            }
          }),
        }
}

/** Shared model constants and host capability helpers keep their original identity. */
export function createPanelPresentation(dependencies) {
  const { commentModel, supportsDocumentAction, formatDocumentCommentTime, openCommentDocumentTarget } = dependencies
  const { COMMENT_HEIGHTS, COMMENT_CONTROLS, COMMENT_PRIVATE_SWITCH, COMMENT_REPLY_CONTROLS, COMMENT_REPLY_CONTROL_IDS, COMMENT_REPLY_MENU_ITEMS } = commentModel

  /** 举报是否接通：基线走 `provider.reportReply`，本地宿主也可能只给文档动作。两路任一存在即算可用。 */
  const reportServiceAvailable = ed => supportsDocumentAction(ed, 'report-comment') || typeof ed.commentProvider?.()?.reportReply === 'function'

  const commentPanelComputed = {
  historicalOnly() { return !this.documentOnly && this.ed.commentHistorical === true },
  commentPanelTitle() {
        return '评论'
      },
  commentPrivateTitle() {
        return COMMENT_PRIVATE_SWITCH.title
      },
  commentPrivateHint() {
        return COMMENT_PRIVATE_SWITCH.hint
      },
  commentControls() {
        const desktopRail = this.ed.compactHeader && !this.ed._mobileEditorMedia?.matches && !this.ed._imageCommentScope
        // 当前飞书头部只有四颗按钮（下一条 / 上一条 / 复制锚点 / 解决）+ 一条分隔；
        // `more` 仍是模型里的一格，但头部不再渲染，线程级操作留在回复行菜单里。
        return COMMENT_CONTROLS.filter(item => item.id !== 'more' && (!this.historicalOnly || item.id === 'copyAnchor')).map((item) => ({
          id: item.id,
          label: COMMENT_CONTROL_LABELS[item.id] || item.id,
          hint: desktopRail ? COMMENT_CONTROL_HINTS[item.id] : '',
          split: item.tone === 'split',
          icon: (desktopRail ? SIDEBAR_COMMENT_ICONS : COMMENT_CONTROL_ICONS)[item.id] || '',
          iconSize: item.iconSize,
          tone: item.tone,
        }))
      },
  commentReplyControls() {
        if (this.documentOnly) return [{ id: 'thumb', label: '点赞' }, { id: 'document-reply', label: '回复' }, { id: 'resolve', label: '解决评论' }, { id: 'more', label: '更多' }].map((item, index) => ({ ...item, graphic: DOCUMENT_COMMENT_ICONS[index], iconSize: 14 }))
        const icons = this.ed.compactHeader && !this.ed._mobileEditorMedia?.matches && !this.ed._imageCommentScope
          ? { emoji: 'comment-reaction-filled', quote: 'comment-quote-filled', more: 'menu-more' } : COMMENT_REPLY_ICONS
        return COMMENT_REPLY_CONTROL_IDS.map((id) => ({
          id,
          label: COMMENT_REPLY_CONTROL_LABELS[id] || id,
          icon: icons[id] || '',
          iconSize: COMMENT_REPLY_CONTROLS.size,
        }))
      },
  commentMenuItems() {
        const items = COMMENT_REPLY_MENU_ITEMS.map((item) => ({ id: item.id,
          label: this.ed.commentRemote && item.id === 'translate' ? '翻译' : item.label,
          submenu: Boolean(item.submenu) && !(this.ed.commentRemote && item.id === 'translate') }))
        if (this.ed.notifyAiReplyAvailable) items.push({ id: 'generate-ai-reply', label: '用 AI 生成回复' })
        return items
      }
  }

  const commentParticipantActions = {
      openCommentParticipants(threadId) {
        if (!this.commentAllowed('participants', threadId)) return null
        this.resetCommentParticipants()
        const thread = this.commentThreads.find(item => item.id === threadId)
        this.commentParticipantThread = threadId; this.commentParticipantRevision = thread.threadRevision
        const authors = [thread.author, ...thread.replies.map(reply => reply.author)].filter(Boolean)
        this.commentParticipantSelection = thread.participants.map(principalId => ({ principalId, displayName: authors.find(author => author.id === principalId)?.name || principalId }))
        this.$nextTick?.(() => this.$el?.querySelector('.lark-doc-comment-member-picker input')?.focus())
        return commentParticipantActions.searchCommentParticipants.call(this)
      },
      setCommentParticipantQuery(value) {
        this.commentParticipantQuery = value; this.commentParticipantCandidates = []; this.commentParticipantIndex = -1
        this._commentParticipantRead = null; this.commentParticipantBusy = false; clearTimeout(this._commentParticipantTimer)
        this._commentParticipantTimer = setTimeout(() => { void commentParticipantActions.searchCommentParticipants.call(this) }, 200)
      },
      async searchCommentParticipants() {
        clearTimeout(this._commentParticipantTimer)
        const threadId = this.commentParticipantThread, session = this.session, query = this.commentParticipantQuery.trim()
        if (!threadId || !this.commentAllowed('participants', threadId) || typeof session?.resolveMentions !== 'function') return null
        const current = this.commentOperationCurrent(), authorizationGeneration = session._authorizationGeneration, revision = this.commentParticipantRevision
        const token = {}; this._commentParticipantRead = token; this.commentParticipantBusy = true; this.commentParticipantError = ''
        const owns = () => current() && token === this._commentParticipantRead && threadId === this.commentMoreThreadId && threadId === this.commentParticipantThread &&
          session === this.session && authorizationGeneration === session._authorizationGeneration && this.commentAllowed('participants', threadId) && query === this.commentParticipantQuery.trim() && this.commentThreads.find(item => item.id === threadId)?.threadRevision === revision
        try {
          const result = await session.resolveMentions({ query })
          if (!owns()) return null
          if (result.status !== 'resolved') { this.commentParticipantError = '人员目录暂不可用，请重试。'; return null }
          this.commentParticipantSelection = this.commentParticipantSelection.map(item => result.candidates.find(candidate => candidate.principalId === item.principalId) || item)
          this.commentParticipantCandidates = result.candidates.filter(item => !this.commentParticipantSelection.some(selected => selected.principalId === item.principalId))
          this.commentParticipantIndex = this.commentParticipantCandidates.length ? 0 : -1
        } catch { if (owns()) this.commentParticipantError = '人员搜索未完成，请重试。' }
        finally { if (token === this._commentParticipantRead) this.commentParticipantBusy = false }
      },
      selectCommentParticipant(candidate) {
        if (!this.commentAllowed('participants', this.commentParticipantThread) || !this.commentParticipantCandidates.some(item => item.principalId === candidate.principalId)) return
        if (!this.commentParticipantSelection.some(item => item.principalId === candidate.principalId)) this.commentParticipantSelection = [...this.commentParticipantSelection, candidate]
        this.commentParticipantCandidates = this.commentParticipantCandidates.filter(item => item.principalId !== candidate.principalId)
        this.commentParticipantIndex = this.commentParticipantCandidates.length ? 0 : -1
      },
      removeCommentParticipant(principalId) {
        if (this.commentAllowed('participants', this.commentParticipantThread)) this.commentParticipantSelection = this.commentParticipantSelection.filter(item => item.principalId !== principalId)
      },
      commentParticipantKeydown(event) {
        const list = this.commentParticipantCandidates
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.resetCommentParticipants(); return }
        if (event.key === 'Enter') { event.preventDefault(); if (list[this.commentParticipantIndex]) commentParticipantActions.selectCommentParticipant.call(this, list[this.commentParticipantIndex]); else void commentParticipantActions.searchCommentParticipants.call(this); return }
        if (['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); this.commentParticipantIndex = list.length ? (this.commentParticipantIndex + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length : -1 }
      },
      async saveCommentParticipants(threadId) {
        if (threadId !== this.commentParticipantThread || !this.commentAllowed('participants', threadId)) return null
        const thread = this.commentThreads.find(item => item.id === threadId)
        if (thread.threadRevision !== this.commentParticipantRevision) { this.commentParticipantError = '评论已更新，请重新加载参与者后再保存。'; return null }
        const current = this.commentOperationCurrent(), token = this._commentParticipantRead
        const result = await this.setCommentParticipants(threadId, this.commentParticipantSelection.map(item => item.principalId), this.commentParticipantRevision)
        if (result && current() && token === this._commentParticipantRead) this.resetCommentParticipants()
        return result
      },
  }

  const commentPanelMethods = {
  commentMentionSegments,
  onCommentDocumentReferenceClick(event, threadId, replyId, reference) {
        if (!reference.docId) return false
        event.preventDefault(); event.stopPropagation()
        return this.ed.openCommentDocumentReference(threadId, replyId, reference)
      },
  openCommentDocumentReference(threadId, replyId, reference) {
        const thread = this.ed.commentThreads.find(item => item.id === threadId && !item.tombstone), reply = thread?.replies.find(item => item.id === replyId && !item.tombstone)
        if (!reply || !commentMentionSegments(reply.content, reply.mentions, reply.references).some(item => item.docId === reference.docId && item.from === reference.from && item.to === reference.to && item.text === reference.text)) return false
        return openCommentDocumentTarget(this.ed, reference.docId)
      },
  documentCommentTime(at) {
        return formatDocumentCommentTime(at, this.documentCommentNow)
      },
  onDocumentEditInput(draft) {
        if (draft.draftOwner && draft.draftOwner === this.ed.commentEditingReply) this.ed.setCommentEditContent(draft.content, draft.mentions, draft.references)
      },
  onDocumentEditKeydown(event) {
        if (event.key === 'Enter' && !event.defaultPrevented && !event.isComposing && event.keyCode !== 229 && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
          event.preventDefault(); void this.ed.saveEditedComment()
        }
      },
    ...Object.fromEntries(Object.entries(commentParticipantActions).map(([name, action]) => [name, function (...args) { return action.apply(this.ed, args) }])),
    commentStateText(item) { return [item.anchorStatus === 'orphaned' ? (this.ed.commentHistorical && item.anchorReason === 'missing-block' ? '原文已被删除' : '原引用已删除或无法定位') : '', item.resolved ? '已解决，可重开' : '', item.visibility === 'private' ? '私密' : ''].filter(Boolean).join(' · ') },
    submitCommentTranslation() { return commentTranslationActions.submitCommentTranslation.call(this.ed) },
    queryPendingCommentTranslation() { return commentTranslationActions.queryPendingCommentTranslation.call(this.ed) },
    commentTranslationMessage(...args) { return commentTranslationActions.commentTranslationMessage.call(this.ed, ...args) },
    uploadCommentImageFiles(scope, event) { return uploadImages.call(this.ed, scope, event) },
    addCommentAttachments(scope, files) { return addAttachments.call(this.ed, scope, files) },
    retryCommentAttachment(scope, id) { return retryAttachment.call(this.ed, scope, id) },
    previewCommentAttachment(threadId, replyId, index) { return previewAttachment.call(this.ed, threadId, replyId, index) },
    closeCommentAttachmentViewer() { return closeAttachmentViewer.call(this.ed) },
    queryPendingCommentImage() { return queryImage.call(this.ed) },
  commentReactionLabel(emoji) {
    if (isCommentThumbsUp(emoji)) return '赞'
    if (emoji === 'applaud_v2') return '鼓掌'
    return this.ed.commentReactionCatalog?.items.find(item => item.id === emoji)?.name || findEmojiByGlyph(emoji)?.label || emoji
  },
  async setCommentReaction(threadId, replyId, emoji, active) {
        if (!this.ed.commentAllowed('react', threadId, replyId)) return null
        const thread = this.ed.commentThreads.find(item => item.id === threadId)
        this.ed.closeCommentReaction()
        const generation = this.ed.commentIdentityGeneration
        const glyph = normalizeEmojiGlyph(emoji)
        const result = await this.ed.runCommentWrite('react', { threadId, replyId, emoji: glyph, active,
          ...(this.ed.commentRemote ? {} : { author: this.ed.commentAuthor }),
          expectedRevision: thread.threadRevision }, 'reactToComment')
        // 保留写入的原生字形，重新点击时才能撤销同一条移动快捷回应。
        if (result && active && isReactionEmoji(glyph) && generation === this.ed.commentIdentityGeneration && !this.ed._isDestroyed) {
          this.ed.commentReactionRecent = [glyph, ...(this.ed.commentReactionRecent || []).filter(key => key !== glyph)].slice(0, 7)
        }
        return result
      },
  chooseCommentReaction(emoji) {
        const context = this.ed.commentReactionContext
        if (!context) return
        const reply = this.ed.commentThreads.find(item => item.id === context.threadId)?.replies.find(item => item.id === context.replyId)
        const mine = reactionIsMine(reply?.reactions?.find(item => normalizeEmojiGlyph(item.emoji) === normalizeEmojiGlyph(emoji)), this.ed.commentAuthor)
        return this.ed.setCommentReaction(context.threadId, context.replyId, emoji, !mine)
      },
  quickCommentReaction(threadId, replyId) {
        const reply = this.ed.commentThreads.find(item => item.id === threadId)?.replies.find(item => item.id === replyId)
        const mine = reactionIsMine(reply?.reactions?.find(item => normalizeEmojiGlyph(item.emoji) === 'thumbsup_v2'), this.ed.commentAuthor)
        return this.ed.setCommentReaction(threadId, replyId, 'thumbsup_v2', !mine)
      },
  mobileCommentMenuItems(thread, reply, scope) {
        const actions = thread.documentOnly || thread.scope === 'document' ? [
          ...MOBILE_COMMENT_ACTIONS.slice(0, 2),
          { id: 'resolve', label: thread.resolved ? '重开评论' : '解决并隐藏', icon: 'rev-accept' },
          MOBILE_COMMENT_ACTIONS[2], { id: 'forward', label: '转发', icon: 'share-link' },
          { id: 'copy-link', label: '复制链接', icon: 'link' }, ...MOBILE_COMMENT_ACTIONS.slice(3),
        ] : MOBILE_COMMENT_ACTIONS
        const ed = this.ed
        const ai = ed.canRequestCommentAiReply?.(thread.id, reply.id) ? [{ id: 'generate-ai-reply', label: '用 AI 生成回复', icon: 'sparkle' }] : []
        return [...actions, ...ai].map(action => {
          let reason = !scope?.current() ? '当前无权访问评论或评论已不可用' : ''
          if (!reason && action.id === 'reply' && !ed.commentAllowed(thread.scope === 'document' ? 'create' : 'reply', thread.id)) reason = '当前无回复权限'
          if (!reason && action.id === 'copy' && !scope.text.trim()) reason = '评论没有可复制的文字内容'
          if (!reason && action.id === 'edit' && (!ed.commentAllowed('edit', thread.id, reply.id) || !ed.commentMenuVisible(action, reply, thread.id))) reason = '当前无编辑权限'
          if (!reason && action.id === 'delete' && !ed.commentAllowed('remove', thread.id, reply.id)) reason = '当前无删除权限'
          if (!reason && action.id === 'resolve' && thread.resolved) reason = '请在桌面端或网页版恢复已解决的评论'
          if (!reason && action.id === 'resolve' && !ed.commentAllowed('resolve', thread.id)) reason = '当前无解决评论权限'
          if (!reason && action.id === 'forward') reason = '评论转发服务未接入'
          if (!reason && action.id === 'copy-link' && (ed.commentProvider()?.isRemote !== true || typeof ed.commentProvider()?.getLink !== 'function')) reason = '当前评论服务未提供规范评论链接'
          if (!reason && ['translate', 'report'].includes(action.id)) reason = ed.commentMenuDisabledReason(action, reply)
          return { ...action, mobile: true, visible: true, disabled: !!reason, reason }
        })
      },
  runMobileCommentMenuItem(id, threadId, replyId, scope) {
        const ed = this.ed
        if (!scope?.current()) return false
        const thread = ed.commentThreads.find(item => item.id === threadId), reply = thread?.replies.find(item => item.id === replyId)
        const action = ed.mobileCommentMenuItems(thread, reply, scope).find(item => item.id === id)
        if (!action || action.disabled) return false
        if (id === 'copy') return ed.copyMobileCommentText(scope)
        if (id === 'copy-link') { ed.closeCommentMenus(); return ed.copyRemoteCommentLink(threadId, scope.current) }
        if (id === 'reply') {
          const ownerDocument = ed.$el.ownerDocument, focused = ownerDocument.activeElement
          if (thread.scope === 'document') {
            if (!ed.beginDocumentCommentReply(threadId, replyId)) return false
            ed.commentMobileScope = 'document'; ed.commentHistorical = false
          } else ed.activateComment(threadId)
          ed.closeCommentMenus(); ed.refreshPanels?.()
          ed.$nextTick?.(() => {
            if (!scope.current() || !ed.commentAllowed(thread.scope === 'document' ? 'create' : 'reply', threadId)
              || (ownerDocument.activeElement !== focused && ownerDocument.activeElement !== ownerDocument.body)) return
            const input = thread.scope === 'document' ? ed.$el.querySelector('.lark-doc-document-composer-input')
              : [...ed.$el.querySelectorAll('[data-comment-thread]')].find(node => node.dataset.commentThread === threadId)?.querySelector('[aria-label="回复"]')
            if (input?.isConnected) input.focus()
          })
          return true
        }
        if (id === 'resolve') { ed.closeCommentMenus(); return ed.runCommentControl('resolve', threadId) }
        // Mobile deletion is only reachable through the guarded confirmation below.
        if (id === 'delete') return false
        return ed.runCommentMenuItem(id, threadId, replyId)
      },
  async copyMobileCommentText(scope) {
        const ed = this.ed
        if (!scope?.current() || !scope.text.trim()) return false
        try {
          const clipboard = ed.$el?.ownerDocument.defaultView?.navigator.clipboard
          if (typeof clipboard?.writeText !== 'function') throw new Error('COMMENT_CLIPBOARD_UNAVAILABLE')
          // Keep this first call on the trusted click stack, before any await.
          const pending = clipboard.writeText(scope.text)
          ed.closeCommentMenus()
          await pending
          if (!scope.current()) return false
          ed.setCommentMessage('评论内容已复制。')
          return true
        } catch {
          if (scope.current()) ed.setCommentMessage('复制未完成，请重试或检查剪贴板权限。')
          return false
        }
      },
  requestMobileCommentDelete(threadId, replyId, scope) {
        const ed = this.ed
        if (!scope?.current() || !ed.commentAllowed('remove', threadId, replyId)) return null
        let used = false
        const current = () => !used && scope.current() && ed.commentAllowed('remove', threadId, replyId)
        return { current, confirm() {
          if (!current()) return false
          used = true
          return ed.deleteCommentReply(threadId, replyId)
        } }
      },
  requestMobileCommentResolve(threadId) {
        const ed = this.ed, session = ed.session, provider = ed.commentProvider(), authorization = session?._authorizationGeneration
        const thread = ed.commentThreads.find(item => item.id === threadId), owns = ed.commentOperationCurrent()
        if (!thread || thread.scope === 'document' || thread.resolved || thread.tombstone) return null
        const revision = thread.threadRevision
        let used = false
        const current = () => {
          if (used || !ed._mobileEditorMedia?.matches || !owns() || provider !== ed.commentProvider() ||
            authorization !== session?._authorizationGeneration || !ed.commentCan('canView') || !ed.commentAllowed('resolve', threadId)) return false
          const live = ed.commentThreads.find(item => item.id === threadId)
          return !!live && !live.resolved && !live.tombstone && live.threadRevision === revision
        }
        return { current, confirm() {
          if (!current()) return false
          used = true
          return ed.resolveComment(threadId)
        } }
      },
  commentMenuVisible(item, reply, threadId) {
        if (item.id === 'generate-ai-reply') return this.ed.canRequestCommentAiReply?.(threadId, reply?.id) === true
        const provider = this.ed.commentProvider()
        if (provider && provider.isRemote && item.id === 'translate') return this.ed.commentCan('canView') && !reply.tombstone
        if (provider && provider.isRemote && ['edit', 'delete'].includes(item.id)) return this.ed.commentAllowed(item.id === 'edit' ? 'edit' : 'remove', threadId, reply.id)
        const meta = COMMENT_REPLY_MENU_ITEMS.find((entry) => entry.id === item.id)
        if (!meta) return true
        const owner = reply && reply.author ? reply.author.id : ''
        const mine = Boolean(owner) && owner === this.ed.commentAuthor.id
        if (meta.ownOnly) return mine
        if (meta.othersOnly) return Boolean(owner) && !mine
        return true
      },
  commentControlDisabled(id, threadId) {
        if (id === 'go-next' || id === 'go-previous') {
          const list = this.ed.commentNavigationThreads()
          const index = list.findIndex((item) => item.id === threadId)
          if (index === -1) return true
          return id === 'go-next' ? index >= list.length - 1 : index <= 0
        }
        if (id === 'resolve' || id === 'reopen') {
          const thread = (this.ed.commentThreads || []).find(item => item.id === threadId)
          if (thread?.resolved && this.ed._mobileEditorMedia?.matches) return true
          return !this.ed.commentAllowed(thread && thread.resolved ? 'reopen' : id, threadId)
        }
        return false
      }
  ,
  runCommentReplyControl(id, threadId, commentId, event) {
        if (this.documentOnly) {
          event?.stopPropagation?.()
          const thread = this.ed.commentThreads.find(item => item.id === threadId), reply = thread?.replies.find(item => item.id === commentId)
          if (!thread || !reply || this.ed.documentControlDisabled(id, thread, reply)) return
          if (id === 'thumb') return this.ed.setCommentReaction(threadId, commentId, '👍', !reply.reactions?.some(item => normalizeEmojiGlyph(item.emoji) === '👍' && reactionIsMine(item, this.ed.commentAuthor)))
          if (id === 'document-reply') return this.ed.beginDocumentCommentReply(threadId, commentId)
          if (id === 'resolve') return this.ed.runCommentControl('resolve', threadId, event)
        }
        if (id === 'emoji') return this.ed.openCommentReaction(threadId, commentId, event)
        if (id === 'more') return this.ed.toggleCommentReplyMenu(threadId, commentId, event)
        if (id === 'quote' && this.ed.commentAllowed('reply', threadId)) {
          const reply = this.ed.commentThreads.find(item => item.id === threadId)?.replies.find(item => item.id === commentId)
          if (!reply || reply.tombstone) return
          if (this.ed.commentActiveThreadId !== threadId || !this.ed.commentSidebarOpen) this.ed.activateComment(threadId)
          this.ed.quoteCommentReply(threadId, commentId)
          this.ed.$nextTick(() => [...this.ed.$el.querySelectorAll('[data-comment-thread]')].find(node => node.dataset.commentThread === threadId)?.querySelector('[aria-label="回复"]')?.focus())
        }
        return undefined
      },
  documentControlDisabled(id, thread, reply) {
        if (reply.tombstone) return true
        if (id === 'thumb') return !this.ed.commentAllowed('react', thread.id, reply.id)
        if (id === 'document-reply') return !this.ed.commentAllowed('create')
        if (id === 'resolve') return !this.ed.commentAllowed(thread.resolved ? 'reopen' : 'resolve', thread.id)
        return !this.ed.commentCan('canView')
      },
  documentControlLabel(control, thread, reply) {
        if (control.id === 'thumb' && reply.reactions?.some(item => normalizeEmojiGlyph(item.emoji) === '👍' && reactionIsMine(item, this.ed.commentAuthor))) return '取消点赞'
        if (control.id === 'resolve' && thread.resolved) return '重开评论'
        return control.label
      },
  runCommentMenuItem(id, threadId, commentId, language) {
        const reply = this.ed.commentThreads?.find(item => item.id === threadId && !item.tombstone)?.replies.find(item => item.id === commentId)
        if (id === 'copy-link' && (!reply || reply.tombstone || !this.ed.commentCan('canView'))) return false
        const reason = this.ed.commentMenuDisabledReason({ id }, reply)
        if (reason) { this.ed.commentMessage = reason; return false }
        this.ed.closeCommentMenus()
        if (id === 'report') return this.ed.reportCommentReply(threadId, commentId)
        if (id === 'delete') return this.ed.deleteCommentReply(threadId, commentId)
        if (id === 'edit') return this.ed.beginEditComment(threadId, commentId)
        if (id === 'copy-link') return this.ed.copyCommentAnchor(threadId)
        if (id === 'translate') return this.ed.beginCommentTranslation(threadId, commentId, language)
        if (id === 'generate-ai-reply') return this.ed.requestCommentAiReply(threadId, commentId)
        return undefined
      },
  commentMenuDisabledReason(item, reply) {
        if (!['translate', 'report'].includes(item.id)) return ''
        const ed = this.ed
        if (!ed.commentCan('canView')) return '当前无权访问评论'
        if (!reply || reply.tombstone) return '评论已不可用'
        if (item.id === 'translate') {
          const provider = ed.commentProvider()
          // 一次性译文（translateReply）与远端长任务链路（requestTranslation）都算接通。
          const direct = typeof provider?.translateReply === 'function'
          if (!direct && !(provider?.isRemote === true && typeof provider.requestTranslation === 'function')) return '当前评论服务未接通翻译'
          if (ed.commentTranslationBusy) return '翻译请求处理中'
          if (direct) return ''
          if (ed.commentPendingTranslationOperation) return '请先查询原翻译请求'
          if (typeof reply.replyRevision !== 'string') return '评论来源修订不可用'
          return ''
        }
        if (!reply.author?.id) return '无法识别评论作者'
        const provider = ed.commentProvider?.()
        if (supportsDocumentAction(ed, 'report-comment') && provider?.isRemote === true &&
          typeof provider.reportReply !== 'function' && typeof reply.replyRevision !== 'string') return '评论来源修订不可用'
        // 基线的 `COMMENT_REPLY_MENU_ITEMS` 只给 `edit` 挂了 `ownOnly`：自己的评论照样能举报，
        // 这里只按「举报服务是否接通」给原因，不再拦本人。
        return reportServiceAvailable(ed) ? '' : '举报服务未接入'
      },
  /** 菜单项是否置灰：只看本作用域是否具备该能力；逐条回复的具体原因走 `commentMenuDisabledReason`。 */
  commentMenuDisabled(item) {
    const ed = this.ed
    if (item.id === 'report') return !reportServiceAvailable(ed)
    if (item.id === 'translate') {
      const provider = ed.commentProvider()
      return !(typeof provider?.translateReply === 'function' || (provider?.isRemote === true && typeof provider.requestTranslation === 'function'))
    }
    return false
  },
  async reportCommentReply(threadId, replyId) {
        const ed = this.ed, handler = ed.onDocumentAction
        const thread = ed.commentThreads?.find(item => item.id === threadId)
        const reply = thread?.replies.find(item => item.id === replyId)
        if (!ed.commentCan('canView') || !reply || thread.tombstone || reply.tombstone || !reply.author?.id) return false
        // 基线口径：举报先开空白页再换地址，供 `reportReply` 返回到位；没有该能力才退回宿主文档动作。
        const provider = ed.commentProvider?.()
        if (typeof provider?.reportReply === 'function') {
          const tab = (() => { try { return window.open('about:blank', '_blank') } catch { return null } })()
          try {
            if (!tab) throw new Error('举报页面未打开，请允许弹出窗口后重试')
            tab.opener = null
            const result = await provider.reportReply({ documentId: ed.session?.documentId || '', threadId, commentId: replyId,
              author: ed.commentAuthor, replyAuthor: { ...reply.author }, content: reply.content })
            if (!result || typeof result.url !== 'string' || !/^https?:\/\//i.test(result.url)) throw new Error('举报服务未返回有效页面地址')
            if (!createNetworkPolicy(ed.larkDocConfig?.network).allows(result.url)) throw new Error('举报页面被当前网络策略拦截')
            if (tab.closed) throw new Error('举报页面已关闭，请重试')
            tab.location.replace(result.url)
            return true
          } catch (error) {
            if (tab && !tab.closed) tab.close()
            ed.commentMessage = error?.message || '举报页面未打开，请重试'
            return false
          }
        }
        if (!supportsDocumentAction(ed, 'report-comment')) return false
        const current = ed.commentOperationCurrent(), auth = ed.session?._authorizationGeneration
        try {
          const result = await handler(Object.freeze({ action: 'report', target: 'comment', documentId: ed.session?.documentId ?? null,
            actorId: ed.session?.user?.id ?? null, threadId, replyId, ...(reply.replyRevision ? { replyRevision: reply.replyRevision } : {}) }))
          const active = current() && handler === ed.onDocumentAction && auth === ed.session?._authorizationGeneration && ed.commentCan('canView')
          if (result === false && active) ed.commentMessage = '暂时无法打开举报，请稍后重试。'
          return result !== false && active
        } catch {
          if (current() && handler === ed.onDocumentAction && auth === ed.session?._authorizationGeneration && ed.commentCan('canView')) ed.commentMessage = '暂时无法打开举报，请稍后重试。'
          return false
        }
      },
  runCommentControl(id, threadId, event) {
        if (id === 'go-next' || id === 'go-previous') event?.stopPropagation?.()
        if (id === 'go-next') return this.ed.goComment(threadId, 1)
        if (id === 'go-previous') return this.ed.goComment(threadId, -1)
        if (id === 'resolve') {
          const thread = (this.ed.commentThreads || []).find(item => item.id === threadId)
          if (!thread?.resolved) return this.ed.resolveComment(threadId)
          if (this.ed._mobileEditorMedia?.matches) return false
          return this.ed.reopenComment(threadId)
        }
        if (id === 'reopen') return !this.ed._mobileEditorMedia?.matches && this.ed.reopenComment(threadId)
        if (id === 'copyAnchor') return this.ed.copyCommentAnchor(threadId)
        if (id === 'more') return this.ed.toggleCommentMoreMenu(threadId, event)
        return undefined
      },
  copyCommentAnchor(threadId) {
        if (this.ed.commentRemote) return this.ed.copyRemoteCommentLink(threadId)
        const item = (this.ed.commentThreads || []).find((thread) => thread.id === threadId)
        if (!item || typeof window === 'undefined') return false
        const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null
        if (!clipboard || typeof clipboard.writeText !== 'function') return false
        // 与基线一致：本地也复制带锚点的规范链接，而不是引用原文。
        const url = new URL(window.location.href)
        url.searchParams.set('comment_id', item.id)
        url.searchParams.set('comment_type', '0')
        url.searchParams.set('comment_anchor', 'true')
        Promise.resolve(clipboard.writeText(url.href)).then(() => {
          this.ed.showDocumentToast?.('已复制到剪贴板')
        }).catch(() => {})
        return true
      },
  commentTextareaHeight(item) {
        return this.ed.commentHasDraft(item.id) ? COMMENT_HEIGHTS.textareaActive + (this.ed.commentDraftImages(item.id).length ? 88 : 0) : COMMENT_HEIGHTS.textarea
      }
  ,
  chooseCommentImageFile(scope) {
        if (!this.ed.commentCanUploadImage(scope)) return
        const input = [...this.ed.$el.querySelectorAll('input[data-comment-image-scope]')].find(node => node.dataset.commentImageScope === scope)
        if (input) input.click()
      },
  commentAuthorInitial(author) { return (Array.from(this.ed.commentAuthorName(author))[0] || '').toUpperCase() }
  ,
  async copyRemoteCommentLink(threadId, menuCurrent = () => true) {
        const provider = this.ed.commentProvider()
        const generation = this.ed.commentLoadGeneration
        const current = () => menuCurrent() && !this.ed.commentDisposed && generation === this.ed.commentLoadGeneration && provider === this.ed.commentProvider() && this.ed.commentCan('canView')
        try {
            const link = this.ed.session && typeof this.ed.session.getCommentLink === 'function'
              ? await this.ed.session.getCommentLink(threadId) : await provider.getLink(threadId)
            if (!current()) return false
            if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') throw new Error('COMMENT_CLIPBOARD_UNAVAILABLE')
            await navigator.clipboard.writeText(link)
            if (current()) this.ed.showDocumentToast?.('已复制到剪贴板')
            return true
        } catch (error) {
            if (!current()) return false
            await this.ed.clearUnavailableCommentView(error)
            if (current()) this.ed.setCommentMessage(error.code === 'COMMENT_DOCUMENT_URL_REQUIRED' ? '请由宿主配置当前文档的规范链接。' : '评论不可见、无权访问或链接无法复制。')
            return false
        }
      }
  }

  const methods = {
    /** handler 全表（键名与 `src/ui/panels.js` 里的 `call('onXxx')` 一一对应）。 */
    panelsHandlers() {
      return {
        outline: {
          onToggleOpen: () => this.toggleOutlineOpen(),
          onToggle: (pos) => this.toggleOutline(pos),
          onJump: (pos) => this.jumpHeading(pos),
        },
        version: {
          // 唯一关闭出口：`Esc` 在这条线上是「拦冒泡」而不是关闭（SFC 头负结论 1）。
          onClose: () => this.closeVersionPanel(),
          onRestore: () => this.requestVersionRestore(),
          onCancelRestore: () => this.closeVersionRestoreConfirm(),
          onConfirmRestore: () => this.confirmVersionRestore(),
          onPrev: () => this.versionPrev(),
          onNext: () => this.versionNext(),
          onChangePrev: () => this.stepVersionChange(-1),
          onChangeNext: () => this.stepVersionChange(1),
          onToggleShowChanges: () => this.toggleVersionShowChanges(),
          onSelect: (id) => this.selectVersion(id),
          // 面板内不再有「回收站」按钮（飞书把入口放在「已存版本」子菜单），
          // 因此这里不接 `onOpenTrash`；菜单那条走 documentMenuView 直连 openVersionTrash()。
          onCloseTrash: () => this.closeVersionTrash(),
          onRestoreDeleted: (id) => this.restoreDeletedVersion(id),
          onPurgeDeleted: (id) => this.purgeDeletedVersion(id),
        },
        versionToast: {
          // 提示里的「立即查看」：飞书进的是**整页预览态**（正文换成该版本只读正文 + 整条换顶栏），
          // 不是开历史记录面板。只有拿不到版本 id 时才退回开面板。
          onNoticeLink: async () => {
            const id = this.versionNotice?.startsWith('版本已保存') ? this._versionNoticeVersion : null
            const scope = id ? this.versionOperationScope() : null
            this.dismissVersionNotice()
            if (!id) return this.openVersionPanel()
            const entered = await this.enterVersionPreview(id)
            // 拉取期间版本被删或文档被换掉：退回「已存版本」面板，至少让人看见为什么没进去。
            if (!entered && !this.versionPreviewPageId && scope === this.versionOperationScope()) await this.openVersionPanel({ kind: 'saved' })
            return entered
          },
          // 右上角关闭（飞书 `.ud__notice-closable` 的那个 24×24 图标钮）。
          onNoticeClose: () => this.dismissVersionNotice(),
        },
        comment: {
          onActivate: (id) => this.activateComment(id),
          onHoverThread: id => {
            if (this.commentDisposed || this._isBeingDestroyed || this.editor?.isDestroyed) return
            this._commentHoverThread = id
            if (id && !this._commentDecorationKey) this.installCommentDecorations()
            this.refreshCommentDecorations()
          },
          onLocate: id => {
            const thread = this.commentThreads.find(item => item.id === id && item.bound)
            if (thread && this.commentCan('canView')) { this.activateComment(id); this.scrollCommentIntoView(thread.blockId) }
          },
          onControl: (controlId, threadId) => this.runCommentControl(controlId, threadId),
          onReplyControl: (ctlId, threadId, replyId, event) => {
            // The native renderer owns the DOM event. Keep the reaction path
            // direct so the picker is opened on the editor host even when the
            // p6b adapter is evaluating the other panel actions.
            if (ctlId === 'emoji') return this.openCommentReaction(threadId, replyId, event)
            if (ctlId === 'resolve') return this.runCommentControl('resolve', threadId, event)
            if (ctlId === 'document-reply' && this.beginDocumentCommentReply(threadId, replyId, {
              mention: this.compactHeader && !this._mobileEditorMedia?.matches,
            })) {
              const current = this.commentOperationCurrent()
              this.refreshPanels()
              this.$nextTick(() => { if (current() && this.commentCan('canView')) this.$el.querySelector('.lark-doc-document-composer-input')?.focus() })
              return true
            }
            if (ctlId === 'quote' && this.commentThreads.some(thread => thread.id === threadId && thread.scope === 'document')) return this.quoteDocumentComment(threadId, replyId)
            return this.runCommentReplyControl(ctlId, threadId, replyId, event)
          },
          onMenuItem: (menuId, threadId, replyId, language) => this.runCommentMenuItem(menuId, threadId, replyId, language),
          onMobileMenuItem: (menuId, threadId, replyId, scope) => this.runMobileCommentMenuItem(menuId, threadId, replyId, scope),
          onRequestDelete: (threadId, replyId, scope) => this.requestMobileCommentDelete(threadId, replyId, scope),
          onRequestResolve: threadId => this.requestMobileCommentResolve(threadId),
          onDocumentReference: (threadId, replyId, reference, event) => this.openCommentDocumentReference(threadId, replyId, reference, event),
          onReaction: (threadId, replyId, emoji, active) => this.setCommentReaction(threadId, replyId, emoji, active),
          onQuickReaction: (threadId, replyId) => this.quickCommentReaction(threadId, replyId),
          onChooseReaction: emoji => this.chooseCommentReaction(emoji),
          onCloseReaction: restoreFocus => this.closeCommentReaction(restoreFocus),
          onEditDraft: (threadId, replyId, value, event) => {
            const current = this.commentEditingReply
            if (current && current.threadId === threadId && current.replyId === replyId) {
              try { this.setCommentEditContent(value, event?.commentDraft?.mentions || this.commentEditMentions, event?.commentDraft?.references || this.commentEditReferences) }
              catch { this.setCommentEditContent(value) }
              void this.updateDocumentMentionPicker?.(`edit/${threadId}/${replyId}`, value, event?.commentDraft?.caret ?? event?.target?.selectionStart)
            }
          },
          onDocumentMentionKeydown: (scope, key) => this.documentMentionKeydown?.(scope, key),
          onRetryDocumentMention: scope => this.retryCommentMentionPicker?.(scope),
          onChooseDocumentMention: candidate => this.chooseDocumentMention?.(candidate),
          onCancelEdit: () => this.cancelCommentEdit(),
          onSaveEdit: () => this.saveEditedComment(),
          onTranslationLanguage: value => this.setCommentTranslationLanguage(value),
          onCloseTranslation: () => this.closeCommentTranslation(),
          onSubmitTranslation: () => this.submitCommentTranslation(),
          onQueryTranslation: () => this.queryPendingCommentTranslation(),
          onDraft: (threadId, value, event) => {
            this.setCommentDraft(threadId, value, event?.commentDraft?.mentions, event?.commentDraft?.references)
            void this.updateCommentMentionPicker?.(threadId, value, event?.commentDraft?.caret ?? event?.target?.selectionStart)
          },
          onMentionKeydown: (threadId, key) => this.commentMentionKeydown?.(threadId, key),
          onChooseMention: candidate => this.chooseCommentMention?.(candidate),
          onClearDraft: (threadId) => this.clearCommentDraft(threadId),
          onSubmit: (threadId) => this.submitCommentDraft(threadId),
          onTogglePrivate: (threadId) => this.toggleCommentPrivate(threadId),
          onCloseMenus: context => {
            this.closeCommentMenus()
            if (context?.restoreFocus) this.restoreCommentReplyFocus(context.threadId, context.replyId)
          },
          onToggleSidebar: () => {
            if (!this._imageCommentScope && !this.commentSidebarOpen && this.compactHeader && !this._mobileEditorMedia?.matches && !commentLauncher(this).visible) return
            if (this.commentSidebarOpen || (this.commentProvider?.() && this.commentCan?.('canView') === true && this.featureEnabled?.('comments') !== false)) {
              if (this._mobileEditorMedia?.matches && !this.commentSidebarOpen) this.commentActiveThreadId = ''
              this.toggleCommentSidebar()
            }
          },
          onLoadDocumentComments: () => { void this.loadComments().catch(() => {}) },
          onLauncherShown: () => this.onRevisionViewportChange?.(),
          onDocumentLike: () => this.toggleDocumentCommentLike(),
          onBackToTop: () => { const root = this.$refs.root; const win = root?.ownerDocument?.defaultView; (win || root?.querySelector('.lark-doc-main'))?.scrollTo?.({ top: 0, behavior: 'smooth' }) },
          onCloseMobile: () => { this.commentSidebarOpen = false; this.commentMobileOpen = false; this.closeCommentMenus() },
          onToggleHistory: () => this.setCommentHistory(!this.commentHistory),
          onCommentMentionReadChange: (scope, key, checked) => this.setCommentMentionReadChoice(scope, key, checked),
          onComposerDraft: (value, event) => {
            this.setCommentCreateDraft(value, event?.commentDraft?.mentions || [], event?.commentDraft?.references || [])
            void this.updateDocumentMentionPicker?.('selection', value, event?.commentDraft?.caret ?? event?.target?.selectionStart)
          },
          onComposerCancel: options => this.closeCommentComposer(options),
          onComposerPrivate: value => { if (!value || this.commentRemote) this.setCommentCreatePrivate(value) },
          onComposerSubmit: () => this.createCommentFromSelection(this.commentCreateDraft, this.commentCreatePrivate ? 'private' : 'document'),
          onDocumentComposerDraft: (value, event) => {
            try {
              this.setCommentDocumentDraft(value, event?.commentDraft?.mentions || this.commentDocumentMentions, event?.commentDraft?.references || this.commentDocumentReferences)
              void this.updateDocumentMentionPicker?.('document', value, event?.commentDraft?.caret ?? event?.target?.selectionStart)
            }
            catch { this.setCommentDocumentDraft(value, [], []) }
          },
          onDocumentComposerCancel: () => this.cancelDocumentCommentDraft(),
          onDocumentComposerPrivate: value => this.setCommentCreatePrivate(value),
          onDocumentComposerSubmit: () => this.submitDocumentComment(this.commentCreatePrivate ? 'private' : 'document'),
          onChooseImage: (scope) => {
            if (!this.commentCanUploadImage?.(scope)) return
            const input = [...(this.$el?.querySelectorAll?.('input[data-comment-image-scope]') || [])].find(node => node.dataset.commentImageScope === scope)
            input?.click()
          },
          onUploadImage: (scope, event) => this.uploadCommentImageFiles(scope, event),
          onPasteImages: (scope, files) => {
            if (!this.commentCanUploadImage?.(scope)) return false
            void this.addCommentAttachments(scope, files)
            return true
          },
          // 与基线一致：草稿用 onRetryAttachment / onRemoveAttachment，已存附件用 onPreviewAttachment。
          onRetryAttachment: (scope, id) => this.retryCommentAttachment(scope, id),
          onRemoveAttachment: (scope, id) => this.removeCommentDraftImage(scope, id),
          onPreviewAttachment: (threadId, replyId, index) => this.previewCommentAttachment(threadId, replyId, index),
          onVisibleAttachment: key => this.syncCommentImages(key),
          onCloseImage: restoreFocus => this.closeCommentImage(restoreFocus),
          onCancelImageUpload: () => this.cancelCommentImageUpload(),
          onQueryImage: () => this.queryPendingCommentImage(),
          onCloseHistory: () => this.closeCommentHistory(),
          onReloadHistory: () => this.reloadCommentHistory(),
          onDeleteThread: (threadId, revision) => this.deleteCommentThread(threadId, revision),
          onQueryCommentOperation: () => this.queryPendingComment(),
          // 「查看原文」：撤掉译文展示（远端长任务链路有自己的关闭出口）。
          onCancelTranslation: (threadId, replyId) => this.cancelCommentTranslation(threadId, replyId),
          onReferenceVisibility: (visible, skipPrompt) => {
            const ref = referencePanelState(this)
            if (!ref.usable) {
              this.showDocumentToast?.('当前文档未接入引用列表服务，无法切换显示引用列表。', 'info')
              return false
            }
            return saveReferenceVisibility(this, ref, visible, skipPrompt)
          },
          // 引用项：走宿主 open-reference 事件；无宿主监听时给明确提示，不伪造跳转。
          onOpenReference: async item => {
            const { session, onDocumentAction: action } = this
            const documentId = session?.documentId, actorId = session?.user?.id
            if (!documentId || !actorId || session.can?.('canView') === false) return false
            try {
              if (this.$attrs?.onOpenReference || this.$listeners?.openReference) {
                this.$emit('open-reference', item)
                return true
              }
              if (typeof action !== 'function' || !action.supportedActions?.includes('open-reference')) {
                this.showDocumentToast?.('未接入文档服务，无法打开该引用。', 'info')
                return false
              }
              if (await action(Object.freeze({ action: 'open-reference', documentId, actorId, item })) !== false) return true
            } catch { /* 统一提示，避免泄露宿主错误 */ }
            if (this.session === session && session.user?.id === actorId && session.documentId === documentId && session.can?.('canView') !== false) {
              this.showDocumentToast?.('无法打开该引用，请重试。', 'info')
            }
            return false
          },
        },
      }
    },
  buildVersionState() {
        const error = this.versionError || ''
        const total = this.versionTotal
        const loading = !!this.versionLoading
        const selected = this.versionSelected
        const preview = this.versionPreview
        const contextKey = JSON.stringify([this.session?.documentId, this.session?._versioningProviderGeneration, this.session?._authorizationGeneration, this.session?._privateIdentityGeneration])
        const readable = !this.session?.can || this.session.can('canView')
        const current = !preview?.readScope || preview.readScope === contextKey
        const trashAllowed = readable && this.versionCanManageTrash === true
        const diff = this.versionSelectedDiff
        const restoreDisabled = !!this.versionRestoreDisabled || this.session?.can?.('canRestoreVersion') === false
        const prevDisabled = !!this.versionPrevDisabled
        const nextDisabled = !!this.versionNextDisabled
        return {
          open: !!this.versionPanelOpen && readable && current,
          kind: this.versionPanelKind,
          historyWorkspace: this.compactHeader === true && this.versionPanelKind === 'history',
          contextKey,
          previewPolicyKey: JSON.stringify(this.larkDocConfig?.network || {}),
          restoreConfirm: {
            open: !!this.versionRestoreConfirmOpen && readable && current && !restoreDisabled,
            text: this.versionRestoreConfirmText,
            disabled: restoreDisabled,
          },
          trash: {
            open: trashAllowed && !!this.versionTrashOpen,
            busy: !!this.versionTrashBusy,
            canManage: trashAllowed,
            canPurge: typeof this.versionProvider?.purge === 'function',
            reason: this.versionTrashReason,
            items: (trashAllowed ? this.versionDeletedList || [] : []).map(item => ({
              id: item.id,
              name: this.versionItemName(item),
              label: item.label,
              deletedBy: item.deletedBy,
              remainingDays: item.remainingDays,
            })),
          },
          restore: {
            disabled: restoreDisabled,
            // `:title="ed.versionCanRestoreReason"` —— 允许时是空串（属性在、值为空）。
            title: this.versionCanRestoreReason,
            style: this.versionDisabledStyle(restoreDisabled),
          },
          pager: {
            cursor: this.versionCursorLabel,
            prev: { disabled: prevDisabled, style: this.versionDisabledStyle(prevDisabled) },
            next: { disabled: nextDisabled, style: this.versionDisabledStyle(nextDisabled) },
          },
          // 底栏「显示更改」是开关，不是文案（飞书默认开）。
          showChanges: this.versionShowChanges !== false,
          // 左栏三选一：错误 > 空态 > 预览（`v-if` / `v-else-if` / `v-else` 的顺序）。
          view: error ? 'error' : (total ? 'preview' : 'empty'),
          errorText: error,
          emptyText: loading ? '正在载入历史记录…' : '暂无历史版本',
          preview: total ? this.buildVersionPreviewState(selected, preview, diff) : null,
          previewLoading: this.versionPreviewLoading,
          // 右栏时间线：错误时只留一条降级文案（`v-else` 挂在 for 上）。
          timelineError: error,
          days: error ? [] : (this.versionGroups || []).map((group) => ({
            key: group.key,
            label: group.label,
            // 父子折叠（009 C4）：`head` 是父行，`children` 非空才画三角、才可展开。
            groups: (group.groups || []).map((node) => ({
              id: node.id,
              head: this.versionTimelineItem(node.head),
              children: (node.children || []).map((item) => this.versionTimelineItem(item)),
            })),
          })),
        }
      },

  buildVersionPreviewState(selected, preview, diff) {
        const meta = [this.versionItemName(selected), this.versionActorLabel(selected)]
        if (preview) meta.push(`二进制快照 ${preview.byteLength} 字节`)
        if (preview && Number.isInteger(preview.blockCount)) meta.push(`${preview.blockCount} 个块`)
        let row = ''
        if (diff && diff.blockCount) {
          const { prev, next, delta } = diff.blockCount
          row = `块数 ${prev} → ${next} （${delta >= 0 ? '+' : ''}${delta}）`
        }
        return {
          title: (preview && preview.label) || '未命名版本',
          id: preview?.id || '',
          document: preview?.document || null,
          titleKnown: preview?.titleKnown === true,
          historyEvent: preview?.historyEvent,
          coverView: preview?.coverView,
          changes: this.versionChanges || [],
          changeIndex: this.versionChangeIndex || 0,
          changeCursor: this.versionChangeCursor || '编辑记录 0/0',
          changesLoading: !!this.versionChangesLoading,
          changesError: this.versionChangesError || '',
          kind: this.versionKindLabel(selected && selected.kind),
          meta,
          degraded: this.versionPreviewError || '',
          diff: diff ? { row } : null,
          // 有载荷才给文案；空串 = 走「该版本没有可取回的正文」那条兜底。
          payload: preview && preview.hasPayload && !preview.document
            ? `该版本正文为二进制快照（${preview.byteLength} 字节），需由协同运行时解码后才能渲染。`
            : '',
        }
      },

  buildCommentState() {
        const imageScope = this.imageCommentCurrent?.() ? this._imageCommentScope : null
        const inViewer = !!imageScope?.viewer
        const panels = imageScope ? (this.commentPanels || []).filter(item => item.blockId === imageScope.blockId)
          : [...(this.commentPanels || []), ...(this.commentDocumentThreads || []).map(item => ({ ...item, documentOnly: true }))]
        const controls = this.commentControls || []
        const remote = this.commentRemote === true
        const launcher = commentLauncher(this, imageScope)
        const desktopComments = !imageScope && this.compactHeader === true && !this._mobileEditorMedia?.matches
        const sidebarOpen = !!imageScope || (!desktopComments || launcher.available) && (remote || this.compactHeader || this._mobileEditorMedia?.matches
          ? this.commentSidebarOpen === true : panels.length > 0 || this.commentComposerOpen === true)
        const historical = !imageScope && this.commentHistorical === true
        const drawer = !inViewer && this._mobileEditorMedia?.matches && sidebarOpen && this.commentMobileScope === 'selection' && !this.commentComposerOpen && !historical
        const documentInline = !imageScope && !historical && this.featureEnabled?.('comments') !== false && this.commentCan?.('canView') === true && (remote || !!this.commentProvider?.())
        const emptyText = remote && sidebarOpen && !panels.some(item => !desktopComments || !item.documentOnly) && !this.commentComposerOpen
          ? (historical ? '暂无历史评论' : this.commentHistory ? '暂无已解决评论' : '暂无选区评论，选中文字即可发表评论。') : ''
        const reactionPicker = this.commentReactionContext ? {
          open: true,
          documentOnly: panels.some(item => item.id === this.commentReactionContext.threadId && item.documentOnly),
          position: this.commentReactionContext.position || null,
          catalogFailed: this.commentReactionContext.catalogFailed === true,
          catalog: this.commentReactionCatalog || null,
          recent: this.commentReactionRecent || [],
        } : { open: false }
        // 进入“全文评论”侧栏后即显示空态输入框；草稿/回复目标只决定
        // 操作区是否出现，不能把输入入口本身隐藏掉。
        const documentComposerOpen = !imageScope && !historical && (sidebarOpen || documentInline) && !this.commentComposerOpen
        const historyOpen = this.commentHistoryOpen === true && this.commentCanViewHistory?.() === true
        return {
          open: sidebarOpen || historyOpen,
          confirmAnchoredResolution: !!this._mobileEditorMedia?.matches,
          historyOpen,
          historyStatus: historyOpen ? this.commentHistoryStatus : '',
          historyStyle: this.commentHistoryStyle || {},
          historyTrigger: historyOpen ? this._commentHistoryTrigger : null,
          // 已解决与失锚线程进入历史。远端解决操作会更新线程时间。
          historyItems: historyOpen ? (this.commentThreads || []).filter(item => !item.tombstone &&
            (item.resolved === true || (desktopComments && item.anchorStatus === 'orphaned')))
            .sort((left, right) => archiveTime(right) - archiveTime(left)).map(item => ({
            id: item.id,
            group: item.resolved === true ? 'resolved' : 'archived',
            quote: item.quote || this.commentQuoteOf?.(item) || '',
            archived: desktopComments,
            documentOnly: item.scope === 'document',
            orphaned: desktopComments && item.anchorStatus === 'orphaned',
            canReopen: !this.commentHistorical && (!desktopComments || item.anchorStatus !== 'orphaned') && this.commentAllowed('reopen', item.id),
            canDelete: !!this.commentCanDeleteThread?.(item),
            deleteRevision: item.threadRevision,
            deleteBusy: !!this.commentDeleting?.[item.id],
            replies: (item.replies || []).map(reply => commentReplyState.call(this, item, reply)),
          })) : [],
          viewerHost: imageScope?.viewer || null, viewerColumn: imageScope?.column || null,
          viewerCurrent: imageScope ? () => this.imageCommentCurrent(imageScope) : null,
          remote,
          documentInline, desktopComments,
          documentCommentCount: this.commentDocumentCount,
          documentCommentsDeferred: documentInline && this.commentSummary?.some(thread =>
            thread.scope === 'document' && !thread.tombstone && (!(desktopComments || this._mobileEditorMedia?.matches) || !thread.resolved)),
          historical,
          launcher,
          like: { ...(this.commentDocumentLike || {}), available: this.commentProvider?.() && this.commentCan?.('canView') === true
            && this.session?.getProvider?.('authorization')?.isRemote === true && typeof this.session?.getProvider?.('authorization')?.documentInformation === 'function' },
          identityGeneration: this.commentIdentityGeneration || 0,
          reference: referencePanelState(this, imageScope || historical),
          mobileScope: historical || this.commentComposerOpen ? 'selection' : this.commentMobileScope || 'document',
          mobileOpen: remote ? sidebarOpen : this.commentMobileOpen || !!this.commentComposerOpen,
          activeThreadId: this.commentActiveThreadId || '',
          linkTarget: desktopComments && this.commentCan('canView') && this.commentLinkTarget?.id === this.commentActiveThreadId ? this.commentLinkTarget : null,
          sidebarOpen,
          title: imageScope ? '图片评论' : desktopComments ? `${this.commentPanelTitle || '评论'}（${this.commentSelectionCount ?? 0}）`
            : this._mobileEditorMedia?.matches ? `${this.commentPanelTitle || '评论'} (${this.commentSelectionCount ?? 0})` : this.commentPanelTitle,
          controls,
          replyControls: this.commentReplyControls || [],
          moreTitle: this.commentPrivateTitle,
          moreHint: !remote && panels.find(item => item.id === this.commentMoreThreadId)?.scope !== 'document'
            ? '当前服务仅支持全文私有评论。' : this.commentPrivateHint,
          emptyText,
          message: this.commentCan('canView') ? this.commentMessage || '' : '',
          commentQueryAvailable: this.commentCan('canView') && !!this.commentPendingOperation,
          commentQueryBusy: !!this.commentBusy,
          imageViewer: this.commentImageViewer,
          imageStatus: { busy: this.commentImageBusy || this.commentImageCanCancel?.() === true, pending: !!this.commentPendingImage,
            canCancel: this.commentImageCanCancel?.() === true, canQuery: !this.commentImageBusy && this.commentCan('canView') },
          reactionPicker,
          reactionCatalog: this.commentReactionCatalog || null,
          translationRecovery: { pending: !!this.commentPendingTranslationOperation && !panels.some(item => item.id === this.commentTranslationContext?.threadId),
            canQuery: !this.commentTranslationBusy && this.commentCan('canView') },
          documentComposer: {
            open: documentComposerOpen,
            value: this.commentDocumentDraft || '',
            mentions: this.commentDocumentMentions || [],
            mentionRead: this.commentMentionReadOption?.('document', this.commentDocumentMentions, this.commentCreatePrivate === true),
            references: this.commentDocumentReferences || [],
            segments: commentMentionSegments(this.commentDocumentDraft || '', this.commentDocumentMentions || [], this.commentDocumentReferences || []),
            draftImages: this.commentDraftImages('document'),
            hasImages: this.commentDraftImages('document').some(image => image.status === 'ready'),
            canUploadImage: this.commentCanUploadImage?.('document') === true,
            readonly: this.commentDocumentCanSubmit?.() === false || !this.commentAllowed('create'),
            canSubmit: this.commentDocumentCanSubmit?.() !== false && this.commentAllowed('create') && !this.commentHasUnfinishedPrivateImages?.('document'),
            privateOn: this.commentCreatePrivate === true,
            replyTarget: this.commentDocumentReplyTarget,
            mentionPicker: this.commentMentionPicker?.scope === 'document' ? { query: this.commentMentionPicker.query, candidates: this.commentMentionPicker.candidates, index: this.commentMentionPicker.index, status: this.commentMentionPicker.status, operationId: this.commentMentionPicker.operationId } : null,
          },
          composer: {
            open: this.commentComposerOpen === true,
            quote: this.commentComposerContext?.text || '',
            gap: desktopComments ? this.commentComposerGap : 0,
            author: this.commentDraftAuthorName?.() || this.commentAuthorName(this.commentAuthor),
            value: this.commentCreateDraft || '',
            mentions: this.commentCreateMentions,
            references: this.commentCreateReferences,
            mentionRead: this.commentMentionReadOption?.('selection', this.commentCreateMentions, this.commentCreatePrivate === true),
            mentionPicker: this.commentMentionPicker?.scope === 'selection' ? this.commentMentionPicker : null,
            draftImages: this.commentDraftImages('selection'),
            hasImages: this.commentDraftImages('selection').some(image => image.status === 'ready'),
            canUploadImage: this.commentCanUploadImage?.('selection') === true,
            readonly: !this.commentAllowed('create'),
            canSubmit: this.commentAllowed('create') && (remote || !this.commentCreatePrivate) && !this.commentHasUnfinishedPrivateImages?.('selection'),
            privateAvailable: remote,
            privateHint: remote ? '开启后，仅有文档访问权的评论作者、已授权参与者、文档所有者和有文档管理权限的用户可见。'
              : '当前服务仅支持全文私有评论。',
            privateOn: this.commentCreatePrivate === true,
            history: this.commentHistory || historical ? (historical || this.commentHistory ? '返回未解决' : '已解决评论') : '已解决评论',
          },
          items: panels.map((item) => ({
            id: item.id,
            // 一次合成（SFC 是数组合并语义，`applyStyle` 是替换语义）。
            style: {
              ...(item.documentOnly || inViewer ? { position: 'relative', left: 'auto', top: 'auto', height: 'auto', ...(inViewer ? { width: '100%', margin: '0' } : {}) } : this.commentPanelStyle(item)),
              // 编辑态内容比公式高，改成 min-height 让卡片跟着撑开（否则按钮会被顶出卡片）。
              ...(item.documentOnly || inViewer || desktopComments ? {} : (this.commentEditingReply?.threadId === item.id
                ? { minHeight: `${this.commentPanelHeightOf(item)}px` }
                : { height: `${this.commentPanelHeightOf(item)}px` })),
              ...((drawer || desktopComments) && !item.documentOnly ? { marginTop: `${item.gap || 0}px` } : {}),
            },
            documentOnly: item.documentOnly === true,
            quote: item.documentOnly ? '' : this.commentQuoteOf(item),
            // 置灰而不是隐藏：无权限的按钮照挂，加 `is-disabled`。
            disabled: controls
              .filter((control) => !control.split && this.commentControlDisabled(control.id, item.id))
              .map((control) => control.id),
            edit: (() => {
              const value = this.commentEditingReply && this.commentEditingReply.threadId === item.id
                ? this.commentEditingReply : null
              if (!value) return null
              return {
                replyId: value.replyId,
                value: this.commentEditContent || '',
                segments: commentMentionSegments(this.commentEditContent || '', this.commentEditMentions || [], this.commentEditReferences || []),
                mentions: this.commentEditMentions || [],
                mentionRead: this.commentMentionReadOption?.(`edit/${item.id}/${value.replyId}`, this.commentEditMentions, item.visibility === 'private'),
                references: this.commentEditReferences || [],
                draftImages: this.commentDraftImages('edit/' + item.id + '/' + value.replyId),
                attachmentsPending: this.commentHasUnfinishedPrivateImages?.('edit/' + item.id + '/' + value.replyId),
                mentionPicker: this.commentMentionPicker?.scope === `edit/${item.id}/${value.replyId}` ? { query: this.commentMentionPicker.query, candidates: this.commentMentionPicker.candidates, index: this.commentMentionPicker.index, status: this.commentMentionPicker.status, operationId: this.commentMentionPicker.operationId } : null,
                canUploadImage: this.commentCanUploadImage?.('edit/' + item.id + '/' + value.replyId) === true,
                readonly: !this.commentAllowed('edit', item.id, value.replyId),
              }
            })(),
            translation: (() => {
              const context = this.commentTranslationContext && this.commentTranslationContext.threadId === item.id ? this.commentTranslationContext : null
              if (!context) return null
              const state = this.commentTranslationState && this.commentTranslationIsCurrent?.(this.commentTranslationState) ? this.commentTranslationState : null
              if (this.compactHeader && !this._mobileEditorMedia?.matches && item.scope === 'document' &&
                !item.resolved && state?.status === 'ready' && state.translatedText) return null
              return {
                ...context,
                language: this.commentTranslationLanguage || '',
                fixedLanguage: !!this._mobileEditorMedia?.matches,
                busy: this.commentTranslationBusy === true,
                pending: !!this.commentPendingTranslationOperation,
                current: this.commentTranslationIsCurrent?.(context) !== false,
                status: state?.status || '',
                message: state ? this.commentTranslationMessage?.(state) : '',
                translatedText: state?.status === 'ready' ? state.translatedText || '' : '',
              }
            })(),
            replies: (item.replies || []).map((reply) => commentReplyState.call(this, item, reply)),
            textarea: {
              value: this.commentDraftOf(item.id),
              mentions: this.commentDraftMentions?.[item.id] || [],
              mentionRead: this.commentMentionReadOption?.(`reply/${item.id}`, this.commentDraftMentions?.[item.id], item.visibility === 'private'),
              references: this.commentDraftReferences?.[item.id] || [],
              readonly: !this.commentAllowed('reply', item.id),
              height: this.commentTextareaHeight(item),
            },
            draftImages: this.commentDraftImages(item.id),
            hasDraft: this.commentHasDraft(item.id),
            // 与基线一致：有草稿附件但还没全部就绪（上传中/失败）时不允许发送。
            draftReady: this.commentDraftImages(item.id).every(image => image.status === 'ready'),
            mentionPicker: this.commentMentionPicker && !this.commentMentionPicker.scope && this.commentMentionPicker.threadId === item.id ? {
              query: this.commentMentionPicker.query,
              candidates: this.commentMentionPicker.candidates,
              index: this.commentMentionPicker.index,
              status: this.commentMentionPicker.status,
              operationId: this.commentMentionPicker.operationId,
            } : null,
            allowedReply: this.commentAllowed('reply', item.id),
            submitting: this._commentReplySending?.threadId === item.id && this._commentReplySending.current(),
            canUploadImage: this.commentCanUploadImage?.(item.id) !== false,
            moreOpen: this.commentMoreThreadId === item.id,
            privateOn: this.commentPrivate(item.id),
            privateEnabled: remote ? this.commentAllowed('visibility', item.id)
              : item.scope === 'document' && typeof this.commentProvider?.()?.setVisibility === 'function',
          })),
        }
      },
  }
  return { methods, computed: commentPanelComputed, commentPanelMethods, commentParticipantActions }
}
