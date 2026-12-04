/** 高亮块（callout）：emoji 图标 + 背景/边框/文字色，全部经安全校验进 schema。 */
import { getRenderedAttributes, Node, mergeAttributes } from '@tiptap/core'
import { safeColor } from '../documentOperations'
import { isEmojiGlyph } from '../emoji/lookup'

// 0.11 只有 12 个硬编码图标；P4-03 起图标来自 emojibase 全量表，白名单收敛成一次查表。
// 空块的默认图标沿用 `💡`（02 §654）。
const CALLOUT_EMOJI_DEFAULT = '💡'
const safeCalloutEmoji = (value) => (isEmojiGlyph(value) ? String(value) : CALLOUT_EMOJI_DEFAULT)

const Callout = Node.create({
  name: 'callout', group: 'block', content: 'block+', defining: true,
  addAttributes() {
    return {
      backgroundColor: { default: null, parseHTML: (el) => safeColor(el.style.backgroundColor) ? el.style.backgroundColor : null, renderHTML: (attrs) => attrs.backgroundColor && safeColor(attrs.backgroundColor) ? { style: `background-color: ${attrs.backgroundColor}` } : {} },
      borderColor: { default: null, parseHTML: (el) => safeColor(el.style.borderColor) ? el.style.borderColor : null, renderHTML: (attrs) => attrs.borderColor && safeColor(attrs.borderColor) ? { style: `border-color: ${attrs.borderColor}` } : {} },
      color: { default: null, parseHTML: (el) => safeColor(el.style.color) ? el.style.color : null, renderHTML: (attrs) => attrs.color && safeColor(attrs.color) ? { style: `color: ${attrs.color}` } : {} },
      emoji: { default: CALLOUT_EMOJI_DEFAULT, validate: (value) => { if (!isEmojiGlyph(value)) throw new Error('无效高亮块图标') }, parseHTML: (el) => safeCalloutEmoji(el.getAttribute('data-emoji')), renderHTML: (attrs) => ({ 'data-emoji': safeCalloutEmoji(attrs.emoji) }) },
    }
  },
  parseHTML() { return [{ tag: 'div[data-type="callout"]' }] },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'callout' }), 0] },
  addNodeView() {
    const onEmojiClick = this.options.onEmojiClick
    if (!onEmojiClick) return null
    return ({ editor, view, node, getPos }) => {
      const owner = view.dom.ownerDocument
      const dom = owner.createElement('div')
      dom.dataset.type = 'callout'
      const icon = owner.createElement('button')
      icon.type = 'button'
      icon.className = 'lark-doc-callout-emoji-trigger'
      icon.contentEditable = 'false'
      icon.setAttribute('data-lark-doc-ui', '')
      icon.setAttribute('aria-label', '更换块内表情')
      icon.setAttribute('aria-haspopup', 'menu')
      icon.setAttribute('aria-expanded', 'false')
      icon.__ldCalloutPosition = getPos
      icon.addEventListener('mousedown', event => event.preventDefault())
      icon.addEventListener('click', () => onEmojiClick(icon, getPos))
      const contentDOM = owner.createElement('div')
      contentDOM.className = 'lark-doc-callout-content'
      dom.append(icon, contentDOM)
      let rendered = {}
      const sync = (next) => {
        const attrs = getRenderedAttributes(next, editor.extensionManager.attributes)
        for (const key of Object.keys(rendered)) {
          if (!(key in attrs)) dom.removeAttribute(key)
        }
        for (const [key, value] of Object.entries(attrs)) {
          if (rendered[key] !== value) dom.setAttribute(key, value)
        }
        rendered = attrs
        icon.textContent = safeCalloutEmoji(next.attrs.emoji)
      }
      sync(node)
      return {
        dom, contentDOM,
        stopEvent: event => icon.contains(event.target),
        update(next) {
          if (next.type !== node.type) return false
          sync(next)
          return true
        },
        ignoreMutation: mutation => mutation.type !== 'selection' && !contentDOM.contains(mutation.target),
      }
    }
  },
})

export { CALLOUT_EMOJI_DEFAULT, safeCalloutEmoji, Callout }
