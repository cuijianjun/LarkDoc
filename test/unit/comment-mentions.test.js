import { describe, expect, it, vi } from 'vitest'
import { normalizeCommentMentions, commentDraftDocument, serializeCommentDocument, commentMentionSegments, commentRichContentSegments } from '../../src/core/comments/mentions'
import commentsMixin from '../../src/components/lark-doc/editor/commentsMixin'
import { commentPanelMethods, commentPanelComputed } from '../../src/components/lark-doc/editor/commentPanelView'
import { normalizeReply } from '../../src/core/comments/thread'
import { createMemoryCommentsProvider } from '../../src/core/comments/memory-provider'

describe('document mention lookup state', () => {
  const pickerHost = () => ({
    ...commentsMixin.data(), ...commentsMixin.methods, commentRemote: true,
    commentCan: () => true, commentAllowed: () => true,
    $set: (object, key, value) => { object[key] = value },
    session: { documentId: 'source', user: { id: 'alice' }, resolveMentions: vi.fn(async () => ({
      status: 'resolved', candidates: [{ principalId: 'bob', displayName: 'Bob' }, { principalId: 'lin', displayName: '林' }],
    })) },
  })
  it('056 回复 [[ 仅查文档，保留前后提及及 UTF-16 偏移', async () => {
    const vm = pickerHost()
    vm.onDocumentAction = vi.fn(async () => ({ status: 'resolved', candidates: [{ docId: 'p', displayName: '计划' }] }))
    const draft = '😀 @甲 [[Pl @乙'
    vm.setCommentDraft('thread', draft, [{ principalId: 'a', from: 3, to: 5 }, { principalId: 'b', from: 11, to: 13 }])
    await vm.updateCommentMentionPicker('thread', draft, 10)
    expect(vm.onDocumentAction).toHaveBeenCalledWith({ action: 'resolve-document-references', query: 'Pl', sourceDocumentId: 'source', actorId: 'alice' })
    expect(vm.session.resolveMentions).not.toHaveBeenCalled()
    expect(vm.commentMentionKeydown('thread', 'Enter')).toBe(true)
    expect(vm.commentDrafts.thread).toBe('😀 @甲 计划 @乙')
    expect(vm.commentDraftReferences.thread).toEqual([{ from: 6, to: 8, docId: 'p' }])
    expect(vm.commentDraftMentions.thread).toEqual([{ principalId: 'a', from: 3, to: 5 }, { principalId: 'b', from: 9, to: 11 }])
  })
  it('056 连写 @甲[[计划 只替换最后的引用', async () => {
    const vm = pickerHost()
    vm.onDocumentAction = async () => ({ status: 'resolved', items: [{ docId: 'p', name: '计划书' }] })
    vm.setCommentDraft('thread', '@甲[[计划', [{ principalId: 'a', from: 0, to: 2 }])
    await vm.updateCommentMentionPicker('thread', '@甲[[计划')
    expect(vm.session.resolveMentions).not.toHaveBeenCalled()
    vm.commentMentionKeydown('thread', 'Enter')
    expect(vm.commentDrafts.thread).toBe('@甲计划书')
    expect(vm.commentDraftMentions.thread).toEqual([{ principalId: 'a', from: 0, to: 2 }])
  })
  it('057 单条回复编辑失权后保留原草稿', async () => {
    const vm = pickerHost()
    vm.commentEditingReply = { threadId: 't', replyId: 'r' }
    vm.commentEditContent = '@'
    await vm.updateDocumentMentionPicker('edit/t/r', '@')
    vm.commentAllowed = (action, thread, reply) => !(action === 'edit' && thread === 't' && reply === 'r')
    expect(vm.chooseDocumentMention(vm.commentMentionPicker.candidates[0])).toBe(false)
    expect(vm.commentEditContent).toBe('@')
  })
  it('058 原操作已明确拒绝时保留同次查询的可读文档', async () => {
    const vm = pickerHost()
    const provider = { searchDocuments: async () => ({ items: [{ docId: 'p' }] }) }
    vm.session.getProvider = () => provider
    vm.session.resolveMentions.mockRejectedValueOnce({ status: 'unknown', operationId: 'original' })
    vm.session.queryMentionResolution = vi.fn().mockRejectedValue({ status: 'rejected', operationId: 'original' })
    await vm.updateDocumentMentionPicker('document', '@')
    await vm.retryCommentMentionPicker('document')
    expect(vm.commentMentionPicker).toMatchObject({ status: 'ready', candidates: [{ docId: 'p' }] })
    expect(vm.session.resolveMentions).toHaveBeenCalledOnce()
  })
  it('056 回复支持仅有目录服务的文档查询，取消和换宿主丢弃迟到结果', async () => {
    const vm = pickerHost()
    let finish
    delete vm.session.resolveMentions
    const provider = { searchDocuments: vi.fn(async () => ({ items: [{ docId: 'p', displayName: '计划' }] })) }
    vm.session.getProvider = () => provider
    vm.setCommentDraft('thread', '[[计')
    await vm.updateCommentMentionPicker('thread', '[[计')
    expect(vm.commentMentionPicker?.status).toBe('ready')
    expect(vm.commentMentionKeydown('thread', 'Escape')).toBe(true)
    vm.onDocumentAction = () => new Promise(resolve => { finish = resolve })
    const pending = vm.updateCommentMentionPicker('thread', '[[计')
    vm.onDocumentAction = null
    finish({ status: 'resolved', items: [{ docId: 'secret' }] })
    await pending
    expect(vm.commentMentionPicker?.candidates || []).toEqual([])
    expect(vm.commentDrafts.thread).toBe('[[计')
  })
  it.each(['document','selection','edit/thread/reply','reply'])('057 %s 选中前复核会话和原输入位置', async scope => {
    const vm = pickerHost()
    const reply = scope === 'reply'
    const set = text => {
      if (reply) vm.setCommentDraft('thread', text)
      else if (scope === 'selection') vm.commentCreateDraft = text
      else if (scope === 'document') vm.commentDocumentDraft = text
      else vm.commentEditContent = text
    }
    const search = () => reply ? vm.updateCommentMentionPicker('thread','@') : vm.updateDocumentMentionPicker(scope,'@')
    const choose = () => reply ? vm.chooseCommentMention(vm.commentMentionPicker.candidates[0]) : vm.chooseDocumentMention(vm.commentMentionPicker.candidates[0])
    set('@')
    await search()
    set('新草稿')
    expect(choose()).toBe(false)
    set('@')
    await search()
    vm.session._authorizationGeneration = 2
    expect(choose()).toBe(false)
    await search()
    const key = value => reply ? vm.commentMentionKeydown('thread', value) : vm.documentMentionKeydown(scope, value)
    key('ArrowDown')
    expect(key('Enter')).toBe(true)
    expect(vm.commentMentionPicker).toBeNull()
  })
  it('058 无编号的拒绝无法证明原操作已结束，保留原编号继续查', async () => {
    const vm = pickerHost()
    vm.session.resolveMentions.mockRejectedValueOnce({ status: 'unknown', operationId: 'original' })
    vm.session.queryMentionResolution = vi.fn().mockRejectedValue({ status: 'rejected' })
    await vm.updateDocumentMentionPicker('document', '@')
    await vm.retryCommentMentionPicker('document')
    expect(vm.commentMentionPicker).toMatchObject({ status: 'unknown', operationId: 'original' })
    await vm.retryCommentMentionPicker('document')
    expect(vm.session.resolveMentions).toHaveBeenCalledOnce()
    expect(vm.session.queryMentionResolution).toHaveBeenCalledTimes(2)
  })
  it('058 无编号的 blocked 不能再次提交，有编号的只查原操作，明确拒绝后可重新查询', async () => {
    const vm = pickerHost()
    vm.session.resolveMentions.mockRejectedValueOnce({ status: 'blocked' })
      .mockResolvedValueOnce({ status: 'blocked', operationId: 'original' })
    vm.session.queryMentionResolution = vi.fn(async () => ({ status: 'rejected', operationId: 'original' }))
    await vm.updateDocumentMentionPicker('document', '@')
    await vm.retryCommentMentionPicker('document')
    expect(vm.session.resolveMentions).toHaveBeenCalledOnce()
    await vm.updateDocumentMentionPicker('document', '@')
    await vm.retryCommentMentionPicker('document')
    expect(vm.session.queryMentionResolution).toHaveBeenCalledWith({ operationId: 'original' })
    expect(vm.commentMentionPicker.operationId).toBeNull()
    await vm.retryCommentMentionPicker('document')
    expect(vm.session.resolveMentions).toHaveBeenCalledTimes(3)
    expect(vm.commentMentionPicker.status).toBe('ready')
  })
  it('058 人员回执丢失时保留文档候选与原操作，拒绝不匹配的查询回执', async () => {
    const vm = pickerHost()
    const provider = { searchDocuments: async () => ({ items: [{ docId: 'p', displayName: '计划' }] }) }
    vm.session.getProvider = () => provider
    vm.session.resolveMentions.mockRejectedValueOnce({ status: 'unknown', operationId: 'original' })
    vm.session.queryMentionResolution = vi.fn(async () => ({ status: 'resolved', operationId: 'original', candidates: [{ principalId: 'a' }] }))
      .mockResolvedValueOnce({ status: 'resolved', operationId: 'other', candidates: [{ principalId: 'wrong' }] })
    await vm.updateDocumentMentionPicker('document', '@')
    expect(vm.commentMentionPicker.status).toBe('unknown')
    expect(vm.commentMentionPicker.candidates[0].docId).toBe('p')
    await vm.retryCommentMentionPicker('document')
    expect(vm.commentMentionPicker.operationId).toBe('original')
    expect(vm.commentMentionPicker.status).toBe('unknown')
    await vm.retryCommentMentionPicker('document')
    expect(vm.session.resolveMentions).toHaveBeenCalledOnce()
    expect(vm.session.queryMentionResolution.mock.calls).toEqual([[{ operationId: 'original' }], [{ operationId: 'original' }]])
    expect(vm.commentMentionPicker.candidates.map(item => item.docId || item.principalId)).toEqual(['a','p'])
  })
  it.each(['document', 'reply'])('queries the original unknown %s operation without another submit', async scope => {
    const resolveMentions = vi.fn(async () => { throw Object.assign(new Error('lost response'), { operationId: 'mention-original', status: 'unknown' }) })
    const queryMentionResolution = vi.fn(async () => ({ status: 'resolved', operationId: 'mention-original', candidates: [{ principalId: 'bob', displayName: 'Bob' }] }))
    const vm = { ...commentsMixin.data(), ...commentsMixin.methods, commentRemote: true, commentCan: () => true, commentAllowed: () => true, session: { resolveMentions, queryMentionResolution } }
    await (scope === 'document' ? vm.updateDocumentMentionPicker('document', '@Bo', 3) : vm.updateCommentMentionPicker('thread', '@Bo', 3))
    expect(vm.commentMentionPicker.status).toBe('unknown')
    await vm.retryCommentMentionPicker(scope === 'document' ? 'document' : 'reply/thread')
    expect(queryMentionResolution).toHaveBeenCalledWith({ operationId: 'mention-original' }); expect(resolveMentions).toHaveBeenCalledOnce()
    expect(vm.commentMentionPicker.status).toBe('ready')
  })
  it('discards a retry after cancellation or provider authority changes', async () => {
    let finish
    const pending = new Promise(resolve => { finish = resolve })
    const vm = { ...commentsMixin.data(), ...commentsMixin.methods, commentRemote: true, commentCan: () => true, session: { resolveMentions: () => pending, _authorizationGeneration: 1 } }
    const request = vm.updateDocumentMentionPicker('document', '@Bo', 3)
    const token = vm.commentMentionPicker; vm.session._authorizationGeneration++
    finish({ status: 'resolved', candidates: [{ principalId: 'secret', displayName: 'Old result' }] })
    expect(await request).toBeNull(); expect(token.candidates).toEqual([])
    vm.commentMentionPicker = null
    expect(await token.retry()).toBeNull()
  })
  it('exposes lookup loading and failure while retaining the query for an explicit retry', async () => {
    let reject
    const pending = new Promise((_, fail) => { reject = fail })
    const vm = { ...commentsMixin.data(), ...commentsMixin.methods, commentRemote: true, commentCan: () => true,
      session: { resolveMentions: vi.fn(() => pending) } }
    const request = vm.updateDocumentMentionPicker('document', '@Bo', 3)
    expect(vm.commentMentionPicker.status).toBe('loading')
    reject(new Error('unavailable')); await request
    expect(vm.commentMentionPicker.status).toBe('error')
    expect(vm.commentMentionPicker.query).toBe('Bo')
  })
})

describe('comment mention UTF-16 metadata and safe text projections', () => {
  it('rich reference navigation matches authoritative UTF-16 metadata before invoking the host', async () => {
    const content = '@Bob Plan', mentions = [{ principalId: 'bob', from: 0, to: 4 }], references = [{ docId: 'plan', from: 5, to: 9 }], calls = []
    const reference = commentRichContentSegments(commentDraftDocument(content, mentions, references)).find(value => value.docId)
    const ed = { session: { documentId: 'source', user: { id: 'alice' } }, commentCan: () => true, commentOperationCurrent: () => () => true,
      commentThreads: [{ id: 'thread', replies: [{ id: 'reply', content, mentions, references }] }], onDocumentAction: async input => { calls.push(input); return true } }
    expect(await commentPanelMethods.openCommentDocumentReference.call({ ed }, 'thread', 'reply', reference)).toBe(true)
    expect(calls[0]).toMatchObject({ action: 'open-document-reference', documentId: 'plan' })
    expect(commentPanelMethods.openCommentDocumentReference.call({ ed }, 'thread', 'reply', { ...reference, from: 0 })).toBe(false)
    expect(calls).toHaveLength(1)
  })
  it('local UI reaction gate and write include the current actor and support removal', async () => {
    const provider = createMemoryCommentsProvider(), author = { id: 'alice' }
    const thread = await provider.createThread({ blockId: 'b1', author, content: 'text' })
    const ed = { ...commentsMixin.data(), ...commentsMixin.methods, commentThreads: [thread], commentAuthor: author,
      commentProvider: () => provider, commentCan: () => true, commentOperationCurrent: () => () => true,
      runCommentWrite: (method, input) => provider[method](input) }
    expect(ed.commentAllowed('react', thread.id, thread.replies[0].id)).toBe(true)
    await commentPanelMethods.setCommentReaction.call({ ed }, thread.id, thread.replies[0].id, '👍', true)
    expect((await provider.list())[0].replies[0].reactions[0].users).toEqual(['alice'])
    await commentPanelMethods.setCommentReaction.call({ ed }, thread.id, thread.replies[0].id, '👍', false)
    expect((await provider.list())[0].replies[0].reactions).toEqual([])
  })
  it('rich projection preserves mention/reference text, hard breaks and paragraph boundaries', () => {
    const content = '  @Bob\nPlan  '
    const document = commentDraftDocument(content, [{ principalId: 'bob', from: 2, to: 6 }], [{ docId: 'plan', from: 7, to: 11, readable: false }])
    const segments = commentRichContentSegments(document)
    expect(segments.map(value => value.text).join('')).toBe(content)
    expect(segments.find(value => value.docId)).toMatchObject({ text: 'Plan', docId: 'plan', readable: false, from: 7, to: 11 })
    expect(commentRichContentSegments({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }, { type: 'paragraph' }, { type: 'paragraph', content: [{ type: 'text', text: 'B' }] }] }).map(value => value.text).join('')).toBe('A\n\nB')
  })
  it.each([false, true])('save edit supplies current author only to a local provider (remote=%s)', async remote => {
    let sent
    const vm = { ...commentsMixin.data(), ...commentsMixin.methods, commentAuthor: { id: 'alice' }, commentEditingReply: { threadId: 'thread', replyId: 'reply' },
      commentEditContent: 'changed', commentAllowed: () => true, commentDraftImages: () => [], commentProvider: () => ({ isRemote: remote }),
      runCommentWrite: async (_method, input) => { sent = input; return null } }
    await vm.saveEditedComment()
    expect(sent.author).toEqual(remote ? undefined : { id: 'alice' })
  })
  it('choosing a reply mention shifts following references and ignores edit scopes', () => {
    const vm = { ...commentsMixin.data(), ...commentsMixin.methods, commentAllowed: () => true, $set: (object, key, value) => { object[key] = value } }
    vm.setCommentDraft('thread', '@B Plan', [], [{ docId: 'plan', from: 3, to: 7 }])
    vm.commentMentionPicker = { threadId: 'thread', from: 0, to: 2 }
    expect(vm.chooseCommentMention({ principalId: 'bob', displayName: 'Bob' })).toBe(true)
    expect(vm.commentDrafts.thread).toBe('@Bob Plan')
    expect(vm.commentDraftReferences.thread).toEqual([{ docId: 'plan', from: 5, to: 9 }])
    vm.commentMentionPicker = { scope: 'edit/thread/reply', threadId: 'thread', from: 0, to: 2 }
    expect(vm.chooseCommentMention({ principalId: 'alice', displayName: 'Alice' })).toBe(false)
  })
  it.each(['mention', 'reference'])('edit scope resolves %s without mutating the document composer', async kind => {
    const candidate = kind === 'mention' ? { principalId: 'bob', displayName: 'Bob' } : { docId: 'plan', displayName: 'Plan', readable: true }
    const value = kind === 'mention' ? '@Bo' : '[[Plan'
    const vm = { ...commentsMixin.data(), ...commentsMixin.methods, commentRemote: true, commentCan: () => true,
      commentDocumentDraft: 'unchanged', commentEditContent: value,
      $set: (object, key, next) => { object[key] = next },
      session: { resolveMentions: async () => ({ status: 'resolved', candidates: [candidate] }) },
      onDocumentAction: async () => ({ status: 'resolved', candidates: [candidate] }) }
    await vm.updateDocumentMentionPicker('edit/thread/reply', value, value.length)
    expect(vm.commentMentionPicker?.candidates).toEqual([candidate])
    expect(vm.chooseDocumentMention(candidate)).toBe(true)
    expect(vm.commentDocumentDraft).toBe('unchanged')
    expect(vm.commentEditContent).toBe(kind === 'mention' ? '@Bob' : 'Plan')
    expect(kind === 'mention' ? vm.commentEditMentions : vm.commentEditReferences).toEqual([kind === 'mention' ? { principalId: 'bob', from: 0, to: 4 } : { docId: 'plan', from: 0, to: 4 }])
  })
  it.each(['mentions', 'references'])('reply preserves whitespace and UTF-16 offsets with %s', async field => {
    const content = field === 'mentions' ? '  @Bob  ' : '  Plan  '
    let sent
    const metadata = field === 'mentions' ? { principalId: 'bob', from: 2, to: 6 } : { docId: 'plan', from: 2, to: 6 }
    const vm = { ...commentsMixin.data(), ...commentsMixin.methods, commentDrafts: { thread: content }, commentAllowed: () => true,
      commentDraftImages: () => [], clearCommentDraft() {}, runCommentWrite: async (_method, input) => { sent = input; return {} } }
    vm[field === 'mentions' ? 'commentDraftMentions' : 'commentDraftReferences'].thread = [metadata]
    await vm.submitCommentDraft('thread')
    expect(sent.content).toBe(content)
    expect(sent[field]).toEqual([metadata])
  })
  it('reply draft @ lookup selects a directory candidate and submits structured metadata', async () => {
    const vm = { ...commentsMixin.data(), ...commentsMixin.methods, commentRemote: true, commentAuthor: { id: 'alice', name: 'Alice' },
      commentThreads: [{ id: 'thread', capabilities: { canReply: true }, replies: [] }], commentAllowed: action => action === 'reply',
      $set: (object, key, value) => { object[key] = value }, session: { resolveMentions: async () => ({ status: 'resolved', candidates: [{ principalId: 'bob', displayName: 'Bob' }] }) } }
    vm.setCommentDraft('thread', '@Bo')
    await vm.updateCommentMentionPicker('thread', '@Bo', 3)
    expect(vm.commentMentionPicker.candidates).toEqual([{ principalId: 'bob', displayName: 'Bob' }])
    expect(vm.chooseCommentMention(vm.commentMentionPicker.candidates[0])).toBe(true)
    expect(vm.commentDrafts.thread).toBe('@Bob')
    expect(vm.commentDraftMentions.thread).toEqual([{ principalId: 'bob', from: 0, to: 4 }])
  })
  it('offers readable documents alongside people and inserts a reply document without granting access', async () => {
    const person = { principalId: 'bob', displayName: 'Bob' }
    const document = { docId: 'plan', displayName: 'Plan' }
    const searchDocuments = vi.fn(async () => ({ items: [document] }))
    const authorization = { searchDocuments }
    const vm = { ...commentsMixin.data(), ...commentsMixin.methods, commentRemote: true, commentAllowed: () => true,
      $set: (object, key, value) => { object[key] = value }, loadCommentMentionReadAccess: vi.fn(),
      session: { getProvider: () => authorization, resolveMentions: async () => ({ status: 'resolved', candidates: [person] }) } }
    vm.setCommentDraft('thread', '😀 @')
    await vm.updateCommentMentionPicker('thread', '😀 @', 4)
    expect(searchDocuments).toHaveBeenCalledWith({ query: '' })
    expect(vm.commentMentionPicker.candidates).toEqual([person, document])
    expect(vm.chooseCommentMention(document)).toBe(true)
    expect(vm.commentDrafts.thread).toBe('😀 Plan')
    expect(vm.commentDraftReferences.thread).toEqual([{ docId: 'plan', from: 3, to: 7 }])
    expect(vm.commentDraftMentions.thread).toEqual([])
    expect(vm.loadCommentMentionReadAccess).not.toHaveBeenCalled()
    vm.setCommentDraft('thread', '@ 😀 Plan', [], [{ docId: 'plan', from: 5, to: 9 }])
    searchDocuments.mockResolvedValueOnce({ items: [{ docId: 'agenda', displayName: 'Agenda' }] })
    await vm.updateCommentMentionPicker('thread', '@ 😀 Plan', 1)
    expect(vm.chooseCommentMention(document)).toBe(false)
    expect(vm.chooseCommentMention({ docId: 'agenda', displayName: 'Agenda' })).toBe(true)
    expect(vm.commentDraftReferences.thread).toEqual([
      { docId: 'agenda', from: 0, to: 6 }, { docId: 'plan', from: 10, to: 14 },
    ])
  })
  it.each(['mention', 'reference'])('cancelling the document draft invalidates pending %s candidates', async kind => {
    let finish
    const lookup = new Promise(resolve => { finish = resolve })
    const vm = { ...commentsMixin.data(), ...commentsMixin.methods, commentRemote: true, commentCan: () => true,
      clearCommentDraftImages: vi.fn(), session: { resolveMentions: () => lookup }, onDocumentAction: () => lookup }
    const value = kind === 'mention' ? '@Bo' : '[[Plan'
    vm.setCommentDocumentDraft(value)
    const pending = vm.updateDocumentMentionPicker('document', value, value.length)
    vm.cancelDocumentCommentDraft()
    expect(vm.commentMentionPicker).toBeNull()
    finish({ status: 'resolved', candidates: [kind === 'mention' ? { principalId: 'bob', displayName: 'Bob' } : { docId: 'plan', displayName: 'Plan', readable: true }] })
    expect(await pending).toBeNull()
    expect(vm.commentDocumentDraft).toBe('')
    const otherScope = { scope: 'edit/thread/reply', candidates: [] }
    vm.commentMentionPicker = otherScope; vm.cancelDocumentCommentDraft()
    expect(vm.commentMentionPicker).toBe(otherScope)
  })
  it('document composer [[ lookup resolves a host document candidate and stores reference metadata', async () => {
    const vm = { ...commentsMixin.data(), ...commentsMixin.methods, commentRemote: true, commentCan: () => true,
      $set: (object, key, value) => { object[key] = value }, session: { documentId: 'source', user: { id: 'alice' } },
      onDocumentAction: async input => input.action === 'resolve-document-references' ? { status: 'resolved', candidates: [{ docId: 'plan', displayName: 'Plan', readable: true }] } : false }
    vm.setCommentDocumentDraft('[[Plan')
    await vm.updateDocumentMentionPicker('document', '[[Plan', 6)
    expect(vm.commentMentionPicker.kind).toBe('reference')
    expect(vm.chooseDocumentMention(vm.commentMentionPicker.candidates[0])).toBe(true)
    expect(vm.commentDocumentDraft).toBe('Plan')
    expect(vm.commentDocumentReferences).toEqual([{ docId: 'plan', from: 0, to: 4 }])
  })
  it('preserves whitespace, hard breaks, astral text and repeated targets without regex inference', () => {
    const content = '  😀 @Alice\n@Alice  ', mentions = [{ principalId: 'alice', from: 5, to: 11 }, { principalId: 'alice', from: 12, to: 18 }]
    expect(serializeCommentDocument(commentDraftDocument(content, mentions))).toEqual({ content, mentions })
    expect(serializeCommentDocument(commentDraftDocument('@alice typed manually')).mentions).toEqual([])
  })
  it.each([
    [{ principalId: 'alice', from: -1, to: 3 }],
    [{ principalId: 'alice', from: 0, to: 2 }],
    [{ principalId: 'alice', from: 1, to: 4 }],
    [{ principalId: 'alice', from: 3, to: 20 }],
    [{ principalId: 'bad\n', from: 3, to: 5 }],
    [{ principalId: 'alice', from: 3, to: 5 }, { principalId: 'bob', from: 3, to: 5 }],
  ])('rejects invalid/split-surrogate/overlapping ranges %j', mentions => {
    expect(() => normalizeCommentMentions('😀 @A', mentions)).toThrow('COMMENT_MENTIONS_INVALID')
  })
  it('outbound DTO strips client labels; safe rendering uses only validated server metadata', () => {
    const content = 'hi @<script>alert(1)</script>', mention = { principalId: 'alice', from: 3, to: content.length, displayName: '<script>alert(1)</script>' }
    expect(normalizeCommentMentions(content, [mention])).toEqual([{ principalId: 'alice', from: 3, to: content.length }])
    expect(commentMentionSegments(content, [mention])).toEqual([{ text: 'hi ' }, { ...mention, text: content.slice(3) }])
    expect(commentMentionSegments(content, [{ ...mention, to: 1000 }])).toEqual([{ text: content }])
    expect(commentMentionSegments('@Bob', [{ principalId: 'alice', from: 0, to: 4, displayName: 'Alice' }])).toEqual([{ text: '@Bob' }])
    expect(commentMentionSegments('@alice', [])).toEqual([{ text: '@alice' }])
  })
  it('normalizing a current reply preserves authoritative metadata rather than dropping chips', () => {
    const mentions = [{ principalId: 'alice', from: 0, to: 6, displayName: 'Alice' }]
    expect(normalizeReply({ content: '@Alice', mentions }).mentions).toEqual(mentions)
  })
  it('preserves richContent for a safe marked-text UI projection', () => {
    const richContent = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bold', marks: [{ type: 'bold' }] }, { type: 'text', text: ' link', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] }] }] }
    expect(normalizeReply({ id: 'reply', author: { id: 'alice' }, content: richContent }).richContent).toEqual(richContent)
    expect(commentRichContentSegments(richContent)).toEqual([{ text: 'Bold', marks: [{ type: 'bold' }] }, { text: ' link', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] }])
  })
})


describe('whole document reply action uses the shared rich composer', () => {
  it('local reaction users project an active state and selecting it requests removal', () => {
    const calls = [], reply = { id: 'reply', reactions: [{ emoji: '👍', users: ['alice'] }] }, thread = { id: 'thread', replies: [reply] }
    const ed = { commentAuthor: { id: 'alice' }, commentReactionContext: { threadId: 'thread', replyId: 'reply' }, commentThreads: [thread], setCommentReaction: (...args) => calls.push(args) }
    commentPanelMethods.chooseCommentReaction.call({ ed }, '👍')
    expect(calls[0]).toEqual(['thread', 'reply', '👍', false])
    expect(commentPanelMethods.documentControlLabel.call({ ed }, { id: 'thumb', label: '点赞' }, thread, reply)).toBe('取消点赞')
  })
  it('offers the native four hover actions and inserts an author intent without touching a per-thread reply draft', () => {
    const thread = { id: 'thread', visibility: 'private', replies: [{ id: 'reply', author: { id: 'alice', name: 'Alice' } }] }
    const ed = { commentThreads: [thread], commentCan: () => true, commentAllowed: action => action === 'create' }
    expect(commentPanelComputed.commentReplyControls.call({ documentOnly: true }).map(value => value.id)).toEqual(['thumb', 'document-reply', 'resolve', 'more'])
    expect(commentsMixin.methods.beginDocumentCommentReply.call(ed, 'thread', 'reply')).toBe(true)
    expect(ed.commentDocumentReplyTarget).toEqual({ principalId: 'alice', displayName: 'Alice', visibility: 'private' })
    expect(ed.commentDrafts).toBeUndefined()
    ed.commentAllowed = () => false
    expect(commentsMixin.methods.beginDocumentCommentReply.call(ed, 'thread', 'reply')).toBe(false)
  })
  it('replaces the generated desktop reply mention when retargeting and keeps the rest of the draft', () => {
    const thread = { id: 'thread', visibility: 'document', replies: [
      { id: 'one', author: { id: 'alice', name: 'Alice' } },
      { id: 'two', author: { id: 'bo', name: 'Bo' } },
    ] }
    const ed = {
      commentThreads: [thread], commentCan: () => true, commentAllowed: () => true,
      commentDocumentDraft: '给 @Chen 看资料', commentDocumentMentions: [{ principalId: 'chen', from: 2, to: 7 }],
      commentDocumentReferences: [{ docId: 'source', from: 9, to: 11 }],
      setCommentDocumentDraft(value, mentions, references) {
        this.commentDocumentDraft = value
        this.commentDocumentMentions = mentions
        this.commentDocumentReferences = references
      },
    }
    const begin = reply => commentsMixin.methods.beginDocumentCommentReply.call(ed, 'thread', reply, { mention: true })
    expect(begin('one')).toBe(true)
    expect(ed.commentDocumentDraft).toBe('@Alice 给 @Chen 看资料')
    expect(begin('two')).toBe(true)
    expect(begin('two')).toBe(true)
    expect(ed.commentDocumentDraft).toBe('@Bo 给 @Chen 看资料')
    expect(ed.commentDocumentMentions).toEqual([
      { principalId: 'bo', displayName: 'Bo', from: 0, to: 3 }, { principalId: 'chen', from: 6, to: 11 },
    ])
    expect(ed.commentDocumentReferences).toEqual([{ docId: 'source', from: 13, to: 15 }])
  })
  it('Enter while editing saves, while IME/modifier keys never save', () => {
    let saves = 0; const vm = { ed: { saveEditedComment() { saves++ } } }
    for (const key of [{ key: 'Enter', isComposing: true }, { key: 'Enter', ctrlKey: true }, { key: 'Enter', shiftKey: true }]) commentPanelMethods.onDocumentEditKeydown.call(vm, key)
    expect(saves).toBe(0)
    commentPanelMethods.onDocumentEditKeydown.call(vm, { key: 'Enter', preventDefault() {} })
    expect(saves).toBe(1)
  })
})


describe('explicit private comment audiences', () => {
  it('submits selected targets as an explicit private audience, separately from mention ranges', async () => {
    const content = '@Bob @Bob @Alice', mentions = [{principalId:'bob',from:0,to:4},{principalId:'bob',from:5,to:9},{principalId:'alice',from:10,to:16}], calls=[]
    const vm = {...commentsMixin.methods,commentAuthor:{id:'alice'},commentDocumentDraft:content,commentDocumentMentions:mentions,commentDocumentCanSubmit:()=>true,
      createDocumentComment:async(...args)=>{calls.push(args);return {}},cancelDocumentCommentDraft() {}}
    await commentsMixin.methods.submitDocumentComment.call(vm,'private')
    expect(calls[0]).toEqual([content,'private',['bob'],mentions])
    await commentsMixin.methods.submitDocumentComment.call(vm,'document')
    expect(calls[1]).toEqual([content,'document',[],mentions])
  })
})
