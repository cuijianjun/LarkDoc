/**
 * 文本匹配与改写：slash / mention 触发、全文查找、替换与块级移动、目录抽取。
 *
 * 从 `core/documentOperations.js` 原样搬出（函数体一行未改）。
 */
import { Fragment } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { moveDepthAllowed } from './blocks/container-depth'
import { dispatchIsolatedHistory } from './editorHistory'
import { collectHeadingEntries, computeHeadingNumbers } from './headingNumbering'


/** 检测段落中未完成的 slash 输入；返回 { from, to, query } 或 null（代码内不触发）。 */
export function getSlashMatch(state) {
  const { $from, empty } = state.selection
  if (!empty || $from.parent.type.name !== 'paragraph') return null
  const before = $from.parent.textBetween(0, $from.parentOffset, '\n', '\ufffc')
  const match = /(?:^|\s)\/([^/\s]*)$/.exec(before)
  if (!match) return null
  let inCode = false
  $from.parent.nodesBetween($from.parentOffset - match[1].length - 1, $from.parentOffset, (node) => { if (node.marks.some((mark) => mark.type.name === 'code')) inCode = true })
  return inCode ? null : { from: $from.pos - match[1].length - 1, to: $from.pos, query: match[1] }
}

/**
 * 检测文本块里未完成的 `@` 输入；返回 `{ from, to, query }` 或 null。
 *
 * 与 `getSlashMatch` 的三处差异都是 02 §19.3 的行为差异，不是随手放松：
 *   1. **标题 / 列表项里也能 @**（飞书支持），所以只排除代码块，不限定 paragraph；
 *   2. 英文或数字后需空格再输入 `@`，避免在邮件地址中误触发。
 *   3. `@` 后不吞空白：查询串只到下一个空白/`@` 为止（飞书输入「@张 三」时
 *      面板会关掉，不存在「带空格查询」）。
 *
 * IME 组字期间**不在这里挡**：`document.js` 的 `view.composing` 与
 * `compositionstart/end` 已经在触发链路上双重拦截（见该文件）。
 */
export function getMentionMatch(state) {
  const { $from, empty } = state.selection
  if (!empty) return null
  const parent = $from.parent
  if (!parent.isTextblock || parent.type.name === 'codeBlock') return null
  const before = parent.textBetween(0, $from.parentOffset, '\n', '\ufffc')
  const match = /@([^@\s]*)$/.exec(before)
  if (!match) return null
  let inCode = false
  const start = $from.parentOffset - match[1].length - 1
  if (start > 0 && /[\p{Script=Latin}\p{Number}@]/u.test(before[match.index - 1] || '')) return null
  parent.nodesBetween(start, $from.parentOffset, (node) => {
    if (node.marks.some((mark) => mark.type.name === 'code')) inCode = true
  })
  return inCode ? null : { from: $from.pos - match[1].length - 1, to: $from.pos, query: match[1] }
}

export function literalSearchPattern(query) {
  return new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
}

/**
 * 查找字符串（按字面量转义，跨块不误配）；返回 [{ from, to }] 位置数组。
 *
 * `ranges` 非空时只扫与这些区间相交的文本块（P7-01 脏区重扫用）：命中结果与全文扫描
 * 在**脏区内部**逐项相同，脏区外的命中留在旧的 DecorationSet 里不动，不需要重复给。
 */
export function findTextMatches(doc, query, ranges = null) {
  if (typeof query !== 'string' || !query) return []
  const matches = []
  const pattern = literalSearchPattern(query)
  const occurrences = (value, push) => {
    pattern.lastIndex = 0
    let match
    while ((match = pattern.exec(value))) push(match.index, match[0].length)
  }
  const scan = (node, pos) => {
    if (['image', 'codeBlock'].includes(node.type?.name) && typeof node.attrs?.caption === 'string') {
      occurrences(node.attrs.caption, (textFrom, length) => matches.push({ from: pos, to: pos + node.nodeSize, attribute: 'caption', textFrom, textTo: textFrom + length }))
    }
    if (!node.isTextblock) return true
    // Inline atoms occupy one position and cannot join two text fragments.
    occurrences(node.textBetween(0, node.content.size, '', '\ufffc'), (index, length) => matches.push({ from: pos + 1 + index, to: pos + 1 + index + length }))
    return false
  }
  if (Array.isArray(ranges) && ranges.length) ranges.forEach(range => doc.nodesBetween(range.from, range.to, scan))
  else doc.descendants(scan)
  return matches
}

/** 替换查找命中：默认替换当前/首个匹配，all=true 替换全部；返回替换数量。 */
export function replaceText(editor, query, replacement, all = false, preparedMatches = null) {
  if (!editor.isEditable || typeof replacement !== 'string') return 0
  const matches = preparedMatches || findTextMatches(editor.state.doc, query)
  const selection = editor.state.selection
  const current = matches.find((match) => match.from === selection.from && match.to === selection.to)
    || matches[editor.storage?.larkDoc?.activeIndex || 0] || matches[0]
  const selected = all ? matches : current ? [current] : []
  if (!selected.length) return 0
  const tr = editor.state.tr
  let count = 0
  selected.slice().reverse().forEach(({ from, to, attribute, textFrom, textTo }) => {
    if (attribute) {
      const node = tr.doc.nodeAt(from), value = node?.attrs.caption
      if (attribute !== 'caption' || !['image', 'codeBlock'].includes(node?.type.name) || typeof value !== 'string' || editor.storage?.larkDocRevisionTracker?.active) return
      const caption = value.slice(0, textFrom) + replacement + value.slice(textTo)
      if (caption.length > 100000 || caption.includes('\u0000')) return
      tr.setNodeMarkup(from, null, { ...node.attrs, caption })
      count += 1
      return
    }
    count += 1
    const marks = tr.doc.resolve(from).marks()
    if (replacement) tr.replaceWith(from, to, editor.state.schema.text(replacement, marks))
    else tr.delete(from, to)
  })
  if (count) editor.view.dispatch(tr)
  return count
}

/** 把 [from, to) 的完整块整体移动到 target 位置；结构非法时返回 false 不动文档。 */
export function moveBlockRange(editor, from, to, target, keepCaret = false) {
  let { doc } = editor.state
  if (!editor.isEditable || ![from, to, target].every(Number.isInteger) || from < 0 || from >= to || to > doc.content.size || target < 0 || target > doc.content.size || (target >= from && target <= to)) return false
  const tr = editor.state.tr
  const mapped = editor.storage?.larkDoc?.pagedView?.prepareBlockRange(tr, [from, to, target])
  if (mapped) { [from, to, target] = mapped; doc = tr.doc }
  // P1-05：容器嵌套深度兜底判定（拖拽 / 上移下移共用入口）。
  if (!moveDepthAllowed({ state: { doc } }, from, to, target)) return false
  const start = doc.resolve(from)
  const end = doc.resolve(to)
  const dest = doc.resolve(target)
  if (!start.sameParent(end) || start.textOffset || end.textOffset || dest.textOffset) return false
  const first = start.index()
  const last = end.index()
  if (start.pos !== start.posAtIndex(first) || end.pos !== end.posAtIndex(last) || dest.pos !== dest.posAtIndex(dest.index())) return false
  const slice = doc.slice(from, to)
  if (slice.openStart || slice.openEnd) return false
  const caret = tr.selection
  let filler = Fragment.empty
  if (!start.parent.canReplace(first, last)) {
    const empty = start.parent.type.contentMatch.defaultType?.createAndFill()
    if (!empty) return false
    filler = Fragment.from(empty)
    if (!start.parent.canReplace(first, last, filler)) return false
  }
  const step = tr.steps.length
  tr.replaceWith(from, to, filler)
  const insertAt = tr.mapping.slice(step).map(target, target > to ? -1 : 1)
  const destination = tr.doc.resolve(insertAt)
  if (!destination.parent.canReplace(destination.index(), destination.index(), slice.content)) return false
  tr.insert(insertAt, slice.content)
  if (keepCaret && caret instanceof TextSelection && caret.empty && caret.from > from && caret.from < to) {
    tr.setSelection(TextSelection.create(tr.doc, insertAt + caret.from - from)).scrollIntoView()
  }
  tr.doc.check()
  dispatchIsolatedHistory(editor, tr)
  return true
}

export function headingOutlineText(node) {
  return node.textBetween(0, node.content.size, ' ', leaf => {
    const type = leaf.type.name, attrs = leaf.attrs
    if (type === 'emoji') return leaf.type.spec.toDOM(leaf)[2]
    return attrs.name || attrs.latex || (type === 'mention' ? '未知' : ' ')
  })
}

/** 目录与正文共用编号，容器内标题不进入目录。 */
export function collectOutline(doc) {
  return collectOutlineState(doc).outline
}

export function collectOutlineState(doc) {
  const headings = collectHeadingEntries(doc)
  const numbers = computeHeadingNumbers(doc, headings)
  let maxHeadingLevel = 0
  const outline = []
  for (const { node, pos, level, hidden } of headings) {
    maxHeadingLevel = Math.max(maxHeadingLevel, level)
    if (hidden) continue
    const text = headingOutlineText(node)
    if (!text.trim()) continue
    const label = numbers.get(pos)?.label
    outline.push({ pos, level, text: label ? `${label} ${text}` : text })
  }
  return { outline, maxHeadingLevel }
}
