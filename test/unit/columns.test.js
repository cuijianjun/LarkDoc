// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { createLarkDocExtensions } from '../../src/components/lark-doc/extensions'
import { validateDocument } from '../../src/core/documentOperations'
import { LarkDoc } from '../../src/LarkDoc'

const editors = []
const facades = []
beforeEach(() => {
  // jsdom has no Range layout; real dimensions and focus/scroll are covered in the browser probe.
  const createRange = document.createRange.bind(document)
  vi.spyOn(document, 'createRange').mockImplementation(() => Object.assign(createRange(), {
    getClientRects: () => [],
    getBoundingClientRect: () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 }),
  }))
})
const paragraph = (text = '', blockId) => ({ type: 'paragraph', attrs: blockId ? { blockId } : {}, content: text ? [{ type: 'text', text }] : [] })
const layout = (count = 2) => ({ type: 'columns', attrs: { blockId: 'layout_root' }, content: Array.from({ length: count }, (_, index) => ({ type: 'column', attrs: { width: 100 / count }, content: [paragraph(index === 0 ? '保留正文' : '', index === 0 ? 'p_original' : `p_col_${index}`)] })) })
function mount(content = [paragraph('当前段落', 'p_original')]) {
  // Include the SDK's normal trailing paragraph so its first transaction adds no fixture scaffolding.
  if (content[content.length - 1].type === 'columns') content = [...content, paragraph('', 'p_tail')]
  const editor = new Editor({ extensions: createLarkDocExtensions(), content: { type: 'doc', content } })
  document.body.appendChild(editor.view.dom)
  editors.push(editor)
  return editor
}
afterEach(() => {
  editors.splice(0).forEach(editor => { const dom = editor.view.dom; editor.destroy(); dom.remove() })
  facades.splice(0).forEach(({ doc, element }) => { doc.destroy(); element.remove() })
  vi.restoreAllMocks()
})
function mountFacade(config) {
  const element = document.createElement('div')
  document.body.appendChild(element)
  const doc = new LarkDoc({ element, storage: 'none', config, content: { type: 'doc', content: [layout(3), paragraph('', 'p_tail')] } })
  facades.push({ doc, element })
  return doc
}

function selectionBar(config = {}, content = '<p>上段</p><h2>选中正文</h2>', options = {}) {
  const element = document.body.appendChild(document.createElement('div'))
  const doc = new LarkDoc({ ...options, element, config, themePreset: 'feishu', storage: 'none', content })
  facades.push({ doc, element })
  const editor = doc.getEditor(), host = doc._handle.nativeHost.host
  function select(from = 5, to = 8) {
    editor.commands.setTextSelection({ from, to })
    host.bubbleVisible = true
    host.refreshBubbleBar()
  }
  select()
  const bar = element.querySelector('.lark-doc-bubble')
  const button = name => bar.querySelector('[aria-label="' + name + '"]')
  return { bar, button, select, doc, editor, host }
}

it('041 飞书工具条回显标题，独立高亮与缩进命中当前段落', () => {
  const { button, select, editor, host } = selectionBar()
  expect(button('文本样式').textContent).toContain('H2')
  expect(button('行内代码')).toBeNull()
  expect(button('选择文字颜色')).toBeTruthy()
  button('高亮').click()
  expect(editor.isActive('highlight')).toBe(true)
  select()
  expect(button('高亮').getAttribute('aria-pressed')).toBe('true')
  button('高亮').click()
  expect(editor.isActive('highlight')).toBe(false)
  select()
  button('增加缩进').click()
  expect(editor.state.doc.child(1).attrs.indent).toBe(1)
  host.refreshBubbleBar()
  expect(button('增加缩进').disabled).toBe(true)
  select(1, 2)
  expect(button('增加缩进').disabled).toBe(true)
})

it('041 禁用高亮与块样式时不提供捷径', () => {
  const { button } = selectionBar({ toolbar: { marksAllow: ['bold'] }, features: { blockStyle: false } })
  expect(button('高亮')).toBeNull()
  expect(button('增加缩进')).toBeNull()
  expect(button('加粗')).toBeTruthy()
})

describe('042 飞书选区样式', () => {
  it('保留标题级别并展开其它标题，未接同步服务不允许操作', () => {
    const { button, bar, editor } = selectionBar()
    button('文本样式').click()
    const menu = bar.querySelector('.lark-doc-heading-menu')
    expect(menu.querySelectorAll('button:not([hidden])')).toHaveLength(12)
    expect(menu.querySelector('[aria-checked=true]').textContent).toContain('二级标题')
    const row = label => [...menu.querySelectorAll('button')].find(item => item.textContent.includes(label))
    expect(row('同步块').disabled).toBe(true)
    row('其他标题').click()
    expect(row('六级标题').hidden).toBe(false)
    row('六级标题').click()
    expect(editor.state.doc.child(1).attrs.level).toBe(6)
  })
  it.each([['有序列表', 'orderedList'], ['无序列表', 'bulletList'], ['任务', 'taskList'],
    ['引用', 'blockquote'], ['代码块', 'codeBlock'], ['高亮块', 'callout']])('%s 转换只处理选中段落并可撤销', (label, type) => {
    const { button, bar, editor } = selectionBar({}, '<p>上段</p><p>选中正文</p><p>尾段</p>')
    const before = editor.getJSON()
    button('文本样式').click()
    const row = [...bar.querySelectorAll('.lark-doc-heading-menu button')].find(item => item.textContent.includes(label))
    expect(row).toBeTruthy()
    row.click()
    expect(editor.state.doc.child(1).type.name).toBe(type)
    expect(editor.state.doc.child(1).textContent).toBe('选中正文')
    editor.commands.undo()
    expect(editor.getJSON()).toEqual(before)
  })
})

describe('043 工具条分栏', () => {
  it('受配置约束，保留原区块、前后文和撤销', () => {
    const { editor, button, bar } = selectionBar({ commands: { allow: ['columns'], disabled: ['columns3'] } })
    const before = editor.getJSON()
    button('分栏').click()
    const rows = [...bar.querySelectorAll('[aria-label=选择栏数] button')]
    expect(rows.map(row => row.textContent)).toEqual(['2栏', '4栏', '5栏'])
    rows[1].click()
    const grid = editor.state.doc.child(1)
    expect(grid.type.name).toBe('columns')
    expect(grid.childCount).toBe(4)
    expect(grid.firstChild.firstChild.toJSON()).toEqual(before.content[1])
    expect(editor.commands.undo()).toBe(true)
    expect(editor.getJSON()).toEqual(before)
  })
  it('选区变化后旧菜单不得作用于新段落，Escape 只关闭选择器', () => {
    const { editor, button, bar } = selectionBar()
    const before = editor.getJSON()
    button('分栏').click()
    const choice = bar.querySelector('[aria-label=选择栏数] button')
    editor.commands.setTextSelection(1)
    choice.click()
    expect(editor.getJSON()).toEqual(before)
    button('分栏').click()
    bar.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
    expect(bar.querySelector('[aria-label=选择栏数]')).toBeNull()
  })
  it.each([{ features: { columns: false } }, { commands: { disabled: ['columns'] } }, { features: { insert: false } }])('不绕开已禁用的分栏入口 %j', config => {
    expect(selectionBar(config).button('分栏')).toBeNull()
  })
})

it('045 桌面空列焦点提供独立样式菜单，只改变当前段落，离列隐藏', () => {
  const { host, editor, bar, button } = selectionBar()
  editor.commands.setContent({ type: 'doc', content: [layout(), paragraph('末段', 'p_end')] })
  const pos = editor.state.doc.firstChild.firstChild.nodeSize + 3
  editor.commands.setTextSelection(pos)
  editor.view.focus()
  host._clickedCaret = null
  host.runSelectionLayout()
  host.refreshBubbleBar()
  expect(host.bubbleVisible).toBe(true)
  expect(bar.querySelectorAll('button')).toHaveLength(1)
  expect(button('文本样式')).toBeTruthy()
  const column = editor.view.dom.querySelector('[data-type=column]:last-child')
  expect(column.getAttribute('data-column-focus')).toBe('empty')
  button('文本样式').click()
  const h3 = [...bar.querySelectorAll('[role=menuitem]')].find(item => item.textContent.includes('三级标题'))
  h3.click()
  const grid = editor.state.doc.firstChild
  expect(grid.firstChild.firstChild.type.name).toBe('paragraph')
  expect(grid.child(1).firstChild.attrs.level).toBe(3)
  editor.commands.setTextSelection(grid.nodeSize + 1)
  host.runSelectionLayout()
  host.refreshBubbleBar()
  expect(bar.isConnected).toBe(false)
  expect(column.hasAttribute('data-column-focus')).toBe(false)
})

it('045 两个空段只标记光标所在行，换列后旧样式按钮失效', () => {
  const { host, editor, bar, button } = selectionBar()
  const grid = layout()
  grid.content[1].content.push(paragraph('', 'p_second'))
  editor.commands.setContent({ type: 'doc', content: [grid, paragraph('末段', 'p_end')] })
  const pos = editor.state.doc.firstChild.firstChild.nodeSize + 5
  editor.commands.setTextSelection(pos)
  editor.view.focus()
  const column = editor.view.dom.querySelector('[data-type=column]:last-child')
  const line = editor.view.nodeDOM(pos - 1)
  Object.defineProperty(line, 'offsetTop', { value: 38 })
  host.runSelectionLayout()
  host.refreshBubbleBar()
  expect(column.style.getPropertyValue('--column-focus-top')).toBe('38px')
  button('文本样式').click()
  const choice = [...bar.querySelectorAll('[role=menuitem]')].find(item => item.textContent.includes('三级标题'))
  const before = editor.getJSON()
  editor.commands.setTextSelection(3)
  host.runSelectionLayout()
  host.refreshBubbleBar()
  choice.click()
  expect(editor.getJSON()).toEqual(before)
  expect(column.style.getPropertyValue('--column-focus-top')).toBe('')
})

describe('042 样式转换边界', () => {
  function row(bar, label) {
    return [...bar.querySelectorAll('.lark-doc-heading-menu button')].find(item => item.textContent.includes(label))
  }
  it.each(['三级标题', '任务列表'])('选区移动后原菜单的 %s 不得改写其它块', label => {
    const { editor, bar, button } = selectionBar()
    const before = editor.getJSON()
    button('文本样式').click()
    const choice = row(bar, label)
    editor.commands.setTextSelection(1)
    choice.click()
    expect(editor.getJSON()).toEqual(before)
  })
  it('包含提及的段落不允许转成纯文本代码块', () => {
    const { editor, bar, button } = selectionBar({}, '<p>上段</p><p>正文<span data-type="mention" data-token="bob" data-name="小蓝" data-mention-kind="user" data-mention-id="m1">小蓝</span>末尾</p>')
    expect(editor.state.doc.child(1).child(1).type.name).toBe('mention')
    button('文本样式').click()
    expect(row(bar, '代码块').disabled).toBe(true)
  })
  it('跨标题和正文时整段转为列表，不能只切换首个标题编号', () => {
    const { editor, bar, button, select } = selectionBar({}, '<h2>标题</h2><p>正文段落</p><p>尾段</p>')
    select(1, 8)
    button('文本样式').click()
    row(bar, '有序列表').click()
    expect(editor.state.doc.firstChild.type.name).toBe('orderedList')
    expect(editor.state.doc.firstChild.childCount).toBe(2)
    expect(editor.state.doc.textContent).toBe('标题正文段落尾段')
  })
  it('禁用标题或正文时禁用对应选项', () => {
    const { bar, button } = selectionBar({ features: { headings: false }, blockMenu: { disabled: ['paragraph'] } })
    button('文本样式').click()
    expect(row(bar, '三级标题').disabled).toBe(true)
    expect(row(bar, '正文').disabled).toBe(true)
  })
  it('同步只交付当前块标识，拒绝旧菜单、重复提交及禁用命令', async () => {
    let finish
    const onDocumentAction = Object.assign(vi.fn(() => new Promise(resolve => { finish = resolve })), { supportedActions: ['source_synced'] })
    const options = { onDocumentAction, documentId: 'original', user: { id: 'alice' } }
    const { editor, bar, button, select, host } = selectionBar({}, undefined, options)
    const before = editor.getJSON()
    button('文本样式').click()
    const stale = row(bar, '同步块')
    editor.commands.setTextSelection(1)
    stale.click()
    expect(onDocumentAction).not.toHaveBeenCalled()
    select()
    button('文本样式').click()
    row(bar, '同步块').click()
    expect(onDocumentAction.mock.calls).toEqual([[{ action: 'source_synced', documentId: 'original', actorId: 'alice', blockId: before.content[1].attrs.blockId }]])
    button('文本样式').click()
    expect(row(bar, '同步块').disabled).toBe(true)
    host.session.documentId = 'next'
    expect(host.bubbleStyleOptions().find(item => item.id === 'source_synced').disabled).toBe(false)
    host.session.documentId = 'original'
    finish(true)
    await Promise.resolve()
    expect(editor.getJSON()).toEqual(before)
    const disabled = selectionBar({ commands: { disabled: ['source_synced'] } }, undefined, options)
    disabled.button('文本样式').click()
    expect(row(disabled.bar, '同步块').disabled).toBe(true)
  })
})

describe('046 飞书更多和对齐', () => {
  function menu(bar, label) {
    return [...bar.querySelectorAll('[role=menuitem]')].find(item => item.textContent.includes(label))
  }
  it('左、中、右对齐与两级缩进，禁止旧菜单影响下一选区', () => {
    const { editor, bar, button } = selectionBar()
    button('缩进和对齐').click()
    expect(bar.querySelectorAll('.lark-doc-bubble-align-menu [role=menuitem]')).toHaveLength(5)
    expect(menu(bar, '两端对齐')).toBeUndefined()
    menu(bar, '居中').click()
    expect(editor.state.doc.child(1).attrs.textAlign).toBe('center')
    button('缩进和对齐').click()
    const old = menu(bar, '右对齐')
    editor.commands.setTextSelection(1)
    old.click()
    expect(editor.state.doc.firstChild.attrs.textAlign).not.toBe('right')
  })
  it('只复制当前单块锚点，保留翻译、搜索和行内代码', async () => {
    const { host, bar, button, editor, select } = selectionBar()
    const copy = vi.spyOn(host, 'copyShareText').mockResolvedValue(true)
    vi.spyOn(host, 'shareDocumentLink').mockReturnValue('https://local.test/doc#old')
    button('更多').click()
    for (const name of ['翻译', '飞书内搜索', '行内代码', '复制块链接']) expect(menu(bar, name)).toBeTruthy()
    menu(bar, '复制块链接').click()
    await Promise.resolve()
    expect(copy.mock.calls).toEqual([['https://local.test/doc#share-' + editor.state.doc.child(1).attrs.blockId]])
    button('更多').click()
    const stale = menu(bar, '复制块链接')
    editor.commands.setTextSelection(1)
    stale.click()
    expect(copy).toHaveBeenCalledTimes(1)
    select(1, 8)
    button('更多').click()
    expect(menu(bar, '复制块链接').disabled).toBe(true)
    select()
    button('更多').click()
    menu(bar, '行内代码').click()
    expect(editor.isActive('code')).toBe(true)
  })
  it('禁分享时不提供选区分享，宿主失效时不能复制锚点', () => {
    const { host, bar, button } = selectionBar({ features: { share: false } })
    const copy = vi.spyOn(host, 'copyShareText').mockResolvedValue(true)
    button('更多').click()
    expect(menu(bar, '分享选中文字')).toBeUndefined()
    const anchor = menu(bar, '复制块链接')
    expect(anchor.disabled).toBe(false)
    host.nativeScopeValid = false
    anchor.click()
    expect(copy).not.toHaveBeenCalled()
  })
  it('无复制权限、禁用块链接、禁用样式或未允许行内代码均不可绕过', () => {
    for (const { bar, button } of [selectionBar({ blockMenu: { disabled: ['copyLink'] } }),
      selectionBar({}, undefined, { providers: {}, capabilities: { canView: true, canEdit: true, canCopy: false } })]) {
      button('更多').click()
      expect(menu(bar, '复制块链接').disabled).toBe(true)
    }
    const { bar, button } = selectionBar({ features: { blockStyle: false }, toolbar: { marksAllow: ['bold'] } })
    expect(button('缩进和对齐')).toBeNull()
    button('更多').click()
    expect(menu(bar, '行内代码')).toBeUndefined()
  })
})

describe('Feishu column layout', () => {
  it('keeps controls live after value-equal setContent and actual facade loading', () => {
    const editor = mount([layout()])
    editor.commands.setContent(editor.getJSON())
    editor.view.dom.querySelector('.lark-doc-column-add').click()
    expect(editor.state.doc.firstChild.childCount).toBe(3)
    editor.commands.setContent(editor.getJSON())
    startResize(editor)
    window.dispatchEvent(new MouseEvent('pointerup'))
    expect(editor.state.doc.firstChild.child(0).attrs.width).toBeGreaterThan(100 / 3)
    const doc = mountFacade()
    doc.getEditor().view.dom.querySelector('.lark-doc-column-add').click()
    expect(doc.getJSON().content[0].content).toHaveLength(4)
    expect(document.activeElement).toBe(doc.getEditor().view.dom)
  })

  it('honors initial and changing feature flags for API, controls, Backspace and pending gestures', async () => {
    const doc = mountFacade({ features: { columns: false } }), editor = doc.getEditor()
    const before = doc.getJSON(), grid = editor.view.dom.querySelector('[data-type="columns"]')
    expect(grid.dataset.columnsEditable).toBe('false')
    grid.querySelector('.lark-doc-column-add').click()
    expect(editor.commands.addLayoutColumn(1)).toBe(false)
    expect(editor.commands.insertColumns(2)).toBe(false)
    editor.commands.setTextSelection(1 + editor.state.doc.firstChild.child(0).nodeSize + 2)
    expect(editor.commands.removeEmptyLayoutColumn()).toBe(false)
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
    expect(doc.getJSON()).toEqual(before)
    editor.commands.setTextSelection(editor.state.doc.firstChild.nodeSize + 1)
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
    expect(doc.getJSON()).toEqual(before)
    doc.patchProps({ config: { features: { columns: true } } })
    await Promise.resolve()
    expect(grid.dataset.columnsEditable).toBe('true')
    startResize(editor)
    expect(grid.classList.contains('is-resizing')).toBe(true)
    doc.patchProps({ config: { features: { columns: false } } })
    await Promise.resolve()
    expect(grid.classList.contains('is-resizing')).toBe(false)
    window.dispatchEvent(new MouseEvent('pointerup'))
    expect(doc.getJSON()).toEqual(before)
    editor.commands.insertContentAt(3, '正文仍可编辑')
    expect(editor.state.doc.firstChild.textContent).toContain('正文仍可编辑')
  })

  it('normalizes legacy non-percentage weights on completed layout changes, preserving content and undo', () => {
    const old = layout(3)
    old.content.forEach(column => { delete column.attrs.width })
    const editor = mount([old]), before = editor.getJSON()
    expect(before.content[0].content.map(column => column.attrs.width)).toEqual([50, 50, 50])
    startResize(editor)
    window.dispatchEvent(new MouseEvent('pointerup'))
    const widths = editor.state.doc.firstChild.content.content.map(column => column.attrs.width)
    expect(widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(100)
    expect(widths[0]).toBeCloseTo(100 / 3 + 24 / 820 * 100)
    expect(editor.state.doc.firstChild.child(0).firstChild.attrs.blockId).toBe('p_original')
    editor.commands.undo()
    expect(editor.getJSON()).toEqual(before)
    editor.commands.addLayoutColumn(1)
    editor.state.doc.firstChild.forEach(column => expect(column.attrs.width).toBeCloseTo(25, 8))
    editor.commands.undo()
    expect(editor.getJSON()).toEqual(before)
  })
  it('wraps the current paragraph and keeps its identity, text and caret through undo/redo', () => {
    const editor = mount()
    editor.commands.setTextSelection(3)
    expect(editor.commands.insertColumns(2)).toBe(true)
    const grid = editor.state.doc.firstChild
    expect(grid.child(0).firstChild.attrs.blockId).toBe('p_original')
    expect(grid.child(0).textContent).toBe('当前段落')
    expect(editor.state.selection.from).toBe(5)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.firstChild.type.name).toBe('paragraph')
    expect(editor.state.doc.firstChild.attrs.blockId).toBe('p_original')
    expect(editor.commands.redo()).toBe(true)
    expect(editor.state.doc.firstChild.childCount).toBe(2)
  })

  it('adds editable columns beyond five without losing existing content', () => {
    const editor = mount([layout()])
    for (let count = 3; count <= 10; count += 1) {
      expect(editor.commands.addLayoutColumn(1)).toBe(true)
      expect(editor.state.doc.firstChild.childCount).toBe(count)
      expect(editor.state.doc.firstChild.child(0).firstChild.attrs.blockId).toBe('p_original')
      expect(editor.state.doc.firstChild.child(1).firstChild.type.name).toBe('paragraph')
    }
    expect(validateDocument(editor.getJSON(), editor.schema)).toBeTruthy()
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.firstChild.childCount).toBe(9)
  })

  it('Backspace removes only an empty column, then unwraps the survivor with the same paragraph ID', () => {
    const editor = mount([layout(3)])
    const emptyPos = () => 1 + editor.state.doc.firstChild.child(0).nodeSize
    editor.commands.setTextSelection(emptyPos() + 2)
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
    expect(editor.state.doc.firstChild.childCount).toBe(2)
    editor.commands.setTextSelection(emptyPos() + 2)
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
    expect(editor.state.doc.firstChild.type.name).toBe('paragraph')
    expect(editor.state.doc.firstChild.attrs.blockId).toBe('p_original')
    expect(editor.state.doc.firstChild.textContent).toBe('保留正文')
    editor.commands.undo()
    expect(editor.state.doc.firstChild.childCount).toBe(2)
  })

  it('keeps a populated column and blocks layout mutations in read mode', () => {
    const editor = mount([layout()])
    editor.commands.setTextSelection(3)
    expect(editor.commands.removeEmptyLayoutColumn()).toBe(false)
    editor.setEditable(false)
    const before = editor.getJSON()
    expect(editor.commands.addLayoutColumn(1)).toBe(false)
    expect(editor.commands.insertColumns(3)).toBe(false)
    expect(editor.getJSON()).toEqual(before)
  })

  it('retains fractional widths smaller than ten percent through HTML and JSON', () => {
    const editor = mount([layout(12)])
    expect(editor.state.doc.firstChild.child(0).attrs.width).toBeCloseTo(100 / 12)
    const html = editor.getHTML()
    editor.commands.setContent(html)
    expect(editor.state.doc.firstChild.childCount).toBe(12)
    expect(editor.state.doc.firstChild.child(0).attrs.width).toBeCloseTo(100 / 12)
    expect(validateDocument(editor.getJSON(), editor.schema)).toBeTruthy()
  })

  function startResize(editor) {
    const grid = editor.view.dom.querySelector('[data-type="columns"]')
    grid.getBoundingClientRect = () => ({ width: 820 })
    grid.querySelector('.lark-doc-column-divider').dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 164, bubbles: true }))
    document.body.dispatchEvent(new MouseEvent('pointermove', { clientX: 188, bubbles: true }))
    return grid
  }

  it('044 权重按本组比例回显，拖动外列不改内列，取消、提交与撤销保持正确读数', async () => {
    const outer = layout(2), inner = layout(3)
    inner.attrs.blockId = 'layout_inner'
    inner.content[0].content[0].attrs.blockId = 'p_inner'
    outer.content[0].attrs.width = 3
    outer.content[1].attrs.width = 2
    outer.content[1].content = [inner]
    const editor = mount([outer])
    await Promise.resolve()
    const before = editor.getJSON()
    const read = () => [...editor.view.dom.querySelectorAll('.lark-doc-column-percentage')].map(n => n.textContent)
    const expected = ['60%', '33%', '33%', '33%', '40%']
    expect(read()).toEqual(expected)
    startResize(editor)
    expect(read()).toEqual(['63%', '33%', '33%', '33%', '37%'])
    window.dispatchEvent(new Event('pointercancel'))
    expect(read()).toEqual(expected)
    expect(editor.getJSON()).toEqual(before)
    startResize(editor)
    window.dispatchEvent(new Event('pointerup'))
    expect(read()).toEqual(['63%', '33%', '33%', '33%', '37%'])
    editor.commands.undo()
    expect(read()).toEqual(expected)
    expect(editor.getJSON()).toEqual(before)
  })
  it('044 调整过程收到另一列的新权重时，预览恢复为最新比例', async () => {
    const editor = mount([layout()])
    const grid = startResize(editor)
    const second = editor.state.doc.firstChild.firstChild.nodeSize + 1
    editor.view.dispatch(editor.state.tr.setNodeMarkup(second, undefined, { width: 25 }))
    window.dispatchEvent(new Event('pointerup'))
    await Promise.resolve()
    expect(grid.classList.contains('is-resizing')).toBe(false)
    expect(grid.children[1].style.flexGrow).toBe('25')
    expect([...grid.querySelectorAll('.lark-doc-column-percentage')].map(n => n.textContent)).toEqual(['67%', '33%'])
  })
  it('044 其它触点不能提前提交拖动', () => {
    const editor = mount([layout()])
    const before = editor.getJSON()
    const grid = editor.view.dom.querySelector('[data-type="columns"]')
    grid.getBoundingClientRect = () => ({ width: 800 })
    const pointer = (kind, pointerId, clientX) => Object.assign(new MouseEvent(kind, { clientX, bubbles: true }), { pointerId })
    grid.querySelector('.lark-doc-column-divider').dispatchEvent(pointer('pointerdown', 1, 200))
    window.dispatchEvent(pointer('pointermove', 1, 240))
    window.dispatchEvent(pointer('pointerup', 2, 240))
    expect(editor.getJSON()).toEqual(before)
    window.dispatchEvent(pointer('pointerup', 1, 240))
    expect(editor.state.doc.firstChild.firstChild.attrs.width).toBeCloseTo(55)
  })

  it('resizes only the adjacent pair by the measured full-grid delta and commits once on release', () => {
    const editor = mount([layout(5)])
    const before = editor.getJSON()
    const grid = startResize(editor)
    expect(editor.getJSON()).toEqual(before)
    expect(grid.classList.contains('is-resizing')).toBe(true)
    window.dispatchEvent(new MouseEvent('pointerup'))
    const columns = editor.state.doc.firstChild
    expect(columns.child(0).attrs.width).toBeCloseTo(22.926829, 5)
    expect(columns.child(1).attrs.width).toBeCloseTo(17.073171, 5)
    expect(columns.child(2).toJSON()).toEqual(before.content[0].content[2])
    expect(columns.child(0).firstChild.attrs.blockId).toBe('p_original')
    editor.commands.undo()
    expect(editor.getJSON()).toEqual(before)
  })

  it.each(['escape', 'cancel', 'readonly', 'document'])('discards a resize on %s without stale width writes', mode => {
    const editor = mount([layout(5)])
    const before = editor.getJSON()
    const grid = startResize(editor)
    if (mode === 'escape') {
      const stopper = event => event.stopPropagation()
      editor.view.dom.addEventListener('keydown', stopper)
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      editor.view.dom.removeEventListener('keydown', stopper)
    }
    if (mode === 'cancel') window.dispatchEvent(new Event('pointercancel'))
    if (mode === 'readonly') editor.setEditable(false)
    if (mode === 'document') editor.commands.insertContentAt(3, '新增')
    const changed = editor.getJSON()
    window.dispatchEvent(new MouseEvent('pointerup'))
    expect(editor.getJSON()).toEqual(mode === 'document' ? changed : before)
    expect(grid.classList.contains('is-resizing')).toBe(false)
    expect(editor.state.doc.firstChild.child(0).attrs.width).toBe(20)
  })

  it('clamps dragging at the source one-of-24 width unit and preserves the adjacent total', () => {
    const editor = mount([layout(5)])
    startResize(editor)
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: -500 }))
    window.dispatchEvent(new MouseEvent('pointerup'))
    expect(editor.state.doc.firstChild.child(0).attrs.width).toBeCloseTo(100 / 24, 6)
    expect(editor.state.doc.firstChild.child(1).attrs.width).toBeCloseTo(40 - 100 / 24, 6)
  })
})
