// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { openHostFormDialog } from '../../examples/host-dialog.js'

/** 宿主侧飞书表单弹窗：只验交互契约，不锁像素（像素由 Chrome 实测守）。 */
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve() }
const dialog = () => document.querySelector('dialog.larkdoc-host-dialog')
const trigger = () => dialog().querySelector('.larkdoc-host-select-trigger')

function open(extra = {}) {
  return openHostFormDialog({
    title: '添加快捷方式',
    description: 'Docker 本地协作文档',
    fields: [
      { type: 'select', name: 'folderId', label: '目标目录', required: true,
        options: [{ value: '', label: '请选择' }, { value: 'f1', label: '我的云文档' }, { value: 'f2', label: '联调文档' }] },
    ],
    ...extra,
  })
}

afterEach(() => { document.querySelectorAll('dialog').forEach(node => node.remove()) })

describe('宿主弹窗（飞书 UD Modal 版式）', () => {
  it.each(['长'.repeat(100), '长'.repeat(96) + '😀标题'])('127 长名称不截断后缀或字符，预选只覆盖原名', value => {
    const { close } = open({ fields: [{ type: 'input', label: '副本名称', name: 'title', maxLength: 100,
      selectOnOpen: true, unselectedSuffix: ' 副本', value: value + ' 副本' }] })
    const input = dialog().querySelector('input[name="title"]')
    expect(input.value).toBe('长'.repeat(value.includes('😀') ? 96 : 97) + ' 副本')
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, input.value.length - 3])
    close(null)
  })

  it('127 副本按长度判空并保留空格，普通必填输入仍拒绝空白', async () => {
    for (const preserveWhitespace of [false, true]) {
      const { result, close } = open({ disableWhenMissing: true,
        fields: [{ type: 'input', label: '名称', name: 'title', required: true, preserveWhitespace }] })
      const input = dialog().querySelector('input[name="title"]')
      const submit = dialog().querySelector('button[type="submit"]')
      expect(submit.disabled).toBe(true)
      input.value = '  '
      input.dispatchEvent(new Event('input', { bubbles: true }))
      expect(submit.disabled).toBe(!preserveWhitespace)
      if (preserveWhitespace) submit.click()
      else close(null)
      expect(await result).toEqual(preserveWhitespace ? { title: '  ' } : null)
    }
  })

  it('标题 / 说明 / 字段 / 底部按钮齐全，遮罩与会话不抢焦点', () => {
    const { close } = open()
    expect(dialog().querySelector('.larkdoc-host-title').textContent).toBe('添加快捷方式')
    expect(dialog().querySelector('.larkdoc-host-desc').textContent).toBe('Docker 本地协作文档')
    expect(dialog().querySelector('.larkdoc-host-field-label').textContent).toBe('目标目录')
    expect([...dialog().querySelectorAll('.larkdoc-host-btn')].map(node => node.textContent)).toEqual(['取消', '确定'])
    expect(dialog().querySelector('.larkdoc-host-close').getAttribute('aria-label')).toBe('关闭')
    close(null)
  })

  it('下拉只渲染真实选项，点选后写真身 select 并回显文案', async () => {
    const { result } = open()
    expect(dialog().querySelectorAll('.larkdoc-host-option')).toHaveLength(2)
    expect([...dialog().querySelectorAll('.larkdoc-host-option')].map(node => node.textContent)).toEqual(['我的云文档', '联调文档'])
    expect(trigger().getAttribute('aria-expanded')).toBe('false')

    trigger().click()
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    expect(dialog().querySelector('.larkdoc-host-menu').hidden).toBe(false)

    dialog().querySelectorAll('.larkdoc-host-option')[1].click()
    const select = dialog().querySelector('select[name="folderId"]')
    expect(select.value).toBe('f2')
    expect(dialog().querySelector('.larkdoc-host-select-value').textContent).toBe('联调文档')
    expect(dialog().querySelector('.larkdoc-host-select').classList.contains('is-placeholder')).toBe(false)
    expect(trigger().getAttribute('aria-expanded')).toBe('false')

    dialog().querySelector('.larkdoc-host-btn.is-primary').click()
    await expect(result).resolves.toEqual({ folderId: 'f2' })
  })

  it('未选必填项时不提交、给出飞书红字，并在选中后清掉', async () => {
    const { result } = open()
    dialog().querySelector('.larkdoc-host-btn.is-primary').click()
    await settle()
    expect(dialog()).not.toBeNull()
    expect(dialog().querySelector('.larkdoc-host-error').textContent).toBe('请选择目标目录')
    expect(dialog().querySelector('.larkdoc-host-field').classList.contains('is-invalid')).toBe(true)

    trigger().click()
    dialog().querySelectorAll('.larkdoc-host-option')[0].click()
    expect(dialog().querySelector('.larkdoc-host-error')).toBeNull()

    dialog().querySelector('.larkdoc-host-btn.is-primary').click()
    await expect(result).resolves.toEqual({ folderId: 'f1' })
  })

  it('取消 / 关闭 / Esc 都返回 null，且移除弹窗', async () => {
    for (const target of ['cancel', 'close']) {
      const { result } = open()
      if (target === 'cancel') dialog().querySelector('.larkdoc-host-btn').click()
      else dialog().querySelector('.larkdoc-host-close').click()
      await expect(result).resolves.toBeNull()
      expect(dialog()).toBeNull()
    }
    const { result } = open()
    const event = new Event('cancel', { cancelable: true })
    dialog().dispatchEvent(event)
    await expect(result).resolves.toBeNull()
    expect(dialog()).toBeNull()
  })

  it.each(['duplicate', 'move', 'shortcut'])('位置选择器只展示当前目录的授权文档，支持输入法和取消 (%s)', async kind => {
    const home = { id: 'home-' + 'a'.repeat(40), parentId: null, name: '我的文档库', canWrite: true }
    const folders = Array.from({ length: 10 }, (_, i) => ({ id: 'f' + i, parentId: home.id, name: '项目' + i,
      canWrite: true, lastUsedAt: new Date(1700000000000 + i * 1000).toISOString() }))
    const read = { id: 'read', name: '只读', parentId: home.id, canWrite: false }
    const documents = [
      { id: 'one', title: '<预算>', folderId: home.id }, { id: 'two', title: '<预算>', folderId: home.id },
      { id: 'three', title: '项目材料', folderId: 'read' }, { id: 'four', title: '不可见', folderId: 'unknown' },
    ]
    const visible = new Map([home, ...folders, read].map(f => [f.id, f]))
    const { result } = open({ title: '选择位置', disableWhenMissing: true,
      fields: [{ type: 'location', name: 'folderId', label: '目标目录', required: true,
        options: [{ value: '', label: '请选择' }, ...[home, ...folders].map(f => ({ value: f.id, label: f.name }))],
        browser: { kind, visible, documents } }] })
    const panel = dialog(), rows = () => [...panel.querySelectorAll('.larkdoc-location-document')]
    const submit = panel.querySelector('button[type="submit"]')
    expect(rows().map(row => row.querySelector('span').textContent)).toEqual(['<预算>', '<预算>'])
    expect(submit.disabled).toBe(true)
    if (kind === 'duplicate') {
      expect(panel.querySelector('.larkdoc-move-quick').childElementCount).toBe(10)
      rows()[1].querySelector('button').click()
      expect(submit.disabled).toBe(false)
      expect(panel.querySelector('select').value).toBe(home.id)
    }
    const search = panel.querySelector('input[type="search"]')
    search.dispatchEvent(new CompositionEvent('compositionstart'))
    search.value = '项目材料'
    search.dispatchEvent(new Event('input'))
    expect(rows()).toHaveLength(2)
    search.dispatchEvent(new CompositionEvent('compositionend'))
    expect(rows()).toHaveLength(1)
    expect(rows()[0].querySelector('button')).toBeNull()
    search.value = '不可见'
    search.dispatchEvent(new Event('input'))
    expect(rows()).toHaveLength(0)
    panel.querySelector('.larkdoc-host-foot button').click()
    await expect(result).resolves.toBeNull()
  })

  it.each([7, 8])('移动到首组保留七个最近可写位置，展开、选择后取消不提交（%i 个）', async count => {
    const folders = Array.from({ length: count + 1 }, (_, index) => ({
      id: String(index), name: '位置' + index, parentId: null, canWrite: index < count,
      lastUsedAt: new Date(1700000000000 + index * 1000).toISOString(),
    }))
    const { result } = open({ title: '移动到', className: 'larkdoc-location-dialog larkdoc-move-dialog',
      fields: [{ type: 'location', name: 'folderId', label: '目标目录', required: true,
        options: [{ value: '', label: '请选择' }, ...folders.slice(0, count).map(f => ({ value: f.id, label: f.name }))],
        browser: { kind: 'move', visible: new Map(folders.map(f => [f.id, f])), currentId: '0' } }] })
    const [quick, extra] = dialog().querySelectorAll('.larkdoc-move-quick')
    expect([...quick.children].slice(0, 7).map(b => b.textContent)).toEqual(folders.slice(count - 7, count).reverse().map(f => f.name))
    expect(quick.childElementCount).toBe(count)
    if (count === 8) {
      const more = quick.lastElementChild
      expect(more.textContent).toBe('⋯')
      expect(more.getAttribute('aria-label')).toBe('更多位置')
      expect(extra.hidden).toBe(true)
      more.click()
      expect(more.getAttribute('aria-expanded')).toBe('true')
      expect(extra.hidden).toBe(false)
      expect(extra.textContent).toBe('位置0')
    }
    quick.firstElementChild.click()
    expect(dialog().querySelector('.larkdoc-move-target').textContent).toContain('位置' + (count - 1))
    dialog().querySelector('.larkdoc-host-foot button').click()
    await expect(result).resolves.toBeNull()
  })

  it('移动选择器从真实最近位置和授权目录树选择，逐层浏览只读目录不产生提交目标', async () => {
    const home = { id: 'home-' + 'a'.repeat(40), parentId: null, name: '我的云文档', kind: 'personal', canWrite: true }
    const parent = { id: 'read', parentId: home.id, name: '只读父目录', canWrite: false }
    const child = { id: 'child', parentId: parent.id, name: '可写子目录', canWrite: true, lastUsedAt: '2026-11-27T13:00:00Z' }
    const personal = { id: 'personal', parentId: null, name: '个人目录', kind: 'personal', canWrite: true }
    const shared = { id: 'shared', parentId: null, name: '共享目录', kind: 'shared', canWrite: true }
    const options = [home, child].map(folder => ({ value: folder.id, label: folder.name }))
    const { result } = open({ title: '移动到', description: '', disableWhenMissing: true,
      fields: [{ type: 'location', name: 'folderId', label: '目标目录', required: true,
        options: [{ value: '', label: '请选择' }, ...options], browser: {
          visible: new Map([home, parent, child, personal, shared].map(folder => [folder.id, folder])), currentId: home.id,
        } }] })
    const panel = dialog()
    const search = panel.querySelector('input[type="search"]')
    const submit = panel.querySelector('button[type="submit"]')
    const value = () => panel.querySelector('select[name="folderId"]').value
    expect(value()).toBe(home.id)
    const drive = panel.querySelector('[aria-label="云盘"]')
    expect(drive?.querySelector('h4')?.textContent).toBe('云盘')
    expect(Array.from(drive.querySelectorAll('button'), node => node.dataset.workspaceKind)).toEqual(['personal', 'shared'])
    expect(panel.querySelector('.larkdoc-move-nav > button')?.textContent).toBe('我的文档库')
    expect(panel.querySelector('.larkdoc-move-chip').textContent).toBe('可写子目录')
    expect(document.activeElement).toBe(search)
    panel.querySelector('[aria-label="打开 只读父目录"]').click()
    expect(panel.querySelector('.larkdoc-move-path').textContent).toContain('只读父目录')
    expect(submit.disabled).toBe(true)
    panel.querySelector('.larkdoc-move-results [data-folder="child"]').click()
    expect(panel.querySelector('.larkdoc-move-target').textContent).toContain('只读父目录 / 可写子目录')
    search.dispatchEvent(new CompositionEvent('compositionstart'))
    search.value = '没有此目录'; search.dispatchEvent(new Event('input', { bubbles: true }))
    expect(panel.querySelector('[data-folder="child"]')).not.toBeNull()
    search.dispatchEvent(new CompositionEvent('compositionend'))
    expect(panel.querySelector('[role="status"]').textContent).toBe('未找到匹配的目标位置')
    expect(value()).toBe('child')
    search.value = '可写子目录'; search.dispatchEvent(new Event('input', { bubbles: true }))
    panel.querySelector('[aria-label="打开 可写子目录"]').click()
    expect(value()).toBe('')
    expect(submit.disabled).toBe(true)
    panel.querySelector('.larkdoc-move-chip').click()
    expect(search.value).toBe('')
    expect(panel.querySelector('.larkdoc-move-path').textContent).toContain('可写子目录')
    submit.click()
    await expect(result).resolves.toEqual({ folderId: 'child' })
  })

  it('多字段（转移所有权形态）按定义顺序渲染，checkbox 默认未勾选', () => {
    const { close } = open({
      fields: [
        { type: 'select', name: 'targetPrincipalId', label: '新所有者', required: true, options: [{ value: 'p1', label: 'Bella' }] },
        { type: 'checkbox', name: 'removeOldOwner', label: '移除原所有者权限', value: false },
        { type: 'input', name: 'confirmation', label: '输入“转移”确认', required: true },
      ],
    })
    const labels = [...dialog().querySelectorAll('.larkdoc-host-field-label, .larkdoc-host-check span')].map(node => node.textContent)
    expect(labels).toEqual(['新所有者', '移除原所有者权限', '输入“转移”确认'])
    expect(dialog().querySelector('input[name="removeOldOwner"]').checked).toBe(false)
    close(null)
  })
})
