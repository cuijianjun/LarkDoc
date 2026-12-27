// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { LarkDoc } from '../../src/LarkDoc'
import { createLarkDocConfig } from '../../src/components/lark-doc/larkDocConfig'
import { HELP_MENU_ITEMS } from '../../src/ui/shortcutGroups'

const mounted = []

function mount(options = {}, parent = document.body) {
  const element = document.createElement('div')
  parent.appendChild(element)
  const doc = new LarkDoc({ element, content: '<p>正文</p>', storage: 'none', ...options })
  mounted.push({ element, doc })
  return { element, doc }
}

function openMenu(element) {
  element.querySelector('.lark-doc-help-fab').click()
  return [...element.querySelectorAll('.lark-doc-help-menu [role="menuitem"]')]
}

afterEach(() => {
  mounted.splice(0).forEach(({ doc, element }) => { doc.destroy(); element.remove() })
  vi.restoreAllMocks()
})

describe('帮助菜单配置', () => {
  it('默认隐藏帮助入口，显式开启后保留原有菜单，配置数组不共享引用', () => {
    const config = createLarkDocConfig()
    expect(config.help).toMatchObject({ enabled: false, items: HELP_MENU_ITEMS.map(item => item.id), onAction: null })
    config.help.items.pop()
    const { element: defaults } = mount()
    expect(defaults.querySelector('.lark-doc-help-fab, button[aria-label="快捷键帮助"]')).toBeNull()
    const event = new KeyboardEvent('keydown', { key: '/', ctrlKey: true, cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
    expect(defaults.querySelector('.lark-doc-help-drawer')).toBeNull()
    const { element } = mount({ features: { shortcuts: false, shortcutHelp: true }, help: { enabled: true } })
    expect(element.querySelector('button[aria-label="快捷键帮助"]')).not.toBeNull()
    expect(openMenu(element).map(item => item.textContent)).toEqual(HELP_MENU_ITEMS.map(item => item.label))
  })

  it('归一化菜单顺序、去重和未知项，保留显式空数组', () => {
    const action = vi.fn()
    const input = ['shortcuts', 'unknown', 'support', 'shortcuts']
    const config = createLarkDocConfig({ help: { items: input, onAction: action } })
    expect(config.help.items).toEqual(['shortcuts', 'support'])
    expect(config.help.onAction).toBe(action)
    expect(input).toEqual(['shortcuts', 'unknown', 'support', 'shortcuts'])
    expect(createLarkDocConfig({ help: { items: [] } }).help.items).toEqual([])
    expect(createLarkDocConfig({ help: { items: 'shortcuts', onAction: 'invalid' } }).help).toMatchObject({
      items: HELP_MENU_ITEMS.map(item => item.id), onAction: null,
    })
  })

  it.each([{ enabled: false }, { items: [] }])('%j 隐藏圆钮，键盘快捷键帮助仍可用', async help => {
    const { element } = mount({ help, features: { shortcutHelp: true } })
    expect(element.querySelector('.lark-doc-help-fab')).toBeNull()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', ctrlKey: true, bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-help-drawer')).not.toBeNull())
  })

  it('支持 config.help 及顶层 help 覆盖，只通知实际点击项', () => {
    const onAction = vi.fn()
    const { element } = mount({
      config: { help: { enabled: true, items: ['shortcuts'], onAction } },
      help: { items: ['help-center', 'support'] },
    })
    const rows = openMenu(element)
    expect(rows.map(row => row.textContent)).toEqual(['帮助中心', '联系客服'])
    rows[1].click()
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ id: 'support', label: '联系客服' })
    expect(element.querySelector('.lark-doc-help-menu')).toBeNull()
    expect(element.querySelector('.lark-doc-help-drawer')).toBeNull()
  })

  it('快捷键项保持内置抽屉，并通知应用，回调参数不会改变内置菜单', async () => {
    const onAction = vi.fn(item => { item.id = 'changed' })
    const { element } = mount({ features: { shortcutHelp: true }, help: { enabled: true, items: ['shortcuts'], onAction } })
    const rows = openMenu(element)
    expect(rows).toHaveLength(1)
    rows[0].click()
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-help-drawer')).not.toBeNull())
    expect(onAction).toHaveBeenCalledTimes(1)
    expect(HELP_MENU_ITEMS.find(item => item.label === '快捷键').id).toBe('shortcuts')
  })

  it('patchProps 隐藏已打开菜单，取消待关闭定时器，再启用时使用新配置', async () => {
    const onAction = vi.fn()
    const { element, doc } = mount({ features: { shortcutHelp: true }, help: { enabled: true } })
    const editor = doc.getEditor()
    openMenu(element)
    const previous = element.querySelector('.lark-doc-help-fab-wrap')
    previous.dispatchEvent(new MouseEvent('mouseleave'))
    doc.patchProps({ config: { help: { enabled: false } } })
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-help-fab-wrap')).toBeNull())
    await new Promise(resolve => setTimeout(resolve, 180))
    expect(previous.isConnected).toBe(false)
    expect(element.querySelector('.lark-doc-help-menu')).toBeNull()

    doc.patchProps({ config: { help: { enabled: true, items: ['support', 'shortcuts'], onAction } } })
    await vi.waitFor(() => expect(element.querySelector('.lark-doc-help-fab')).not.toBeNull())
    expect(doc.getEditor()).toBe(editor)
    expect(openMenu(element).map(row => row.textContent)).toEqual(['联系客服', '快捷键'])
    doc.patchProps({ config: { help: { enabled: true, items: ['help-center'], onAction } } })
    await vi.waitFor(() => expect([...element.querySelectorAll('.lark-doc-help-menu-item')].map(row => row.textContent)).toEqual(['帮助中心']))
    element.querySelector('.lark-doc-help-menu-item').click()
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ id: 'help-center', label: '帮助中心' })
  })

  it.each(['throw', 'reject'])('onAction %s 进入实例 error 通道，不影响快捷键抽屉', async kind => {
    const failure = new Error('help action failed')
    const onError = vi.fn()
    const onAction = kind === 'throw' ? () => { throw failure } : () => Promise.reject(failure)
    const { element } = mount({ features: { shortcutHelp: true }, help: { enabled: true, items: ['shortcuts'], onAction }, onError })
    openMenu(element)[0].click()
    await vi.waitFor(() => expect(onError).toHaveBeenCalledExactlyOnceWith(failure))
    await vi.dynamicImportSettled()
    expect(element.querySelector('.lark-doc-help-drawer')).not.toBeNull()
  })
})

describe('013 飞书帮助菜单', () => {
  function feishu(options = {}, parent) {
    const { element, doc } = mount({ themePreset: 'feishu', ...options, help: { enabled: true, ...options.help }, features: { shortcutHelp: true, ...options.features } }, parent)
    const wrap = element.querySelector('.lark-doc-help-fab-wrap')
    const rows = () => [...wrap.querySelectorAll('[role=menuitem]')]
    const enter = () => wrap.dispatchEvent(new MouseEvent('mouseenter'))
    return { doc, wrap, rows, enter, fab: wrap.querySelector('.lark-doc-help-fab') }
  }

  it('016 展开时更换图形并可收起，快捷键按采集顺序展示，保留原有输入表', async () => {
    const { fab, rows } = feishu()
    const before = fab.innerHTML
    fab.focus()
    expect(fab.innerHTML).not.toBe(before)
    fab.dispatchEvent(new MouseEvent('click', { detail: 1 }))
    expect(rows()).toHaveLength(0)
    expect(fab.innerHTML).toBe(before)
    fab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
    rows()[4].click()
    await vi.dynamicImportSettled()
    const drawer = fab.closest('.lark-doc').querySelector('.lark-doc-help-drawer')
    expect(drawer.querySelector('.lark-doc-kbd-title').textContent).toBe('键盘快捷键')
    const names = [...drawer.querySelectorAll('.lark-doc-kbd-name')].map(e => e.textContent)
    expect(names.slice(0, 6)).toEqual(['编辑模式', '修订模式', '阅读模式', '撤销', '重做', '高级搜索'])
    expect(names).toHaveLength(55)
    expect(drawer.querySelectorAll('.lark-doc-kbd-row .lark-doc-icon svg')).toHaveLength(55)
    expect(drawer.querySelector('kbd').textContent).toBe('E 或 Control + ⌥ + E')
  })

  it('悬停延迟、跨缝、外点与销毁，日志不派发，宿主接管功能更新', () => {
    const onAction = vi.fn(), open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { doc, wrap, rows, enter, fab } = feishu({ help: { onAction } })
    vi.useFakeTimers()
    try {
      const leave = () => wrap.dispatchEvent(new MouseEvent('mouseleave'))
      fab.click()
      expect(rows()).toHaveLength(0)
      enter()
      vi.advanceTimersByTime(95)
      expect(rows()).toHaveLength(0)
      leave()
      vi.advanceTimersByTime(205)
      expect(rows()).toHaveLength(0)
      enter()
      vi.advanceTimersByTime(200)
      expect(rows().map(item => item.textContent)).toEqual(HELP_MENU_ITEMS.map(item => item.label))
      expect(rows()[0].disabled).toBe(true)
      rows()[0].click()
      expect(onAction).not.toHaveBeenCalled()
      leave()
      vi.advanceTimersByTime(300)
      expect(rows()).toHaveLength(5)
      enter()
      vi.advanceTimersByTime(200)
      expect(rows()).toHaveLength(5)
      rows()[2].click()
      expect(onAction).toHaveBeenCalledExactlyOnceWith({ id: 'whats-new', label: '功能更新' })
      expect(open).not.toHaveBeenCalled()
      fab.focus()
      expect(rows()).toHaveLength(5)
      fab.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      expect(rows()).toHaveLength(5)
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      expect(rows()).toHaveLength(0)
      enter()
      doc.destroy()
      vi.advanceTimersByTime(300)
      expect(wrap.isConnected).toBe(false)
      expect(rows()).toHaveLength(0)
    } finally { vi.useRealTimers() }
  })

  it.each(['open', 'closed'])('%s Shadow DOM 内外点可区分，菜单项点击只派发一次', mode => {
    const shell = document.createElement('div')
    document.body.append(shell)
    const root = shell.attachShadow({ mode })
    const onAction = vi.fn()
    const down = node => node.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }))
    try {
      const { fab, rows } = feishu({ help: { onAction } }, root)
      fab.focus()
      const item = rows()[2]
      down(item)
      expect(item.isConnected).toBe(true)
      item.click()
      expect(onAction).toHaveBeenCalledTimes(1)
      fab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
      expect(rows()).toHaveLength(5)
      down(root.firstElementChild)
      expect(rows()).toHaveLength(0)
    } finally { shell.remove() }
  })

  it.each(['open', 'offline', 'allowlist'])('149 云文档帮助中心遵循 %s 策略，客服未接入时不空跳', mode => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { fab, rows } = feishu({ config: { network: { mode, allowlist: [] } } })
    fab.focus()
    rows()[3].click()
    if (mode === 'open') {
      expect(open).toHaveBeenCalledExactlyOnceWith('https://www.feishu.cn/hc/zh-CN/categories-detail?category-id=6933474571605508097', '_blank', 'noopener,noreferrer')
    } else expect(open).not.toHaveBeenCalled()
    open.mockClear()
    fab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
    rows()[1].click()
    expect(open).not.toHaveBeenCalled()
    expect(fab.closest('.lark-doc').textContent).toContain('当前未接入在线客服')
  })

  it.each(['open', 'offline', 'allowlist'])('功能更新遵循 %s 网络策略', mode => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { fab, rows } = feishu({ config: { network: { mode, allowlist: [] } } })
    fab.focus()
    rows()[2].click()
    if (mode === 'open') {
      expect(open).toHaveBeenCalledExactlyOnceWith('https://www.feishu.cn/hc/zh-CN/articles/360049067483-云文档功能更新日志', '_blank', 'noopener,noreferrer')
    } else expect(open).not.toHaveBeenCalled()
  })
})
