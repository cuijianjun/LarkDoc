// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'

// ProseMirror 在模块加载时决定 Mod 键。此文件覆盖 macOS 的真实键位映射。
vi.hoisted(() => Object.defineProperty(window.navigator, 'platform', { configurable: true, value: 'MacIntel' }))
import { createDomRenderer } from '../../src/mount/domRenderer'
import { resetExternalProviders } from '../../src/core/embed/provider-registry'

// jsdom 不提供 Range 布局几何；编辑器 focus 链路会读它。
const zeroRect = () => ({ left: 0, right: 1, top: 0, bottom: 1, width: 1, height: 1 })
Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [zeroRect()] })
Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: zeroRect })

const PREFERENCES_KEY = 'lark-doc:translation-preferences'
const cleanups = []

function mount(props = {}, on = {}) {
  const element = document.createElement('div')
  document.body.appendChild(element)
  const renderer = createDomRenderer()
  const handle = renderer.mount({
    element,
    props: {
      storage: 'none',
      initialContent: '<p>正文一</p><p>正文二</p>',
      initialTitle: 'Docker 本地协作文档',
      config: { layout: { compactHeader: true } },
      ...props,
    },
    on,
  })
  cleanups.push(() => { renderer.destroy(handle); element.remove() })
  return { ...handle, renderer, handle, vm: handle.nativeHost.host, tick: () => handle.nativeHost.host.$nextTick() }
}

function press(node, key) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  node.dispatchEvent(event)
  return event
}

async function settle(vm) {
  for (let i = 0; i < 12; i += 1) await Promise.resolve()
  await vm.$nextTick()
}

function createProvider() {
  const requests = []
  const provider = {
    contentFormat: 'text',
    stream(args) {
      requests.push(args)
      const input = String(args.text ?? '')
      const english = input === 'Docker 本地协作文档'
        ? 'Docker Local Collaboration Doc'
        : `EN:${input}`
      args.onStart?.()
      args.onChunk?.(english)
      args.onDone?.()
      return { cancel: vi.fn() }
    },
  }
  return { provider, requests }
}

function documentThreads() {
  return [
    { id: 'thread:1', scope: 'document', resolved: false, tombstone: false,
      replies: [{ id: 'reply:1', content: '原评论一', tombstone: false }] },
    { id: 'thread:2', scope: 'document', resolved: false, tombstone: false,
      replies: [{ id: 'reply:2', content: '原评论二', tombstone: false }] },
    { id: 'thread:3', scope: 'document', resolved: false, tombstone: false,
      replies: [{ id: 'reply:3', content: '原评论三', tombstone: false }] },
  ]
}

afterEach(() => {
  cleanups.splice(0).reverse().forEach(cleanup => cleanup())
  resetExternalProviders()
  vi.restoreAllMocks()
  vi.useRealTimers()
  localStorage.clear()
})

describe('翻译偏好模态与双语并列（FR-618 / FR-619 / FR-625）', () => {
  it('关闭翻译或撤销复制权限时不再发出标题和正文请求，并取消在途翻译', async () => {
    const cancel = vi.fn(), stream = vi.fn(() => ({ cancel }))
    const { vm, root, handle, renderer } = mount({ aiProvider: { stream } })
    root.dataset.themePreset = 'feishu'
    expect(vm.openTranslationMode('en')).toBe(true)
    await vi.waitFor(() => expect(stream).toHaveBeenCalled())
    renderer.update(handle, { config: { features: { translation: false } } })
    await vi.waitFor(() => expect(vm.translationModeOpen).toBe(false))
    expect(cancel).toHaveBeenCalled()
    stream.mockClear()
    expect(vm.openTranslationMode('en')).toBe(false)
    renderer.update(handle, { config: { features: { translation: true } } })
    await settle(vm)
    vi.spyOn(vm, 'contentCopyAllowed').mockReturnValue(false)
    expect(vm.openTranslationMode('en')).toBe(false)
    expect(stream).not.toHaveBeenCalled()
  })

  it('025 仅译文预览展示真实译文，保留原文提示，切换模式和退出不写入', async () => {
    const { provider, requests } = createProvider()
    const { vm, root } = mount({ aiProvider: provider })
    root.dataset.themePreset = 'feishu'
    const before = vm.editor.getJSON()
    vm.openTranslationMode('en')
    await settle(vm)
    const preview = () => [...root.querySelectorAll('.lark-doc-translation-only')]
    expect(preview().map(el => el.textContent)).toEqual(['EN:正文一', 'EN:正文二'])
    expect(preview()[0].title).toBe('正文一')
    expect(root.querySelector('.lark-doc-translation-title-en').textContent).toBe('Docker Local Collaboration Doc')
    expect(root.textContent).toContain('翻译校验助手')
    vm.setTranslationDisplay('both')
    await settle(vm)
    expect(root.querySelectorAll('.lark-doc-translation-pair-en')).toHaveLength(2)
    vm.setTranslationDisplay('only')
    await settle(vm)
    expect(preview()).toHaveLength(2)
    expect(requests).toHaveLength(3)
    vm.setTranslationDisplay('both')
    vm.localTitle = '已更新标题'
    vm.setTranslationDisplay('only')
    await settle(vm)
    expect(root.querySelector('.lark-doc-translation-title-en').hidden).toBe(true)
    vm.closeTranslationMode()
    await settle(vm)
    expect(preview()).toHaveLength(0)
    expect(root.textContent).not.toContain('翻译校验助手')
    expect(vm.editor.getJSON()).toEqual(before)
  })

  it.each(['标题', '授权'])('025 %s变化后不显示迟到译文或发送评论', async what => {
    const pending = []
    const { vm, root } = mount({ aiProvider: { stream(args) { pending.push(args) } } })
    root.dataset.themePreset = 'feishu'
    vm.commentThreads = documentThreads()
    vm.openTranslationMode('en')
    vm.setTranslationDisplay('both')
    if (what === '标题') vm.localTitle = '新标题'
    else vm.session._authorizationGeneration += 1
    vm.setTranslationDisplay('only')
    expect(pending).toHaveLength(3)
    pending.forEach(req => { req.onChunk('late'); req.onDone() })
    await settle(vm)
    expect(pending).toHaveLength(3)
    expect(vm.translationTitleEnglish).toBe('')
    expect(root.querySelector('.lark-doc-translation-only')).toBeNull()
  })

  it('默认偏好：仅译文 / 英语 / 自动翻译关 / 20 项自动语种全开且不含 en/vi/ru/de', async () => {
    const { vm } = mount()
    const prefs = vm.translationPreferences
    expect(prefs.display).toBe('only')
    expect(prefs.defaultLanguage).toBe('en')
    expect(prefs.autoTranslate).toBe(false)
    const codes = Object.keys(prefs.autoLanguages)
    expect(codes).toHaveLength(20)
    expect(codes).not.toContain('en')
    expect(codes).not.toContain('vi')
    expect(codes).not.toContain('ru')
    expect(codes).not.toContain('de')
    expect(Object.values(prefs.autoLanguages).every(v => v === true)).toBe(true)
  })

  it('坏 JSON 静默降级为默认；合法持久化数据被读取', async () => {
    localStorage.setItem(PREFERENCES_KEY, '{bad json')
    const first = mount()
    expect(() => first.vm.loadTranslationPreferences()).not.toThrow()
    expect(first.vm.translationPreferences.display).toBe('only')
    expect(first.vm.translationPreferences.autoTranslate).toBe(false)

    localStorage.setItem(PREFERENCES_KEY, JSON.stringify({
      display: 'both', defaultLanguage: 'ja', autoTranslate: true,
      autoLanguages: { ja: false },
    }))
    const second = mount()
    second.vm.loadTranslationPreferences()
    expect(second.vm.translationPreferences.display).toBe('both')
    expect(second.vm.translationPreferences.defaultLanguage).toBe('ja')
    expect(second.vm.translationPreferences.autoTranslate).toBe(true)
    expect(second.vm.translationPreferences.autoLanguages.ja).toBe(false)
    expect(second.vm.translationPreferences.autoLanguages.ko).toBe(true)
  })

  it('⚙ 打开偏好模态：aria / 文案 / 默认单选项 / toggle 关态', async () => {
    const { root, vm } = mount()
    vm.openTranslationMode('en')
    await settle(vm)
    expect(vm.openTranslationPreferences()).toBe(true)
    await settle(vm)
    const dialog = root.querySelector('.lark-doc-translation-preferences-dialog')
    expect(dialog).not.toBeNull()
    expect(dialog.getAttribute('role')).toBe('dialog')
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.querySelector('.lark-doc-translation-preferences-title').textContent).toBe('翻译偏好')
    expect(dialog.querySelector('.lark-doc-translation-preferences-close')).not.toBeNull()
    const text = dialog.textContent
    for (const copy of ['翻译显示效果', '仅译文', '原文和译文', '默认翻译成的语言', '英语', '自动翻译']) {
      expect(text).toContain(copy)
    }
    const only = dialog.querySelector('input[type="radio"][value="only"]')
    const both = dialog.querySelector('input[type="radio"][value="both"]')
    expect(only.checked).toBe(true)
    expect(both.checked).toBe(false)
    expect(dialog.querySelectorAll('.lark-doc-translation-preferences-sample').length).toBe(2)
    const toggle = dialog.querySelector('.lark-doc-translation-preferences-toggle')
    expect(toggle.getAttribute('role')).toBe('switch')
    expect(toggle.getAttribute('aria-checked')).toBe('false')
  })

  it('切到「原文和译文」：即时生效 + toast + 落账户偏好 + 正文出现灰底英译行', async () => {
    const { provider, requests } = createProvider()
    const { root, vm } = mount({ aiProvider: provider })
    vm.commentThreads = documentThreads()
    vm.openTranslationMode('en')
    await settle(vm)
    vm.openTranslationPreferences()
    await settle(vm)
    const dialog = root.querySelector('.lark-doc-translation-preferences-dialog')
    const both = dialog.querySelector('input[type="radio"][value="both"]')
    both.checked = true
    both.dispatchEvent(new Event('change', { bubbles: true }))

    expect(vm.translationPreferences.display).toBe('both')
    expect(JSON.parse(localStorage.getItem(PREFERENCES_KEY)).display).toBe('both')
    expect(vm.docToast).toBe('✓ 设置成功')
    expect((vm.docToasts || []).map(item => item.text)).toContain('✓ 设置成功')

    await settle(vm)
    await settle(vm)
    const pairs = [...root.querySelectorAll('.lark-doc-translation-pair-en')]
    expect(pairs.map(node => node.textContent)).toEqual(['EN:正文一', 'EN:正文二'])
    expect(pairs.every(node => node.getAttribute('contenteditable') === 'false')).toBe(true)
    // 中文原文块仍在，译文不写进正文文档
    const docText = vm.editor.state.doc.textContent
    expect(docText).toContain('正文一')
    expect(docText).toContain('正文二')
    expect(docText).not.toContain('EN:')
    // 真实 provider 被调用：action=translate + 默认目标语言 en + system 提示词
    expect(requests.length).toBeGreaterThan(0)
    expect(requests.every(args => args.action === 'translate')).toBe(true)
    expect(requests.every(args => args.language === 'en' && typeof args.system === 'string' && args.system.length > 0)).toBe(true)
    // 评论挂英译（3 条）
    expect(vm.commentTranslations['thread:1:reply:1']).toEqual({ source: '原评论一', content: 'EN:原评论一' })
    expect(vm.commentTranslations['thread:3:reply:3']).toEqual({ source: '原评论三', content: 'EN:原评论三' })
    expect(Object.keys(vm.commentTranslations)).toHaveLength(3)
  })

  it('关闭偏好模态不改正文；重开记忆选中态；清理后重新挂载仍记得', async () => {
    const { provider } = createProvider()
    const { root, vm } = mount({ aiProvider: provider })
    vm.openTranslationMode('en')
    await settle(vm)
    vm.openTranslationPreferences()
    await settle(vm)
    vm.setTranslationDisplay('both')
    await settle(vm)
    const before = JSON.stringify(vm.editor.getJSON())

    root.querySelector('.lark-doc-translation-preferences-close').click()
    expect(root.querySelector('.lark-doc-translation-preferences-dialog')).toBeNull()
    expect(vm.translationPreferencesOpen).toBe(false)
    expect(vm.translationModeOpen).toBe(true)
    expect(JSON.stringify(vm.editor.getJSON())).toBe(before)
    expect(root.querySelectorAll('.lark-doc-translation-pair-en').length).toBe(2)

    vm.openTranslationPreferences()
    await settle(vm)
    const reopened = root.querySelector('.lark-doc-translation-preferences-dialog')
    expect(reopened.querySelector('input[type="radio"][value="both"]').checked).toBe(true)
    expect(reopened.querySelector('input[type="radio"][value="only"]').checked).toBe(false)
    expect(reopened.querySelector('.lark-doc-translation-preferences-toggle').getAttribute('aria-checked')).toBe('false')
  })

  it('偏好账户级：销毁后重新挂载自动恢复「原文和译文」', async () => {
    const first = mount()
    first.vm.openTranslationMode('en')
    first.vm.loadTranslationPreferences()
    first.vm.setTranslationDisplay('both')
    await settle(first.vm)
    first.renderer.destroy(first.handle)
    cleanups.pop()()

    const second = mount()
    second.vm.openTranslationMode('en')
    await settle(second.vm)
    expect(second.vm.translationPreferences.display).toBe('both')
  })

  it('Escape 分层：先关语言下拉，再关偏好模态，不退出翻译态', async () => {
    const { provider } = createProvider()
    const { root, vm } = mount({ aiProvider: provider })
    vm.openTranslationMode('en')
    await settle(vm)
    vm.toggleTranslationLanguageMenu()
    await settle(vm)
    vm.openTranslationPreferences()
    await settle(vm)
    expect(vm.translationLanguageMenuOpen).toBe(true)
    expect(vm.translationPreferencesOpen).toBe(true)
    const dialog = root.querySelector('.lark-doc-translation-preferences-dialog')
    expect(dialog).not.toBeNull()

    press(document.body, 'Escape')
    await settle(vm)
    expect(vm.translationLanguageMenuOpen).toBe(false)
    expect(vm.translationPreferencesOpen).toBe(true)
    expect(vm.translationModeOpen).toBe(true)

    press(document.body, 'Escape')
    await settle(vm)
    expect(vm.translationPreferencesOpen).toBe(false)
    expect(root.querySelector('.lark-doc-translation-preferences-dialog')).toBeNull()
    expect(vm.translationModeOpen).toBe(true)
  })

  it('标题双行：display=both 时英文标题挂在标题下方且不污染中文标题节点', async () => {
    const { provider } = createProvider()
    const { root, vm } = mount({ aiProvider: provider })
    vm.openTranslationMode('en')
    await settle(vm)
    const chinese = root.querySelector('.lark-doc-mobile-document-title')
    expect(chinese).not.toBeNull()
    expect(chinese.textContent).toBe('Docker 本地协作文档')
    const english = root.querySelector('.lark-doc-translation-title-en')
    expect(english).not.toBeNull()
    expect(english.hidden).toBe(true)

    vm.setTranslationDisplay('both')
    await settle(vm)
    await settle(vm)
    expect(chinese.textContent).toBe('Docker 本地协作文档')
    expect(english.parentElement.classList.contains('lark-doc-mobile-document-heading')).toBe(true)
    expect(english.hidden).toBe(false)
    expect(english.textContent).toBe('Docker Local Collaboration Doc')
    // 英文标题行位于中文标题之后
    expect(chinese.compareDocumentPosition(english) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    // 切回「仅译文」：双语残留清掉
    vm.setTranslationDisplay('only')
    await settle(vm)
    expect(root.querySelectorAll('.lark-doc-translation-pair-en').length).toBe(0)
    expect(english.hidden).toBe(true)
    expect(english.textContent).toBe('')
  })

  it('退出翻译态完全回退中文原视图：无译文残留、评论仍 3 条、偏好保留、可逆', async () => {
    const { provider } = createProvider()
    const { root, vm } = mount({ aiProvider: provider })
    vm.commentThreads = documentThreads()
    vm.openTranslationMode('en')
    await settle(vm)
    const snapshot = JSON.stringify(vm.editor.getJSON())
    const beforeCount = vm.commentDocumentCount
    expect(beforeCount).toBe(3)

    vm.setTranslationDisplay('both')
    await settle(vm)
    await settle(vm)
    expect(root.querySelectorAll('.lark-doc-translation-pair-en').length).toBe(2)
    expect(Object.keys(vm.commentTranslations)).toHaveLength(3)

    vm.closeTranslationMode()
    await settle(vm)
    expect(vm.translationModeOpen).toBe(false)
    expect(root.querySelectorAll('.lark-doc-translation-pair-en').length).toBe(0)
    expect(root.querySelector('.lark-doc-translation-title-en').hidden).toBe(true)
    expect(root.querySelector('.lark-doc-translation-title-en').textContent).toBe('')
    expect(root.querySelector('.lark-doc-translation-preferences-dialog')).toBeNull()
    expect(Object.keys(vm.commentTranslations)).toHaveLength(0)
    expect(vm.commentThreads).toHaveLength(3)
    expect(vm.commentDocumentCount).toBe(3)
    expect(JSON.stringify(vm.editor.getJSON())).toBe(snapshot)
    // 账户偏好保留
    expect(vm.translationPreferences.display).toBe('both')

    // 可逆：再次进入仍按记忆偏好显示双语
    vm.openTranslationMode('en')
    await settle(vm)
    await settle(vm)
    expect(root.querySelectorAll('.lark-doc-translation-pair-en').length).toBe(2)
  })

  it('切语言重新翻译：旧语种译文被替换', async () => {
    const { provider, requests } = createProvider()
    const { root, vm } = mount({ aiProvider: provider })
    vm.openTranslationMode('en')
    await settle(vm)
    vm.setTranslationDisplay('both')
    await settle(vm)
    await settle(vm)
    expect([...root.querySelectorAll('.lark-doc-translation-pair-en')].map(n => n.textContent))
      .toEqual(['EN:正文一', 'EN:正文二'])
    requests.length = 0

    vm.selectTranslationLanguage('ja')
    await settle(vm)
    await settle(vm)
    expect(requests.length).toBeGreaterThan(0)
    expect(requests.every(args => args.language === 'ja')).toBe(true)
    expect([...root.querySelectorAll('.lark-doc-translation-pair-en')].map(n => n.textContent))
      .toEqual(['EN:正文一', 'EN:正文二'])
  })

  it('无翻译服务时不伪造译文、不抛错、正文不变', async () => {
    const { root, vm } = mount()
    vm.openTranslationMode('en')
    await settle(vm)
    const snapshot = JSON.stringify(vm.editor.getJSON())
    expect(() => vm.setTranslationDisplay('both')).not.toThrow()
    await settle(vm)
    await settle(vm)
    expect(root.querySelectorAll('.lark-doc-translation-pair-en').length).toBe(0)
    expect(root.querySelector('.lark-doc-translation-title-en').hidden).toBe(true)
    expect(JSON.stringify(vm.editor.getJSON())).toBe(snapshot)
    expect(vm.docToast).toBe('未配置翻译服务，请联系文档管理员。')
  })

  it('provider 报错/空译文时不伪造译文并提示', async () => {
    const emptyProvider = {
      contentFormat: 'text',
      stream(args) { args.onStart?.(); args.onDone?.(); return { cancel: vi.fn() } },
    }
    const { root, vm } = mount({ aiProvider: emptyProvider })
    vm.openTranslationMode('en')
    await settle(vm)
    vm.setTranslationDisplay('both')
    await settle(vm)
    await settle(vm)
    expect(root.querySelectorAll('.lark-doc-translation-pair-en').length).toBe(0)
    expect(vm.docToast).toBe('翻译服务未返回译文。')
  })

  it('销毁时摘除偏好模态与全局监听，之后按 Escape 不抛错', async () => {
    const { renderer, handle, root, vm } = mount()
    vm.openTranslationMode('en')
    await settle(vm)
    vm.openTranslationPreferences()
    await settle(vm)
    expect(root.querySelector('.lark-doc-translation-preferences-dialog')).not.toBeNull()
    renderer.destroy(handle)
    expect(vm.translationPreferencesOpen).toBe(false)
    expect(document.querySelector('.lark-doc-translation-preferences-dialog')).toBeNull()
    expect(() => press(document.body, 'Escape')).not.toThrow()
  })
})

describe('插入全部译文与单步撤销（FR-622 ~ FR-624）', () => {
  const confirm = '.lark-doc-translation-confirm'
  const decorations = '.lark-doc-translation-original, .lark-doc-translation-english, .lark-doc-translation-ai-note'

  async function openInsert(props = {}) {
    const host = mount(props)
    const { vm, root } = host
    vm.commentThreads = documentThreads()
    vm.openTranslationMode('en')
    await settle(vm)
    const before = vm.editor.getJSON()
    root.querySelector('.lark-doc-translation-insert-all').click()
    const bubble = root.querySelector(confirm)
    return { ...host, bubble, before, insert: () => bubble.querySelector(confirm + '-insert').click() }
  }

  it.each(['取消', 'Escape', '外部'])('%s 关闭确认，排版无菜单，未发请求也未写入', async action => {
    const { provider, requests } = createProvider()
    const { vm, root, bubble, before } = await openInsert({ aiProvider: provider })
    expect(bubble.querySelector(confirm + '-info').textContent).toBe('ⓘ')
    expect(bubble.querySelector(confirm + '-title').textContent).toBe('确定插入全部译文吗？')
    const layout = bubble.querySelector(confirm + '-layout')
    expect(layout.textContent).toBe('译文排版：段落对照 ▾')
    const buttons = [...bubble.querySelectorAll('button[type="button"]')]
    expect(buttons.map(b => b.textContent)).toEqual([layout.textContent, '取消', '插入'])
    const menus = () => [...root.querySelectorAll('[role="menu"],[role="listbox"],[role="option"]')]
    const previous = menus()
    layout.click()
    expect(menus()).toEqual(previous)
    expect(vm.translationConfirmOpen).toBe(true)
    if (action === '取消') buttons[1].click()
    else if (action === 'Escape') press(layout, action)
    else document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(root.querySelector(confirm)).toBeNull()
    if (action !== '外部') expect(document.activeElement).toBe(root.querySelector('.lark-doc-translation-insert-all'))
    expect(vm.translationModeOpen).toBe(true)
    expect(requests).toHaveLength(0)
    expect(vm.editor.getJSON()).toEqual(before)
    expect(vm.localTitle).toBe('Docker 本地协作文档')
    expect(vm.commentTranslations).toEqual({})
  })

  it('Escape 依次关闭语言菜单、偏好、确认气泡', async () => {
    const { vm } = await openInsert()
    vm.openTranslationPreferences()
    vm.toggleTranslationLanguageMenu()
    await settle(vm)
    for (const state of [[false, true, true], [false, false, true], [false, false, false]]) {
      press(document.body, 'Escape')
      await settle(vm)
      expect([vm.translationLanguageMenuOpen, vm.translationPreferencesOpen, vm.translationConfirmOpen]).toEqual(state)
    }
    expect(vm.translationModeOpen).toBe(true)
  })

  it('点击插入，一次事务写入标题、段落对照和三条评论，正文 Meta+z 还原快照', async () => {
    const { provider, requests } = createProvider()
    const { vm, root, insert, before } = await openInsert({ aiProvider: provider })
    const editor = vm.editor
    const previous = { 'thread:1:reply:1': { source: '原评论一', content: '旧译文' } }
    vm.commentTranslations = { ...previous }
    const writes = []
    editor.on('transaction', ({ transaction }) => { if (transaction.docChanged) writes.push(transaction.meta) })
    insert()
    expect(root.querySelector(confirm)).toBeNull()
    expect(vm.docToasts).toContainEqual(expect.objectContaining({ text: '正在插入译文...', tone: 'brand' }))
    expect(vm.translationInserting).toBe(true)
    await settle(vm)
    expect(vm.translationInserting).toBe(false)
    expect(requests.map(r => r.text)).toEqual(['Docker 本地协作文档', '正文一', '正文二', '原评论一', '原评论二', '原评论三'])
    expect(requests.every(r => r.action === 'translate' && r.language === 'en')).toBe(true)
    expect(writes).toHaveLength(1)
    expect(writes[0]).not.toHaveProperty('server_writes')
    expect(vm).not.toHaveProperty('server_writes')
    expect(vm.localTitle).toBe('Docker 本地协作文档 | Docker Local Collaboration Doc')
    expect(editor.getJSON().content.map(p => p.content[0].text)).toEqual(['正文一', 'EN:正文一', '正文二', 'EN:正文二'])
    for (const name of ['original', 'english', 'ai-note']) {
      expect(root.querySelectorAll('.lark-doc-translation-' + name)).toHaveLength(2)
    }
    expect(root.querySelector('.lark-doc-translation-ai-note').textContent).toContain('English content translated by AI')
    expect(vm.commentThreads).toEqual(documentThreads())
    expect(vm.commentTranslations).toEqual({
      'thread:1:reply:1': { source: '原评论一', content: 'EN:原评论一' },
      'thread:2:reply:2': { source: '原评论二', content: 'EN:原评论二' },
      'thread:3:reply:3': { source: '原评论三', content: 'EN:原评论三' },
    })
    editor.view.focus()
    const undo = modifier => editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'z', code: 'KeyZ', bubbles: true, cancelable: true, [modifier]: true,
    }))
    undo('ctrlKey')
    expect(writes).toHaveLength(1)
    undo('metaKey')
    await settle(vm)
    expect(editor.getJSON()).toEqual(before)
    expect(vm.localTitle).toBe('Docker 本地协作文档')
    expect(vm.commentTranslations).toEqual(previous)
    expect(vm._translationInsertEntries).toEqual([])
    expect(root.querySelectorAll(decorations)).toHaveLength(0)
  })

  it.each([
    ['无服务', {}, '未配置翻译服务，请联系文档管理员。'],
    ['禁网', { config: { network: { mode: 'offline' } }, aiProvider: { kind: 'endpoint', endpoint: 'https://example.invalid/ai', stream: vi.fn() } }, '当前网络策略禁止访问翻译服务。'],
    ['空译文', { aiProvider: { stream(args) { args.onDone() } } }, '翻译服务未返回译文。'],
    ['最后一条评论失败', { aiProvider: { stream(args) {
      if (args.text === '原评论三') args.onError(new Error('failed'))
      else { args.onChunk('translated'); args.onDone() }
    } } }, '翻译失败，请切换语种后重试。'],
  ])('%s 时提示并保持零写入', async (scenario, props, message) => {
    const { vm, root, insert, before } = await openInsert(props)
    insert()
    await settle(vm)
    expect(vm.docToast).toBe(message)
    if (scenario === '禁网') expect(props.aiProvider.stream).not.toHaveBeenCalled()
    expect(vm.translationInserting).toBe(false)
    expect(vm.editor.getJSON()).toEqual(before)
    expect(vm.localTitle).toBe('Docker 本地协作文档')
    expect(vm.commentTranslations).toEqual({})
    expect(root.querySelectorAll(decorations)).toHaveLength(0)
  })

  it.each([
    ['空正文', { initialContent: '<p></p>' }],
    ['超出字数限制', { config: { limits: { maxLength: 8 } } }],
  ])('%s 时不单独改写标题或评论', async (scenario, props) => {
    const { provider, requests } = createProvider()
    const { vm, root, before, insert } = await openInsert({ ...props, aiProvider: provider })
    insert()
    await settle(vm)
    expect(vm.editor.getJSON()).toEqual(before)
    expect(vm.localTitle).toBe('Docker 本地协作文档')
    expect(vm.commentTranslations).toEqual({})
    expect(vm._translationInsertSnapshot).toBeFalsy()
    expect(root.querySelectorAll(decorations)).toHaveLength(0)
    expect(vm.translationInserting).toBe(false)
    if (scenario === '空正文') expect(requests).toHaveLength(0)
  })

  it.each(['退出', '销毁'])('%s 清除气泡、插件、监听和快照', async action => {
    const { vm, renderer, handle, insert } = await openInsert({ aiProvider: createProvider().provider })
    insert()
    await settle(vm)
    expect(vm._translationInsertSnapshot).toBeTruthy()
    const off = vi.spyOn(vm.editor, 'off')
    const listener = vm._translationInsertOnTransaction
    vm.insertAllTranslations()
    expect(document.querySelector(confirm)).not.toBeNull()
    if (action === '退出') vm.closeTranslationMode()
    else renderer.destroy(handle)
    expect(document.querySelector(confirm)).toBeNull()
    expect(vm.translationInserting).toBe(false)
    expect(vm._translationInsertKey).toBeNull()
    expect(vm._translationInsertSnapshot).toBeNull()
    expect(off).toHaveBeenCalledWith('transaction', listener)
    expect(() => press(document.body, 'Escape')).not.toThrow()
  })

  it.each(['正文变化', '标题变化', '评论变化', '撤销编辑权', '退出'])('等待翻译期间%s，丢弃迟到结果', async action => {
    const pending = []
    const { vm, insert } = await openInsert({ aiProvider: { stream(args) { pending.push(args) } } })
    insert()
    expect(pending).toHaveLength(6)
    if (action === '正文变化') vm.editor.commands.insertContent('新内容')
    else if (action === '标题变化') vm.localTitle = '新标题'
    else if (action === '评论变化') vm.commentThreads[0].replies[0].content = '新评论'
    else if (action === '撤销编辑权') vm.editor.setEditable(false)
    else vm.closeTranslationMode()
    const current = vm.editor.getJSON()
    const title = vm.localTitle
    pending.forEach(args => { args.onChunk('late'); args.onDone() })
    await settle(vm)
    expect(vm.editor.getJSON()).toEqual(current)
    expect(vm.localTitle).toBe(title)
    expect(vm.commentTranslations).toEqual({})
    expect(vm.translationInserting).toBe(false)
  })
})

describe('自动翻译偏好（FR-626 ~ FR-628）', () => {
  const selector = '.lark-doc-translation-preferences-'
  async function preferences() {
    const { vm, root } = mount()
    vm.openTranslationMode('en')
    await settle(vm)
    const settings = root.querySelector('.lark-doc-translation-settings')
    settings.click()
    return { vm, root, settings, find: name => root.querySelector(selector + name) }
  }

  it('开关即时反馈、持久化，关态移除入口且保持正文原样', async () => {
    const { vm, find } = await preferences()
    const before = vm.editor.getJSON()
    const toggle = find('toggle')
    expect(find('auto-entry')).toBeNull()
    toggle.click()
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    expect(find('auto-entry').textContent).toBe('设置需要自动翻译的语言 ›')
    expect(vm.docToast).toBe('✓ 设置成功')
    expect(JSON.parse(localStorage.getItem(PREFERENCES_KEY)).autoTranslate).toBe(true)
    toggle.click()
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(find('auto-entry')).toBeNull()
    expect(JSON.parse(localStorage.getItem(PREFERENCES_KEY)).autoTranslate).toBe(false)
    expect(vm.editor.getJSON()).toEqual(before)
  })

  it('两处入口共用 20 种语言，切高棉文、返回、关闭后重挂载保持选择', async () => {
    const { vm, find, settings } = await preferences()
    const before = vm.editor.getJSON()
    find('toggle').click()
    find('auto-entry').click()
    const back = find('back')
    expect(back.textContent).toBe('‹ 返回')
    expect(document.activeElement).toBe(back)
    const toggles = [...find('dialog').querySelectorAll('[role="switch"]')]
    expect(toggles.map(el => el.getAttribute('aria-label'))).toEqual([
      '简体中文', '日语', '泰语', '印地语', '印度尼西亚语', '繁体中文', '法语', '西班牙语', '葡萄牙语', '韩语',
      '意大利语', '阿拉伯语', '波兰语', '菲律宾语', '马来语', '土耳其语', '匈牙利语', '缅甸语', '孟加拉语', '高棉文',
    ])
    expect(toggles.every(el => el.getAttribute('aria-checked') === 'true')).toBe(true)
    const khmer = toggles[19]
    const toastCount = vm.docToasts.length
    khmer.focus()
    khmer.click()
    expect(document.activeElement).toBe(khmer)
    expect(khmer.getAttribute('aria-checked')).toBe('false')
    expect(khmer.closest('[data-language-code="km"]').classList.contains('is-off')).toBe(true)
    expect(vm.docToasts).toHaveLength(toastCount + 1)
    expect(vm.docToast).toBe('✓ 设置成功')
    expect(JSON.parse(localStorage.getItem(PREFERENCES_KEY)).autoLanguages.km).toBe(false)
    back.click()
    expect(document.activeElement).toBe(find('auto-entry'))
    expect(find('title').textContent).toBe('翻译偏好')
    find('language-row').click()
    expect(find('dialog').querySelector('[aria-label="高棉文"]').getAttribute('aria-checked')).toBe('false')
    find('close').click()
    expect(find('dialog')).toBeNull()
    expect(document.activeElement).toBe(settings)
    expect(vm.editor.getJSON()).toEqual(before)
    const next = await preferences()
    next.find('auto-entry').click()
    const saved = next.find('dialog').querySelector('[aria-label="高棉文"]')
    expect(saved.getAttribute('aria-checked')).toBe('false')
    saved.click()
    expect(saved.closest('[data-language-code="km"]').classList.contains('is-off')).toBe(false)
    expect(next.vm.translationPreferences.autoLanguages.km).toBe(true)
    press(saved, 'Escape')
    expect(next.find('dialog')).toBeNull()
  })

  it('存储写入失败时保留本次会话选择', async () => {
    const { settings, find } = await preferences()
    vi.spyOn(window.Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    find('toggle').click()
    find('close').click()
    settings.click()
    expect(find('toggle').getAttribute('aria-checked')).toBe('true')
    expect(find('auto-entry')).not.toBeNull()
  })
})

it('145 翻译偏好只复用同租户同用户，匿名不读取已登录设置', async () => {
  const { default: mixin } = await import('../../src/components/lark-doc/editor/translationModeMixin')
  const vm = { ...mixin.methods, session: { tenantId: 'one', user: { id: 'alice' } } }
  vm.loadTranslationPreferences()
  vm.translationPreferences.display = 'both'
  vm.saveTranslationPreferences()
  vm.session.user = { id: 'bob' }
  expect(vm.loadTranslationPreferences().display).toBe('only')
  vm.session = { tenantId: 'two', user: { id: 'alice' } }
  expect(vm.loadTranslationPreferences().display).toBe('only')
  vm.session = null
  expect(vm.loadTranslationPreferences().display).toBe('only')
  vm.session = { tenantId: 'one', user: { id: 'alice' } }
  expect(vm.loadTranslationPreferences().display).toBe('both')
})

it('145 翻译中身份变更立即关闭原有偏好和翻译态', async () => {
  const { vm, root } = mount()
  vm.session.user = { id: 'alice' }
  vm.openTranslationMode('en')
  vm.setTranslationDisplay('both')
  vm.openTranslationPreferences()
  const dialog = () => root.querySelector('.lark-doc-translation-preferences-dialog')
  expect(dialog()).not.toBeNull()
  vm.session.user = { id: 'bob' }
  vm.session.emit('capabilities', vm.session.getCapabilities())
  await settle(vm)
  expect(dialog()).toBeNull()
  expect(vm.translationModeOpen).toBe(false)
  expect(vm.translationDisplay()).toBe('only')
  vm.openTranslationMode('en')
  vm.openTranslationPreferences()
  dialog().querySelector('.lark-doc-translation-preferences-toggle').click()
  expect(vm.translationPreferences.autoTranslate).toBe(true)
})
