/** 代码块扩展：语言标记进 data-language，并透传图表/高亮性能配置。 */
import CodeBlock from '@tiptap/extension-code-block'
import { clampBlockIndent } from '../documentOperations'
// 代码块 NodeView（语言下拉 / 高亮 / 图表）查注册表，注册表实现见 core/nodeviews/registry。
// 阶段 2 起代码块是 core 自带的纯 DOM NodeView（三端共用），无人注册时直接回落它。
import { getNodeView } from '../nodeviews/registry'
import { validateAttribute } from './shared'

let codeViewFactory, codeViewLoad

function lazyCodeBlockView(props) {
  if (codeViewFactory) return codeViewFactory(props)
  const doc = props.view.dom.ownerDocument
  const dom = doc.createElement('div')
  const body = doc.createElement('div')
  const contentDOM = doc.createElement('pre')
  dom.className = 'lark-doc-code is-loading-controls'
  body.className = 'lark-doc-code-body'
  contentDOM.className = 'lark-doc-code-input'
  contentDOM.spellcheck = false
  body.append(contentDOM)
  dom.append(body)

  let node = props.node, active, destroyed = false
  function identify() {
    if (node.attrs.blockId) dom.setAttribute('data-block-id', node.attrs.blockId)
    else dom.removeAttribute('data-block-id')
  }
  function load() {
    dom.setAttribute('aria-busy', 'true')
    if (!codeViewLoad) codeViewLoad = import('../nodeviews/code-block').then(module => {
      codeViewFactory = module.createCodeBlockNodeView
      return codeViewFactory
    }).catch(error => { codeViewLoad = null; throw error })
    codeViewLoad.then(create => {
      if (destroyed || props.editor.isDestroyed) return
      active = create({ ...props, node }, { dom, body, contentDOM })
      for (const [name, value] of Object.entries(active)) if (!(name in nodeView)) nodeView[name] = value
      dom.removeAttribute('aria-busy')
    }).catch(() => {
      if (destroyed || props.editor.isDestroyed) return
      dom.removeAttribute('aria-busy')
      const retry = doc.createElement('button')
      retry.type = 'button'
      retry.contentEditable = 'false'
      retry.textContent = '代码工具加载失败，重试'
      retry.addEventListener('click', () => { retry.remove(); load() }, { once: true })
      dom.prepend(retry)
    })
  }
  const nodeView = {
    dom, contentDOM,
    update(next) {
      if (next.type !== node.type) return false
      node = next
      if (active) return active.update(next)
      identify()
      return true
    },
    stopEvent(event) { return active ? active.stopEvent(event) : !contentDOM.contains(event.target) },
    ignoreMutation(mutation) {
      return active ? active.ignoreMutation(mutation) : mutation.type !== 'selection' &&
        (mutation.type === 'attributes' || !contentDOM.contains(mutation.target))
    },
    destroy() { destroyed = true; active?.destroy() },
  }
  identify()
  load()
  return nodeView
}

const DIAGRAM_LANGUAGES = Object.freeze(['mermaid'])
export function isDiagramLanguage(name) { return DIAGRAM_LANGUAGES.includes(name) }
export function listDiagramLanguages() { return DIAGRAM_LANGUAGES.slice() }

function codeExtension(config, canCopy) {
  return CodeBlock.extend({
    // Source code accepts revision suggestions, while ordinary formatting stays disabled.
    marks: 'revision',
    addKeyboardShortcuts() {
      return {
        ...this.parent?.(),
        'Mod-a': () => {
          const { $from, $to } = this.editor.state.selection
          if (!this.editor.isEditable || !$from.sameParent($to) || $from.parent.type.name !== this.name) return false
          const from = $from.start(), to = $from.end()
          // A second select-all can expand to the document; an empty source
          // stays scoped so replacing it cannot remove neighbouring blocks.
          if (from !== to && $from.pos === from && $to.pos === to) return false
          return this.editor.commands.setTextSelection({ from, to })
        },
      }
    },
    addAttributes() {
      return {
        language: { default: 'plaintext', parseHTML: (el) => el.getAttribute('data-language') || Array.from(el.firstElementChild?.classList || []).find((name) => name.startsWith('language-'))?.slice(9) || 'plaintext', renderHTML: ({ language }) => ({ 'data-language': /^[\w+-]{0,32}$/.test(language) ? language : 'plaintext' }) },
        caption: {
          default: '',
          validate: validateAttribute('codeBlock.caption', value => typeof value === 'string' && value.length <= 100000 && !value.includes('\u0000')),
          parseHTML: el => el.getAttribute('data-caption') || '',
          renderHTML: ({ caption }) => caption ? { 'data-caption': caption } : {},
        },
        wrap: {
          default: false,
          parseHTML: el => el.getAttribute('data-code-wrap') === 'true',
          renderHTML: ({ wrap }) => wrap ? { 'data-code-wrap': 'true' } : {},
        },
        deletionRevisionId: {
          default: '',
          validate: validateAttribute('codeBlock.deletionRevisionId', value => typeof value === 'string' && value.length <= 100000 && !value.includes('\u0000')),
          parseHTML: el => el.getAttribute('data-deletion-revision-id') || '',
          renderHTML: ({ deletionRevisionId }) => deletionRevisionId ? { 'data-deletion-revision-id': deletionRevisionId } : {},
        },
        deletionAuthor: {
          default: '',
          validate: validateAttribute('codeBlock.deletionAuthor', value => typeof value === 'string' && value.length <= 100000 && !value.includes('\u0000')),
          parseHTML: el => el.getAttribute('data-deletion-author') || '',
          renderHTML: ({ deletionAuthor }) => deletionAuthor ? { 'data-deletion-author': deletionAuthor } : {},
        },
        // 飞书的代码块可以整体缩进（缩进的是盒子，不是盒内文本），上限与文本块一致。
        indent: {
          default: 0,
          parseHTML: (el) => clampBlockIndent(el.getAttribute('data-indent')),
          renderHTML: ({ indent }) => (clampBlockIndent(indent) ? { 'data-indent': clampBlockIndent(indent) } : {}),
        },
      }
    },
    addStorage() { return { lastLanguage: 'plaintext', lastWrap: false } },
    addCommands() {
      const attributes = (state, value) => ({
        ...(state.selection.$from.parent.type.name === this.name ? state.selection.$from.parent.attrs : {
          language: this.editor.storage[this.name].lastLanguage,
          wrap: this.editor.storage[this.name].lastWrap,
        }),
        ...value,
      })
      return {
        ...this.parent?.(),
        setCodeBlock: value => ({ commands, state }) => commands.setNode(this.name, attributes(state, value)),
        toggleCodeBlock: value => ({ commands, state }) => commands.toggleNode(this.name, 'paragraph', attributes(state, value)),
      }
    },
    // 代码块 NodeView（语言下拉 / 高亮 / 图表）查注册表。
    addNodeView() { return getNodeView('codeBlock') || lazyCodeBlockView },
  }).configure({
    syntaxHighlight: config?.performance?.syntaxHighlight !== false,
    diagram: config?.features?.diagram !== false,
    diagramScriptUrl: (config?.performance && config.performance.diagramScriptUrl) || null,
    canCopy,
  })
}

export { codeExtension }
