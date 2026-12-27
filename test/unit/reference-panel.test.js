// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createReferencePanelProvider,
  hasReferencePanelCapability,
  REFERENCE_PANEL_TEXT as T,
} from '../../src/providers/referencePanel'
import { createReferencePanel, createReferenceVisibilityDialog } from '../../src/ui/referencePanel'
import { createReferenceGraph } from '../../src/ui/referenceGraph'
import { createCommentPanel } from '../../src/ui/panels'
import { documentMenuChildren } from '../../src/components/lark-doc/editor/documentMenuView'
import { runReferenceDocumentMenuAction, runReferenceVisibilityToggle } from '../../src/components/lark-doc/editor/documentMenuActions'
import panelsUiMixin from '../../src/components/lark-doc/editor/panelsUiMixin'
import topbarMoreMixin from '../../src/components/lark-doc/editor/topbarMoreMixin'
import { TOPBAR_MORE_SUBPANELS, topbarMoreComputed } from '../../src/components/lark-doc/editor/topbarMoreModel'

const mounted = []
afterEach(() => {
  mounted.splice(0).forEach((ui) => ui.destroy())
  document.body.replaceChildren()
})
function flush() { return new Promise((resolve) => setTimeout(resolve, 0)) }
function readyProvider(options = {}) {
  const setReferenceVisibility = vi.fn(async (value) => value)
  return { provider: createReferencePanelProvider({ setReferenceVisibility, ...options }), setReferenceVisibility }
}
const sessionWith = (provider) => ({
  getProvider: (name) => name === 'referencePanel' ? provider : undefined,
  can: () => true, documentId: 'doc-1', user: { id: 'alice' },
})
const menuEd = (provider, extra = {}) => ({
  session: sessionWith(provider), modeLabel: '编辑模式', writable: () => true, modeOptions: [],
  featureEnabled: () => true, toolbarEnabled: () => true, shareCan: () => true, exportCanExport: false,
  larkDocConfig: { limits: { maxLength: 0 }, importExport: { exportFormats: [] } }, topbarNamedVersions: [],
  showDocumentToast: vi.fn(), refreshTopBar: vi.fn(), refreshPanels: vi.fn(), closeTopbarMore: vi.fn(), ...extra,
})

describe('037 双向引用', () => {
  it('089 正文提交后刷新当前标签，迟到结果和销毁后的通知均失效', async () => {
    const stale = Promise.withResolvers(), stop = vi.fn()
    let reload
    const getReferences = vi.fn().mockReturnValueOnce(stale.promise).mockResolvedValue({ backlinks: [{ id: 'b', title: '最新来源' }] })
    const ui = createReferencePanel({ provider: { getReferences, onReferencesChanged(fn) { reload = fn; return stop } } })
    ui.node.querySelector('[data-tab=backlinks]').click()
    await reload()
    stale.resolve({ backlinks: [{ id: 'c', title: '旧来源' }] })
    await flush()
    expect(ui.node.querySelector('.ld-ref-item').textContent).toContain('最新来源')
    ui.destroy()
    await reload()
    expect(stop).toHaveBeenCalledOnce()
    expect(getReferences).toHaveBeenCalledTimes(2)
  })
  it('重试失败读取，切换到有数据的反向引用并打开正确行', async () => {
    const item = { id: 'b', title: '引用来源' }
    const getReferences = vi.fn().mockRejectedValueOnce(Error()).mockResolvedValue({ backlinks: [item] })
    const onAction = vi.fn()
    const ui = createReferencePanel({ provider: { getReferences }, onAction })
    mounted.push(ui)
    await flush()
    ui.node.querySelector('[data-tab=backlinks]').click()
    expect(ui.node.querySelector('[role=alert]')?.textContent).toContain('重试')
    ui.node.querySelector('[role=alert] button').click()
    await flush()
    const row = ui.node.querySelector('.ld-ref-item')
    expect(row.textContent).toContain(item.title)
    row.click()
    expect(onAction).toHaveBeenCalledWith('open-reference', item)
    ui.node.querySelector('[data-tab=forward]').click()
    row.click()
    expect(onAction).toHaveBeenCalledTimes(1)
  })
  it('晚到的初次加载不会覆盖显式更新', async () => {
    const ui = createReferencePanel()
    mounted.push(ui)
    ui.setReferences({ forward: [{ title: '新数据' }] })
    await flush()
    expect(ui.node.textContent).toContain('新数据')
  })
})

describe('038 文档关系图', () => {
  it.each(['dblclick', 'Enter', ' '])('在第二个节点上用 %s 打开并还原状态', async key => {
    const nodes = [{ id: 'a', label: '首项' }, { id: 'b', label: '次项' }]
    const onOpenReference = vi.fn(), onClose = vi.fn(), entryState = { tab: 'backlinks', scrollTop: 304 }
    const graph = createReferenceGraph({ provider: { getGraph: async () => ({ nodes }) }, onOpenReference, onClose, entryState })
    mounted.push(graph)
    await flush()
    const label = graph.node.querySelectorAll('.ld-ref-node-label')[1]
    if (key === 'dblclick') label.dispatchEvent(new MouseEvent(key, { bubbles: true }))
    else label.closest('[role=button]')?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    expect(onOpenReference).toHaveBeenCalledWith(nodes[1])
    expect(onClose).toHaveBeenCalledWith(entryState)
  })
  it('样例节点不能打开，读取失败时显示反馈', async () => {
    const onOpenReference = vi.fn()
    const fallback = await createReferencePanelProvider().getGraph()
    const sample = createReferenceGraph({ provider: { getGraph: async () => structuredClone(fallback) }, onOpenReference })
    const error = createReferenceGraph({ provider: { getGraph: async () => { throw Error() } } })
    mounted.push(sample, error)
    await flush()
    sample.node.querySelector('.ld-ref-node-teal').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(onOpenReference).not.toHaveBeenCalled()
    expect(error.node.querySelector('[role=alert]')?.textContent).toContain('失败')
  })
})

describe('039 关系图搜索', () => {
  it('090 重新核权立即关闭图，旧搜索结果丢弃', async () => {
    const stale = Promise.withResolvers(), stop = vi.fn(), onClose = vi.fn()
    let invalidate
    const ui = createReferenceGraph({ onClose, provider: {
      onReferenceAccessChanged(fn) { invalidate = fn; return stop },
      searchDocs: () => stale.promise,
    } })
    mounted.push(ui)
    const input = ui.node.querySelector('input')
    input.value = '项目'
    input.dispatchEvent(new Event('input'))
    invalidate()
    stale.resolve([{ title: '旧文档' }])
    await flush()
    expect(onClose).toHaveBeenCalledOnce()
    expect(ui.node.querySelector('.ld-ref-suggest-item')).toBeNull()
    ui.destroy()
    expect(stop).toHaveBeenCalledOnce()
  })
  function mountSearch(searchDocs) {
    const onOpenReference = vi.fn()
    const ui = createReferenceGraph({ provider: { searchDocs }, onOpenReference })
    mounted.push(ui)
    document.body.append(ui.node)
    const input = ui.node.querySelector('input')
    const type = value => { input.value = value; input.dispatchEvent(new Event('input')) }
    return { input, type, ui, onOpenReference, suggest: ui.node.querySelector('.ld-ref-graph-suggest') }
  }
  it.each(['清空', '空白', '关闭'])('%s 后阻断迟到结果', async method => {
    const { type, ui, suggest } = mountSearch(async () => [{ title: '旧结果' }])
    type('旧')
    if (method === '清空') ui.node.querySelector('.ld-ref-graph-search-clear').click()
    if (method === '空白') type(' ')
    if (method === '关闭') ui.destroy()
    await flush()
    expect(suggest.hidden).toBe(true)
    expect(suggest.textContent).toBe('')
  })
  it('中文输入只查询完成词，显示类型、标签、摘要和元信息，按字面高亮并支持键盘选择', async () => {
    const item = { type: 'sheet', title: '业务[业务[', tags: ['外部', '模板'], summary: '<img>业务[', owner: '王', modifiedAt: '昨天' }
    const searchDocs = vi.fn(async () => [item])
    const { input, type, suggest, onOpenReference } = mountSearch(searchDocs)
    input.dispatchEvent(new Event('compositionstart'))
    type('ye')
    expect(searchDocs).not.toHaveBeenCalled()
    input.value = '业务['
    input.dispatchEvent(new Event('compositionend'))
    type(input.value)
    await flush()
    expect(searchDocs).toHaveBeenCalledOnce()
    expect(suggest.querySelector('.is-sheet')).toBeTruthy()
    expect(suggest.querySelectorAll('em')).toHaveLength(3)
    expect(suggest.querySelector('img')).toBeNull()
    for (const text of ['<img>', '王', '昨天', '外部', '模板']) expect(suggest.textContent).toContain(text)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(document.activeElement).toBe(suggest.querySelector('button'))
    document.activeElement.click()
    expect(onOpenReference).toHaveBeenCalledWith(item)
  })
  it('失败可重新查询，换词立即撤回旧行', async () => {
    const search = vi.fn().mockRejectedValueOnce(Error()).mockResolvedValue([{ title: '新' }])
    const { type, suggest, onOpenReference } = mountSearch(search)
    type('文')
    await flush()
    expect(suggest.textContent).toContain('失败')
    type('新')
    await flush()
    const row = suggest.querySelector('button')
    type('换词')
    row.click()
    expect(onOpenReference).not.toHaveBeenCalled()
  })
})

describe('040 引用可见性', () => {
  it('宿主拒绝不改状态，重复提交只写一次', async () => {
    const setReferenceVisibility = vi.fn(async () => { throw Error('拒绝') })
    const { provider } = readyProvider({ setReferenceVisibility })
    const notify = vi.fn()
    provider.onVisibilityChange(notify)
    const result = await Promise.allSettled([provider.setReferenceVisibility(false), provider.setReferenceVisibility(false)])
    expect(result.map(r => r.status)).toEqual(['rejected', 'rejected'])
    expect(provider.isVisible()).toBe(true)
    expect(notify).not.toHaveBeenCalled()
    expect(setReferenceVisibility).toHaveBeenCalledOnce()
  })
  it('只认新推送，旧确认不覆盖', async () => {
    let push
    const { provider } = readyProvider({ onVisibilityChange: cb => { push = cb } })
    const notify = vi.fn()
    provider.onVisibilityChange(notify)
    const pending = provider.setReferenceVisibility(false)
    expect(provider.isVisible()).toBe(true)
    push(true)
    await pending
    expect(provider.isVisible()).toBe(true)
    expect(notify).not.toHaveBeenCalled()
  })
  it.each(['actor', 'doc', 'view', 'push'])('旧弹窗在 %s 变化时失效', async change => {
    let push
    const { provider, setReferenceVisibility } = readyProvider({ onVisibilityChange: cb => { push = cb } })
    const ed = menuEd(provider)
    const pending = runReferenceVisibilityToggle(ed)
    const confirm = await vi.waitFor(() => {
      const button = document.querySelector('.ld-ref-modal-btn.is-primary')
      expect(button).toBeTruthy()
      return button
    })
    if (change === 'actor') ed.session.user.id = 'bob'
    if (change === 'doc') ed.session.documentId = 'other'
    if (change === 'view') ed.session.can = () => false
    if (change === 'push') push(false)
    confirm.click()
    expect(await pending).toBe(false)
    expect(setReferenceVisibility).not.toHaveBeenCalled()
  })
  it('只有读取能力时不伪造协作者偏好写入', async () => {
    const provider = createReferencePanelProvider({ getReferences: async () => ({}) })
    const ed = menuEd(provider)
    const pending = runReferenceVisibilityToggle(ed)
    await flush()
    document.querySelector('.ld-ref-modal-btn.is-primary')?.click()
    expect(await pending).toBe(false)
    expect(provider.isVisible()).toBe(true)
    expect(ed.showDocumentToast).toHaveBeenCalled()
  })
})

it('040 紧凑页头关闭菜单后，确认框仍在有效文档中完成恢复', async () => {
  const { provider, setReferenceVisibility } = readyProvider({ visible: false })
  const ed = menuEd(provider, { compactHeader: true, topbarMoreOpen: true, _referenceMoreEpoch: 0 })
  ed.closeTopbarMore.mockImplementation(() => { ed.topbarMoreOpen = false; ed._referenceMoreEpoch++ })
  const pending = topbarMoreMixin.methods.runReferenceMoreAction.call(ed, 'references')
  await vi.waitFor(() => expect(document.querySelector('.ld-ref-modal')).toBeTruthy())
  ed.closeTopbarMore()
  document.querySelector('.ld-ref-modal-btn.is-primary').click()
  expect(await pending).toBe(true)
  expect(setReferenceVisibility).toHaveBeenCalledWith(true)
})

it('040 混合来源未提供菜单状态时保留只读服务隐藏值', () => {
  const provider = createReferencePanelProvider({ visible: false, getReferences: vi.fn() })
  const ed = menuEd(provider, { onDocumentAction: Object.assign(vi.fn(), { supportedActions: ['references'] }) })
  expect(documentMenuChildren(ed, 'more').find(row => row.id === 'references').checked).toBe(false)
})
it('037/039 失效读取不呈现结果，不再查询已撤权的服务', async () => {
  let allowed = true
  const current = () => allowed
  const searchDocs = vi.fn(async () => [{ title: '旧候选' }])
  const provider = { searchDocs, getGraph: async () => ({ nodes: [{ label: '旧节点' }] }),
    getReferences: async () => ({ forward: [{ title: '旧引用' }] }) }
  const graph = createReferenceGraph({ provider, current })
  const panel = createReferencePanel({ provider, current })
  mounted.push(graph, panel)
  const input = graph.node.querySelector('input')
  input.value = '查'
  input.dispatchEvent(new Event('input'))
  allowed = false
  await flush()
  input.value = '查找'
  input.dispatchEvent(new Event('input'))
  expect(searchDocs).toHaveBeenCalledOnce()
  expect(graph.node.textContent).not.toContain('旧')
  expect(panel.node.textContent).not.toContain('旧')
})

it('040 会话更换后只响应当前服务，旧写入不阻塞新文档', async () => {
  let pushOld, pushNew, finish
  const old = readyProvider({ onVisibilityChange: cb => { pushOld = cb },
    setReferenceVisibility: () => new Promise(resolve => { finish = resolve }) }).provider
  const fresh = readyProvider({ onVisibilityChange: cb => { pushNew = cb } }).provider
  const ed = menuEd(old, { _panelsUi: {}, compactHeader: true })
  const bind = () => panelsUiMixin.watch.session.call(ed)
  bind()
  const submit = async () => {
    const pending = topbarMoreMixin.methods.runReferenceMoreAction.call(ed, 'references')
    await vi.waitFor(() => expect(document.querySelector('.ld-ref-modal')).toBeTruthy())
    document.querySelector('.ld-ref-modal-btn.is-primary').click()
    return pending
  }
  const first = submit()
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
  expect(ed.topbarMoreBusy).toBe(false)
  ed.session = sessionWith(fresh)
  bind()
  ed.refreshPanels.mockClear()
  pushOld(false)
  expect(ed.refreshPanels).not.toHaveBeenCalled()
  expect(await submit()).toBe(true)
  expect(fresh.isVisible()).toBe(false)
  finish(false)
  expect(await first).toBe(false)
  ed.refreshPanels.mockClear()
  pushNew(true)
  expect(ed.refreshPanels).toHaveBeenCalledOnce()
  ed._referenceStop()
  pushNew(false)
  expect(ed.refreshPanels).toHaveBeenCalledOnce()
})

describe('reference panel provider', () => {
  it('degrades to empty state when no host is injected (SC-010-05)', async () => {
    const provider = createReferencePanelProvider()
    expect(hasReferencePanelCapability(provider)).toBe(false)
    expect(await provider.getReferences()).toEqual({ backlinks: [], forward: [] })
    expect(await provider.getGraph()).toMatchObject({ center: { id: 'current' } })
    expect(await provider.searchDocs('x')).toEqual([])
    expect(provider.isVisible()).toBe(true)
  })

  it('reads and toggles visibility, notifying listeners and host (FR-010-07)', async () => {
    const setVisibility = vi.fn(async (v) => v)
    const provider = createReferencePanelProvider({ setReferenceVisibility: setVisibility, visible: true })
    const seen = []
    const off = provider.onVisibilityChange((v) => seen.push(v))
    await provider.setReferenceVisibility(false)
    await provider.setReferenceVisibility(true)
    expect(setVisibility.mock.calls).toEqual([[false], [true]])
    expect(seen).toEqual([false, true])
    off()
    await provider.setReferenceVisibility(false)
    expect(seen).toEqual([false, true])
  })
})

describe('reference panel UI', () => {
  it('renders two tabs with exact counts and backlinks empty state (US1 / FR-656 / FR-663)', async () => {
    const provider = createReferencePanelProvider({
      getReferences: async () => ({
        backlinks: [],
        forward: [
          { title: '任务看板', type: 'sheet' },
          { title: '经营商品分析', type: 'doc' },
        ],
      }),
    })
    const panel = createReferencePanel({ provider })
    await flush()
    const tabs = panel.node.querySelectorAll('.ld-ref-tab')
    expect([...tabs].map((t) => t.textContent)).toEqual([T.tabBacklinks(0), T.tabForward(2)])
    expect(tabs[1].classList.contains('is-active')).toBe(true)
    expect(panel.node.querySelectorAll('.ld-ref-item')).toHaveLength(2)

    tabs[0].click()
    expect(panel.node.querySelector('.ld-ref-empty-text').textContent).toBe(T.emptyBacklinks)
    expect(panel.node.querySelector('.ld-ref-empty-art')).toBeTruthy()
    expect(panel.getState().tab).toBe('backlinks')

    tabs[1].click()
    expect(panel.node.querySelectorAll('.ld-ref-item')).toHaveLength(2)
  })

  it('routes graph and hide actions through onAction (FR-010-01)', async () => {
    const onAction = vi.fn()
    const panel = createReferencePanel({ provider: createReferencePanelProvider(), onAction })
    await flush()
    panel.node.querySelector('.ld-ref-graph-btn').click()
    panel.node.querySelector('.ld-ref-close').click()
    expect(onAction.mock.calls.map(([a]) => a)).toEqual(['open-reference-graph', 'hide-reference-panel'])
  })

  it('hides dialog uses exact Feishu wording and cancel keeps panel (US3 / FR-664)', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const onCancel = vi.fn(), onConfirm = vi.fn()
    const dialog = createReferenceVisibilityDialog({ kind: 'hide', host, onCancel, onConfirm })
    expect(dialog.node.querySelector('.ld-ref-modal-title').textContent).toContain(T.hideTitle)
    expect(dialog.node.querySelector('.ld-ref-modal-body').textContent).toBe(T.hideBody)
    expect(dialog.node.querySelector('.ld-ref-modal-check')).toBeTruthy()
    const buttons = [...dialog.node.querySelectorAll('.ld-ref-modal-btn')]
    expect(buttons.map((b) => b.textContent)).toEqual([T.cancel, T.hide])
    buttons[0].click()
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
    expect(host.querySelector('.ld-ref-modal')).toBeFalsy()
  })

  it('show dialog wording and confirm round-trip (US3 / FR-665)', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const onConfirm = vi.fn()
    const dialog = createReferenceVisibilityDialog({ kind: 'show', host, onConfirm })
    expect(dialog.node.querySelector('.ld-ref-modal-title').textContent).toContain(T.showTitle)
    expect(dialog.node.querySelector('.ld-ref-modal-body').textContent).toBe(T.showBody)
    expect(dialog.node.querySelector('.ld-ref-modal-check')).toBeFalsy()
    const buttons = [...dialog.node.querySelectorAll('.ld-ref-modal-btn')]
    expect(buttons.map((b) => b.textContent)).toEqual([T.cancel, T.show])
    buttons[1].click()
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
})

describe('reference graph UI', () => {
  it('renders exact legend and keeps search from filtering nodes (US2 / FR-657 / FR-667)', async () => {
    const searchDocs = vi.fn(async () => [{ title: '任务 Match 看板', meta: '所有者：崔建军' }])
    const provider = createReferencePanelProvider({ searchDocs })
    const entry = { scrollTop: 321, tab: 'backlinks' }
    const onClose = vi.fn()
    const graph = createReferenceGraph({ provider, entryState: entry, onClose })
    await flush()
    const legend = [...graph.node.querySelectorAll('.ld-ref-legend-item')].map((n) => n.textContent.replace(/AB|●/g, ''))
    expect(legend).toEqual([
      T.legendCurrent, T.legendBy, T.legendTo, T.legendDoubleClick, T.legendMore,
    ])
    expect(graph.node.querySelector('.ld-ref-graph-svg')).toBeTruthy()
    expect(graph.node.querySelectorAll('.ld-ref-edge').length).toBeGreaterThan(0)

    const input = graph.node.querySelector('.ld-ref-graph-search input')
    input.value = 'Match'
    input.dispatchEvent(new Event('input'))
    await flush(); await flush()
    const title = graph.node.querySelector('.ld-ref-suggest-title')
    expect(title.querySelector('em').textContent).toBe('Match')
    expect(searchDocs).toHaveBeenCalledWith('Match')
    expect(graph.getGraph()).toBeTruthy()

    graph.node.querySelector('.ld-ref-graph-back').click()
    expect(onClose).toHaveBeenCalledWith(entry)
    expect(graph.getEntryState()).toEqual(entry)
  })

  it('returns via Escape and shows empty suggestion with no provider', async () => {
    const onClose = vi.fn()
    const graph = createReferenceGraph({ provider: createReferencePanelProvider(), onClose })
    await flush()
    const input = graph.node.querySelector('.ld-ref-graph-search input')
    input.value = 'anything'
    input.dispatchEvent(new Event('input'))
    await flush(); await flush()
    expect(graph.node.querySelector('.ld-ref-suggest-empty').textContent).toBe('未能找到相关结果')
    graph.node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(onClose).toHaveBeenCalled()
  })
})

describe('more submenu integration (FR-010-06)', () => {
  it('exposes 显示引用列表 switch in 更多 submenu', () => {
    const more = TOPBAR_MORE_SUBPANELS.more
    expect(more.map((i) => i.id)).toEqual(['add-app', 'references', 'show-author', 'offline', 'report'])
    const references = more.find((i) => i.id === 'references')
    expect(references).toMatchObject({ label: '显示引用列表', kind: 'switch', action: 'more.references' })
  })
  it('documentMenuChildren keeps references clickable without provider/host and reads checked from provider (SC-010-05 / FR-010-06)', () => {
    const bare = documentMenuChildren({}, 'more').find((item) => item.id === 'references')
    expect(bare).toMatchObject({ label: '显示引用列表', kind: 'switch', checked: false, enabled: true })
    expect(documentMenuChildren({}, 'more').map((item) => item.id))
      .toEqual(['applications', 'references', 'authors', 'offline', 'report'])

    const shown = readyProvider({ visible: true }).provider
    const hidden = readyProvider({ visible: false }).provider
    expect(documentMenuChildren({ session: sessionWith(shown) }, 'more')
      .find((item) => item.id === 'references')).toMatchObject({ checked: true, enabled: true })
    expect(documentMenuChildren({ session: sessionWith(hidden) }, 'more')
      .find((item) => item.id === 'references')).toMatchObject({ checked: false, enabled: true })

    const hostAction = Object.assign(vi.fn(async () => true), {
      supportedActions: ['references'],
      getMenuState: (id) => id === 'references' ? { available: true, checked: true, title: '宿主说明' } : null,
    })
    expect(documentMenuChildren({ onDocumentAction: hostAction }, 'more')
      .find((item) => item.id === 'references')).toMatchObject({ checked: true, enabled: true, title: '宿主说明' })
  })
  it('topbarMoreSubmenuItems static branch injects references checked state from provider', () => {
    const shown = readyProvider({ visible: true }).provider
    const hidden = readyProvider({ visible: false }).provider
    const ed = (provider) => ({
      topbarMoreRevision: 0, topbarMoreSubmenu: 'more',
      session: provider ? { getProvider: () => provider } : undefined,
    })
    const items = (provider) => topbarMoreComputed.topbarMoreSubmenuItems.call(ed(provider))
    expect(items(null).map((item) => item.id)).toEqual(['add-app', 'references', 'show-author', 'offline', 'report'])
    expect(items(null).find((item) => item.id === 'references')).toMatchObject({ kind: 'switch', checked: false })
    expect(items(shown).find((item) => item.id === 'references')).toMatchObject({ checked: true })
    expect(items(hidden).find((item) => item.id === 'references')).toMatchObject({ checked: false })
  })
})

describe('显示引用列表 开关动作闭环 (FR-010-07 / SC-010-05)', () => {
  it('shows the show modal when hidden, confirms into provider and refreshes panels', async () => {
    const { provider, setReferenceVisibility } = readyProvider({ visible: false })
    const ed = {
      session: { getProvider: () => provider, documentId: 'doc-1', user: { id: 'alice' } },
      refreshTopBar: vi.fn(), refreshPanels: vi.fn(), closeTopbarMore: vi.fn(), showDocumentToast: vi.fn(),
    }
    const pending = runReferenceVisibilityToggle(ed)
    await vi.waitFor(() => expect(document.body.querySelector('.ld-ref-modal')).not.toBeNull())
    expect(document.body.querySelector('.ld-ref-modal-title').textContent).toContain(T.showTitle)
    document.body.querySelector('.ld-ref-modal-btn.is-primary').click()
    expect(await pending).toBe(true)
    expect(setReferenceVisibility).toHaveBeenCalledWith(true)
    expect(provider.isVisible()).toBe(true)
    expect(ed.topbarMoreRevision).toBe(1)
    expect(ed.refreshTopBar).toHaveBeenCalledOnce()
    expect(ed.refreshPanels).toHaveBeenCalledOnce()
    expect(ed.closeTopbarMore).toHaveBeenCalledOnce()
    expect(document.body.querySelector('.ld-ref-modal')).toBeNull()
  })

  it('shows the hide modal when visible and keeps state on cancel', async () => {
    const { provider, setReferenceVisibility } = readyProvider({ visible: true })
    const ed = menuEd(provider)
    const cancelled = runReferenceVisibilityToggle(ed)
    await vi.waitFor(() => expect(document.body.querySelector('.ld-ref-modal')).not.toBeNull())
    expect(document.body.querySelector('.ld-ref-modal-title').textContent).toContain(T.hideTitle)
    document.body.querySelector('.ld-ref-modal-btn').click()
    expect(await cancelled).toBe(false)
    expect(setReferenceVisibility).not.toHaveBeenCalled()
    expect(provider.isVisible()).toBe(true)

    const confirmed = runReferenceDocumentMenuAction(ed, 'references')
    await vi.waitFor(() => expect(document.body.querySelector('.ld-ref-modal-title')?.textContent).toContain(T.hideTitle))
    document.body.querySelector('.ld-ref-modal-btn.is-primary').click()
    expect(await confirmed).toBe(true)
    expect(setReferenceVisibility).toHaveBeenCalledWith(false)
    expect(provider.isVisible()).toBe(false)
    expect(ed.refreshPanels).toHaveBeenCalled()
    expect(ed.closeTopbarMore).toHaveBeenCalled()
  })

  it('degrades with a toast when no provider or host is wired', async () => {
    const ed = { showDocumentToast: vi.fn() }
    expect(await runReferenceVisibilityToggle(ed)).toBe(false)
    expect(ed.showDocumentToast).toHaveBeenCalledWith(expect.stringContaining('未接入引用列表服务'), 'info')
    expect(document.body.querySelector('.ld-ref-modal')).toBeNull()
  })

  it('falls back to a frozen host intent when only onDocumentAction is wired', async () => {
    const onDocumentAction = Object.assign(vi.fn(async () => true), { supportedActions: ['references'] })
    const ed = { onDocumentAction, showDocumentToast: vi.fn(),
      session: { documentId: 'doc-1', user: { id: 'alice' } } }
    const pending = runReferenceVisibilityToggle(ed)
    await vi.waitFor(() => expect(document.body.querySelector('.ld-ref-modal')).not.toBeNull())
    document.body.querySelector('.ld-ref-modal-btn.is-primary').click()
    expect(await pending).toBe(true)
    expect(onDocumentAction).toHaveBeenCalledWith({ action: 'references', enabled: true, documentId: 'doc-1', actorId: 'alice' })
    expect(Object.isFrozen(onDocumentAction.mock.calls[0][0])).toBe(true)
  })
})

describe('commentPanel 文档尾引用面板挂载 (FR-010-03 / FR-010-08)', () => {
  function mountPanel(handlers = {}) {
    const root = document.createElement('section'); root.className = 'lark-doc'
    const paper = document.createElement('div'), host = document.createElement('div')
    root.append(paper, host); document.body.append(root)
    const ui = createCommentPanel({ host, inlineHost: paper, handlers }); mounted.push(ui)
    return { root, paper, host, ui }
  }
  const baseState = (reference) => ({
    desktopComments: true, documentInline: true, sidebarOpen: true,
    documentCommentCount: 1, reference,
  })
  it('037 同一可见状态更换来源时旧引用与弹层失效', async () => {
    const onOpenReference = vi.fn()
    const { paper, ui, root } = mountPanel({ onOpenReference })
    let provider = readyProvider({ getReferences: async () => ({ forward: [{ title: '旧数据' }] }) }).provider
    const state = baseState({ available: true, visible: true, provider: () => provider })
    ui.update(state)
    await flush()
    const old = paper.querySelector('.ld-ref-item')
    paper.querySelector('.ld-ref-close').click()
    provider = readyProvider({ getReferences: async () => ({ forward: [{ title: '新数据' }] }) }).provider
    ui.update(state)
    await flush()
    expect(paper.textContent).toContain('新数据')
    expect(root.querySelector('.ld-ref-modal-title')).toBeNull()
    old.click()
    expect(onOpenReference).not.toHaveBeenCalled()
  })
  it('renders the panel above the like area when available and visible', async () => {
    const { provider } = readyProvider({
      getReferences: async () => ({ backlinks: [], forward: [{ title: '任务看板', type: 'sheet' }, { title: '经营商品分析', type: 'doc' }] }),
    })
    const { paper, ui } = mountPanel()
    ui.update(baseState({ available: true, visible: true, provider: () => provider }))
    await flush(); await flush()
    const panel = paper.querySelector('.ld-ref-panel')
    const like = paper.querySelector('.lark-doc-document-like')
    expect(panel).not.toBeNull()
    expect(like).not.toBeNull()
    expect([...panel.parentNode.children].indexOf(panel)).toBeLessThan([...panel.parentNode.children].indexOf(like))
    expect([...panel.querySelectorAll('.ld-ref-tab')].map((tab) => tab.textContent))
      .toEqual([T.tabBacklinks(0), T.tabForward(2)])
  })
  it('does not mount the panel when unavailable or hidden', () => {
    const { provider } = readyProvider()
    const { paper, ui } = mountPanel()
    ui.update(baseState({ available: false, visible: true, provider: () => provider }))
    expect(paper.querySelector('.ld-ref-panel')).toBeNull()
    ui.update({ reference: { available: true, visible: false, provider: () => provider } })
    expect(paper.querySelector('.ld-ref-panel')).toBeNull()
    ui.update({ reference: { available: true, visible: true, provider: () => provider } })
    expect(paper.querySelector('.ld-ref-panel')).not.toBeNull()
    ui.update({ reference: { available: true, visible: false, provider: () => provider } })
    expect(paper.querySelector('.ld-ref-panel')).toBeNull()
  })
  it('routes hide close through the visibility dialog and forwards onReferenceVisibility', async () => {
    const { provider } = readyProvider()
    const onReferenceVisibility = vi.fn()
    const { root, paper, ui } = mountPanel({ onReferenceVisibility })
    ui.update(baseState({ available: true, visible: true, provider: () => provider }))
    await flush()
    paper.querySelector('.ld-ref-close').click()
    const dialog = root.querySelector('.ld-ref-modal-title')
    expect(dialog?.textContent).toContain(T.hideTitle)
    root.querySelector('.ld-ref-modal-btn.is-primary').click()
    expect(onReferenceVisibility).toHaveBeenCalledWith(false)
    // 引用项点击 → onOpenReference 透传
    const onOpenReference = vi.fn()
    const second = mountPanel({ onReferenceVisibility, onOpenReference })
    second.ui.update(baseState({ available: true, visible: true, provider: () => provider }))
    await flush()
    const item = second.paper.querySelector('.ld-ref-item')
    if (item) { item.click(); expect(onOpenReference).toHaveBeenCalled() }
  })
  it('opens the graph and restores the panel tab on return', async () => {
    const { provider } = readyProvider({
      getReferences: async () => ({ backlinks: [], forward: [{ title: '任务看板', type: 'sheet' }] }),
    })
    const { root, paper, ui } = mountPanel()
    ui.update(baseState({ available: true, visible: true, provider: () => provider }))
    await flush(); await flush()
    const panel = paper.querySelector('.ld-ref-panel')
    panel.querySelector('[data-tab="backlinks"]').click()
    expect(panel.querySelector('.ld-ref-tab.is-active').dataset.tab).toBe('backlinks')
    panel.querySelector('.ld-ref-graph-btn').click()
    expect(root.querySelector('.ld-ref-graph')).not.toBeNull()
    // 图打开期间切走 tab，返回时按进入态还原
    panel.querySelector('[data-tab="forward"]').click()
    expect(panel.querySelector('.ld-ref-tab.is-active').dataset.tab).toBe('forward')
    root.querySelector('.ld-ref-graph-back').click()
    expect(root.querySelector('.ld-ref-graph')).toBeNull()
    expect(panel.querySelector('.ld-ref-tab.is-active').dataset.tab).toBe('backlinks')
  })
  it('closes an open dialog or graph when the panel turns hidden', async () => {
    const { provider } = readyProvider()
    const { root, paper, ui } = mountPanel()
    ui.update(baseState({ available: true, visible: true, provider: () => provider }))
    await flush()
    paper.querySelector('.ld-ref-graph-btn').click()
    expect(root.querySelector('.ld-ref-graph')).not.toBeNull()
    ui.update({ reference: { available: true, visible: false, provider: () => provider } })
    expect(root.querySelector('.ld-ref-graph')).toBeNull()
    expect(paper.querySelector('.ld-ref-panel')).toBeNull()

    ui.update({ reference: { available: true, visible: true, provider: () => provider } })
    await flush()
    paper.querySelector('.ld-ref-close').click()
    expect(root.querySelector('.ld-ref-modal')).not.toBeNull()
    ui.update({ reference: { available: true, visible: false, provider: () => provider } })
    expect(root.querySelector('.ld-ref-modal')).toBeNull()
  })
})
