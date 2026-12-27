// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDomRenderer } from '../../src/mount/domRenderer'
import { createExtendedOverlays } from '../../src/ui/extendedOverlays'
import { LINK_VIEW_MODES } from '../../src/components/lark-doc/editor/linkHoverMixin'
import { TOPBAR_MORE_ITEMS, TOPBAR_MORE_SUBPANELS } from '../../src/components/lark-doc/editor/topbarMoreModel'
import { CREATE_MENU_ROWS } from '../../src/components/lark-doc/editor/createMenuMixin'
import { requestCodeLangPicker } from '../../src/components/lark-doc/editor/codeLangSignal'
import { registerExternalProvider, resetExternalProviders } from '../../src/core/embed/provider-registry'
import { createMemoryVersioningProvider } from '../../src/core/versioning'
import { DocumentSession } from '../../src/session/DocumentSession'

// jsdom 不提供 Range 布局几何；`editor.commands.focus()` 走 scrollToSelection 时会读它。
const zeroRect = () => ({ left: 0, right: 1, top: 0, bottom: 1, width: 1, height: 1 })
Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [zeroRect()] })
Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: zeroRect })

const cleanups = []
function mount(props = {}, on = {}) {
  const element = document.createElement('div')
  document.body.appendChild(element)
  const renderer = createDomRenderer()
  const handle = renderer.mount({ element, props: { storage: 'none', initialContent: '<p>正文</p>', ...props }, on })
  cleanups.push(() => { renderer.destroy(handle); element.remove() })
  return { ...handle, renderer, handle, vm: handle.nativeHost.host, tick: () => handle.nativeHost.host.$nextTick() }
}
function press(node, key) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  node.dispatchEvent(event)
  return event
}
function down(node) {
  const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
  node.dispatchEvent(event)
  return event
}
async function settle(vm) {
  for (let i = 0; i < 10; i += 1) await Promise.resolve()
  await vm.$nextTick()
}
afterEach(() => {
  cleanups.splice(0).reverse().forEach(cleanup => cleanup())
  resetExternalProviders()
  vi.restoreAllMocks()
  vi.useRealTimers()
  localStorage.clear()
})

describe('六个旧 Vue 的原生宿主迁移', () => {
  it('紧凑桌面更多菜单逐层退出，中文组合期间保留菜单', async () => {
    const { root, vm, tick } = mount({ config: { layout: { compactHeader: true } } })
    const opener = root.querySelector('.lark-doc-more-btn')
    opener.click()
    await tick()
    const width = root.querySelector('[data-topbar-more-id="width"]')
    width.click()
    await tick()
    const sub = root.querySelector('.lark-doc-topbar-more-submenu')
    const child = sub.querySelector('button:not(:disabled)')
    child.focus()
    const dialog = document.body.appendChild(document.createElement('dialog'))
    try {
      dialog.open = true
      const search = dialog.appendChild(document.createElement('input'))
      search.focus()
      const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      search.dispatchEvent(escape)
      expect(escape.defaultPrevented).toBe(false)
      expect(vm.topbarMoreSubmenu).toBe('width')
    } finally { dialog.remove() }
    child.focus()
    child.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, cancelable: true }))
    await tick()
    expect(vm.topbarMoreSubmenu).toBe('width')
    expect(document.activeElement).toBe(child)
    press(child, 'Escape')
    await tick()
    expect(vm.topbarMoreOpen).toBe(true)
    expect(vm.topbarMoreSubmenu).toBe('')
    expect(document.activeElement).toBe(width)
    press(width, 'Escape')
    await tick()
    expect(vm.topbarMoreOpen).toBe(false)
    expect(document.activeElement).toBe(opener)
  })
  it('工具栏悬浮下拉不会截走页宽项收到的首个 Escape', async () => {
    const { root, vm, tick } = mount({ config: { layout: { compactHeader: true } } })
    const opener = root.querySelector('.lark-doc-more-btn')
    opener.click()
    await tick()
    const width = root.querySelector('[data-topbar-more-id="width"]')
    expect(document.activeElement).toBe(width)
    const lineHeight = root.querySelector('.lark-doc-select-trigger[aria-label="行高"]')
    lineHeight.dispatchEvent(new MouseEvent('mouseenter'))
    expect(lineHeight.getAttribute('aria-expanded')).toBe('true')
    press(width, 'Escape')
    await tick()
    expect(lineHeight.getAttribute('aria-expanded')).toBe('false')
    expect(vm.topbarMoreOpen).toBe(false)
    expect(document.activeElement).toBe(opener)
  })
  it('更多入口聚焦时 Escape 关闭菜单并留在入口', async () => {
    const { root, vm, tick } = mount({ config: { layout: { compactHeader: true } } })
    const opener = root.querySelector('.lark-doc-more-btn')
    opener.click()
    await tick()
    await vi.waitFor(() => expect(root.querySelector('.lark-doc-topbar-more')).not.toBeNull())
    opener.focus()
    expect(vm.topbarMoreOpen).toBe(true)
    expect(press(opener, 'Escape').defaultPrevented).toBe(true)
    await tick()
    expect(vm.topbarMoreOpen).toBe(false)
    expect(document.activeElement).toBe(opener)
  })

  it('更多入口的 Escape 只关闭该实例的菜单', async () => {
    const first = mount({ config: { layout: { compactHeader: true } } })
    const second = mount({ config: { layout: { compactHeader: true } } })
    const opener = first.root.querySelector('.lark-doc-more-btn')
    for (const host of [first, second]) {
      host.root.querySelector('.lark-doc-more-btn').click()
      await host.tick()
      await vi.waitFor(() => expect(host.root.querySelector('.lark-doc-topbar-more')).not.toBeNull())
    }
    opener.focus()
    expect(press(opener, 'Escape').defaultPrevented).toBe(true)
    await first.tick()
    expect(first.vm.topbarMoreOpen).toBe(false)
    expect(second.vm.topbarMoreOpen).toBe(true)
    expect(document.activeElement).toBe(opener)
  })

  it('Word 聚焦时首个 Escape 关闭整组菜单并回焦更多按钮', async () => {
    const { root, vm, tick } = mount({ config: { layout: { compactHeader: true } } })
    const opener = root.querySelector('.lark-doc-more-btn')
    opener.click()
    await tick()
    root.querySelector('[data-topbar-more-id="download"]').click()
    await tick()
    const submenu = root.querySelector('[aria-label="更多-download"]')
    const word = [...submenu.querySelectorAll('button')].find(node => node.textContent === 'Word')
    word.focus()
    expect(document.activeElement).toBe(word)
    press(word, 'Escape')
    await tick()
    expect(vm.topbarMoreSubmenu).toBe('')
    expect(vm.topbarMoreOpen).toBe(false)
    expect(opener.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(opener)
  })
  it('下载右键展开、左键回到下载行，键盘取消导出时回到更多', async () => {
    const { root, vm, tick } = mount({ config: { layout: { compactHeader: true } } })
    const opener = root.querySelector('.lark-doc-more-btn')
    opener.click()
    await tick()
    const download = root.querySelector('[data-topbar-more-id="download"]')
    download.focus()
    press(download, 'ArrowRight')
    await tick()
    expect(vm.topbarMoreSubmenu).toBe('download')
    expect(document.activeElement.textContent).toBe('Word')
    press(document.activeElement, 'ArrowDown')
    expect(document.activeElement.textContent).toBe('PDF')
    press(document.activeElement, 'ArrowLeft')
    await tick()
    expect(vm.topbarMoreSubmenu).toBe('')
    expect(document.activeElement).toBe(download)
    for (const cancelWithEscape of [true, false]) {
      if (!vm.topbarMoreOpen) { opener.click(); await tick() }
      download.click()
      await tick()
      document.activeElement.click()
      await vi.waitFor(() => expect(root.querySelector('[aria-label="导出 Word 设置"]')).not.toBeNull())
      const panel = root.querySelector('[aria-label="导出 Word 设置"]')
      expect(document.activeElement).toBe(panel)
      if (cancelWithEscape) {
        panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }))
        const submit = panel.querySelector('.lark-doc-export-submit')
        expect(document.activeElement).toBe(submit)
        vm.exportBusy = true
        await tick()
        expect(submit.disabled).toBe(true)
        expect(document.activeElement).toBe(panel)
        vm.exportBusy = false
        press(panel, 'Escape')
      } else panel.querySelector('.lark-doc-export-cancel').click()
      await tick()
      expect(vm.exportOpen).toBe(false)
      expect(document.activeElement).toBe(opener)
    }
  })
  it('桌面下载子菜单跨过缝隙时保留，移出 100ms 后收起并可取消', async () => {
    const action = vi.fn(() => true)
    action.supportedActions = ['follow']
    const { root, vm, tick } = mount({ onDocumentAction: action, config: { layout: { compactHeader: true } } })
    root.querySelector('.lark-doc-more-btn').click()
    await tick()
    const row = root.querySelector('[data-topbar-more-id="download"]')
    const click = () => row.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    const move = (node, clientX, clientY) => {
      const event = new MouseEvent('pointermove', { bubbles: true, composed: true, clientX, clientY })
      Object.defineProperty(event, 'pointerType', { value: 'mouse' })
      node.dispatchEvent(event)
    }
    click()
    await tick()
    const menu = row.closest('.lark-doc-topbar-more')
    const sub = menu.querySelector('[aria-label="更多-download"]')
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue({ left: 201, right: 374, top: 40, bottom: 68 })
    vi.spyOn(sub, 'getBoundingClientRect').mockReturnValue({ left: 80, right: 200, top: 38, bottom: 200 })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    move(menu, 200, 68)
    await vi.advanceTimersByTimeAsync(120)
    expect(vm.topbarMoreSubmenu).toBe('download')
    move(document.body, 400, 30)
    await vi.advanceTimersByTimeAsync(75)
    move(sub.querySelector('button'), 120, 48)
    await vi.advanceTimersByTimeAsync(75)
    expect(vm.topbarMoreSubmenu).toBe('download')
    move(menu, 200, 69)
    menu.querySelector('[data-topbar-more-id="follow"]').click()
    await vi.advanceTimersByTimeAsync(99)
    expect(action).toHaveBeenCalledWith(expect.objectContaining({ action: 'follow' }))
    expect(vm.topbarMoreSubmenu).toBe('download')
    await vi.advanceTimersByTimeAsync(1)
    expect(vm.topbarMoreSubmenu).toBe('')
    expect(vm.topbarMoreOpen).toBe(true)
    click()
    await tick()
    move(document.body, 400, 30)
    press(sub.querySelector('button'), 'Escape')
    click()
    await vi.advanceTimersByTimeAsync(120)
    expect(vm.topbarMoreSubmenu).toBe('download')
    click()
    await tick()
    expect(vm.topbarMoreSubmenu).toBe('')
  })
  it('版本恢复权撤销后立即关闭回收站并移除删除者', async () => {
    const provider = createMemoryVersioningProvider({ author: 'alice' })
    const session = new DocumentSession({ documentId: 'doc-1', user: { id: 'alice' }, providers: { versioning: provider },
      capabilities: { canView: true, canEdit: true, canRestoreVersion: true } })
    const { root, vm, tick } = mount({ session })
    vm.versionPanelOpen = true
    vm.versionTrashOpen = true
    vm.versionDeletedList = [{ id: 'test-trash', deletedBy: 'bob', label: '可恢复版本' }]
    await vi.waitFor(() => expect(root.querySelector('.lark-doc-version-trash')?.textContent).toContain('删除者 bob'))
    const can = session.can.bind(session)
    vi.spyOn(session, 'can').mockImplementation(capability => capability !== 'canRestoreVersion' && can(capability))
    session.emit('capabilities', { ...session.getCapabilities(), canRestoreVersion: false })
    await tick()
    expect(root.querySelector('.lark-doc-version-trash')).toBeNull()
    expect(vm.versionDeletedList).toEqual([])
  })
  it('新建保留全部混排行、图标和宿主事件，关闭早于事件派发', async () => {
    const create = vi.fn(() => expect(vm.createMenuOpen).toBe(false))
    const { vm, root, tick } = mount({}, { 'create-menu': create })
    for (const item of CREATE_MENU_ROWS.filter(row => row.kind === 'item')) {
      root.querySelector('.lark-doc-create-btn').click()
      await tick()
      const menu = root.querySelector('.lark-doc-create-menu')
      expect([...menu.firstChild.children].map(row => row.textContent)).toEqual(CREATE_MENU_ROWS.map(row => row.label || ''))
      expect(menu.querySelectorAll('[role="separator"]')).toHaveLength(1)
      expect(menu.querySelector('[role="presentation"]').textContent).toBe('文档应用')
      expect(vm.$refs.createMenuList).toBe(menu.firstChild)
      const row = menu.querySelector(`[data-create-menu-id="${item.id}"]`)
      expect(row.querySelector('.lark-doc-icon').style.width).toBe('16px')
      expect(!!row.querySelector('.lark-doc-create-menu-arrow')).toBe(!!item.arrow)
      row.click()
      await tick()
      expect(root.querySelector('.lark-doc-create-menu')).toBeNull()
      expect(create).toHaveBeenLastCalledWith({ id: item.id, label: item.label, action: item.action })
    }
    expect(create).toHaveBeenCalledTimes(11)
  })
  it('128 飞书大纲保留标题和可复制的块链接，普通跳转仍走编辑器', async () => {
    const { vm, root } = mount({ initialTitle: '项目', initialContent: '<h2 data-block-id="section_a">章节</h2><h3>小节</h3>',
      config: { layout: { compactHeader: true } } })
    root.dataset.themePreset = 'feishu'
    vm.refreshPanels()
    const links = () => [...root.querySelectorAll('.lark-doc-outline-item a')]
    await vi.waitFor(() => expect(links()).toHaveLength(3))
    expect(links()[0].getAttribute('href')).toBe('#top')
    expect(links()[1].getAttribute('href')).toBe('#share-section_a')
    const jump = vi.spyOn(vm, 'jumpHeading')
    links()[1].click()
    expect(jump).toHaveBeenCalledOnce()
    vm.outlinePending = true
    vm.refreshPanels()
    await vi.waitFor(() => expect(root.querySelector('.lark-doc-outline a[href]')).toBeNull())
    expect(root.querySelector('.lark-doc-outline-item button:last-child').disabled).toBe(true)
  })
  it('126 桌面新建菜单悬停左弹上传和导入，直接打开原生文件选择器', async () => {
    const action = Object.assign(vi.fn(), { supportedActions: ['create'], supportedCreateTypes: ['doc'] })
    const { root, tick, vm } = mount({ onDocumentAction: action, config: { layout: { compactHeader: true } } })
    root.dataset.themePreset = 'feishu'
    vm.refreshTopBar()
    const opener = root.querySelector('.lark-doc-create-btn')
    const open = () => { opener.focus(); opener.click() }
    open()
    await tick()
    const menu = root.querySelector('.lark-doc-create-menu')
    expect(menu.querySelectorAll('ul[role="menu"] > li[role="menuitem"]')).toHaveLength(11)
    expect(menu.querySelectorAll('[role="separator"]')).toHaveLength(3)
    expect([...menu.querySelectorAll('[title]')].map(n => n.title)).toEqual(['新建知识库'])
    const trigger = menu.querySelector('[data-create-menu-id="import"]')
    expect(menu.querySelector('.lark-doc-create-menu-group').hasAttribute('role')).toBe(false)
    expect(document.activeElement.dataset.createMenuId).toBe('doc')
    press(document.activeElement, 'End')
    expect(document.activeElement).toBe(trigger)
    press(trigger, 'Escape')
    await tick()
    expect(menu.isConnected).toBe(true)
    trigger.dispatchEvent(new MouseEvent('mouseenter'))
    const child = menu.querySelector('[data-create-menu-id="import-document"]')
    expect(child).not.toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    press(child, 'Escape')
    expect(document.activeElement).toBe(trigger)
    expect(child.isConnected).toBe(false)
    press(trigger, 'Enter')
    const pick = vi.spyOn(root.querySelector('input[aria-label="导入文档"]'), 'click')
    menu.querySelector('[data-create-menu-id="import-document"]').click()
    await tick()
    expect(pick).toHaveBeenCalledOnce()
    expect(action).not.toHaveBeenCalled()
    expect(menu.isConnected).toBe(false)
    open()
    await tick()
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    await tick()
    expect(menu.isConnected).toBe(false)
  })
  it('118 已声明可用类型的飞书宿主可从加号新建，仅派发受支持的类型', async () => {
    const action = Object.assign(vi.fn(() => true), { supportedActions: ['create'], supportedCreateTypes: ['doc'] })
    const { root, tick, vm } = mount({ onDocumentAction: action, config: { layout: { compactHeader: true } } })
    root.dataset.themePreset = 'feishu'
    vm.refreshTopBar()
    const button = root.querySelector('.lark-doc-create-btn')
    expect(button).not.toBeNull()
    button.click()
    await tick()
    expect(root.querySelector('[data-create-menu-id="sheet"]').disabled).toBe(true)
    root.querySelector('[data-create-menu-id="doc"]').click()
    await vi.waitFor(() => expect(action).toHaveBeenCalledWith(expect.objectContaining({ action: 'create', type: 'doc' })))
    expect(root.querySelector('.lark-doc-create-menu')).toBeNull()
  })
  it('紧凑桌面的更多菜单保留仅监听 create-menu 的宿主新建能力', async () => {
    const create = vi.fn()
    const { root, tick } = mount({ config: { layout: { compactHeader: true } } }, { 'create-menu': create })
    expect(root.querySelector('.lark-doc-create-btn')).toBeNull()
    root.querySelector('.lark-doc-more-btn').click()
    await tick()
    root.querySelector('[data-topbar-more-id="create"]').click()
    await tick()
    const doc = [...root.querySelectorAll('.lark-doc-topbar-more-submenu button')].find(button => button.textContent === '文档')
    doc.click()
    await vi.waitFor(() => expect(create).toHaveBeenCalledExactlyOnceWith({ id: 'doc', label: '文档', action: 'doc' }))
  })

  it('更多收纳主题并保留原有 23 个一级项和分发动作', async () => {
    const { vm, root, tick } = mount({ capabilities: { canManagePermission: true } })
    const action = vi.spyOn(vm, 'runTopbarMoreAction').mockImplementation(() => vm.closeTopbarMore())
    // 「关注文档更新」是开关项（role=menuitemcheckbox），走参考动作通道而不是 runTopbarMoreAction。
    const reference = vi.spyOn(vm, 'runReferenceMoreAction').mockImplementation(async () => { vm.closeTopbarMore(); return true })
    for (const item of TOPBAR_MORE_ITEMS) {
      root.querySelector('.lark-doc-more-btn').click()
      await tick()
      expect(root.querySelectorAll('.lark-doc-topbar-more-list [role="menuitem"], .lark-doc-topbar-more-list [role="menuitemcheckbox"]')).toHaveLength(TOPBAR_MORE_ITEMS.length + 1)
      expect(root.querySelector('[data-topbar-more-id="theme"]').textContent).toBe('主题')
      expect(root.querySelectorAll('.lark-doc-topbar-more-list [role="separator"]')).toHaveLength(9)
      const row = root.querySelector(`[data-topbar-more-id="${item.id}"]`)
      // 历史评论等项受运行时能力门控（远端评论服务 + canView），门控关闭时不派发动作。
      if (row.disabled) {
        expect(row.getAttribute('aria-disabled')).toBe('true')
        row.click()
        await tick()
        expect(action).not.toHaveBeenLastCalledWith(item.action, expect.objectContaining({ id: item.id }))
        vm.closeTopbarMore()
        await tick()
        continue
      }
      row.click()
      await tick()
      if (item.kind === 'switch') {
        // 开关项：原地翻开关并写 documentBusiness，菜单不关（飞书同款），所以直接收菜单再继续。
        expect(reference).toHaveBeenLastCalledWith(item.id, undefined, expect.anything())
        vm.closeTopbarMore()
        await tick()
        continue
      }
      if (item.kind !== 'submenu') {
        expect(action).toHaveBeenLastCalledWith(item.action, expect.objectContaining({ id: item.id }))
        continue
      }
      expect(vm.topbarMoreSubmenu).toBe(item.id)
      // 「文档小组件」的子面板来自 documentWidgetItems（本用例没装小组件 ⇒ 空），不在静态表里。
      const entries = (TOPBAR_MORE_SUBPANELS[item.id] || []).filter(entry => entry.kind !== 'divider')
      for (const entry of entries) {
        const submenu = root.querySelector('.lark-doc-topbar-more-submenu')
        expect(submenu.closest('.lark-doc-topbar-more')).not.toBeNull()
        expect(submenu.getAttribute('aria-label')).toBe(`更多-${item.id}`)
        const row = [...submenu.querySelectorAll('button')].find(button => button.textContent === entry.label)
        row.click()
        await tick()
        if (entry.kind === 'switch') {
          expect(row.getAttribute('aria-checked')).toBe('true')
          expect(row.querySelector('.is-on')).not.toBeNull()
          expect(vm.topbarMoreOpen).toBe(true)
        } else {
          // 子面板项的载荷会在静态表之上补运行时态（页宽三档补 `checked`），
          // 所以不能拿冻结的静态 entry 做全等，只校验静态字段都在。
          expect(action).toHaveBeenLastCalledWith(entry.action, expect.objectContaining(entry))
          vm.topbarMoreOpen = true
          vm.topbarMoreSubmenu = item.id
          await tick()
        }
      }
      vm.closeTopbarMore()
      await tick()
    }
  })

  it('页宽子面板渲染成「提示行 + 三张线形预览卡」，选中态来自 widthMode', async () => {
    const { vm, root, tick } = mount({})
    vm.topbarMoreOpen = true
    vm.topbarMoreSubmenu = 'width'
    await tick()
    const submenu = root.querySelector('.lark-doc-topbar-more-submenu')
    // 桌面端走卡片网格；`is-width-settings` 只留给窄屏的单列列表。
    expect(submenu.classList.contains('is-width-cards')).toBe(true)
    expect(submenu.classList.contains('is-width-settings')).toBe(false)
    expect(submenu.querySelector('.lark-doc-topbar-more-width-tip').textContent).toBe('为当前窗口选择合适页宽')
    const cards = [...submenu.querySelectorAll('.lark-doc-topbar-more-width-card')]
    expect(cards.map(card => card.textContent)).toEqual(['默认', '较宽', '全宽'])
    expect(cards.map(card => card.getAttribute('role'))).toEqual(['menuitemradio', 'menuitemradio', 'menuitemradio'])
    // 默认 widthMode = standard ⇒ 只有第一张是选中态（飞书无 aria，我们照既有约定给 menuitemradio）。
    expect(cards.map(card => card.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false'])
    // 线形预览的 4 条线是纯几何：宽度走 style、末线补 margin-right，不进 textContent。
    const lineStyle = card => [...card.querySelectorAll('.lark-doc-topbar-more-width-card-line')].map(line => `${line.style.width}/${line.style.marginRight || '0'}`)
    expect(lineStyle(cards[0])).toEqual(['20px/0', '20px/0', '20px/0', '16px/4px'])
    expect(lineStyle(cards[1])).toEqual(['28px/0', '28px/0', '28px/0', '22px/6px'])
    expect(lineStyle(cards[2])).toEqual(['38px/0', '38px/0', '38px/0', '26px/12px'])
    // 全宽卡的预览底多一层左右各 4 的内衬（jsdom 会把 `0 4px` 规范化成 `0px 4px`）。
    expect(cards[2].querySelector('.lark-doc-topbar-more-width-card-icon').style.padding).toBe('0px 4px')
    expect(cards[0].querySelector('.lark-doc-topbar-more-width-card-icon').style.padding).toBe('')
    // 卡片不能带行内 100% 宽度（那会把 56 宽的格子撑满面宽）。
    expect(cards[0].style.width).toBe('')
    vm.closeTopbarMore()
    await tick()
  })

  it('更多仍执行内置能力并保留两个开关和未内置动作的宿主事件', async () => {
    const emitted = vi.fn()
    const duplicate = vi.fn()
    const { vm, root, tick } = mount({}, { 'topbar-more': emitted, 'duplicate-document': duplicate })
    const cases = [
      ['slides', 'toggleSlides', []], ['find', 'openSearch', ['replace']],
      ['width.standard', 'setWidthMode', ['standard']], ['width.wide', 'setWidthMode', ['wide']], ['width.full', 'setWidthMode', ['full']],
      ['export.word', 'openExportDialog', ['word']], ['export.pdf', 'openExportDialog', ['pdf']], ['export.markdown', 'openExportDialog', ['markdown']],
      ['version.open', 'openVersionPanel', []],
      ['permission.manage', 'openCollaboratorManage', []], ['permission.settings', 'openPermissionDialog', []], ['print', 'printDocument', []],
    ]
    for (const [action, method, args] of cases) {
      const spy = vi.spyOn(vm, method).mockImplementation(() => {})
      vm.topbarMoreOpen = true
      vm.runTopbarMoreAction(action, {})
      expect(spy).toHaveBeenCalledWith(...args)
      expect(vm.topbarMoreOpen).toBe(false)
      spy.mockRestore()
    }
    vm.runTopbarMoreAction('duplicate', {})
    expect(duplicate).toHaveBeenCalledWith(expect.objectContaining({ document: vm.editor.getJSON() }))
    root.querySelector('.lark-doc-more-btn').click()
    await tick()
    root.querySelector('[data-topbar-more-id="more"]').dispatchEvent(new MouseEvent('mouseenter'))
    await tick()
    // 「更多」子面板里的开关（显示引用列表 / 在段落前显示作者 / 设为离线可使用）；一级项里的「关注文档更新」也是 menuitemcheckbox，故限定子面板范围。
    // 第 125/127 版起子面板多出「显示引用列表」开关（走引用可见性回调），这里按文案定位两个宿主事件开关，不按下标。
    const switches = [...root.querySelectorAll('.lark-doc-topbar-more-submenu [role="menuitemcheckbox"]')]
    const switchByLabel = label => switches.find(node => node.querySelector('.lark-doc-topbar-more-item-label')?.textContent === label)
    expect(switches.map(node => node.querySelector('.lark-doc-topbar-more-item-label')?.textContent))
      .toEqual(['显示引用列表', '在段落前显示作者', '设为离线可使用'])
    switchByLabel('在段落前显示作者').click()
    switchByLabel('设为离线可使用').click()
    await tick()
    expect(emitted).toHaveBeenCalledWith({ action: 'more.show-author', on: true })
    expect(emitted).toHaveBeenCalledWith({ action: 'more.offline', on: true })
    expect(vm.topbarMoreOpen).toBe(true)
    root.querySelector('[data-topbar-more-id="history"]').click()
    expect(emitted).toHaveBeenCalledWith(expect.objectContaining({ action: 'history' }))
  })

  it('菜单保留测量 ref、禁用语义、键盘导航和单层 Esc', async () => {
    const { vm, root, tick, nativeHost } = mount()
    root.querySelector('.lark-doc-more-btn').click()
    await tick()
    const menu = vm.$refs.topbarMoreMenu
    vi.spyOn(menu, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 100, right: 280, width: 180, height: 300 })
    vm.topbarMoreAnchor = { left: 300, right: 328, top: 10, bottom: 38 }
    vm.measureTopbarMore()
    await tick()
    expect(menu.style.left).toBe('148px')
    expect(menu.style.top).toBe('42px')
    press(menu, 'Home')
    expect(document.activeElement.dataset.topbarMoreId).toBe('width')
    press(document.activeElement, 'End')
    expect(document.activeElement.dataset.topbarMoreId).toBe('theme')
    vm.linkHoverOpen = true
    const event = press(document.activeElement, 'Escape')
    await tick()
    expect(event.defaultPrevented).toBe(true)
    expect(vm.topbarMoreOpen).toBe(false)
    expect(vm.linkHoverOpen).toBe(true)
    expect(document.activeElement).toBe(root.querySelector('.lark-doc-more-btn'))
    nativeHost.state.sessionInstance._capabilities.canExport = false
    vm.$forceUpdate()
    root.querySelector('.lark-doc-more-btn').click()
    await tick()
    const exportRow = root.querySelector('[data-topbar-more-id="download-as"]')
    expect(exportRow.disabled).toBe(true)
    expect(exportRow.getAttribute('data-capability')).toBe('canExport')
    expect(exportRow.getAttribute('aria-disabled')).toBe('true')
    exportRow.click()
    expect(vm.topbarMoreSubmenu).toBe('')
    vm.setMode('read')
    await tick()
    expect(root.querySelector('.lark-doc-create-btn').disabled).toBe(true)
    expect(root.querySelector('[data-topbar-more-id="delete"]').disabled).toBe(true)
  })

  it('统一链接工具通过真实视图、复制、编辑删除与只读保护保持接线', async () => {
    const href = `${window.location.origin}/native-link-views`
    const { vm, root, tick } = mount({ initialContent: `<p data-block-id="native-link">前文<a href="${href}">链接文案</a>后文</p>` })
    const openTools = async () => {
      await vi.dynamicImportSettled()
      const target = root.querySelector('.ProseMirror [data-type="bookmark"], .ProseMirror [data-type="link-embed"], .ProseMirror a')
      expect(target).toBeTruthy()
      target.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      await tick()
      const tools = root.querySelector('.lark-doc-link-tools')
      expect(tools).toBeTruthy()
      expect(root.querySelectorAll('.lark-doc-link-tools')).toHaveLength(1)
      expect(root.querySelector('.lark-doc-link-hover-card')).toBeNull()
      return tools
    }
    let tools = await openTools()
    expect(tools.querySelector('a').textContent).toBe(href)
    expect(tools.querySelector('a').rel).toBe('noopener noreferrer')
    for (const mode of [...LINK_VIEW_MODES, { id: 'title' }]) {
      tools.querySelector('.lark-doc-link-view-trigger').click()
      const row = tools.querySelector(`[data-view="${mode.id}"]`)
      expect(row.hidden).toBe(false)
      row.click()
      await tick()
      const json = vm.editor.getJSON()
      if (mode.id === 'card') expect(json.content.some(n => n.type === 'bookmark' && n.attrs.url === href)).toBe(true)
      else if (mode.id === 'preview') expect(json.content.some(n => n.type === 'linkEmbed' && n.attrs.href === href && n.attrs.view === 'preview')).toBe(true)
      else {
        const links = []
        vm.editor.state.doc.descendants(node => { links.push(...node.marks.filter(mark => mark.type.name === 'link')) })
        expect(links.some(mark => mark.attrs.href === href && (mark.attrs.linkView || 'title') === mode.id)).toBe(true)
      }
      expect(vm.editor.getText()).toContain('前文')
      expect(vm.editor.getText()).toContain('后文')
      tools = await openTools()
    }
    const copy = vi.spyOn(vm, 'copyShareText').mockResolvedValue(true)
    vi.spyOn(vm, 'shareDocumentLink').mockReturnValue('https://local.test/document')
    for (const label of ['复制原始网页链接', '复制链接']) {
      tools.querySelector('[aria-label="更多链接操作"]').click()
      const row = [...tools.querySelectorAll('[role="menuitem"]')].find(e => e.textContent === label)
      row.click()
      await settle(vm)
      if (label === '复制原始网页链接') expect(copy).toHaveBeenLastCalledWith(href)
      else expect(copy.mock.calls.at(-1)[0]).toMatch(/^https:\/\/local\.test\/document#share-/)
      tools = await openTools()
    }
    vm.setMode('read'); await tick(); tools = await openTools()
    const readonly = vm.editor.getJSON()
    for (const label of ['编辑链接', '移除链接']) {
      const control = tools.querySelector(`[aria-label="${label}"]`)
      expect(control.hidden).toBe(true)
      control.click()
    }
    expect(vm.editor.getJSON()).toEqual(readonly)
    press(tools, 'Escape'); await tick()
    expect(root.querySelector('.lark-doc-link-tools')).toBeNull()
    vm.setMode('edit'); await tick(); tools = await openTools()
    const originalTitle = root.querySelector('.ProseMirror a').textContent
    tools.querySelector('[aria-label="编辑链接"]').click()
    // 链接对话框是惰性模块（dynamic import），需等首次加载完成后再断言。
    await vi.waitFor(() => expect(root.querySelector('[aria-label="链接地址"]')).not.toBeNull())
    const address = root.querySelector('[aria-label="链接地址"]'), title = root.querySelector('[aria-label="链接文本"]')
    expect(address.value).toBe(href)
    expect(title.value).toBe(originalTitle)
    title.value = '已编辑链接'; title.dispatchEvent(new Event('input', { bubbles: true }))
    address.value = `${href}-edited`; address.dispatchEvent(new Event('input', { bubbles: true }))
    const confirm = root.querySelector('.lark-doc-link-dialog-apply')
    expect(confirm.disabled).toBe(false)
    confirm.click(); await tick()
    expect(root.querySelector('.ProseMirror a').getAttribute('href')).toBe(`${href}-edited`)
    expect(root.querySelector('.ProseMirror a').textContent).toBe('已编辑链接')
    tools = await openTools()
    const before = vm.editor.getJSON(), text = vm.editor.getText()
    tools.querySelector('[aria-label="移除链接"]').click()
    await tick()
    expect(root.querySelector('.ProseMirror a')).toBeNull()
    expect(vm.editor.getText()).toBe(text)
    expect(vm.editor.getJSON().content.map(n => n.attrs.blockId)).toEqual(before.content.map(n => n.attrs.blockId))
  })

  it('确认框完整保留勾选、回调、Promise、三条取消通路与卸载结算', async () => {
    const { vm, root, tick, renderer, handle } = mount()
    const accept = vi.fn(checked => { expect(vm.confirmOpen).toBe(false); expect(checked).toBe(true) })
    const result = vm.confirmDialog({ title: '<img src=x>', body: '操作说明', extra: '不再提示', confirmText: '继续', cancelText: '返回', onConfirm: accept })
    await tick()
    expect(root.querySelector('.lark-doc-confirm-title').textContent).toBe('<img src=x>')
    expect(root.querySelector('.lark-doc-confirm-title img')).toBeNull()
    expect(down(root.querySelector('.lark-doc-confirm-extra')).defaultPrevented).toBe(true)
    await tick()
    expect(root.querySelector('.lark-doc-confirm-extra').getAttribute('aria-pressed')).toBe('true')
    expect(down(root.querySelector('.lark-doc-confirm-btn.is-primary')).defaultPrevented).toBe(true)
    await expect(result).resolves.toBe(true)
    expect(accept).toHaveBeenCalledTimes(1)
    for (const close of [
      () => down(root.querySelector('.lark-doc-confirm-btn.is-plain')),
      () => down(root.querySelector('.lark-doc-confirm-mask')),
      () => press(root.querySelector('.lark-doc-confirm-btn'), 'Escape'),
    ]) {
      const pending = vm.confirmDialog({ onConfirm: accept })
      vm.relationOpen = true
      await tick()
      close()
      await expect(pending).resolves.toBe(false)
      expect(vm.relationOpen).toBe(true)
    }
    const replaced = vm.confirmDialog({})
    const pending = vm.confirmDialog({})
    await expect(replaced).resolves.toBe(false)
    renderer.destroy(handle)
    await expect(pending).resolves.toBe(false)
    expect(vm.$refs.codeLangInput).toBeUndefined()
    expect(vm.$refs.createMenu).toBeUndefined()
  })

  it('关联表格保留异步两步选择、返回、选中摘要和插入动作', async () => {
    const listBases = vi.fn(async () => [{ appToken: 'base-1', name: '项目', ownerName: '作者' }])
    const listTables = vi.fn(async () => [{ tableId: 'table-1', name: '任务' }])
    registerExternalProvider({ name: 'bitable', handlers: { listBases, listTables } })
    const confirmed = vi.fn()
    const { vm, root, tick } = mount({}, { 'relation-bitable-confirmed': confirmed })
    const run = vi.spyOn(vm, 'run').mockImplementation(() => expect(vm.relationOpen).toBe(false))
    vm.openRelationBitable()
    await tick()
    expect(root.querySelector('.lark-doc-relation-body').getAttribute('aria-busy')).toBe('true')
    await settle(vm)
    expect(root.querySelector('.lark-doc-relation-item-owner').textContent).toBe('所有者: 作者')
    expect(down(root.querySelector('.lark-doc-relation-item')).defaultPrevented).toBe(true)
    await settle(vm)
    expect(listTables).toHaveBeenCalledWith({ appToken: 'base-1' })
    down(root.querySelector('.lark-doc-relation-back'))
    await tick()
    expect(vm.relationStep).toBe('base')
    press(root.querySelector('.lark-doc-relation-item'), 'Enter')
    await settle(vm)
    down(root.querySelector('.lark-doc-relation-item'))
    await tick()
    expect(root.querySelector('.lark-doc-relation-selection').textContent).toBe('已选：项目 / 任务')
    expect(root.querySelector('.lark-doc-relation-btn.is-primary').disabled).toBe(false)
    down(root.querySelector('.lark-doc-relation-btn.is-primary'))
    expect(run).toHaveBeenCalledWith('setBitable', expect.objectContaining({ reference: { appToken: 'base-1', tableId: 'table-1', name: '任务' } }))
    expect(confirmed).toHaveBeenCalledWith({ appToken: 'base-1', tableId: 'table-1' })
  })

  it.each(['missing', 'empty', 'error'])('关联表格的 %s 状态可解释，取消和 Esc 不插入', async status => {
    if (status !== 'missing') registerExternalProvider({ name: 'bitable', handlers: { listBases: status === 'error' ? async () => { throw new Error('加载失败') } : async () => [] } })
    const { vm, root, tick } = mount()
    const run = vi.spyOn(vm, 'run')
    for (const close of [
      () => down(root.querySelector('.lark-doc-relation-mask')),
      () => down(root.querySelector('.lark-doc-relation-btn.is-plain')),
      () => press(root.querySelector('.lark-doc-relation-btn'), 'Escape'),
    ]) {
      vm.openRelationBitable()
      await settle(vm)
      expect(root.querySelector('.lark-doc-relation-empty').textContent).toContain(status === 'missing' ? '尚未接入' : status === 'empty' ? '还没有' : '加载失败')
      expect(root.querySelector('.lark-doc-relation-btn.is-primary').disabled).toBe(true)
      close()
      await tick()
      expect(vm.relationOpen).toBe(false)
    }
    expect(run).not.toHaveBeenCalled()
  })

  it('代码块通过信号打开原生语言选择器，搜索、键盘、鼠标与卸载退订均有效', async () => {
    const { vm, root, editor, tick, renderer, handle } = mount({ initialContent: '<pre><code>const value = 1</code></pre>' })
    const rect = { left: 100, right: 200, top: 100, bottom: 130 }
    requestCodeLangPicker({ editor: {}, pos: 0, language: 'plaintext', rect })
    await tick()
    expect(vm.codeLangOpen).toBe(false)
    requestCodeLangPicker({ editor, pos: 0, language: 'plaintext', rect, diagramEnabled: false })
    await tick()
    const input = root.querySelector('.lark-doc-code-lang-search-input')
    expect(vm.$refs.codeLangInput).toBe(input)
    expect(document.activeElement).toBe(input)
    expect(root.querySelectorAll('[role="option"]')).toHaveLength(71)
    input.value = 'java'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await tick()
    expect(root.querySelectorAll('[role="option"]')).toHaveLength(2)
    press(input, 'ArrowUp')
    expect(root.querySelector('.is-cursor .lark-doc-code-lang-text').textContent).toBe('JavaScript')
    press(input, 'Enter')
    await tick()
    expect(editor.state.doc.firstChild.attrs.language).toBe('javascript')
    expect(editor.state.doc.textContent).toBe('const value = 1')
    expect(vm.codeLangOpen).toBe(false)
    requestCodeLangPicker({ editor, pos: 0, language: 'javascript', rect })
    await tick()
    input.value = 'zzzz'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await tick()
    expect(root.querySelectorAll('[role="option"]')).toHaveLength(0)
    expect(() => press(input, 'Enter')).not.toThrow()
    vm.setCodeLangQuery('plain')
    await tick()
    root.querySelector('[role="option"]').click()
    expect(editor.state.doc.firstChild.attrs.language).toBe('plaintext')
    requestCodeLangPicker({ editor, pos: 0, language: 'plaintext', rect })
    await tick()
    vm.topbarMoreOpen = true
    press(input, 'Escape')
    expect(vm.codeLangOpen).toBe(false)
    expect(vm.topbarMoreOpen).toBe(true)
    renderer.destroy(handle)
    requestCodeLangPicker({ editor, pos: 0, language: 'go', rect })
    expect(root.querySelector('.lark-doc-code-lang')).toBeNull()
    expect(vm._codeLangOff).toBeNull()
  })

  it('扩展浮层只挂摘自己的节点，不影响共享宿主的其它 UI', () => {
    const host = document.createElement('div')
    const sibling = document.createElement('aside')
    host.appendChild(sibling)
    const ui = createExtendedOverlays({ host })
    ui.update({ confirmOpen: true, relationOpen: true, linkHoverOpen: true, codeLangOpen: true })
    expect(host.children).toHaveLength(5)
    ui.update({})
    expect([...host.children]).toEqual([sibling])
    ui.destroy()
    expect([...host.children]).toEqual([sibling])
  })
})
