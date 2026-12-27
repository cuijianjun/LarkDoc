// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTopBar } from '../../src/ui/topBar'
import { TRANSLATION_LANGUAGES } from '../../src/ui/translationLanguages'

const mounted = []
const originalWidth = window.innerWidth
afterEach(() => {
  mounted.splice(0).reverse().forEach(ui => ui.destroy())
  document.body.replaceChildren()
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth })
})

function fixture() {
  const host = document.createElement('section')
  host.className = 'lark-doc'
  document.body.appendChild(host)
  const actions = {
    open: vi.fn(), close: vi.fn(), toggleLanguageMenu: vi.fn(), closeLanguageMenu: vi.fn(),
    selectLanguage: vi.fn(), openPreferences: vi.fn(), insertAll: vi.fn(),
  }
  const closeOtherTopbarPopups = vi.fn()
  let current = { title: 'Docker 本地协作文档', compactHeader: true, headerVisible: true }
  let translation = null
  const ui = createTopBar({ host, overlayHost: host, handlers: { closeOtherTopbarPopups } })
  const paint = () => ui.update(translation ? { ...current, translationMode: { ...translation, actions } } : current)
  paint(); mounted.push(ui)
  // 顶栏隐藏时 `el` 会被从 host 摘除，夹具先留存动作区节点，便于断言摘除结果。
  const headerActionsEl = host.querySelector('.lark-doc-header-actions')
  const headerActions = () => headerActionsEl
  const controls = () => Array.from(headerActions().children)
    .filter(node => node.classList.contains('lark-doc-translation-insert-all') || node.classList.contains('lark-doc-translation-language') ||
      node.classList.contains('lark-doc-translation-exit') || node.classList.contains('lark-doc-translation-settings'))
  const menu = () => host.querySelector('.lark-doc-translation-menu')
  return {
    host, ui, actions, closeOtherTopbarPopups, headerActions, controls, menu,
    set(patch) { current = { ...current, ...patch }; paint() },
    setTranslation(patch) {
      translation = { open: false, language: 'en', menuOpen: false, display: 'only', ...(translation || {}), ...patch }
      paint()
    },
    clearTranslation() { translation = null; paint() },
  }
}

describe('翻译态顶栏（FR-616 / FR-617 / FR-620 / FR-621）', () => {
  it('非翻译态不渲染四控件，缺省 translationMode 也无回归', () => {
    const { host, controls, headerActions } = fixture()
    expect(controls()).toEqual([])
    expect(host.querySelector('.is-translation-mode')).toBeNull()
    expect(headerActions().querySelector('.lark-doc-notify-btn')).not.toBeNull()
    expect(headerActions().querySelector('.lark-doc-more-btn')).not.toBeNull()
  })

  it('进入翻译态：四控件按固定顺序插在动作区前部，既有节点按裁定隐藏', () => {
    const { host, headerActions, controls, setTranslation } = fixture()
    setTranslation({ open: true, language: 'en' })
    expect(host.querySelector('header.lark-doc-topbar.is-translation-mode')).not.toBeNull()
    const list = controls()
    expect(list.map(node => node.className)).toEqual([
      'lark-doc-translation-insert-all', 'lark-doc-translation-language',
      'lark-doc-translation-exit', 'lark-doc-translation-settings',
    ])
    expect(headerActions().firstElementChild).toBe(list[0])
    expect(list[0].textContent).toBe('插入全部译文')
    expect(list[1].textContent).toBe('英语')
    expect(list[1].getAttribute('aria-label')).toBe('翻译语言：英语')
    expect(list[1].getAttribute('aria-haspopup')).toBe('listbox')
    expect(list[1].getAttribute('aria-expanded')).toBe('false')
    expect(list[2].textContent).toBe('退出')
    expect(list[3].getAttribute('aria-label')).toBe('翻译偏好')
    expect(list[3].querySelector('svg')).not.toBeNull()
    expect(headerActions().querySelector('.lark-doc-notify-btn')).toBeNull()
    const more = headerActions().querySelector('.lark-doc-more-btn')
    if (more) expect(more.style.display).toBe('none')
    expect(host.querySelector('.lark-doc-title-wrap')?.style.display ?? 'none').toBe('none')
  })

  it('四控件点击分别路由到翻译态动作', () => {
    const { controls, actions, setTranslation } = fixture()
    setTranslation({ open: true, language: 'en' })
    const [insertAll, language, exit, settings] = controls()
    insertAll.click()
    expect(actions.insertAll).toHaveBeenCalledOnce()
    language.click()
    expect(actions.toggleLanguageMenu).toHaveBeenCalledOnce()
    exit.click()
    expect(actions.close).toHaveBeenCalledOnce()
    settings.click()
    expect(actions.openPreferences).toHaveBeenCalledOnce()
  })

  it('打开语言下拉先关闭其它顶栏弹层（互斥）', () => {
    const { controls, actions, closeOtherTopbarPopups, setTranslation } = fixture()
    setTranslation({ open: true, language: 'en' })
    controls()[1].click()
    expect(closeOtherTopbarPopups).toHaveBeenCalledWith('translation')
    expect(actions.toggleLanguageMenu).toHaveBeenCalledOnce()
  })

  it('语言下拉 24 项固定顺序，英语当前项蓝字 + ✓', () => {
    const { menu, controls, setTranslation } = fixture()
    setTranslation({ open: true, language: 'en', menuOpen: true })
    const el = menu()
    expect(el).not.toBeNull()
    expect(el.getAttribute('role')).toBe('listbox')
    expect(el.getAttribute('aria-label')).toBe('翻译语言')
    expect(controls()[1].getAttribute('aria-expanded')).toBe('true')
    expect(controls()[1].getAttribute('aria-controls')).toBe(el.id)
    const rows = Array.from(el.children)
    expect(rows).toHaveLength(24)
    expect(rows.map(row => row.dataset.languageCode)).toEqual(TRANSLATION_LANGUAGES.map(([code]) => code))
    expect(rows.map(row => row.textContent)).toEqual([
      '简体中文', '英语', '日语', '泰语', '印地语', '印度尼西亚语', '繁体中文', '法语', '西班牙语', '葡萄牙语',
      '韩语', '越南语', '俄语', '德语', '意大利语', '阿拉伯语', '波兰语', '菲律宾语', '马来语', '土耳其语',
      '匈牙利语', '缅甸语', '孟加拉语', '高棉文',
    ])
    const current = rows.find(row => row.dataset.languageCode === 'en')
    expect(current.classList.contains('is-current')).toBe(true)
    expect(current.getAttribute('aria-selected')).toBe('true')
    expect(current.querySelector('.lark-doc-translation-menu-check svg')).not.toBeNull()
    expect(rows.filter(row => row.classList.contains('is-current'))).toEqual([current])
    expect(rows.filter(row => row.querySelector('.lark-doc-translation-menu-check'))).toEqual([current])
    for (const row of rows) {
      expect(row.getAttribute('role')).toBe('option')
      if (row !== current) {
        expect(row.getAttribute('aria-selected')).toBe('false')
        expect(row.classList.contains('is-current')).toBe(false)
      }
    }
  })

  it('点击语言项回传 language code 并归还焦点到触发按钮', () => {
    const { menu, controls, actions, setTranslation } = fixture()
    setTranslation({ open: true, language: 'en', menuOpen: true })
    const row = Array.from(menu().children).find(node => node.dataset.languageCode === 'ja')
    row.click()
    expect(actions.selectLanguage).toHaveBeenCalledWith('ja')
    expect(document.activeElement).toBe(controls()[1])
  })

  it('切换语言后按钮文案跟随，菜单当前项跟随', () => {
    const { menu, controls, setTranslation } = fixture()
    setTranslation({ open: true, language: 'en', menuOpen: true })
    setTranslation({ language: 'ja' })
    expect(controls()[1].textContent).toBe('日语')
    expect(controls()[1].getAttribute('aria-label')).toBe('翻译语言：日语')
    const current = Array.from(menu().children).filter(row => row.classList.contains('is-current'))
    expect(current.map(row => row.dataset.languageCode)).toEqual(['ja'])
    expect(current[0].querySelector('.lark-doc-translation-menu-check svg')).not.toBeNull()
  })

  it('下拉滚轮无效（wheel 被吞掉）', () => {
    const { menu, setTranslation } = fixture()
    setTranslation({ open: true, language: 'en', menuOpen: true })
    const el = menu()
    const wheel = typeof window.WheelEvent === 'function'
      ? new window.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120 })
      : Object.assign(new Event('wheel', { bubbles: true, cancelable: true }), { deltaY: 120 })
    el.dispatchEvent(wheel)
    expect(wheel.defaultPrevented).toBe(true)
  })

  it('点击外部与 Escape 关闭下拉，Escape 焦点归还触发按钮', () => {
    const { menu, controls, actions, setTranslation } = fixture()
    setTranslation({ open: true, language: 'en', menuOpen: true })
    expect(menu()).not.toBeNull()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(actions.closeLanguageMenu).toHaveBeenCalledTimes(1)
    setTranslation({ menuOpen: false })
    expect(menu()).toBeNull()
    setTranslation({ menuOpen: true })
    const selected = menu().querySelector('[aria-selected="true"]')
    selected.focus()
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    document.dispatchEvent(escape)
    expect(actions.closeLanguageMenu).toHaveBeenCalledTimes(2)
    expect(escape.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(controls()[1])
  })

  it('下拉内键盘上下/首尾移动焦点，Tab 收回到触发按钮并关闭', () => {
    const { menu, controls, actions, setTranslation } = fixture()
    setTranslation({ open: true, language: 'en', menuOpen: true })
    const rows = Array.from(menu().children)
    rows[1].focus()
    const press = (target, key) => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    press(rows[1], 'ArrowDown')
    expect(document.activeElement).toBe(rows[2])
    press(rows[2], 'ArrowUp')
    expect(document.activeElement).toBe(rows[1])
    press(rows[1], 'End')
    expect(document.activeElement).toBe(rows[23])
    press(rows[23], 'ArrowDown')
    expect(document.activeElement).toBe(rows[23])
    press(rows[23], 'Home')
    expect(document.activeElement).toBe(rows[0])
    press(rows[0], 'Tab')
    expect(actions.closeLanguageMenu).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(controls()[1])
  })

  it('退出翻译态后回到原视图：四控件摘除、类名与既有节点恢复', () => {
    const { host, headerActions, controls, menu, setTranslation } = fixture()
    setTranslation({ open: true, language: 'en', menuOpen: true })
    expect(controls()).toHaveLength(4)
    expect(menu()).not.toBeNull()
    setTranslation({ open: false, menuOpen: false })
    expect(controls()).toEqual([])
    expect(menu()).toBeNull()
    expect(host.querySelector('.is-translation-mode')).toBeNull()
    expect(headerActions().querySelector('.lark-doc-notify-btn')).not.toBeNull()
    const more = headerActions().querySelector('.lark-doc-more-btn')
    if (more) expect(more.style.display).toBe('')
  })

  it('顶栏隐藏时即使翻译态 open 也不渲染控件', () => {
    const { controls, set, setTranslation } = fixture()
    setTranslation({ open: true })
    expect(controls()).toHaveLength(4)
    set({ headerVisible: false })
    expect(controls()).toEqual([])
  })

  it('版本预览态与翻译态互斥：预览打开时不进入翻译顶栏', () => {
    const host2 = document.createElement('section'); host2.className = 'lark-doc'; document.body.appendChild(host2)
    const ui2 = createTopBar({ host: host2, overlayHost: host2 }); mounted.push(ui2)
    ui2.update({
      title: '文档', compactHeader: true, headerVisible: true,
      versionPreview: { open: true, title: '版本一', name: '版本一', ready: true },
      translationMode: {
        open: true, language: 'en', menuOpen: false, display: 'only',
        actions: {
          open: vi.fn(), close: vi.fn(), closeLanguageMenu: vi.fn(), toggleLanguageMenu: vi.fn(),
          selectLanguage: vi.fn(), openPreferences: vi.fn(), insertAll: vi.fn(),
        },
      },
    })
    expect(host2.querySelector('.lark-doc-translation-insert-all')).toBeNull()
    expect(host2.querySelector('.lark-doc-topbar.is-version-preview')).not.toBeNull()
    expect(host2.querySelector('.lark-doc-topbar.is-translation-mode')).toBeNull()
  })

  it('destroy 不抛错且清理翻译态节点', () => {
    const { ui, controls, setTranslation } = fixture()
    setTranslation({ open: true, language: 'en', menuOpen: true })
    ui.destroy()
    expect(controls()).toEqual([])
  })
})

it('143 桌面译态有独立八项操作，举报不触发，退出清理', () => {
  const { host, actions, setTranslation, clearTranslation } = fixture()
  host.dataset.themePreset = 'feishu'
  actions.find = vi.fn()
  setTranslation({ open: true })
  const more = host.querySelector('[aria-label="翻译更多操作"]')
  expect(more).toBeTruthy()
  const items = () => [...host.querySelectorAll('.lark-doc-translation-more [role=menuitem]')]
  more.click()
  expect(items().map(item => item.textContent)).toEqual(['查找', '添加到"置顶"', '添加到收藏', '退出翻译', '翻译为', '翻译偏好', '另存为文档', '举报'])
  expect(items()[1].disabled).toBe(true)
  expect(items()[7].disabled).toBe(true)
  items()[0].click()
  expect(actions.find).toHaveBeenCalledOnce()
  more.click()
  items()[4].click()
  expect(actions.toggleLanguageMenu).toHaveBeenCalledOnce()
  more.click()
  items()[3].click()
  expect(actions.close).toHaveBeenCalledOnce()
  clearTranslation()
  expect(more.isConnected).toBe(false)
  expect(items()).toHaveLength(0)
})

it('144 另存译文只读位置，确认不关闭，取消及迟到响应不写文档', async () => {
  const { host, actions, setTranslation, clearTranslation } = fixture()
  host.dataset.themePreset = 'feishu'
  actions.locations = vi.fn(async () => [{ id: 'one', name: '项目', parentId: null }, { id: 'two', name: '任务', parentId: 'one' }])
  setTranslation({ open: true })
  const open = () => {
    host.querySelector('[aria-label="翻译更多操作"]').click()
    host.querySelectorAll('.lark-doc-translation-more button')[6].click()
    return host.querySelector('dialog[aria-label="另存为文档"]')
  }
  const dialog = open()
  await vi.waitFor(() => expect(dialog.querySelector('[data-location="one"]')).toBeTruthy())
  dialog.querySelector('[data-location="one"]').click()
  expect(dialog.textContent).toContain('任务')
  const button = name => [...dialog.querySelectorAll('button')].find(row => row.textContent === name)
  button('与我分享').click()
  expect(dialog.textContent).toContain('当前列表暂无内容')
  vi.useFakeTimers()
  try {
    button('确定').click()
    const notice = dialog.querySelector('.lark-doc-toast-stack [role=alert]')
    expect(notice.textContent).toContain('无法创建到该位置')
    vi.advanceTimersByTime(3000)
    expect(notice.textContent).toBe('')
  } finally { vi.useRealTimers() }
  expect(dialog.isConnected).toBe(true)
  button('取消').click()
  expect(dialog.isConnected).toBe(false)
  let release
  actions.locations = () => new Promise(resolve => { release = resolve })
  const stale = open()
  clearTranslation()
  release([{ id: 'old', name: '旧文档' }])
  await Promise.resolve()
  expect(stale.isConnected).toBe(false)
  expect(stale.textContent).not.toContain('旧文档')
  expect(actions.insertAll).not.toHaveBeenCalled()
})
