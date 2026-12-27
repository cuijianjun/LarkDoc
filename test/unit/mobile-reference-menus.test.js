// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { topbarMoreComputed } from '../../src/components/lark-doc/editor/topbarMoreModel'
import { referenceDocumentMenuItems, referenceDocumentMenuChildren } from '../../src/components/lark-doc/editor/documentMenuView'
import { runReferenceDocumentMenuAction } from '../../src/components/lark-doc/editor/documentMenuActions'
import topbarMoreMixin, { referenceTopbarMoreMenuStyle, topbarMoreMenuStyle } from '../../src/components/lark-doc/editor/topbarMoreMixin'
import exportMixin from '../../src/components/lark-doc/editor/exportMixin'
import { createTopBar } from '../../src/ui/topBar'
import { createMemoryCommentsProvider } from '../../src/core/comments/memory-provider'
import shareMixin from '../../src/components/lark-doc/editor/shareMixin'
import { createOverlays } from '../../src/ui/overlays'
import { DocumentSession } from '../../src/session/DocumentSession'
import { Editor } from '@tiptap/core'
import { createLarkDocExtensions } from '../../src/components/lark-doc/extensions'
import { createDocumentAppProvider, createMentionProvider } from '../../src/providers/embedded'
import { LarkDoc } from '../../src/LarkDoc'
import { createMemoryVersioningProvider } from '../../src/core/versioning/provider'

const mounted = [], width = window.innerWidth, originalMedia = window.matchMedia
const originalRangeRects = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects'), originalRangeBounds = Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect')
afterEach(() => {
  mounted.splice(0).forEach(ui => ui.destroy()); document.body.replaceChildren()
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width }); window.matchMedia = originalMedia
  for (const [key, descriptor] of [['getClientRects', originalRangeRects], ['getBoundingClientRect', originalRangeBounds]]) {
    if (descriptor) Object.defineProperty(Range.prototype, key, descriptor)
    else delete Range.prototype[key]
  }
  vi.restoreAllMocks()
})
function editorHost() {
  return { _mobileEditorMedia: { matches: true }, session: { user: { id: 'actor' }, documentId: 'document', can: () => true, getProvider: () => null },
    featureEnabled: () => true, toolbarEnabled: () => true, writable: () => true, shareCan: () => true,
    mode: 'edit', modeLabel: '编辑模式', modeOptions: [{ id: 'edit', label: '编辑模式' }, { id: 'read', label: '阅读模式' }],
    notificationContext: () => ({}), notifyCurrent: () => true, toggleNotify: vi.fn(), aiProvider: null,
    versionProvider: {}, versionCanCreate: true, versionList: [], exportCanExport: true,
    createMenuRows: [{ kind: 'item', id: 'document', label: '文档' }], closeHeaderMenu: vi.fn(), setMode: vi.fn(),
    openSearch: vi.fn(), setWidthMode: vi.fn(), openPermissionDialog: vi.fn(), $emit: vi.fn() }
}
function desktopDocument(options = {}) {
  const element = document.createElement('div')
  document.body.appendChild(element)
  const doc = new LarkDoc({ element, storage: 'none', documentId: 'desk', user: { id: 'editor' },
    themePreset: 'feishu', compactHeader: false, config: { layout: { compactHeader: false } },
    content: '<p>正文</p>', ...options })
  mounted.push(doc)
  const host = doc._handle.nativeHost.host
  const trigger = element.querySelector('.lark-doc-more-btn')
  const open = async id => {
    if (!host.topbarMoreOpen) trigger.click()
    return vi.waitFor(() => {
      const row = element.querySelector(`[data-topbar-more-id="${id}"]`)
      expect(row).toBeTruthy()
      return row
    })
  }
  return { doc, host, element, trigger, open }
}

describe('033 普通页头文档信息', () => {
  it('打开真实正文统计，缺服务时标出未知，Escape 还焦', async () => {
    const { doc, element, trigger, open } = desktopDocument()
    const before = doc.getJSON()
    ;(await open('doc-info')).click()
    const dialog = await vi.waitFor(() => {
      const node = element.querySelector('[role=dialog][aria-label=文档信息]')
      expect(node).toBeTruthy()
      return node
    })
    expect(dialog.textContent).toContain('总字符数2')
    expect(dialog.textContent).toContain('所有者未知')
    expect(dialog.querySelectorAll('nav button')).toHaveLength(4)
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(document.activeElement).toBe(trigger)
    expect(doc.getJSON()).toEqual(before)
  })
  it('宿主接管时只发一次文档信息意图，查看权丢失则拒绝旧动作', async () => {
    const action = Object.assign(vi.fn(() => true), { supportedActions: ['information'] })
    const { host, element, open } = desktopDocument({ providers: {}, onDocumentAction: action })
    ;(await open('doc-info')).click()
    await vi.waitFor(() => expect(action).toHaveBeenCalledExactlyOnceWith({ action: 'information', documentId: 'desk', actorId: 'editor' }))
    expect(element.querySelector('.lark-doc-document-information')).toBeNull()
    await open('doc-info')
    vi.spyOn(host.session, 'can').mockReturnValue(false)
    expect(topbarMoreComputed.topbarMoreItems.call(host).find(i => i.id === 'doc-info').enabled).toBe(false)
    await host.runTopbarMoreAction('doc-info')
    expect(action).toHaveBeenCalledOnce()
  })
})

describe('034 飞书文档权限子菜单', () => {
  function permissions(compact, handler = vi.fn(() => true)) {
    const root = document.createElement('section')
    root.dataset.themePreset = 'feishu'
    const ed = { ...editorHost(), $el: root, $refs: { root }, _mobileEditorMedia: { matches: false },
      compactHeader: compact, topbarMoreOpen: true, topbarMoreRevision: 0, closeTopbarMore: vi.fn(),
      topbarMoreSubmenu: compact ? 'permissions' : 'doc-permission',
      larkDocConfig: { importExport: { exportFormats: [] } }, openCollaboratorManage: vi.fn(),
      onDocumentAction: Object.assign(handler, { supportedActions: ['transfer-ownership'] }) }
    ed.runReferenceMoreAction = topbarMoreMixin.methods.runReferenceMoreAction.bind(ed)
    ed.runTopbarMoreAction = topbarMoreMixin.methods.runTopbarMoreAction.bind(ed)
    const choices = () => topbarMoreComputed.topbarMoreSubmenuItems.call(ed).filter(row => row.kind !== 'divider')
    return { ed, choices, click: item => topbarMoreMixin.methods.onTopbarMoreSubmenuItem.call(ed, item) }
  }
  it.each([false, true])('管理和设置打开原对话框，转移仅交给声明的宿主，紧凑页头 %s', async compact => {
    const { ed, choices, click } = permissions(compact)
    expect(choices().map(row => row.label)).toEqual(['管理协作者', '权限设置', '转移所有权'])
    await click(choices()[0]); await click(choices()[1])
    expect(ed.openCollaboratorManage).toHaveBeenCalledOnce()
    expect(ed.openPermissionDialog).toHaveBeenCalledOnce()
    const transfer = choices()[2]
    await Promise.all([click(transfer), click(transfer)])
    expect(ed.onDocumentAction).toHaveBeenCalledExactlyOnceWith({ action: 'transfer-ownership', documentId: 'document', actorId: 'actor' })
    expect(ed.$emit).not.toHaveBeenCalled()
  })
  it.each(['preview', 'invalid', 'mobile'])('加载动作时原入口失效，阻止转移 %s', async mode => {
    const { ed, choices, click } = permissions(false)
    const pending = click(choices()[2])
    if (mode === 'preview') ed.versionPreviewPageId = 'snapshot'
    if (mode === 'invalid') ed.nativeScopeValid = false
    if (mode === 'mobile') Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    await pending
    expect(ed.onDocumentAction).not.toHaveBeenCalled()
  })

  it.each([false, true])('不授权通用回调，拒绝旧菜单和已撤权的转移，紧凑页头 %s', async compact => {
    const { ed, choices, click } = permissions(compact)
    const old = choices()[2]
    ed.onDocumentAction = vi.fn()
    expect(choices()[2].disabled).toBe(true)
    ed.onDocumentAction.supportedActions = ['transfer-ownership']
    await click(old)
    const fresh = choices()[2]
    ed.shareCan = key => key !== 'canManagePermission'
    expect(choices().every(item => item.disabled)).toBe(true)
    await click(fresh)
    ed.shareCan = () => true
    ed.session.getProvider = key => key === 'documentBusiness' ? { getState: () => null } : null
    expect(choices()[2].disabled).toBe(true)
    await click(fresh)
    expect(ed.onDocumentAction).not.toHaveBeenCalled()
    expect(ed.$emit).not.toHaveBeenCalled()
  })
})

describe('035 普通页头置顶与模板', () => {
  function preferences(initial = {}, options = {}) {
    let state = { status: 'active', docId: 'desk', principalId: 'editor', ownerId: 'editor', pinned: false, isTemplate: false,
      preferenceRevision: '1', revision: '2', capabilities: { canPin: true, canConvertTemplate: true }, ...initial }
    let publish
    const business = {
      bindContext() {}, getState: () => state, load: async () => state, getPending: () => [], query: vi.fn(),
      folders: vi.fn(), reset() {}, subscribe(fn) { publish = fn; return () => { publish = null } },
      execute: vi.fn(async ({ kind, value }) => {
        const revision = kind === 'pin' ? 'preferenceRevision' : 'revision'
        state = { ...state, [kind === 'pin' ? 'pinned' : 'isTemplate']: value, [revision]: String(Number(state[revision]) + 1) }
        publish?.()
        return { status: 'committed', kind, revision: state[revision] }
      }),
    }
    const ui = desktopDocument({ providers: { documentBusiness: business }, ...options })
    return { ...ui, business, update: patch => { state = { ...state, ...patch }; publish?.() }, pin: () => ui.element.querySelector('.lark-doc-title-pin') }
  }

  it.each(['load', 'folders'])('035 使用模板时业务身份在 %s 变化不创建副本', async stage => {
    const { host, business } = preferences({ isTemplate: true, title: '模板', capabilities: { canDuplicate: true } })
    const session = host.session
    const old = business.getState()
    business.load = async () => stage === 'load' ? { ...old, docId: 'other' } : old
    business.folders.mockImplementation(async () => {
      if (stage === 'folders') business.getState = () => ({ ...old, principalId: 'other' })
      return [{ id: 'target', kind: 'personal', canWrite: true, parentId: null }]
    })
    await host.useDocumentTemplate({ provider: business, enabled: true, authorization: session._authorizationGeneration,
      source: JSON.stringify(['desk', 'editor', session._privateIdentityGeneration]) })
    expect(business.execute).not.toHaveBeenCalled()
  })

  it.each([false, true])('036 模板写入中只改变开关，拒绝后回滚，紧凑页头 %s', async compact => {
    const { business, element, open, host } = preferences({}, { compactHeader: compact, config: { layout: { compactHeader: compact } } })
    let finish
    business.execute.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const row = await open('template')
    row.click()
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    expect(row.getAttribute('aria-checked')).toBe('true')
    expect(row.disabled).toBe(true)
    expect(element.querySelector('.lark-doc-template-badge')).toBeNull()
    row.click()
    finish({ status: 'rejected', kind: 'template' })
    await vi.waitFor(() => expect(host.topbarMoreBusy).toBe(false))
    expect(row.getAttribute('aria-checked')).toBe('false')
    expect(business.execute).toHaveBeenCalledOnce()
    expect(host.topbarMoreMessage).toContain('操作未完成')
  })
  it.each([{ status: 'deleted' }, { capabilities: { canConvertTemplate: false } }])('036 请求期间业务服务撤回转换权限 %o', async patch => {
    const { business, open, update, host } = preferences()
    let finish
    business.execute.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const row = await open('template')
    row.click()
    await vi.waitFor(() => expect(row.getAttribute('aria-checked')).toBe('true'))
    update(patch)
    await host.$nextTick()
    expect(row.disabled).toBe(true)
    expect(row.getAttribute('aria-checked')).toBe('false')
    finish({ status: 'rejected', kind: 'template' })
    await vi.waitFor(() => expect(host.topbarMoreBusy).toBe(false))
    expect(business.execute).toHaveBeenCalledOnce()
  })

  it('036 关闭重开不沿用旧开关，迟到回执不弹成功', async () => {
    const { host, business, open } = preferences()
    let finish
    business.execute.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const toast = vi.spyOn(host, 'showDocumentToast')
    const row = await open('template')
    row.click()
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    expect(row.getAttribute('aria-checked')).toBe('true')
    host.closeTopbarMore()
    await host.$nextTick()
    const reopened = await open('template')
    expect(reopened.getAttribute('aria-checked')).toBe('false')
    finish({ status: 'committed', kind: 'template', revision: '3' })
    await vi.waitFor(() => expect(host.topbarMoreBusy).toBe(false))
    expect(toast).not.toHaveBeenCalled()
  })
  it('036 模板回执不明时只查询原编号，不重发转换', async () => {
    const { host, business, open } = preferences()
    let pending = []
    business.getPending = () => pending
    business.execute.mockImplementationOnce(async command => { pending = [command]; throw new Error('timeout') })
    const row = await open('template')
    row.click()
    await vi.waitFor(() => expect(row.textContent).toContain('查询上次模板操作'))
    expect(row.getAttribute('aria-checked')).toBe('false')
    expect(host.topbarMoreMessage).toContain('结果待确认')
    row.click()
    await vi.waitFor(() => expect(business.query).toHaveBeenCalledExactlyOnceWith(pending[0].operationId))
    expect(business.execute).toHaveBeenCalledOnce()
  })

  it.each(['editor', 'other'])('036 取消收藏只确认当前人的服务结果 %s', async principalId => {
    const { host, business, open } = preferences({ favorite: true, capabilities: { canFavorite: true } })
    const toast = vi.spyOn(host, 'showDocumentToast')
    business.execute.mockResolvedValueOnce({ status: 'committed', kind: 'favorite', revision: '2' })
    business.load = async () => ({ ...business.getState(), favorite: false, preferenceRevision: '2', principalId })
    const row = await open('favorite')
    expect(row.textContent).toContain('取消收藏')
    row.click()
    await vi.waitFor(() => expect(toast).toHaveBeenCalled())
    if (principalId === 'editor') expect(toast).toHaveBeenCalledWith('已从“收藏”中移除')
    else expect(toast).toHaveBeenCalledWith(expect.stringContaining('操作已提交'), 'info')
  })

  it('标题置顶按服务状态回读，菜单反向取消，模板标记随服务变化', async () => {
    const { doc, element, host, business, open, pin } = preferences()
    const before = doc.getJSON()
    await vi.waitFor(() => expect(pin()?.getAttribute('aria-pressed')).toBe('false'))
    pin().click(); pin().click()
    await vi.waitFor(() => expect(pin()?.getAttribute('aria-pressed')).toBe('true'))
    expect(business.execute).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'pin', value: true, expectedRevision: '1' }))
    expect(pin().hasAttribute('title')).toBe(false)
    expect(pin().getAttribute('aria-label')).toBe('取消置顶')
    expect(element.querySelector('.lark-doc-doc-toast[data-tone="pin"]')?.textContent).toBe('已置顶')
    const undo = await open('pin')
    expect(undo.textContent).toContain('从“置顶”移除')
    undo.click()
    await vi.waitFor(() => expect(pin()?.getAttribute('aria-pressed')).toBe('false'))
    expect([...element.querySelectorAll('.lark-doc-doc-toast[data-tone="pin"]')].map(n => n.textContent)).toEqual(['已置顶', '已取消置顶'])
    const toggle = await open('template')
    toggle.click()
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-template-badge')?.textContent).toBe('模板'))
    expect(element.querySelector('.lark-doc-template-banner')).toBeTruthy()
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    toggle.click()
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-template-badge')).toBeNull())
    expect(host.topbarMoreBusy).toBe(false)
    expect(business.execute).toHaveBeenCalledTimes(4)
    expect(doc.getJSON()).toEqual(before)
  })
  it.each([{ docId: 'other' }, { principalId: 'other' }, { status: 'deleted' }])('不使用无效业务状态 %o', async state => {
    const { pin, element, open, business } = preferences({ ...state, isTemplate: true })
    const row = await open('pin')
    expect(row.disabled).toBe(true)
    expect(pin()).toBeNull()
    expect(element.querySelector('.lark-doc-template-badge')).toBeNull()
    row.click()
    expect(business.execute).not.toHaveBeenCalled()
  })
  it('默认主题的普通页头保留原布局', async () => {
    const { pin, element, open } = preferences({ isTemplate: true }, { themePreset: 'default' })
    await open('template')
    expect(pin()).toBeNull()
    expect(element.querySelector('.lark-doc-template-badge')).toBeNull()
  })
})

describe('031 飞书桌面更多菜单', () => {
  function desktop(compactHeader) {
    const root = document.createElement('section')
    root.dataset.themePreset = 'feishu'
    return { ...editorHost(), $el: root, $refs: { root }, _mobileEditorMedia: { matches: false },
      compactHeader, topbarMoreOpen: true, topbarMoreRevision: 0, closeTopbarMore: vi.fn(),
      commentCanViewHistory: () => true, openCommentHistory: vi.fn(() => true),
      larkDocConfig: { importExport: { exportFormats: [] }, limits: { maxLength: 0 } } }
  }

  it('普通页头首次展开使用挂载后的飞书主题及当前评论服务', async () => {
    const element = document.createElement('div')
    document.body.appendChild(element)
    const doc = new LarkDoc({ element, storage: 'none', documentId: 'desk', user: { id: 'editor' },
      themePreset: 'feishu', compactHeader: false, config: { layout: { compactHeader: false } },
      providers: { comments: createMemoryCommentsProvider() }, content: '<p>正文</p>' })
    mounted.push(doc)
    element.querySelector('.lark-doc-more-btn').click()
    await vi.waitFor(() => expect(element.querySelector('[data-topbar-more-id="history-comments"]')).toBeTruthy())
    const history = element.querySelector('[data-topbar-more-id="history-comments"]')
    expect(history.parentElement.querySelectorAll('[role=separator]')).toHaveLength(6)
    expect(history.disabled).toBe(false)
  })

  it.each([true, false])('七组菜单和快捷方式帮助，紧凑页头 %s', compact => {
    const ed = desktop(compact)
    ed.topbarNamedVersions = [{ id: 'v1' }]
    ed.topbarMoreItems = topbarMoreComputed.topbarMoreItems.call(ed)
    const rows = topbarMoreComputed.topbarMoreRows.call(ed)
    expect(rows.flatMap((row, i) => row.kind === 'divider' ? [rows[i - 1].item.id] : [])).toEqual([
      compact ? 'presentation' : 'slides', compact ? 'search' : 'find', 'favorite', 'translate', 'widgets', 'history-comments',
    ])
    expect(ed.topbarMoreItems.find(item => item.id === 'shortcut').help).toContain('链接到原始内容')
  })

  it.each([true, false])('评论侧栏展开后拒绝旧菜单，收起仍校验查看权限，紧凑页头 %s', async compact => {
    const ed = desktop(compact)
    const history = () => topbarMoreComputed.topbarMoreItems.call(ed).find(i => i.id === 'history-comments')
    const open = () => compact ? runReferenceDocumentMenuAction(ed, 'history-comments')
      : topbarMoreMixin.methods.runTopbarMoreAction.call(ed, 'history-comments')
    expect(history().enabled).toBe(true)
    ed.commentSidebarOpen = true
    expect(history()).toMatchObject({ enabled: false, title: '请先收起评论侧栏' })
    expect(await open()).toBe(false)
    ed.commentSidebarOpen = false
    ed.commentCanViewHistory = () => false
    expect(history().enabled).toBe(false)
    expect(await open()).toBe(false)
    expect(ed.openCommentHistory).not.toHaveBeenCalled()
    ed.commentCanViewHistory = () => true
    expect(history().enabled).toBe(true)
    await open()
    expect(ed.openCommentHistory).toHaveBeenCalledOnce()
  })

  it.each([true, false])('不推断未读到的离线状态，紧凑页头 %s', async compact => {
    const ed = desktop(compact)
    ed.topbarMoreSubmenu = 'more'
    ed.onDocumentAction = Object.assign(vi.fn(), { supportedActions: ['offline'] })
    const row = topbarMoreComputed.topbarMoreSubmenuItems.call(ed).find(item => item.id === 'offline')
    expect(row.disabled).toBe(true)
    expect(await runReferenceDocumentMenuAction(ed, 'offline')).toBe(false)
    expect(ed.onDocumentAction).not.toHaveBeenCalled()
  })

  it('普通页头离线与举报只调用可用宿主，拒绝或撤权不伪造状态', async () => {
    const ed = desktop(false)
    ed.topbarMoreSubmenu = 'more'
    ed.runReferenceMoreAction = topbarMoreMixin.methods.runReferenceMoreAction.bind(ed)
    const read = id => topbarMoreComputed.topbarMoreSubmenuItems.call(ed).find(row => row.id === id)
    const click = row => topbarMoreMixin.methods.onTopbarMoreSubmenuItem.call(ed, row)
    expect(read('offline')).toMatchObject({ disabled: true, checked: false })
    expect(read('report').disabled).toBe(true)
    let available = true
    const action = Object.assign(vi.fn(async intent => intent.action !== 'offline'), {
      supportedActions: ['offline', 'report'], getMenuState: id => ({ available, checked: id === 'offline' }),
    })
    ed.onDocumentAction = action
    expect(read('offline').checked).toBe(true)
    expect(await click(read('offline'))).toBe(false)
    expect(action).toHaveBeenCalledWith({ action: 'offline', enabled: false, actorId: 'actor', documentId: 'document' })
    expect(read('offline').checked).toBe(true)
    ed.topbarMoreItems = topbarMoreComputed.topbarMoreItems.call(ed)
    const status = () => topbarMoreComputed.topbarMoreRows.call(ed).find(row => row.kind === 'status')
    expect(status()?.item.label).toContain('操作未完成')
    const old = read('report')
    available = false
    expect(read('report').disabled).toBe(true)
    expect(await click(old)).toBe(false)
    expect(action).toHaveBeenCalledOnce()
    available = true
    await click(read('report'))
    expect(status()).toBeUndefined()
    expect(action).toHaveBeenLastCalledWith({ action: 'report', actorId: 'actor', documentId: 'document' })
    expect(ed.$emit).not.toHaveBeenCalled()
  })
})

describe('027 飞书桌面提及的人', () => {
  function fixture(ids = [], request) {
    const ed = editorHost(), root = document.createElement('section')
    root.dataset.themePreset = 'feishu'; document.body.append(root)
    const mention = request && createMentionProvider({ request })
    const session = new DocumentSession({ user: ed.session.user, documentId: 'document', providers: { mention } })
    const doc = { descendants: visit => ids.forEach((id, i) => visit({ type: { name: 'mention' },
      attrs: { id, kind: id === 'other' ? 'group' : 'user', name: '@' + id, mentionId: 'm' + i, notify: true } })) }
    Object.assign(ed, { compactHeader: true, larkDocConfig: { importExport: { exportFormats: [] } }, session, $el: root, $refs: { root }, editor: { state: { doc } } })
    ed._mobileEditorMedia.matches = false
    mounted.push({ destroy() { ed._mentionsDialog?.destroy(); ed._documentAppDialog?.destroy(); ed._paragraphAuthors?.destroy(); session.dispose() } })
    const panel = () => root.querySelector('[role=dialog]')
    const button = label => [...panel().querySelectorAll('button')].find(b => b.textContent === label)
    const open = () => runReferenceDocumentMenuAction(ed, 'mentions')
    return { ed, panel, open, button }
  }
  it('空文档可切换，Escape 关闭，旧宿主保留入口', async () => {
    const { ed, open, panel, button } = fixture()
    expect(await open()).toBe(true)
    expect(button('全部通知').disabled).toBe(true)
    expect(panel().textContent).toContain('暂无未通知的人')
    button('已通知').click()
    expect(panel().textContent).toContain('暂无已通知的人')
    panel().dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
    expect(panel()).toBeNull()
    ed.onDocumentAction = vi.fn(() => true)
    await open()
    expect(ed.onDocumentAction).toHaveBeenCalledOnce()
    expect(panel()).toBeNull()
  })
  it('去重并忽略群组，没有回执时不推断送达，也不允许发送', async () => {
    const { open, panel, button } = fixture(['a', 'other', 'a'])
    await open()
    expect(panel().textContent.match(/@a/g)).toHaveLength(1)
    expect(panel().textContent).not.toContain('other')
    expect(panel().textContent).toContain('待确认')
    expect(button('全部通知').disabled).toBe(true)
    button('已通知').click()
    expect(panel().textContent).not.toContain('@a')
  })
  const snapshot = (sent = []) => ({ documentId: 'document', actorId: 'actor', canNotify: true,
    items: ['a', 'b', 'c'].map((userId, index) => ({ userId, mentionId: 'm' + index, notifyable: true, notified: sent.includes(userId) })) })
  it('按接口文档使用提及实例 ID，notifyable 逐项授权，写后回读', async () => {
    const { ed, open, button, panel } = fixture(['a', 'b'])
    let notified = false
    const provider = {
      list: vi.fn(async () => [
        { id: 'm0', target: { id: 'a' }, status: notified ? 'notified' : 'unnotified', notifyable: true },
        { id: 'm1', target: { id: 'b' }, status: 'unnotified', notifyable: false },
      ]),
      notify: vi.fn(async () => { notified = true }),
    }
    ed.session.setProvider('mention', provider)
    await open()
    await vi.waitFor(() => expect(button('通知')?.disabled).toBe(false))
    expect(button('未通知 (2)')).toBeTruthy()
    expect(panel().querySelector('[aria-label="通知@b"]').disabled).toBe(true)
    button('通知').click()
    await vi.waitFor(() => expect(button('未通知 (1)')).toBeTruthy())
    expect(provider.notify).toHaveBeenCalledWith('document', 'm0')
    expect(provider.list).toHaveBeenCalledTimes(2)
    expect(button('通知').disabled).toBe(true)
  })
  it('多次提及同一人时合并一致的实例回执', async () => {
    const { ed, open, panel, button } = fixture(['a', 'a', 'b', 'b'])
    ed.session.setProvider('mention', { list: async () => ['a', 'a', 'b', 'b'].map((id, i) => ({
      id: 'm' + i, target: { id }, status: id === 'a' ? 'notified' : 'unnotified', notifyable: true,
    })), notify: vi.fn() })
    await open()
    await vi.waitFor(() => expect(button('未通知 (1)')).toBeTruthy())
    expect(panel().textContent.match(/@b/g)).toHaveLength(1)
    expect(button('通知').disabled).toBe(false)
    button('已通知').click()
    expect(panel().textContent.match(/@a/g)).toHaveLength(1)
  })
  it('同一人仅部分实例可通知时只允许发送已授权实例', async () => {
    const { ed, open, button } = fixture(['a', 'a'])
    const api = { list: async () => ['m0', 'm1'].map(id => ({
      id, target: { id: 'a' }, status: 'unnotified', notifyable: id === 'm1',
    })), notify: vi.fn(async () => false), notifyAll: vi.fn() }
    ed.session.setProvider('mention', api)
    await open()
    await vi.waitFor(() => expect(button('通知')?.disabled).toBe(false))
    expect(button('全部通知').disabled).toBe(true)
    button('通知').click()
    expect(api.notify).toHaveBeenCalledWith('document', 'm1')
    expect(api.notifyAll).not.toHaveBeenCalled()
  })
  it('正文实例不匹配、名单不全或存在未确认请求时禁止整文档通知', async () => {
    const { ed, open, panel, button } = fixture(['a', 'b'])
    const row = (id, user) => ({ id, target: { id: user }, status: 'unnotified', notifyable: true })
    const api = { list: vi.fn().mockResolvedValueOnce([row('m1', 'a')])
      .mockResolvedValueOnce([row('m0', 'a'), row('m1', 'b')]).mockResolvedValue([row('m1', 'b')]),
    notify: vi.fn(async () => { throw Error('timeout') }), notifyAll: vi.fn() }
    ed.session.setProvider('mention', api)
    await open()
    await vi.waitFor(() => expect(panel().textContent).not.toContain('正在读取'))
    expect(button('通知')?.disabled).not.toBe(false)
    expect(button('全部通知').disabled).toBe(true)
    ed._mentionsDialog.destroy(); await open()
    await vi.waitFor(() => expect(button('全部通知').disabled).toBe(false))
    button('通知').click()
    await vi.waitFor(() => expect(panel().textContent).toContain('结果待确认'))
    ed._mentionsDialog.destroy(); await open()
    await vi.waitFor(() => expect(button('通知')?.disabled).toBe(false))
    expect(button('全部通知').disabled).toBe(true)
  })
  it('仅发送正文授权对象，拒绝可重试，成功回读，批量不重发', async () => {
    let sent = [], deny = true
    const request = vi.fn((op, payload) => {
      if (op === 'list') return snapshot(sent)
      if (deny) { deny = false; return false }
      sent = [...sent, ...payload.userIds]
      return { ...snapshot(sent), operationId: payload.idempotencyKey }
    })
    const { open, panel, button } = fixture(['a', 'b', 'a'], request)
    await open()
    await vi.waitFor(() => expect(button('通知')?.disabled).toBe(false))
    button('通知').click()
    await vi.waitFor(() => expect(panel().textContent).toContain('未发送'))
    button('通知').click()
    await vi.waitFor(() => expect(button('全部通知').disabled).toBe(false))
    button('全部通知').click()
    await vi.waitFor(() => expect(panel().textContent).toContain('暂无未通知的人'))
    expect(request.mock.calls.filter(([op]) => op !== 'list').map(([op, data]) => [op, data.userIds])).toEqual([
      ['notify', ['a']], ['notify', ['a']], ['notifyAll', ['b']],
    ])
    button('已通知').click()
    expect(panel().textContent).toContain('@a')
    expect(panel().textContent).not.toContain('@c')
  })
  it.each([null, { ...snapshot(), actorId: 'stale' }, { ...snapshot(), items: [{ userId: 'a', notified: true }, { userId: 'a', notified: false }] }])('无效或冲突的状态不启用通知 %#', async data => {
    const { open, button, panel, ed } = fixture(['a'], () => data)
    ed.compactHeader = false
    await open()
    await vi.waitFor(() => expect(panel().textContent).not.toContain('正在读取'))
    expect(button('全部通知').disabled).toBe(true)
    expect(button('通知')).toBeUndefined()
  })
  it.each(['conflict', 'deny', '403', 'revoked', 'stale'])('异常回执 %s 不解锁待确认的发送，也不继续使用旧授权', async mode => {
    const request = vi.fn((op, payload) => {
      if (op === 'list') return snapshot()
      if (mode === 'revoked' || mode === 'stale') return { ...snapshot(), status: 'rejected',
        canNotify: mode !== 'revoked', operationId: mode === 'stale' ? 'other' : payload.idempotencyKey }
      if (mode === 'deny') return { status: 'deny' }
      if (mode === '403') throw Object.assign(new Error(), { status: 403 })
      return { ...snapshot(), operationId: payload.idempotencyKey, items: [{ userId: 'a', notified: true }, ...snapshot().items] }
    })
    const { ed, open, button, panel } = fixture(['a', 'b'], request)
    await open()
    await vi.waitFor(() => expect(button('通知')?.disabled).toBe(false))
    button('通知').click()
    await vi.waitFor(() => expect(panel().textContent).not.toContain('正在发送'))
    if (mode === 'conflict') {
      ed._mentionsDialog.destroy()
      await open()
      await vi.waitFor(() => expect(button('通知')?.disabled).toBe(false))
      expect(panel().querySelector('[aria-label="通知@a"]')).toBeNull()
      expect(request.mock.calls.at(-1)[1].operationIds).toEqual([request.mock.calls[1][1].idempotencyKey])
    } else {
      expect(button('全部通知').disabled).toBe(true)
      expect(button('通知').disabled).toBe(true)
    }
  })
  it('029 文档应用检索、确认安装、移除，过期搜索不覆盖新结果', async () => {
    const { ed, button, panel } = fixture()
    ed.session.can = () => true
    let finish, installed = false
    const app = () => ({ appId: 'timer', name: '日程', provider: '测试', description: '提醒', installed })
    const api = {
      list: async () => [],
      search: vi.fn(async (_, query) => query === '旧' ? new Promise(resolve => { finish = resolve }) : [app()]),
      install: vi.fn(async () => { installed = true; return app() }),
      uninstall: vi.fn(async () => { installed = false }),
    }
    ed.session.setProvider('documentApp', api)
    expect(await runReferenceDocumentMenuAction(ed, 'applications')).toBe(true)
    const input = panel().querySelector('input')
    expect(input.placeholder).toBe('搜索应用名称')
    expect(document.activeElement).toBe(input)
    expect(panel().textContent).toContain('添加后，文档应用可根据权限对文档进行自动化操作')
    const search = text => { input.value = text; input.dispatchEvent(new Event('input')) }
    input.dispatchEvent(new Event('compositionstart')); search('jiu')
    expect(api.search).not.toHaveBeenCalled()
    input.value = '旧'; input.dispatchEvent(new Event('compositionend'))
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    search('日程')
    await vi.waitFor(() => expect(button('添加')).toBeTruthy())
    finish([]); await Promise.resolve()
    button('添加').click()
    expect(api.install).not.toHaveBeenCalled()
    button('确认添加').click()
    await vi.waitFor(() => expect(button('移除')).toBeTruthy())
    expect(api.install).toHaveBeenCalledWith('document', 'timer')
    button('移除').click(); button('确认移除').click()
    await vi.waitFor(() => expect(button('添加')).toBeTruthy())
    expect(api.uninstall).toHaveBeenCalledOnce()
    ed.session.setProvider('documentApp', null)
    expect(panel()).toBeNull()
  })
  it('029 无服务不造应用，未知安装不重发，撤权关闭', async () => {
    const { ed, button, panel } = fixture()
    const open = () => runReferenceDocumentMenuAction(ed, 'applications')
    expect(await open()).toBe(true)
    expect(panel().querySelector('input').disabled).toBe(true)
    expect(button('添加')).toBeUndefined()
    ed.session.can = () => true
    const api = { list: async () => [{ appId: 'x', name: '表单', installed: false }], install: vi.fn(async () => { throw Error() }) }
    ed.session.setProvider('documentApp', api)
    await open()
    await vi.waitFor(() => expect(button('添加')).toBeTruthy())
    button('添加').click(); button('确认添加').click()
    await vi.waitFor(() => expect(panel().textContent).toContain('待确认'))
    panel().dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
    await open()
    await vi.waitFor(() => expect(panel().textContent).toContain('表单'))
    expect(button('添加')?.disabled).not.toBe(false)
    expect(api.install).toHaveBeenCalledOnce()
    ed.session.can = () => false; ed.session.emit('capabilities')
    expect(panel()).toBeNull()
  })
  it('029 关闭后迟到的明确拒绝只解锁原操作，重开可重试', async () => {
    const { ed, panel, button } = fixture()
    ed.session.can = () => true
    let finish
    const api = createDocumentAppProvider({ request(op) {
      if (op === 'list') return [{ appId: 'form', name: '表单', installed: false }]
      return new Promise(resolve => { finish = resolve })
    } })
    ed.session.setProvider('documentApp', api)
    const open = () => runReferenceDocumentMenuAction(ed, 'applications')
    await open()
    await vi.waitFor(() => expect(button('添加')).toBeTruthy())
    button('添加').click(); button('确认添加').click()
    panel().dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
    finish({ status: 'rejected' })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(panel()).toBeNull()
    await open()
    await vi.waitFor(() => expect(button('添加')?.disabled).toBe(false))
  })
  it('029 标准应用服务明确拒绝后可重新确认，并使用新编号', async () => {
    const { ed, panel, button } = fixture()
    ed.session.can = () => true
    const keys = []
    const api = createDocumentAppProvider({ request(op, input) {
      if (op === 'list') return [{ appId: 'form', name: '表单', installed: false }]
      keys.push(input.idempotencyKey)
      return { status: 'rejected' }
    } })
    ed.session.setProvider('documentApp', api)
    await runReferenceDocumentMenuAction(ed, 'applications')
    await vi.waitFor(() => expect(button('添加')).toBeTruthy())
    for (let i = 0; i < 2; i++) {
      button('添加').click(); button('确认添加').click()
      await vi.waitFor(() => expect(panel().textContent).toContain('请重试'))
    }
    expect(new Set(keys).size).toBe(2)
  })
  it('029 普通页头同步宿主的段落作者开关和应用可用性', () => {
    const { ed } = fixture()
    ed.compactHeader = false; ed.topbarMoreSubmenu = 'more'
    ed.onDocumentAction = Object.assign(vi.fn(), { getMenuState: id => ({ checked: id === 'authors', available: id !== 'applications' }) })
    const rows = topbarMoreComputed.topbarMoreSubmenuItems.call(ed)
    expect(rows.find(row => row.id === 'show-author').checked).toBe(true)
    expect(rows.find(row => row.id === 'add-app').disabled).toBe(true)
  })
  it('074 异步段落作者忽略正文变更前发出的请求', async () => {
    const { ed } = fixture()
    const editor = ed.editor = new Editor({ extensions: createLarkDocExtensions(), content: '<p data-block-id="b12345678">原文</p>' })
    mounted.push(editor)
    ed.$el.append(editor.view.dom)
    const pending = Promise.withResolvers()
    const read = vi.fn(() => pending.promise)
    ed.onDocumentAction = Object.assign(vi.fn(), { supportedActions: [], documentMetadata: {
      documentId: 'document', actorId: 'actor', paragraphAuthors: read,
    } })
    const toggle = () => runReferenceDocumentMenuAction(ed, 'authors')
    const first = toggle()
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce())
    editor.commands.insertContent('改写')
    pending.resolve({ b12345678: '旧作者' })
    expect(await first).toBe(false)
    expect(editor.view.nodeDOM(0).dataset.paragraphAuthor).toBeUndefined()
    const id = editor.state.doc.firstChild.attrs.blockId
    read.mockResolvedValue({ [id]: '当前作者' })
    // 085 动态重装插件会让协同视图重建文档，使刚读到的署名立即失效。
    const register = vi.spyOn(editor, 'registerPlugin')
    expect(await toggle()).toBe(true)
    expect(editor.view.nodeDOM(0).dataset.paragraphAuthor).toBe('当前作者')
    expect(register).not.toHaveBeenCalled()
    editor.commands.insertContent('第二次修改')
    expect(editor.view.nodeDOM(0).dataset.paragraphAuthor).toBeUndefined()
    expect(ed.topbarMoreShowAuthor).toBe(false)
  })
  it('029 正文作者只使用当前文档已授权记录，开关不改正文', async () => {
    const { ed } = fixture()
    const editor = ed.editor = new Editor({ extensions: createLarkDocExtensions(), content: '<p data-block-id="b12345678">原文</p>' })
    mounted.push(editor)
    ed.$el.append(editor.view.dom)
    const para = editor.view.nodeDOM(0)
    const before = editor.getJSON()
    ed.onDocumentAction = Object.assign(vi.fn(), { supportedActions: [], documentMetadata: {
      documentId: 'document', actorId: 'actor', paragraphAuthors: { [editor.state.doc.firstChild.attrs.blockId]: '李明' },
    } })
    const toggle = () => runReferenceDocumentMenuAction(ed, 'authors')
    expect(await toggle()).toBe(true)
    expect(para.dataset.paragraphAuthor).toBe('李明')
    expect(para.textContent).toBe('原文')
    expect(editor.getJSON()).toEqual(before)
    expect(await toggle()).toBe(true)
    expect(para.dataset.paragraphAuthor).toBeUndefined()
    await toggle()
    ed.session.user = { id: 'other' }
    expect(para.dataset.paragraphAuthor).toBeUndefined()
  })
  it('未知结果跨重开不重发，撤权和服务替换使旧面板失效', async () => {
    const request = vi.fn(op => op === 'list' ? snapshot() : Promise.reject(new Error('timeout')))
    const { ed, panel, open, button } = fixture(['a'], request)
    await open()
    await vi.waitFor(() => expect(button('全部通知').disabled).toBe(false))
    button('全部通知').click(); button('全部通知').click()
    await vi.waitFor(() => expect(panel().textContent).toContain('结果待确认'))
    ed._mentionsDialog.destroy()
    await open()
    await vi.waitFor(() => expect(request.mock.calls.filter(([op]) => op === 'list')).toHaveLength(2))
    expect(button('全部通知').disabled).toBe(true)
    expect(request.mock.calls.filter(([op]) => op === 'notifyAll')).toHaveLength(1)
    ed.session.setProvider('mention', null)
    expect(panel()).toBeNull()
    await open()
    ed.session.can = () => false; ed.session.emit('capabilities')
    expect(panel()).toBeNull()
  })
})
function shareState(extra = {}) {
  return { shareEntryVisible: true, shareEntryLabel: '分享', shareCanManagePermission: true, sharePopoverOpen: true,
    sharePopoverStyle: { top: '52px', left: '16px' }, shareMembers: { status: 'ready', items: [{ principalId: 'actor', scopes: ['document.read'] }] },
    shareDirectory: { status: 'idle', items: [] }, shareInvitation: { status: 'idle' }, shareOrgName: '链接范围未配置',
    shareLinkPermLabel: '可阅读', shareLinkPermOptions: ['可阅读', '可编辑'], ...extra }
}
function overlays(handlers = {}) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 393 })
  const host = document.createElement('section'); host.className = 'lark-doc'; document.body.appendChild(host)
  const ui = createOverlays({ host, handlers }); mounted.push(ui); return ui
}
describe('032 飞书普通页头已存版本', () => {
  function menu(provider = createMemoryVersioningProvider({ author: 'owner' })) {
    const element = document.createElement('div')
    document.body.appendChild(element)
    const doc = new LarkDoc({ element, storage: 'none', documentId: 'desk', user: { id: 'owner' },
      themePreset: 'feishu', compactHeader: false, config: { layout: { compactHeader: false } },
      versioning: provider, content: '<p>源文档</p>' })
    mounted.push(doc)
    const host = doc._handle.nativeHost.host
    const entries = () => element.querySelector('[aria-label="更多-view-versions"]')
    const open = async () => {
      element.querySelector('.lark-doc-more-btn').click()
      await vi.waitFor(() => expect(element.querySelector('[data-topbar-more-id="view-versions"]')).toBeTruthy())
      const item = element.querySelector('[data-topbar-more-id="view-versions"]')
      if (!item.disabled) item.dispatchEvent(new MouseEvent('mouseenter'))
      return item
    }
    return { doc, host, provider, entries, open }
  }

  it('悬停只显示命名版本，进入指定快照后返回，源文档不变', async () => {
    const { doc, host, provider, entries, open } = menu()
    await doc.getSession().createVersion({ label: '准确版本' })
    const [target] = await provider.list({ documentId: 'desk' })
    doc.getEditor().commands.insertContent('新增')
    await doc.getSession().createVersion({ label: '后续版本' })
    await doc.getSession().createVersion({ purpose: 'auto', label: '自动快照' })
    const before = doc.getJSON()
    expect((await open()).disabled).toBe(false)
    await vi.waitFor(() => expect(entries()?.textContent).toContain('准确版本'))
    expect(entries().textContent).toContain('后续版本')
    expect(entries().textContent).not.toContain('自动快照')
    expect(entries().textContent).toContain('版本回收站')
    Array.from(entries().querySelectorAll('button')).find(node => node.textContent === '准确版本').click()
    await vi.waitFor(() => expect(host.versionPreviewPageId).toBe(target.id))
    await vi.waitFor(() => expect(host.versionPreviewPageLabel).toBe('准确版本'))
    host.exitVersionPreview()
    expect(doc.getJSON()).toEqual(before)
  })

  it.each(['empty', 'error', 'missing'])('无列表时不提供虚构版本 %s', async state => {
    const { provider, entries, open } = menu(state === 'missing' ? null : undefined)
    if (state === 'error') vi.spyOn(provider, 'list').mockRejectedValue(new Error('unavailable'))
    const item = await open()
    if (state === 'missing') { expect(item.disabled).toBe(true); return }
    await vi.waitFor(() => expect(entries()?.textContent).toContain(state === 'error' ? '已存版本加载失败' : '暂无已存版本'))
    expect(entries().textContent).not.toContain('/code')
    expect(entries().querySelector('button').disabled).toBe(true)
  })

  it('回收站等待期间关闭面板再打开历史记录，过期请求不能打开回收站', async () => {
    const { host, provider, entries, open } = menu()
    await open()
    await vi.waitFor(() => expect(entries()?.textContent).toContain('暂无已存版本'))
    const trash = Array.from(entries().querySelectorAll('button')).find(node => node.textContent === '版本回收站')
    expect(trash.disabled).toBe(false)
    let finish
    vi.spyOn(provider, 'list').mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const pending = host.onTopbarMoreSubmenuItem(host.topbarMoreSubmenuItems.find(item => item.id === 'version-trash'))
    expect(host.versionPanelOpen).toBe(true)
    host.closeVersionPanel()
    await host.openVersionPanel()
    finish([])
    await pending
    expect(host.versionPanelKind).toBe('history')
    expect(host.versionTrashOpen).toBe(false)
  })

  it('读取期间关闭后重开，不接受过期列表或旧身份动作', async () => {
    const { doc, host, provider, entries, open } = menu()
    let finish
    vi.spyOn(provider, 'list').mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
      .mockResolvedValue([{ id: 'fresh', kind: 'manual', label: '新版本' }])
    await open()
    await vi.waitFor(() => expect(entries()?.textContent).toContain('正在加载'))
    const trash = Array.from(entries().querySelectorAll('button')).find(node => node.textContent === '版本回收站')
    expect(trash.disabled).toBe(true)
    host.closeTopbarMore()
    await host.$nextTick()
    await open()
    await vi.waitFor(() => expect(entries()?.textContent).toContain('新版本'))
    finish([{ id: 'stale', kind: 'manual', label: '旧版本' }])
    await host.$nextTick()
    expect(entries().textContent).not.toContain('旧版本')
    const previous = host.topbarMoreSubmenuItems.find(item => item.value === 'fresh')
    expect(previous).toBeTruthy()
    doc.getSession().user = { id: 'other' }
    await host.onTopbarMoreSubmenuItem(previous)
    expect(host.versionPreviewPageId).toBeFalsy()
  })
})

describe('phone saved-version menu reads', () => {
  function nativeVersionMenu(provider = createMemoryVersioningProvider({ author: 'menu-version-owner' })) {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 393 })
    window.matchMedia = query => Object.assign(new EventTarget(), { media: query, matches: /max-width|pointer: coarse|hover: none/.test(query) })
    const element = document.createElement('div'); document.body.appendChild(element)
    const doc = new LarkDoc({ element, storage: 'none', documentId: 'menu-versions', user: { id: 'menu-version-owner' },
      versioning: provider, content: '<p data-block-id="menu-version-body">原正文</p>' }); mounted.push(doc)
    const host = doc._handle.nativeHost.host, more = element.querySelector('[aria-label="更多文档操作"]')
    const choose = async id => {
      if (!host.topbarMoreOpen) more.click()
      const item = await vi.waitFor(() => { const node = element.querySelector(`[data-topbar-more-id="${id}"]`); expect(node).not.toBeNull(); return node })
      item.click(); return item
    }
    return { doc, host, element, provider, more, choose }
  }
  it('lists the first automatic version before any history panel was opened', async () => {
    const { doc, host, element, provider, choose } = nativeVersionMenu(), before = doc.getJSON()
    await doc.getSession().createVersion({ purpose: 'auto', label: 'QA 模拟自动记录' })
    const saved = await provider.list({ documentId: 'menu-versions' })
    expect(saved).toHaveLength(1); expect(saved[0]).toMatchObject({ kind: 'auto', label: 'QA 模拟自动记录' })
    expect(host.versionPanelOpen).toBe(false); expect(host.versionList).toEqual([])
    const list = vi.spyOn(provider, 'list')
    await choose('saved-versions')
    await vi.waitFor(() => expect(element.querySelector('[aria-label="更多-saved-versions"]')?.textContent).toContain('QA 模拟自动记录'))
    expect(list).toHaveBeenCalledOnce()
    expect(doc.getJSON()).toEqual(before)
  })
  it.each(['empty', 'error'])('shows an honest %s saved-version submenu', async outcome => {
    const { element, provider, choose } = nativeVersionMenu()
    if (outcome === 'error') vi.spyOn(provider, 'list').mockRejectedValue(new Error('list unavailable'))
    await choose('saved-versions')
    const menu = await vi.waitFor(() => { const node = element.querySelector('[aria-label="更多-saved-versions"]'); expect(node).not.toBeNull(); return node })
    await vi.waitFor(() => expect(menu.textContent).toMatch(outcome === 'empty' ? /暂无已存版本/ : /加载|不可用|失败/))
    expect(menu.querySelector('button').disabled).toBe(true)
    expect(menu.textContent).not.toContain('/code 第 1 版')
  })
  it.each(['close', 'provider', 'actor'])('does not revive a saved-version submenu after a pending %s change', async action => {
    const { doc, host, element, provider, more, choose } = nativeVersionMenu()
    await doc.getSession().createVersion({ label: '旧请求版本' })
    const records = await provider.list({ documentId: 'menu-versions' })
    let finish
    vi.spyOn(provider, 'list').mockImplementation(() => new Promise(resolve => { finish = resolve }))
    await choose('saved-versions'); await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    expect(element.querySelector('[aria-label="更多-saved-versions"]')?.textContent).toMatch(/加载/)
    if (action === 'close') { more.click(); more.click() }
    else if (action === 'provider') doc.getSession().setProvider('versioning', createMemoryVersioningProvider({ author: 'menu-version-owner' }))
    else doc.getSession().user = { id: 'next-menu-owner' }
    finish(records); await vi.dynamicImportSettled(); await host.$nextTick()
    expect(element.querySelector('[aria-label="更多-saved-versions"]')).toBeNull()
    expect(element.textContent).not.toContain('旧请求版本')
  })
})
describe('phone export format picker', () => {
  it('routes declared shortcuts through the real native host and disables undeclared host actions', async () => {
    window.matchMedia = () => Object.assign(new EventTarget(), { matches: true })
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 393 })
    const action = vi.fn(async () => false); action.supportedActions = ['add-navigation', 'move']
    const element = document.createElement('div'); document.body.appendChild(element)
    const doc = new LarkDoc({ element, storage: 'none', documentId: 'shortcut-doc', user: { id: 'shortcut-actor' }, comments: createMemoryCommentsProvider(), content: '<p>原文</p>', onDocumentAction: action }); mounted.push(doc)
    const more = element.querySelector('[aria-label="更多文档操作"]')
    more.click()
    await vi.waitFor(() => expect(element.querySelector('[data-shortcut="add-navigation"]')).not.toBeNull())
    expect(element.querySelector('[data-shortcut="floating-window"]').disabled).toBe(true)
    element.querySelector('[data-shortcut="add-navigation"]').click()
    await vi.waitFor(() => expect(action).toHaveBeenCalledWith(expect.objectContaining({ action: 'add-navigation', actorId: 'shortcut-actor' })))
    more.click()
    await vi.waitFor(() => expect(element.querySelector('[data-shortcut="move"]')).toBeNull())
    more.click()
    await vi.waitFor(() => expect(element.querySelector('[data-shortcut="move"]')).not.toBeNull())
    expect(element.querySelector('[data-shortcut="move"]').disabled).toBe(false)
    element.querySelector('[data-shortcut="move"]').click()
    await vi.waitFor(() => expect(action).toHaveBeenCalledWith(expect.objectContaining({ action: 'move' })))
    expect(action).toHaveBeenCalledTimes(2)
    expect(doc.getJSON().content[0].content[0].text).toBe('原文')
  })
  it('keeps the More shortcut strip independently scrollable and routes only available actions', () => {
    window.matchMedia = () => ({ matches: true })
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 393 })
    const host = document.createElement('section'); host.className = 'lark-doc'; document.body.append(host)
    const openMembers = vi.fn(), topbarMoreItem = vi.fn(), ui = createTopBar({ host, overlayHost: host, handlers: { openMembers, topbarMoreItem } }); mounted.push(ui)
    const state = { topbarMoreOpen: true, referenceMobileMenu: true, membersEnabled: true,
      topbarMoreRows: [{ kind: 'item', item: { id: 'move', label: '移动到', enabled: true } }] }
    ui.update(state)
    const strip = host.querySelector('[aria-label="文档快捷操作"]')
    expect(strip).not.toBeNull()
    expect(strip.querySelectorAll('button')).toHaveLength(9)
    strip.scrollLeft = 200; ui.update(state)
    expect(host.querySelector('[aria-label="文档快捷操作"]')).toBe(strip); expect(strip.scrollLeft).toBe(200)
    strip.querySelector('[data-shortcut="share"]').click(); expect(openMembers).toHaveBeenCalledOnce()
    strip.querySelector('[data-shortcut="move"]').click(); expect(topbarMoreItem).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'move' }), expect.any(Event))
    expect(strip.querySelector('[data-shortcut="floating-window"]').disabled).toBe(true)
  })
  it('opens four formats, exposes unsupported image honestly and routes a supported choice without exporting', () => {
    const vm = { ...exportMixin.data(), ...exportMixin.methods, exportCanExport: true }
    vm.openExportFormatPicker()
    expect(vm.exportOpen).toBe(true); expect(vm.exportFormat).toBe('')
    const onChooseExportFormat = vi.fn(), ui = overlays({ onChooseExportFormat })
    ui.update({ exportOpen: true, exportFormatPicker: true, exportCanExport: true })
    const choices = [...ui.el.querySelectorAll('[data-export-format]')]
    expect(choices.map(x => x.textContent)).toEqual(['Word', 'PDF', '图片', 'Markdown'])
    expect(choices[2].disabled).toBe(true); expect(choices[2].title).toContain('未配置')
    choices[2].click(); expect(onChooseExportFormat).not.toHaveBeenCalled()
    choices[3].click(); expect(onChooseExportFormat).toHaveBeenCalledExactlyOnceWith('markdown')
    vm.openExportDialog('markdown'); expect(vm.exportFormat).toBe('markdown'); expect(vm.exportScope).toBe('textOnly')
    vm.exportCanExport = false; vm.closeExportDialog(); vm.openExportFormatPicker(); expect(vm.exportOpen).toBe(false)
  })
})

describe('selection share service disclosure', () => {
  async function nativeSelectionShare(options = {}) {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 393 })
    window.matchMedia = () => Object.assign(new EventTarget(), { matches: true })
    Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => ({ left: 0, right: 1, top: 0, bottom: 1, width: 1, height: 1 }) })
    const element = document.createElement('div'); document.body.appendChild(element)
    const doc = new LarkDoc({ element, storage: 'none', content: '<p>Chosen text</p>', ...options }); mounted.push(doc)
    const editor = doc.getEditor(), host = doc._handle.nativeHost.host
    editor.commands.setTextSelection({ from: 1, to: 7 })
    expect(host.openSelectionShareDialog()).toBe(true)
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-image-share-dialog.is-mobile')).not.toBeNull())
    await vi.waitFor(() => expect(host.imageShare.loading).toBe(false))
    return { doc, element, host }
  }

  it('discloses a missing sender before recipient search instead of presenting the default empty directory as a match failure', async () => {
    const { element, host } = await nativeSelectionShare()
    expect(typeof host.onSelectionShare).not.toBe('function')
    expect(host.buildOverlaysState().imageShareAvailable).toBe(false)
    const notice = element.querySelector('.lark-doc-image-share-service-notice')
    expect(notice?.isConnected).toBe(true); expect(notice.getAttribute('role')).toBe('status')
    expect(notice.textContent).toContain('尚未配置选区分享服务')
    expect(element.querySelector('.lark-doc-image-share-results').textContent).not.toContain('没有匹配结果')
    expect(element.querySelectorAll('[role="option"]')).toHaveLength(0)
    expect(element.querySelector('.lark-doc-image-share-create-group').disabled).toBe(true)
  })

  it('retains real empty searches and directory rows with a sender, and distinguishes permission denial from a missing service', async () => {
    const onSelectionShare = vi.fn(), { element, host } = await nativeSelectionShare({ onSelectionShare,
      mentionSource: [{ id: 'bob', kind: 'user', name: 'Bob' }] })
    await host.searchImageShareRecipients('nobody-matches')
    host.refreshOverlays()
    expect(host.buildOverlaysState().imageShareAvailable).toBe(true)
    expect(element.querySelector('.lark-doc-image-share-service-notice')).toBeNull()
    expect(element.querySelector('.lark-doc-image-share-results').textContent).toContain('没有匹配结果')
    await host.searchImageShareRecipients('Bob'); host.refreshOverlays()
    expect([...element.querySelectorAll('.lark-doc-image-share-result-name')].map(node => node.textContent)).toEqual(['Bob'])
    vi.spyOn(host.session, 'can').mockImplementation(capability => capability !== 'canExport')
    host.refreshOverlays()
    expect(host.buildOverlaysState().imageShareAvailable).toBe(false)
    expect(element.querySelector('.lark-doc-image-share-service-notice').textContent).toContain('当前权限不允许')
    expect(element.querySelector('.lark-doc-image-share-service-notice').textContent).not.toContain('未配置')
    expect(onSelectionShare).not.toHaveBeenCalled()
  })
})
describe('reference mobile menu placement delta', () => {
  const anchor = { left: 351, top: 10.5, right: 385, bottom: 52.5, width: 34, height: 42 }
  it('positions from the visual icon inside the real tap area and reserves the observed bottom gap', () => {
    expect(referenceTopbarMoreMenuStyle(anchor, { width: 186, height: 792 }, { width: 393, height: 852 })).toEqual({ left: 191, top: 49, maxHeight: 776 })
    const shifted = { ...anchor, left: 331, right: 365, top: 20.5, bottom: 62.5 }
    expect(referenceTopbarMoreMenuStyle(shifted, { width: 186, height: 792 }, { width: 393, height: 520 })).toEqual({ left: 171, top: 59, maxHeight: 434 })
  })
  it('keeps the scroll bounds on both viewport layouts after accounting for popup padding and border', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 393 })
    const height = window.innerHeight; Object.defineProperty(window, 'innerHeight', { configurable: true, value: 852 })
    const menu = document.createElement('div'), list = document.createElement('div'); list.className = 'lark-doc-topbar-more-list'; menu.appendChild(list); document.body.appendChild(menu)
    menu.style.padding = '4px'; menu.style.border = '1px solid'; menu.getBoundingClientRect = () => ({ width: 186, height: 792 })
    const owner = { topbarMoreOpen: true, _mobileEditorMedia: { matches: true }, $refs: { topbarMoreMenu: menu }, topbarMoreAnchor: anchor }
    try {
      topbarMoreMixin.methods.measureTopbarMore.call(owner)
      expect(owner.topbarMoreStyle).toEqual({ left: 191, top: 49, maxHeight: 776 })
      expect(list.style.padding).toBe('2px 0px'); expect(list.style.maxHeight).toBe('766px'); expect(list.style.boxSizing).toBe('border-box')
      owner._mobileEditorMedia.matches = false; topbarMoreMixin.methods.measureTopbarMore.call(owner)
      expect(owner.topbarMoreStyle).toEqual(topbarMoreMenuStyle(anchor, { width: 186, height: 792 }, { width: 393, height: 852 }))
      expect(list.style.padding).toBe(''); expect(list.style.maxHeight).toBe(`${Math.min(760, owner.topbarMoreStyle.maxHeight - 10)}px`)
    } finally { Object.defineProperty(window, 'innerHeight', { configurable: true, value: height }) }
  })
  it('reserves 80px of vertical space for the compact desktop menu including its border', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1536 })
    const originalHeight = window.innerHeight
    const menu = document.createElement('div'), list = document.createElement('div')
    menu.className = 'lark-doc-topbar-more is-compact-document-menu'
    menu.style.border = '1px solid'
    menu.getBoundingClientRect = () => ({ top: 59, width: list.style.maxHeight === '898px' ? 175 : 186, height: 715 })
    list.className = 'lark-doc-topbar-more-list'
    list.getBoundingClientRect = () => ({ top: 60 })
    menu.append(list); document.body.append(menu)
    const owner = { topbarMoreOpen: true, $refs: { topbarMoreMenu: menu }, topbarMoreAnchor: { right: 1463, top: 23, bottom: 55 } }
    try {
      for (const [viewport, outer, scroll, left] of [[782, 702, 700, 1277], [980, 900, 898, 1288], [720, 640, 638, 1277]]) {
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: viewport })
        topbarMoreMixin.methods.measureTopbarMore.call(owner)
        expect(owner.topbarMoreStyle.maxHeight).toBe(outer)
        expect(list.style.maxHeight).toBe(scroll + 'px')
        expect(owner.topbarMoreStyle.left).toBe(left)
      }
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 980 })
      Object.defineProperty(list, 'scrollHeight', { value: 1000 })
      owner.topbarMoreAnchor = { right: 1463, top: 950, bottom: 975 }
      topbarMoreMixin.methods.measureTopbarMore.call(owner)
      expect(owner.topbarMoreStyle).toMatchObject({ top: 46, maxHeight: 900 })
    } finally { Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalHeight }) }
  })
  it('reserves the mounted shortcut strip and gap so the final More rows stay within the phone menu', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 393 })
    const height = window.innerHeight; Object.defineProperty(window, 'innerHeight', { configurable: true, value: 852 })
    const menu = document.createElement('div'), shortcuts = document.createElement('div'), list = document.createElement('div')
    shortcuts.className = 'lark-doc-mobile-shortcuts'; list.className = 'lark-doc-topbar-more-list'; menu.append(shortcuts, list); document.body.appendChild(menu)
    menu.style.padding = '4px'; menu.style.border = '1px solid'
    menu.getBoundingClientRect = () => ({ left: 98, top: 49, width: 295, height: 776, bottom: 825 })
    shortcuts.getBoundingClientRect = () => ({ top: 54, height: 120, bottom: 174 })
    list.getBoundingClientRect = () => ({ top: 174, height: parseFloat(list.style.maxHeight) || 766 })
    Object.defineProperty(list, 'scrollHeight', { value: 915 })
    const owner = { topbarMoreOpen: true, _mobileEditorMedia: { matches: true }, $refs: { topbarMoreMenu: menu }, topbarMoreAnchor: anchor }
    try {
      topbarMoreMixin.methods.measureTopbarMore.call(owner)
      const available = parseFloat(list.style.maxHeight)
      expect(174 + available).toBeLessThanOrEqual(825 - 5)
      list.scrollTop = list.scrollHeight - available; list.dispatchEvent(new Event('scroll'))
      expect(174 + list.scrollHeight - list.scrollTop).toBeLessThanOrEqual(852)
      owner.topbarMoreOpen = false; list.style.maxHeight = '123px'
      topbarMoreMixin.methods.measureTopbarMore.call(owner); expect(list.style.maxHeight).toBe('123px')
    } finally { Object.defineProperty(window, 'innerHeight', { configurable: true, value: height }) }
  })
  it('uses the observed default mode title and retains configured custom labels', () => {
    const ed = editorHost(); ed.modeLabel = '编辑'; expect(referenceDocumentMenuItems(ed)[0].label).toBe('编辑模式')
    ed.modeLabel = '只读审阅'; expect(referenceDocumentMenuItems(ed)[0].label).toBe('只读审阅')
  })
  it('rounds the mobile share visual anchor after applying the viewport clamp', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 393 })
    const height = window.innerHeight; Object.defineProperty(window, 'innerHeight', { configurable: true, value: 852 })
    const owner = { sharePopoverAnchor: { right: 339, bottom: 47.5 } }
    try {
      expect(shareMixin.methods.sharePopoverStyle.call(owner)).toMatchObject({ left: '24px', top: '54px', right: '0px' })
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 320 })
      owner.sharePopoverAnchor.bottom = 310.5
      expect(parseFloat(shareMixin.methods.sharePopoverStyle.call(owner).top)).toBeLessThanOrEqual(60)
    } finally { Object.defineProperty(window, 'innerHeight', { configurable: true, value: height }) }
  })
})
describe('browser reference mobile document menus', () => {
  it('keeps the compact mobile import entry working independently of the desktop upload submenu', async () => {
    const ed = editorHost()
    ed.compactHeader = true
    ed.createMenuRows = [{ kind: 'item', id: 'import', label: '上传及导入', arrow: true, children: [{ id: 'upload-file' }] }]
    ed.larkDocConfig = { importExport: { enabled: true, importEnabled: true, exportEnabled: false } }
    expect(referenceDocumentMenuChildren(ed, 'create')[0]).toMatchObject({ enabled: true, arrow: false, children: undefined })
    await runReferenceDocumentMenuAction(ed, 'create', 'import')
    expect(ed.$emit).toHaveBeenCalledExactlyOnceWith('workspace-import')
    ed.larkDocConfig.importExport.importEnabled = false
    expect(referenceDocumentMenuChildren(ed, 'create')[0].enabled).toBe(false)
    expect(await runReferenceDocumentMenuAction(ed, 'create', 'import')).toBe(false)
    expect(ed.$emit).toHaveBeenCalledOnce()
  })

  it('keeps comment history available on desktop only', async () => {
    const ed = editorHost()
    ed._mobileEditorMedia.matches = false
    ed.commentCanViewHistory = () => true
    ed.openCommentHistory = vi.fn(() => true)
    expect(referenceDocumentMenuItems(ed).find(item => item.id === 'history-comments')?.enabled).toBe(true)
    ed._mobileEditorMedia = { matches: true }
    expect(referenceDocumentMenuItems(ed).some(item => item.id === 'history-comments')).toBe(false)
    expect(await runReferenceDocumentMenuAction(ed, 'history-comments')).toBe(false)
    expect(ed.openCommentHistory).not.toHaveBeenCalled()
  })
  it('keeps the pictured groups and exposes unsupported host operations as disabled', () => {
    const ed = editorHost(), items = referenceDocumentMenuItems(ed)
    expect(items.slice(0, 5).map(item => item.id)).toEqual(['mode', 'ai', 'notifications', 'workspace-search', 'create'])
    expect(items.slice(5, 19).map(item => item.id)).toEqual(['width', 'presentation', 'follow', 'search', 'shortcut', 'move', 'pin', 'favorite', 'template', 'duplicate', 'download', 'translate', 'print', 'saved-versions'])
    for (const id of ['ai', 'workspace-search', 'create', 'follow', 'move', 'template', 'translate']) {
      expect(items.find(item => item.id === id).enabled).toBe(false); expect(items.find(item => item.id === id).title).toContain('未配置')
    }
    expect(items.find(item => item.id === 'follow').kind).toBe('switch')
    expect(items.find(item => item.id === 'template').kind).toBe('switch')
    expect(referenceDocumentMenuChildren(ed, 'mode').map(item => item.value)).toEqual(['edit', 'read'])
  })
  it('runs the existing mode, find, width and permission handlers and never executes a disabled stale item', async () => {
    const ed = editorHost()
    expect(await runReferenceDocumentMenuAction(ed, 'mode', 'read')).toBe(true); expect(ed.setMode).toHaveBeenCalledExactlyOnceWith('read')
    expect(await runReferenceDocumentMenuAction(ed, 'search')).toBe(true); expect(ed.openSearch).toHaveBeenCalledExactlyOnceWith('replace')
    expect(await runReferenceDocumentMenuAction(ed, 'width', 'wide')).toBe(true); expect(ed.setWidthMode).toHaveBeenCalledExactlyOnceWith('wide')
    expect(await runReferenceDocumentMenuAction(ed, 'permission-settings')).toBe(true); expect(ed.openPermissionDialog).toHaveBeenCalledOnce()
    Object.assign(ed, topbarMoreMixin.methods, { topbarMoreOpen: true, $nextTick: fn => fn() })
    const enabled = referenceDocumentMenuItems(ed).find(item => item.id === 'mode')
    ed.session.can = () => false; await ed.onTopbarMoreItem(enabled)
    expect(ed.setMode).toHaveBeenCalledOnce()
  })
  it('uses the existing presentation controller rather than an unimplemented stage intent', async () => {
    const ed = editorHost(); ed.toggleSlides = vi.fn(() => true)
    const item = referenceDocumentMenuItems(ed).find(item => item.id === 'presentation')
    expect(item.kind).toBe('item'); expect(item.affordance).toBe('none')
    expect(await runReferenceDocumentMenuAction(ed, 'presentation')).toBe(true); expect(ed.toggleSlides).toHaveBeenCalledOnce()
  })
  it('uses the built-in information view while missing mentions and ownership UIs remain disabled', () => {
    const ed = editorHost()
    ed.session.getProvider = name => name === 'documentBusiness' ? { getState: () => ({ capabilities: { canTransferOwnership: true, canFollow: true } }), ownershipCandidates() {} } : null
    expect(referenceDocumentMenuItems(ed).find(item => item.id === 'information').enabled).toBe(true)
    for (const id of ['mentions', 'follow']) expect(referenceDocumentMenuItems(ed).find(item => item.id === id).enabled).toBe(false)
    expect(referenceDocumentMenuChildren(ed, 'permissions').find(item => item.id === 'transfer-ownership').enabled).toBe(false)
  })
  it('routes enabled desktop business, version, widget and translation actions', async () => {
    const ed = editorHost()
    ed.compactHeader = true
    ed.$el = document.body
    ed.larkDocConfig = { importExport: { importLabel: '导入', exportFormats: [] } }
    ed.versionCanSave = true
    ed.openSaveVersion = vi.fn(() => true)
    ed.documentWidgetItems = [{ id: 'widgets', value: 'discover', label: '更多小组件' }]
    ed.runDocumentWidget = vi.fn(() => true)
    ed.onDocumentAction = vi.fn(() => true)
    ed.onDocumentAction.supportedActions = ['translate', 'mentions']
    let snapshot = { status: 'active', revision: '4', isTemplate: true, capabilities: { canConvertTemplate: true } }
    const provider = {
      getState: () => snapshot,
      getPending: () => [],
      execute: vi.fn(async () => ({ kind: 'template', status: 'committed', revision: '5', isTemplate: false })),
      load: vi.fn(async () => (snapshot = { ...snapshot, revision: '5', isTemplate: false })),
    }
    ed.session.getProvider = name => name === 'documentBusiness' ? provider : null
    const items = referenceDocumentMenuItems(ed)
    const template = items.find(item => item.id === 'template')
    expect(template).toMatchObject({ enabled: true, checked: true, kind: 'switch' })
    expect(await runReferenceDocumentMenuAction(ed, 'template', template.preferenceIntent)).toBe(true)
    expect(provider.execute).toHaveBeenCalledExactlyOnceWith({ kind: 'template', expectedRevision: '4', value: false, operationId: expect.any(String) })
    expect(ed.onDocumentAction).not.toHaveBeenCalled()
    expect(items.find(item => item.id === 'translate')).toMatchObject({ enabled: true, kind: 'submenu' })
    const languages = referenceDocumentMenuChildren(ed, 'translate')
    expect(languages.map(({ value, label, enabled }) => [value, label, enabled])).toEqual([
      ['en', '英语', true], ['zh', '简体中文', true], ['zh-Hant', '繁体中文', true],
    ])
    // 本地翻译态（FR-617 24 语言）优先进入；宿主声明支持 translate 时补发通知。
    const translate = vi.fn(() => true)
    ed.openTranslationMode = translate
    for (const value of ['en', 'zh', 'zh-Hant', 'ja', 'km', 'invalid']) {
      expect(await runReferenceDocumentMenuAction(ed, 'translate', value)).toBe(true)
      expect(translate).toHaveBeenLastCalledWith(value)
      expect(ed.onDocumentAction).toHaveBeenLastCalledWith({ action: 'translate', type: value, documentId: 'document', actorId: 'actor' })
    }
    expect(await runReferenceDocumentMenuAction(ed, 'translate')).toBe(true)
    expect(translate).toHaveBeenLastCalledWith('en')
    translate.mockReturnValueOnce(false)
    expect(await runReferenceDocumentMenuAction(ed, 'translate', 'ja')).toBe(false)
    // 无本地翻译态时回落宿主通道，沿用旧 3 语言校验（根因见 tasks.md 实现注记）。
    delete ed.openTranslationMode
    ed.onDocumentAction.mockClear()
    for (const value of ['ja', 'ko', 'fr', 'de', 'es', 'invalid']) {
      expect(await runReferenceDocumentMenuAction(ed, 'translate', value)).toBe(false)
    }
    expect(ed.onDocumentAction).not.toHaveBeenCalled()
    for (const { value } of languages) {
      expect(await runReferenceDocumentMenuAction(ed, 'translate', value)).toBe(true)
      expect(ed.onDocumentAction).toHaveBeenLastCalledWith({ action: 'translate', type: value, documentId: 'document', actorId: 'actor' })
    }
    expect(await runReferenceDocumentMenuAction(ed, 'save-version')).toBe(true)
    expect(ed.openSaveVersion).toHaveBeenCalledOnce()
    expect(await runReferenceDocumentMenuAction(ed, 'widgets', 'discover')).toBe(true)
    expect(ed.runDocumentWidget).toHaveBeenCalledWith('discover', undefined, expect.any(Function))
  })
  it('keeps an offline AI endpoint disabled and never emits a document AI request', async () => {
    const ed = editorHost(); ed.aiProvider = { kind: 'endpoint', endpoint: 'https://external.example.test/ai' }; ed.larkDocConfig = { network: { mode: 'offline' } }
    expect(referenceDocumentMenuItems(ed).find(item => item.id === 'ai').enabled).toBe(false)
    expect(await runReferenceDocumentMenuAction(ed, 'ai')).toBe(false); expect(ed.$emit).not.toHaveBeenCalled()
  })
  it.each([null, false, {}, { enabled: false, endpoint: 'https://external.example.test/ai' }])('rejects missing or malformed AI providers without emitting a mock-capable request (%j)', async provider => {
    const ed = editorHost(); ed.aiProvider = provider
    expect(referenceDocumentMenuItems(ed).find(item => item.id === 'ai').enabled).toBe(false)
    expect(await runReferenceDocumentMenuAction(ed, 'ai')).toBe(false); expect(ed.$emit).not.toHaveBeenCalled()
  })
  it('rejects raw endpoint strings under offline policy before emitting an AI request', async () => {
    const ed = editorHost(); ed.aiProvider = 'https://external.example.test/ai'; ed.larkDocConfig = { network: { mode: 'offline' } }
    expect(referenceDocumentMenuItems(ed).find(item => item.id === 'ai').enabled).toBe(false)
    expect(await runReferenceDocumentMenuAction(ed, 'ai')).toBe(false); expect(ed.$emit).not.toHaveBeenCalled()
  })
  it('honors a declared host action and rejects its late receipt after authorization changes', async () => {
    const ed = editorHost(); let finish
    ed.onDocumentAction = vi.fn(() => new Promise(resolve => { finish = resolve })); ed.onDocumentAction.supportedActions = ['follow']
    const current = () => ed.session.can('canView')
    const pending = runReferenceDocumentMenuAction(ed, 'follow', undefined, undefined, current)
    expect(ed.onDocumentAction).toHaveBeenCalledExactlyOnceWith({ action: 'follow', documentId: 'document', actorId: 'actor' })
    ed.session.can = () => false; finish(true); expect(await pending).toBe(false)
  })
  it('blocks duplicate host writes and does not close a newer menu on a late receipt', async () => {
    const ed = editorHost(); let finish
    Object.assign(ed, topbarMoreMixin.methods, { topbarMoreOpen: true })
    ed.onDocumentAction = vi.fn(() => new Promise(resolve => { finish = resolve })); ed.onDocumentAction.supportedActions = ['follow']
    const pending = ed.runReferenceMoreAction('follow')
    expect(await ed.runReferenceMoreAction('follow')).toBe(false)
    await vi.waitFor(() => expect(ed.onDocumentAction).toHaveBeenCalledOnce())
    ed.closeTopbarMore(); ed.topbarMoreOpen = true
    finish(true); expect(await pending).toBe(false); expect(ed.topbarMoreOpen).toBe(true); expect(ed.topbarMoreBusy).toBe(false)
  })
  it('places the document share card below the header and clamps it to the viewport', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 393 })
    const style = shareMixin.methods.sharePopoverStyle.call({ sharePopoverAnchor: { right: 344, bottom: 48 } })
    expect(style).toMatchObject({ left: '24px', right: '0px', top: '54px', bottom: '' })
    const ui = overlays(); ui.update(shareState())
    const card = ui.el.querySelector('[aria-label="分享文档"]')
    expect(card.classList.contains('is-mobile-reference')).toBe(true)
    expect(card.querySelector('.lark-doc-share-popover-inner').hidden).toBe(false)
    expect(card.querySelector('.lark-doc-share-mobile').hidden).toBe(true)
    expect(card.textContent).toContain('邀请协作者'); expect(card.textContent).toContain('链接分享')
    expect(card.querySelector('.lark-doc-share-pwd-link').textContent).toBe('启用密码')
    expect(ui.el.querySelector('.lark-doc-share-mobile-mask')).toBeNull()
    expect(card.querySelector('[aria-label="链接权限"]').disabled).toBe(true)
    expect(card.textContent).toContain('链接范围与权限服务尚未配置')
    // 未配置时范围下拉只剩「未配置」一项且置灰（共享下拉原语不暴露原生 option，读触发文案）。
    expect(card.querySelector('.lark-doc-share-scope-select .lark-doc-select-label').textContent).toBe('未配置')
    expect(card.querySelector('.lark-doc-share-scope-select .lark-doc-select-trigger').disabled).toBe(true)
    // 飞书真实渠道行：用户口径只留后三枚（飞书会话 logo / 订阅号紫星连同功能一并去掉）
    expect([...card.querySelectorAll('.lark-doc-share-channel:disabled')].map(node => node.dataset.shareChannel)).toEqual(['secure'])
    expect([...card.querySelectorAll('.lark-doc-share-channel')].map(node => node.getAttribute('data-share-channel')))
      .toEqual(['wechat', 'qrcode', 'secure'])
  })
  it('keeps document link copying distinct from selection-recipient sharing', () => {
    const onCopyShareLink = vi.fn(), onSubmitImageShare = vi.fn(), ui = overlays({ onCopyShareLink, onSubmitImageShare })
    ui.update(shareState()); const copy = ui.el.querySelector('.lark-doc-share-copy-link')
    copy.click(); expect(onCopyShareLink).toHaveBeenCalledOnce(); expect(onSubmitImageShare).not.toHaveBeenCalled()
    ui.update(shareState({ sharePopoverOpen: false })); copy.click(); expect(onCopyShareLink).toHaveBeenCalledOnce()
  })
  it('dispatches each Feishu-style channel button through onShareChannel', () => {
    const onShareChannel = vi.fn(), onOpenCollaboratorAdd = vi.fn(), ui = overlays({ onShareChannel, onOpenCollaboratorAdd })
    ui.update(shareState({ shareLinkState: { cryptoReady: true }, shareLinkWritable: true }))
    for (const id of ['wechat', 'qrcode', 'secure']) {
      ui.el.querySelector(`[data-share-channel="${id}"]`).click()
      expect(onShareChannel).toHaveBeenCalledWith(id)
    }
    expect(onShareChannel).toHaveBeenCalledTimes(3)
    // 桌面分享搜索框右侧的「+」进入协作者选择。
    // `overlays()` 会把 innerWidth 钉在 393，桌面分支要在点击前改回来（isMobile 是点击时才求值）。
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
    ui.el.querySelector('[aria-label="添加协作者"]').click()
    expect(onOpenCollaboratorAdd).toHaveBeenCalledOnce()
  })
  it('routes QR and password channels through the existing guarded dialogs', async () => {
    const showQr = vi.fn(async () => true), openPasswordDialog = vi.fn(),
      openPermissionDialog = vi.fn(), toggleSecureLink = vi.fn()
    const ed = {
      shareCan: () => true, shareLinkWritable: true,
      shareLinkState: { enabled: true, cryptoReady: true },
      showShareQrCode: showQr, openPermissionDialog, openPasswordDialog, toggleSecureLink,
      handleSharePasswordSetting: shareMixin.methods.handleSharePasswordSetting,
    }
    const invoke = id => shareMixin.methods.shareViaChannel.call(ed, id)
    expect(await invoke('lark')).toBe(false)
    expect(await invoke('favorite')).toBe(false)
    expect(await invoke('wechat')).toBe(true); expect(showQr).toHaveBeenCalledWith('wechat')
    expect(await invoke('secure')).toBe(true)
    expect(ed.passwordSettingsOpen).toBe(true)
    expect(openPermissionDialog).not.toHaveBeenCalled()
    expect(openPasswordDialog).not.toHaveBeenCalled()
    expect(toggleSecureLink).not.toHaveBeenCalled()
    ed.shareLinkState = { enabled: false, cryptoReady: true }
    expect(await invoke('secure')).toBe(true); expect(toggleSecureLink).toHaveBeenCalledOnce()
  })
  it('retains the real invitation pending/query path behind the document share card', () => {
    const onQueryShareInvitation = vi.fn(), onSubmitShareInvitation = vi.fn(), ui = overlays({ onQueryShareInvitation, onSubmitShareInvitation })
    const state = shareState({ shareInvitation: { status: 'unknown', candidate: { principalId: 'recipient' }, role: 'read', operationId: 'original-operation' } })
    ui.update(state); ui.el.querySelector('[aria-label="添加协作者"]').click()
    const query = [...ui.el.querySelectorAll('button')].find(button => button.textContent === '查询原邀请操作')
    expect(query.hidden).toBe(false); query.click(); expect(onQueryShareInvitation).toHaveBeenCalledOnce()
    expect(onSubmitShareInvitation).not.toHaveBeenCalled()
  })
})
