// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { LarkDoc } from '../../src/LarkDoc'
import { createDocumentSession } from '../../src/session/DocumentSession'
import { createWorkspaceController, createWorkspaceState } from '../../src/workspace/WorkspaceController'

const mounted = []

afterEach(() => {
  mounted.splice(0).reverse().forEach(({ doc, element }) => { doc.destroy(); element.remove() })
  vi.restoreAllMocks()
})

const capabilities = { canView: true, canEdit: true, canComment: true, canResolveComment: true, canCreateVersion: true, canRestoreVersion: true, canExport: true, canCopy: true }

/** 只由用例手动触发的受控流，避免真实 AI 服务。 */
function controlledProvider() {
  const calls = []
  const stream = vi.fn(args => {
    const handle = { cancelled: 0, cancel() { handle.cancelled += 1 } }
    calls.push({ args, handle })
    return handle
  })
  return { calls, stream, provider: { stream } }
}

function ownerHarness(user = 'actor-A') {
  const createRange = document.createRange.bind(document)
  vi.spyOn(document, 'createRange').mockImplementation(() => Object.assign(createRange(), {
    getClientRects: () => [], getBoundingClientRect: () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }),
  }))
  const session = createDocumentSession({ documentId: 'ai-owner', user: { id: user }, capabilities })
  const probe = createWorkspaceController({ state: createWorkspaceState({}) })
  const ready = vi.spyOn(Object.getPrototypeOf(probe), 'onReady')
  const persistence = { kind: 'memory', load: async () => null, save: async () => null, snapshots: async () => [], snapshot: async () => null, restore: async () => null }
  return {
    session,
    async mount(provider, options = {}) {
      const element = document.createElement('div'); document.body.append(element)
      const doc = new LarkDoc({ element, storage: 'none', session, persistence, content: '<p>正文从这里开始</p>', title: '标题', ai: provider, autosave: { enabled: false }, ...options })
      mounted.push({ doc, element })
      await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce())
      await ready.mock.results[0].value
      const controller = doc._handle.workspaceController
      expect(controller.state.initialized).toBe(true)
      expect(controller.writable()).toBe(true)
      return { doc, controller, state: controller.state, editor: doc.getEditor() }
    },
  }
}

describe('T091 AI same-session owner', () => {
  it.each([false, true])('047 飞书桌面页头可打开文档问答，禁用后旧按钮失效 compact=%s', async compactHeader => {
    const { mount } = ownerHarness()
    const { provider, calls } = controlledProvider()
    const { doc, state } = await mount({ ...provider, supportsDocumentContext: true }, { themePreset: 'feishu', config: { layout: { compactHeader } } })
    const host = doc._handle.nativeHost.host
    const button = await vi.waitFor(() => {
      const current = host.$refs.root.querySelector('.lark-doc-document-chat')
      expect(current).toBeTruthy()
      return current
    })
    expect(button.querySelector('svg')).toBeTruthy()
    expect(button.textContent).toBe('问问豆包')
    expect(button.getAttribute('title')).toBeNull()
    button.click()
    expect(state.aiDocumentChat).toBe(true)
    expect(calls).toHaveLength(0)
    doc.setReadonly(true)
    await vi.waitFor(() => expect(button.isConnected).toBe(false))
    button.click()
    expect(state.aiOpen).toBe(false)
  })

  it('048 文档改名同步更新引用和请求，重复进入不丢草稿、流或解绑选择', async () => {
    const { mount } = ownerHarness()
    const { provider, calls } = controlledProvider()
    const { controller, state, editor } = await mount({ ...provider, supportsDocumentContext: true })
    const before = editor.getJSON()
    controller.openSelectionAI(true)
    const epoch = state.aiChatEpoch
    state.aiPrompt = '我的草稿'
    controller.openSelectionAI(true)
    expect(state.aiPrompt).toBe('我的草稿')
    expect(state.aiChatEpoch).toBe(epoch)
    controller.setTitle('工作计划')
    await vi.waitFor(() => expect(state.aiReference.label).toBe('工作计划'))
    controller.setTitle('当前标题')
    await controller.sendAIChat()
    expect(calls[0].args.context.docContext).toEqual({ token: 'ai-owner', title: '当前标题' })
    controller.openSelectionAI(true)
    expect(calls[0].handle.cancelled).toBe(0)
    calls[0].args.onDone()
    controller.removeAIReference()
    controller.setTitle('改名')
    controller.openSelectionAI(true)
    expect(state.aiReference).toBeNull()
    expect(editor.getJSON()).toEqual(before)
  })

  it('048 文档问答撤销复制权限后不显示旧回复、不重发', async () => {
    const { session, mount } = ownerHarness()
    const { provider, calls } = controlledProvider()
    const { controller, state } = await mount({ ...provider, supportsDocumentContext: true })
    controller.openSelectionAI(true)
    state.aiPrompt = '发送'
    await controller.sendAIChat()
    const can = session.can.bind(session)
    vi.spyOn(session, 'can').mockImplementation(key => key !== 'canCopy' && can(key))
    calls[0].args.onChunk('过期回复')
    expect(state.aiPreview).toBe('')
    expect(state.aiOpen).toBe(false)
    expect(state.aiReference).toBeNull()
    expect(controller.openSelectionAI(true)).toBe(false)
    expect(calls).toHaveLength(1)
  })

  it('049 文档问答工具互斥、外部关闭，Esc 返回按钮，重新打开无旧状态', async () => {
    const { mount } = ownerHarness()
    const { provider, calls } = controlledProvider()
    const { controller, doc, state } = await mount({ ...provider, supportsDocumentContext: true }, { themePreset: 'feishu' })
    controller.openSelectionAI(true)
    const root = doc._handle.nativeHost.host.$refs.root
    await vi.waitFor(() => expect(root.querySelector('.lark-doc-document-ai-tools')).toBeTruthy())
    const panel = root.querySelector('.lark-doc-ai-panel')
    const tools = panel.querySelector('.lark-doc-document-ai-tools')
    const [attach, cloud, more, model] = tools.querySelectorAll(':scope > button')
    expect(attach.disabled).toBe(true)
    expect(panel.querySelector('h2').textContent).toContain('豆包工作，让 AI 帮你干活')
    expect(panel.querySelector('[aria-label="发送"]').disabled).toBe(true)
    cloud.click()
    expect(tools.querySelector('[role=menuitem]').textContent).toContain('工作')
    tools.querySelector('[role=menuitem]').click()
    expect(cloud.getAttribute('aria-expanded')).toBe('false')
    more.click()
    expect([...tools.querySelectorAll('[role=menuitem]')].map(b => b.textContent)).toEqual(['项目 ›', '技能 ›'])
    expect(tools.querySelectorAll('[role=menuitem]:disabled')).toHaveLength(2)
    model.click()
    expect(more.getAttribute('aria-expanded')).toBe('false')
    model.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
    expect(document.activeElement).toBe(model)
    expect(state.aiOpen).toBe(true)
    more.click()
    panel.querySelector('textarea').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(more.getAttribute('aria-expanded')).toBe('false')
    cloud.click()
    controller.closeAI(false)
    controller.openSelectionAI(true)
    await vi.waitFor(() => expect(root.querySelector('.lark-doc-document-ai-tools [aria-expanded=true]')).toBeNull())
    expect(calls).toHaveLength(0)
  })

  it('049 中文组词、空白和 Shift+Enter 不提交，显式 Enter 仅调用一次', async () => {
    const { mount } = ownerHarness()
    const { provider, calls } = controlledProvider()
    const { controller, doc } = await mount(provider, { themePreset: 'feishu' })
    controller.openSelectionAI(true)
    const root = doc._handle.nativeHost.host.$refs.root
    await vi.waitFor(() => expect(root.querySelector('[aria-label="发送"]')).toBeTruthy())
    const prompt = root.querySelector('.lark-doc-ai-panel textarea')
    const enter = opts => prompt.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...opts }))
    const input = s => { prompt.value = s; prompt.dispatchEvent(new Event('input')) }
    input('    ')
    enter()
    input('内容')
    await vi.waitFor(() => expect(root.querySelector('.lark-doc-ai-panel [aria-label="发送"]').disabled).toBe(false))
    prompt.dispatchEvent(new Event('compositionstart'))
    enter()
    prompt.dispatchEvent(new Event('compositionend'))
    enter({ shiftKey: true })
    expect(calls).toHaveLength(0)
    enter()
    enter()
    expect(calls).toHaveLength(1)
  })

  it('025 文档问答仅显式发送时附上文档标识，解绑后不携带正文或标题', async () => {
    const { mount } = ownerHarness()
    const { calls, provider } = controlledProvider()
    const { doc, controller, state } = await mount({ ...provider, supportsDocumentContext: true }, { themePreset: 'feishu', compactHeader: true })
    doc._handle.nativeHost.host.$emit('ai-request', 'document-chat')
    expect(calls).toHaveLength(0)
    expect(state.aiReference.kind).toBe('document')
    expect(state.aiReference.label).toBe(state.title)
    state.aiPrompt = '问题'
    await controller.sendAIChat()
    expect(calls[0].args.context.docContext).toEqual({ token: 'ai-owner', title: state.title })
    expect(calls[0].args.text).toBe('')
    calls[0].args.onDone()
    controller.removeAIReference()
    state.aiPrompt = '新问题'
    await controller.sendAIChat()
    expect(calls[1].args.context.scope).toBe('none')
    expect(calls[1].args.context.docContext).toBeUndefined()
  })

  it.each([true, false])('025 文档标识只发给明确接入的 HTTP 服务，解绑后省略 (%s)', async enabled => {
    const { mount } = ownerHarness()
    const request = vi.fn(async () => 'ok')
    const { controller, state } = await mount({ request, stream: false, endpoint: '/chat', supportsDocumentContext: enabled })
    controller.openSelectionAI(true)
    expect(!!state.aiReference).toBe(enabled)
    state.aiPrompt = '消息'
    await controller.sendAIChat()
    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce())
    expect(request.mock.calls[0][0].body.docContext).toEqual(enabled ? { token: 'ai-owner', title: state.title } : undefined)
    controller.removeAIReference()
    state.aiPrompt = '第二条'
    await controller.sendAIChat()
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2))
    expect(request.mock.calls[1][0].body).not.toHaveProperty('docContext')
  })

  it('lets the user choose a full-document action before the assistant submits', async () => {
    const { mount } = ownerHarness()
    const { calls, provider } = controlledProvider()
    const { doc, controller, state } = await mount(provider)
    doc._handle.nativeHost.host.$emit('ai-request', 'chat', 'desktop-toolbar')
    state.aiContextScope = 'document'
    controller.switchAIAction('summarize')
    expect(calls).toHaveLength(0)
    controller.generateAIPreview()
    expect(calls[0].args).toMatchObject({ action: 'summarize', context: { scope: 'document' } })
    calls[0].args.onDone()
    controller.switchAIAction('rewrite')
    expect(calls).toHaveLength(1)
    controller.generateAIPreview()
    expect(calls[1].args.action).toBe('rewrite')
  })

  it('preserves automatic generation on action changes in the original document menu', async () => {
    const { mount } = ownerHarness()
    const { calls, provider } = controlledProvider()
    const { doc, controller, state } = await mount(provider)
    doc._handle.nativeHost.host.$emit('ai-request', 'chat')
    expect(calls).toHaveLength(0)
    state.aiContextScope = 'document'
    controller.switchAIAction('summarize')
    expect(calls).toHaveLength(1)
    expect(calls[0].args.action).toBe('summarize')
  })

  it('only generates from the captured selection and keeps an explicitly removed citation out of requests', async () => {
    const { mount } = ownerHarness()
    const { calls, provider } = controlledProvider()
    const { controller, state, editor } = await mount(provider)
    editor.commands.setTextSelection({ from: 1, to: 3 })
    expect(controller.openSelectionAI()).toBe(true)
    controller.removeAIReference()
    controller.generateAIPreview()
    expect(calls).toHaveLength(0)
    expect(state.aiSelectionChat).toBe(true)
    state.aiPrompt = '独立提问'
    await controller.sendAIChat()
    expect(calls[0].args.context.scope).toBe('none')
    expect(calls[0].args.text).toBe('')
    controller.closeAI(false)

    editor.commands.setTextSelection({ from: 1, to: 3 })
    const text = editor.state.doc.textBetween(1, 3)
    expect(controller.openSelectionAI()).toBe(true)
    editor.commands.setTextSelection({ from: 4, to: 6 })
    state.aiPrompt = '保留请求条件'
    controller.generateAIPreview()
    expect(calls[1].args).toMatchObject({ text, prompt: '保留请求条件', range: { from: 1, to: 3 } })
    expect(state.aiSelectionChat).toBe(true)
    calls[1].args.onDone()
    state.aiPrompt = '尚未发送的新草稿'
    controller.regenerateAI()
    expect(calls[2].args).toMatchObject({ text, prompt: '保留请求条件', range: { from: 1, to: 3 } })
    calls[2].args.onDone()

    state.aiAction = 'continue'
    controller.generateAIPreview()
    calls[3].args.onChunk('续写')
    calls[3].args.onDone()
    expect(controller.acceptAI()).toBe(true)
    expect(editor.state.doc.textBetween(1, 5)).toBe(text + '续写')
  })

  it('retires the A stream, preview, copy and accept when the actor changes inside the same session', async () => {
    const { session, mount } = ownerHarness()
    const { calls, provider } = controlledProvider()
    const { controller, state, doc } = await mount(provider)
    const bodyBefore = doc.getJSON()

    controller.startAI('rewrite')
    expect(calls).toHaveLength(1)
    calls[0].args.onChunk('A 私有结果')
    expect(state.aiPreview).toBe('A 私有结果')

    session.user = { id: 'actor-B' }
    expect(doc.getSession().can('canEdit')).toBe(true)
    expect(state.aiOpen).toBe(false)
    expect(state.aiPreview).toBe('')
    expect(state.aiError).toBe('')
    expect(state.aiRunning).toBe(false)
    expect(calls[0].handle.cancelled).toBe(1)

    calls[0].args.onChunk('A 迟到内容')
    calls[0].args.onDone()
    expect(state.aiPreview).toBe('')
    expect(state.aiMessages).toEqual([])

    await controller.copyAIPreview()
    expect(state.notice).not.toContain('已复制')
    expect(controller.acceptAI('insert')).toBe(false)
    expect(doc.getJSON()).toEqual(bodyBefore)
  })

  it('retires A when only the authorization generation rotates, even though B can still edit', async () => {
    const { session, mount } = ownerHarness()
    const { calls, provider } = controlledProvider()
    const { controller, state, doc } = await mount(provider)
    const bodyBefore = doc.getJSON()
    session.setProvider('authorization', { getCapabilities: async () => capabilities })
    await session.refreshCapabilities()

    controller.startAI('rewrite')
    expect(calls).toHaveLength(1)
    calls[0].args.onChunk('A 私有结果')
    const capabilitiesBefore = session._authorizationGeneration
    await session.refreshCapabilities()
    expect(session._authorizationGeneration).toBeGreaterThan(capabilitiesBefore)
    expect(doc.getSession().can('canEdit')).toBe(true)
    expect(state.aiOpen).toBe(false)
    expect(state.aiPreview).toBe('')
    expect(calls[0].handle.cancelled).toBe(1)

    calls[0].args.onChunk('A 迟到内容')
    calls[0].args.onDone()
    expect(state.aiPreview).toBe('')
    expect(controller.acceptAI('insert')).toBe(false)
    expect(doc.getJSON()).toEqual(bodyBefore)
  })

  it('keeps the same-owner flow intact and writes B back with Undo', async () => {
    const { session, mount } = ownerHarness()
    const { calls, provider } = controlledProvider()
    const { controller, state, doc } = await mount(provider)
    const bodyBefore = doc.getJSON()

    controller.startAI('rewrite')
    calls[0].args.onChunk('A 私有结果')
    calls[0].args.onDone()
    expect(state.aiPreview).toBe('A 私有结果')
    expect(state.aiRunning).toBe(false)
    expect(calls[0].handle.cancelled).toBe(0)
    controller.acceptAI('insert')
    expect(doc.getText()).toContain('A 私有结果')
    doc.undo()
    expect(doc.getJSON()).toEqual(bodyBefore)

    session.user = { id: 'actor-B' }
    controller.startAI('rewrite')
    expect(calls).toHaveLength(2)
    calls[1].args.onChunk('B 新结果')
    calls[1].args.onDone()
    expect(state.aiPreview).toBe('B 新结果')
    expect(state.aiStatus).toBe('已完成，等待确认')
    controller.acceptAI('insert')
    expect(doc.getText()).toContain('B 新结果')
    expect(doc.getText()).not.toContain('A 私有结果')
    doc.undo()
    expect(doc.getJSON()).toEqual(bodyBefore)
  })
})
