// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { webcrypto } from 'node:crypto'
import { createHttpDocumentHostProvider, createHttpDocumentHost, receiveHttpDocumentHostIdentity } from '../../src/providers/document-host-http'
import { createDocumentReport } from '../../src/ui/documentHost'
import { documentMenuItems, documentMenuChildren } from '../../src/components/lark-doc/editor/documentMenuView'
import { runDocumentMenuAction } from '../../src/components/lark-doc/editor/documentMenuActions'
import toolbarUiMixin from '../../src/components/lark-doc/editor/toolbarUiMixin'
import createMenuMixin from '../../src/components/lark-doc/editor/createMenuMixin'
import { commentPanelMethods } from '../../src/components/lark-doc/editor/commentPanelView'

const hash = 'sha256:' + 'a'.repeat(64), docNode = 'd-' + '1'.repeat(64), folderNode = 'f-' + '2'.repeat(64)
const response = (data, status = 200) => ({ status, headers: new Headers({ 'content-type': 'application/json' }), json: async () => data })
const ack = operationId => ({ status: 'committed', tenantId: 'tenant', docId: 'doc', principalId: 'alice', operationId, requestHash: hash, reportId: 'report-' + 'b'.repeat(64), receivedAt: '2026-11-14T10:00:00.000Z', reviewStatus: 'received', replayed: false })
const settle = async () => { for (let i = 0; i < 16; i++) await Promise.resolve() }
function fixture() {
  let identity = { status: 'authenticated', principalId: 'alice', generation: 1 }
  const request = vi.fn(async (url, options) => response(ack(JSON.parse(options.body).operationId)))
  const options = { tenantId: 'tenant', docId: 'doc', request, csrfToken: () => 'c'.repeat(43), getIdentityState: () => identity, getCapabilities: () => ({ canView: true }) }
  return { options, request, provider: createHttpDocumentHostProvider(options), identity: value => { identity = value } }
}
afterEach(() => { window.dispatchEvent(new Event('pagehide')); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); document.head.querySelectorAll('style').forEach(n => n.remove()); history.replaceState(null, '', '/') })

describe('current-identity document host HTTP boundary', () => {
  it('binds moderation case requests to the current principal and sends only the decision input', async () => {
    const { options, request, provider } = fixture()
    const id = 'report-' + 'a'.repeat(64)
    const queued = { reportId: id, reason: 'illegal', receivedAt: '2026-11-29T12:00:00.000Z', reviewStatus: 'received' }
    request.mockImplementation(async (url, init) => {
      expect(new URL(url, 'https://editor.example').searchParams.get('expectedPrincipal')).toBe('alice')
      if (url.includes('?view=')) return response({ canReview: true, hasMore: false, items: [queued] })
      expect(JSON.parse(init.body)).toEqual({ decision: 'dismissed' })
      return response({ ...queued, reviewStatus: 'dismissed', reviewedAt: '2026-11-29T12:00:01.000Z' })
    })
    expect(await provider.listReportCases('review')).toMatchObject({ canReview: true, items: [queued] })
    await expect(provider.decideReviewCase(id, 'dismissed')).resolves.toMatchObject({ reviewStatus: 'dismissed' })
    provider.destroy()
  })
  it('requires evidence for other, and validates the exact target in a received comment report', async () => {
    const { options, request } = fixture(), target = { threadId: 'thread-one', replyId: 'reply-one', replyRevision: '1' }
    const provider = createHttpDocumentHostProvider({ ...options, reportTarget: target })
    await expect(provider.submitReport({ reason: 'other' })).rejects.toMatchObject({ code: 'HOST_REPORT_EVIDENCE_REQUIRED' })
    expect(request).not.toHaveBeenCalled()
    const data = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6kXkAAAAASUVORK5CYII='
    request.mockImplementation(async (_, request) => {
      const body = JSON.parse(request.body)
      expect(body.target).toEqual(target)
      expect(body.evidence).toEqual([{ mimeType: 'image/png', data }])
      return response({ ...ack(body.operationId), target })
    })
    const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0))
    await expect(provider.submitReport({ reason: 'other', attachments: [new File([bytes], 'evidence.png', { type: 'image/png' })] })).resolves.toMatchObject({ target, reviewStatus: 'received' })
    provider.destroy()
  })

  it('clears only definite pre-write comment report rejections', async () => {
    const { options, request } = fixture(), target = { threadId: 'thread-one', replyId: 'reply-one', replyRevision: '1' }
    const provider = createHttpDocumentHostProvider({ ...options, reportTarget: target })
    request.mockResolvedValueOnce(response({ code: 'PG_REPORT_TARGET_UNAVAILABLE' }, 404))
    request.mockResolvedValueOnce(response({ code: 'PG_COMMENT_NOT_FOUND' }, 404))
    await expect(provider.submitReport({ reason: 'illegal' })).rejects.toMatchObject({ code: 'PG_REPORT_TARGET_UNAVAILABLE' })
    expect(provider.getPending()).toEqual([])
    await expect(provider.submitReport({ reason: 'illegal' })).rejects.toMatchObject({ code: 'PG_COMMENT_NOT_FOUND', unknown: true })
    expect(provider.getPending()).toHaveLength(1)
    provider.destroy()
  })

  it('renders comment-only reasons, prevents incomplete submission, and cancels without sending', () => {
    const submitReport = vi.fn(), onCancel = vi.fn()
    const ui = createDocumentReport({ target: 'comment', initialReason: 'harassment', provider: { acceptsReportAttachments: true, getPending: () => [], submitReport }, onCancel })
    expect([...ui.el.querySelectorAll('.report-reason')].map(node => node.textContent)).toEqual(['谩骂骚扰', '广告引流', '二维码引流', '加联系人骚扰'])
    ui.setReason('other')
    ui.el.querySelector('.report-primary').click()
    expect(ui.el.textContent).toContain('至少上传一张图片')
    ui.el.querySelector('footer .report-back').click()
    expect(onCancel).toHaveBeenCalledOnce()
    expect(submitReport).not.toHaveBeenCalled()
    ui.destroy()
  })
  it('075 文档举报上传九张图片，私有证据不入回执', async () => {
    const { options, request } = fixture()
    const provider = createHttpDocumentHostProvider({ ...options, documentReportImages: true })
    const data = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6kXkAAAAASUVORK5CYII='
    const file = new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], 'one.png', { type: 'image/png' })
    await expect(provider.submitReport({ reason: 'other', attachments: Array(10).fill(file) })).rejects.toThrow()
    expect(request).not.toHaveBeenCalled()
    request.mockResolvedValueOnce(response({ code: 'PG_HOST_INVALID' }, 400))
    await expect(provider.submitReport({ reason: 'other', attachments: [file] })).rejects.toMatchObject({ code: 'PG_HOST_INVALID' })
    expect(provider.getPending()).toEqual([])
    const result = await provider.submitReport({ reason: 'other', attachments: Array(9).fill(file) })
    expect(result.evidence).toBeUndefined()
    const input = JSON.parse(request.mock.lastCall[1].body)
    expect(input.target).toBeUndefined()
    expect(input.evidence).toHaveLength(9)
  })
  it('rejects attached files before invoking the text-only HTTP port', async () => {
    const { provider, request } = fixture()
    await expect(provider.submitReport({ reason: 'other', attachments: [new File(['png'], 'evidence.png', { type: 'image/png' })] }))
      .rejects.toMatchObject({ code: 'HOST_REPORT_ATTACHMENTS_UNAVAILABLE' })
    expect(request).not.toHaveBeenCalled()
    expect(provider.getPending()).toEqual([])
  })

  it('keeps valid evidence in the report draft and submits only the remaining files', async () => {
    const submitReport = vi.fn(async () => ack('one'))
    const report = createDocumentReport({
      container: document.body, initialReason: 'other',
      provider: { acceptsReportAttachments: true, getPending: () => [], submitReport },
    })
    const image = new File(['image'], 'one.png', { type: 'image/png' })
    const invalid = new File(['text'], 'other.txt', { type: 'text/plain' })
    const second = new File(['image'], 'two.jpg', { type: 'image/jpeg' })
    const picker = report.el.querySelector('input[type=file]')
    Object.defineProperty(picker, 'files', { value: [image, invalid, second] })
    picker.dispatchEvent(new Event('change'))
    expect(report.el.textContent).toContain('2/9')
    expect(report.el.textContent).toContain('请选择有效的 JPEG 或 PNG 图片。')
    report.el.querySelector('[aria-label="移除图片 one.png"]').click()
    expect(report.el.textContent).toContain('1/9')
    report.el.querySelector('.report-primary').click()
    await settle()
    expect(submitReport).toHaveBeenCalledWith({ reason: 'other', description: '', attachments: [second] })
    expect(report.el.textContent).toContain('举报已接收')
    report.destroy()
  })

  it('sends only report data and validates durable receipt, Cookie/CSRF/idempotency', async () => {
    vi.stubGlobal('crypto', webcrypto)
    const f = fixture(), result = await f.provider.submitReport({ reason: 'other', description: '😀'.repeat(100) })
    expect(result).toMatchObject({ status: 'committed', principalId: 'alice', reviewStatus: 'received' })
    const [url, options] = f.request.mock.calls[0], body = JSON.parse(options.body)
    expect(url).toBe('/editor/v1/tenants/tenant/documents/doc/report-operations')
    expect(Object.keys(body)).toEqual(['operationId', 'reason', 'description'])
    expect(options).toMatchObject({ credentials: 'include', cache: 'no-store', redirect: 'error', headers: { 'X-CSRF-Token': 'c'.repeat(43), 'Idempotency-Key': body.operationId } })
    expect(f.provider.getPending()).toEqual([])
    await expect(f.provider.submitReport({ reason: 'other', description: '😀'.repeat(101) })).rejects.toMatchObject({ code: 'HOST_REPORT_INVALID' })
    expect(f.request).toHaveBeenCalledOnce()
  })

  it.each([401, 404, 409, 503])('keeps original operation after HTTP %i; queries never create another write', async status => {
    vi.stubGlobal('crypto', webcrypto)
    const f = fixture(); f.request.mockResolvedValueOnce(response({ code: 'DENIED_AFTER_COMMIT' }, status))
    await expect(f.provider.submitReport({ reason: 'other' })).rejects.toMatchObject({ unknown: true })
    const [{ operationId }] = f.provider.getPending()
    await expect(f.provider.submitReport({ reason: 'other' })).rejects.toMatchObject({ code: 'HOST_ORIGINAL_OPERATION_REQUIRED' })
    f.request.mockResolvedValueOnce(response(ack(operationId)))
    expect(await f.provider.queryReport(operationId)).toMatchObject({ operationId, status: 'committed' })
    expect(f.request.mock.calls.map(c => c[1].method)).toEqual(['POST', 'GET'])
  })

  it('allows a new report attempt after the pre-write CSRF rejection', async () => {
    vi.stubGlobal('crypto', webcrypto)
    const f = fixture(); f.request.mockResolvedValueOnce(response({ code: 'CSRF_DENIED' }, 403))
    await expect(f.provider.submitReport({ reason: 'other' })).rejects.toMatchObject({ code: 'CSRF_DENIED' })
    expect(f.provider.getPending()).toEqual([])
    const result = await f.provider.submitReport({ reason: 'other' })
    expect(result.status).toBe('committed')
    expect(f.request.mock.calls[0][1].headers['Idempotency-Key']).not.toBe(result.operationId)
  })

  it('rejects forged receipt and late Alice result after authenticated Bob replacement', async () => {
    vi.stubGlobal('crypto', webcrypto)
    const f = fixture(); let release
    f.request.mockImplementationOnce((url, options) => new Promise(resolve => { release = () => resolve(response(ack(JSON.parse(options.body).operationId))) }))
    const pending = f.provider.submitReport({ reason: 'other' })
    f.identity({ status: 'authenticated', principalId: 'bob', generation: 2 }); release()
    await expect(pending).rejects.toMatchObject({ code: 'HOST_CONTEXT_CHANGED' })
    expect(f.provider.getPending()).toEqual([])
    f.identity({ status: 'authenticated', principalId: 'alice', generation: 3 })
    const original = f.provider.getPending()[0].operationId
    f.request.mockResolvedValueOnce(response({ ...ack(original), principalId: 'bob' }))
    await expect(f.provider.queryReport(original)).rejects.toMatchObject({ code: 'HOST_RESULT_UNKNOWN' })
    expect(f.provider.getPending()).toHaveLength(1)
  })

  it('does not consume original operation on query denial or non-JSON response', async () => {
    const f = fixture(); f.provider.resumeReport({ operationId: 'original', requestHash: hash })
    f.request.mockResolvedValueOnce(response({ code: 'DENIED' }, 404))
    await expect(f.provider.queryReport('original')).rejects.toMatchObject({ unknown: true })
    f.request.mockResolvedValueOnce({ status: 200, headers: new Headers({ 'content-type': 'text/html' }), json: vi.fn() })
    await expect(f.provider.queryReport('original')).rejects.toMatchObject({ code: 'HOST_RESULT_UNKNOWN' })
    expect(f.provider.getPending()).toEqual([{ operationId: 'original', requestHash: hash }])
  })

  it('constructs real hierarchical nodes; rejects cycles, invalid actor and oversized trees', async () => {
    const f = fixture(), page = items => ({ tenantId: 'tenant', docId: 'doc', principalId: 'alice', items, nextCursor: null })
    f.request.mockResolvedValueOnce(response(page([{ id: docNode, parentId: folderNode, docId: 'doc', displayName: 'Document' }, { id: folderNode, parentId: null, displayName: 'Folder' }])))
    expect(await f.provider.library()).toEqual({ status: 'resolved', items: [{ id: folderNode, displayName: 'Folder', children: [{ id: docNode, docId: 'doc', displayName: 'Document' }] }] })
    f.request.mockResolvedValueOnce(response(page([{ id: folderNode, parentId: folderNode, displayName: 'Cycle' }])))
    await expect(f.provider.library()).rejects.toMatchObject({ code: 'HOST_LIBRARY_INVALID' })
    f.request.mockResolvedValueOnce(response({ ...page([]), principalId: 'bob' }))
    await expect(f.provider.library()).rejects.toMatchObject({ code: 'HOST_LIBRARY_UNAVAILABLE' })
    let number = 0
    f.request.mockImplementation(async () => {
      const items = Array.from({ length: 50 }, () => ({ id: 'd-' + (++number).toString(16).padStart(64, '0'), parentId: null, docId: 'doc-' + number, displayName: 'Document' }))
      return response({ ...page(items), nextCursor: items.at(-1).id })
    })
    await expect(f.provider.library()).rejects.toMatchObject({ code: 'LIBRARY_LIMIT' })
  })
})

describe('report DOM lifecycle', () => {
  it('060 文档举报返回上一级重选，保留图片和描述，关闭仅通知宿主', () => {
    const onCancel = vi.fn(), onReason = vi.fn()
    const provider = { acceptsReportAttachments: true, getPending: () => [], submitReport: vi.fn() }
    const ui = createDocumentReport({ provider, initialReason: 'fraud:phishing', onReason, onCancel })
    try {
      const field = ui.el.querySelector('textarea')
      field.value = '保留草稿'; field.dispatchEvent(new Event('input'))
      const picker = ui.el.querySelector('input[type=file]')
      Object.defineProperty(picker, 'files', { value: [new File(['test'], 'one.jpg', { type: 'image/jpeg' })] })
      picker.dispatchEvent(new Event('change'))
      const back = ui.el.querySelector('[aria-label="返回选择理由"]')
      const close = () => ui.el.querySelector('[aria-label="关闭举报"]')
      const previous = close()
      expect(ui.el.querySelector('.report-navigation')?.textContent).toContain('提交举报')
      back.click()
      expect(onReason).toHaveBeenLastCalledWith('fraud')
      expect(document.activeElement).toBe(ui.el.querySelector('h1'))
      previous.click()
      expect(onCancel).not.toHaveBeenCalled()
      ui.el.querySelector('.report-reason').click()
      expect(ui.el.querySelector('textarea').value).toBe('保留草稿')
      expect(ui.el.textContent).toContain('1/9')
      close().click()
      expect(onCancel).toHaveBeenCalledOnce()
      expect(provider.submitReport).not.toHaveBeenCalled()
    } finally { ui.destroy() }
  })
  it('060 原操作未决与失权后，旧表单按钮不可改理由、关闭或重新提交', async () => {
    let reject
    const onCancel = vi.fn(), onReason = vi.fn()
    const provider = { getPending: () => reject ? [{ operationId: 'original' }] : [],
      submitReport: vi.fn(() => new Promise((resolve, fail) => { reject = fail })) }
    const ui = createDocumentReport({ provider, initialReason: 'other', onCancel, onReason })
    try {
      const submit = ui.el.querySelector('.report-primary'), reason = ui.el.querySelector('.report-reason')
      submit.click()
      expect(ui.el.querySelector('[aria-label="关闭举报"]')?.disabled).toBe(true)
      reject(new Error('unknown')); await settle()
      reason.click(); submit.click()
      expect(ui.el.querySelector('.report-primary').textContent).toBe('查询原举报')
      expect(onReason).not.toHaveBeenCalled()
      ui.setUnavailable()
      submit.click()
      expect(provider.submitReport).toHaveBeenCalledOnce()
      expect(onCancel).not.toHaveBeenCalled()
    } finally { ui.destroy() }
  })
  it('opens the eight document fraud reasons and submits the chosen detail without requiring images', async () => {
    const provider = { getPending: () => [], submitReport: vi.fn(async () => ack('fraud-report')) }
    const onReason = vi.fn()
    const ui = createDocumentReport({ provider, onReason })
    try {
      const choose = value => [...ui.el.querySelectorAll('.report-reason')].find(item => item.textContent === value).click()
      choose('欺诈')
      expect(ui.el.querySelectorAll('.report-reason')).toHaveLength(8)
      expect(ui.el.querySelector('textarea')).toBeNull()
      choose('钓鱼链接')
      expect(onReason).toHaveBeenLastCalledWith('fraud:phishing')
      ui.setReason('fraud')
      expect(ui.el.querySelector('textarea')).toBeNull()
      choose('钓鱼链接')
      ui.el.querySelector('.report-primary').click()
      await settle()
      expect(provider.submitReport).toHaveBeenCalledExactlyOnceWith({ reason: 'fraud', reasonDetail: 'phishing', description: '' })
      expect(ui.el.textContent).toContain('举报已接收')
    } finally { ui.destroy() }
  })
  it('keeps the report form and draft after a failed access check and registers only the sent operation', async () => {
    vi.stubGlobal('crypto', webcrypto)
    const f = fixture(), onPending = vi.fn()
    const beforeRequest = vi.fn().mockRejectedValueOnce(new Error('HOST_ACCESS_CHECK_UNAVAILABLE')).mockResolvedValueOnce(undefined)
    const provider = createHttpDocumentHostProvider({ ...f.options, beforeRequest, onPending })
    const ui = createDocumentReport({ provider, initialReason: 'other' })
    const input = ui.el.querySelector('textarea'); input.value = '草稿'; input.dispatchEvent(new Event('input'))
    ui.el.querySelector('.report-primary').click(); await settle()
    expect(ui.el.querySelector('textarea').value).toBe('草稿')
    expect(ui.el.textContent).toContain('举报未提交，请重试。')
    expect(provider.getPending()).toEqual([])
    expect(onPending).not.toHaveBeenCalled()
    expect(f.request).not.toHaveBeenCalled()
    ui.el.querySelector('.report-primary').click(); await settle()
    expect(JSON.parse(f.request.mock.calls[0][1].body).description).toBe('草稿')
    expect(onPending).toHaveBeenCalledOnce()
    expect(ui.el.textContent).toContain('举报已接收')
    ui.destroy(); provider.destroy()
  })
  it('applies the latest history reason after a failed preflight and retains the draft', async () => {
    let reject
    const provider = { getPending: () => [], submitReport: () => new Promise((resolve, fail) => { reject = fail }) }
    const onReason = vi.fn(), ui = createDocumentReport({ provider, initialReason: 'fraud:phishing', onReason })
    try {
      const input = ui.el.querySelector('textarea')
      input.value = '原草稿'; input.dispatchEvent(new Event('input'))
      ui.el.querySelector('.report-primary').click()
      ui.setReason('fraud')
      ui.setReason('')
      reject(new Error('HOST_ACCESS_CHECK_UNAVAILABLE')); await settle()
      const heading = ui.el.querySelector('h1')
      expect(heading?.textContent).toBe('请选择举报该文档的理由')
      expect(document.activeElement).toBe(heading)
      expect(onReason).not.toHaveBeenCalled()
      ui.setReason('fraud:phishing')
      expect(ui.el.querySelector('textarea').value).toBe('原草稿')
    } finally { ui.destroy() }
  })
  it('selects observed reason, counts UTF16 input, waits for actual receipt and clears on lost identity', async () => {
    let commit
    const provider = { getPending: () => [], submitReport: vi.fn(() => new Promise(resolve => { commit = resolve })) }
    const ui = createDocumentReport({ provider })
    expect([...ui.el.querySelectorAll('button')].map(e => e.textContent)).toEqual(['欺诈', '违规行为及违禁品', '涉政谣言', '色情低俗', '恐怖暴力', '非法宗教活动', '引流/骚扰', '其他'])
    ui.el.querySelectorAll('button')[7].click()
    const input = ui.el.querySelector('textarea'); input.value = '😀'.repeat(100); input.dispatchEvent(new Event('input'))
    expect(ui.el.textContent).toContain('200/200')
    expect(ui.el.querySelector('[aria-label="图片证据上传暂未接入"]').disabled).toBe(true)
    ui.el.querySelector('.report-primary').click(); expect(ui.el.textContent).not.toContain('举报已接收')
    expect(provider.submitReport).toHaveBeenCalledWith({ reason: 'other', description: '😀'.repeat(100) })
    commit(ack('original')); await settle(); expect(ui.el.textContent).toContain('举报已接收')
    ui.setUnavailable(); expect(ui.el.textContent).not.toContain('report-' + 'b'.repeat(64)); expect(ui.el.querySelector('textarea')).toBeNull()
    ui.destroy()
  })

  it('unknown and denied original queries retain only original query action', async () => {
    const provider = { getPending: () => [{ operationId: 'original' }], queryReport: vi.fn(async () => { throw Error('denied') }), submitReport: vi.fn() }
    const ui = createDocumentReport({ provider }); ui.el.querySelector('button').click(); await settle()
    expect(provider.queryReport).toHaveBeenCalledWith('original'); expect(provider.submitReport).not.toHaveBeenCalled()
    expect(ui.el.textContent).toContain('查询原举报'); expect(ui.el.textContent).not.toContain('提交举报')
    ui.destroy()
  })

  it('acknowledges the original comment report and explains where its review result will appear', async () => {
    const original = ack('original')
    const provider = {
      getPending: () => [{ operationId: original.operationId }],
      queryReport: vi.fn(async () => original),
      listReportCases: vi.fn(),
      submitReport: vi.fn(),
    }
    const onDone = vi.fn(), ui = createDocumentReport({ target: 'comment', provider, onDone })
    try {
      ui.el.querySelector('.report-primary').click(); await settle()
      expect(provider.queryReport).toHaveBeenCalledExactlyOnceWith(original.operationId)
      expect(provider.submitReport).not.toHaveBeenCalled()
      expect(ui.el.querySelector('h1')?.textContent).toBe('已收到你的评论举报')
      expect(ui.el.textContent).toContain('审核结果会通过当前文档通知告知你')
      expect(ui.el.textContent).toContain('待审核')
      expect(ui.el.textContent).toContain('查看举报记录')
      expect(ui.el.querySelector('[aria-label="举报编号"]')?.textContent).toBe(original.reportId)
      const confirm = ui.el.querySelector('.report-primary')
      expect(confirm?.textContent).toBe('我知道了')
      confirm.click()
      expect(onDone).toHaveBeenCalledOnce()
    } finally { ui.destroy() }
  })

  it('late successful response cannot repaint after identity becomes unavailable', async () => {
    let finish
    const provider = { getPending: () => [], submitReport: () => new Promise(resolve => { finish = resolve }) }
    const ui = createDocumentReport({ provider, initialReason: 'other' }); ui.el.querySelector('.report-primary').click()
    ui.setUnavailable(); finish(ack('original')); await settle()
    expect(ui.el.textContent).toContain('当前无法举报'); expect(ui.el.textContent).not.toContain('举报已接收'); ui.destroy()
  })
})

describe('same-origin foreground-free new-page handoff', () => {
  it('enables only configured host actions; a library/report adapter cannot enable fake move/delete/profile/create', async () => {
    const handler = vi.fn(async () => false); handler.supportedActions = ['list-knowledge-library', 'report', 'open-document-reference', 'open-in-app']; handler.openInAppLabel = '在浏览器中打开'
    const ed = { onDocumentAction: handler, session: { documentId: 'doc', user: { id: 'alice' }, can: () => true, getProvider: () => null }, featureEnabled: () => true, toolbarEnabled: () => true, shareCan: () => true, closeHeaderMenu: vi.fn(), larkDocConfig: { layout: {} }, modesConfig: {}, toggleSharePopover: vi.fn() }
    const state = toolbarUiMixin.methods.buildTopBarState.call(ed)
    expect(state).toMatchObject({ homeEnabled: false, profileEnabled: false, hostCreateEnabled: false, mobileOpenInAppLabel: '在浏览器中打开' })
    expect(documentMenuItems(ed).filter(i => ['move', 'duplicate', 'delete', 'widgets'].includes(i.id)).every(i => i.disabled)).toBe(true)
    expect(documentMenuChildren(ed, 'more').find(i => i.id === 'report').disabled).toBe(false)
    expect(documentMenuChildren(ed, 'more').find(i => i.id === 'offline').disabled).toBe(true)
    expect(await runDocumentMenuAction(ed, 'move')).toBe(false)
    createMenuMixin.methods.toggleCreateMenu.call(ed)
    expect(await toolbarUiMixin.methods.onMobileHeaderAction.call(ed, 'profile')).toBe(false)
    expect(handler).not.toHaveBeenCalled(); expect(ed.createMenuOpen).toBeUndefined()
    expect(await runDocumentMenuAction(ed, 'report')).toBe(false)
    expect(handler).toHaveBeenCalledOnce()
  })

  it('opens synchronously, transfers current CSRF without URL credentials, supports original-page reload, and rejects another actor', async () => {
    vi.stubGlobal('crypto', webcrypto)
    const channels = new Map()
    class Channel {
      constructor(name) { this.name = name; if (!channels.has(name)) channels.set(name, new Set()); channels.get(name).add(this) }
      postMessage(data) { for (const peer of channels.get(this.name)) if (peer !== this) queueMicrotask(() => peer.onmessage?.({ data })) }
      close() { channels.get(this.name).delete(this) }
    }
    vi.stubGlobal('BroadcastChannel', Channel)
    const f = fixture(), popup = { closed: false, opener: {} }, openWindow = vi.fn(() => popup)
    const host = createHttpDocumentHost({ ...f.options, openWindow, reportUrl: () => '/report', documentUrl: () => '/doc' })
    expect(host.handleAction({ action: 'report' })).toBe(true); expect(openWindow).toHaveBeenCalledOnce(); expect(popup.opener).toBeNull()
    const url = new URL(openWindow.mock.calls[0][0]); expect(url.href).not.toContain('csrf'); expect(url.href).not.toContain('alice')
    history.replaceState(null, '', url)
    expect(await receiveHttpDocumentHostIdentity()).toEqual({ principalId: 'alice', csrfToken: 'c'.repeat(43) })
    expect(await receiveHttpDocumentHostIdentity()).toMatchObject({ principalId: 'alice' })
    f.identity({ status: 'authenticated', principalId: 'bob', generation: 2 })
    const channel = [...channels.values()][0].values().next().value
    channel.postMessage = vi.fn(); channel.onmessage({ data: { type: 'identity-request' } }); expect(channel.postMessage).not.toHaveBeenCalled()
    host.destroy(); expect([...channels.values()][0].size).toBe(0)
  })

  it('refuses popup rejection and foreign URL without reporting success', () => {
    vi.stubGlobal('crypto', webcrypto); vi.stubGlobal('BroadcastChannel', class { close() {} })
    const f = fixture(), host = createHttpDocumentHost({ ...f.options, openWindow: () => null, reportUrl: () => '/report', documentUrl: () => 'https://foreign.example/' })
    expect(host.handleAction({ action: 'report', target: 'comment' })).toBe(false)
    expect(() => host.handleAction({ action: 'report' })).toThrow('HOST_POPUP_BLOCKED')
    expect(() => host.handleAction({ action: 'open-document-reference', documentId: 'doc' })).toThrow('HOST_TARGET_INVALID'); host.destroy()
  })

  it('a document-only report capability cannot enable or dispatch reply reporting; legacy handlers remain compatible', async () => {
    const handler = vi.fn(); handler.supportedActions = ['report']
    const ed = { onDocumentAction: handler, commentCan: () => true, commentAuthor: { id: 'alice' }, commentThreads: [{ id: 'thread', replies: [{ id: 'reply', author: { id: 'bob' } }] }] }
    expect(commentPanelMethods.commentMenuDisabled.call({ ed }, { id: 'report' })).toBe(true)
    expect(await commentPanelMethods.reportCommentReply.call({ ed }, 'thread', 'reply')).toBe(false)
    expect(handler).not.toHaveBeenCalled()
    delete handler.supportedActions
    expect(commentPanelMethods.commentMenuDisabled.call({ ed }, { id: 'report' })).toBe(false)
  })

  it('keeps an uncertain original operation in the URL when history returns to an earlier reason', async () => {
    document.body.innerHTML = '<p id="loading"></p>'
    history.replaceState(null, '', '/report?tenantId=tenant&docId=doc#handoff=' + 'a'.repeat(32))
    const html = fs.readFileSync(path.resolve(__dirname, '../../examples/document-report.html'), 'utf8')
    const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/import[^\n]+\n/g, '')
    const owner = { status: 'authenticated', principalId: 'alice', generation: 1 }
    let configured, pending = []
    const identity = { resumeCurrentSession: async () => owner, getState: () => owner, getCsrfToken: () => 'c'.repeat(43), subscribe: () => () => {}, dispose: vi.fn() }
    const provider = { getPending: () => pending, reset: vi.fn(), destroy: vi.fn() }
    const ui = { setUnavailable: vi.fn(), setReason: vi.fn(), destroy: vi.fn() }
    const boot = new Function('createHttpIdentityProvider', 'createHttpAuthorizationProvider', 'createHttpDocumentHostProvider', 'receiveHttpDocumentHostIdentity', 'mountHttpDocumentReport', `return (async()=>{${script}})()`)
    await boot(() => identity, () => ({ getCapabilities: async () => ({ canView: true }) }), options => { configured = options; return provider }, async () => ({ principalId: 'alice', csrfToken: 'c'.repeat(43) }), async () => ui)
    configured.onPending({ operationId: 'uncertain-original' }); pending = [{ operationId: 'uncertain-original' }]
    // A same-document history traversal does not run beforeunload.
    const earlier = new URL(location.href); earlier.hash = 'handoff=' + 'a'.repeat(32) + '&requestHash=' + hash
    history.replaceState(null, '', earlier); window.dispatchEvent(new PopStateEvent('popstate'))
    expect(new URLSearchParams(location.hash.slice(1)).get('operationId')).toBe('uncertain-original')
    expect(new URLSearchParams(location.hash.slice(1)).has('requestHash')).toBe(false)
    expect(ui.setReason).not.toHaveBeenCalled()
    window.dispatchEvent(new Event('pagehide'))
  })

  it.each(['handoff', 'mount'])('retains the initial original operation when history changes during %s', async stage => {
    document.body.innerHTML = '<p id="loading"></p>'
    const start = '/report?tenantId=tenant&docId=doc#handoff=' + 'a'.repeat(32) + '&operationId=initial-original&requestHash=' + hash
    history.replaceState(null, '', start)
    const html = fs.readFileSync(path.resolve(__dirname, '../../examples/document-report.html'), 'utf8')
    const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/import[^\n]+\n/g, '')
    const owner = { status: 'authenticated', principalId: 'alice', generation: 1 }
    const identity = { resumeCurrentSession: async () => owner, getState: () => owner, getCsrfToken: () => 'c'.repeat(43), subscribe: () => () => {}, dispose: vi.fn() }
    const provider = { resumeReport: vi.fn(), reset: vi.fn(), destroy: vi.fn() }
    const ui = { setUnavailable: vi.fn(), setReason: vi.fn(), destroy: vi.fn() }
    const boot = new Function('createHttpIdentityProvider', 'createHttpAuthorizationProvider', 'createHttpDocumentHostProvider', 'receiveHttpDocumentHostIdentity', 'mountHttpDocumentReport', `return (async()=>{${script}})()`)
    await boot(() => identity, () => ({ getCapabilities: async () => ({ canView: true }) }), () => provider, async () => {
      if (stage === 'handoff') history.replaceState(null, '', '/report?tenantId=tenant&docId=doc#handoff=' + 'a'.repeat(32))
      return { principalId: 'alice', csrfToken: 'c'.repeat(43) }
    }, async () => {
      if (stage === 'mount') history.replaceState(null, '', '/report?tenantId=tenant&docId=doc#handoff=' + 'a'.repeat(32))
      return ui
    })
    expect(provider.resumeReport).toHaveBeenCalledWith({ operationId: 'initial-original', requestHash: hash })
    expect(new URLSearchParams(location.hash.slice(1)).get('operationId')).toBe('initial-original')
    expect(new URLSearchParams(location.hash.slice(1)).get('requestHash')).toBe(hash)
  })

  it('boots from actual handoff, resumes original operation, and clears authenticated Alice UI when Bob replaces her', async () => {
    history.replaceState(null, '', '/report#handoff=' + 'a'.repeat(32) + '&operationId=original')
    document.body.innerHTML = '<p id="loading"></p>'
    const html = fs.readFileSync(path.resolve(__dirname, '../../examples/document-report.html'), 'utf8')
    const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/import[^\n]+\n/g, '')
    history.replaceState(null, '', '/report?tenantId=tenant&docId=doc' + location.hash)
    let owner = { status: 'authenticated', principalId: 'alice', generation: 1 }, listener, configured
    const identity = { resumeCurrentSession: vi.fn(async () => owner), getState: () => owner, getCsrfToken: () => 'c'.repeat(43), subscribe: fn => { listener = fn; fn(owner); return vi.fn() }, dispose: vi.fn() }
    const provider = { resumeReport: vi.fn(), reset: vi.fn(), destroy: vi.fn() }, ui = { setUnavailable: vi.fn(), setReason: vi.fn(), destroy: vi.fn() }
    const boot = new Function('createHttpIdentityProvider', 'createHttpAuthorizationProvider', 'createHttpDocumentHostProvider', 'receiveHttpDocumentHostIdentity', 'mountHttpDocumentReport', `return (async()=>{${script}})()`)
    await boot(() => identity, () => ({ getCapabilities: async () => ({ canView: true }) }), options => { configured = options; return provider }, async () => ({ principalId: 'alice', csrfToken: 'c'.repeat(43) }), async () => ui)
    expect(identity.resumeCurrentSession).toHaveBeenCalledWith({ csrfToken: 'c'.repeat(43) }); expect(provider.resumeReport).toHaveBeenCalledWith({ operationId: 'original' })
    configured.onPending({ operationId: 'second-original' }); expect(new URLSearchParams(location.hash.slice(1)).get('handoff')).toBe('a'.repeat(32))
    owner = { status: 'authenticated', principalId: 'bob', generation: 2 }; listener(owner)
    expect(provider.reset).toHaveBeenCalledOnce(); expect(ui.setUnavailable).toHaveBeenCalledOnce()
    window.dispatchEvent(new Event('pagehide'))
  })
})
