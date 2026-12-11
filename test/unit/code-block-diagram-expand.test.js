// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Schema } from '@tiptap/pm/model'

const schema = new Schema({ nodes: {
  doc: { content: 'block+' },
  text: { group: 'inline' },
  codeBlock: { group: 'block', content: 'text*', attrs: { language: { default: 'plaintext' } } },
} })

const SINGLE = 'stateDiagram-v2 [*] --> 空闲 空闲 --> 运行中: 启动 运行中 --> 已暂停: 暂停 已暂停 --> 运行中: 恢复 运行中 --> [*]: 停止'

const mounted = []
const unregister = []
let createCodeBlockNodeView
let registerFeature

beforeEach(async () => {
  vi.resetModules()
  ;({ createCodeBlockNodeView } = await import('../../src/core/nodeviews/code-block'))
  ;({ registerFeature } = await import('../../src/core/features/registry'))
  unregister.push(registerFeature('mermaid', () => ({
    initialize: vi.fn(),
    render: vi.fn(async () => ({ svg: '<svg><text>图</text></svg>' })),
  })))
})

afterEach(() => {
  mounted.splice(0).forEach(view => view.destroy())
  unregister.splice(0).forEach(dispose => dispose())
  vi.restoreAllMocks()
  document.body.textContent = ''
})

function node(source) {
  return schema.node('codeBlock', { language: 'mermaid' }, schema.text(source))
}

/** 最小的 ProseMirror View 替身：只记录写回事务。 */
function mountWithView(source) {
  const calls = { insert: null, dispatched: 0 }
  const docNode = node(source)
  const tr = {
    insertText(text, from, to) { calls.insert = { text, from, to }; return tr },
  }
  const view = {
    state: { doc: { nodeAt: () => docNode, content: { size: source.length + 16 } }, tr },
    dispatch() { calls.dispatched += 1 },
  }
  const nodeView = createCodeBlockNodeView({
    node: docNode,
    editor: { isEditable: true, isDestroyed: false },
    extension: { options: {} },
    view,
    getPos: () => 0,
  })
  mounted.push(nodeView)
  document.body.appendChild(nodeView.dom)
  return { nodeView, calls }
}

describe('进入编辑态时自愈塌陷源码', () => {
  it('单行 stateDiagram 点「编辑源码」同步展开，先于用户的第一笔编辑', () => {
    const { nodeView, calls } = mountWithView(SINGLE)
    const button = Array.from(nodeView.dom.querySelectorAll('button'))
      .find(item => item.textContent === '编辑源码')
    expect(button).toBeTruthy()
    button.click()
    expect(calls.dispatched).toBe(1)
    expect(calls.insert.text.split('\n')).toEqual([
      'stateDiagram-v2',
      '  [*] --> 空闲',
      '  空闲 --> 运行中: 启动',
      '  运行中 --> 已暂停: 暂停',
      '  已暂停 --> 运行中: 恢复',
      '  运行中 --> [*]: 停止',
    ])
    expect(calls.insert.from).toBe(1)
    expect(calls.insert.to).toBe(1 + SINGLE.length)
  })

  it('头部独占一行的历史状态图也在编辑前恢复，保留改过的状态名及标签', () => {
    const source = SINGLE.replace('v2 ', 'v2\n  ').replace(/空闲/g, '空123闲')
    const { nodeView, calls } = mountWithView(source)
    nodeView.dom.querySelector('.lark-doc-code-toolbar button').click()
    expect(calls.insert?.text).toContain('\n  [*] --> 空123闲\n  空123闲 --> 运行中: 启动')
  })

  it('正常多行源码进入编辑态不写回', async () => {
    const multi = 'stateDiagram-v2\n  [*] --> 空闲\n  空闲 --> 运行中: 启动'
    const { nodeView, calls } = mountWithView(multi)
    const button = Array.from(nodeView.dom.querySelectorAll('button'))
      .find(item => item.textContent === '编辑源码')
    button.click()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(calls.dispatched).toBe(0)
  })

  it('无法还原的单行源码不写回（不猜语义）', async () => {
    const weird = 'stateDiagram-v2 note right of A: 说明'
    const { nodeView, calls } = mountWithView(weird)
    const button = Array.from(nodeView.dom.querySelectorAll('button'))
      .find(item => item.textContent === '编辑源码')
    button.click()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(calls.dispatched).toBe(0)
  })
})
