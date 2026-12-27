/**
 * 表格交互 —— 行列操作域：整行 / 整列选区、删除、重排、浮窗文本动作。
 *
 * `moveTableRow` / `moveTableColumn` / `deleteRow` / `deleteColumn` 都依赖
 * `selectTableLine` 建出的 CellSelection，所以选区构造与消费放在同一个文件里。
 */
import { CellSelection, TableMap, __pastedCells, selectedRect, deleteRow, deleteColumn, deleteCellSelection, moveTableRow, moveTableColumn, removeColSpan, removeRow, removeColumn, pointsAtCell, inSameTable } from '@tiptap/pm/tables'
import { Transform } from '@tiptap/pm/transform'
import { Fragment, Slice } from '@tiptap/pm/model'
import { SelectionRange } from '@tiptap/pm/state'
import { dispatchIsolatedHistory } from '../../../core/editorHistory'

class ClippedTableLineSelection extends CellSelection {
  constructor($anchorCell, $headCell, line, crossing, bounds) {
    super($anchorCell, $headCell)
    this.line = line
    this.crossing = crossing
    this.bounds = bounds
    const start = $anchorCell.start(-1)
    this.ranges = this.ranges.filter(range => !crossing.has(range.$from.pos - start - 1))
    if (bounds) {
      const table = $anchorCell.node(-1), doc = $anchorCell.doc
      const offsets = this.containedOffsets().filter(offset => start + offset !== $headCell.pos)
      offsets.unshift($headCell.pos - start)
      this.ranges = offsets.map(offset => {
        const from = start + offset + 1
        return new SelectionRange(doc.resolve(from), doc.resolve(from + table.nodeAt(offset).content.size))
      })
    }
  }

  containedOffsets() {
    return TableMap.get(this.$anchorCell.node(-1)).cellsInRect(this.bounds)
      .filter(offset => !this.crossing.has(offset))
  }

  forEachCell(callback) {
    const start = this.$anchorCell.start(-1)
    if (this.bounds) {
      const table = this.$anchorCell.node(-1)
      for (const offset of this.containedOffsets()) callback(table.nodeAt(offset), start + offset)
      return
    }
    super.forEachCell((cell, pos) => {
      if (!this.crossing.has(pos - start)) callback(cell, pos)
    })
  }

  content() {
    if (this.bounds) return this.clippedContent()
    const start = this.$anchorCell.start(-1)
    const copy = new Transform(this.$anchorCell.node(0))
    // Keep a valid clipboard grid without copying content from unselected spanning cells.
    super.forEachCell((cell, pos) => {
      if (!this.crossing.has(pos - start)) return
      copy.replaceWith(copy.mapping.map(pos + 1), copy.mapping.map(pos + cell.nodeSize - 1), cell.type.createAndFill().content)
    })
    if (!copy.docChanged) return super.content()
    const { $anchorCell, $headCell } = this
    return CellSelection.create(copy.doc, copy.mapping.map($anchorCell.pos), copy.mapping.map($headCell.pos)).content()
  }

  clippedContent() {
    const table = this.$anchorCell.node(-1), map = TableMap.get(table), rect = this.bounds
    const rows = [], seen = new Set()
    for (let row = rect.top; row < rect.bottom; row++) {
      const cells = []
      for (let col = rect.left; col < rect.right; col++) {
        const offset = map.map[row * map.width + col]
        if (seen.has(offset)) continue
        seen.add(offset)
        const cell = table.nodeAt(offset)
        if (!this.crossing.has(offset)) { cells.push(cell); continue }
        const box = map.findCell(offset)
        let attrs = cell.attrs
        if (box.left < rect.left) attrs = removeColSpan(attrs, 0, rect.left - box.left)
        if (box.right > rect.right) attrs = removeColSpan(attrs, attrs.colspan - (box.right - rect.right), box.right - rect.right)
        const rowspan = Math.min(rect.bottom, box.bottom) - Math.max(rect.top, box.top)
        cells.push(cell.type.createAndFill({ ...attrs, rowspan }))
      }
      rows.push(table.child(row).copy(Fragment.from(cells)))
    }
    return new Slice(Fragment.from(rows), 1, 1)
  }

  pasteIntoClippedCells(view, slice) {
    if (!view.editable) return true
    const { state } = view
    const { map, tableStart, top, bottom, left, right } = { ...selectedRect(state), ...this.bounds }
    const crosses = [...this.crossing].some(offset => {
      const cell = map.findCell(offset)
      return cell.top < bottom && cell.bottom > top && cell.left < right && cell.right > left
    })
    if (!crosses) return false
    if (!slice.size) return true

    const { table, tableRow, tableCell } = state.schema.nodes
    const pasted = __pastedCells(slice)
    const source = pasted?.width && pasted.height ? table.create(null, pasted.rows.map(row => tableRow.create(null, row))) : null
    const sourceMap = source && TableMap.get(source)
    const empty = !source && tableCell.createAndFill()
    const plain = empty && new Transform(empty).replace(0, empty.content.size, slice).doc.content
    const tr = state.tr
    // Replace cell contents only so a paste cannot split or overwrite an unselected merge.
    this.forEachCell((cell, pos) => {
      let value = plain
      if (sourceMap) {
        const target = map.findCell(pos - tableStart)
        const row = (target.top - top) % sourceMap.height
        const column = (target.left - left) % sourceMap.width
        value = source.nodeAt(sourceMap.map[row * sourceMap.width + column] ?? -1)?.content
      }
      if (value) tr.replaceWith(tr.mapping.map(pos + 1), tr.mapping.map(pos + cell.nodeSize - 1), value)
    })
    if (tr.docChanged) view.dispatch(tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView())
    return true
  }

  getBookmark() {
    return clippedLineBookmark(super.getBookmark(), this.line, this.bounds)
  }

  getCollaborationUndoBookmark() {
    const { $anchorCell, $headCell, line, bounds } = this
    const { width, height } = TableMap.get($anchorCell.node(-1))
    return {
      anchor: $anchorCell.pos,
      head: $headCell.pos,
      resolve(doc, anchor, head) {
        const $anchor = doc.resolve(anchor), $head = doc.resolve(head)
        if (!pointsAtCell($anchor) || !pointsAtCell($head) || !inSameTable($anchor, $head)) return null
        const map = TableMap.get($anchor.node(-1))
        if (map.width !== width || map.height !== height) return null
        const restored = restoreClippedSelection(new CellSelection($anchor, $head), line, bounds)
        return restored instanceof ClippedTableLineSelection ? restored : null
      },
    }
  }

  map(doc, mapping) {
    const mapped = super.map(doc, mapping)
    if (!(mapped instanceof CellSelection)) return mapped
    const before = this.$anchorCell.node(-1), after = mapped.$anchorCell.node(-1)
    if (before === after) return new ClippedTableLineSelection(mapped.$anchorCell, mapped.$headCell, this.line, this.crossing, this.bounds)
    const previousMap = TableMap.get(before), nextMap = TableMap.get(after)
    if (previousMap.width !== nextMap.width || previousMap.height !== nextMap.height) return mapped
    return restoreClippedSelection(mapped, this.line, this.bounds)
  }
}

function clippedLineBookmark(bookmark, line, bounds) {
  return {
    map: mapping => clippedLineBookmark(bookmark.map(mapping), line, bounds),
    resolve: doc => restoreClippedSelection(bookmark.resolve(doc), line, bounds),
  }
}

function restoreClippedSelection(selection, line, bounds) {
  if (!(selection instanceof CellSelection)) return selection
  const { $anchorCell, $headCell } = selection
  const start = $anchorCell.start(-1), map = TableMap.get($anchorCell.node(-1))
  const axis = line.lineAxis
  const rect = bounds ? line : map.rectBetween($anchorCell.pos - start, $headCell.pos - start)
  const first = axis === 'row' ? rect.top : rect.left
  const last = (axis === 'row' ? rect.bottom : rect.right) - 1
  const backwards = $anchorCell.pos > $headCell.pos
  const next = selectContainedCells($anchorCell.node(0), map, start, axis,
    backwards ? last : first, backwards ? first : last)
  return next?.eq(selection) ? next : selection
}

export function selectedTableRect(state) {
  const actual = selectedRect(state)
  return state.selection instanceof ClippedTableLineSelection ? { ...actual, ...state.selection.line } : actual
}
export function hasExplicitTableLineBounds(selection) {
  return selection instanceof ClippedTableLineSelection && !!selection.bounds
}

function deleteWithinTableLine(state, rect, column) {
  const first = column ? rect.left : rect.top
  const end = column ? rect.right : rect.bottom
  if (first === 0 && end === (column ? rect.map.width : rect.map.height)) return null
  const tr = state.tr, remove = column ? removeColumn : removeRow
  for (let index = end - 1; index >= first; index--) {
    remove(tr, rect, index)
    if (index > first) {
      rect.table = tr.doc.nodeAt(rect.tableStart - 1)
      rect.map = TableMap.get(rect.table)
    }
  }
  return tr
}

function selectContainedCells(doc, map, start, axis, index, endIndex) {
  const first = Math.min(index, endIndex), last = Math.max(index, endIndex)
  const rows = axis === 'row'
  const length = rows ? map.height : map.width
  const crossSize = rows ? map.width : map.height
  const cellAt = (line, cross) => map.map[rows ? line * map.width + cross : cross * map.width + line]
  const crossing = new Set()
  for (let cross = 0; cross < crossSize; cross += 1) {
    if (first > 0 && cellAt(first, cross) === cellAt(first - 1, cross)) crossing.add(cellAt(first, cross))
    if (last + 1 < length && cellAt(last, cross) === cellAt(last + 1, cross)) crossing.add(cellAt(last, cross))
  }
  if (!crossing.size) return null

  const line = rows
    ? { left: 0, right: map.width, top: first, bottom: last + 1, lineAxis: axis }
    : { left: first, right: last + 1, top: 0, bottom: map.height, lineAxis: axis }
  let left = map.width, right = 0, top = map.height, bottom = 0
  for (let row = line.top; row < line.bottom; row += 1) {
    for (let col = line.left; col < line.right; col += 1) {
      if (crossing.has(map.map[row * map.width + col])) continue
      left = Math.min(left, col)
      right = Math.max(right, col + 1)
      top = Math.min(top, row)
      bottom = Math.max(bottom, row + 1)
    }
  }
  const preservesLine = rows ? top === first && bottom === last + 1 : left === first && right === last + 1
  if (!preservesLine) return null
  const topLeft = map.map[top * map.width + left], bottomRight = map.map[(bottom - 1) * map.width + right - 1]
  const topRight = map.map[top * map.width + right - 1], bottomLeft = map.map[(bottom - 1) * map.width + left]
  // Either diagonal can bound the same grid when a merged cell crosses a corner.
  const diagonal = [[topLeft, bottomRight], [topRight, bottomLeft]].find(([a, b]) => {
    if (crossing.has(a) || crossing.has(b)) return false
    const rect = map.rectBetween(a, b)
    return rect.left === left && rect.right === right && rect.top === top && rect.bottom === bottom
  })
  const bounds = diagonal ? null : { left, right, top, bottom }
  const offsets = diagonal || map.cellsInRect(bounds).filter(offset => !crossing.has(offset))
  const firstCell = Math.min(...offsets), lastCell = Math.max(...offsets)
  const $first = doc.resolve(start + firstCell), $last = doc.resolve(start + lastCell)
  return index <= endIndex
    ? new ClippedTableLineSelection($first, $last, line, crossing, bounds)
    : new ClippedTableLineSelection($last, $first, line, crossing, bounds)
}

export const tableLineMethods = {
  selectTableLine(axis, index, endIndex = index, target) {
    const editor = this.editor
    const found = target || this.tableOverlayTablePos()
    if (!editor || !found || editor.state.doc.nodeAt(found.pos) !== found.node) return false
    const map = TableMap.get(found.node)
    const limit = axis === 'column' ? map.width : map.height
    if (![index, endIndex].every(value => Number.isInteger(value) && value >= 0 && value < limit)) return false
    const anchor = axis === 'column' ? map.map[index] : map.map[index * map.width]
    const head = axis === 'column' ? map.map[(map.height - 1) * map.width + endIndex] : map.map[(endIndex + 1) * map.width - 1]
    // ⚠️ 这里必须是「单元格节点边界」位置（tableStart + mapOffset），不能 +1 进单元格内容：
    // pointsAtCell() 要求 $pos.parent 是 tableRow 且 $pos.nodeAfter 是 cell，
    // 传内容位置会让 rectBetween/findCell 抛 RangeError，被 catch 吞掉后表现为「点了没反应」。
    const start = found.pos + 1
    try {
      const doc = editor.state.doc
      const $anchor = doc.resolve(start + anchor)
      const $head = doc.resolve(start + head)
      const selection = selectContainedCells(doc, map, start, axis, index, endIndex) || (axis === 'column'
        ? CellSelection.colSelection($anchor, $head)
        : CellSelection.rowSelection($anchor, $head))
      editor.view.dispatch(editor.state.tr.setSelection(selection))
      return true
    } catch {
      return false
    }
  },

  onTableSelectLine(axis, index, event = {}) {
    const previous = this.tableSelectedLine
    const anchor = event.shiftKey && previous?.axis === axis ? previous.index : index
    if (!this.writable() || !this.selectTableLine(axis, anchor, index)) return
    const rect = selectedTableRect(this.editor.state)
    this.tableSelectedLine = { axis, index: anchor, endIndex: index, from: axis === 'column' ? rect.left : rect.top, to: axis === 'column' ? rect.right : rect.bottom }
    // 程序化触发（键盘 / 合成事件）也要解除 dismiss，且必须**显式刷新浮窗**：
    // selectTableLine 的 dispatch 发生在 tableSelectedLine 赋值之前，那一轮
    // selection 钩子读到的还是 null，浮窗不会自己冒出来。
    this._tableUiToolbarDismissed = false
    this._tableUiClicked = true
    this.refreshTableUiVisibility()
  },

  deleteSelectedTableLine() {
    const editor = this.editor
    if (!editor?.view || this.effectiveReadonly || !this.writable()) return false
    const state = editor.state
    if (!(state.selection instanceof CellSelection)) return false
    let rect
    try { rect = selectedTableRect(state) } catch { return false }
    const { map } = rect
    const fullColumn = rect.top === 0 && rect.bottom === map.height
    const fullRow = rect.left === 0 && rect.right === map.width
    if (!fullColumn && !fullRow) return false
    const column = fullColumn && rect.lineAxis !== 'row'
    const command = column ? deleteColumn : deleteRow
    let applied = false
    try {
      if (hasExplicitTableLineBounds(state.selection)) {
        const tr = deleteWithinTableLine(state, rect, column)
        if (tr?.docChanged) {
          dispatchIsolatedHistory(editor, tr)
          applied = true
        }
      } else applied = command(state, tr => dispatchIsolatedHistory(editor, tr))
    } catch { applied = false }
    if (applied) {
      // 删完立刻清掉选择条标记并刷新几何层：否则选择条还标着旧的「选择第 N 列」，
      // 看起来像删错了相邻列（v12 probe-delete2 实测到的状态滞后）。
      this.tableSelectedLine = null
      this.$nextTick(() => {
        this.updateTableBoundary?.()
        this.refreshTableOverlays?.()
        this.refreshTableTools?.()
      })
    }
    return applied
  },

  onTableDeleteKeyDown(event) {
    if (event.key !== 'Delete' && event.key !== 'Backspace') return
    if (event.defaultPrevented || this.effectiveReadonly || !this.writable()) return
    const editor = this.editor
    if (!editor?.view?.dom) return
    const state = editor.state
    if (!(state.selection instanceof CellSelection)) return
    // 焦点必须落在本实例的编辑器或 overlay 内，避免同页多实例 / 外部输入框误删。
    const target = event.target
    const overlay = this._tableOverlaysUi?.el
    if (!editor.view.dom.contains(target) && !(overlay && overlay.contains(target))) return
    if (!deleteCellSelection(state)) return
    event.preventDefault()
    event.stopPropagation()
    deleteCellSelection(state, editor.view.dispatch)
  },

  onTableReorderMove(axis, from, to, x, y) {
    this._tableReorder = { axis, from, to, x, y }
    this.refreshTableOverlays()
  },

  onTableReorderCancel() {
    this._tableReorder = null
    this.refreshTableOverlays()
  },

  onTableReorderEnd(axis, from, to) {
    this._tableReorder = null
    this.tableSelectedLine = null
    if (!this.writable() || from === to || !this.selectTableLine(axis, from)) {
      this.refreshTableOverlays()
      return
    }
    const editor = this.editor
    const command = axis === 'column' ? moveTableColumn : moveTableRow
    const state = editor.state
    const pos = state.selection.from
    // moveRow/moveColumn 内部靠 tr.selection 的 CellSelection 取行/列范围，
    // 所以上面那次 setSelection 不是可选步骤，删掉就会静默 false。
    let applied = false
    try {
      applied = command({ from, to, select: true, pos })(state, tr => dispatchIsolatedHistory(editor, tr))
    } catch {
      applied = false
    }
    if (!applied) this.tableSelectedLine = { axis, index: from }
    this.$nextTick(() => {
      this.updateTableBoundary()
      this.refreshTableOverlays()
    })
    this.refreshTableOverlays()
  },

  tableTextAction(id) {
    if (!this.writable()) return
    if (id === 'ai-edit') { this.$emit('ai-request', 'rewrite'); return }
    if (id === 'link') { this.openLinkDialog?.(true); return }
    if (['bold', 'italic', 'underline', 'strike', 'code'].includes(id)) this.toggleMark(id)
  },
}
