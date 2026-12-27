import { createMemoryCommentsProvider } from '../src/core/comments/memory-provider.js'

export const notificationDocumentId = 'notification-preview'

const spacer = '<p></p>'.repeat(18)
export const notificationPreviewContent = `<h2>通知定位验收</h2>${spacer}
  <p data-block-id="notify-mention">@alice 请确认本周发布说明。</p>${spacer}
  <p data-block-id="notify-inline">这段需要补充交付日期。</p>${spacer}
  <p data-block-id="notify-suggestion">发布说明：<span data-revision-id="notify-revision" data-revision-kind="insert" data-revision-author="王宁">补充回滚步骤</span>。</p>`

export function createNotificationFixture() {
  const now = Date.now()
  const alice = { id: 'alice', name: 'Alice' }
  const wei = { id: 'wei', name: '陈薇' }, ning = { id: 'ning', name: '王宁' }
  const reply = (id, author, content) => ({ id, author, content, createdAt: now })
  const quote = '这段需要补充交付日期。'
  const inline = { id: 'notify-inline-thread', blockId: 'notify-inline', anchor: { blockId: 'notify-inline', offset: 0, length: quote.length }, quote, author: alice, createdAt: now }
  const comments = createMemoryCommentsProvider({ threads: [
    { ...inline, replies: [reply('notify-original', alice, '实际交付是哪天？'), reply('notify-reply', wei, '建议写明周五交付。'), reply('notify-ai-reply', { id: 'assistant', name: 'AI 助手' }, '可在发布说明中注明时间和负责人。')] },
    { ...inline, id: 'notify-history-thread', resolved: true, replies: [reply('notify-resolved', alice, '已核对验收时间。')] },
    { ...inline, id: 'notify-history-extra', resolved: true, replies: [reply('notify-resolved-extra', ning, '已确认测试负责人。')] },
    { id: 'notify-whole-thread', scope: 'document', author: ning, createdAt: now, replies: [reply('notify-whole-reply', ning, '全文评论：发布前请检查清单。')] },
  ] })

  const examples = [
    { id: 'notify-normal', type: 'reply', actor: wei, quote, body: '建议写明周五交付。', target: { kind: 'comment', threadId: inline.id, replyId: 'notify-reply' } },
    { id: 'notify-folded', type: 'resolved', actor: ning, status: 'resolved', quote, excerpt: '已核对验收时间。', excerptAuthor: alice.name, restCount: 1, target: { kind: 'comment-history', threadId: 'notify-history-thread' } },
    { id: 'notify-reaction', type: 'reaction', actor: wei, quote: '发布前请检查清单。', reactions: [{ glyph: '👍', count: 2 }, { glyph: '🎉' }], target: { kind: 'document-comment', threadId: 'notify-whole-thread', replyId: 'notify-whole-reply' } },
    { id: 'notify-edit', type: 'suggestion', actor: ning, suggestionText: '补充回滚步骤', target: { kind: 'suggestion', revisionId: 'notify-revision' } },
    { id: 'notify-ai', type: 'ai-reply', quote: '实际交付是哪天？', body: '可在发布说明中注明时间和负责人。', target: { kind: 'comment', threadId: inline.id, replyId: 'notify-ai-reply' } },
    { id: 'notify-body', type: 'mention', actor: ning, quote: '@alice 请确认本周发布说明。', target: { kind: 'body', blockId: 'notify-mention' } },
    { id: 'notify-deleted', type: 'reply', actor: wei, title: '陈薇 回复的原评论已删除', status: 'deleted', target: { kind: 'comment', threadId: 'removed' } },
    { id: 'notify-denied', type: 'reply', actor: ning, title: '王宁 回复的原评论已不可查看', status: 'no-permission', target: { kind: 'comment', threadId: 'restricted' } },
    { id: 'notify-ai-expired', type: 'ai-reply', status: 'expired', title: '已经过期的 AI 回复' },
    { id: 'notify-ai-deleted', type: 'ai-reply', status: 'deleted', title: '源评论已删除的 AI 回复' },
  ]
  const read = new Set()
  let muted = false
  const state = () => ({ muted, items: examples.map(({ target, ...item }, index) => ({ ...item, targetKind: target?.kind,
    threadId: target?.threadId, createdAt: now - index * 60000, read: read.has(item.id) })) })
  return {
    comments,
    notifications: {
      list: state, snapshot: state, subscribe: () => () => {},
      markRead: ({ notificationId }) => { read.add(notificationId); return { status: 'committed' } },
      markAllRead: () => { examples.forEach(item => read.add(item.id)); return { status: 'committed' } },
      setMuted: ({ value }) => { muted = value; return { status: 'committed' } },
      openTarget: id => {
        const selected = examples.find(item => item.id === id)?.target
        return selected ? { ...selected, documentId: notificationDocumentId } : null
      },
    },
  }
}
