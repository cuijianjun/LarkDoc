/**
 * 顶栏「更多」菜单（requirements/04 §4.2.1 项序 + §4.2 像素规格）。
 *
 * 只测**不碰 DOM** 的部分：清单结构、分隔线分组、子面板归属、定位纯函数、动作分发。
 * 面板 DOM 与像素交给 `scripts/verify-browser-*.js`，这里不掺和。
 *
 * 为什么要为「一张菜单清单」写这么多断言：这份清单是 22 项手抄自真机快照的，
 * 抄错一项（漏 `查看已存版本`、或多抄 5 项离屏菜单）在 UI 上**只会少/多一行**，
 * 没有任何报错 —— 只有在这里写成不变量才拦得住。
 */
import { describe, expect, it, vi } from 'vitest'
import { referenceDocumentMenuChildren, referenceDocumentMenuItems } from '../../src/components/lark-doc/editor/documentMenuView'
import { runReferenceDocumentMenuAction } from '../../src/components/lark-doc/editor/documentMenuActions'
import { ICONS } from '../../src/ui/icons'
import { TOPBAR_MENU_ICONS } from '../../src/ui/topBarMenus'
import toolbarUiMixin from '../../src/components/lark-doc/editor/toolbarUiMixin'
import topbarMoreMixin, { TOPBAR_MORE_CAPABILITY, TOPBAR_MORE_WIDTH_TIP, topbarMoreHasArrow, topbarMoreMenuStyle, topbarMoreSubmenuStyle } from '../../src/components/lark-doc/editor/topbarMoreMixin'
import { TOPBAR_MORE_DIVIDER_AFTER, TOPBAR_MORE_ITEMS, TOPBAR_MORE_PREVIEW_DIVIDER_AFTER, TOPBAR_MORE_PREVIEW_ITEMS, TOPBAR_MORE_READONLY_DISABLED, TOPBAR_MORE_SUBPANELS, TOPBAR_MORE_WIDTH_LINES, TOPBAR_MORE_WIDTH_PANEL, topbarMoreRows } from '../../src/components/lark-doc/editor/topbarMoreModel'

const ids = TOPBAR_MORE_ITEMS.map((item) => item.id)
const idAt = (id) => ids.indexOf(id)

describe('UI-02 compact desktop document menu', () => {
  const groups = [
    ['width', 'presentation'], ['follow', 'search'],
    ['shortcut', 'move', 'pin', 'favorite'], ['template', 'duplicate', 'import', 'download', 'translate'], ['print'],
    ['save-version'], ['permissions'], ['widgets', 'information', 'mentions', 'history', 'history-comments'], ['more', 'delete'],
  ]
  const desktop = extra => ({ compactHeader: true, $el: { ownerDocument: { defaultView: { innerWidth: 1536 } }, getAttribute: () => null },
    larkDocConfig: { limits: { maxLength: 0 }, importExport: { exportFormats: [] } }, maxLengthOptions: [{ value: 0, label: '不限' }],
    session: { can: () => true }, writable: () => true, featureEnabled: () => true, toolbarEnabled: () => true,
    versionProvider: {}, versionCanManageTrash: true, topbarNamedVersions: [], ...extra })

  it.each([false, true])('matches the full group order and keeps a single reachable trash entry (named=%s)', named => {
    const version = { id: 'named', label: '实际版本' }
    const ed = desktop({ topbarNamedVersions: named ? [version] : [] })
    const expected = groups.map(group => group[0] === 'save-version' && named ? [...group, 'saved-versions'] : group)
    const rows = topbarMoreMixin.computed.topbarMoreRows.call({ ...ed, topbarMoreItems: referenceDocumentMenuItems(ed) })
    expect(rows.map(row => row.kind === 'divider' ? '|' : row.item.id)).toEqual(expected.flatMap((group, index) =>
      index ? ['|', ...group] : group))
    const more = referenceDocumentMenuChildren(ed, 'more')
    expect(more.some(item => item.id === 'version-trash')).toBe(!named)
    expect(more.map(item => item.id)).toEqual(expect.arrayContaining(['page-settings', 'theme', 'length-limit']))
    if (named) expect(referenceDocumentMenuChildren(ed, 'saved-versions').map(item => item.id)).toEqual(['saved-versions', 'version-trash'])
  })
  it('scopes the separate menu list to the open epoch and keeps only active named records from the provider', async () => {
    let resolve
    const list = () => new Promise(done => { resolve = done })
    const history = [{ id: 'existing-history', kind: 'auto' }]
    const ed = desktop({ versionProvider: { list }, versionList: history, topbarSavedVersions: [],
      topbarMoreOpen: true, _referenceMoreEpoch: 1, versionOperationScope: () => 'current',
      versionOperationMatches: () => true, $nextTick: () => {} })
    const refresh = () => topbarMoreMixin.methods.refreshDesktopSavedVersionsMenu.call(ed)
    const first = refresh()
    ed._referenceMoreEpoch++
    resolve([{ id: 'old', kind: 'manual', label: '已离开菜单' }]); await first
    expect(ed.topbarSavedVersions).toEqual([])
    const second = refresh()
    resolve([{ id: 'auto', kind: 'auto', label: '自动' }, { id: 'unnamed', kind: 'manual', label: ' ' },
      { id: 'named', kind: 'manual', label: '实际版本' }]); await second
    expect(ed.topbarSavedVersions).toEqual([{ id: 'named', label: '实际版本' }])
    expect(ed.versionList).toBe(history)
  })

  it.each([['pin', 'pinned', 'canPin', '从“置顶”移除'], ['favorite', 'favorite', 'canFavorite', '取消收藏']])(
    'uses the current reader’s %s projection and confirms the result without a host handler',
    async (kind, field, capability, removalLabel) => {
      let snapshot = { status: 'active', preferenceRevision: '4', [field]: false, capabilities: { [capability]: true } }
      const port = {
        getState: () => snapshot, getPending: () => [],
        execute: vi.fn(async () => ({ status: 'committed', revision: '5', kind })),
        load: vi.fn(async () => (snapshot = { ...snapshot, preferenceRevision: '5', [field]: true })),
      }
      const owner = desktop({ session: { can: flag => flag === 'canView', getProvider: () => port }, showDocumentToast: vi.fn() })
      const row = () => referenceDocumentMenuItems(owner).find(item => item.id === kind)
      expect(row()).toMatchObject({ enabled: true, affordance: 'none', checked: false })
      expect(await runReferenceDocumentMenuAction(owner, kind, row().preferenceIntent)).toBe(true)
      expect(port.execute).toHaveBeenCalledWith({ kind, value: true, expectedRevision: '4', operationId: expect.any(String) })
      expect(port.load).toHaveBeenCalledOnce()
      expect(row()).toMatchObject({ checked: true, label: removalLabel })
      expect(owner.showDocumentToast).toHaveBeenCalledOnce()
      expect(owner.showDocumentToast).toHaveBeenCalledWith(kind === 'pin' ? '已置顶' : '已收藏')
    },
  )
  it('confirms pin removal with 已取消置顶', async () => {
    let snapshot = { status: 'active', preferenceRevision: '7', pinned: true, capabilities: { canPin: true } }
    const port = {
      getState: () => snapshot, getPending: () => [],
      execute: vi.fn(async () => ({ status: 'committed', revision: '8', kind: 'pin' })),
      load: vi.fn(async () => (snapshot = { ...snapshot, preferenceRevision: '8', pinned: false })),
    }
    const owner = desktop({ session: { can: flag => flag === 'canView', getProvider: () => port }, showDocumentToast: vi.fn() })
    const row = () => referenceDocumentMenuItems(owner).find(item => item.id === 'pin')
    expect(row()).toMatchObject({ enabled: true, checked: true, label: '从“置顶”移除' })
    expect(await runReferenceDocumentMenuAction(owner, 'pin', row().preferenceIntent)).toBe(true)
    expect(owner.showDocumentToast).toHaveBeenCalledExactlyOnceWith('已取消置顶')
  })
  it('queries the original unconfirmed preference and reloads after a stale revision without resubmitting', async () => {
    const state = { status: 'active', preferenceRevision: '6', pinned: true, favorite: false, capabilities: { canPin: true, canFavorite: true } }
    let pending = [{ operationId: 'original-pin', kind: 'pin' }]
    const port = { getState: () => state, getPending: () => pending,
      execute: vi.fn(async () => { throw Object.assign(new Error(), { code: 'PG_BUSINESS_CONFLICT' }) }),
      query: vi.fn(async () => { pending = []; return { status: 'committed', revision: '6', kind: 'pin' } }),
      load: vi.fn(async () => state) }
    const owner = desktop({ session: { can: () => true, getProvider: () => port }, showDocumentToast: vi.fn() })
    const row = id => referenceDocumentMenuItems(owner).find(item => item.id === id)
    expect(row('pin')).toMatchObject({ enabled: true, label: '查询上次置顶操作' })
    const originalIntent = row('pin').preferenceIntent
    expect(row('favorite').enabled).toBe(false)
    expect(await runReferenceDocumentMenuAction(owner, 'pin', originalIntent)).toBe(true)
    expect(port.query).toHaveBeenCalledWith('original-pin')
    expect(await runReferenceDocumentMenuAction(owner, 'pin', originalIntent)).toBe(false)
    expect(port.execute).not.toHaveBeenCalled()
    expect(await runReferenceDocumentMenuAction(owner, 'favorite', row('favorite').preferenceIntent)).toBe(false)
    expect(port.execute).toHaveBeenCalledOnce()
    expect(port.load).toHaveBeenCalledTimes(2)
    expect(owner.showDocumentToast).toHaveBeenLastCalledWith('个人偏好已更新，请核对后再操作。', 'info')
  })
  it('discards a preference button from an earlier account or document at the same revision', async () => {
    const state = { status: 'active', preferenceRevision: '0', pinned: false, capabilities: { canPin: true } }
    const port = { getState: () => state, getPending: () => [], execute: vi.fn() }
    const session = { documentId: 'a', user: { id: 'alice' }, can: () => true, getProvider: () => port }
    const owner = desktop({ session })
    const intent = referenceDocumentMenuItems(owner).find(item => item.id === 'pin').preferenceIntent
    session.user = { id: 'bob' }
    expect(await runReferenceDocumentMenuAction(owner, 'pin', intent)).toBe(false)
    session.user = { id: 'alice' }
    session.documentId = 'b'
    expect(await runReferenceDocumentMenuAction(owner, 'pin', intent)).toBe(false)
    expect(await runReferenceDocumentMenuAction(owner, 'pin')).toBe(false)
    expect(port.execute).not.toHaveBeenCalled()
  })
})

describe('document template creation recovery', () => {
  it('creates a template copy in the writable Java personal root', async () => {
    const state = { status: 'active', isTemplate: true, capabilities: { canDuplicate: true }, title: '模板',
      revision: '1', ownerId: 'alice', epoch: '1', contentRevision: '2' }
    const provider = {
      getPending: () => [], getState: () => state, load: vi.fn(async () => state),
      folders: vi.fn(async () => [
        { id: 'shared-root', kind: 'shared', canWrite: true, parentId: null },
        { id: 'private-root', kind: 'personal', canWrite: true, parentId: null },
      ]),
      execute: vi.fn(async action => ({ ...action, status: 'committed', newDocId: 'created' })),
      getDocumentUrl: () => 'https://example.test/lark-doc?docId=created',
    }
    const source = JSON.stringify(['source', 'alice', 1])
    const session = { documentId: 'source', user: { id: 'alice' }, _privateIdentityGeneration: 1,
      _authorizationGeneration: 2, getProvider: () => provider, can: () => true }
    const host = { session, topbarMoreBusy: false,
      $el: { ownerDocument: { defaultView: { location: new URL('https://example.test/lark-doc?docId=source') } } } }
    expect(await toolbarUiMixin.methods.useDocumentTemplate.call(host, { provider, source, authorization: 2, enabled: true })).toBe(true)
    expect(provider.execute).toHaveBeenCalledWith(expect.objectContaining({ kind: 'duplicate', folderId: 'private-root' }))
  })

  it('never turns a retired query intent into a new document', async () => {
    const provider = { getPending: () => [], load: vi.fn(), execute: vi.fn() }
    const session = { documentId: 'source', user: { id: 'alice' }, _privateIdentityGeneration: 1,
      _authorizationGeneration: 2, getProvider: () => provider, can: () => true }
    const source = JSON.stringify(['source', 'alice', 1])
    const host = { session, topbarMoreBusy: false }
    const intent = { provider, source, authorization: 2, enabled: true, retry: true, operationId: 'original' }
    expect(await toolbarUiMixin.methods.useDocumentTemplate.call(host, intent)).toBe(false)
    expect(provider.load).not.toHaveBeenCalled()
    expect(provider.execute).not.toHaveBeenCalled()
  })

  it('uses the restored template query without an in-memory toolbar operation', async () => {
    const operationId = 'restored-copy'
    const provider = {
      getPendingTemplate: () => operationId, getPending: () => [{ operationId, kind: 'duplicate' }],
      query: vi.fn(async () => ({ status: 'committed', operationId, kind: 'duplicate', newDocId: 'original-copy' })),
      execute: vi.fn(), executeTemplate: vi.fn(), getDocumentUrl: id => `https://example.test/lark-doc?docId=${id}`,
    }
    const session = { documentId: 'source', user: { id: 'alice' }, _privateIdentityGeneration: 1,
      _authorizationGeneration: 2, getProvider: () => provider, can: () => true }
    const source = JSON.stringify(['source', 'alice', 1])
    const host = { session, topbarMoreBusy: false,
      $el: { ownerDocument: { defaultView: { location: new URL('https://example.test/lark-doc?docId=source') } } } }
    const intent = { provider, source, authorization: 2, enabled: true, retry: true, operationId }
    expect(await toolbarUiMixin.methods.useDocumentTemplate.call(host, intent)).toBe(true)
    expect(provider.query).toHaveBeenCalledWith(operationId)
    expect(provider.execute).not.toHaveBeenCalled()
    expect(provider.executeTemplate).not.toHaveBeenCalled()
    expect(host._templateUse).toMatchObject({ newDocId: 'original-copy', url: 'https://example.test/lark-doc?docId=original-copy' })
  })

  it('resolves the same confirmed document under refreshed authorization', async () => {
    const provider = { getPending: () => [], getDocumentUrl: vi.fn(id => `https://example.test/lark-doc?docId=${id}`),
      load: vi.fn(), execute: vi.fn() }
    const session = { documentId: 'source', user: { id: 'alice' }, _privateIdentityGeneration: 1,
      _authorizationGeneration: 2, getProvider: () => provider, can: () => true }
    const source = JSON.stringify(['source', 'alice', 1])
    const host = { session, topbarMoreBusy: false, _templateUse: { provider, source, authorization: 1, newDocId: 'confirmed' },
      $el: { ownerDocument: { defaultView: { location: new URL('https://example.test/lark-doc?docId=source') } } } }
    const intent = { provider, source, authorization: 2, enabled: true, retryOpen: true, newDocId: 'confirmed' }
    expect(await toolbarUiMixin.methods.useDocumentTemplate.call(host, intent)).toBe(true)
    expect(provider.getDocumentUrl).toHaveBeenCalledWith('confirmed')
    expect(provider.load).not.toHaveBeenCalled()
    expect(provider.execute).not.toHaveBeenCalled()
    expect(host._templateUse).toMatchObject({ authorization: 2, newDocId: 'confirmed', url: 'https://example.test/lark-doc?docId=confirmed' })
  })
})

describe('phone document information routing', () => {
  function phoneOwner(extra = {}) {
    return { session: { can: () => true, getProvider: () => null }, featureEnabled: () => true, toolbarEnabled: () => true,
      writable: () => true, shareCan: () => true, modeOptions: [], ...extra }
  }
  it('keeps information and page settings reachable without a host, while enforcing canView', () => {
    const owner = phoneOwner()
    for (const id of ['information', 'page-settings']) expect(referenceDocumentMenuItems(owner).find(item => item.id === id)?.enabled).toBe(true)
    owner.session.can = () => false
    for (const id of ['information', 'page-settings']) expect(referenceDocumentMenuItems(owner).find(item => item.id === id)?.enabled).toBe(false)
  })
  it('opens the builtin read views and preserves an explicitly declared host handler', async () => {
    const calls = [], owner = phoneOwner({ openDocumentInformation: view => { calls.push(view); return true } })
    expect(await runReferenceDocumentMenuAction(owner, 'information')).toBe(true)
    expect(await runReferenceDocumentMenuAction(owner, 'page-settings')).toBe(true)
    expect(calls).toEqual(['information', 'page-settings'])
    const hostCalls = []
    owner.onDocumentAction = request => { hostCalls.push(request); return true }
    owner.onDocumentAction.supportedActions = ['information']
    expect(await runReferenceDocumentMenuAction(owner, 'information')).toBe(true)
    expect(hostCalls).toHaveLength(1)
    expect(hostCalls[0].action).toBe('information')
    expect(calls).toHaveLength(2)
  })
})

/**
 * 造一个能调 mixin 方法的假 `this`。
 *
 * `$nextTick` 同步执行，但**必须绑回 ctx**：Vue 调 `$nextTick(this.measureX)` 时靠
 * 实例把 `this` 带进去，裸函数引用在这里会丢接收者（ESM 严格模式下 `this` 是 undefined）。
 * 绑定后 `measure*` 读到空 `$refs` 走早退分支，等价「组件还没渲染完」。
 */
function mixinCtx(extra = {}) {
  const emitted = []
  const ctx = {
    // data() 的初值必须落进来：`topbarMoreOpen` / `topbarMoreSubmenu` 是这些方法的
    // 判据（未初始化时是 undefined，断言「点一下变 true」就会假绿）。
    ...topbarMoreMixin.data(),
    emitted,
    $emit: (name, payload) => { emitted.push({ name, payload }) },
    $refs: {},
    ...extra,
  }
  ctx.$nextTick = (fn) => (typeof fn === 'function' ? fn.call(ctx) : undefined)
  const methods = topbarMoreMixin.methods
  Object.keys(methods).forEach((key) => {
    if (typeof ctx[key] !== 'function') ctx[key] = methods[key]
  })
  return ctx
}

/** 把所有宿主能力记成 spy 的上下文 —— 用来断言「action 打到哪一个宿主方法」。 */
function hostCtx(extra = {}) {
  const calls = []
  const record = (name) => (...args) => { calls.push([name, ...args]) }
  const ctx = mixinCtx({
    toggleSlides: record('toggleSlides'),
    openSearch: record('openSearch'),
    setWidthMode: record('setWidthMode'),
    openExportDialog: record('openExportDialog'),
    openVersionPanel: record('openVersionPanel'),
    openCollaboratorManage: record('openCollaboratorManage'),
    openPermissionDialog: record('openPermissionDialog'),
    printDocument: record('printDocument'),
    ...extra,
  })
  ctx.calls = calls
  return ctx
}

describe('顶栏更多 · 清单结构（飞书 2× 截图逐行）', () => {
  it('一级菜单是 23 项，id 唯一，order 连续 1..23', () => {
    expect(TOPBAR_MORE_ITEMS).toHaveLength(23)
    expect(new Set(ids).size).toBe(23)
    TOPBAR_MORE_ITEMS.forEach((item, index) => {
      expect(item.order).toBe(index + 1)
    })
  })

  it('「另存为版本」与「查看已存版本」都在，且「打印 → 另存为版本 → 查看已存版本 → 文档权限」顺序固定', () => {
    expect(ids).toEqual(['width', 'slides', 'follow', 'find', 'shortcut', 'move', 'pin', 'favorite',
      'template', 'duplicate', 'download-as', 'translate', 'print', 'save-version', 'view-versions',
      'doc-permission', 'widgets', 'doc-info', 'mentioned', 'history', 'history-comments', 'more', 'delete'])
  })

  it('每项菜单图标都有 SVG', () => {
    const icons = { ...ICONS, ...TOPBAR_MENU_ICONS }
    for (const item of TOPBAR_MORE_ITEMS) {
      expect(item.icon).toMatch(/^menu-/)
      expect(icons[item.icon]).toContain('<svg')
    }
    expect(new Set(TOPBAR_MORE_ITEMS.map((item) => item.icon)).size).toBe(23)
  })

  it('「添加快捷方式到」右侧是 help 圆点（有文案、无箭头），其余项不带 help', () => {
    const helped = TOPBAR_MORE_ITEMS.filter((item) => item.help)
    expect(helped.map((item) => item.id)).toEqual(['shortcut'])
    expect(helped[0].help).toBe('添加后支持从不同位置展示并链接到原始内容')
    expect(helped[0].affordance).toBe('none')
    expect(Object.keys(ICONS)).toContain('menu-help')
  })

  it('§4.2 的 5 项离屏菜单（上传日志/联系客服/功能更新/帮助中心/快捷键）不在一级菜单里', () => {
    for (const banned of ['upload-log', 'contact', 'changelog', 'help', 'shortcuts']) {
      expect(ids).not.toContain(banned)
    }
    // 「添加快捷方式到」是正文里真有的项，别和上面那条一起被误删。
    expect(ids).toContain('shortcut')
  })

  it('首项「页宽设置」、末项「删除」——顺序由 order 守，不由数组位置守', () => {
    expect(TOPBAR_MORE_ITEMS[0].id).toBe('width')
    expect(TOPBAR_MORE_ITEMS[22].id).toBe('delete')
  })

  it('分隔线 9 条：位置照截图（「页宽设置」与「演示模式」之间无线，「打印」前后各一条）', () => {
    expect(TOPBAR_MORE_DIVIDER_AFTER).toEqual(['slides', 'find', 'favorite', 'translate', 'print',
      'view-versions', 'doc-permission', 'widgets', 'history-comments'])
    for (const id of TOPBAR_MORE_DIVIDER_AFTER) expect(ids).toContain(id)
    // 单列「打印」组只有一项，所以相邻分隔线允许只差 1 —— 这里守的是「严格递增、
    // 无重复」，也就是不会出现两条线连在一起（连在一起会画出双线）。
    const positions = TOPBAR_MORE_DIVIDER_AFTER.map(idAt)
    positions.forEach((pos, i) => {
      if (i > 0) expect(pos).toBeGreaterThan(positions[i - 1])
    })
  })

  it('不在末项后画线 —— 末项「删除」就是危险区组的收尾，再画一条会拖出空尾', () => {
    expect(TOPBAR_MORE_DIVIDER_AFTER).not.toContain('delete')
    expect(TOPBAR_MORE_DIVIDER_AFTER).not.toContain('')
  })
})

describe('顶栏更多 · 子菜单归属（kind 与子面板必须一一对应）', () => {
  it('6 个 kind=submenu 的项：5 个走静态 SUBPANELS，1 个（文档小组件）走动态列表', () => {
    const submenus = TOPBAR_MORE_ITEMS.filter((item) => item.kind === 'submenu').map((item) => item.id)
    // 「文档小组件」的子面板来自 documentWidgetItems（已装小组件 + 更多/管理两个入口），不在静态表里。
    expect(submenus.sort()).toEqual([...Object.keys(TOPBAR_MORE_SUBPANELS), 'widgets'].sort())
    for (const id of Object.keys(TOPBAR_MORE_SUBPANELS)) expect(TOPBAR_MORE_SUBPANELS[id].length).toBeGreaterThan(0)
  })

  it('「翻译为英语」是 route（有箭头无面板、点击即执行），不能被当成 submenu', () => {
    const item = TOPBAR_MORE_ITEMS[idAt('translate')]
    expect(item.kind).toBe('route')
    expect(item.affordance).toBe('arrow')
    expect(TOPBAR_MORE_SUBPANELS.translate).toBeUndefined()
  })

  it('带箭头的项 = 6 个 submenu + 1 个 route，共 7 个；开关项与 help 项都不带箭头', () => {
    const arrows = TOPBAR_MORE_ITEMS.filter((item) => topbarMoreHasArrow(item)).map((item) => item.id)
    expect(arrows).toEqual(['width', 'download-as', 'translate', 'view-versions', 'doc-permission', 'widgets', 'more'])
    expect(arrows).not.toContain('follow')
    expect(arrows).not.toContain('template')
    expect(arrows).not.toContain('shortcut')
  })

  it('右侧是开关的项恰好 2 个：关注文档更新 / 转换为模板', () => {
    const switches = TOPBAR_MORE_ITEMS.filter((item) => item.kind === 'switch').map((item) => item.id)
    expect(switches).toEqual(['follow', 'template'])
  })

  it('子面板项 id 在各自面板内唯一（模板用 id 做 key，撞了会渲染错行）', () => {
    Object.keys(TOPBAR_MORE_SUBPANELS).forEach((key) => {
      const list = TOPBAR_MORE_SUBPANELS[key].map((entry) => entry.id)
      expect(new Set(list).size).toBe(list.length)
    })
  })

  it('页宽三档映射内核 widthMode：standard / wide / full', () => {
    expect(TOPBAR_MORE_SUBPANELS.width.map((entry) => entry.id)).toEqual(['standard', 'wide', 'full'])
  })

  it('页宽三档带线形预览的几何（2026-11-23 Playwright 实测的 20/28/38 与末线缩进）', () => {
    expect(TOPBAR_MORE_WIDTH_TIP).toBe('为当前窗口选择合适页宽')
    expect(TOPBAR_MORE_SUBPANELS.width.map((entry) => entry.lines)).toEqual([
      [20, 20, 20, 16], [28, 28, 28, 22], [38, 38, 38, 26],
    ])
    // 末线比前三条短，`末线宽 + tailInset` 必须**恰好等于**前三条的宽度 ——
    // 否则居中后左缘对不齐首线（飞书是靠末线的 margin-right 补回去的）。
    TOPBAR_MORE_SUBPANELS.width.forEach((entry) => {
      const lines = entry.lines
      expect(lines).toHaveLength(4)
      expect(lines[3] + entry.tailInset).toBe(lines[0])
    })
    // 全宽卡多一层左右各 4 的内衬；默认/较宽没有。
    expect(TOPBAR_MORE_SUBPANELS.width.map((entry) => entry.iconPad)).toEqual([0, 0, 4])
  })

  it('页宽浮层的外框 242×136 与卡片布局自洽（改动任一常量都要能对上）', () => {
    expect(TOPBAR_MORE_WIDTH_PANEL).toEqual({ width: 242, height: 136 })
    // 宽：卡片 56×3 + 间距 16×2 = 200 内容，加左右各 20 内衬 + 各 1 描边。
    expect(56 * 3 + 16 * 2 + 20 * 2 + 2).toBe(TOPBAR_MORE_WIDTH_PANEL.width)
    // 高：上内衬 16 + 提示行 20 + 间距 12 + 卡片 66 + 下内衬 20 + 上下各 1 描边。
    expect(16 + 20 + 12 + 66 + 20 + 2).toBe(TOPBAR_MORE_WIDTH_PANEL.height)
  })

  it('权限面板含一条 divider 行，且它不参与动作分发', () => {
    const divider = TOPBAR_MORE_SUBPANELS['doc-permission'].filter((entry) => entry.kind === 'divider')
    expect(divider).toHaveLength(1)
    expect(divider[0].action).toBeUndefined()
  })
})

describe('顶栏更多 · 启用态表', () => {
  it('只读置灰项与 capability 项的 id 都在清单里（拼错不会被 JS 报错）', () => {
    for (const id of TOPBAR_MORE_READONLY_DISABLED) expect(ids).toContain(id)
    for (const id of Object.keys(TOPBAR_MORE_CAPABILITY)) expect(ids).toContain(id)
  })

  it('「更多」子面板里的三个 switch 项被认出来（引用列表走显示确认闭环）', () => {
    const switches = TOPBAR_MORE_SUBPANELS.more.filter((entry) => entry.kind === 'switch')
    expect(switches.map((entry) => entry.id)).toEqual(['references', 'show-author', 'offline'])
  })
})

describe('顶栏更多 · 定位纯函数', () => {
  it('一级菜单：右缘对齐锚点右缘、下方 4px', () => {
    const anchor = { left: 1235, top: 40, right: 1251, bottom: 56 }
    const style = topbarMoreMenuStyle(anchor, { width: 175, height: 620 }, { width: 1440, height: 900 })
    expect(style.left).toBe(1251 - 175)
    expect(style.top).toBe(60)
  })

  it('右侧放不下时向左夹 8px（不溢出视口）', () => {
    const anchor = { left: 1420, top: 40, right: 1440, bottom: 56 }
    const style = topbarMoreMenuStyle(anchor, { width: 175, height: 620 }, { width: 1440, height: 900 })
    expect(style.left).toBe(1440 - 175 - 8)
  })

  it('下方放不下且上方放得下 → 翻到上方（仍留 4px 间隙）', () => {
    const anchor = { left: 100, top: 700, right: 120, bottom: 720 }
    const style = topbarMoreMenuStyle(anchor, { width: 175, height: 200 }, { width: 1440, height: 800 })
    expect(style.top).toBe(700 - 200 - 4)
  })

  it('上下都放不下时在较宽裕一侧限制高度，给列表留滚动空间', () => {
    const anchor = { left: 100, top: 100, right: 120, bottom: 120 }
    const style = topbarMoreMenuStyle(anchor, { width: 175, height: 700 }, { width: 1440, height: 800 })
    expect(style.top).toBe(124)
    expect(style.maxHeight).toBe(668)
  })

  it('缺锚点 / 缺尺寸时返回原点，不抛', () => {
    expect(topbarMoreMenuStyle(null, { width: 175, height: 620 }, { width: 1440, height: 900 })).toEqual({ left: 0, top: 0 })
    expect(topbarMoreMenuStyle({ right: 100, bottom: 10 }, null, { width: 1440, height: 900 })).toEqual({ left: 0, top: 0 })
  })

  it('子面板：零间隙贴靠主菜单右缘（§4.2 ④-4，不是 +4）', () => {
    const style = topbarMoreSubmenuStyle(
      { left: 1073, top: 60, right: 1248 },
      { top: 200, height: 32 },
      { width: 120, height: 108 },
      { width: 1440, height: 900 },
    )
    expect(style.left).toBe(1248)
    expect(style.top).toBe(198)
  })

  it('子面板右侧溢出时翻到主菜单左侧', () => {
    const style = topbarMoreSubmenuStyle(
      { left: 1300, top: 60, right: 1440 },
      { top: 200, height: 32 },
      { width: 198, height: 142 },
      { width: 1440, height: 900 },
    )
    expect(style.left).toBe(1300 - 198)
  })

  it('子面板贴底时被上提，且永不越过视口顶部 8px', () => {
    const style = topbarMoreSubmenuStyle(
      { left: 100, top: 60, right: 220 },
      { top: 880, height: 32 },
      { width: 120, height: 108 },
      { width: 1440, height: 900 },
    )
    expect(style.top + 108).toBeLessThanOrEqual(900 - 8)
    expect(style.top).toBeGreaterThanOrEqual(8)
  })

  // 页宽浮层是个例外：飞书实测父菜单右缘 1175、视口 1440、浮层 242 **明明放得下**，
  // 它仍然给 `data-popper-placement="left-start"` —— 所以是「无条件贴左」，
  // 不能沿用「右侧放不下才翻左」的通用判断。
  it('页宽浮层 left-start：无条件贴父菜单左侧，且右缘压住左缘 1px', () => {
    const style = topbarMoreSubmenuStyle(
      { left: 1000, top: 49, right: 1175 },
      { top: 57, height: 30.38 },
      { width: 242, height: 136 },
      { width: 1440, height: 900 },
      'left-start',
    )
    expect(style.left).toBe(1000 - 242 + 1)
    // 纵向对齐被 hover 那一行的**顶边**，没有通用的 -2。
    expect(style.top).toBe(57)
  })

  it('页宽浮层左侧不足时改贴右侧，保留两边可操作区域', () => {
    const style = topbarMoreSubmenuStyle(
      { left: 100, top: 49, right: 260 },
      { top: 120, height: 30 },
      { width: 242, height: 136 },
      { width: 1440, height: 900 },
      'left-start',
    )
    expect(style.left).toBe(260)
  })

  it('二级菜单两侧都放不下时仍保留视口边距', () => {
    const style = topbarMoreSubmenuStyle({ left: 90, right: 270 }, { top: 75 }, { width: 240, height: 212 }, { width: 360, height: 240 })
    expect(style.left).toBeGreaterThanOrEqual(8)
    expect(style.left + 240).toBeLessThanOrEqual(352)
    expect(style.top + 212).toBeLessThanOrEqual(232)
  })

  it('页宽浮层 left-start 贴底时同样被上提并夹住 8px', () => {
    const style = topbarMoreSubmenuStyle(
      { left: 1000, top: 49, right: 1175 },
      { top: 880, height: 30 },
      { width: 242, height: 136 },
      { width: 1440, height: 900 },
      'left-start',
    )
    expect(style.top + 136).toBeLessThanOrEqual(900 - 8)
    expect(style.top).toBeGreaterThanOrEqual(8)
  })
})

describe('顶栏更多 · 渲染行', () => {
  it('行数 = 23 项 + 9 条分隔线，且分隔线紧跟在被标记的项之后', () => {
    const rows = topbarMoreRows()
    expect(rows).toHaveLength(32)
    expect(rows[0]).toEqual({ kind: 'item', item: TOPBAR_MORE_ITEMS[0] })
    expect(rows[1].kind).toBe('item')
    // slides 之后是第一条分隔线。
    expect(rows[2]).toEqual({ kind: 'divider', id: 'divider-slides' })
  })

  it('分隔线不占 order（项序断言不受插入影响）', () => {
    const orders = topbarMoreRows()
      .filter((row) => row.kind === 'item')
      .map((row) => row.item.order)
    expect(orders).toEqual(Array.from({ length: 23 }, (_, i) => i + 1))
  })

  it('分隔线 id 互不相同（模板拿它当 key）', () => {
    const dividers = topbarMoreRows().filter((row) => row.kind === 'divider').map((row) => row.id)
    expect(new Set(dividers).size).toBe(dividers.length)
  })
})

describe('顶栏更多 · 开关与子面板交互', () => {
  it('同一按钮二次点击即收起（与分享 popover 同口径）', () => {
    const ctx = mixinCtx({ topbarMoreOpen: false })
    const event = { currentTarget: { getBoundingClientRect: () => ({ left: 1, top: 2, right: 3, bottom: 4 }) } }
    ctx.toggleTopbarMore(event)
    expect(ctx.topbarMoreOpen).toBe(true)
    ctx.toggleTopbarMore(event)
    expect(ctx.topbarMoreOpen).toBe(false)
    expect(ctx.topbarMoreSubmenu).toBe('')
  })

  it('拿不到触发按钮 rect 时不打开（宁可不弹，也不弹到 0,0）', () => {
    const ctx = mixinCtx()
    ctx.toggleTopbarMore({})
    ctx.toggleTopbarMore(null)
    expect(ctx.topbarMoreOpen).toBe(false)
  })

  it('submenu 项点击切换子面板，再点同一个收起；普通项立即执行', () => {
    const ctx = hostCtx()
    ctx.topbarMoreOpen = true
    ctx.onTopbarMoreItem(TOPBAR_MORE_ITEMS[idAt('download-as')])
    expect(ctx.topbarMoreSubmenu).toBe('download-as')
    ctx.onTopbarMoreItem(TOPBAR_MORE_ITEMS[idAt('download-as')])
    expect(ctx.topbarMoreSubmenu).toBe('')
    ctx.onTopbarMoreItem(TOPBAR_MORE_ITEMS[idAt('print')])
    expect(ctx.calls).toContainEqual(['printDocument'])
  })

  it('禁用项（enabled=false）点了什么都不做 —— 不执行也不抛事件', () => {
    const ctx = hostCtx()
    ctx.onTopbarMoreItem({ id: 'print', label: '打印', kind: 'item', enabled: false, action: 'print' })
    ctx.onTopbarMoreItem(null)
    expect(ctx.calls).toEqual([])
    expect(ctx.emitted).toEqual([])
  })

  it('hover 只对 submenu 生效，且不会重复展开同一个', () => {
    const ctx = mixinCtx()
    ctx.hoverTopbarMoreItem(TOPBAR_MORE_ITEMS[idAt('print')])
    expect(ctx.topbarMoreSubmenu).toBe('')
    ctx.hoverTopbarMoreItem(TOPBAR_MORE_ITEMS[idAt('more')])
    ctx.hoverTopbarMoreItem(TOPBAR_MORE_ITEMS[idAt('more')])
    expect(ctx.topbarMoreSubmenu).toBe('more')
  })

  it('switch 项只翻本地态并抛事件，菜单保持打开（与飞书 Switch 同行为）', () => {
    const ctx = mixinCtx({ topbarMoreOpen: true })
    ctx.onTopbarMoreSubmenuItem({ id: 'show-author', kind: 'switch', action: 'more.show-author' })
    expect(ctx.topbarMoreShowAuthor).toBe(true)
    expect(ctx.topbarMoreOpen).toBe(true)
    expect(ctx.emitted).toEqual([{ name: 'topbar-more', payload: { action: 'more.show-author', on: true } }])
    ctx.onTopbarMoreSubmenuItem({ id: 'offline', kind: 'switch', action: 'more.offline' })
    expect(ctx.topbarMoreOffline).toBe(true)
    expect(ctx.topbarMoreShowAuthor).toBe(true)
  })
})

describe('顶栏更多 · action 分发（哪些真接了线，一眼数得清）', () => {
  it('逐个打到对应宿主方法，且先关菜单', () => {
    const cases = [
      ['slides', ['toggleSlides']],
      ['find', ['openSearch', 'replace']],
      ['width.full', ['setWidthMode', 'full']],
      ['width.standard', ['setWidthMode', 'standard']],
      ['width.wide', ['setWidthMode', 'wide']],
      ['export.pdf', ['openExportDialog', 'pdf']],
      ['export.word', ['openExportDialog', 'word']],
      ['export.markdown', ['openExportDialog', 'markdown']],
      ['version.open', ['openVersionPanel']],
      ['permission.settings', ['openPermissionDialog']],
      ['print', ['printDocument']],
    ]
    for (const [action, expected] of cases) {
      const ctx = hostCtx({ topbarMoreOpen: true })
      ctx.runTopbarMoreAction(action, { id: action })
      expect(ctx.calls).toContainEqual(expected)
      expect(ctx.topbarMoreOpen).toBe(false)
    }
  })

  it('已存版本的查找入口打开只读查找页签', () => {
    const ctx = hostCtx({ topbarMoreOpen: true, versionPreviewPageId: 'v3' })
    ctx.runTopbarMoreAction('find', {})
    expect(ctx.calls).toContainEqual(['openSearch', 'find'])
    expect(ctx.topbarMoreOpen).toBe(false)
  })

  it('permission.manage 直接打开协作者管理，且兼容未实现入口的宿主', () => {
    const ctx = hostCtx({ topbarMoreOpen: true })
    ctx.runTopbarMoreAction('permission.manage', {})
    expect(ctx.calls).toContainEqual(['openCollaboratorManage'])

    const bare = mixinCtx({ topbarMoreOpen: true })
    bare.runTopbarMoreAction('permission.manage', {})
    expect(bare.topbarMoreOpen).toBe(false)
  })

  it('未接线的能力一律抛给宿主并收起（无数据时静默失败，不弹空框）', () => {
    const ctx = hostCtx({ topbarMoreOpen: true })
    ctx.runTopbarMoreAction('history', { id: 'history' })
    expect(ctx.calls).toEqual([])
    expect(ctx.emitted).toEqual([{ name: 'topbar-more', payload: { action: 'history', item: { id: 'history' } } }])
    expect(ctx.topbarMoreOpen).toBe(false)
  })

  it('打印走浏览器原生能力，不抛给宿主', () => {
    const ctx = hostCtx({ topbarMoreOpen: true, printDocument: () => { ctx.printed = true } })
    ctx.runTopbarMoreAction('print', {})
    expect(ctx.printed).toBe(true)
    expect(ctx.emitted).toEqual([])
  })
})

describe('顶栏更多 · 版本预览态是一张 9 项独立名单（2026-11-23 真身实测）', () => {
  /**
   * 不是「编辑态 23 项的子集」：预览态少 16 项、多一项 `重命名`，`查找和替换` 也只叫 `查找`。
   * 这里把差异写成断言，免得以后有人「顺手」用过滤把两张表合并回一张。
   */
  const previewIds = () => TOPBAR_MORE_PREVIEW_ITEMS.map((item) => item.id)

  it('9 项、顺序与真身逐行一致', () => {
    expect(previewIds()).toEqual(['width', 'slides', 'find', 'show-author', 'download-as', 'translate', 'print', 'rename', 'delete'])
    expect(new Set(previewIds()).size).toBe(9)
    TOPBAR_MORE_PREVIEW_ITEMS.forEach((item, index) => expect(item.order).toBe(index + 1))
  })

  it('只有两条分隔线：在段落前显示作者之后、重命名之后（实测 y195 / y338）', () => {
    expect(TOPBAR_MORE_PREVIEW_DIVIDER_AFTER).toEqual(['show-author', 'rename'])
    const rows = topbarMoreRows(TOPBAR_MORE_PREVIEW_ITEMS, TOPBAR_MORE_PREVIEW_DIVIDER_AFTER)
    expect(rows.filter((row) => row.kind === 'divider').map((row) => row.id)).toEqual(['divider-show-author', 'divider-rename'])
  })

  it('差异清单：多 重命名、少 16 项、查找换了文案', () => {
    const preview = new Set(previewIds())
    const edit = new Set(ids)
    expect([...preview].filter((id) => !edit.has(id))).toEqual(['show-author', 'rename'])
    expect([...edit].filter((id) => !preview.has(id))).toEqual(['follow', 'shortcut', 'move', 'pin', 'favorite', 'template',
      'duplicate', 'save-version', 'view-versions', 'doc-permission', 'widgets', 'doc-info', 'mentioned', 'history',
      'history-comments', 'more'])
    expect(TOPBAR_MORE_PREVIEW_ITEMS.find((item) => item.id === 'find').label).toBe('查找')
  })

  it('图标：重命名用新增的 menu-rename；在段落前显示作者没有图标；其余与编辑态同源', () => {
    expect(TOPBAR_MENU_ICONS['menu-rename']).toContain('<svg')
    expect(TOPBAR_MORE_PREVIEW_ITEMS.find((item) => item.id === 'show-author').icon).toBeUndefined()
    for (const item of TOPBAR_MORE_PREVIEW_ITEMS) {
      const source = TOPBAR_MORE_ITEMS.find((entry) => entry.id === item.id)
      if (source) expect(item.icon).toBe(source.icon)
    }
  })

  it('只有 页宽设置 / 下载为 / 翻译为英语 带右箭头', () => {
    expect(TOPBAR_MORE_PREVIEW_ITEMS.filter((item) => topbarMoreHasArrow(item)).map((item) => item.id))
      .toEqual(['width', 'download-as', 'translate'])
  })

  it('快照本身只读，有相应权限和服务时九项全部可用', () => {
    const ctx = mixinCtx({ versionPreviewPageId: 'v3', effectiveReadonly: true, versionPageReady: true,
      versionPageCanRename: true, versionPageCanDelete: true, featureEnabled: () => true,
      versionProvider: { getParagraphAuthors() {} }, canPrintVersion: () => true,
      canExportSavedVersion: () => true, canTranslateVersion: () => true })
    const items = topbarMoreMixin.computed.topbarMoreItems.call(ctx)
    expect(items.map((item) => item.id)).toEqual(previewIds())
    expect(items.every((item) => item.enabled)).toBe(true)
    expect(items.some((item) => item.id === 'template' || item.id === 'theme' || item.id === 'follow')).toBe(false)
  })

  it('行表按预览态的两条分隔线切组', () => {
    const ctx = mixinCtx({ versionPreviewPageId: 'v3', canExportSavedVersion: () => false,
      canTranslateVersion: () => false, canPrintVersion: () => false })
    // computed 之间不自动串联（这里没有 Vue 实例），手动把上一步结果喂进去。
    ctx.topbarMoreItems = topbarMoreMixin.computed.topbarMoreItems.call(ctx)
    const rows = topbarMoreMixin.computed.topbarMoreRows.call(ctx)
    expect(rows.filter((row) => row.kind === 'divider').map((row) => row.id)).toEqual(['divider-show-author', 'divider-rename'])
  })

  it('一级开关「在段落前显示作者」翻本地态 + 抛宿主事件，菜单不关', () => {
    const ctx = mixinCtx({ topbarMoreOpen: true })
    ctx.onTopbarMoreItem(TOPBAR_MORE_PREVIEW_ITEMS.find((item) => item.id === 'show-author'))
    expect(ctx.topbarMoreShowAuthor).toBe(true)
    expect(ctx.topbarMoreOpen).toBe(true)
    expect(ctx.emitted).toEqual([{ name: 'topbar-more', payload: { action: 'more.show-author', on: true } }])
  })

  it('「重命名」改的是当前预览的那条版本，且先收菜单', () => {
    const seen = []
    const ctx = mixinCtx({ topbarMoreOpen: true, versionPreviewPageId: 'v3', _topbarMoreTrigger: { tag: 'trigger' },
      openRenameVersion: (id, opener) => { seen.push([id, opener?.tag]) } })
    ctx.runTopbarMoreAction('rename', { id: 'rename' })
    expect(seen).toEqual([['v3', 'trigger']])
    expect(ctx.topbarMoreOpen).toBe(false)
    expect(ctx.emitted).toEqual([])
  })
})

describe('顶栏更多 · 命中判定', () => {
  it('菜单本体与触发按钮都算「菜单内」，其余不算', () => {
    const ctx = mixinCtx()
    // 真实选择器是逗号连接的复合串，替身要按「命中其中任意一个」判定。
    const inside = (selector) => ({
      closest: (sel) => (String(sel).split(',').some((part) => part.trim() === selector) ? {} : null),
    })
    expect(ctx.topbarMoreContains(inside('.lark-doc-topbar-more'))).toBe(true)
    expect(ctx.topbarMoreContains(inside('.lark-doc-more-btn'))).toBe(true)
    expect(ctx.topbarMoreContains(inside('.lark-doc-other'))).toBe(false)
    expect(ctx.topbarMoreContains(null)).toBe(false)
  })
})


describe('desktop historical comment routing', () => {
  it('opens the history popup and rechecks the view plus edit gate', () => {
    let available = true, opened = 0, closed = 0
    const owner = { commentCanViewHistory: () => available,
      closeTopbarMore: () => { closed++ }, openCommentHistory: () => { opened++ } }
    topbarMoreMixin.methods.runTopbarMoreAction.call(owner, 'history-comments')
    expect(opened).toBe(1); expect(closed).toBe(1)
    available = false
    expect(topbarMoreMixin.methods.runTopbarMoreAction.call(owner, 'history-comments')).toBe(false)
    const denied = topbarMoreMixin.computed.topbarMoreItems.call(owner).find(item => item.id === 'history-comments')
    expect(denied.enabled).toBe(false); expect(denied.title).toContain('没有查看权限')
    expect(opened).toBe(1); expect(closed).toBe(1)
  })
})
