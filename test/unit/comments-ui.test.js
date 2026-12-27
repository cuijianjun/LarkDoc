// @vitest-environment jsdom
/**
 * P6b-01 评论的**纯 Node 部分** —— requirements/04 §3.1、05 §5.5。
 *
 * 只测不碰 DOM 的三块：
 *   1. `core/blocks/comment.js` —— 收集 / 区间 / 定位 / 高度 / mark 契约；
 *   2. `core/comments/binding.js` —— 块表抽取、协同态探测、重绑（块没了只降级）；
 *   3. `editor/commentsMixin.js` 的导出纯函数 + capability 闸门（用假 `this` 调方法，
 *      不挂 Vue 实例 —— 组件渲染交给浏览器侧用例）。
 *
 * 刻意不测的：面板 DOM、像素、hover 菜单的展开。那部分要靠 jsdom 与真实编辑器，
 * 放进来只会把「逻辑回归」和「视觉回归」搅在一起。
 *
 * 文档对象一律用**最小替身**（只有 `descendants`）：`collectComments` 只承诺读
 * `node.isText / marks / nodeSize / text / pos`，造一个真 ProseMirror 文档要拖进
 * 整张 schema，反而把这条契约测糊了。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LarkDoc } from '../../src/LarkDoc'
import { createDocumentSession } from '../../src/session/DocumentSession'
import { createMemoryCommentsProvider } from '../../src/core/comments/memory-provider'
import { CellSelection } from '@tiptap/pm/tables'
import { applyBlockIdFixes } from '../../src/core/blocks/block-fixes'
import { commentLauncher } from '../../src/components/lark-doc/editor/commentMixinShared'
import {
  COMMENT_CONTROL_IDS,
  COMMENT_HEIGHTS,
  COMMENT_PANEL,
  COMMENT_REPLY_MENU_IDS,
  LarkDocComment,
  collectComments,
  commentAt,
  commentMarkOf,
  commentPanelHeight,
  commentRanges,
  normalizeComment,
  partitionCommentThreads,
  readComment,
} from '../../src/core/blocks/comment'
import {
  bindThreads,
  collabYdocOf,
  documentBlockIds,
  resolveAnchorCodec,
} from '../../src/core/comments/binding'
import { plainAnchorCodec } from '../../src/core/comments/anchor'
import { commentPanelMethods } from '../../src/components/lark-doc/editor/commentPanelView'
import { commentAttachmentNodes } from '../../src/ui/commentAttachments'
import commentsMixin, {
  COMMENT_GATES,
  commentDraftText,
  commentGate,
  commentRelativeTime,
} from '../../src/components/lark-doc/editor/commentsMixin'

it('reserves a private comment thumbnail without printing its filename before decoding', () => {
  const [tile] = commentAttachmentNodes([{ name: 'private-reply-file-name.png', imageKey: 'reply/asset' }], false)
  expect(tile.dataset.commentImageKey).toBe('reply/asset')
  expect(tile.textContent).toBe('')
  expect(tile.getAttribute('aria-busy')).toBe('true')
})

it('quotes into the active side comment without rebuilding its panel', () => {
  const ed = { commentActiveThreadId: 'thread', commentSidebarOpen: true, commentThreads: [{ id: 'thread', replies: [{ id: 'reply' }] }],
    commentAllowed: () => true, activateComment: vi.fn(), quoteCommentReply: vi.fn(), $nextTick: vi.fn() }
  commentPanelMethods.runCommentReplyControl.call({ ed }, 'quote', 'thread', 'reply')
  expect(ed.activateComment).not.toHaveBeenCalled()
  expect(ed.quoteCommentReply).toHaveBeenCalledWith('thread', 'reply')
})

async function withCommentDocument(run, options = {}) {
  const element = document.createElement('div')
  const mountRoot = options.mountRoot || document.body
  mountRoot.appendChild(element)
  const provider = options.provider || createMemoryCommentsProvider()
  const session = createDocumentSession({ documentId: 'comments_lifecycle', user: { id: 'comment-owner', name: '我' }, providers: { comments: provider } })
  const thread = await provider.createThread({ blockId: 'comment_body', author: { id: 'comment-owner', name: '我' }, content: '原评论', quote: '评论原文', anchor: options.anchor || { blockId: 'comment_body', offset: 0, length: 4 } })
  const doc = new LarkDoc({ element, session, storage: 'none', ...options.props, content: options.content || '<p data-block-id="comment_body">评论原文</p>' })
  try {
    const host = doc._handle.nativeHost.host
    await host.loadComments()
    return await run({ doc, host, provider, session, thread, reply: thread.replies[0] })
  } finally { doc.destroy(); element.remove() }
}

// A controlled DTO port exercises the real Session/native UI without pretending
// that memory comments implement the remote assets or translation protocols.
const commentAsset = { assetId: 'asset-comment', fileName: 'comment.png', mimeType: 'image/png', sizeBytes: '3', checksum: `sha256:${'a'.repeat(64)}` }
async function withControlledCommentDocument(run, props = {}, root = document.body) {
  const clone = value => JSON.parse(JSON.stringify(value))
  const author = { id: 'comment-owner', name: '我' }
  const thread = { id: 'thread-controlled', docId: 'comments_lifecycle', tenantId: 'tenant1', scope: 'document', visibility: 'document',
    blockId: null, anchor: null, rawAnchor: null, anchorStatus: 'document', threadRevision: '1', creator: author.id, author,
    createdAt: Date.now(), resolved: false, tombstone: false, participants: [],
    capabilities: { canReply: true, canResolve: true, canReopen: false },
    replies: [{ id: 'reply-controlled', author, content: '原评论', createdAt: Date.now(), replyRevision: '1', tombstone: false,
      capabilities: { canEdit: true, canDelete: true, canReact: true } }] }
  const provider = { isRemote: true, supportsAttachments: true, list: async () => [clone(thread)], createThread: vi.fn(async () => { throw new Error('fixture create unavailable') }),
    resolve: vi.fn(async () => { thread.resolved = true; thread.capabilities = { canReply: false, canResolve: false, canReopen: true }; return clone(thread) }),
    reopen: vi.fn(async () => { thread.resolved = false; thread.capabilities = { canReply: true, canResolve: true, canReopen: false }; return clone(thread) }),
    reply: vi.fn(async input => { thread.replies.push({ ...thread.replies[0], id: 'reply-saved', content: input.content, ...(input.assetIds?.length ? { attachments: [clone(commentAsset)] } : {}) }); return clone(thread) }),
    editReply: vi.fn(async input => { const reply = thread.replies.find(item => item.id === input.replyId); Object.assign(reply, { content: input.content, replyRevision: String(Number(reply.replyRevision) + 1) }); if (input.assetIds) reply.attachments = input.assetIds.map(() => clone(commentAsset)); return clone(thread) }),
    deleteReply: vi.fn(async input => { const reply = thread.replies.find(item => item.id === input.commentId); reply.tombstone = true; reply.content = ''; return clone(thread) }),
    getFollowPreference: async () => ({ following: false, muted: false, preferenceRevision: '1' }),
  }
  const element = document.createElement('div'); root.appendChild(element)
  const session = createDocumentSession({ documentId: 'comments_lifecycle', user: author, comments: provider })
  const doc = new LarkDoc({ element, session, storage: 'none', content: '<p data-block-id="comment_body">评论原文</p>', ...props })
  const createUrl = Object.getOwnPropertyDescriptor(URL, 'createObjectURL'), revokeUrl = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL')
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:comment-image') })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
  try { const host = doc._handle.nativeHost.host; await host.loadComments(); return await run({ doc, host, provider, session, thread, reply: thread.replies[0] }) }
  finally {
    doc.destroy(); element.remove()
    for (const [key, descriptor] of [['createObjectURL', createUrl], ['revokeObjectURL', revokeUrl]]) { if (descriptor) Object.defineProperty(URL, key, descriptor); else delete URL[key] }
  }
}
it('uses a matching host profile for a comment draft without carrying it to a different actor', () => withControlledCommentDocument(({ host }) => {
  expect(host.buildCommentState().composer.author).toBe('Alice QA')
  expect(commentsMixin.methods.commentDraftAuthorName.call({
    session: { user: { id: 'bob' } }, user: { id: 'comment-owner', name: 'Alice QA' },
  })).toBe('bob')
}, { user: { id: 'comment-owner', name: 'Alice QA' } }))
it('rechecks access before sending a selected mention when the first permission read failed', () => withControlledCommentDocument(async ({ host, session, provider }) => {
  provider.mentionReadGrant = true
  const read = vi.fn().mockRejectedValueOnce(new Error('permission lookup failed')).mockResolvedValue({ members: [] })
  const get = session.getProvider.bind(session)
  const can = session.can.bind(session)
  vi.spyOn(session, 'getProvider').mockImplementation(type => type === 'authorization' ? { listMembers: read } : get(type))
  vi.spyOn(session, 'listMembers').mockImplementation(read)
  vi.spyOn(session, 'can').mockImplementation(cap => cap === 'canManagePermission' || can(cap))
  const mentions = [{ principalId: 'bob', from: 0, to: 4 }]
  host.loadCommentMentionReadAccess('selection')
  await vi.waitFor(() => expect(host.commentMentionReadAccess).toBeNull())
  expect(host.commentMentionReadPayload('selection', mentions, false)).toBeNull()
  await vi.waitFor(() => expect(host.commentMentionReadOption('selection', mentions, false)).toMatchObject({ missing: ['bob'], checked: false }))
  expect(host.commentMentionReadPayload('selection', mentions, false)).toEqual({ mentions: [] })
  expect(read).toHaveBeenCalledTimes(2)
}))
it('评论提及授权只在受支持的管理者草稿里出现，且默认不勾选', () => withControlledCommentDocument(async ({ host, session, provider }) => {
  provider.mentionReadGrant = true
  const read = vi.fn(async () => ({ members: [{ principalId: 'reader', scopes: ['document.read'] }] }))
  const get = session.getProvider.bind(session)
  vi.spyOn(session, 'getProvider').mockImplementation(type => type === 'authorization' ? { listMembers: read } : get(type))
  vi.spyOn(session, 'listMembers').mockImplementation(read)
  const can = session.can.bind(session)
  const allowed = vi.spyOn(session, 'can').mockImplementation(cap => cap === 'canManagePermission' || can(cap))
  const mentions = [{ principalId: 'bob', from: 0, to: 4 }, { principalId: 'reader', from: 5, to: 12 }]
  const option = () => host.commentMentionReadOption('document', mentions, false)
  host.loadCommentMentionReadAccess('document')
  await vi.waitFor(() => expect(option()).toMatchObject({ missing: ['bob'], checked: false }))
  expect(host.commentMentionReadPayload('document', mentions, false)).toEqual({ mentions: [mentions[1]] })
  host.setCommentMentionReadChoice('document', option().key, true)
  expect(host.commentMentionReadPayload('document', mentions, false)).toEqual({ mentions, grantMentionRead: ['bob'] })
  expect(host.commentMentionReadOption('document', mentions, true)).toBeNull()
  expect(host.commentMentionReadOption('document', [mentions[1]], false)).toBeNull()
  host.setCommentDocumentDraft('@bob @reader', mentions)
  provider.createThread.mockImplementation(async input => {
    throw Object.assign(new Error('COMMENT_CONTEXT_CHANGED'), {
      operationId: input.operationId, code: 'COMMENT_CONTEXT_CHANGED', status: 'unknown',
    })
  })
  provider.queryOperation = vi.fn(async () => ({ id: 'thread-controlled' }))
  await expect(host.submitDocumentComment('document')).resolves.toEqual({ id: 'thread-controlled' })
  expect(provider.createThread).toHaveBeenCalledTimes(1)
  expect(provider.queryOperation).toHaveBeenCalledWith(provider.createThread.mock.calls[0][0].operationId)
  expect(host.commentDocumentDraft).toBe('')
  allowed.mockImplementation(cap => cap !== 'canManagePermission' && can(cap))
  expect(option()).toBeNull()
}))

it('桌面评论按固定定位视口的右缘停靠，只扣一次滚动条', () => {
  const body = { getBoundingClientRect: () => ({ top: 70, right: 1425, bottom: 1000 }) }
  const root = {
    ownerDocument: { defaultView: { innerWidth: 1440, innerHeight: 800 }, documentElement: { clientWidth: 1425 } },
    getBoundingClientRect: body.getBoundingClientRect,
    querySelector: selector => selector === '.lark-doc-body' ? body : null,
  }
  const editor = { $refs: { root }, compactHeader: true }
  expect(commentLauncher(editor)).toMatchObject({ top: 70, right: 0, railRight: 0 })

  body.getBoundingClientRect = () => ({ top: 90, right: 1100, bottom: 1000 })
  expect(commentLauncher(editor)).toMatchObject({ top: 90, right: 325, railRight: 325 })
})

it('只读文档可从行尾评论入口打开对应段落的未发送草稿', () => withControlledCommentDocument(async ({ doc, host, provider }) => {
  provider.getAnchorCodec = () => ({ ...plainAnchorCodec, encode: anchor => ({ ...anchor, kind: 'y' }) })
  const editor = doc.getEditor()
  host.handleRange = host.rangeAt(1)
  host.blockHandlePosition = { top: 48, left: 0 }
  host.refreshBlockHandle()
  const root = editor.view.dom.closest('.lark-doc')
  const action = root.querySelector('.lark-doc-block-comment-action')
  expect(host.effectiveReadonly).toBe(true)
  expect(action).not.toBeNull()
  expect(root.querySelector('.lark-doc-block-handle')).toBeNull()

  action.click()
  await vi.waitFor(() => expect(host.commentComposerOpen).toBe(true))
  expect(host.commentComposerContext).toMatchObject({ blockId: 'comment_body', text: '评论原文' })
  expect(provider.createThread).not.toHaveBeenCalled()
}, { readonly: true, config: { layout: { compactHeader: true }, features: { comments: true } } }))

it.each(['document', 'closed'])('桌面选区草稿首次聚焦并保留设置菜单回焦（%s）', async (scope) => {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const mountRoot = scope === 'document' ? container : container.attachShadow({ mode: 'closed' })
  try {
    await withCommentDocument(async ({ doc, host, provider }) => {
      const create = vi.spyOn(provider, 'createThread')
      doc.getEditor().commands.setTextSelection({ from: 1, to: 5 })
      expect(host.openSelectionComment()).toBe(true)
      const draft = await vi.waitFor(() => {
        const element = mountRoot.querySelector('.is-desktop-sidebar .lark-doc-comment-composer')
        expect(element).not.toBeNull()
        return element
      })
      const input = draft.querySelector('.lark-doc-comment-input-zone')
      expect(input.getRootNode().activeElement).toBe(input)
      expect(draft.querySelector('.lark-doc-comment-composer-author .lark-doc-comment-avatar').textContent).toBe('我')
      expect(draft.querySelector('input[type="file"]').hidden).toBe(true)
      const actions = draft.querySelector('.lark-doc-comment-edit-actions')
      expect(actions.hidden).toBe(true)
      const more = draft.querySelector('details')
      more.open = true
      const visibility = more.querySelector('[role="switch"]')
      expect(visibility.disabled).toBe(true)
      expect(visibility.getAttribute('aria-description')).toContain('仅支持全文私有评论')
      const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, composed: true })
      input.dispatchEvent(escape)
      expect(escape.defaultPrevented).toBe(true)
      expect(more.open).toBe(false)
      expect(input.getRootNode().activeElement).toBe(input)
      more.open = true
      visibility.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }))
      expect(more.open).toBe(true)
      input.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }))
      expect(more.open).toBe(false)
      host.setCommentCreateDraft('未发送草稿')
      await vi.waitFor(() => expect(actions.hidden).toBe(false))
      draft.querySelector('[aria-label="取消新评论"]').click()
      await vi.waitFor(() => expect(draft.isConnected).toBe(false))
      expect(create).not.toHaveBeenCalled()
    }, { mountRoot, props: { config: { layout: { compactHeader: true } } } })
  } finally { container.remove() }
})

it.each(['document', 'closed'])('桌面侧栏外点击取消激活和空草稿，并保留有内容的草稿（%s）', async (scope) => {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const mountRoot = scope === 'document' ? container : container.attachShadow({ mode: 'closed' })
  try {
    await withCommentDocument(async ({ doc, host, provider, thread }) => {
      const create = vi.spyOn(provider, 'createThread')
      const outside = mountRoot.querySelector('.lark-doc-main')
      const clickOutside = () => outside.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
      const card = () => mountRoot.querySelector('.is-desktop-sidebar .lark-doc-comment-panel')
      const draft = () => mountRoot.querySelector('.is-desktop-sidebar .lark-doc-comment-composer')
      host.activateComment(thread.id)
      await vi.waitFor(() => expect(card()?.classList.contains('is-active')).toBe(true))
      const anchor = outside.appendChild(document.createElement('span'))
      anchor.className = 'lark-doc-comment'
      anchor.dataset.threadId = thread.id
      anchor.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
      expect(host.commentActiveThreadId).toBe(thread.id)
      anchor.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }))
      outside.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true, composed: true }))
      expect(host.commentActiveThreadId).toBe(thread.id)
      anchor.remove()
      clickOutside()
      await vi.waitFor(() => expect(card()?.classList.contains('is-active')).toBe(false))
      expect(host.commentSidebarOpen).toBe(true)

      doc.getEditor().commands.setTextSelection({ from: 1, to: 5 })
      expect(host.openSelectionComment()).toBe(true)
      await vi.waitFor(() => expect(draft()).not.toBeNull())
      draft().querySelector('.lark-doc-comment-input-zone').click()
      expect(host.commentComposerOpen).toBe(true)
      clickOutside()
      await vi.waitFor(() => expect(draft()).toBeNull())
      expect(host.commentSidebarOpen).toBe(true)

      expect(host.openSelectionComment()).toBe(true)
      host.setCommentCreateDraft('保留未发送的草稿')
      await vi.waitFor(() => expect(draft()?.textContent).toContain('保留未发送的草稿'))
      clickOutside()
      expect(host.commentComposerOpen).toBe(true)
      expect(create).not.toHaveBeenCalled()
    }, { mountRoot, props: { config: { layout: { compactHeader: true } } } })
  } finally { container.remove() }
})

it('桌面草稿私有开关同步引用锁并保留未发送内容', () => withControlledCommentDocument(async ({ doc, host, provider }) => {
  provider.getAnchorCodec = () => ({ ...plainAnchorCodec, encode: anchor => ({ ...anchor, kind: 'y' }) })
  doc.getEditor().commands.setTextSelection({ from: 1, to: 5 })
  expect(host.openSelectionComment()).toBe(true)
  host.setCommentCreateDraft('未发送的评论')
  const draft = await vi.waitFor(() => {
    const card = document.querySelector('.is-desktop-sidebar .lark-doc-comment-composer')
    expect(card).not.toBeNull()
    return card
  })
  const more = draft.querySelector('details')
  const input = draft.querySelector('.lark-doc-comment-input-zone')
  const lock = () => draft.querySelector('[role="img"][aria-label="私有评论"]:not([hidden])')
  more.open = true
  const visibility = more.querySelector('[role="switch"]')
  expect(visibility.getAttribute('aria-checked')).toBe('false')
  expect(lock()).toBeNull()
  visibility.click()
  await vi.waitFor(() => {
    expect(visibility.getAttribute('aria-checked')).toBe('true')
    expect(lock()?.nextElementSibling).toBe(draft.querySelector('.lark-doc-comment-quote'))
  })
  visibility.click()
  await vi.waitFor(() => expect(visibility.getAttribute('aria-checked')).toBe('false'))
  expect(lock()).toBeNull()
  expect(more.open).toBe(true)
  expect(document.activeElement).toBe(input)
  expect(input.textContent).toBe('未发送的评论')
  expect(provider.createThread).not.toHaveBeenCalled()
}, { config: { layout: { compactHeader: true } } }))

it('桌面入口只随有效的选区评论显示并在开合间交还焦点', () => withControlledCommentDocument(async ({ doc, host, provider, thread }) => {
  const root = doc.getEditor().view.dom.closest('.lark-doc')
  const findLauncher = () => root.querySelector('[aria-label="展开评论"]')
  await vi.waitFor(() => expect(root.querySelector('.is-desktop-document')).not.toBeNull())
  expect(findLauncher()).toBeNull()

  const anchor = { blockId: 'comment_body', offset: 0, length: 4 }
  const selection = { ...thread, id: 'selection', scope: 'selection', anchorStatus: 'bound', anchor, blockId: anchor.blockId }
  provider.list = async () => [thread, selection]
  await host.loadComments()
  await vi.waitFor(() => expect(findLauncher()).not.toBeNull())
  const launch = findLauncher()
  launch.focus()
  launch.click()
  const collapse = () => root.querySelector('[aria-label="折叠评论"]')
  await vi.waitFor(() => expect(document.activeElement).toBe(collapse()))
  expect(findLauncher()).toBeNull()
  collapse().click()
  await vi.waitFor(() => expect(document.activeElement).toBe(findLauncher()))

  provider.list = async () => [thread, { ...selection, resolved: true }]
  await host.loadComments()
  await vi.waitFor(() => expect(findLauncher()).toBeNull())
  launch.click()
  expect(host.commentSidebarOpen).toBe(false)

  host.commentSummary = [{ ...selection, anchorStatus: 'attached', blockId: 'deleted_block', anchor: { ...anchor, blockId: 'deleted_block' } }]
  host.refreshPanels()
  expect(findLauncher()).toBeNull()

  host.commentSummary = [selection]
  host.commentSidebarOpen = true
  host.commentActiveThreadId = selection.id
  host.toggleCommentSidebar()
  expect(host.commentActiveThreadId).toBe('')
}, { config: { layout: { compactHeader: true } } }))

it('132 评论提及区分成员与未解析名字，不影响邮件或链接', async () => {
  const { renderCommentSegments } = await import('../../src/ui/commentPanelParts')
  const body = document.createElement('div')
  renderCommentSegments(body, [{ text: '@成员', principalId: 'other' }, { text: ' 和 @访客 a@b.com ' },
    { text: '@链接', marks: [{ type: 'link', attrs: { href: 'https://example.org' } }] }])
  expect(body.querySelector('[data-comment-mention="other"]').textContent).toBe('@成员')
  expect(body.querySelector('.lark-doc-comment-mention-text')?.textContent).toBe('@访客')
  expect(body.querySelectorAll('.lark-doc-comment-mention-text')).toHaveLength(1)
  expect(body.textContent).toBe('@成员 和 @访客 a@b.com @链接')
})

it.each([133, 134, 135, 136])('%i 飞书侧评联动、提示、行内动作和菜单', batch => withControlledCommentDocument(async ({ doc, host, provider, thread }) => {
  const anchor = { blockId: 'comment_body', offset: 0, length: 4 }
  Object.assign(thread, { scope: 'selection', anchor, blockId: anchor.blockId, anchorStatus: 'bound', quote: '评论原文' })
  provider.translationLanguages = ['en', 'zh-CN']
  provider.list = async () => [thread, { ...thread, id: 'second' }]
  await host.loadComments()
  const root = doc.getEditor().view.dom.closest('.lark-doc')
  root.dataset.themePreset = 'feishu'
  if (batch === 135) expect(root.querySelector('.lark-doc-comment-launcher')?.textContent).toContain('评论')
  host.toggleCommentSidebar()
  await vi.waitFor(() => expect(root.querySelectorAll('.is-desktop-sidebar [data-comment-thread]')).toHaveLength(2))
  const card = root.querySelector('.is-desktop-sidebar [data-comment-thread]')
  if (batch === 133) {
    const before = doc.getJSON()
    const marks = [...root.querySelectorAll('.lark-doc-comment[data-thread-id]')]
    const mark = marks.find(node => node.dataset.threadId === card.dataset.commentThread)
    expect(marks.map(node => node.dataset.threadId)).toEqual(expect.arrayContaining([thread.id, 'second']))
    expect(mark).toBeTruthy()
    const active = host.commentActiveThreadId
    card.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    host.refreshCommentDecorations()
    await host.$nextTick()
    const activeMarks = root.querySelectorAll('.lark-doc-comment.is-comment-hover')
    expect(activeMarks).toHaveLength(1)
    expect(activeMarks[0].dataset.threadId).toBe(card.dataset.commentThread)
    card.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }))
    expect(root.querySelector('.lark-doc-comment.is-comment-hover')).toBeNull()
    expect(host.commentActiveThreadId).toBe(active)
    expect(doc.getJSON()).toEqual(before)
  } else if (batch === 134) {
    const show = async button => {
      button.getBoundingClientRect = () => ({ left: 800, top: 200, bottom: 222, width: 22, height: 22 })
      button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(400)
      return root.querySelector('[role=tooltip]')?.textContent
    }
    vi.useFakeTimers()
    try {
      expect(await show(card.querySelector('[data-comment-navigation="go-previous"]'))).toBeUndefined()
      expect(await show(card.querySelector('[data-comment-navigation="go-next"]'))).toBe('下一个 (↓)')
      expect(await show(card.querySelector('[data-comment-reply-control="quote"]'))).toBe('回复')
      expect(await show(root.querySelector('[data-comment-thread="second"] [data-comment-navigation="go-previous"]'))).toBe('上一条')
    } finally { vi.useRealTimers() }
  } else if (batch === 135) {
    expect(card.querySelector('.lark-doc-comment-info .lark-doc-comment-reply-controls')).toBeTruthy()
  } else {
    card.querySelector('[data-comment-reply-control="more"]').click()
    await vi.waitFor(() => expect(card.querySelector('.lark-doc-comment-reply-menu')).toBeTruthy())
    expect(card.querySelector('.lark-doc-comment-reply-menu').textContent).toContain('翻译为英语')
  }
}, { config: { layout: { compactHeader: true } }, props: { themePreset: 'feishu' } }))

it('桌面侧评的回复入口选择并聚焦当前线程，切换卡片保留草稿', () => withControlledCommentDocument(async ({ doc, host, provider, thread }) => {
  const anchor = { blockId: 'comment_body', offset: 0, length: 4 }
  const reply = { ...thread.replies[0], author: { id: 'comment-owner', name: '测试作者' },
    createdAt: Date.now() - 4 * 3600000, editedAt: Date.now() }
  const selection = { ...thread, id: 'private-selection', scope: 'selection', visibility: 'private', anchorStatus: 'bound',
    anchor, blockId: anchor.blockId, quote: '评论原文', replies: [reply] }
  provider.list = async () => [selection, { ...selection, id: 'public-selection', visibility: 'document' }]
  await host.loadComments()
  const root = doc.getEditor().view.dom.closest('.lark-doc')
  root.querySelector('[aria-label="展开评论"]').click()
  await vi.waitFor(() => expect(root.querySelectorAll('.is-desktop-sidebar [data-comment-thread]')).toHaveLength(2))
  const sidebar = root.querySelector('.is-desktop-sidebar')
  const card = sidebar.querySelector('[data-comment-thread="private-selection"]')
  const other = sidebar.querySelector('[data-comment-thread="public-selection"]')
  const input = () => card.querySelector('[aria-label="回复"]')
  const clickOutside = () => {
    const bodyEditor = doc.getEditor().view.dom
    bodyEditor.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }))
    bodyEditor.click()
  }
  expect(input()).toBeNull()
  expect(card.querySelector('[aria-label="私有评论"] svg')).not.toBeNull()
  expect(other.querySelector('[aria-label="私有评论"]')).toBeNull()
  expect(card.querySelector('.lark-doc-comment-avatar').textContent).toBe('作者')
  expect(card.querySelector('.lark-doc-comment-info').textContent).toContain('4 小时前（编辑过）')
  expect(card.querySelector('[data-comment-reply-control="emoji"] svg path[fill="currentColor"]')).not.toBeNull()
  expect(card.querySelector('[data-comment-reply-control="quote"] svg path[fill="currentColor"]')?.getAttribute('d')).toMatch(/^M16\.25 19\.511/)
  const body = card.querySelector('.lark-doc-comment-body')
  body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  expect(host.commentActiveThreadId).toBe('')
  const range = document.createRange()
  range.selectNodeContents(body)
  const selected = document.getSelection()
  selected.removeAllRanges()
  selected.addRange(range)
  try {
    expect(selected.isCollapsed).toBe(false)
    expect(body.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))).toBe(true)
    body.click()
    expect(host.commentActiveThreadId).toBe('')
  } finally {
    selected.removeAllRanges()
  }
  const context = new MouseEvent('contextmenu', { button: 2, bubbles: true, cancelable: true })
  body.dispatchEvent(context)
  expect(context.defaultPrevented).toBe(true)
  await vi.waitFor(() => expect(card.classList.contains('is-active')).toBe(true))
  expect(host.commentActiveThreadId).toBe(selection.id)
  clickOutside()
  await vi.waitFor(() => expect(host.commentActiveThreadId).toBe(''))
  body.click()
  await vi.waitFor(() => expect(document.activeElement).toBe(input()))
  expect(input().getAttribute('data-placeholder')).toBe('回复')
  clickOutside()
  await vi.waitFor(() => expect(input()).toBeNull())
  const preview = card.querySelector('[aria-label="回复此评论"]')
  expect(preview?.textContent).toBe('回复…')
  preview.click()
  await vi.waitFor(() => expect(input()).not.toBeNull())
  expect(card.querySelector('[aria-label="回复此评论"]')).toBeNull()
  await vi.waitFor(() => expect(document.activeElement).toBe(input()))
  host.setCommentDraft(selection.id, '未提交草稿')
  const focusedInput = input()
  focusedInput.focus()
  host.commentBusy = true
  await vi.waitFor(() => expect(input()?.getAttribute('aria-readonly')).toBe('true'))
  expect(input()).toBe(focusedInput)
  expect(document.activeElement).toBe(focusedInput)
  host.commentBusy = false
  clickOutside()
  expect(host.commentActiveThreadId).toBe(selection.id)
  await vi.waitFor(() => expect(input()?.textContent || input()?.value).toBe('未提交草稿'))
  expect(input()).toBe(focusedInput)
  other.querySelector('.lark-doc-comment-quote').click()
  await vi.waitFor(() => expect(input()).toBeNull())
  card.querySelector('.lark-doc-comment-quote').click()
  await vi.waitFor(() => expect(input()?.textContent || input()?.value).toBe('未提交草稿'))
  const field = card.querySelector('.lark-doc-comment-reply-field')
  expect(field.contains(input())).toBe(true)
  expect(field.querySelector('[aria-label="插入图片"]')).not.toBeNull()
  card.querySelector('.lark-doc-comment-actions .is-outlined').click()
  await vi.waitFor(() => expect(input()).toBeNull())
  expect(host.commentDraftOf(selection.id)).toBe('')
  expect(card.querySelector('[aria-label="回复此评论"]')).not.toBeNull()
}, { config: { layout: { compactHeader: true } } }))

it('桌面正文的评论数字只跟随当前可见且有效的评论锚点', () => withControlledCommentDocument(async ({ doc, host, provider, session, thread }) => {
  const anchor = { blockId: 'comment_body', offset: 0, length: 4 }
  Object.assign(thread, { scope: 'selection', visibility: 'private', anchorStatus: 'bound', anchor, blockId: anchor.blockId })
  thread.replies.push(
    { ...thread.replies[0], id: 'visible-reply' },
    { ...thread.replies[0], id: 'deleted-reply', tombstone: true },
  )
  provider.list = async () => [thread, { ...thread, id: 'resolved', resolved: true }, { ...thread, id: 'orphan', anchorStatus: 'orphaned' }]
  await host.loadComments()
  const root = doc.getEditor().view.dom.closest('.lark-doc')
  const badge = root.querySelector('.lark-doc-comment-count')
  expect(badge?.textContent).toBe('2')
  badge.getBoundingClientRect = () => ({ left: 320, top: 140, right: 344, bottom: 164, width: 24, height: 24 })
  badge.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
  await vi.waitFor(() => expect(root.querySelector('.lark-doc-tooltip.is-left')?.textContent).toBe('展开评论'))
  badge.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }))
  expect(root.querySelector('.lark-doc-tooltip')).toBeNull()
  expect(root.querySelector('.lark-doc-comment[data-thread-id="thread-controlled"]')?.textContent).toBe('评论原文')
  badge.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
  await vi.waitFor(() => expect(root.querySelector('[role="tooltip"]')).not.toBeNull())
  doc.patchProps({ config: { layout: { compactHeader: true }, features: { comments: false } } })
  await vi.waitFor(() => expect(root.querySelector('.lark-doc-comment-count')).toBeNull())
  expect(root.querySelector('.lark-doc-tooltip')).toBeNull()
  badge.click()
  expect(host.commentSidebarOpen).toBe(false)
  doc.patchProps({ config: { layout: { compactHeader: true }, features: { comments: true } } })
  await vi.waitFor(() => expect(root.querySelector('.lark-doc-comment-count')?.textContent).toBe('2'))
  root.querySelector('.lark-doc-comment-count').click()
  expect(host.commentActiveThreadId).toBe(thread.id)
  vi.spyOn(session, 'can').mockImplementation(capability => capability !== 'canView')
  host.refreshCommentDecorations()
  expect(root.querySelector('.lark-doc-comment-count')).toBeNull()
  expect(root.querySelector('.lark-doc-comment[data-thread-id="thread-controlled"]')).toBeNull()
  badge.click()
  expect(badge.isConnected).toBe(false)
}, { config: { layout: { compactHeader: true } } }))

it('桌面数字跟随实际锚点并分别定位到对应评论', () => withControlledCommentDocument(async ({ doc, host, provider, thread }) => {
  const selection = (id, blockId, offset) => ({
    ...thread, id, blockId: 'previous_block', scope: 'selection', anchorStatus: 'bound',
    anchor: { blockId, offset, length: 2 },
  })
  const threads = [
    selection('later-upper', 'upper_comment', 8),
    selection('lower', 'lower_comment', 3),
    selection('earlier-upper', 'upper_comment', 2),
  ]
  provider.list = async () => threads
  await host.loadComments()
  const editor = doc.getEditor()
  const root = editor.view.dom.closest('.lark-doc')
  const decorations = host._commentDecorationKey.get(editor.state).props.decorations(editor.state)
  const markers = decorations.find().filter(item => item.spec.key?.startsWith('comment-count:'))
  expect(markers.map(item => [item.from, item.spec.key])).toEqual([
    [host.commentBlockPos('upper_comment') + 3, 'comment-count:upper_comment:earlier-upper:2'],
    [host.commentBlockPos('lower_comment') + 4, 'comment-count:lower_comment:lower:1'],
  ])
  const [upper, lower] = root.querySelectorAll('.lark-doc-comment-count')
  expect([upper.textContent, lower.textContent]).toEqual(['2', '1'])
  const scroll = vi.spyOn(host, 'scrollCommentIntoView')
  for (const [button, blockId, threadId] of [
    [upper, 'upper_comment', 'earlier-upper'], [lower, 'lower_comment', 'lower'],
  ]) {
    button.focus()
    button.click()
    await vi.waitFor(() => expect(host.commentActiveThreadId).toBe(threadId))
    await vi.waitFor(() => expect(scroll).toHaveBeenLastCalledWith(blockId, threadId))
    const collapse = root.querySelector('[aria-label="折叠评论"]')
    collapse.focus()
    collapse.click()
    await host.$nextTick()
    await vi.waitFor(() => expect(document.activeElement).toBe(root.querySelector('[aria-label="展开评论"]')))
    expect(host.commentActiveThreadId).toBe('')
  }
}, {
  config: { layout: { compactHeader: true } },
  content: '<p data-block-id="upper_comment">上方段落的实际评论文本</p><p data-block-id="lower_comment">下方段落的实际评论文本</p>',
}))

const readyCommentAsset = () => ({ status: 'committed', ready: true, assetId: commentAsset.assetId, asset: { ...commentAsset, ready: true } })
const imageEvent = (...files) => ({ target: { value: 'chosen', files } })
const commentAssets = uploadCommentImage => ({ uploadCommentImage, begin() {}, complete() {}, getStatus() {}, async getContent() { throw new Error('fixture bytes unavailable') } })

async function commentReplyInput() {
  return vi.waitFor(() => {
    const input = document.querySelector('.lark-doc-comment-panel:not(.lark-doc-comment-composer) .lark-doc-comment-input-zone')
    expect(input).not.toBeNull()
    return input
  })
}

describe('评论剩余闭环', () => {
  describe('rich comment submit shortcuts', () => {
    const rangeGeometry = ['getClientRects', 'getBoundingClientRect'].map(name => [name, Object.getOwnPropertyDescriptor(Range.prototype, name)])
    let scrollBy
    beforeEach(() => {
      scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
      Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
      Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => ({ left: 0, right: 1, top: 0, bottom: 1, width: 1, height: 1 }) })
    })
    afterEach(() => {
      scrollBy.mockRestore()
      rangeGeometry.forEach(([name, descriptor]) => {
        if (descriptor) Object.defineProperty(Range.prototype, name, descriptor)
        else delete Range.prototype[name]
      })
    })
    const shortcut = (input, modifiers = {}) => {
      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...modifiers })
      input.dispatchEvent(event)
      return event
    }
    const pasteCommentText = (input, text) => {
      expect(input.getAttribute('role')).toBe('textbox')
      expect(input.getAttribute('aria-readonly')).toBe('false')
      input.focus()
      expect(input.contentEditable).toBe('true')
      expect(input.classList.contains('ProseMirror')).toBe(true)
      const event = new Event('paste', { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: { getData: type => type === 'text/plain' ? text : '' } })
      input.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(true)
    }
    it.each(['metaKey', 'ctrlKey'])('%s+Enter submits the rich reply once and ignores composition', key => withCommentDocument(async ({ host, provider, thread }) => {
      host.activateComment(thread.id)
      await vi.dynamicImportSettled()
      const input = await commentReplyInput(), reply = vi.spyOn(provider, 'reply')
      pasteCommentText(input, '快捷键回复')
      await host.$nextTick()
      shortcut(input, { [key]: true, isComposing: true })
      shortcut(input, { [key]: true, keyCode: 229 })
      expect(reply).not.toHaveBeenCalled()
      expect((await provider.list())[0].replies).toHaveLength(1)
      expect(shortcut(input, { [key]: true }).defaultPrevented).toBe(true)
      shortcut(input, { [key]: true })
      await vi.waitFor(async () => expect((await provider.list())[0].replies.map(item => item.content)).toEqual(['原评论', '快捷键回复']))
      expect(reply).toHaveBeenCalledOnce()
      shortcut(input, { [key]: true })
      await host.$nextTick()
      expect(reply).toHaveBeenCalledOnce()
    }))
    it('Cmd+Enter submits a new rich comment once and keeps plain Enter as input', () => withCommentDocument(async ({ doc, host, provider }) => {
      doc.getEditor().commands.setTextSelection({ from: 1, to: 5 })
      expect(host.openSelectionComment()).toBe(true)
      const input = await vi.waitFor(() => {
        const current = document.querySelector('.lark-doc-comment-composer .lark-doc-comment-input-zone[role="textbox"]')
        expect(current).not.toBeNull()
        return current
      })
      const create = vi.spyOn(provider, 'createThread')
      pasteCommentText(input, '快捷键新评论')
      await host.$nextTick()
      shortcut(input, { metaKey: true, isComposing: true })
      shortcut(input, { metaKey: true, keyCode: 229 })
      expect(create).not.toHaveBeenCalled()
      expect(shortcut(input).defaultPrevented).toBe(true)
      pasteCommentText(input, '第二行')
      await host.$nextTick()
      expect(await provider.list()).toHaveLength(1)
      expect(shortcut(input, { metaKey: true }).defaultPrevented).toBe(true)
      shortcut(input, { metaKey: true })
      await vi.waitFor(async () => {
        const threads = await provider.list()
        expect(threads).toHaveLength(2)
        expect(threads.flatMap(item => item.replies).map(item => item.content)).toContain('快捷键新评论\n第二行')
      })
      expect(create).toHaveBeenCalledOnce()
    }))
    it.each(['readonly', 'retired'])('rich comment shortcut rejects a %s input', reason => withCommentDocument(async ({ doc, host, provider, session, thread }) => {
      host.activateComment(thread.id)
      await vi.dynamicImportSettled()
      const input = await commentReplyInput(), reply = vi.spyOn(provider, 'reply')
      pasteCommentText(input, '不可提交的草稿')
      await host.$nextTick()
      if (reason === 'readonly') {
        session.setProvider('authorization', { getCapabilities: async () => ({ canView: true, canEdit: false, canComment: false }) })
        await session.refreshCapabilities()
        await vi.waitFor(() => expect(input.getAttribute('aria-readonly')).toBe('true'))
      } else { doc.destroy(); expect(input.isConnected).toBe(false) }
      shortcut(input, { metaKey: true })
      shortcut(input, { ctrlKey: true })
      await Promise.resolve()
      expect(reply).not.toHaveBeenCalled()
      expect((await provider.list())[0].replies.map(item => item.content)).toEqual(['原评论'])
    }))
    it('memory image comment More disables unavailable translation with a reason instead of consuming the action', async () => {
      const width = window.innerWidth, media = window.matchMedia
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 393 })
      window.matchMedia = query => Object.assign(new EventTarget(), { media: query, matches: /max-width|pointer: coarse|hover: none/.test(query) })
      try {
        await withCommentDocument(async ({ doc, host, provider, thread, reply }) => {
          const editor = doc.getEditor(), before = doc.getJSON()
          await vi.dynamicImportSettled()
          editor.commands.setNodeSelection(0); editor.view.nodeDOM(0).querySelector('img').click()
          await vi.dynamicImportSettled()
          const viewer = document.querySelector('[aria-label="图片预览"]')
          viewer.querySelector('[data-viewer-action="comment"]').click(); await vi.dynamicImportSettled()
          const more = viewer.querySelector('[data-comment-reply-control="more"]')
          expect(more).not.toBeNull(); more.click()
          const translate = await vi.waitFor(() => {
            const node = [...viewer.querySelectorAll('[role="menuitem"]')].find(item => item.textContent === '翻译')
            expect(node).toBeDefined(); return node
          })
          expect(provider.isRemote).toBeUndefined(); expect(provider.requestTranslation).toBeUndefined()
          expect(reply.replyRevision).toBeUndefined()
          expect(translate.getAttribute('aria-disabled')).toBe('true')
          expect(translate.title).toMatch(/翻译.*服务|服务.*翻译/)
          expect(translate.getAttribute('aria-description')).toBe(translate.title)
          translate.click(); translate.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true }))
          expect(translate.isConnected).toBe(true)
          expect(host.runCommentMenuItem('translate', thread.id, reply.id)).toBe(false)
          expect(host.commentMessage).toMatch(/翻译.*服务|服务.*翻译/)
          expect(host.commentTranslationContext).toBeNull(); expect(host.commentTranslationState).toBeNull()
          expect((await provider.list())[0].replies[0].content).toBe('原评论')
          expect(doc.getJSON()).toEqual(before)
        }, { content: { type: 'doc', content: [{ type: 'image', attrs: { blockId: 'comment_body', src: '/comment-menu-image.png' } }] },
          anchor: { blockId: 'comment_body', offset: 0, length: 0 } })
      } finally { Object.defineProperty(window, 'innerWidth', { configurable: true, value: width }); window.matchMedia = media }
    })
  })
  const picture = (type = 'image/png') => new File(['png'], 'comment.png', { type })
  describe('评论更多菜单的指针协议', () => {
    const width = window.innerWidth, media = window.matchMedia
    const pointerEnvironment = ({ mobile = false, coarse = false, hover = true } = {}) => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: mobile ? 393 : 1280 })
      window.matchMedia = query => Object.assign(new EventTarget(), { media: query, matches: query.includes('pointer: coarse') ? coarse : query.includes('hover: hover') ? hover : query.includes('hover: none') ? !hover : query.includes('max-width') ? mobile : false })
    }
    beforeEach(() => pointerEnvironment())
    afterEach(() => { Object.defineProperty(window, 'innerWidth', { configurable: true, value: width }); window.matchMedia = media })
    const moreButton = () => document.querySelector('[aria-label="更多菜单"]')
    it('142 飞书评论语言保留 22 项，跨越主菜单和子菜单时延迟收起', () => withControlledCommentDocument(async ({ host, provider, thread }) => {
      const anchor = { blockId: 'comment_body', offset: 0, length: 4 }
      Object.assign(thread, { scope: 'selection', anchor, blockId: anchor.blockId, anchorStatus: 'bound' })
      provider.translationLanguages = ['zh-CN', 'en']
      provider.requestTranslation = vi.fn()
      await host.loadComments()
      host.toggleCommentSidebar()
      await vi.waitFor(() => expect(moreButton()).not.toBeNull())
      moreButton().closest('.lark-doc').dataset.themePreset = 'feishu'
      moreButton().click()
      const toggle = await vi.waitFor(() => {
        const node = document.querySelector('[data-comment-language-toggle]')
        expect(node).toBeTruthy()
        return node
      })
      const row = toggle.closest('li'), list = row.querySelector('[role=menu]')
      vi.useFakeTimers()
      try {
        toggle.dispatchEvent(new MouseEvent('mouseenter'))
        expect(list.children).toHaveLength(22)
        expect(list.lastElementChild.textContent).toBe('缅甸语')
        row.dispatchEvent(new MouseEvent('mouseleave'))
        await vi.advanceTimersByTimeAsync(500)
        expect(list.hidden).toBe(false)
        row.dispatchEvent(new MouseEvent('mouseenter'))
        await vi.advanceTimersByTimeAsync(300)
        expect(list.hidden).toBe(false)
        row.dispatchEvent(new MouseEvent('mouseleave'))
        await vi.advanceTimersByTimeAsync(650)
        expect(list.hidden).toBe(true)
        expect(provider.requestTranslation).not.toHaveBeenCalled()
      } finally { vi.useRealTimers() }
    }, { config: { layout: { compactHeader: true } }, themePreset: 'feishu' }))
    it('136 飞书跨回复短暂停留不会取消前一行的关闭', () => withControlledCommentDocument(async ({ host, provider, thread }) => {
      const anchor = { blockId: 'comment_body', offset: 0, length: 4 }
      Object.assign(thread, { scope: 'selection', anchor, blockId: anchor.blockId, anchorStatus: 'bound' })
      thread.replies = [...thread.replies, { ...thread.replies[0], id: 'reply-B' }]
      provider.list = async () => [thread]
      await host.loadComments()
      host.toggleCommentSidebar()
      const triggers = () => document.querySelectorAll('.is-desktop-sidebar [data-comment-reply-control="more"]')
      await vi.waitFor(() => expect(triggers()).toHaveLength(2))
      triggers()[0].closest('.lark-doc').dataset.themePreset = 'feishu'
      vi.useFakeTimers()
      try {
        triggers()[0].dispatchEvent(new MouseEvent('mouseenter'))
        expect(host.commentMenuCommentId).toBeFalsy()
        await vi.advanceTimersByTimeAsync(180)
        expect(host.commentMenuCommentId).toBe(thread.replies[0].id)
        triggers()[0].dispatchEvent(new MouseEvent('mouseleave'))
        triggers()[1].dispatchEvent(new MouseEvent('mouseenter'))
        await vi.advanceTimersByTimeAsync(50)
        triggers()[1].dispatchEvent(new MouseEvent('mouseleave'))
        await vi.advanceTimersByTimeAsync(180)
        expect(host.commentMenuCommentId).toBeFalsy()
      } finally { vi.useRealTimers() }
    }, { config: { layout: { compactHeader: true } }, props: { themePreset: 'feishu' } }))
    it.each(['document', 'selection'])('紧凑桌面 %s 评论语言菜单独立开合并按层回焦', scope => withControlledCommentDocument(async ({ host, provider, thread }) => {
      provider.translationLanguages = ['zh-CN', 'en']
      provider.requestTranslation = vi.fn()
      if (scope === 'selection') {
        const anchor = { blockId: 'comment_body', offset: 0, length: 4 }
        Object.assign(thread, { scope, anchor, blockId: anchor.blockId, anchorStatus: 'bound' })
      }
      await host.loadComments()
      if (scope === 'selection') host.toggleCommentSidebar()
      const more = await vi.waitFor(() => {
        const node = document.querySelector('[data-comment-reply-control="more"]')
        expect(node).not.toBeNull()
        return node
      })
      more.focus()
      more.dispatchEvent(new MouseEvent('mouseenter'))
      const arrow = await vi.waitFor(() => {
        const node = document.querySelector('[aria-label="选择评论翻译语言"]')
        expect(node).not.toBeNull()
        return node
      })
      arrow.dispatchEvent(new MouseEvent('mouseenter'))
      const languages = document.querySelector('[aria-label="评论翻译语言"]')
      expect(languages.hidden).toBe(false)
      expect(languages.querySelectorAll('button')).toHaveLength(24)
      expect([...languages.querySelectorAll('button:enabled')].map(item => item.textContent)).toEqual(['简体中文', '英语'])
      expect(document.activeElement).not.toBe(languages.querySelector('button'))
      languages.querySelector('button').focus()
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      expect(languages.hidden).toBe(true)
      expect(document.activeElement).toBe(arrow)
      arrow.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
      expect(document.activeElement).toBe(languages.querySelector('button'))
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }))
      expect(document.activeElement).toBe(arrow)
      const pointedMore = document.querySelector('[data-comment-reply-control="more"]')
      vi.spyOn(pointedMore, 'matches').mockImplementation(selector => selector === ':hover' || Element.prototype.matches.call(pointedMore, selector))
      arrow.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      await vi.waitFor(() => {
        expect(document.querySelector('[aria-label="评论更多菜单"]')).toBeNull()
        expect(document.activeElement).toBe(document.querySelector('[data-comment-reply-control="more"]'))
      })
      const restoredMore = document.activeElement
      restoredMore.dispatchEvent(new MouseEvent('mouseenter'))
      expect(host.commentMenuCommentId).toBe('')
      restoredMore.dispatchEvent(new MouseEvent('mouseleave'))
      restoredMore.dispatchEvent(new MouseEvent('mouseenter'))
      expect(host.commentMenuCommentId).toBe(thread.replies[0].id)
      expect(provider.requestTranslation).not.toHaveBeenCalled()
    }, { config: { layout: { compactHeader: true } } }))
    it('桌面更多菜单悬停打开、点击收起、移开后关闭', () => withCommentDocument(async ({ host, thread, reply }) => {
      host.activateComment(thread.id)
      await vi.waitFor(() => expect(moreButton()).not.toBeNull())
      moreButton().dispatchEvent(new MouseEvent('mouseenter'))
      await vi.waitFor(() => expect(host.commentMenuCommentId).toBe(reply.id))
      moreButton().click(); expect(host.commentMenuCommentId).toBe('')
      await host.$nextTick()
      // A rebuilt button under the same stationary pointer must not reopen it.
      moreButton().dispatchEvent(new MouseEvent('mouseenter')); expect(host.commentMenuCommentId).toBe('')
      moreButton().dispatchEvent(new MouseEvent('mouseleave'))
      moreButton().dispatchEvent(new MouseEvent('mouseenter'))
      await vi.waitFor(() => expect(host.commentMenuCommentId).toBe(reply.id))
      moreButton().dispatchEvent(new MouseEvent('mouseleave'))
      await vi.waitFor(() => expect(host.commentMenuCommentId).toBe(''))
    }))
    it('桌面指针可以从按钮进入菜单，悬停不夺走正在输入的焦点', () => withCommentDocument(async ({ host, thread, reply }) => {
      host.activateComment(thread.id); await vi.waitFor(() => expect(moreButton()).not.toBeNull())
      const field = document.createElement('input'); document.body.appendChild(field); field.value = '未提交组合文本'; field.focus()
      field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      moreButton().dispatchEvent(new MouseEvent('mouseenter')); await vi.waitFor(() => expect(host.commentMenuCommentId).toBe(reply.id))
      const menu = document.querySelector('.lark-doc-comment-reply-menu')
      moreButton().dispatchEvent(new MouseEvent('mouseleave', { relatedTarget: menu })); menu.dispatchEvent(new MouseEvent('mouseenter'))
      await new Promise(resolve => setTimeout(resolve, 180))
      expect(host.commentMenuCommentId).toBe(reply.id); expect(document.activeElement).toBe(field); expect(field.value).toBe('未提交组合文本')
      menu.dispatchEvent(new MouseEvent('mouseleave', { relatedTarget: document.body }))
      await vi.waitFor(() => expect(host.commentMenuCommentId).toBe(''))
      expect(document.activeElement).toBe(field); field.remove()
    }))
    it.each([{ coarse: true }, { hover: false }, { mobile: true }])('coarse/no-hover/手机不受合成hover干扰，仍真实点击切换 %j', environment => {
      pointerEnvironment(environment)
      return withCommentDocument(async ({ host, thread, reply }) => {
        host.activateComment(thread.id); await vi.waitFor(() => expect(moreButton()).not.toBeNull())
        moreButton().dispatchEvent(new MouseEvent('mouseenter')); expect(host.commentMenuCommentId).toBe('')
        moreButton().click(); await vi.waitFor(() => expect(host.commentMenuCommentId).toBe(reply.id))
        moreButton().dispatchEvent(new MouseEvent('mouseleave')); await new Promise(resolve => setTimeout(resolve, 180))
        expect(host.commentMenuCommentId).toBe(reply.id)
        moreButton().click(); expect(host.commentMenuCommentId).toBe('')
      })
    })
    it.each(['identity', 'view', 'destroy'])('旧按钮和延迟leave在%s退役后不能重开或关闭新菜单', reason => withCommentDocument(async ({ doc, host, provider, session, thread, reply }) => {
      host.activateComment(thread.id); await vi.waitFor(() => expect(moreButton()).not.toBeNull())
      moreButton().dispatchEvent(new MouseEvent('mouseenter')); await vi.waitFor(() => expect(host.commentMenuCommentId).toBe(reply.id))
      const retired = moreButton(); retired.dispatchEvent(new MouseEvent('mouseleave'))
      if (reason === 'identity') session.setProvider('comments', createMemoryCommentsProvider({ threads: await provider.list() }))
      else if (reason === 'view') { session.setProvider('authorization', { getCapabilities: async () => ({ canView: false }) }); await session.refreshCapabilities() }
      else doc.destroy()
      if (reason === 'identity') {
        await host.loadComments(); host.activateComment(thread.id); await vi.waitFor(() => expect(moreButton()).not.toBeNull())
        moreButton().click(); await vi.waitFor(() => expect(host.commentMenuCommentId).toBe(reply.id))
      }
      const expected = host.commentMenuCommentId
      retired.dispatchEvent(new MouseEvent('mouseenter')); retired.click()
      await new Promise(resolve => setTimeout(resolve, 180))
      expect(host.commentMenuCommentId).toBe(expected)
      if (reason === 'view') expect(expected).toBe('')
      if (reason === 'destroy') expect(retired.isConnected).toBe(false)
    }))
  })
  it('解决线程后，旧多图队列不能继续启动第二张上传', () => withControlledCommentDocument(async ({ doc, host, thread }) => {
    let finish
    const upload = vi.fn(() => upload.mock.calls.length === 1 ? new Promise(resolve => { finish = resolve }) : Promise.resolve({ url: 'data:image/png;base64,YQ==' }))
    doc.patchProps({ uploadImage: upload })
    const batch = host.addCommentAttachments(thread.id, [picture(), picture()])
    await vi.waitFor(() => expect(upload).toHaveBeenCalledOnce())
    // A separate resolver changes the thread while the upload is pending.
    await host.commentProvider().resolve(thread.id); await host.loadComments()
    finish({ url: 'data:image/png;base64,YQ==' }); await batch
    expect(upload).toHaveBeenCalledOnce(); expect(host.commentDraftImages(thread.id).some(image => image.status === 'ready')).toBe(false)
  }))
  it('版本历史关闭时，文档更多操作仍可打开评论历史', () => withControlledCommentDocument(async () => {
    const trigger = document.querySelector('.lark-doc-more-btn'); expect(trigger).not.toBeNull(); trigger.click()
    const option = await vi.waitFor(() => { const node = [...document.querySelectorAll('[role="menuitem"], [role="option"]')].find(item => item.textContent === '历史评论'); expect(node).toBeDefined(); return node })
    option.click(); await vi.waitFor(() => expect(document.querySelector('.lark-doc-comment-history')).not.toBeNull())
  }, { config: { features: { history: false } } }))
  it('历史评论由顶栏定位，Escape 不关闭、点击外部关闭，点击才重新打开条目', () => withControlledCommentDocument(async ({ host, provider, thread }) => {
    await host.resolveComment(thread.id)
    const trigger = document.querySelector('.lark-doc-more-btn')
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({ left: 570, top: 10, right: 600, bottom: 40, width: 30, height: 30 })
    const select = async () => {
      trigger.click()
      const option = await vi.waitFor(() => {
        const node = [...document.querySelectorAll('[role="menuitem"], [role="option"]')].find(item => item.textContent === '历史评论')
        expect(node).toBeDefined(); return node
      })
      option.focus()
      option.click()
      return vi.waitFor(() => {
        const panel = document.querySelector('.lark-doc-comment-history')
        expect(panel?.querySelector('[role="listitem"]')).toBeTruthy()
        return panel
      })
    }
    let panel = await select()
    expect(panel.style.top).toBe('45px')
    expect(panel.style.left).toBe('238px')
    expect(panel.querySelector('.lark-doc-comment-quote')?.textContent).toBe('全文评论')
    await vi.waitFor(() => expect(document.activeElement).toBe(panel))
    const escaped = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    panel.dispatchEvent(escaped)
    expect(escaped.defaultPrevented).toBe(true)
    expect(panel.isConnected).toBe(true)
    expect(host.commentHistoryOpen).toBe(true)
    expect(document.activeElement).toBe(panel)
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }))
    await vi.waitFor(() => expect(panel.isConnected).toBe(false))
    expect(host.commentHistoryOpen).toBe(false)
    panel = await select()
    const reopen = panel.querySelector('.lark-doc-comment-history-reopen')
    reopen.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    expect(provider.reopen).not.toHaveBeenCalled()
    reopen.click()
    await vi.waitFor(() => expect(provider.reopen).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(panel.querySelector('[role="listitem"]')).toBeNull())
  }, { config: { layout: { compactHeader: true } } }))
  it('历史评论按已解决/已归档分组、组内从新到旧，普通未解决评论不进入列表', () => withControlledCommentDocument(async ({ host, provider, thread }) => {
    const anchored = { ...thread, id: 'selection', scope: 'selection', blockId: 'comment_body',
      anchor: { blockId: 'comment_body', offset: 0, length: 4 }, anchorStatus: 'bound',
      quote: '评论原文', createdAt: 10, updatedAt: 50, resolved: true }
    const orphaned = { ...thread, id: 'orphan', scope: 'selection', anchorStatus: 'orphaned',
      quote: '', createdAt: 10, updatedAt: 30, resolved: false }
    provider.list = async () => [thread, { ...thread, id: 'document', createdAt: 20, updatedAt: 40, resolved: true }, anchored, orphaned]
    await host.loadComments()
    host.openCommentHistory()
    const rows = await vi.waitFor(() => {
      const items = [...document.querySelectorAll('.lark-doc-comment-history [role="listitem"]')]
      expect(items).toHaveLength(3)
      return items
    })
    expect(rows.map(row => row.dataset.commentThread)).toEqual(['selection', 'document', 'orphan'])
    expect(rows[0].querySelector('.lark-doc-comment-quote')?.textContent).toBe('评论原文')
    const groups = [...document.querySelectorAll('.lark-doc-comment-history-group')]
    expect(groups.map(group => group.dataset.commentHistoryGroup)).toEqual(['resolved', 'archived'])
    expect(groups.map(group => group.querySelector('.lark-doc-comment-history-group-title')?.textContent)).toEqual(['已解决评论', '已归档评论'])
    expect([...groups[0].querySelectorAll('[role="listitem"]')].map(row => row.dataset.commentThread)).toEqual(['selection', 'document'])
    expect([...groups[1].querySelectorAll('[role="listitem"]')].map(row => row.dataset.commentThread)).toEqual(['orphan'])
    expect(groups[1].querySelector('[role="listitem"] .lark-doc-comment-history-reopen')?.hidden).toBe(true)
  }, { config: { layout: { compactHeader: true } } }))
  it('历史评论删除须确认，取消保留列表且旧修订不能执行', () => withControlledCommentDocument(async ({ host, provider, session, thread }) => {
    thread.resolved = true
    thread.capabilities.canDeleteThread = true
    provider.deleteThread = vi.fn()
    const can = session.can.bind(session)
    vi.spyOn(session, 'can').mockImplementation(capability => capability === 'canManagePermission' || can(capability))
    const write = vi.spyOn(host, 'runCommentWrite').mockResolvedValue(true)
    await host.loadComments()
    host.openCommentHistory()
    const button = await vi.waitFor(() => {
      const node = document.querySelector('.lark-doc-comment-history-delete')
      expect(node?.disabled).toBe(false)
      return node
    })
    const open = async () => {
      button.click()
      expect(write).not.toHaveBeenCalled()
      return vi.waitFor(() => {
        const dialog = document.querySelector('.lark-doc-confirm-layer[aria-label="删除评论线程"]')
        expect(dialog).toBeTruthy()
        return dialog
      })
    }
    let dialog = await open()
    const cancel = dialog.querySelector('.is-plain')
    const confirm = dialog.querySelector('.is-primary')
    expect(document.activeElement).toBe(cancel)
    for (const keydown of [{ key: 'Tab' }, { key: 'Tab', shiftKey: true }]) {
      const next = document.activeElement === cancel ? confirm : cancel
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { ...keydown, bubbles: true, cancelable: true }))
      expect(document.activeElement).toBe(next)
    }
    for (const button of [0, 2]) confirm.dispatchEvent(new MouseEvent('mousedown', { button, bubbles: true }))
    expect(write).not.toHaveBeenCalled()
    cancel.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }))
    cancel.click()
    expect(host.commentHistoryOpen).toBe(true)
    expect(button.isConnected).toBe(true)
    expect(write).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(document.activeElement).toBe(button))

    dialog = await open()
    thread.threadRevision = '2'
    await host.loadComments()
    dialog.querySelector('.is-primary').click()
    await vi.waitFor(() => expect(dialog.isConnected).toBe(false))
    expect(write).not.toHaveBeenCalled()

    dialog = await open()
    dialog.querySelector('.is-primary').click()
    await vi.waitFor(() => expect(write).toHaveBeenCalledExactlyOnceWith('deleteThread', expect.objectContaining({ threadId: thread.id, expectedRevision: '2' }), 'deleteCommentThread'))
  }, { config: { layout: { compactHeader: true } } }))
  it('历史选区引用和重新打开按钮的按下不会激活正文或切换侧栏', () => withControlledCommentDocument(async ({ host, thread }) => {
    Object.assign(thread, { scope: 'selection', blockId: 'comment_body', anchorStatus: 'bound', resolved: true,
      anchor: { blockId: 'comment_body', offset: 0, length: 4 }, quote: '评论原文' })
    thread.capabilities.canReopen = true
    await host.loadComments()
    host.openCommentHistory()
    const item = await vi.waitFor(() => {
      const row = document.querySelector('.lark-doc-comment-history [role="listitem"]')
      expect(row).toBeTruthy()
      return row
    })
    for (const element of [item.querySelector('.lark-doc-comment-quote'), item.querySelector('.lark-doc-comment-history-reopen')]) {
      element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      expect(host.commentSidebarOpen).toBe(false)
      expect(host.commentActiveThreadId).toBe('')
    }
    item.querySelector('.lark-doc-comment-history-reopen').click()
    await vi.waitFor(() => expect(item.isConnected).toBe(false))
    expect(host.commentSidebarOpen).toBe(false)
  }, { config: { layout: { compactHeader: true } } }))

  it('重开当前定位的已解决选区后侧栏回到活动评论', () => withControlledCommentDocument(async ({ host, thread }) => {
    Object.assign(thread, { scope: 'selection', blockId: 'comment_body', anchorStatus: 'bound', resolved: true,
      anchor: { blockId: 'comment_body', offset: 0, length: 4 } })
    thread.capabilities.canReopen = true
    await host.loadComments()
    host.activateComment(thread.id)
    expect(host.commentHistory).toBe(true)
    await host.reopenComment(thread.id)
    expect(host.commentHistory).toBe(false)
    expect(host.commentSidebarOpen).toBe(true)
    expect(host.commentPanels).toEqual([expect.objectContaining({ id: thread.id, resolved: false })])
  }, { config: { layout: { compactHeader: true } } }))
  it.each(['document', 'closed'])('历史评论提供读取失败重试，并把焦点留在面板（%s）', async mode => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = mode === 'closed' ? container.attachShadow({ mode }) : container
    try {
      await withControlledCommentDocument(async ({ host, provider }) => {
        let fail
        provider.list = vi.fn()
          .mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject }))
          .mockResolvedValueOnce([])
        host.openCommentHistory()
        const panel = await vi.waitFor(() => {
          const node = root.querySelector('.lark-doc-comment-history')
          expect(node?.getAttribute('aria-busy')).toBe('true')
          return node
        })
        expect(panel.querySelector('[role="status"]')?.textContent).toBe('正在加载历史评论…')
        expect(panel.querySelector('.lark-doc-comment-history-empty')).toBeNull()
        fail(new Error('读取暂时失败'))
        const retry = await vi.waitFor(() => {
          expect(panel.querySelector('[role="status"]')?.textContent).toBe('暂时无法读取历史评论。')
          const button = [...panel.querySelectorAll('button')].find(node => node.textContent === '重新加载')
          expect(button?.hidden).toBe(false)
          return button
        })
        retry.focus()
        retry.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }))
        retry.click()
        await vi.waitFor(() => expect(panel.querySelector('.lark-doc-comment-history-empty')).toBeTruthy())
        expect(provider.list).toHaveBeenCalledTimes(2)
        expect(panel.getRootNode().activeElement).toBe(panel)
      }, { config: { layout: { compactHeader: true } } }, root)
    } finally { container.remove() }
  })
  it('有管理权限时确认删除当前归档修订，等待期间不重复发送', () => withControlledCommentDocument(async ({ host, provider, session, thread }) => {
    let mayManage = false
    session.setProvider('authorization', { getCapabilities: async () => ({ canView: true, canEdit: true, canManagePermission: mayManage }) })
    await session.refreshCapabilities()
    thread.resolved = true
    thread.capabilities.canDeleteThread = true
    let finishDelete
    provider.deleteThread = vi.fn(() => new Promise(resolve => { finishDelete = resolve }))
    await host.loadComments()
    host.openCommentHistory()
    await vi.waitFor(() => expect(document.querySelector('.lark-doc-comment-history-delete')?.disabled).toBe(true))
    mayManage = true
    await session.refreshCapabilities()
    await host.loadComments()
    host.openCommentHistory()
    const remove = await vi.waitFor(() => {
      const node = document.querySelector('.lark-doc-comment-history-delete')
      expect(node?.disabled).toBe(false)
      return node
    })
    const history = document.querySelector('.lark-doc-comment-history')
    remove.focus()
    remove.click()
    expect(provider.deleteThread).not.toHaveBeenCalled()
    const confirm = await vi.waitFor(() => {
      const node = document.querySelector('.lark-doc-confirm-layer[aria-label="删除评论线程"] .is-primary')
      expect(node).toBeTruthy()
      return node
    })
    confirm.click()
    confirm.click()
    await vi.waitFor(() => {
      expect(remove.disabled).toBe(true)
      expect(remove.getAttribute('aria-busy')).toBe('true')
      expect(provider.deleteThread).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ threadId: thread.id, expectedRevision: '1' }))
    })
    thread.tombstone = true
    finishDelete(true)
    await vi.waitFor(() => expect(document.querySelector('.lark-doc-comment-history-list [role="listitem"]')).toBeNull())
    expect(history.querySelector('.lark-doc-comment-history-empty')).not.toBeNull()
    await vi.waitFor(() => expect(document.activeElement).toBe(history))
  }, { config: { layout: { compactHeader: true } } }))
  it('多图队列在更换上传器后停下，旧第二张只有手动重试才发往新服务', () => withControlledCommentDocument(async ({ doc, host, thread }) => {
    let finish
    const oldUpload = vi.fn(() => new Promise(resolve => { finish = resolve })), newUpload = vi.fn(async () => ({ url: 'data:image/png;base64,YQ==' }))
    doc.patchProps({ uploadImage: oldUpload })
    const batch = host.addCommentAttachments(thread.id, [picture(), picture()])
    await vi.waitFor(() => expect(oldUpload).toHaveBeenCalledOnce())
    doc.patchProps({ uploadImage: newUpload }); finish({ url: 'data:image/png;base64,YQ==' }); await batch
    expect(newUpload).not.toHaveBeenCalled()
    const queued = host.commentDraftImages(thread.id)[1]
    expect(queued.status).toBe('error')
    await host.retryCommentAttachment(thread.id, queued.id)
    expect(newUpload).toHaveBeenCalledOnce(); expect(host.commentDraftImages(thread.id)[1].status).toBe('ready')
  }))
  it('图文回复可编辑为纯图，纯文字回复不能保存为空', () => withControlledCommentDocument(async ({ host, provider, thread, reply }) => {
    const withImage = { ...reply, id: 'reply-image', content: '图文说明', attachments: [{ ...commentAsset }] }; thread.replies.push(withImage)
    await host.loadComments(); host.beginEditComment(thread.id, withImage.id); host.setCommentEditContent('')
    expect(await host.saveEditedComment()).toBeTruthy()
    expect((await provider.list())[0].replies.find(item => item.id === withImage.id).content).toBe('')
    host.beginEditComment(thread.id, reply.id); host.setCommentEditContent('')
    expect(await host.saveEditedComment()).toBeNull(); expect((await provider.list())[0].replies[0].content).toBe('原评论')
  }))
  it('图片pending不发送，成功后纯图回复持久化，读取副本不影响存储', () => withCommentDocument(async ({ doc, host, provider, thread }) => {
    const url = 'data:image/png;base64,YQ=='
    let finish
    doc.patchProps({ uploadImage: () => new Promise(resolve => { finish = resolve }) })
    const upload = host.addCommentAttachments(thread.id, [picture()])
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    expect(host.commentDraftImages(thread.id).filter(image => image.status === 'ready')).toEqual([])
    expect(await host.submitCommentDraft(thread.id)).toBeNull()
    finish({ url, attchId: 'comment_attachment' }); await upload
    expect(host.commentDraftImages(thread.id).filter(image => image.status === 'ready')).toHaveLength(1)
    await host.submitCommentDraft(thread.id)
    const saved = (await provider.list())[0].replies[1]
    expect(saved).toMatchObject({ content: '', attachments: [{ url, attchId: 'comment_attachment' }] })
    saved.attachments[0].url = '/mutated.png'
    expect((await provider.list())[0].replies[1].attachments[0].url).toBe(url)
    expect(host.commentDraftImages(thread.id)).toEqual([])
  }))
  it.each(['image/webp', 'image/svg+xml', 'application/octet-stream'])('不把禁用类型 %s 交给上传器', mime => withControlledCommentDocument(async ({ doc, host, thread }) => {
    const upload = vi.fn(async () => ({ url: 'data:image/png;base64,YQ==' }))
    doc.patchProps({ uploadImage: upload })
    await host.addCommentAttachments(thread.id, [picture(mime)])
    expect(upload).not.toHaveBeenCalled(); expect(host.commentDraftImages(thread.id)[0].status).toBe('error')
    expect(host.commentDraftImages(thread.id).filter(image => image.status === 'ready')).toEqual([])
  }))
  it('清除草稿abort上传且拒绝晚结果，网络策略不允许时不调用未知上传服务', () => withControlledCommentDocument(async ({ doc, host, thread }) => {
    let finish, signal
    const upload = vi.fn((file, context) => new Promise(resolve => { finish = resolve; signal = context.signal }))
    doc.patchProps({ uploadImage: upload })
    const pending = host.addCommentAttachments(thread.id, [picture()])
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    host.clearCommentDraftImages(thread.id); expect(signal.aborted).toBe(true); finish({ url: 'data:image/png;base64,YQ==' }); await pending
    expect(host.commentDraftImages(thread.id)).toEqual([])
    doc.patchProps({ config: { network: { mode: 'offline' } } })
    await host.addCommentAttachments(thread.id, [picture()])
    expect(upload).toHaveBeenCalledOnce(); expect(host.commentDraftImages(thread.id)[0].status).toBe('error')
  }))
  it('翻译只改变阅读视图；未接通服务不伪造译文，关闭后晚译文不呈现', () => withControlledCommentDocument(async ({ host, provider, thread, reply }) => {
    const result = { threadId: thread.id, replyId: reply.id, sourceRevision: reply.replyRevision, targetLanguage: 'zh-CN', operationId: 'translation-original', status: 'ready', translatedText: 'Translated reply' }
    provider.requestTranslation = vi.fn(async () => result)
    host.beginCommentTranslation(thread.id, reply.id); expect(await host.submitCommentTranslation()).toMatchObject({ status: 'ready' })
    expect(host.commentTranslationState.translatedText).toBe('Translated reply'); expect(thread.replies[0].content).toBe('原评论')
    const original = await vi.waitFor(() => {
      const button = document.querySelector('.lark-doc-document-comment-original')
      expect(button?.closest('.lark-doc-comment-body')?.textContent).toContain('Translated reply')
      return button
    })
    original.focus()
    original.click()
    await vi.waitFor(() => expect(document.querySelector('.lark-doc-comment-body')?.textContent).toContain('原评论'))
    expect(host.commentTranslationState).toBeNull()
    expect(document.activeElement?.getAttribute('data-comment-reply-control')).toBe('more')
    provider.requestTranslation = vi.fn(async () => ({ ...result, status: 'blocked', persisted: false, batchBlocked: true, taskId: null, translatedText: '' }))
    host.closeCommentTranslation(); host.beginCommentTranslation(thread.id, reply.id); await host.submitCommentTranslation()
    expect(host.commentTranslationState).toMatchObject({ status: 'blocked', persisted: false }); expect(host.commentMessage).toContain('未接通')
    let finish
    provider.requestTranslation = () => new Promise(resolve => { finish = resolve })
    host.closeCommentTranslation(); host.beginCommentTranslation(thread.id, reply.id); const pending = host.submitCommentTranslation()
    host.closeCommentTranslation(); finish(result); expect(await pending).toBeNull(); expect(host.commentTranslationState).toBeNull()
  }, { config: { layout: { compactHeader: true } } }))
  it('uses the selected passage language for mobile comment translation and sends only one request', () => withControlledCommentDocument(async ({ host, provider, thread, reply }) => {
    host._mobileEditorMedia = { matches: true }
    host._preferredTranslationLanguage = 'ja'
    provider.requestTranslation = vi.fn(async input => ({ ...input, operationId: 'mobile-translation', status: 'ready', translatedText: '翻訳' }))
    expect(await host.beginCommentTranslation(thread.id, reply.id)).toMatchObject({ targetLanguage: 'ja', status: 'ready' })
    expect(provider.requestTranslation).toHaveBeenCalledExactlyOnceWith({ threadId: thread.id, replyId: reply.id, sourceRevision: reply.replyRevision, targetLanguage: 'ja' })
    expect(document.querySelector('.lark-doc-comment-translation [aria-label="翻译语言"]')).toBeNull()
    expect(reply.content).toBe('原评论')
  }))
  it('passes the selected passage language to a mobile host translation port', () => withCommentDocument(async ({ host, provider, thread }) => {
    host._mobileEditorMedia = { matches: true }
    host._preferredTranslationLanguage = 'ja'
    provider.translateReply = vi.fn(async () => ({ content: '翻訳' }))
    await host.beginCommentTranslation(thread.id, thread.replies[0].id)
    expect(provider.translateReply).toHaveBeenCalledWith(expect.objectContaining({ targetLanguage: 'ja' }))
  }))
  it('remote comment translation More remains enabled with the declared port and preserves its original pending query', () => withControlledCommentDocument(async ({ host, provider, thread, reply }) => {
    provider.requestTranslation = vi.fn(async () => ({ threadId: thread.id, replyId: reply.id, sourceRevision: reply.replyRevision,
      targetLanguage: 'zh-CN', operationId: 'translation-menu-original', status: 'pending' }))
    provider.queryTranslation = vi.fn(async operationId => ({ threadId: thread.id, replyId: reply.id, sourceRevision: reply.replyRevision,
      targetLanguage: 'zh-CN', operationId, status: 'ready', translatedText: 'Translated reply' }))
    host.toggleCommentSidebar()
    const more = await vi.waitFor(() => { const node = document.querySelector('[data-comment-reply-control="more"]'); expect(node).not.toBeNull(); return node })
    more.click()
    const translate = await vi.waitFor(() => {
      const node = [...document.querySelectorAll('[role="menuitem"]')].find(item => item.textContent === '翻译')
      expect(node).toBeDefined(); return node
    })
    expect(translate.getAttribute('aria-disabled')).toBe('false')
    expect(translate.title).toBe('')
    translate.click()
    expect(host.commentTranslationContext).toEqual({ threadId: thread.id, replyId: reply.id, sourceRevision: '1' })
    expect(await host.submitCommentTranslation()).toMatchObject({ status: 'pending', operationId: 'translation-menu-original' })
    expect(host.commentPendingTranslationOperation).toBe('translation-menu-original')
    expect(await host.queryPendingCommentTranslation()).toMatchObject({ status: 'ready', translatedText: 'Translated reply' })
    expect(provider.requestTranslation).toHaveBeenCalledOnce()
    expect(provider.queryTranslation).toHaveBeenCalledWith('translation-menu-original')
  }))
  it.each([['zh-CN', ['en', 'zh-CN'], '简体中文'], ['en', ['en'], '英语']])('桌面选区评论以服务支持的 %s 作为快捷翻译目标',
    (language, languages, label) => withControlledCommentDocument(async ({ host, provider, thread, reply }) => {
      const anchor = { blockId: 'comment_body', offset: 0, length: 4 }
      Object.assign(thread, { scope: 'selection', anchor, blockId: anchor.blockId, anchorStatus: 'bound', quote: '评论原文' })
      provider.translationLanguages = languages
      provider.requestTranslation = vi.fn(async input => ({ ...input, operationId: 'rail-translate', status: 'ready', translatedText: '译文' }))
      await host.loadComments()
      host.toggleCommentSidebar()
      const more = await vi.waitFor(() => {
        const entry = document.querySelector('.is-desktop-sidebar [data-comment-reply-control="more"]')
        expect(entry).not.toBeNull()
        return entry
      })
      more.click()
      const translate = await vi.waitFor(() => {
        const entry = [...document.querySelectorAll('button[role="menuitem"]')].find(node => node.textContent === `翻译为${label}`)
        expect(entry?.disabled).toBe(false)
        return entry
      })
      translate.click()
      await vi.waitFor(() => expect(provider.requestTranslation).toHaveBeenCalledExactlyOnceWith({ threadId: thread.id,
        replyId: reply.id, sourceRevision: reply.replyRevision, targetLanguage: language }))
    }, { config: { layout: { compactHeader: true } } }))
  it('举报仅交给显式宿主端口，未配置或已撤权不伪造导航成功', () => withControlledCommentDocument(async ({ doc, host, session, thread, reply }) => {
    reply.author = { id: 'other', name: '其他人' }; await host.loadComments()
    expect(await host.reportCommentReply(thread.id, reply.id)).toBe(false)
    const action = vi.fn(async () => true); action.supportedActions = ['report-comment']; doc.patchProps({ onDocumentAction: action })
    expect(await host.runCommentMenuItem('report', thread.id, reply.id)).toBe(true)
    expect(action).toHaveBeenCalledWith(Object.freeze({ action: 'report', target: 'comment', documentId: session.documentId, actorId: session.user.id, threadId: thread.id, replyId: reply.id, replyRevision: reply.replyRevision }))
    action.mockResolvedValueOnce(false); expect(await host.reportCommentReply(thread.id, reply.id)).toBe(false)
    session.setProvider('authorization', { getCapabilities: async () => ({ canView: false }) }); await session.refreshCapabilities()
    expect(await host.reportCommentReply(thread.id, reply.id)).toBe(false); expect(action).toHaveBeenCalledTimes(2)
  }))
  it('comment report menu explains missing service and withdrawn permission while allowing self-report', () => withControlledCommentDocument(async ({ doc, host, session, thread, reply }) => {
    reply.author = { id: 'other', name: '其他人' }; await host.loadComments()
    host.toggleCommentSidebar()
    const more = () => document.querySelector('[data-comment-reply-control="more"]')
    const menu = label => [...document.querySelectorAll('[role="menuitem"]')].find(item => item.textContent === label)
    await vi.waitFor(() => expect(more()).not.toBeNull()); more().click()
    await vi.waitFor(() => expect(menu('举报')).toBeDefined())
    expect(menu('举报').getAttribute('aria-disabled')).toBe('true')
    expect(menu('举报').title).toBe('举报服务未接入')
    expect(menu('翻译').getAttribute('aria-disabled')).toBe('true')
    expect(menu('翻译').title).toContain('翻译')
    const action = vi.fn(async () => true); action.supportedActions = ['report-comment']
    doc.patchProps({ onDocumentAction: action })
    await vi.waitFor(() => expect(menu('举报').getAttribute('aria-disabled')).toBe('false'))
    expect(menu('举报').title).toBe('')
    menu('举报').click(); await vi.waitFor(() => expect(action).toHaveBeenCalledOnce())
    reply.author = { ...session.user }; await host.loadComments()
    more().click(); await vi.waitFor(() => expect(menu('举报')).toBeDefined())
    const ownReport = menu('举报')
    // 基线 `COMMENT_REPLY_MENU_ITEMS` 只有 `edit` 带 ownOnly：自己的回复一样可以举报。
    expect(ownReport.getAttribute('aria-disabled')).toBe('false')
    expect(ownReport.title).toBe('')
    ownReport.click(); await vi.waitFor(() => expect(action).toHaveBeenCalledTimes(2))
    session.setProvider('authorization', { getCapabilities: async () => ({ canView: false }) }); await session.refreshCapabilities()
    expect(host.commentMenuDisabledReason({ id: 'report' }, reply)).toBe('当前无权访问评论')
    expect(await host.runCommentMenuItem('report', thread.id, reply.id)).toBe(false)
    expect(action).toHaveBeenCalledTimes(2)
  }))
  it('删除回复等待ack且防重复；失败保留，成功仅删除目标回复', () => withControlledCommentDocument(async ({ host, provider, thread, reply }) => {
    const actual = provider.deleteReply; let finish
    provider.deleteReply = vi.fn(() => new Promise((resolve, reject) => { finish = reject }))
    const pending = host.deleteCommentReply(thread.id, reply.id); expect(await host.deleteCommentReply(thread.id, reply.id)).toBeNull(); expect(provider.deleteReply).toHaveBeenCalledOnce()
    finish(new Error('delete failed')); expect(await pending).toBeNull(); expect(thread.replies[0].tombstone).toBe(false)
    provider.deleteReply = actual; expect(await host.deleteCommentReply(thread.id, reply.id)).toBeTruthy(); expect(thread.replies[0].tombstone).toBe(true)
  }))
})

describe('表格与链接真实评论入口', () => {
  const table = { type: 'table', attrs: { blockId: 'comment_table' }, content: Array.from({ length: 3 }, (_, row) => ({ type: 'tableRow', content: Array.from({ length: 3 }, (_, col) => ({ type: 'tableCell', content: [{ type: 'paragraph', attrs: { blockId: `cell_${row}_${col}` }, content: [{ type: 'text', text: `${'ABC'[col]}${row + 1}` }] }] })) })) }
  function selectRectangle(editor) {
    const cells = []
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'tableCell') cells.push(pos) })
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[0], cells[4])))
  }
  it.each(['text', 'cells'])('批量补号保留 %s 评论草稿和 Provider 等待中的原引用', kind => withCommentDocument(async ({ doc, host, provider }) => {
    const editor = doc.getEditor()
    editor.commands.setContent({ type: 'doc', content: [kind === 'cells' ? table : { type: 'paragraph', attrs: { blockId: 'comment_body' }, content: [{ type: 'text', text: '评论原文' }] },
      ...Array.from({ length: 40 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: '补号正文' }] })),
    ] })
    if (kind === 'cells') selectRectangle(editor)
    else editor.commands.setTextSelection({ from: 1, to: 5 })
    expect(host.openSelectionComment()).toBe(true)
    const quote = host.commentComposerContext.text
    host.setCommentCreateDraft('保留原引用')
    const fixes = []
    editor.state.doc.forEach((node, pos, index) => { if (index > 0) fixes.push({ pos, id: `normalized_tail_${index}` }) })
    const normalized = editor.state.tr
    applyBlockIdFixes(normalized, fixes)
    editor.view.dispatch(normalized)
    expect(host.commentCreateDraft).toBe('保留原引用')
    expect(host.commentComposerContext.bookmark.resolve(editor.state.doc).eq(editor.state.selection)).toBe(true)
    const actual = provider.createThread.bind(provider)
    let complete
    provider.createThread = input => new Promise(resolve => { complete = () => resolve(actual(input)) })
    const pending = host.createCommentFromSelection(host.commentCreateDraft)
    await vi.waitFor(() => expect(complete).toBeTypeOf('function'))
    const again = editor.state.tr
    applyBlockIdFixes(again, fixes.map((fix, index) => ({ ...fix, id: `normalized_again_${index}` })))
    editor.view.dispatch(again)
    expect(host.commentBusy).toBe(true)
    complete()
    const saved = await pending
    expect(saved).toBeTruthy()
    expect(saved.quote).toBe(quote)
    expect(saved.blockId).toBe(kind === 'cells' ? 'comment_table' : 'comment_body')
    expect(host.commentComposerContext).toBeNull()
  }))
  it('矩形评论引用只含所选四格，稳定锚点属于表格而非首格段落', () => withCommentDocument(async ({ doc, host, provider, thread: seed }) => {
    const editor = doc.getEditor()
    editor.commands.setContent({ type: 'doc', content: [table] })
    selectRectangle(editor)
    expect(host.openSelectionComment()).toBe(true)
    expect(host.commentComposerContext.text).toBe('A1 B1 A2 B2')
    host.setCommentCreateDraft('矩形选区评论')
    const thread = await host.createCommentFromSelection(host.commentCreateDraft)
    expect(thread.id).not.toBe(seed.id)
    expect(thread.blockId).toBe('comment_table')
    expect(thread.anchor.blockId).toBe('comment_table')
    expect(thread.anchor.offset + thread.anchor.length).toBeLessThanOrEqual(editor.state.doc.firstChild.content.size)
    const marked = []
    editor.state.doc.descendants(node => { if (node.isText && node.marks.some(mark => mark.type.name === 'comment' && mark.attrs.threadId === thread.id)) marked.push(node.text) })
    expect(marked).toEqual(['A1', 'B1', 'A2', 'B2'])
    const json = doc.getJSON()
    editor.commands.setContent(json)
    await host.loadComments()
    expect(host.commentThreads.find(item => item.id === thread.id).bound).toBe(true)
    expect((await provider.list()).find(item => item.id === thread.id).quote).toBe('A1 B1 A2 B2')
  }))
  it.each(['insert-before', 'replace-table'])('等待评论服务期间 %s 不能把矩形标到旧全文坐标', change => withCommentDocument(async ({ doc, host, provider }) => {
    const editor = doc.getEditor()
    editor.commands.setContent({ type: 'doc', content: [table] })
    selectRectangle(editor)
    let finish
    const create = provider.createThread.bind(provider)
    provider.createThread = input => new Promise(resolve => { finish = async () => resolve(await create(input)) })
    const pending = host.createCommentFromSelection('异步矩形评论')
    if (change === 'insert-before') editor.commands.insertContentAt(0, '<p>新增前文</p>')
    else editor.commands.setContent('<p data-block-id="other_target">替换正文</p>')
    await finish()
    const thread = await pending
    const marked = []
    editor.state.doc.descendants(node => { if (node.isText && node.marks.some(mark => mark.type.name === 'comment')) marked.push(node.text) })
    if (change === 'insert-before') {
      expect(thread).toBeTruthy()
      expect(marked).toEqual(['A1', 'B1', 'A2', 'B2'])
    } else { expect(thread).toBeNull(); expect(marked).toEqual([]) }
  }))
  it.each([
    ['linkEmbed', { href: 'https://www.barenkeji.com', view: 'preview' }, '[网页]'],
    ['bookmark', { url: 'https://www.barenkeji.com', title: '鹊桥每日征婚平台' }, '[网页卡片]'],
  ])('%s 块评论使用飞书固定引用文案', (type, attrs, quote) => withCommentDocument(async ({ doc, host }) => {
    doc.getEditor().commands.setContent({ type: 'doc', content: [{ type, attrs: { ...attrs, blockId: 'link_comment' } }] })
    doc.getEditor().commands.setNodeSelection(0)
    expect(host.openSelectionComment()).toBe(true)
    expect(host.commentComposerContext.text).toBe(quote)
    host.setCommentCreateDraft('链接块评论')
    const thread = await host.createCommentFromSelection(host.commentCreateDraft)
    expect(thread.quote).toBe(quote)
    expect(thread.blockId).toBe('link_comment')
  }))
})

describe('real comment reaction and reply lifecycle', () => {
  it('shows a pending reaction immediately and uses the committed thread without reloading the list', () => withControlledCommentDocument(async ({ host, provider, thread }) => {
    let confirm
    provider.react = vi.fn(() => new Promise(resolve => { confirm = resolve }))
    host.toggleCommentSidebar()
    const reload = vi.spyOn(provider, 'list')
    const reply = thread.replies[0]
    const writing = host.setCommentReaction(thread.id, reply.id, 'thumbsup_v2', true)
    try {
      await vi.waitFor(() => expect(document.querySelector('.lark-doc-comment-reaction')?.getAttribute('aria-pressed')).toBe('true'))
      expect(host.commentThreads[0].threadRevision).toBe('1')
      expect(document.querySelector('.lark-doc-comment-reaction-icon[aria-label="赞"]')?.style.backgroundImage)
        .toContain('data:image/png;base64,')
      expect(document.querySelector('.lark-doc-comment-reaction').textContent).toContain('Alice Reaction QA')
    } finally {
      confirm({ ...thread, threadRevision: '2', replies: [{ ...reply, reactions: [{ emoji: 'thumbsup_v2', count: '1', reactedByMe: true }] }] })
    }
    await writing
    expect(host.commentThreads[0].threadRevision).toBe('2')
    expect(reload).not.toHaveBeenCalled()
  }, { user: { id: 'comment-owner', name: 'Alice Reaction QA' } }))
  it('preserves a confirmed reaction over a read started before it committed', () => withControlledCommentDocument(async ({ host, provider, thread }) => {
    let finish
    provider.list = vi.fn(() => new Promise(resolve => { finish = resolve }))
    const reply = thread.replies[0]
    provider.react = vi.fn(async () => ({ ...thread, threadRevision: '2', replies: [{ ...reply, reactions: [{ emoji: 'thumbsup_v2', count: 1, reactedByMe: true }] }] }))
    const reading = host.loadComments()
    try {
      await host.setCommentReaction(thread.id, reply.id, 'thumbsup_v2', true)
    } finally {
      finish([thread])
    }
    await reading
    expect(host.commentThreads[0].threadRevision).toBe('2')
    expect(host.commentThreads[0].replies[0].reactions[0].reactedByMe).toBe(true)
    expect(provider.list).toHaveBeenCalledOnce()
  }))
  it('skips a second list read when live refresh installed the same confirmed revision first', () => withControlledCommentDocument(async ({ host, provider, thread }) => {
    let confirm
    provider.react = vi.fn(() => new Promise(resolve => { confirm = resolve }))
    const reply = thread.replies[0]
    const updated = { ...thread, threadRevision: '2', replies: [{ ...reply, reactions: [{ emoji: 'thumbsup_v2', count: '1', reactedByMe: true }] }] }
    provider.list = vi.fn(async () => [updated])
    const writing = host.setCommentReaction(thread.id, reply.id, 'thumbsup_v2', true)
    try {
      await host.loadComments()
    } finally {
      confirm(updated)
    }
    expect(await writing).toMatchObject({ threadRevision: '2' })
    expect(provider.list).toHaveBeenCalledOnce()
  }))
  it('rolls back the preview and does not resubmit a rejected reaction', () => withControlledCommentDocument(async ({ host, provider, thread }) => {
    let reject
    provider.react = vi.fn(() => new Promise((_, fail) => { reject = fail }))
    thread.replies[0].reactions = [{ emoji: 'thumbsup_v2', count: '1', reactedByMe: false }]
    await host.loadComments()
    host.toggleCommentSidebar()
    const writing = host.setCommentReaction(thread.id, thread.replies[0].id, 'thumbsup_v2', true)
    try {
      await vi.waitFor(() => expect(document.querySelector('.lark-doc-comment-reaction')?.textContent).toContain('2 人'))
      expect(await host.setCommentReaction(thread.id, thread.replies[0].id, 'thumbsup_v2', true)).toBeNull()
    } finally {
      reject(Object.assign(new Error('limit'), { code: 'PG_COMMENT_REACTION_LIMIT' }))
    }
    expect(await writing).toBeNull()
    await vi.waitFor(() => expect(document.querySelector('.lark-doc-comment-reaction')?.getAttribute('aria-pressed')).toBe('false'))
    expect(document.querySelector('.lark-doc-comment-reaction').textContent).toContain('1 人')
    expect(provider.react).toHaveBeenCalledOnce()
    expect(host.commentMessage).toContain('已达上限')
  }))
  it('keeps an unknown provider reaction read as plain text without injecting markup', () => withCommentDocument(async ({ host, provider }) => {
    const list = provider.list.bind(provider)
    provider.list = async () => { const rows = await list(); rows[0].replies[0].reactions = [{ emoji: 'future_reaction', users: ['comment-owner'] }]; return rows }
    await host.loadComments()
    const chip = await vi.waitFor(() => { const node = document.querySelector('.lark-doc-comment-reaction'); expect(node).not.toBeNull(); return node })
    expect(chip.textContent).toContain('future_reaction'); expect(chip.querySelector('img, svg')).toBeNull()
  }))
  it('025 飞书桌面按下回应入口不直接写入点赞', () => withCommentDocument(async ({ provider }) => {
    await vi.dynamicImportSettled()
    const button = document.querySelector('[data-comment-reaction-trigger]')
    button.closest('.lark-doc').dataset.themePreset = 'feishu'
    const write = vi.spyOn(provider, 'react')
    button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    await vi.waitFor(() => expect(document.querySelector('.lark-doc-comment-reaction-grid button')).not.toBeNull())
    expect(write).not.toHaveBeenCalled()
  }))

  it('125 飞书评论只显示本人成功用过的表情，重置身份清除', () => withCommentDocument(async ({ host, thread, reply }) => {
    host.runCommentReplyControl('emoji', thread.id, reply.id)
    const grid = '.lark-doc-comment-reaction-grid [aria-label="鼓掌"]'
    const recent = () => [...document.querySelectorAll('.lark-doc-comment-reaction-recent button')].map(n => n.getAttribute('aria-label'))
    await vi.waitFor(() => expect(document.querySelector(grid)).not.toBeNull())
    expect(recent()).toEqual([])
    document.querySelector(grid).click()
    await vi.waitFor(() => expect(host.commentReactionRecent).toEqual(['applaud_v2']))
    host.runCommentReplyControl('emoji', thread.id, reply.id)
    await vi.waitFor(() => expect(recent()).toEqual(['鼓掌']))
    host.resetCommentIdentityView()
    expect(host.commentReactionRecent).toEqual([])
  }, { props: { themePreset: 'feishu' } }))

  it('125 已有回应和快捷回应也入列，撤销、失败不改变顺序', () => withCommentDocument(async ({ host, thread, reply }) => {
    await host.setCommentReaction(thread.id, reply.id, 'applaud_v2', true)
    await host.quickCommentReaction(thread.id, reply.id)
    expect(host.commentReactionRecent).toEqual(['thumbsup_v2', 'applaud_v2'])
    await host.setCommentReaction(thread.id, reply.id, 'applaud_v2', false)
    vi.spyOn(host, 'runCommentWrite').mockResolvedValueOnce(null)
    await host.setCommentReaction(thread.id, reply.id, 'heart', true)
    expect(host.commentReactionRecent).toEqual(['thumbsup_v2', 'applaud_v2'])
  }, { props: { themePreset: 'feishu' } }))

  it('125 移动快捷回应保留原字形，重新选择可以撤销', () => withCommentDocument(async ({ host, thread, reply }) => {
    await host.setCommentReaction(thread.id, reply.id, '👏', true)
    await host.setCommentReaction(thread.id, reply.id, '❤️', true)
    expect(host.commentReactionRecent).toEqual(['❤', '👏'])
    host.runCommentReplyControl('emoji', thread.id, reply.id)
    const buttons = () => document.querySelectorAll('.lark-doc-comment-reaction-recent button')
    await vi.waitFor(() => expect(buttons()).toHaveLength(2))
    expect(buttons()[1].textContent).toBe('👏')
    buttons()[1].click()
    await vi.waitFor(() => expect(host.commentThreads.find(item => item.id === thread.id).replies[0].reactions.some(item => item.emoji === '👏' && item.users?.length)).toBe(false))
    expect(host.commentReactionRecent).toEqual(['❤', '👏'])
  }, { props: { themePreset: 'feishu' } }))

  it('125 身份切换后旧回应回执不能写入最近使用', async () => {
    let finish
    const ed = { commentIdentityGeneration: 1, commentAllowed: () => true, closeCommentReaction() {},
      commentThreads: [{ id: 't' }], commentReactionRecent: [], runCommentWrite: () => new Promise(resolve => { finish = resolve }) }
    const task = commentPanelMethods.setCommentReaction.call({ ed }, 't', 'r', 'applaud_v2', true)
    ed.commentIdentityGeneration++
    finish(true)
    await task
    expect(ed.commentReactionRecent).toEqual([])
  })

  it('opens the offline reaction palette and renders persisted reaction chips', () => withCommentDocument(async ({ host, provider, thread, reply }) => {
    await vi.dynamicImportSettled()
    expect(host.commentReactionCatalog).toBeNull()
    host.runCommentReplyControl('emoji', thread.id, reply.id)
    const quick = document.querySelector('.lark-doc-comment-reaction-grid [aria-label="赞"]')
    expect(quick).not.toBeNull()
    await vi.waitFor(() => expect(document.querySelector('[aria-label="评论表情回复"]')).not.toBeNull())
    await vi.waitFor(() => expect(host.commentReactionCatalog?.items).toHaveLength(188))
    const applaud = await vi.waitFor(() => {
      const node = document.querySelector('.lark-doc-comment-reaction-grid [aria-label="鼓掌"]')
      expect(node).not.toBeNull(); return node
    })
    expect(document.querySelectorAll('.lark-doc-comment-reaction-grid button')).toHaveLength(188)
    expect(document.querySelector('.lark-doc-comment-reaction-grid [aria-label="赞"]')).toBe(quick)
    host.closeCommentReaction()
    await vi.waitFor(() => expect(document.querySelector('[aria-label="评论表情回复"]')).toBeNull())
    host.runCommentReplyControl('emoji', thread.id, reply.id)
    expect(document.querySelector('.lark-doc-comment-reaction-grid [aria-label="鼓掌"]')).toBe(applaud)
    applaud.click()
    await vi.waitFor(async () => expect((await provider.list())[0].replies[0].reactions).toEqual([{ emoji: 'applaud_v2', users: ['comment-owner'] }]))
    await vi.waitFor(() => expect(document.querySelector('.lark-doc-comment-reaction')?.disabled).toBe(false)); document.querySelector('.lark-doc-comment-reaction').click()
    await vi.waitFor(async () => expect((await provider.list())[0].replies[0].reactions).toEqual([]))
  }))
  it('quotes the referenced author, preserves an existing draft and passes structured reply metadata', () => withControlledCommentDocument(async ({ host, provider, thread, reply }) => {
    host.setCommentDraft(thread.id, '已有草稿'); host.runCommentReplyControl('quote', thread.id, reply.id)
    expect(host.commentDraftOf(thread.id)).toBe('@我 已有草稿')
    await host.submitCommentDraft(thread.id)
    expect(provider.reply).toHaveBeenCalledWith(expect.objectContaining({ content: '@我 已有草稿', threadId: thread.id,
      replyTo: { commentId: reply.id, authorId: 'comment-owner', authorName: '我' } }))
    expect(host.commentDraftOf(thread.id)).toBe('')
    expect(host.commentReplyTargets[thread.id]).toBeUndefined()
  }))
  it('rejects a late picker after the comment provider changes', () => withCommentDocument(async ({ host, session, thread, reply }) => {
    const pending = host.runCommentReplyControl('emoji', thread.id, reply.id)
    session.setProvider('comments', createMemoryCommentsProvider()); await pending
    expect(host.commentReactionContext).toBeNull(); expect(document.querySelector('[aria-label="评论表情回复"]')).toBeNull()
  }))
  it('retains the reply target when sending only the author mention', () => withControlledCommentDocument(async ({ host, provider, thread, reply }) => {
    host.runCommentReplyControl('quote', thread.id, reply.id); await host.submitCommentDraft(thread.id)
    expect(provider.reply).toHaveBeenCalledWith(expect.objectContaining({ threadId: thread.id,
      replyTo: { commentId: reply.id, authorId: 'comment-owner', authorName: '我' } }))
  }))
  it('keeps the picker during internal scrolling and closes it on document scrolling', () => withCommentDocument(async ({ host, thread, reply }) => {
    host.openCommentReaction(thread.id, reply.id)
    const palette = await vi.waitFor(() => { const node = document.querySelector('.lark-doc-comment-reaction-picker'); expect(node).not.toBeNull(); return node })
    palette.querySelector('.lark-doc-comment-reaction-grid').dispatchEvent(new Event('scroll'))
    expect(host.commentReactionContext).not.toBeNull(); window.dispatchEvent(new Event('scroll')); expect(host.commentReactionContext).toBeNull()
  }))
  it('copies a provider-authorized comment permalink and rechecks its target when opened', () => withControlledCommentDocument(async ({ host, provider, thread }) => {
    const link = `https://docs.example/doc?comment_id=${thread.id}`
    provider.getLink = vi.fn(async () => link)
    provider.openLink = vi.fn(async value => ({ target: { threadId: thread.id, anchorStatus: 'document' }, value }))
    const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard'), writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const toast = vi.spyOn(host, 'showDocumentToast').mockImplementation(() => {})
    try {
      expect(await host.runCommentControl('copyAnchor', thread.id)).toBe(true); expect(writeText).toHaveBeenCalledWith(link)
      expect(toast).toHaveBeenCalledExactlyOnceWith('已复制到剪贴板')
      host.commentActiveThreadId = ''; expect(await host.openCommentLink(link)).toBeTruthy()
      expect(provider.openLink).toHaveBeenCalledWith(link); expect(host.commentActiveThreadId).toBe(thread.id)
    } finally { if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard); else delete navigator.clipboard }
  }))
  it('copies a local comment anchor link and confirms with the same toast', () => withCommentDocument(async ({ host, thread }) => {
    const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard'), writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const toast = vi.spyOn(host, 'showDocumentToast').mockImplementation(() => {})
    try {
      expect(host.copyCommentAnchor(thread.id)).toBe(true)
      expect(writeText).toHaveBeenCalledOnce()
      const url = new URL(writeText.mock.calls[0][0])
      expect(url.searchParams.get('comment_id')).toBe(thread.id)
      expect(url.searchParams.get('comment_type')).toBe('0')
      expect(url.searchParams.get('comment_anchor')).toBe('true')
      await vi.waitFor(() => expect(toast).toHaveBeenCalledExactlyOnceWith('已复制到剪贴板'))
      toast.mockClear()
      writeText.mockRejectedValueOnce(new Error('denied'))
      expect(host.copyCommentAnchor(thread.id)).toBe(true)
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(toast).not.toHaveBeenCalled()
    } finally { if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard); else delete navigator.clipboard }
  }))

  it('rejects late composition events when a replacement provider reuses the same thread id', () => withCommentDocument(async ({ host, session, provider, thread }) => {
    const oldInput = await commentReplyInput()
    oldInput.dispatchEvent(new Event('compositionstart'))
    oldInput.textContent = '旧文档私有组合草稿'
    oldInput.dispatchEvent(new Event('input', { bubbles: true }))
    const nextProvider = createMemoryCommentsProvider({ threads: await provider.list() })
    session.setProvider('comments', nextProvider)
    oldInput.dispatchEvent(new Event('compositionend', { bubbles: true }))
    await host.loadComments()
    const input = await vi.waitFor(async () => {
      const node = await commentReplyInput()
      expect(node).not.toBe(oldInput)
      return node
    })
    expect(input).not.toBe(oldInput)
    expect(input.textContent).toBe('')
    expect(host.commentDraftOf(thread.id)).toBe('')
  }))

  it.each([false, true])('refuses paste ranges that extend outside the reply field (backward=%s)', backward => withCommentDocument(async ({ host, thread }) => {
    host.setCommentDraft(thread.id, 'reply field')
    const input = await commentReplyInput()
    await vi.waitFor(() => expect(input.textContent).toBe('reply field'))
    const outside = document.createElement('span')
    outside.textContent = 'outside editable guard'
    input.parentElement.appendChild(outside)
    const selection = document.getSelection()
    if (backward) selection.setBaseAndExtent(outside.firstChild, 7, input.querySelector('p').firstChild, 2)
    else selection.setBaseAndExtent(input.querySelector('p').firstChild, 2, outside.firstChild, 7)
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => 'safe text' } })
    input.dispatchEvent(paste)
    expect(outside.textContent).toBe('outside editable guard')
    expect(host.commentDraftOf(thread.id)).toBe('reply field')
    expect(input.textContent).toBe('reply field')
  }))
})

/** 造一个只带 comment mark 的文本节点替身。 */
function textNode(text, pos, threadId) {
  return {
    isText: true,
    text,
    nodeSize: text.length,
    marks: threadId ? [{ type: { name: 'comment' }, attrs: { threadId } }] : [],
    attrs: {},
  }
}

/**
 * 把若干 `[text, threadId]` 拼成有 `descendants` 的假文档。
 *
 * 全部文本节点按**同一段落内的连续文本**排布：pos 从 1 起（父节点内 +1），后一段紧贴
 * 前一段末尾。ProseMirror 划词跨 mark 边界时就是这样一串相邻文本节点 —— 合并逻辑
 * 真正要覆盖的就是这种形态（跨段落的片段本来就不该并成一条）。
 */
function fakeDoc(segments) {
  let pos = 1
  const nodes = segments.map(([text, threadId]) => {
    const node = textNode(text, pos, threadId)
    node.start = pos
    pos += text.length
    return node
  })
  return {
    descendants(visit) {
      nodes.forEach((node) => visit(node, node.start))
    },
  }
}

/**
 * 造一个能调 mixin 方法的假 `this`。
 *
 * 必须把 methods 整体摊上去：闸门是两层的（`commentAllowed` → `commentCan`），只塞
 * `session` 会让内层调用 undefined。摊完再覆盖需要的字段（如 `commentAuthor`）。
 */
function mixinCtx(extra) {
  const ctx = { ...commentsMixin.data(), $set: (object, key, value) => { object[key] = value }, $nextTick: () => {}, ...extra }
  const methods = commentsMixin.methods
  Object.keys(methods).forEach((key) => {
    if (typeof ctx[key] !== 'function') ctx[key] = methods[key]
  })
  const panel = { ed: ctx, ...commentPanelMethods }
  Object.keys(commentPanelMethods).forEach(name => { if (typeof ctx[name] !== 'function') ctx[name] = (...args) => panel[name](...args) })
  return ctx
}

describe('comment provider response identity', () => {
  it('publishes a new reply from the current durable receipt without waiting for a list reload', async () => {
    const prior = { id: 'thread', threadRevision: '1', replies: [{ id: 'root' }] }
    const receipt = { ...prior, threadRevision: '2', replies: [...prior.replies, { id: 'saved', author: { id: 'me' }, content: '回复正文' }] }
    let complete
    const provider = { isRemote: true, reply: () => new Promise(resolve => { complete = resolve }) }
    const ctx = mixinCtx({ session: { can: () => true, getProvider: () => provider }, commentSourceThreads: [prior],
      updateCommentPanels: vi.fn(), syncCommentImages: vi.fn(), refreshCommentDecorations: vi.fn(), loadComments: vi.fn(async () => []) })
    const pending = ctx.runCommentWrite('reply', { threadId: 'thread', author: { id: 'me' }, content: '回复正文' }, 'replyToComment')
    expect(ctx._commentReplySending?.threadId).toBe('thread')
    complete(receipt)
    expect(await pending).toBe(receipt)
    expect(ctx.commentSourceThreads).toEqual([receipt])
    expect(ctx.syncCommentImages).toHaveBeenCalledOnce()
    expect(ctx.refreshCommentDecorations).toHaveBeenCalledOnce()
    expect(ctx.loadComments).not.toHaveBeenCalled()
    expect(ctx._commentReplySending).toBeNull()
  })

  it.each(['1', '2'])('refreshes when receipt revision %s lacks a new reply with repeated content', async (threadRevision) => {
    const prior = { id: 'thread', threadRevision: '1', replies: [{ id: 'root', author: { id: 'me' }, content: '回复正文' }] }
    const incomplete = { ...prior, threadRevision }
    const provider = { isRemote: true, reply: async () => incomplete }
    const ctx = mixinCtx({ session: { can: () => true, getProvider: () => provider }, commentSourceThreads: [prior],
      updateCommentPanels: vi.fn(), loadComments: vi.fn(async () => []) })
    expect(await ctx.runCommentWrite('reply', { threadId: 'thread', author: { id: 'me' }, content: '回复正文' }, 'replyToComment')).toBe(incomplete)
    expect(ctx.commentSourceThreads).toEqual([prior])
    expect(ctx.loadComments).toHaveBeenCalledOnce()
  })

  it('acknowledges a successful reply even when subsequent list refresh fails', async () => {
    const provider = { reply: vi.fn(async () => ({ id: 'saved' })) }
    const ctx = mixinCtx({ session: { can: () => true, getProvider: () => provider }, commentAuthor: { id: 'me' }, commentDrafts: { thread: '正文' }, $set: (object, key, value) => { object[key] = value }, loadComments: vi.fn(async () => { throw new Error('refresh failed') }) })
    expect(await ctx.submitCommentDraft('thread')).toEqual({ id: 'saved' })
    expect(ctx.commentDrafts.thread).toBe('')
    expect(ctx.commentMessage).toContain('已提交')
    await ctx.submitCommentDraft('thread')
    expect(provider.reply).toHaveBeenCalledTimes(1)
  })
  it('does not pretend to delete when the provider cannot persist deletion', async () => {
    const threads = [{ id: 'thread', replies: [{ id: 'reply', content: '保留' }] }]
    const ctx = mixinCtx({ session: { can: () => true, getProvider: () => ({ list: async () => threads }) }, commentThreads: threads })
    expect(await ctx.deleteCommentReply('thread', 'reply')).toBeNull()
    expect(ctx.commentThreads).toBe(threads)
    expect(ctx.commentMessage).toContain('不支持')
  })

  it('does not clear a new draft typed while its previous reply is being sent', async () => {
    let complete
    const provider = { reply: () => new Promise(resolve => { complete = resolve }) }
    const ctx = mixinCtx({ session: { can: () => true, getProvider: () => provider }, commentAuthor: { id: 'me' }, commentDrafts: { thread: '已发内容' }, $set: (object, key, value) => { object[key] = value }, loadComments: vi.fn(async () => []) })
    const pending = ctx.submitCommentDraft('thread')
    ctx.commentDrafts.thread = '新的草稿'
    complete({ id: 'reply' })
    expect(await pending).toEqual({ id: 'reply' })
    expect(ctx.commentDrafts.thread).toBe('新的草稿')
  })

  it('clears the submitted reply and image while preserving an attachment added during the request', async () => {
    let complete
    const provider = { supportsAttachments: true, reply: vi.fn(() => new Promise(resolve => { complete = resolve })) }
    const sent = { id: 'sent', status: 'ready', url: '/sent.png' }
    const added = { id: 'added', status: 'uploading', name: 'new.png' }
    const controller = new AbortController()
    const ctx = mixinCtx({ session: { can: () => true, getProvider: () => provider }, commentAuthor: { id: 'me' },
      commentDrafts: { thread: '已发内容' }, commentImageDrafts: { thread: [sent] }, loadComments: vi.fn(async () => []) })
    const pending = ctx.submitCommentDraft('thread')
    expect(ctx.commentCanUploadImage('thread')).toBe(true)
    ctx.commentImageDrafts.thread = [sent, added]
    ctx._commentAttachmentTasks = new Map([['added', { scope: 'thread', controller }]])
    complete({ id: 'reply' })
    await pending
    expect(provider.reply.mock.calls[0][0].attachments).toEqual([{ url: '/sent.png', name: '' }])
    expect(ctx.commentDraftOf('thread')).toBe('')
    expect(ctx.commentDraftImages('thread')).toEqual([added])
    expect(controller.signal.aborted).toBe(false)
  })

  it('preserves the next document comment draft when an earlier submission completes', async () => {
    let complete
    const provider = { createThread: vi.fn(() => new Promise(resolve => { complete = resolve })) }
    const ctx = mixinCtx({ session: { can: () => true, getProvider: () => provider },
      commentAuthor: { id: 'me' }, commentDocumentDraft: '第一条全文评论',
      loadComments: vi.fn(async () => []), activateComment: vi.fn() })
    const pending = ctx.submitDocumentComment('document')
    ctx.setCommentDocumentDraft('下一条全文评论')
    complete({ id: 'thread' })
    await pending
    expect(provider.createThread.mock.calls[0][0].content).toBe('第一条全文评论')
    expect(ctx.commentDocumentDraft).toBe('下一条全文评论')
  })

  it.each(['same reply', 'another reply'])('preserves newer edits to %s after an earlier save completes', async (target) => {
    let complete
    const provider = { editReply: vi.fn(() => new Promise(resolve => { complete = resolve })) }
    const replies = [{ id: 'first', content: '第一条' }, { id: 'second', content: '第二条' }]
    const ctx = mixinCtx({ session: { can: () => true, getProvider: () => provider },
      commentAuthor: { id: 'me' }, commentThreads: [{ id: 'thread', replies }], loadComments: vi.fn(async () => []) })
    ctx.beginEditComment('thread', 'first')
    ctx.setCommentEditContent('保存时的文字')
    const pending = ctx.saveEditedComment()
    const replyId = target === 'same reply' ? 'first' : 'second'
    if (replyId === 'second') ctx.beginEditComment('thread', replyId)
    ctx.setCommentEditContent('继续编辑的新草稿')
    complete({ id: 'first' })
    await pending
    expect(provider.editReply.mock.calls[0][0]).toMatchObject({ replyId: 'first', content: '保存时的文字' })
    expect(ctx.commentEditingReply?.replyId).toBe(replyId)
    expect(ctx.commentEditContent).toBe('继续编辑的新草稿')
  })

  it.each(['newer-load', 'provider', 'session', 'destroy'])('does not paint a late list after %s', async action => {
    let complete
    const provider = { list: vi.fn().mockImplementationOnce(() => new Promise(resolve => { complete = resolve }))
      .mockResolvedValue([{ id: 'fresh-thread', blockId: 'b-fresh' }]) }
    const session = { getProvider: () => provider }
    const ctx = mixinCtx({ session, editor: { state: { doc: fakeDoc([]) } }, commentThreads: [], updateCommentPanels: vi.fn() })
    const pending = ctx.loadComments()
    if (action === 'provider') session.getProvider = () => ({ list: async () => [] })
    if (action === 'session') ctx.session = { getProvider: () => provider }
    if (action === 'destroy') ctx.editor.isDestroyed = true
    if (action === 'newer-load') await ctx.loadComments()
    complete([{ id: 'old-thread', blockId: 'b-old' }])
    await pending
    expect(ctx.commentThreads.map(thread => thread.id)).toEqual(action === 'newer-load' ? ['fresh-thread'] : [])
    expect(ctx.updateCommentPanels).toHaveBeenCalledTimes(action === 'newer-load' ? 1 : 0)
  })
})

describe('comment mark 契约', () => {
  it('mark 名与 inclusive 都是写死的，改了会让旧文档里的高亮跟着新打字延伸', () => {
    expect(LarkDocComment.name).toBe('comment')
    // Tiptap 把 create() 的入参留在 `.config` 上（不是 `.options`），与 addAttributes 同源。
    expect(LarkDocComment.config.inclusive).toBe(false)
  })

  it('属性只有 threadId，不带坐标（05 §5.5⑥：位置走 blockId + 块内偏移）', () => {
    const attrs = LarkDocComment.config.addAttributes.call({})
    expect(Object.keys(attrs)).toEqual(['threadId'])
  })

  it('normalizeComment 给空 threadId 兜一个本地 id，非空则原样返回', () => {
    expect(normalizeComment({ threadId: 't-1' }).threadId).toBe('t-1')
    expect(normalizeComment({}).threadId).not.toBe('')
    expect(normalizeComment(null).threadId).not.toBe('')
  })

  it('readComment 只认 comment mark；commentMarkOf 取第一条', () => {
    const mark = { type: { name: 'comment' }, attrs: { threadId: 't-9' } }
    expect(readComment(mark).threadId).toBe('t-9')
    expect(readComment({ type: { name: 'bold' }, attrs: {} })).toBeNull()
    const node = { marks: [{ type: { name: 'bold' }, attrs: {} }, mark] }
    expect(commentMarkOf(node)).toBe(mark)
    expect(commentMarkOf({ marks: [] })).toBeNull()
  })
})

describe('collectComments / commentRanges / commentAt', () => {
  it('同 threadId 且位置相邻的片段合并成一条（划词跨 mark 边界会被拆成多个文本节点）', () => {
    const doc = fakeDoc([['第一段', 't-1'], ['接着', 't-1'], ['别的', 't-2']])
    const items = collectComments(doc)
    expect(items).toHaveLength(2)
    expect(items[0].threadId).toBe('t-1')
    expect(items[0].text).toBe('第一段接着')
    // 相邻文本节点之间不留空位：上一条的 to 就是下一条的 from。
    expect(items[0].to).toBe(items[1].from)
  })

  it('同 threadId 但中间隔着别的文本时不合并（两段各自成条）', () => {
    const doc = fakeDoc([['甲', 't-1'], ['夹', 't-2'], ['乙', 't-1']])
    expect(collectComments(doc)).toHaveLength(3)
  })

  it('结果按文档序，不按 threadId 排序', () => {
    const doc = fakeDoc([['一', 't-2'], ['二', 't-1']])
    expect(collectComments(doc).map((item) => item.threadId)).toEqual(['t-2', 't-1'])
  })

  it('commentRanges 只返回该 threadId 的区间', () => {
    const doc = fakeDoc([['甲', 't-1'], ['乙', 't-2'], ['丙', 't-1']])
    expect(commentRanges(doc, 't-1')).toHaveLength(2)
    expect(commentRanges(doc, 't-3')).toEqual([])
  })

  it('commentAt：to 是开区间（光标停在标记末尾不算「在评论里」）', () => {
    const doc = fakeDoc([['甲乙丙', 't-1']])
    const [range] = commentRanges(doc, 't-1')
    expect(commentAt(doc, range.from)).toBe('t-1')
    expect(commentAt(doc, range.to - 1)).toBe('t-1')
    expect(commentAt(doc, range.to)).toBe('')
    expect(commentAt(doc, range.from - 1)).toBe('')
  })

  it('空文档 / 替身不合规时不抛', () => {
    expect(collectComments(null)).toEqual([])
    expect(collectComments({})).toEqual([])
    expect(commentAt(null, 0)).toBe('')
  })
})

describe('面板几何常量与高度', () => {
  it('宽度恒定 270、x 常驻 1214（04 §3.1④）', () => {
    expect(COMMENT_PANEL.width).toBe(270)
    expect(COMMENT_PANEL.x).toBe(1214)
    expect(COMMENT_PANEL.headerWidth).toBe(268)
    expect(COMMENT_PANEL.headerHeight).toBe(35)
    expect(COMMENT_PANEL.replyHeight).toBe(61)
    expect(COMMENT_PANEL.buttonGroupWidth).toBe(96)
  })

  it('三态高度：空 150 / 输入中 238 / 已提交 1 条 156', () => {
    expect(commentPanelHeight(0, false)).toBe(COMMENT_HEIGHTS.empty)
    expect(commentPanelHeight(1, true)).toBe(COMMENT_HEIGHTS.drafting)
    expect(commentPanelHeight(1, false)).toBe(COMMENT_HEIGHTS.submittedOne)
  })

  it('每条新增回复 +61（旧记 55 已作废）', () => {
    expect(commentPanelHeight(2, false) - commentPanelHeight(1, false)).toBe(61)
    expect(commentPanelHeight(3, true) - commentPanelHeight(2, true)).toBe(61)
  })

  it('头部六控件的顺序不可颠倒；回复行菜单四项顺序固定', () => {
    expect(COMMENT_CONTROL_IDS).toEqual(['go-next', 'go-previous', 'split', 'copyAnchor', 'resolve', 'more'])
    expect(COMMENT_REPLY_MENU_IDS).toEqual(['edit', 'translate', 'delete', 'report'])
  })
})

describe('bindThreads（块没了只降级，不吸附）', () => {
  it('没有评论时不扫描文档', () => {
    const doc = { descendants() { throw new Error('无评论不应扫描全文') } }
    expect(bindThreads(doc, [], plainAnchorCodec)).toEqual([])
    expect(bindThreads(doc, undefined, plainAnchorCodec)).toEqual([])
  })
  it('块还在就是 bound，块被删只标 unbound —— 绝不就近挂到别的块', () => {
    const threads = [
      { id: 't-1', blockId: 'b-1', replies: [] },
      { id: 't-2', blockId: 'b-gone', replies: [] },
    ]
    const result = bindThreads(['b-1', 'b-2'], threads, plainAnchorCodec)
    expect(result).toHaveLength(2)
    expect(result[0].bound).toBe(true)
    expect(result[1].bound).toBe(false)
    // 降级的那条 blockId 必须原样留着，不能变成 b-1 / b-2。
    expect(result[1].blockId).toBe('b-gone')
  })

  it('脏条目（null / 数组）被过滤，不抛', () => {
    expect(bindThreads(['b-1'], [null, 42, []], plainAnchorCodec)).toEqual([])
  })

  it('不改入参（Provider 的返回值常被直接丢进来）', () => {
    const threads = [{ id: 't-1', blockId: 'b-1', replies: [] }]
    bindThreads(['b-1'], threads, plainAnchorCodec)
    expect(threads[0].bound).toBeUndefined()
  })

  it('传 ProseMirror 文档时从文档里抽 blockId 集合', () => {
    const doc = {
      descendants(visit) {
        visit({ attrs: { blockId: 'b-1' } }, 1)
        visit({ attrs: {} }, 3)
        visit({ attrs: { blockId: '' } }, 5)
      },
    }
    expect(Array.from(documentBlockIds(doc))).toEqual(['b-1'])
  })
})

describe('resolveAnchorCodec（core 不 import yjs，靠注入）', () => {
  const fakeYdoc = { get: () => ({}) }

  it('没注入工厂 → plain（单机模式的合法路径）', () => {
    expect(resolveAnchorCodec(null, {})).toBe(plainAnchorCodec)
    expect(resolveAnchorCodec(null)).toBe(plainAnchorCodec)
  })

  it('注入了工厂但拿不到 ydoc → 仍是 plain，不抛', () => {
    const factory = () => ({ encode: (a) => a, decode: (p) => p })
    expect(resolveAnchorCodec({ state: { plugins: [] } }, { createYjsCodec: factory })).toBe(plainAnchorCodec)
  })

  it('工厂抛错也退回 plain，不让「加一条评论」整体失败', () => {
    const factory = () => { throw new Error('yjs 未安装') }
    expect(resolveAnchorCodec(null, { createYjsCodec: factory, ydoc: fakeYdoc })).toBe(plainAnchorCodec)
  })

  it('拿到 ydoc 时用工厂产出的 codec', () => {
    const codec = { encode: (a) => a, decode: (p) => p }
    const factory = (options) => {
      expect(options.ydoc).toBe(fakeYdoc)
      return codec
    }
    const result = resolveAnchorCodec(null, { createYjsCodec: factory, ydoc: fakeYdoc })
    expect(result).not.toBe(plainAnchorCodec)
    expect(typeof result.encode).toBe('function')
  })

  it('collabYdocOf 只认 y-sync 插件，其它插件带 .doc 也不算协同文档', () => {
    const ydoc = { get: () => ({}) }
    const editor = {
      state: {
        plugins: [
          { spec: { key: { key: 'otherPlugin' } }, getState: () => ({ doc: ydoc }) },
          { spec: { key: { key: 'y-sync$' } }, getState: () => ({ binding: { doc: ydoc } }) },
        ],
      },
    }
    expect(collabYdocOf(editor)).toBe(ydoc)
    expect(collabYdocOf({ state: { plugins: [] } })).toBeNull()
    expect(collabYdocOf(null)).toBeNull()
    // 插件状态里没有 Y.Doc 形态（没有 get）→ 不算。
    expect(collabYdocOf({
      state: { plugins: [{ spec: { key: { key: 'y-sync$' } }, getState: () => ({ binding: { doc: {} } }) }] },
    })).toBeNull()
  })
})

describe('partitionCommentThreads 复用数据层判定（不另写一份）', () => {
  it('bound / unbound 与 partitionThreads 一致', () => {
    const threads = [
      { id: 't-1', blockId: 'b-1', replies: [] },
      { id: 't-2', blockId: 'b-x', replies: [] },
    ]
    const result = partitionCommentThreads(threads, ['b-1'])
    expect(result.bound.map((item) => item.id)).toEqual(['t-1'])
    expect(result.unbound.map((item) => item.id)).toEqual(['t-2'])
  })
})

describe('capability 闸门（只走 capability，不自判角色）', () => {
  it('动作 → capability 的映射表', () => {
    expect(COMMENT_GATES.create).toBe('canComment')
    expect(COMMENT_GATES.reply).toBe('canComment')
    expect(COMMENT_GATES.remove).toBe('canComment')
    expect(COMMENT_GATES.resolve).toBe('canResolveComment')
    expect(COMMENT_GATES.reopen).toBe('canResolveComment')
  })

  it('不在表里的动作返回空串 —— 别默认放行', () => {
    expect(commentGate('copyAnchor')).toBe('')
    expect(commentGate('')).toBe('')
  })

  it('没配 session 时保留默认 capability，但创建仍要求真实评论服务', () => {
    const ctx = mixinCtx({ session: null })
    expect(ctx.commentCan('canComment')).toBe(true)
    expect(ctx.commentAllowed('create')).toBe(false)
  })

  it('canComment=false 时建/回复/删除都被拦，解决仍走自己的钥匙', () => {
    const ctx = mixinCtx({ session: { can: (cap) => cap !== 'canComment' } })
    expect(ctx.commentAllowed('create')).toBe(false)
    expect(ctx.commentAllowed('reply')).toBe(false)
    expect(ctx.commentAllowed('remove')).toBe(false)
    expect(ctx.commentAllowed('resolve')).toBe(true)
  })

  it('canResolveComment=false 只拦解决/重开，不拦回复', () => {
    const ctx = mixinCtx({ session: { can: (cap) => cap !== 'canResolveComment' } })
    expect(ctx.commentAllowed('resolve')).toBe(false)
    expect(ctx.commentAllowed('reopen')).toBe(false)
    expect(ctx.commentAllowed('reply')).toBe(true)
  })

  it('无权限时写操作直接返回 null，不落任何状态', async () => {
    let replied = 0
    const ctx = mixinCtx({
      session: { can: () => false, getProvider: () => ({ reply: async () => { replied += 1 } }) },
      commentDrafts: { 't-1': '你好' },
    })
    expect(await ctx.submitCommentDraft('t-1')).toBeNull()
    expect(replied).toBe(0)
    expect(await ctx.resolveComment('t-1')).toBeNull()
  })

  it('草稿写了字但无 canComment 时，setCommentDraft 不写草稿', () => {
    const written = {}
    const ctx = mixinCtx({ session: { can: () => false }, commentDrafts: {}, $set: (o, k, v) => { written[k] = v } })
    ctx.setCommentDraft('t-1', '文本')
    expect(ctx.commentDrafts['t-1']).toBeUndefined()
    expect(written['t-1']).toBeUndefined()
  })
})

describe('面板取值纯函数', () => {
  it('草稿：没写过是空串（空串 = 不浮出取消/发送）', () => {
    expect(commentDraftText({}, 't-1')).toBe('')
    expect(commentDraftText({ 't-1': '' }, 't-1')).toBe('')
    expect(commentDraftText({ 't-1': 'abc' }, 't-1')).toBe('abc')
    expect(commentDraftText(null, 't-1')).toBe('')
    expect(commentDraftText({ 't-1': 42 }, 't-1')).toBe('')
  })

  it('相对时间：刚刚 / N 分钟前 / N 小时前 / M-D', () => {
    const now = new Date(2026, 9, 27, 12, 0, 0).getTime()
    expect(commentRelativeTime(now, now)).toBe('刚刚')
    expect(commentRelativeTime(now, now - 59000)).toBe('刚刚')
    expect(commentRelativeTime(now, now - 120000)).toBe('2 分钟前')
    expect(commentRelativeTime(now, now - 7200000)).toBe('2 小时前')
    expect(commentRelativeTime(now, new Date(2026, 9, 25, 8, 0, 0).getTime())).toBe('10-25')
    expect(commentRelativeTime(now, 0)).toBe('')
  })

  it('菜单可见性：编辑只给自己的；当前源界面也允许打开自己评论的举报页', () => {
    const ctx = mixinCtx({ commentAuthor: { id: 'u-1', name: '我' } })
    const visible = ctx.commentMenuVisible.bind(ctx)
    const mine = { author: { id: 'u-1' } }
    const other = { author: { id: 'u-2' } }
    expect(visible({ id: 'edit' }, mine)).toBe(true)
    expect(visible({ id: 'edit' }, other)).toBe(false)
    expect(visible({ id: 'report' }, other)).toBe(true)
    expect(visible({ id: 'report' }, mine)).toBe(true)
    expect(visible({ id: 'delete' }, other)).toBe(true)
    // 作者 id 缺失时不能编辑。
    expect(visible({ id: 'edit' }, { author: { id: '' } })).toBe(false)
  })

  it('头部按钮禁用：到头灰掉，无权限灰掉，其余不灰', () => {
    const ctx = mixinCtx({
      commentPanels: [{ id: 't-1' }, { id: 't-2' }],
      session: { can: () => false },
    })
    expect(ctx.commentControlDisabled('go-previous', 't-1')).toBe(true)
    expect(ctx.commentControlDisabled('go-next', 't-2')).toBe(true)
    expect(ctx.commentControlDisabled('go-next', 't-1')).toBe(false)
    expect(ctx.commentControlDisabled('resolve', 't-1')).toBe(true)
    // 「更多」是本地 UI 态（私有评论开关），不看 capability —— 无权限也不灰。
    expect(ctx.commentControlDisabled('more', 't-1')).toBe(false)
    // 不在面板里的线程：跳转键灰掉。
    expect(ctx.commentControlDisabled('go-next', 't-9')).toBe(true)
  })
})

it('019 上下条定位同段内的对应锚点，越界保持原位', () => {
  const anchors = ['a', 'b'].map(id => ({ id, bound: true, blockId: 'same' }))
  const ctx = { commentNavigationThreads: () => anchors, activateComment: vi.fn(), scrollCommentIntoView: vi.fn() }
  commentsMixin.methods.goComment.call(ctx, 'a', 1)
  commentsMixin.methods.goComment.call(ctx, 'b', 1)
  expect(ctx.scrollCommentIntoView.mock.calls).toEqual([['same', 'b']])
  commentsMixin.methods.goComment.call(ctx, 'b', -1)
  expect(ctx.scrollCommentIntoView).toHaveBeenLastCalledWith('same', 'a')
})

it('019 只有当前桌面评论解决成功才归顶', async () => {
  const root = document.createElement('div')
  root.dataset.themePreset = 'feishu'
  root.innerHTML = '<div class="lark-doc-comment-layer is-desktop-sidebar"></div>'
  const rail = root.firstChild
  rail.scrollTop = 320
  const ctx = { $refs: { root }, commentAllowed: () => true, syncCommentMarkState: vi.fn(),
    runCommentWrite: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'a' }) }
  await commentsMixin.methods.resolveComment.call(ctx, 'a')
  expect(rail.scrollTop).toBe(320)
  await commentsMixin.methods.resolveComment.call(ctx, 'a')
  expect(rail.scrollTop).toBe(0)
})
