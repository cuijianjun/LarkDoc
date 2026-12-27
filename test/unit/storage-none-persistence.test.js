// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LarkDoc } from '../../src/LarkDoc'
import { isAutoSaveEnabled } from '../../src/components/lark-doc/larkDocConfig'
import { createDocumentSession } from '../../src/session/DocumentSession'
import { createPersistenceWorkspace } from '../../src/providers/persistence'

const DRAFT_KEY = 'tiptap-vue2:lark-doc:draft'
const mounted = []

function seedDraft(text) {
  const value = JSON.stringify({
    title: '上一次的草稿',
    json: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
    updatedAt: Date.now(),
  })
  localStorage.setItem(DRAFT_KEY, value)
  return value
}

function mount(options = {}, omitContent = false) {
  const element = document.createElement('div')
  document.body.appendChild(element)
  let resolveReady
  const ready = new Promise(resolve => { resolveReady = resolve })
  const doc = new LarkDoc({
    element,
    ...(omitContent ? {} : { content: '<p>本次传入的正文</p>' }),
    ...options,
    onReady: payload => { options.onReady?.(payload); resolveReady() },
  })
  mounted.push({ element, doc })
  return { element, doc, ready }
}

function hostAdapter(draft = null) {
  return {
    load: vi.fn(async () => draft),
    save: vi.fn(async () => null),
    snapshots: vi.fn(async () => []),
    snapshot: vi.fn(async () => null),
    restore: vi.fn(async () => null),
  }
}

// 复刻宿主 wrapper 的真实写法：`this.instance = new LarkDoc(...)`。
// 若 ready 在构造函数内部同步派发，回调里拿到的 instance 还是 null。
function readyTimingProbe(options = {}) {
  const element = document.createElement('div')
  document.body.appendChild(element)
  let instance = null
  let resolveReady
  const ready = new Promise(resolve => { resolveReady = resolve })
  const seen = []
  const doc = new LarkDoc({
    element,
    content: '<p>本次传入的正文</p>',
    ...options,
    onReady: payload => {
      seen.push({
        hasInstance: Boolean(instance),
        html: instance ? instance.getHTML() : null,
        hasDocumentHandle: Boolean(payload && payload.document),
      })
      resolveReady()
    },
  })
  instance = doc
  mounted.push({ element, doc })
  return { ready, seen }
}

const tick = () => new Promise(resolve => setTimeout(resolve, 30))

beforeEach(() => {
  // jsdom 不提供 Range 布局几何；块手柄定位会读 getClientRects。
  vi.spyOn(document, 'createRange').mockImplementation(() => {
    const range = new Range()
    range.getClientRects = () => []
    range.getBoundingClientRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 })
    return range
  })
})

afterEach(() => {
  mounted.splice(0).reverse().forEach(({ doc, element }) => { doc.destroy(); element.remove() })
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('storage: none 是持久化总闸', () => {
  it('宿主的 features.persistence:true 不能重新打开内置草稿，也不会覆盖本次正文', async () => {
    const seeded = seedDraft('上一次的旧草稿正文')
    const { doc, ready } = mount({ storage: 'none', features: { persistence: true } })

    expect(doc.config.features.persistence).toBe(false)
    expect(isAutoSaveEnabled(doc.config)).toBe(false)
    await ready
    await tick()

    expect(doc.getText()).toBe('本次传入的正文')
    expect(localStorage.getItem(DRAFT_KEY)).toBe(seeded)
  })

  it('旧草稿在本次编辑后也不会被改写', async () => {
    const seeded = seedDraft('上一次的旧草稿正文')
    const { doc, ready } = mount({
      storage: 'none',
      features: { persistence: true },
      autosave: { delay: 0 },
    })
    await ready
    expect(doc.setContent('<p>编辑后的新正文</p>')).toBe(true)
    await tick()

    expect(doc.getText()).toBe('编辑后的新正文')
    expect(localStorage.getItem(DRAFT_KEY)).toBe(seeded)
  })

  it('config.features.persistence:true 这条旧入口同样被 storage:none 覆盖', async () => {
    seedDraft('上一次的旧草稿正文')
    const { doc, ready } = mount({ storage: 'none', config: { features: { persistence: true } } })

    expect(doc.config.features.persistence).toBe(false)
    await ready
    expect(doc.getText()).toBe('本次传入的正文')
  })

  it('热更新可见功能时不重新启用浏览器保存或覆盖草稿', async () => {
    const seeded = seedDraft('上一次的旧草稿正文')
    const { doc, element, ready } = mount({ storage: 'none', autosave: { delay: 0 } })
    await ready
    doc.patchProps({ config: { features: { outline: false, persistence: true } } })
    expect(doc.getConfig().features.outline).toBe(false)
    expect(doc.getConfig().features.persistence).toBe(false)
    expect(element.querySelector('button[aria-label="保存"]')).toBeNull()
    doc.setContent('<p>新正文仍由宿主保存</p>')
    await tick()
    expect(localStorage.getItem(DRAFT_KEY)).toBe(seeded)
  })

  it('解绑宿主持久化会话立即关闭保存，不回落到浏览器', async () => {
    const seeded = seedDraft('保留的浏览器草稿')
    const adapter = hostAdapter()
    const { doc, ready } = mount({ storage: 'none', providers: { persistence: adapter }, autosave: { delay: 0 } })
    await ready
    expect(doc.getConfig().features.persistence).toBe(true)
    doc.patchProps({ session: null })
    expect(doc.getConfig().features.persistence).toBe(false)
    doc.patchProps({ providers: { persistence: adapter }, config: { features: { outline: false } } })
    expect(doc.getConfig().features.persistence).toBe(false)
    doc.setContent('<p>独立文档</p>')
    await tick()
    expect(adapter.save).not.toHaveBeenCalled()
    expect(localStorage.getItem(DRAFT_KEY)).toBe(seeded)
  })

  it('自定义渲染器不公开句柄属性时仍记得已解绑的会话', () => {
    const renderer = {
      mount: ({ element }) => element,
      getRoot: element => element,
      getInstance: () => null,
      update: vi.fn(),
      destroy() {},
    }
    const { doc } = mount({ storage: 'none', providers: { persistence: hostAdapter() }, rendererFactory: () => renderer })
    doc.patchProps({ session: null })
    doc.patchProps({ config: { features: { outline: false } } })
    expect(renderer.update).toHaveBeenLastCalledWith(expect.any(HTMLElement), { config: { features: { outline: false, persistence: false } } })
  })

  it('默认不读取旧草稿，显式空正文保持为空', async () => {
    const seeded = seedDraft('上一次的旧草稿正文')
    const reads = vi.spyOn(Storage.prototype, 'getItem')
    const writes = vi.spyOn(Storage.prototype, 'setItem')
    const a = mount({ title: 'A 新版' })
    const b = mount({ title: 'B', content: '<h2>B 正文</h2>' })
    const c = mount({ title: 'C', content: '' })
    await Promise.all([a.ready, b.ready, c.ready])
    expect([a.doc.getText(), b.doc.getText(), c.doc.getText()].map(text => text.trim())).toEqual(['本次传入的正文', 'B 正文', ''])
    expect([a.doc.getTitle(), b.doc.getTitle(), c.doc.getTitle()]).toEqual(['A 新版', 'B', 'C'])
    expect(a.doc.config.features.persistence).toBe(false)
    await Promise.all([a.doc.save(), b.doc.save(), c.doc.save()])
    expect(reads.mock.calls.some(([key]) => key.startsWith(DRAFT_KEY))).toBe(false)
    expect(writes.mock.calls.some(([key]) => key.startsWith(DRAFT_KEY))).toBe(false)
    expect(localStorage.getItem(DRAFT_KEY)).toBe(seeded)
  })

  it('本地草稿按账号和文档恢复，传入正文优先；旧草稿经确认才迁入当前文档', async () => {
    const old = seedDraft('旧草稿')
    const options = { storage: 'local', storageNamespace: 'sdk-test', autosave: { enabled: false } }
    const a = mount({ ...options, documentId: 'A', user: { id: 'alice' }, title: 'A', content: '<p>A 已存正文</p>' })
    await a.ready
    expect(await a.doc.save()).toBe(true)
    const opened = mount({ ...options, documentId: 'A', user: { id: 'alice' } }, true)
    const supplied = mount({ ...options, documentId: 'A', user: { id: 'alice' }, content: '' })
    const other = mount({ ...options, documentId: 'A', user: { id: 'bob' }, content: '' })
    await Promise.all([opened.ready, supplied.ready, other.ready])
    expect(opened.doc.getText()).toBe('A 已存正文')
    expect(supplied.doc.getText()).toBe('')
    expect(await other.doc.readLocalDraft()).toBeNull()
    expect(await supplied.doc.readLocalDraft({ legacy: true })).toMatchObject({ title: '上一次的草稿' })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    expect(await supplied.doc.restoreLocalDraft({ legacy: true })).toBe(false)
    expect(supplied.doc.getText()).toBe('')
    expect(await supplied.doc.restoreLocalDraft({ legacy: true })).toBe(true)
    expect(confirm).toHaveBeenCalledTimes(2)
    expect(supplied.doc.getText()).toBe('旧草稿')
    expect(localStorage.getItem(DRAFT_KEY)).toBe(old)
  })

  it('显式本地模式缺少稳定归属时显示状态并拒绝写入', async () => {
    const { doc, element, ready } = mount({ storage: 'local' })
    await ready
    expect(element.textContent).toContain('本地保存需配置稳定的文档归属')
    expect(await doc.save()).toBe(false)
  })

  it('显式本地配置也不能覆盖协作或 Provider 失败', async () => {
    const options = { storage: 'local', storageNamespace: 'sdk-test', documentId: 'no-fallback' }
    const scoped = createPersistenceWorkspace({ storage: localStorage, scope: JSON.stringify(['local', 'sdk-test', null, 'no-fallback']) })
    const backend = hostAdapter()
    backend.load.mockRejectedValueOnce(new Error('读取失败'))
    backend.save.mockRejectedValueOnce(new Error('保存失败'))
    const host = mount({ ...options, persistence: backend })
    const collab = mount({ ...options, mode: 'collaborative', persistence: backend })
    await Promise.all([host.ready, collab.ready])
    expect(backend.load).toHaveBeenCalledOnce()
    await host.doc.save()
    await collab.doc.save()
    expect(backend.save).toHaveBeenCalledOnce()
    expect(scoped.load()).toBeNull()
    expect(await host.doc.save()).toBe(true)
  })

  it('宿主注入 persistence 适配器时，storage:none 仍走宿主落点', async () => {
    const draft = {
      title: '宿主草稿',
      schemaVersion: 1,
      json: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '后端返回的正文' }] }] },
    }
    const adapter = hostAdapter(draft)
    const { doc, ready } = mount({ storage: 'none', persistence: adapter })

    expect(doc.config.features.persistence).toBe(true)
    await ready
    expect(adapter.load).toHaveBeenCalledTimes(1)
    expect(doc.getText()).toBe('后端返回的正文')
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull()
    doc.patchProps({ config: { features: { outline: false } } })
    expect(doc.getConfig().features.persistence).toBe(true)
    await doc.save()
    expect(adapter.save).toHaveBeenCalledTimes(1)
  })

  it('有适配器时宿主仍可用 features.persistence:false 主动关闭', async () => {
    const adapter = hostAdapter(null)
    const { doc, ready } = mount({ storage: 'none', persistence: adapter, features: { persistence: false } })

    expect(doc.config.features.persistence).toBe(false)
    await ready
    await tick()
    expect(adapter.load).not.toHaveBeenCalled()
    expect(adapter.save).not.toHaveBeenCalled()
    expect(doc.getText()).toBe('本次传入的正文')
  })

  it('providers.persistence / session provider 也识别为宿主落点', async () => {
    const adapter = hostAdapter(null)
    const fromProviders = mount({ storage: 'none', providers: { persistence: adapter } })
    expect(fromProviders.doc.config.features.persistence).toBe(true)
    await fromProviders.ready
    expect(adapter.load).toHaveBeenCalledTimes(1)
    expect(fromProviders.doc.getText()).toBe('本次传入的正文')

    const session = createDocumentSession({ providers: { persistence: hostAdapter(null) } })
    const fromSession = mount({ storage: 'none', session })
    expect(fromSession.doc.config.features.persistence).toBe(true)
    await fromSession.ready
    expect(session.getProvider('persistence')).not.toBeNull()
    expect(fromSession.doc.getText()).toBe('本次传入的正文')
  })

  it('关掉内置草稿后 ready 仍在 new LarkDoc() 返回之后派发，宿主可读取实例', async () => {
    const { ready, seen } = readyTimingProbe({ storage: 'none', features: { persistence: true } })
    await ready

    expect(seen).toHaveLength(1)
    expect(seen[0].hasInstance).toBe(true)
    expect(seen[0].hasDocumentHandle).toBe(true)
    expect(seen[0].html).toContain('本次传入的正文')
  })

  it('开启内置草稿时 ready 时序一致（对照组）', async () => {
    const { ready, seen } = readyTimingProbe()
    await ready

    expect(seen).toHaveLength(1)
    expect(seen[0].hasInstance).toBe(true)
    expect(seen[0].hasDocumentHandle).toBe(true)
    expect(seen[0].html).toContain('本次传入的正文')
  })
})
