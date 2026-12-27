// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTopBar } from '../../src/ui/topBar'
import { createBlockHandle } from '../../src/ui/blockHandle'
import blockHandleUi from '../../src/components/lark-doc/editor/blockHandleUiMixin'
import blockHandle from '../../src/components/lark-doc/editor/blockHandleMixin'
import overlayDismiss from '../../src/components/lark-doc/editor/overlayDismissMixin'
import blockMenu from '../../src/components/lark-doc/editor/blockMenuMixin'
import toolbarUi from '../../src/components/lark-doc/editor/toolbarUiMixin'
import { LarkDoc } from '../../src/LarkDoc'
import { validateDocument } from '../../src/core/documentValidation'
import { Schema } from '@tiptap/pm/model'
import { registerFeature } from '../../src/core/features/registry'

const fixtureSchema = new Schema({ nodes: { doc: { content: 'block+' }, paragraph: { group: 'block', content: 'text*' }, text: { group: 'inline' } } })

const originalWidth = window.innerWidth, mounted = []
afterEach(() => {
  mounted.splice(0).reverse().forEach(ui => ui.destroy())
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth })
  document.body.replaceChildren(); vi.restoreAllMocks()
})

describe('mobile block AI availability', () => {
  function blockAi(provider, network = { mode: 'open' }) {
    const target = fixtureSchema.node('doc', null, [fixtureSchema.node('paragraph', null, fixtureSchema.text('AI target'))])
    const owner = { ...blockMenu.methods, aiProvider: provider, larkDocConfig: { network }, featureEnabled: () => true, writable: () => true,
      $refs: { root: document.body }, $emit: vi.fn(), editor: { state: { doc: target }, commands: { setTextSelection: vi.fn() }, view: { focus: vi.fn() } },
      handleRange: { from: 0, to: target.content.size }, shareCan: () => false, templateSaveAllowed: () => false,
      blockMenuOpen: true, visibleBlockTypeActions: [], visibleBlockListActions: [{ id: 'translate', label: '翻译', icon: 'translate' }],
      isBlockActionEnabled: () => true, handleTableHeaderState: () => ({}), colorPaletteOptions: [],
      blockAlignValue: () => 'left', blockAlignIndent: () => 0, blockAlignCanIncrease: () => false,
      closeBlockMenu: vi.fn(), handleActionRange: () => ({ from: 0, to: target.content.size }) }
    const emitAiRequest = blockHandleUi.methods.blockHandleHandlers.call(owner).emitAiRequest
    const ui = createBlockHandle({ host: document.body, handlers: {
      blockAction: id => blockMenu.methods.blockAction.call(owner, id), emitAiRequest,
    } }); mounted.push(ui)
    const paint = () => ui.updateMenu(blockHandleUi.methods.buildBlockMenuState.call(owner))
    ui.updateChrome({ visible: true, mobile: true, buttonKind: 'main' }); paint()
    const translate = () => [...ui.el.querySelectorAll('.lark-doc-block-menu-row')].find(button => button.textContent === '翻译')
    return { owner, ui, paint, translate, emitAiRequest }
  }

  it('018 keeps the paragraph menu through hover and Escape, dismisses only the child', () => {
    vi.useFakeTimers()
    const { owner, ui, paint } = blockAi()
    const root = document.createElement('div')
    root.dataset.themePreset = 'feishu'
    Object.assign(owner, { $refs: { root }, blockMenuOpen: false, closeBlockMenu: blockMenu.methods.closeBlockMenu,
      handleBlockNode: () => owner.editor.state.doc.firstChild, refreshHandleHighlight: vi.fn(),
      setHandleHighlight: vi.fn(), positionBlockMenu: vi.fn(), focus: vi.fn(), $nextTick: vi.fn() })
    try {
      const hover = () => owner.openBlockMenuOnHover(new MouseEvent('mouseenter'))
      hover(); vi.advanceTimersByTime(900); expect(owner.blockMenuOpen).toBe(false)
      owner.onBlockHandleLeave(); vi.advanceTimersByTime(1000); expect(owner.blockMenuOpen).toBe(false)
      hover(); vi.advanceTimersByTime(1000); expect(owner.blockMenuOpen).toBe(true)
      owner.onBlockHandleLeave(); vi.advanceTimersByTime(3500)
      overlayDismiss.methods.closeOverlay.call(owner, true)
      expect(owner.blockMenuOpen).toBe(true)
      owner.openBlockAlignMenuOnHover(); paint()
      expect(ui.alignMenuEl.querySelectorAll('button:not([hidden])')).toHaveLength(5)
      owner.openBlockColorMenuOnHover(); paint()
      const groups = ui.colorMenuEl.querySelectorAll('[role=group]')
      expect([...groups].map(group => group.children.length)).toEqual([8, 16])
      expect(groups[1].firstChild.getAttribute('aria-label')).toBe('背景颜色 透明')
      expect(groups[1].firstChild.getAttribute('aria-checked')).toBe('true')
      owner.closeBlockMenu(); expect(owner.blockMenuOpen).toBe(false)
    } finally { vi.useRealTimers() }
  })

  it.each([
    { label: 'missing', provider: undefined }, { label: 'null', provider: null }, { label: 'false', provider: false },
    { label: 'invalid', provider: {} }, { label: 'disabled', provider: { enabled: false } },
    { label: 'offline endpoint', provider: { endpoint: 'https://blocked.example.test/ai' }, network: { mode: 'offline' } },
    { label: 'offline string', provider: 'https://blocked.example.test/ai', network: { mode: 'offline' } },
  ])('disables translate and AI without a usable allowed adapter ($label)', ({ provider, network }) => {
    const { owner, ui, translate, emitAiRequest } = blockAi(provider, network)
    expect(translate().disabled).toBe(true)
    expect(translate().title).toContain('服务')
    expect(ui.el.querySelector('.lark-doc-block-menu-ai').disabled).toBe(true)
    translate().click(); ui.el.querySelector('.lark-doc-block-menu-ai').click()
    blockMenu.methods.blockAction.call(owner, 'translate'); emitAiRequest('rewrite')
    expect(owner.$emit).not.toHaveBeenCalled(); expect(owner.editor.view.focus).not.toHaveBeenCalled()
  })

  it('keeps both existing routes for an actual allowed adapter without generating while rendering', () => {
    const stream = vi.fn(), { owner, ui, translate } = blockAi({ stream })
    expect(translate().disabled).toBe(false)
    expect(ui.el.querySelector('.lark-doc-block-menu-ai').disabled).toBe(false)
    translate().click(); ui.el.querySelector('.lark-doc-block-menu-ai').click()
    expect(owner.$emit.mock.calls).toEqual([['ai-request', 'translate'], ['ai-request', 'rewrite']])
    expect(owner.editor.commands.setTextSelection).toHaveBeenCalledTimes(2)
    expect(owner.editor.commands.setTextSelection).toHaveBeenLastCalledWith({ from: 1, to: owner.editor.state.doc.content.size - 1 })
    expect(owner.editor.view.focus).toHaveBeenCalledOnce(); expect(stream).not.toHaveBeenCalled()
  })

  it.each(['provider', 'network'])('rejects old enabled buttons when the %s is retired', reason => {
    const { owner, ui, paint, translate } = blockAi({ endpoint: 'https://allowed.example.test/ai' })
    const oldTranslate = translate(), oldAi = ui.el.querySelector('.lark-doc-block-menu-ai')
    if (reason === 'provider') owner.aiProvider = null
    else owner.larkDocConfig.network = { mode: 'offline' }
    oldTranslate.click(); oldAi.click()
    expect(owner.$emit).not.toHaveBeenCalled()
    paint(); expect(translate().disabled).toBe(true); expect(oldAi.disabled).toBe(true)
  })
})
async function dismissInsertPicker(element) {
  await vi.waitFor(() => expect(element.querySelector('.lark-doc-command-menu')).not.toBeNull())
  element.querySelector('.lark-doc-command-menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await vi.waitFor(() => expect(element.querySelector('.lark-doc-command-menu')).toBeNull())
}
function phone() { Object.defineProperty(window, 'innerWidth', { configurable: true, value: 393 }) }
function stubRanges() {
  const createRange = document.createRange.bind(document)
  vi.spyOn(document, 'createRange').mockImplementation(() => Object.assign(createRange(), {
    getClientRects: () => [], getBoundingClientRect: () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 }),
  }))
}
function shell(extra = {}, handlers = {}) {
  phone()
  const host = document.createElement('section'), paper = document.createElement('div'), body = document.createElement('div')
  host.className = 'lark-doc'; paper.className = 'lark-doc-paper'; body.className = 'lark-doc-editor-content'
  paper.append(body); host.append(paper); document.body.append(host)
  let state = { referenceMobileMenu: true, title: 'Document title', headerVisible: true, homeEnabled: true, membersEnabled: true,
    libraryEnabled: false, outlineVisible: true, outlineOpen: false, currentDocumentId: 'doc-a', mobileContextKey: 'doc-a|viewer',
    currentUser: { id: 'viewer', name: 'Current viewer' }, ...extra }
  const onHeading = vi.fn(), onStart = vi.fn(), onMembers = vi.fn(), onMore = vi.fn(), onMoreItem = vi.fn()
  const ui = createTopBar({ host, paperHost: paper, overlayHost: host,
    handlers: { openMembers: onMembers, toggleTopbarMore: onMore, topbarMoreItem: onMoreItem,
      toggleOutline: () => { state = { ...state, outlineOpen: !state.outlineOpen }; paint() }, ...handlers } })
  const paint = () => ui.update({ ...state, onOutlineHeading: onHeading, onOutlineStart: onStart })
  paint(); mounted.push(ui)
  return { ui, host, paper, body, onHeading, onMembers, onMore, onMoreItem, set: patch => { state = { ...state, ...patch }; paint() } }
}

function desktopExtras(extra = {}) {
  const ui = shell({ compactHeader: true })
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
  ui.host.dataset.themePreset = 'feishu'
  const run = vi.fn(async () => true)
  ui.set({ headerAction: () => run, documentMetadata: { authors: [{ id: 'a', name: '作者', department: '设计', signature: '签名' }] }, ...extra })
  return { ...ui, run, find: label => [...ui.host.querySelectorAll('button')].find(x => x.textContent === label) }
}

it('025 名片只用授权作者资料，换人关闭，旧按钮失效', () => {
  const { host, set, find, run } = desktopExtras()
  host.querySelector('.lark-doc-paper-author').click()
  const metadata = { authors: [{ id: 'a', name: '作者', department: '设计', signature: '签名' }], modifiedAt: Date.now() }
  set({ documentMetadata: metadata })
  expect(host.querySelector('.lark-doc-paper-person-card').textContent).toContain('设计')
  metadata.authors[0].department = '编辑'
  set({ documentMetadata: metadata })
  expect(host.querySelector('.lark-doc-paper-person-card')).toBeNull()
  host.querySelector('.lark-doc-paper-author').click()
  const old = find('消息')
  old.click()
  expect(run).toHaveBeenCalledWith({ authorId: 'a' })
  set({ mobileContextKey: 'other' })
  expect(host.querySelector('.lark-doc-paper-person-card')).toBeNull()
  old.click(); expect(run).toHaveBeenCalledOnce()
})

it.each([false, true])('050 飞书桌面个人菜单只显示当前用户明确提供的组织和认证，compact=%s', async compactHeader => {
  stubRanges()
  const element = document.body.appendChild(document.createElement('div'))
  const user = { id: 'alice', name: '小林', organization: '研发中心', verified: true }
  const action = Object.assign(vi.fn(async () => true), { supportedActions: ['settings'] })
  const doc = new LarkDoc({ element, user, documentId: 'test-doc', storage: 'none', themePreset: 'feishu',
    config: { layout: { compactHeader } }, onDocumentAction: action })
  mounted.push(doc)
  const avatar = await vi.waitFor(() => {
    const current = element.querySelector('.lark-doc-mobile-avatar.has-account')
    expect(current).toBeTruthy()
    return current
  })
  avatar.click()
  const menu = element.querySelector('.lark-doc-account-menu')
  expect(menu.textContent).toContain('小林')
  expect(menu.textContent).toContain('研发中心')
  expect(menu.textContent).toContain('已认证')
  expect(menu.textContent).not.toContain('切换账号')
  const settings = [...menu.querySelectorAll('button')].find(item => item.textContent === '设置')
  settings.click()
  expect(action).toHaveBeenCalledWith({ action: 'settings', documentId: 'test-doc', actorId: 'alice' })
})

it('050 撤下资料立即关闭旧菜单，缺失及非布尔认证不显示已认证', () => {
  const { host, set, find, run } = desktopExtras({ currentUser: { id: 'viewer', name: '名字', organization: '部门', verified: true } })
  const avatar = host.querySelector('.lark-doc-mobile-avatar')
  avatar.click()
  const old = find('设置')
  set({ currentUser: { id: 'viewer', name: '名字', verified: 'false' } })
  expect(old.isConnected).toBe(false)
  old.click()
  expect(run).not.toHaveBeenCalled()
  avatar.click()
  expect(host.querySelector('.lark-doc-account-menu').textContent).not.toMatch(/部门|已认证/)
  set({ currentUser: null })
  expect(host.querySelector('.lark-doc-account-menu')).toBeNull()
})

it('051 主项回显外观，方向键只展开和返回，语言顺序与宿主一致', () => {
  const { host, find, run } = desktopExtras({ mobileHostHandler: { language: 'ja' } })
  const setTheme = vi.fn()
  host._larkDocTheme = { getTheme: () => ({ theme: 'system', resolved: { theme: 'dark' } }), setTheme }
  const avatar = host.querySelector('.lark-doc-mobile-avatar')
  avatar.click()
  const appearance = find('外观'), language = find('语言')
  expect(appearance.dataset.current).toBe('跟随系统')
  const key = (node, key) => node.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key }))
  key(appearance, 'ArrowLeft')
  expect(document.activeElement).toBe(find('跟随系统'))
  key(document.activeElement, 'ArrowRight')
  expect(document.activeElement).toBe(appearance)
  expect(appearance.getAttribute('aria-expanded')).toBe('false')
  key(language, 'ArrowLeft')
  expect(document.activeElement).toBe(find('日本語'))
  const languages = [...host.querySelectorAll('.lark-doc-account-menu [aria-pressed]')]
  expect(languages.map(item => item.textContent)).toEqual(['简体中文', '繁體中文（中國香港）', '繁體中文（中國台灣）', 'English', '日本語', 'Bahasa Indonesia', 'Bahasa Melayu', 'Deutsch', 'Español', 'Français', 'Italiano', 'Português (Brasil)', 'Tiếng Việt', 'Русский', 'ไทย', '한국어'])
  key(document.activeElement, 'End')
  expect(document.activeElement).toBe(find('한국어'))
  key(document.activeElement, 'Escape')
  expect(document.activeElement).toBe(language)
  key(language, 'Escape')
  expect(document.activeElement).toBe(avatar)
  expect(setTheme).not.toHaveBeenCalled()
  expect(run).not.toHaveBeenCalled()
})

it('051 语言提交跨菜单防重，明确失败可重试，悬停不提交', async () => {
  const { host, find, run } = desktopExtras()
  let resolve
  run.mockImplementationOnce(() => new Promise(done => { resolve = done }))
  const avatar = host.querySelector('.lark-doc-mobile-avatar')
  const open = () => { avatar.click(); find('语言').click() }
  open()
  find('English').click()
  find('English').click()
  avatar.click()
  open()
  find('English').click()
  expect(run).toHaveBeenCalledOnce()
  resolve(false)
  await vi.waitFor(() => expect(find('English').disabled).toBe(false))
  run.mockResolvedValueOnce(false)
  find('English').focus()
  find('English').click()
  expect(document.activeElement).toBe(find('语言'))
  await vi.waitFor(() => expect(host.querySelector('.lark-doc-account-menu [role=status]')?.textContent).toBe('操作未确认'))
  expect(document.activeElement).toBe(find('English'))
  expect(host.querySelector('.lark-doc-account-menu [aria-pressed=true]')).toBeNull()
  find('English').click()
  await vi.waitFor(() => expect(host.querySelector('.lark-doc-account-menu')).toBeNull())
  expect(run).toHaveBeenCalledTimes(3)
  expect(document.activeElement).toBe(avatar)
})

it('051 重开时按宿主回传更新语言，不凭请求成功猜测选项', async () => {
  const handler = { language: 'ja' }
  const { host, find, run } = desktopExtras({ mobileHostHandler: handler })
  const avatar = host.querySelector('.lark-doc-mobile-avatar')
  let finish
  run.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  avatar.click()
  find('语言').click()
  find('English').click()
  avatar.click()
  avatar.click()
  find('语言').click()
  expect(find('日本語').getAttribute('aria-pressed')).toBe('true')
  handler.language = 'en'
  finish(true)
  await vi.waitFor(() => expect(find('English').disabled).toBe(false))
  expect(find('English').getAttribute('aria-pressed')).toBe('true')
  expect(find('日本語').getAttribute('aria-pressed')).toBe('false')
})

it('025 个人外观和语言只在选择时提交，不含切换账号', () => {
  const { host, find, run } = desktopExtras()
  const setTheme = vi.fn()
  host._larkDocTheme = { getTheme: () => ({ theme: 'light' }), setTheme }
  const avatar = host.querySelector('.lark-doc-mobile-avatar')
  avatar.click()
  expect(find('切换账号')).toBeUndefined()
  find('外观').dispatchEvent(new MouseEvent('mouseenter'))
  expect(setTheme).not.toHaveBeenCalled()
  find('深色').click()
  expect(setTheme).toHaveBeenCalledWith('dark')
  avatar.click(); find('语言').click()
  expect(host.querySelectorAll('.lark-doc-account-menu [aria-pressed]')).toHaveLength(16)
  expect(run).not.toHaveBeenCalled()
  find('English').click()
  expect(run).toHaveBeenCalledWith({ language: 'en' })
})

it.each([false, true])('053 只读更多首项打开申请，取消不提交，显式确认仅发送一次 compact=%s', async compactHeader => {
  stubRanges()
  const element = document.body.appendChild(document.createElement('div'))
  const action = Object.assign(vi.fn(async () => true), {
    supportedActions: ['request-edit'], documentMetadata: { documentId: 'test-doc', ownerName: '管理员甲' },
  })
  const doc = new LarkDoc({ element, user: { id: 'alice', name: '小林' }, documentId: 'test-doc', storage: 'none',
    themePreset: 'feishu', providers: {}, capabilities: { canView: true, canEdit: false }, config: { layout: { compactHeader } }, onDocumentAction: action })
  mounted.push(doc)
  const open = async () => {
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-mobile-avatar.has-account')).toBeTruthy())
    const more = element.querySelector('.lark-doc-more-btn')
    more.click()
    const item = await vi.waitFor(() => {
      const row = [...element.querySelectorAll('button')].find(button => button.textContent === '申请编辑权限')
      expect(row).toBeTruthy()
      expect(row.previousElementSibling).toBeNull()
      return row
    })
    item.click()
    const dialog = element.querySelector('dialog')
    expect(dialog.querySelector('p').textContent).toBe('你将向 管理员甲 申请 编辑权限')
    expect(dialog.querySelector('textarea')).toBe(document.activeElement)
    expect(dialog.querySelector('[aria-label="关闭"] svg')).toBeTruthy()
    return dialog
  }
  const first = await open()
  await vi.waitFor(() => expect(element.querySelector('.lark-doc-more-btn').getAttribute('aria-expanded')).toBe('false'))
  first.querySelector('footer button').click()
  expect(first.isConnected).toBe(false)
  expect(action).not.toHaveBeenCalled()
  const dialog = await open()
  dialog.querySelector('textarea').value = '  请协助  '
  const send = dialog.querySelector('footer button:last-child')
  send.click()
  send.click()
  await vi.waitFor(() => expect(dialog.textContent).toContain('已提交申请'))
  expect(action).toHaveBeenCalledOnce()
  expect(action).toHaveBeenCalledWith({ action: 'request-edit', actorId: 'alice', documentId: 'test-doc', message: '请协助' })
})

it('053 未接入申请服务不可发送，负责人变化时旧申请失效', async () => {
  const { host, set, find, run } = desktopExtras({ readonly: true, requestEdit: true, requestOwner: '甲', topbarMoreOpen: true, headerAction: null })
  await vi.waitFor(() => expect(find('申请编辑权限')).toBeTruthy())
  find('申请编辑权限').click()
  const send = find('申请')
  expect(send.disabled).toBe(true)
  expect(host.querySelector('dialog').textContent).toContain('当前未接入权限申请服务')
  set({ requestOwner: '乙', headerAction: () => run })
  expect(send.isConnected).toBe(false)
  send.click()
  expect(run).not.toHaveBeenCalled()
})

it('053 负责人更换但同名，旧回执不进入新弹窗，仍阻止未知申请重发', async () => {
  const { host, set, find, run } = desktopExtras({ readonly: true, requestEdit: true, requestOwner: '同名', requestOwnerId: '甲', topbarMoreOpen: true })
  let finish
  run.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  await vi.waitFor(() => expect(find('申请编辑权限')).toBeTruthy())
  find('申请编辑权限').click()
  find('申请').click()
  set({ requestOwnerId: '乙', topbarMoreOpen: false })
  expect(host.querySelector('dialog')).toBeNull()
  set({ topbarMoreOpen: true })
  find('申请编辑权限').click()
  expect(find('申请').disabled).toBe(true)
  expect(host.querySelector('dialog').textContent).not.toContain('申请中')
  finish(true)
  await Promise.resolve()
  expect(host.querySelector('dialog').textContent).not.toContain('已提交申请')
  expect(run).toHaveBeenCalledOnce()
})

it('053 业务负责人和文档资料冲突时不展示旧姓名或提交，来源一致后恢复', async () => {
  const root = document.createElement('div')
  root.dataset.themePreset = 'feishu'
  const business = { getState: () => ({ docId: 'doc-a', principalId: 'viewer', ownerId: 'two' }), getPending: () => [] }
  const metadata = { documentId: 'doc-a', ownerId: 'one', ownerName: '甲' }
  const action = Object.assign(vi.fn(() => true), { supportedActions: ['request-edit'], documentMetadata: metadata })
  const owner = { $el: root, $refs: { root }, onDocumentAction: action, larkDocConfig: { layout: {} }, modesConfig: {},
    featureEnabled: () => true, session: { documentId: 'doc-a', user: { id: 'viewer' }, can: key => key === 'canView',
      getProvider: key => key === 'documentBusiness' ? business : null } }
  const state = () => toolbarUi.methods.buildTopBarState.call(owner)
  expect(state().requestOwnerId).toBe('two')
  expect(state().requestOwner).toBeFalsy()
  expect(state().headerAction('request-edit')).toBeNull()
  Object.assign(metadata, { ownerId: 'two', ownerName: '乙' })
  expect(state().requestOwner).toBe('乙')
  const submit = state().headerAction('request-edit')
  metadata.ownerId = 'one'
  expect(await submit({ message: '旧备注' })).toBe(false)
  expect(action).not.toHaveBeenCalled()
})

it('053 未刷新时宿主原地更换同名负责人，旧弹窗不能发出备注', async () => {
  stubRanges()
  const element = document.body.appendChild(document.createElement('div'))
  const metadata = { documentId: 'test-doc', ownerId: 'one', ownerName: '同名' }
  const action = Object.assign(vi.fn(), { supportedActions: ['request-edit'], documentMetadata: metadata })
  const doc = new LarkDoc({ element, user: { id: 'alice', name: '小林' }, documentId: 'test-doc', storage: 'none',
    themePreset: 'feishu', providers: {}, capabilities: { canView: true, canEdit: false }, onDocumentAction: action })
  mounted.push(doc)
  await vi.waitFor(() => expect(element.querySelector('.lark-doc-mobile-avatar.has-account')).toBeTruthy())
  element.querySelector('.lark-doc-more-btn').click()
  const request = () => element.querySelector('[data-topbar-more-id="request-edit"]')
  await vi.waitFor(() => expect(request()).toBeTruthy())
  request().click()
  metadata.ownerId = 'two'
  element.querySelector('dialog footer button:last-child').click()
  await Promise.resolve()
  expect(action).not.toHaveBeenCalled()
})

it('025 只读申请默认不提交，取消关闭，明确失败保留备注，未确认阻止重发', async () => {
  const { host, set, find, run } = desktopExtras({ readonly: true, requestEdit: true, topbarMoreOpen: true })
  const open = async () => {
    await vi.waitFor(() => expect(find('申请编辑权限')).toBeTruthy())
    find('申请编辑权限').click()
    return host.querySelector('dialog textarea')
  }
  await open(); find('取消').click()
  expect(host.querySelector('dialog')).toBeNull()
  expect(run).not.toHaveBeenCalled()
  set({ topbarMoreOpen: false }); set({ topbarMoreOpen: true })
  const note = await open()
  note.value = '备注'
  run.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error())
  find('申请').click(); await Promise.resolve()
  expect(note.value).toBe('备注')
  expect(run).toHaveBeenCalledWith({ message: '备注' })
  find('申请').click(); await Promise.resolve()
  expect(find('申请').disabled).toBe(true)
  set({ mobileContextKey: 'doc-a|viewer|new-auth', topbarMoreOpen: false })
  set({ topbarMoreOpen: true })
  await open()
  expect(find('申请').disabled).toBe(true)
  set({ requestEdit: false })
  expect(host.querySelector('dialog')).toBeNull()
})

it.each([false, true])('052 文首速览按需生成且不写入正文 compact=%s', async compactHeader => {
  stubRanges()
  const element = document.body.appendChild(document.createElement('div'))
  let finish
  const action = Object.assign(vi.fn(() => new Promise(resolve => { finish = resolve })), { supportedActions: ['document-summary'] })
  const doc = new LarkDoc({ element, user: { id: 'alice', name: '小林' }, documentId: 'test-doc', storage: 'none',
    themePreset: 'feishu', config: { layout: { compactHeader } }, onDocumentAction: action })
  mounted.push(doc)
  const summary = await vi.waitFor(() => {
    const node = element.querySelector('.lark-doc-document-summary')
    expect(node).toBeTruthy()
    return node
  })
  const before = doc.getEditor().getJSON()
  expect(summary.closest('.lark-doc-editor-content')).toBeNull()
  expect(!!summary.closest('.lark-doc-mobile-document-header')).toBe(compactHeader)
  expect(action).not.toHaveBeenCalled()
  summary.querySelector('button').click()
  expect(summary.querySelector('[role=status]').textContent).toBe('正在生成 AI 速览...')
  expect(action).toHaveBeenCalledWith({ action: 'document-summary', actorId: 'alice', documentId: 'test-doc' })
  const [refresh, copy, close] = summary.querySelectorAll('button[aria-label]')
  expect([refresh, copy, close].map(button => button.getAttribute('aria-label'))).toEqual(['更新', '复制', '关闭'])
  expect(document.activeElement).toBe(close)
  expect(copy.disabled).toBe(true)
  refresh.click()
  expect(action).toHaveBeenCalledOnce()
  finish({ text: '真实回传' })
  await vi.waitFor(() => expect(summary.querySelector('p').textContent).toBe('真实回传'))
  expect(copy.disabled).toBe(false)
  close.click()
  expect(summary.isConnected).toBe(false)
  expect(doc.getEditor().getJSON()).toEqual(before)
})

it('052 更新失败保留摘要，权限撤回后不能复制，恢复时可继续操作', async () => {
  const copySummary = vi.fn(async () => true)
  const { host, set, find, run } = desktopExtras({ documentMetadata: { summary: '原摘要' }, summaryEnabled: true, copySummary })
  find('展开').click()
  run.mockRejectedValueOnce(new Error())
  find('更新').click()
  await vi.waitFor(() => expect(host.textContent).toContain('更新失败'))
  set({ copySummary: null, headerAction: null })
  expect(find('复制').disabled).toBe(true)
  expect(find('更新').disabled).toBe(true)
  find('复制').click()
  expect(copySummary).not.toHaveBeenCalled()
  set({ copySummary })
  find('复制').click()
  expect(copySummary).toHaveBeenCalledWith('原摘要')
  set({ translationMode: { open: true } })
  expect(host.querySelector('.lark-doc-document-summary')).toBeNull()
})

it('052 更新中撤回再恢复授权，旧请求不能覆盖新结果', async () => {
  const { host, set, find, run } = desktopExtras({ documentMetadata: { summary: '原摘要' }, summaryEnabled: true })
  let finish
  run.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  find('展开').click()
  find('更新').click()
  set({ headerAction: null })
  expect(host.textContent).not.toContain('正在生成 AI 速览...')
  set({ headerAction: () => run })
  run.mockResolvedValueOnce({ text: '新摘要' })
  find('更新').click()
  await vi.waitFor(() => expect(host.textContent).toContain('新摘要'))
  finish({ text: '过期' })
  await Promise.resolve()
  expect(host.querySelector('.lark-doc-document-summary p').textContent).toBe('新摘要')
})

it('052 只读紧凑页头关闭速览后焦点返回标题', () => {
  const { host } = desktopExtras({ readonly: true, documentMetadata: { summary: '原摘要' }, summaryEnabled: true })
  const close = host.querySelector('.lark-doc-document-summary [aria-label="关闭"]')
  const title = host.querySelector('h1[aria-label="文档标题"]')
  expect(title.getAttribute('tabindex')).toBe('-1')
  close.focus()
  close.click()
  expect(document.activeElement).toBe(title)
})

it('025 宿主原地清空摘要后不可继续展示旧内容', () => {
  const documentMetadata = { summary: '待撤回' }
  const { host, set, find } = desktopExtras({ summaryEnabled: true, documentMetadata })
  find('展开').click()
  documentMetadata.summary = ''
  set({ documentMetadata })
  expect(host.textContent).not.toContain('待撤回')
})

it('025 速览显式更新，迟到结果不覆盖新文档', async () => {
  let finish
  const { host, set, find, run } = desktopExtras({ summaryEnabled: true, documentMetadata: { summary: '原摘要' } })
  expect(run).not.toHaveBeenCalled()
  find('展开').click()
  expect(host.querySelector('.lark-doc-document-summary').textContent).toContain('原摘要')
  run.mockResolvedValueOnce({ text: '已更新' })
  find('更新').click()
  await vi.waitFor(() => expect(host.textContent).toContain('已更新'))
  run.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  find('更新').click()
  set({ mobileContextKey: 'different', documentMetadata: null, summaryEnabled: false })
  finish({ text: '迟到数据' }); await Promise.resolve()
  expect(host.textContent).not.toContain('迟到数据')
  expect(host.querySelector('.lark-doc-document-summary')).toBeNull()
})

describe('mobile topbar more dismissal', () => {
  async function coldMenuFixture() {
    phone()
    let resolve
    const pending = new Promise(yes => { resolve = yes }), loader = vi.fn(() => pending), instances = []
    const off = registerFeature('ui', loader), offReady = registerFeature('ui.ready', () => null)
    vi.doMock('../../src/ui/topBarMenus', async () => {
      const { createDeferredUi } = await import('../../src/features/element-ui')
      return { createTopBarMenus: options => createDeferredUi('createTopBarMenus', options,
        state => state.headerVisible !== false && ((state.createMenuOpen && !state.readonly) || (state.topbarMoreOpen && !state.moreDismissed))) }
    })
    const { createTopBar: createColdTopBar } = await import('../../src/ui/topBar?cold-topbar-menus')
    const settle = async () => { for (let i = 0; i < 24; i += 1) await Promise.resolve() }
    return {
      loader, settle, resolve: async () => { resolve(await vi.importActual('../../src/ui/topBarMenus')); await settle() },
      create(extra = {}) {
        const host = document.createElement('section'); host.className = 'lark-doc'; document.body.append(host)
        const refs = {}, closeTopbarMore = vi.fn(), closeCreateMenu = vi.fn(), onMenusReady = vi.fn()
        const ui = createColdTopBar({ host, overlayHost: host, refs, onMenusReady,
          ...extra, handlers: { closeTopbarMore, closeCreateMenu, ...extra.handlers } })
        instances.push(ui)
        return { ui, host, refs, closeTopbarMore, closeCreateMenu, onMenusReady }
      },
      cleanup() { instances.forEach(ui => ui.destroy()); off(); offReady(); vi.doUnmock('../../src/ui/topBarMenus') },
    }
  }

  it('cancels a cold More request from Escape before its real renderer loads', async () => {
    const fixture = await coldMenuFixture()
    try {
      const { ui, host, closeTopbarMore, onMenusReady } = fixture.create()
      const state = { headerVisible: true, referenceMobileMenu: true, topbarMoreOpen: true,
        topbarMoreRows: [{ id: 'late', label: '不得晚显' }] }
      ui.update({ ...state, topbarMoreOpen: false }); await fixture.settle()
      expect(fixture.loader).not.toHaveBeenCalled()
      ui.update(state); await fixture.settle()
      expect(fixture.loader).toHaveBeenCalledOnce()
      expect(host.querySelector('.lark-doc-topbar-more')).toBeNull()
      const foreign = document.createElement('section'); foreign.setAttribute('role', 'dialog'); host.append(foreign)
      for (const [target, composing, prevented] of [[document.body, true, false], [foreign, false, false], [document.body, false, true]]) {
        const event = new KeyboardEvent('keydown', { key: 'Escape', isComposing: composing, bubbles: true, cancelable: true })
        if (prevented) event.preventDefault()
        target.dispatchEvent(event)
        expect(closeTopbarMore).not.toHaveBeenCalled()
      }
      const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      document.body.dispatchEvent(escape)
      expect(escape.defaultPrevented).toBe(true); expect(closeTopbarMore).toHaveBeenCalledOnce()
      ui.update(state); await fixture.resolve()
      expect(host.querySelector('.lark-doc-topbar-more')).toBeNull()
      expect(host.querySelector('.lark-doc-mobile-actions-toggle').getAttribute('aria-expanded')).toBe('false')
      expect(onMenusReady).not.toHaveBeenCalled()
    } finally { fixture.cleanup() }
  })

  it.each(['outside', 'hidden', 'destroy', 'create-escape', 'create-readonly'])('retires the cold %s intent before it can mount', async action => {
    const fixture = await coldMenuFixture()
    try {
      const { ui, host, closeTopbarMore, closeCreateMenu, onMenusReady } = fixture.create()
      const create = action.startsWith('create-')
      const state = { headerVisible: true, topbarMoreOpen: !create, createMenuOpen: create,
        topbarMoreRows: [{ id: 'late', label: '旧更多' }], createMenuRows: [{ id: 'late-create', label: '旧新建' }] }
      ui.update(state); await fixture.settle()
      expect(fixture.loader).toHaveBeenCalledOnce()
      if (action === 'outside') document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
      if (action === 'hidden') ui.update({ ...state, headerVisible: false })
      if (action === 'destroy') ui.destroy()
      if (action === 'create-escape') host.querySelector('.lark-doc-create-btn').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      if (action === 'create-readonly') ui.update({ ...state, readonly: true })
      await fixture.resolve()
      expect(host.querySelector('.lark-doc-topbar-more, .lark-doc-create-menu')).toBeNull()
      expect(onMenusReady).not.toHaveBeenCalled()
      expect(closeTopbarMore).toHaveBeenCalledTimes(action === 'outside' ? 1 : 0)
      expect(closeCreateMenu).toHaveBeenCalledTimes(action === 'create-escape' ? 1 : 0)
    } finally { fixture.cleanup() }
  })

  it('uses live menu state after cold loading and publishes refs before remeasurement', async () => {
    const fixture = await coldMenuFixture()
    try {
      const onItem = vi.fn(), ready = vi.fn()
      const current = fixture.create({ handlers: { topbarMoreItem: onItem }, onMenusReady: ready })
      ready.mockImplementation(() => expect(current.refs.topbarMoreMenu.isConnected).toBe(true))
      const state = { headerVisible: true, topbarMoreOpen: true, topbarMoreRows: [{ id: 'alice', label: 'Alice旧项' }] }
      current.ui.update(state); await fixture.settle()
      current.ui.update({ ...state, mobileContextKey: 'Bob', topbarMoreRows: [{ id: 'download-as', label: '无权操作', enabled: false }, { id: 'bob', label: 'Bob当前项' }] })
      await fixture.resolve()
      expect(current.host.textContent).not.toContain('Alice旧项')
      const blocked = current.host.querySelector('[data-topbar-more-id="download-as"]')
      expect(blocked.disabled).toBe(true); expect(blocked.dataset.capability).toBe('canExport')
      current.host.querySelector('[data-topbar-more-id="bob"]').click()
      expect(onItem).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'bob' }), expect.any(Event))
      expect(ready).toHaveBeenCalledOnce()
    } finally { fixture.cleanup() }
  })

  it('keeps a newer keyboard focus in another editor when a cold More renderer arrives', async () => {
    const fixture = await coldMenuFixture()
    try {
      const first = fixture.create(), second = fixture.create()
      first.ui.update({ topbarMoreOpen: true, topbarMoreRows: [{ id: 'row', label: '操作' }] })
      await fixture.settle()
      const input = document.createElement('input'); second.host.append(input); input.focus()
      expect(document.activeElement).toBe(input)
      await fixture.resolve()
      expect(first.host.querySelector('.lark-doc-topbar-more')).not.toBeNull()
      expect(document.activeElement).toBe(input)
    } finally { fixture.cleanup() }
  })

  it.each(['escape', 'outside'])('shares pending More ownership across editors when closing from %s', async action => {
    const fixture = await coldMenuFixture()
    try {
      const first = fixture.create(), second = fixture.create()
      const state = { topbarMoreOpen: true, topbarMoreRows: [{ id: 'row', label: '操作' }] }
      first.ui.update(state); second.ui.update(state); await fixture.settle()
      document.body.dispatchEvent(action === 'escape'
        ? new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        : new MouseEvent('pointerdown', { bubbles: true }))
      expect(first.closeTopbarMore).toHaveBeenCalledTimes(action === 'escape' ? 0 : 1)
      expect(second.closeTopbarMore).toHaveBeenCalledOnce()
      await fixture.resolve()
      expect(!!first.host.querySelector('.lark-doc-topbar-more')).toBe(action === 'escape')
      expect(second.host.querySelector('.lark-doc-topbar-more')).toBeNull()
    } finally { fixture.cleanup() }
  })

  async function nativeMenu() {
    phone(); stubRanges()
    const element = document.createElement('div'); document.body.append(element)
    const doc = new LarkDoc({ element, storage: 'none', documentId: 'menu-doc', providers: {}, capabilities: { canManagePermission: true },
      title: 'Menu document', content: '<h2>Section</h2><p>Body</p>',
      config: { layout: { headerVisible: true, outlineVisible: true, toolbarVisible: false } } }); mounted.push(doc)
    const trigger = element.querySelector('.lark-doc-mobile-actions-toggle')
    trigger.click()
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-topbar-more')).not.toBeNull())
    return { doc, element, trigger, host: doc._handle.nativeHost.host }
  }
  const touch = target => {
    const event = new MouseEvent('pointerdown', { bubbles: true, cancelable: true })
    target.dispatchEvent(event); return event
  }

  it('focuses the real menu, closes from BODY Escape and returns to the same native trigger', async () => {
    const { element, trigger, host } = await nativeMenu()
    const menu = element.querySelector('.lark-doc-topbar-more')
    expect(menu.contains(document.activeElement)).toBe(true)
    document.activeElement.blur(); expect(document.activeElement).toBe(document.body)
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(menu.isConnected).toBe(false))
    expect(host.topbarMoreOpen).toBe(false); expect(document.activeElement).toBe(trigger)
    touch(trigger); trigger.click()
    await vi.waitFor(() => expect(menu.isConnected).toBe(true))
  })

  it.each([
    ['share', '.lark-doc-mobile-members', '.lark-doc-share-popover'],
    ['outline', '.lark-doc-document-outline-trigger', '.lark-doc-document-outline-popover'],
  ])('outside touch closes the native parent and preserves the following %s click', async (_, selector, popup) => {
    const { doc, element, host } = await nativeMenu(), before = doc.getJSON()
    const menu = element.querySelector('.lark-doc-topbar-more'), next = element.querySelector(selector)
    expect(touch(next).defaultPrevented).toBe(false)
    next.click()
    await vi.waitFor(() => { expect(menu.isConnected).toBe(false); expect(element.querySelector(popup)).not.toBeNull() })
    expect(host.topbarMoreOpen).toBe(false); expect(doc.getJSON()).toEqual(before)
  })

  it('a second native trigger tap closes once without reopening on the following click', async () => {
    const { element, trigger, host } = await nativeMenu()
    const menu = element.querySelector('.lark-doc-topbar-more')
    touch(trigger); trigger.click()
    await vi.waitFor(() => expect(menu.isConnected).toBe(false))
    expect(host.topbarMoreOpen).toBe(false)
  })

  it('keeps child Escape and other instances separate, rejects late reopen state and removes listeners on destroy', () => {
    phone()
    const first = shell({ topbarMoreOpen: true, topbarMoreRows: [{ id: 'first', label: 'First' }] })
    const second = shell({ topbarMoreOpen: true, topbarMoreRows: [{ id: 'second', label: 'Second' }] })
    const firstMenu = first.host.querySelector('.lark-doc-topbar-more'), secondMenu = second.host.querySelector('.lark-doc-topbar-more')
    const child = document.createElement('div'); child.setAttribute('role', 'dialog')
    child.addEventListener('keydown', event => { event.preventDefault(); event.stopPropagation(); child.remove() })
    second.host.appendChild(child)
    child.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(secondMenu.isConnected).toBe(true); expect(firstMenu.isConnected).toBe(true)
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(secondMenu.isConnected).toBe(false); expect(firstMenu.isConnected).toBe(true)
    second.set({ topbarMoreOpen: true }); expect(secondMenu.isConnected).toBe(false)
    second.set({ topbarMoreOpen: false }); second.set({ topbarMoreOpen: true })
    expect(secondMenu.isConnected).toBe(true)
    second.ui.destroy(); second.set({ topbarMoreOpen: true })
    touch(first.host); expect(firstMenu.isConnected).toBe(false); expect(secondMenu.isConnected).toBe(false)
  })
})

describe('mobile block write focus', () => {
  async function nativeBlock() {
    const element = document.createElement('div'); document.body.append(element)
    const doc = new LarkDoc({ element, storage: 'none', content: '<p>First</p><p>Second</p>' }); mounted.push(doc)
    const editor = doc.getEditor(), host = doc._handle.nativeHost.host
    host.handleRange = { from: 0, to: editor.state.doc.firstChild.nodeSize }
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-block-handle-main')).not.toBeNull())
    const trigger = element.querySelector('.lark-doc-block-handle-main')
    trigger.focus(); trigger.click()
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-block-menu')).not.toBeNull())
    return { doc, element, editor, host, trigger, add: element.querySelector('[title="在下方添加"]') }
  }

  it('018 transparent clears only background and keeps valid reloadable text color', async () => {
    stubRanges()
    const { editor, host } = await nativeBlock()
    host.blockColorAction('#325cd3')
    host.blockColorAction('#e3eafd', 'background')
    expect(editor.state.doc.firstChild.attrs.backgroundColor).toBe('#e3eafd')
    host.blockColorAction('', 'background')
    const restored = validateDocument(editor.getJSON(), editor.schema)
    expect(restored.content[0].attrs.backgroundColor).toBeNull()
    expect(restored.content[0].content[0].marks.find(mark => mark.type === 'textStyle').attrs.color).toBe('#325cd3')
  })

  it('focuses the inserted paragraph and sends one keyboard Undo to the actual editor', async () => {
    phone(); stubRanges()
    const { doc, editor, element, add } = await nativeBlock(), before = doc.getJSON()
    vi.stubGlobal('matchMedia', undefined)
    try {
      add.dispatchEvent(new MouseEvent('mouseenter'))
      expect(doc.getJSON()).toEqual(before)
      add.click()
    } finally { vi.unstubAllGlobals() }
    await dismissInsertPicker(element)
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-block-menu')).toBeNull())
    expect(document.activeElement).toBe(editor.view.dom); expect(editor.isFocused).toBe(true)
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph')
    expect(editor.state.selection.$from.parent.content.size).toBe(0)
    const modifier = /Mac|iP(hone|[oa]d)/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true }
    const undo = new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', bubbles: true, cancelable: true, ...modifier })
    document.activeElement.dispatchEvent(undo)
    expect(undo.defaultPrevented).toBe(true); expect(doc.getJSON()).toEqual(before)
  })

  it('cancels with Escape back to the same connected handle without writing', async () => {
    phone(); stubRanges()
    const { doc, element, trigger } = await nativeBlock(), before = doc.getJSON()
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-block-menu')).toBeNull())
    expect(document.activeElement).toBe(trigger); expect(doc.getJSON()).toEqual(before)
  })

  it.each(['readonly', 'destroyed'])('a %s action cannot write or steal another editor focus', async reason => {
    phone(); stubRanges()
    const first = await nativeBlock(), second = await nativeBlock(), before = first.editor.state.doc.toJSON()
    if (reason === 'readonly') first.doc.setReadonly(true)
    else first.doc.destroy()
    second.editor.view.focus(); first.add.click(); first.host.blockAction('addBelow')
    await Promise.resolve()
    expect(document.activeElement).toBe(second.editor.view.dom)
    expect(first.editor.state.doc.toJSON()).toEqual(before)
  })

  it('does not move focus from a different instance during a direct write action', async () => {
    phone(); stubRanges()
    const first = await nativeBlock(), second = await nativeBlock()
    second.editor.view.focus(); first.host.blockAction('addBelow')
    await Promise.resolve()
    expect(first.editor.state.doc.childCount).toBe(3)
    expect(document.activeElement).toBe(second.editor.view.dom)
  })
})

describe('mobile reference document shell', () => {
  it('017 飞书标题首次直接添加表情，失败可重试，已有图标仍出选择器', async () => {
    const { host, set } = shell({ compactHeader: true })
    host.dataset.themePreset = 'feishu'
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
    let finish
    const writeTitleIcon = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      .mockImplementationOnce(async titleIcon => { set({ documentMetadata: { documentId: 'doc-a', titleIcon } }); return true })
    set({ writeTitleIcon })
    const add = host.querySelector('.lark-doc-paper-title-action')
    add.click(); add.click()
    expect(writeTitleIcon).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[aria-label="选择文档图标"]')).toBeNull()
    finish(false)
    await vi.waitFor(() => expect(host.textContent).toContain('图标未能保存'))
    add.click()
    await vi.waitFor(() => expect(host.querySelector('[aria-label="更换图标"]')).not.toBeNull())
    const icon = host.querySelector('[aria-label="更换图标"]')
    expect(icon.textContent).toMatch(/\p{Extended_Pictographic}/u)
    icon.click()
    expect(host.querySelector('[aria-label="选择文档图标"]')).not.toBeNull()
    expect(writeTitleIcon).toHaveBeenCalledTimes(2)
  })

  it('adds, replaces and removes a desktop title icon through the host without changing the title', async () => {
    const addTitleCover = vi.fn()
    const { host, set } = shell({ compactHeader: true })
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
    const writeTitleIcon = vi.fn(async titleIcon => {
      set({ documentMetadata: { documentId: 'doc-a', titleIcon } })
      return true
    })
    set({ writeTitleIcon, addTitleCover })
    const actions = host.querySelector('.lark-doc-paper-title-actions')
    expect([...actions.children].map(button => button.textContent)).toEqual(['添加图标', '添加封面'])
    actions.lastElementChild.click()
    expect(addTitleCover).toHaveBeenCalledOnce()
    const choose = () => host.querySelector('.lark-doc-paper-title-actions button')
    const selected = () => host.querySelector('button[aria-label="更换图标"]')
    const picker = () => host.querySelector('[aria-label="选择文档图标"]')
    choose().click()
    picker().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(picker()).toBeNull()
    expect(document.activeElement).toBe(choose())
    choose().click()
    await vi.waitFor(() => expect(picker().querySelector('.lark-doc-paper-icon-options button')).not.toBeNull())
    const search = picker().querySelector('input[type="search"]')
    search.value = 'deciduous_tree'
    search.dispatchEvent(new Event('input'))
    picker().querySelector('.lark-doc-paper-icon-options button').click()
    await Promise.resolve()
    expect(selected().textContent).toBe('🌳')
    expect(document.activeElement).toBe(selected())
    selected().click()
    expect(picker().textContent).toContain('最近')
    const glyphTab = [...picker().querySelectorAll('button')].find(button => button.textContent === '图标')
    glyphTab.click()
    const tones = picker().querySelector('[aria-label="选择颜色"]')
    expect(tones.children).toHaveLength(8)
    tones.querySelector('[aria-label="薄荷"]').click()
    expect(writeTitleIcon).toHaveBeenCalledTimes(1)
    picker().querySelector('[aria-label="清单"]').click()
    await Promise.resolve()
    expect(writeTitleIcon.mock.calls).toEqual([['🌳'], ['outline@mint']])
    selected().click()
    expect(picker().querySelector('[aria-label="薄荷"]').getAttribute('aria-pressed')).toBe('true')
    picker().querySelector('.lark-doc-paper-icon-remove').click()
    await Promise.resolve()
    expect(selected()).toBeNull()
    expect(writeTitleIcon).toHaveBeenLastCalledWith(null)
    expect(host.querySelector('h1').textContent).toBe('Document title')
  })

  it('uses known authors and calendar dates in the desktop information row', () => {
    const { host, set } = shell({ compactHeader: true })
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1)
    set({ documentMetadata: { authors: [{ name: '文档作者' }, { name: '协作作者' }], modifiedAt: yesterday.toISOString() } })
    const row = host.querySelector('.lark-doc-paper-meta-row')
    expect([...row.querySelectorAll('.lark-doc-paper-author .lark-doc-document-author-name')].map(node => node.textContent)).toEqual(['文档作者', '协作作者'])
    expect(row.querySelector('time').textContent).toBe('昨天修改')
    const summary = row.querySelector('summary')
    const enter = new MouseEvent('pointerenter')
    Object.defineProperty(enter, 'pointerType', { value: 'mouse' })
    expect(row.querySelector('details').open).toBe(false)
    summary.dispatchEvent(enter)
    expect(row.querySelector('details').open).toBe(true)
    const modified = [...row.querySelectorAll('label')].find(label => label.textContent === '最近修改时间')
    modified.firstElementChild.click()
    expect(row.querySelector('time')).toBeNull()
    expect(row.querySelector('details').open).toBe(true)
    set({ documentMetadata: { modifiedAt: null } })
    expect(modified.firstElementChild.disabled).toBe(true)
  })

  it('adds editors from committed body history and refreshes this document after a commit', async () => {
    let invalidate
    const readDocumentMetadata = vi.fn()
      .mockResolvedValueOnce({ creatorId: 'alice', editorIds: ['alice'] })
      .mockResolvedValueOnce({ creatorId: 'alice', editorIds: ['bob', 'alice', 'carol'] })
      .mockRejectedValueOnce(Object.assign(new Error('denied'), { status: 403 }))
    const subscribeDocumentMetadata = listener => { invalidate = listener; return () => {} }
    const { host, set } = shell({ compactHeader: true })
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
    const names = () => [...host.querySelectorAll('.lark-doc-paper-author .lark-doc-document-author-name')].map(node => node.textContent)
    set({ readDocumentMetadata, subscribeDocumentMetadata })
    await vi.waitFor(() => expect(names()).toEqual(['alice']))
    expect(invalidate).toBeTypeOf('function')
    const change = { editorId: 'bob', committedAt: new Date().toISOString() }
    invalidate(change)
    invalidate(change)
    expect(names()).toEqual(['alice', 'bob'])
    expect(readDocumentMetadata).toHaveBeenCalledTimes(1)
    expect(host.querySelector('.lark-doc-paper-author[title="bob · 编辑过正文"]')).not.toBeNull()
    invalidate()
    invalidate()
    await vi.waitFor(() => expect(names()).toEqual(['alice', 'bob', 'carol']), { timeout: 2000 })
    expect(readDocumentMetadata).toHaveBeenCalledTimes(2)
    invalidate()
    await vi.waitFor(() => expect(names()).toEqual([]), { timeout: 2000 })
  })

  it('edits author credits from the compact title and dismisses the picker when editing is unavailable', async () => {
    const { host, set } = shell({ compactHeader: true })
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
    const alice = { id: 'alice', name: 'Alice' }, bob = { id: 'bob', name: 'Bob' }
    const authorCandidates = [alice, bob]
    const writeDocumentAuthors = vi.fn(async ids => {
      set({ documentMetadata: { authors: authorCandidates.filter(person => ids.includes(person.id)), authorCandidates } })
      return true
    })
    const readDocumentMetadata = async () => ({ editorIds: ['bob'] })
    set({ writeDocumentAuthors, readDocumentMetadata, documentMetadata: { authors: [alice], authorCandidates } })
    const edit = () => host.querySelector('[aria-label="编辑作者"]')
    const picker = () => host.querySelector('[aria-label="编辑文档作者"]')
    const person = name => [...host.querySelectorAll('button.lark-doc-paper-author')].find(button => button.textContent.endsWith(name))
    const card = () => host.querySelector('.lark-doc-paper-person-card')
    await vi.waitFor(() => expect(host.querySelectorAll('.lark-doc-paper-author')).toHaveLength(2))
    expect(edit()).not.toBeNull()
    expect(picker()).toBeNull()
    expect(edit().previousElementSibling.contains(person('bob'))).toBe(true)
    expect(person('Alice').nextElementSibling).toBe(person('bob'))
    person('bob').click()
    expect(card().textContent).toContain('编辑过正文')
    expect(document.activeElement).toBe(card())
    expect(person('bob').getAttribute('aria-expanded')).toBe('true')
    set({ documentMetadata: { authors: [alice], authorCandidates, modifiedAt: Date.now() } })
    expect(person('bob').getAttribute('aria-expanded')).toBe('true')
    card().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(card()).toBeNull()
    expect(document.activeElement).toBe(person('bob'))
    person('bob').click()
    person('bob').focus()
    expect(card()).not.toBeNull()
    person('bob').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(card()).toBeNull()
    person('Alice').click()
    expect(card().textContent).toContain('文档作者')
    host.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(card()).toBeNull()
    expect(writeDocumentAuthors).not.toHaveBeenCalled()
    edit().click()
    const search = picker().querySelector('input')
    expect(document.activeElement).toBe(search)
    expect(picker().querySelectorAll('[aria-pressed="true"]')).toHaveLength(1)
    search.value = 'bo'
    search.dispatchEvent(new Event('input'))
    picker().querySelector('[aria-pressed="false"]').click()
    await vi.waitFor(() => expect(picker().querySelector('[aria-pressed="true"]').textContent).toContain('Bob'))
    expect(writeDocumentAuthors).toHaveBeenLastCalledWith(['alice', 'bob'])
    edit().focus()
    edit().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(picker()).toBeNull()
    edit().click()
    set({ writeDocumentAuthors: null, readonly: true })
    expect(edit()).toBeNull()
    expect(picker()).toBeNull()
    person('Alice').click()
    expect(card()).not.toBeNull()
    set({ currentDocumentId: 'another-doc', mobileContextKey: 'another-doc|viewer', readDocumentMetadata: null, documentMetadata: {} })
    expect(card()).toBeNull()
  })

  it('keeps an author write in flight when its field is hidden and shown again', async () => {
    const { host, set } = shell({ compactHeader: true })
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
    let finish
    const alice = { id: 'alice', name: 'Alice' }
    const writeDocumentAuthors = vi.fn(() => new Promise(resolve => { finish = resolve }))
    set({ writeDocumentAuthors, documentMetadata: { authors: [alice] } })
    const edit = () => host.querySelector('[aria-label="编辑作者"]')
    const option = () => host.querySelector('.lark-doc-paper-author-option')
    const authorField = [...host.querySelectorAll('.lark-doc-paper-info-menu label')].find(label => label.textContent === '作者').firstChild
    edit().click()
    option().click()
    authorField.click()
    expect(edit()).toBeNull()
    authorField.click()
    edit().click()
    expect(option().disabled).toBe(true)
    option().click()
    expect(writeDocumentAuthors).toHaveBeenCalledTimes(1)
    finish(true)
    await vi.waitFor(() => expect(option().disabled).toBe(false))
  })

  it('restores document information choices after remount and keeps choices scoped to the document and account', async () => {
    const readDocumentMetadata = async () => ({ createdAt: '2026-11-13T01:00:00Z', interaction: { visitors: 0, visits: 6 } })
    const initial = { compactHeader: true, readDocumentMetadata, currentDocumentId: 'paper-info-test',
      mobileAuthority: { getScope: () => ({ tenantId: 'tenant-a', docId: 'paper-info-test' }) },
      mobileContextKey: 'paper-info-test|alice', currentUser: { id: 'alice', name: 'Alice' } }
    const mount = () => {
      const instance = shell(initial)
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
      instance.set({})
      return instance
    }
    const options = ['创建时间', '访问人数', '访问次数']
    const checkbox = (host, name) => [...host.querySelectorAll('.lark-doc-paper-info-menu label')]
      .find(label => label.textContent === name).querySelector('input')
    const row = host => host.querySelector('.lark-doc-mobile-document-meta')
    const action = host => host.querySelector('.lark-doc-paper-info-menu button')
    try {
      const original = mount()
      await vi.waitFor(() => expect(checkbox(original.host, '访问次数').disabled).toBe(false))
      options.forEach(name => checkbox(original.host, name).click())
      action(original.host).click()
      original.ui.destroy()

      const restored = mount()
      const show = restored.host.querySelector('.lark-doc-paper-title-actions button')
      expect(show.textContent).toBe('显示文档信息')
      expect(action(restored.host)).toBeNull()
      expect(row(restored.host).textContent).toBe('')
      show.click()
      await vi.waitFor(() => expect(checkbox(restored.host, '访问次数').disabled).toBe(false))
      expect(row(restored.host).textContent).toContain('访问人数 0')
      expect(options.map(name => checkbox(restored.host, name).checked)).toEqual([true, true, true])

      restored.set({ currentUser: { id: 'bob' }, mobileContextKey: 'paper-info-test|bob' })
      expect(options.map(name => checkbox(restored.host, name).checked)).toEqual([false, false, false])
      restored.set({ currentUser: initial.currentUser, currentDocumentId: 'another-document', mobileContextKey: 'another-document|alice' })
      expect(options.map(name => checkbox(restored.host, name).checked)).toEqual([false, false, false])
      restored.set(initial)
      expect(options.map(name => checkbox(restored.host, name).checked)).toEqual([true, true, true])
      restored.set({ mobileAuthority: { getScope: () => ({ tenantId: 'tenant-b', docId: 'paper-info-test' }) } })
      expect(options.map(name => checkbox(restored.host, name).checked)).toEqual([false, false, false])
    } finally { window.localStorage.removeItem('lark-doc:paper-information:["tenant-a","paper-info-test","alice"]') }
  })

  it('dismisses the title picker on focus departure and keeps a pending save from reopening it', async () => {
    const { host, set } = shell({ compactHeader: true })
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
    let finish
    const writeTitleIcon = vi.fn(() => new Promise(resolve => { finish = resolve }))
    set({ writeTitleIcon })
    const add = host.querySelector('.lark-doc-paper-title-actions button'), title = host.querySelector('h1')
    const picker = () => host.querySelector('.lark-doc-paper-icon-picker')
    add.click()
    title.focus()
    expect(picker()).toBeNull()
    add.click()
    await vi.waitFor(() => expect(picker().querySelector('.lark-doc-paper-icon-options button')).not.toBeNull())
    picker().querySelector('.lark-doc-paper-icon-options button').click()
    title.focus()
    add.click()
    expect(picker()).toBeNull()
    finish(false)
    await Promise.resolve()
    expect(document.activeElement).toBe(title)
    add.click()
    expect(picker()).not.toBeNull()
    set({ readonly: true, writeTitleIcon: null })
    expect(picker()).toBeNull()
    expect(add.isConnected).toBe(false)
  })

  it('keeps home, library breadcrumb, modification status, blue-share entry and more in the header', () => {
    const { host, onMembers, onMore } = shell()
    expect(host.querySelector('.lark-doc-mobile-header-divider')).not.toBeNull()
    expect(host.querySelector('.lark-doc-mobile-breadcrumb .lark-doc-mobile-outline')).not.toBeNull()
    expect(host.querySelector('.lark-doc-mobile-breadcrumb input').value).toBe('Document title')
    expect(host.querySelector('.lark-doc-mobile-modified').textContent).toBe('最近修改：未提供')
    const share = host.querySelector('.lark-doc-mobile-members')
    expect(share.textContent).toBe('分享'); share.click(); expect(onMembers).toHaveBeenCalledOnce()
    host.querySelector('.lark-doc-mobile-actions-toggle').click(); expect(onMore).toHaveBeenCalledOnce()
    expect(host.querySelector('.lark-doc-mobile-reference-menu')).toBeNull()
  })

  it('uses only document-scoped author metadata, never the viewing user or the record export clock', () => {
    const { host, set } = shell()
    expect(host.querySelector('.lark-doc-mobile-document-meta').textContent).toContain('作者未提供')
    expect(host.querySelector('.lark-doc-mobile-document-meta').textContent).not.toContain('Current viewer')
    set({ documentMetadata: { author: { name: 'Document author' }, modifiedAt: Date.now() - 60_000 } })
    expect(host.querySelector('.lark-doc-mobile-document-meta').textContent).toContain('Document author')
    expect(host.querySelector('.lark-doc-mobile-document-meta').textContent).not.toContain('Current viewer')
    const handler = () => {}; handler.documentMetadata = { documentId: 'old-document', author: { name: 'Wrong author' }, modifiedAt: Date.now() }
    const owner = { session: { documentId: 'doc-a', user: { id: 'viewer' }, can: () => true, getProvider: () => null },
      onDocumentAction: handler, larkDocConfig: { layout: {} }, modesConfig: {}, featureEnabled: () => true }
    expect(toolbarUi.methods.buildTopBarState.call(owner).documentMetadata).toBeNull()
    handler.documentMetadata = { ...handler.documentMetadata, documentId: 'doc-a' }
    expect(toolbarUi.methods.buildTopBarState.call(owner).documentMetadata.author.name).toBe('Wrong author')
    for (const session of [null, { ...owner.session, documentId: undefined }, { ...owner.session, documentId: '' }]) {
      expect(toolbarUi.methods.buildTopBarState.call({ ...owner, session }).documentMetadata).toBeNull()
    }
  })

  it('renders the shared more rows with icons, checked state, disabled reasons and original events', () => {
    const follow = { id: 'follow', label: '关注文档', kind: 'switch', checked: true, icon: 'bell', enabled: true }
    const blocked = { id: 'blocked', label: '未接入功能', icon: 'doc', enabled: false, title: '当前宿主未配置服务' }
    const { host, onMoreItem, set } = shell({ topbarMoreOpen: true, topbarMoreRows: [{ kind: 'item', item: follow }, { kind: 'item', item: blocked }] })
    const button = host.querySelector('[data-topbar-more-id="follow"]')
    expect(button.querySelector('.lark-doc-topbar-more-item-icon svg')).not.toBeNull()
    expect(button.getAttribute('aria-checked')).toBe('true')
    button.click(); expect(onMoreItem).toHaveBeenCalledExactlyOnceWith(follow, expect.any(Event))
    const disabled = host.querySelector('[data-topbar-more-id="blocked"]')
    expect(disabled.title).toBe('当前宿主未配置服务'); disabled.click(); expect(onMoreItem).toHaveBeenCalledOnce()
    set({ topbarMoreRows: [{ kind: 'item', item: { ...follow, checked: false } }] })
    expect(button.getAttribute('aria-checked')).toBe('false')
  })

  it('shows the Feishu follow guide on hover and renders the document toast', () => {
    const follow = { id: 'follow', label: '关注文档更新', kind: 'switch', checked: false, icon: 'subscribe', enabled: true }
    const { host, set } = shell({ topbarMoreOpen: true, topbarMoreRows: [{ kind: 'item', item: follow }] })
    host.querySelector('[data-topbar-more-id="follow"]').dispatchEvent(new MouseEvent('mouseenter'))
    const tip = host.querySelector('.lark-doc-follow-tip')
    expect(tip?.textContent).toContain('云文档助手')
    expect(tip?.textContent).toContain('开启后，云文档助手将在文档更新时通知你，时刻掌握文档动态。')
    expect(tip?.textContent).toContain('查看变更详情')
    set({ docToast: '已关注，你将会收到该文档的内容更新提醒' })
    expect(host.querySelector('.lark-doc-doc-toast')?.textContent).toContain('已关注，你将会收到该文档的内容更新提醒')
    set({ docToast: '' })
    expect(host.querySelector('.lark-doc-doc-toast')).toBeNull()
  })

  it('renders stacked Feishu success toasts with outlined style and status icon', () => {
    const { host, set } = shell({})
    set({ docToasts: [
      { id: 1, text: '已取消关注，你将不再收到该文档的内容更新提醒。' },
      { id: 2, text: '已关注，你将会收到该文档的内容更新提醒' },
    ] })
    const stack = host.querySelector('.lark-doc-toast-stack')
    const bars = stack.querySelectorAll('.lark-doc-doc-toast')
    expect(bars).toHaveLength(2)
    expect(bars[0].textContent).toContain('已取消关注')
    expect(bars[1].textContent).toContain('已关注')
    expect(bars[0].querySelector('.lark-doc-doc-toast-icon svg circle')).not.toBeNull()
    expect(bars[0].getAttribute('role')).toBe('status')
    set({ docToasts: [] })
    expect(host.querySelector('.lark-doc-doc-toast')).toBeNull()
  })

  it.each(['revocation', 'host replacement'])('retires a cold library open on %s and opens after a fresh click', async reason => {
    let active = true
    const directory = vi.fn(async () => ({ status: 'resolved', items: [{ docId: 'live', displayName: '可读文档' }] }))
    const session = { documentId: 'doc-a' }
    const { host, set } = shell({ libraryEnabled: true }, { libraryScope: () => ({ session, current: () => active }), libraryDirectory: directory })
    const trigger = host.querySelector('[aria-label="文档库"]')
    trigger.click()
    expect(trigger.getAttribute('aria-busy')).toBe('true')
    if (reason === 'revocation') {
      active = false
      set({ libraryEnabled: false })
    } else set({ mobileHostHandler: () => true })
    expect(trigger.hasAttribute('aria-busy')).toBe(false)
    expect(directory).not.toHaveBeenCalled()
    active = true
    set({ libraryEnabled: true })
    trigger.click()
    await vi.waitFor(() => expect(host.querySelector('.lark-doc-mobile-library-tree')?.textContent).toContain('可读文档'))
    expect(directory).toHaveBeenCalledOnce()
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
  })

  it('opens a heading popup beside the body title independently of the document library', () => {
    const { host, onHeading } = shell({ outlineItems: [{ pos: 10, level: 2, text: 'Section two' }, { pos: 30, level: 1, text: 'Next section' }] })
    host.querySelector('.lark-doc-document-outline-trigger').click()
    const popup = host.querySelector('.lark-doc-document-outline-popover')
    expect(popup).not.toBeNull(); expect(popup.textContent).toContain('Document title')
    expect(popup.textContent).toContain('Section two'); expect(host.querySelector('.lark-doc-mobile-library')).toBeNull()
    const row = popup.querySelector('[data-heading-pos="10"]'); row.click()
    expect(onHeading).toHaveBeenCalledExactlyOnceWith(10)
    expect(host.querySelector('.lark-doc-document-outline-popover')).toBeNull()
    row.click(); expect(onHeading).toHaveBeenCalledOnce()
  })

  it.each(['image', 'file'])('024 %s 右半边指向媒体本身而非后一个段落', type => {
    const root = document.createElement('div')
    root.dataset.themePreset = 'feishu'
    const figure = document.createElement('figure')
    figure.dataset.type = type
    const child = document.createElement('span')
    root.appendChild(figure); figure.appendChild(child)
    const rangeAt = vi.fn()
    blockHandle.methods.onEditorPointerMove.call({ $refs: { root }, updateTableBoundaryHover: vi.fn(), rangeAt,
      scheduleHandleHide: vi.fn(), editor: { view: { dom: root, posAtDOM: () => 6, posAtCoords: () => ({ pos: 7, inside: 6 }) } },
    }, { target: child })
    expect(rangeAt).toHaveBeenCalledWith(6)
  })

  it('024 飞书桌面视频与图片使用独立手柄，默认与窄屏保持原样', () => {
    const root = document.createElement('div')
    const icon = (type, handleIcon) => blockHandleUi.methods.buildBlockHandleState.call({
      $refs: { root }, editor: {}, featureEnabled: () => true, handleRange: { from: 0, to: 1 }, handleIcon,
      handleBlockNode: () => ({ type: { name: type } }),
    }).icon
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 })
    expect(icon('image', 'block-image')).toBe('block-image')
    root.dataset.themePreset = 'feishu'
    expect(icon('image', 'block-image')).toBe('pencil-solid')
    expect(icon('fileBlock', 'block-text')).toBe('block-file')
    expect(icon('heading', 'block-h1')).toBe('block-h1')
    phone()
    expect(icon('image', 'block-image')).toBe('block-image')
  })

  it('keeps a mobile six-dot handle in the left gutter and preserves desktop empty-block insertion', () => {
    phone()
    const owner = { editor: {}, effectiveReadonly: false, handleRange: { from: 0, to: 2 }, handleIsEmptyParagraph: true,
      featureEnabled: () => true, handleBlockNode: () => null }
    const state = blockHandleUi.methods.buildBlockHandleState.call(owner)
    expect(state.visible).toBe(true); expect(state.mobile).toBe(true); expect(state.buttonKind).toBe('main')
    const openBlockMenu = vi.fn(), ui = createBlockHandle({ host: document.body, handlers: { openBlockMenu } }); mounted.push(ui)
    ui.updateChrome(state)
    expect(ui.el.querySelector('.lark-doc-empty-block-insert')).toBeNull()
    expect(ui.el.querySelectorAll('.lark-doc-block-handle-dots circle')).toHaveLength(6)
    ui.el.querySelector('.lark-doc-block-handle-main').click(); expect(openBlockMenu).toHaveBeenCalledOnce()
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 })
    expect(blockHandleUi.methods.buildBlockHandleState.call(owner).buttonKind).toBe('empty')
  })

  it.each([false, true])('positions the compact handle before the text and fold toggle (fold=%s)', fold => {
    phone()
    const root = document.createElement('section'), paper = document.createElement('div'), node = document.createElement('p')
    paper.className = 'lark-doc-paper'; root.append(paper); paper.append(node); document.body.append(root)
    const rect = { left: 48, right: 345, top: 100, bottom: 126 }
    node.getBoundingClientRect = () => rect
    paper.getBoundingClientRect = () => ({ left: 0, right: 393, top: 0 })
    if (fold) { const toggle = document.createElement('span'); toggle.className = 'lark-doc-heading-fold-toggle'; node.append(toggle)
      toggle.getBoundingClientRect = () => ({ left: 26, right: 44, top: 100, bottom: 126 }) }
    const owner = { ...blockHandle.methods, $refs: { root },
      editor: { state: { doc: fixtureSchema.node('doc', null, [fixtureSchema.node('paragraph')]) }, view: { dom: paper, nodeDOM: () => node } },
      clearBlockMenuCloseTimer() {}, blockShellElement: () => null, highlightStartBounds: () => rect, firstLineInkBounds: () => rect }
    blockHandle.methods.positionBlockHandle.call(owner, { from: 0, to: 2 })
    expect(owner.blockHandlePosition.left).toBe(fold ? 4 : 16)
    expect(owner.blockHandlePosition.left + 20).toBeLessThanOrEqual(fold ? 26 : 48)
  })

  it('retires the title outline and refuses late updates after teardown', () => {
    const { ui, host, paper, set, onHeading } = shell({ outlineItems: [{ pos: 10, level: 1, text: 'Section' }] })
    const trigger = host.querySelector('.lark-doc-document-outline-trigger')
    trigger.click(); ui.destroy(); set({ title: 'Late title', outlineOpen: true })
    window.dispatchEvent(new Event('resize')); trigger.click()
    expect(paper.querySelector('.lark-doc-mobile-document-header')).toBeNull()
    expect(host.querySelector('.lark-doc-topbar')).toBeNull(); expect(onHeading).not.toHaveBeenCalled()
  })

  it('removes the outline controls and open popover when the last heading disappears', async () => {
    phone(); stubRanges()
    const element = document.createElement('div'); document.body.append(element)
    const doc = new LarkDoc({ element, storage: 'none', independentTitle: true, title: '文档名', content: '<p>普通段落</p>' })
    mounted.push(doc)
    const trigger = () => element.querySelector('.lark-doc-document-outline-trigger')
    const heading = () => element.querySelector('.lark-doc-mobile-heading-action')
    const popup = () => element.querySelector('.lark-doc-document-outline-popover')
    expect(trigger()).toBeNull()
    expect(heading()).toBeNull()
    expect(element.querySelector('[aria-label="文档库"]')).not.toBeNull()
    doc.setContent('<h2>第一节</h2>')
    await vi.waitFor(() => expect(trigger()).not.toBeNull())
    expect(heading()).not.toBeNull()
    expect(popup()).toBeNull()
    trigger().click()
    await vi.waitFor(() => expect(popup()?.textContent).toContain('第一节'))
    doc.setContent('<p>普通段落</p>')
    await vi.waitFor(() => expect(trigger()).toBeNull())
    expect(heading()).toBeNull()
    expect(popup()).toBeNull()
    doc.setContent('<h2>第二节</h2>')
    await vi.waitFor(() => expect(trigger()).not.toBeNull())
    expect(popup()).toBeNull()
  })

  it('connects the real native host title, scoped metadata and heading navigation', async () => {
    phone()
    stubRanges()
    const element = document.createElement('div'); document.body.append(element)
    const onDocumentAction = () => false
    onDocumentAction.documentMetadata = { documentId: 'shell-doc', author: { name: 'Actual author' }, modifiedAt: Date.now() - 60_000 }
    const doc = new LarkDoc({ element, storage: 'none', documentId: 'shell-doc', title: 'Host document',
      user: { id: 'viewer', name: 'Viewing user' }, onDocumentAction,
      config: { layout: { headerVisible: true, outlineVisible: true, toolbarVisible: false } }, content: '<h2>Actual heading</h2><p>Body</p>' })
    mounted.push(doc)
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-mobile-document-meta').textContent).toContain('Actual author'))
    const editor = doc.getEditor(), dispatch = vi.spyOn(editor.view, 'dispatch')
    element.querySelector('.lark-doc-document-outline-trigger').click()
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-document-outline-popover')).not.toBeNull())
    element.querySelector('.lark-doc-document-outline-popover [data-heading-pos="0"]').click()
    expect(editor.state.selection.from).toBe(1)
    expect(dispatch.mock.calls.some(([transaction]) => transaction.scrolledIntoView && transaction.selection.from === 1)).toBe(true)
    expect(element.querySelector('.lark-doc-document-outline-popover')).toBeNull()
  })

  it.each(['empty', 'task'])('opens the real six-dot menu and inserts a paragraph with one undo (%s)', async kind => {
    phone(); stubRanges()
    const element = document.createElement('div'); document.body.append(element)
    const content = kind === 'empty' ? '<p></p>' : { type: 'doc', content: [{ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Task' }] }] }] }] }
    const doc = new LarkDoc({ element, storage: 'none', content }); mounted.push(doc)
    const editor = doc.getEditor(), host = doc._handle.nativeHost.host
    host.handleRange = { from: 0, to: editor.state.doc.firstChild.nodeSize }
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-block-handle-main')).not.toBeNull())
    const before = doc.getJSON(), count = editor.state.doc.childCount
    element.querySelector('.lark-doc-block-handle-main').click()
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-block-menu')).not.toBeNull())
    element.querySelector('.lark-doc-block-menu [title="在下方添加"]').click()
    await dismissInsertPicker(element)
    expect(editor.state.doc.childCount).toBe(count + 1)
    expect(editor.state.selection.$from.parent.isTextblock).toBe(true)
    expect(doc.undo()).toBe(true); expect(doc.getJSON()).toEqual(before)
  })

  it.each(['hidden', 'destroyed'])('retires six-dot events and rejects remount updates (%s)', kind => {
    const openBlockMenu = vi.fn(), pressHandle = vi.fn()
    const ui = createBlockHandle({ host: document.body, handlers: { openBlockMenu, pressHandle } }); mounted.push(ui)
    ui.updateChrome({ visible: true, mobile: true, buttonKind: 'main' })
    const button = ui.mainEl
    if (kind === 'hidden') ui.updateChrome({ visible: false })
    else { ui.destroy(); ui.updateChrome({ visible: true, mobile: true, buttonKind: 'main' }) }
    ui.updateMenu({ menuOpen: true })
    button.click(); button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(ui.el.isConnected).toBe(false); expect(openBlockMenu).not.toHaveBeenCalled(); expect(pressHandle).not.toHaveBeenCalled()
  })

  it.each(['readonly', 'feature'])('real native guards reject late six-dot actions after %s retirement', async kind => {
    phone(); stubRanges()
    const element = document.createElement('div'); document.body.append(element)
    const doc = new LarkDoc({ element, storage: 'none', content: '<p>Body</p>' }); mounted.push(doc)
    const editor = doc.getEditor(), host = doc._handle.nativeHost.host
    host.handleRange = { from: 0, to: editor.state.doc.firstChild.nodeSize }
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-block-handle-main')).not.toBeNull())
    const button = element.querySelector('.lark-doc-block-handle-main'), before = doc.getJSON()
    if (kind === 'readonly') doc.setReadonly(true)
    else doc.patchProps({ config: { features: { blockHandle: false } } })
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-block-handle')).toBeNull())
    button.click(); button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    host.openBlockMenu()
    expect(host.blockMenuOpen).toBe(false); expect(doc.getJSON()).toEqual(before)
  })
})
