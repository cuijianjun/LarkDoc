/** Private actions reached from mounted block-menu rows. Original references stay host-owned. */
import { clampBlockIndent } from '../../../core/blockIndent'
import { orderedListNumbersAt, preserveConvertedListNumbers } from '../../../core/listNumbering'
import { isCommandEnabled } from '../larkDocConfig'

export function createBlockInteraction(dependencies) {
  const { EditorState, liftListItem, parseHeadingListOrigin, rememberHeadingListOrigin, restoreHeadingList, closeHistory, isBlockActionEnabled, nodeAtSafe, wrapContainerAllowed, TextSelection, blockAiAllowed, moveBlockRange, BLOCK_ID_PATTERN, safeColor, safeUrl, stepBlockIndent, dispatchIsolatedHistory, stopCollaborationUndoCapture } = dependencies
  const methods = {
    openHoveredBlockComment(range = this.handleRange) {
      if (!this.commentEntryAvailable || !this.editor || this.editor.isDestroyed) return false
      const text = this.blockTypeTextRange(range)
      if (!text || text.from >= text.to) return false
      this.savedSelection = null
      this.editor.commands.setTextSelection(text)
      return this.openSelectionComment()
    },
    blockTypeAction(id, explicitRange) {
      const feature = id === 'codeBlock' ? 'codeBlocks' : id === 'callout' ? 'callouts' : /^heading/.test(id) ? 'headings' : 'blockStyle'
      if (!this.writable() || !this.featureEnabled('blockStyle') || !this.featureEnabled(feature) || !isBlockActionEnabled(this.larkDocConfig, id)) return false
      if (!this.blockTypeActions.some(item => item.id === id) && !/^heading[1-9]$/.test(id)) return false
      const range = explicitRange || this.handleActionRange()
      const node = nodeAtSafe(this.editor?.state?.doc, range?.from)
      let text = this.blockTypeTextRange(range)
      if (!text) return false
      const numberToggle = range.to === range.from + node.nodeSize && id === 'orderedList' && node.type.name === 'heading'
      const unsetHeading = range.to === range.from + node.nodeSize && node.type.name === 'heading' && id === `heading${node.attrs.level}`
      const sourceList = node.type.name === 'heading' ? parseHeadingListOrigin(node.attrs.listOrigin) : null
      const listOrigin = unsetHeading || !numberToggle && sourceList?.type === id ? sourceList : null
      if (unsetHeading) {
        id = listOrigin?.type || (node.attrs.numbering ? 'orderedList' : 'paragraph')
        if (!isBlockActionEnabled(this.larkDocConfig, id)) return false
      }
      const heading = /^heading[1-9]$/.test(id)
      const listItem = ['listItem', 'taskItem'].includes(node.type.name)
      let headingAttrs = null, numbers = null
      if (heading && listItem && node.firstChild?.type.name === 'paragraph') {
        // Change the selected item's text, preserving its descendants as blocks.
        text = { from: range.from + 2, to: range.from + node.firstChild.nodeSize }
        const $pos = this.editor.state.doc.resolve(range.from)
        let depth = 0
        for (let n = 0; n <= $pos.depth; n++) if (['orderedList', 'bulletList', 'taskList'].includes($pos.node(n).type.name)) depth++
        const originalNumbers = orderedListNumbersAt(this.editor.state.doc, range.from)
        if (depth === 1) numbers = originalNumbers
        const nestedOrdered = depth > 1 && $pos.parent.type.name === 'orderedList'
        const start = node.attrs.numberStart || ($pos.index() === 0 && $pos.parent.attrs.start > 1 ? $pos.parent.attrs.start : null)
        headingAttrs = {
          listOrigin: rememberHeadingListOrigin($pos, originalNumbers),
          numbering: nestedOrdered,
          numberingStart: nestedOrdered ? start : null,
          indent: clampBlockIndent((node.firstChild.attrs.indent || 0) + Math.max(0, depth - 1)),
        }
      }
      this.closeBlockMenu()
      this.savedSelection = null
      if (numberToggle) return this.editor.commands.toggleLarkDocHeadingNumber(range.from)
      if (listOrigin) {
        const tr = closeHistory(this.editor.state.tr)
        const selection = restoreHeadingList(tr, range.from, listOrigin)
        if (selection == null) return false
        tr.setSelection(TextSelection.create(tr.doc, selection))
        this.editor.view.dispatch(tr.scrollIntoView())
        this.editor.view.dispatch(closeHistory(this.editor.state.tr))
        this.handleRange = this.rangeAt(selection)
        this.editor.view.focus()
        return true
      }
      if (!unsetHeading && this.blockTypeActive(id, range)) return true
      // Each chain step gets the updated selection/doc. Keep lifting and type
      // conversion in one transaction, and abort it entirely if either fails.
      const chain = this.editor.chain().command(({ tr }) => { closeHistory(tr); return true }).setTextSelection(text)
      const item = ['taskItem', 'taskList'].includes(node.type.name) ? 'taskItem' : ['listItem', 'bulletList', 'orderedList'].includes(node.type.name) ? 'listItem' : null
      if (item || ['blockquote', 'callout'].includes(node.type.name)) chain.command(({ commands, tr }) => {
        let lifted
        if (heading && item) {
          // schema-list expects a fresh mapping for each lift. Reusing the
          // chain transaction makes its second lift read stale boundaries.
          let state = EditorState.create({ doc: tr.doc, selection: tr.selection })
          lifted = true
          for (let n = state.selection.$from.depth; n > 0; n--) {
            const $from = state.selection.$from
            let ancestor = null
            for (let d = $from.depth; d > 0; d--) if (['listItem', 'taskItem'].includes($from.node(d).type.name)) { ancestor = $from.node(d).type; break }
            if (!ancestor) break
            lifted = liftListItem(ancestor)(state, next => {
              next.steps.forEach(step => tr.step(step))
              state = state.apply(next)
              tr.setSelection(TextSelection.create(tr.doc, state.selection.anchor, state.selection.head))
            })
            if (!lifted) break
          }
        } else lifted = item ? commands.liftListItem(item) : commands.lift(node.type.name)
        if (!lifted) tr.setMeta('preventDispatch', true)
        return lifted
      })
      if ((node.type.name === 'codeBlock' || unsetHeading) && ['bulletList', 'orderedList', 'taskList'].includes(id)) chain.command(({ commands, tr }) => {
        const ok = commands.setParagraph()
        if (!ok) tr.setMeta('preventDispatch', true)
        return ok
      })
      chain.command(({ commands, tr }) => {
        if (tr.getMeta('preventDispatch')) return false
        let ok
        if (id === 'paragraph') ok = commands.setParagraph()
        else if (heading) ok = commands.setHeading({ level: Number(id.slice(-1)), ...headingAttrs })
        else if (id === 'bulletList') ok = commands.toggleBulletList()
        else if (id === 'orderedList') ok = unsetHeading
          ? commands.wrapInList('orderedList', { start: node.attrs.numberingStandalone ? Math.min(10000, node.attrs.numberingStart || 1) : 1, type: ['1', 'a', 'i'][(node.attrs.indent || 0) % 3] })
          : commands.toggleOrderedList()
        else if (id === 'taskList') ok = commands.toggleTaskList()
        else if (id === 'codeBlock') ok = commands.setCodeBlock()
        else if (!wrapContainerAllowed({ doc: tr.doc }, tr.selection.from, tr.selection.to, 1)) { this.error = '容器嵌套最多 5 层'; ok = false }
        else ok = commands.wrapIn(id)
        if (!ok) { tr.setMeta('preventDispatch', true); return false }
        if (numbers) preserveConvertedListNumbers(tr, tr.selection.$from.before(), numbers)
        return true
      })
      // Keep the original text block identity through lifting and conversion;
      // replacing it with a removed wrapper's ID would orphan its comments.
      const changed = chain.run()
      if (!changed) return false
      this.editor.view.dispatch(closeHistory(this.editor.state.tr))
      this.handleRange = this.rangeAt(this.editor.state.selection.from)
      this.editor.view.focus()
      return changed
    },
    moveCurrentBlock(direction) {
      if (!this.writable() || !this.featureEnabled('blockHandle')) return false
      const { selection, doc } = this.editor.state
      if (!(selection instanceof TextSelection) || !selection.empty) return false
      const range = this.rangeAt(selection.from)
      if (!range) return false
      this.blockAction(direction, range, true)
      return this.editor.state.doc !== doc
    },
    blockAction(id, explicitRange, keepCaret = false) {
      if (!this.writable() || !isBlockActionEnabled(this.larkDocConfig, id)) return
      if (id === 'translate' && !blockAiAllowed(this)) return
      this.closeBlockMenu()
      const selectedRange = explicitRange || this.handleActionRange()
      if (id === 'toggleColumnsLayout') {
        const columns = this.columnsLayoutTarget(selectedRange)
        return this.featureEnabled('columns') && columns && this.applyBlockAttribute(columns, 'stacked', !columns.node.attrs.stacked)
      }
      const sectionRange = ['copy', 'cut', 'duplicate', 'moveUp', 'moveDown', 'saveTemplate'].includes(id) ? this.headingActionRange(selectedRange) : null
      const range = id === 'delete'
        ? (this.detailsRangeFor(selectedRange) || selectedRange)
        : sectionRange || selectedRange
      if (!range) return
      if (id === 'comment') {
        if (!this.commentAllowed?.('create')) return false
        const text = this.blockTypeTextRange(range)
        if (!text || text.from >= text.to) return false
        this.savedSelection = null
        this.editor.commands.setTextSelection(text)
        return this.openSelectionComment()
      }
      if (id === 'share') return this.openSelectionShareDialog(range.from)
      if (id === 'saveTemplate') return this.openBlockTemplateSave(range)
      if (id === 'copyLink') return this.copyBlockLink(range)
      if (id === 'copy' || id === 'cut') { this.copyBlock(range, id === 'cut'); return }
      if (id === 'translate') return this.requestBlockAI('translate', range)
      if (id === 'delete') { this.deleteBlockRange(range); return }
      const { from, to } = range
      const editor = this.editor, before = editor.state.doc, ownerDocument = editor.view.dom.ownerDocument
      const focused = ownerDocument.activeElement, root = this.$refs?.root || editor.view.dom
      const focusOwned = focused === ownerDocument.body || root.contains(focused)
      if (id === 'duplicate') {
        const slice = before.slice(from, to)
        const content = (editor.storage.larkDoc?.pagedView?.copySlice(slice) || slice).content
        dispatchIsolatedHistory(editor, editor.state.tr.insert(to, content))
      }
      else if (id === 'addBelow') {
        const tr = closeHistory(editor.state.tr)
        if (this.placeParagraphBelow(tr, to)) {
          // Keep the new paragraph and the command applied to it in the same group.
          stopCollaborationUndoCapture(editor)
          editor.view.dispatch(tr)
        }
      }

      else if (id === 'moveUp' || id === 'moveDown') {
        const paged = this.editor.storage.larkDoc?.pagedView
        const resolved = this.editor.state.doc.resolve(from)
        if (paged?.isDocument(this.editor.state.doc) && ['doc', 'documentSegment'].includes(resolved.parent.type.name)) {
          const target = paged.moveTarget(from, to, id)
          if (target !== null && moveBlockRange(this.editor, from, to, target, keepCaret)) this.editor.view.focus()
          return
        }
        const index = resolved.index()
        const endIndex = this.editor.state.doc.resolve(to).index()
        const targetIndex = id === 'moveUp' ? index - 1 : endIndex + 1
        if (targetIndex >= 0 && targetIndex <= resolved.parent.childCount) moveBlockRange(this.editor, from, to, resolved.posAtIndex(targetIndex, resolved.depth), keepCaret)
      }
      const active = ownerDocument.activeElement
      if (focusOwned && this.editor === editor && !editor.isDestroyed && this.writable() && editor.view.dom.isConnected &&
        editor.state.doc !== before && (active === focused || active === ownerDocument.body || editor.view.dom.contains(active))) editor.view.focus()
    },
    openBlockAssetPicker(kind, block) {
      const source = kind === 'image' ? this.$refs.imageInput : this.$refs.fileInput
      if (!source?.isConnected) return
      this._disposeBlockPicker?.()
      // Each block picker owns its result, even if another entry opens a chooser.
      const input = source.cloneNode(false)
      input.removeAttribute('id')
      input.tabIndex = -1
      input.value = ''
      const dispose = () => {
        input.removeEventListener('change', onChange)
        input.removeEventListener('cancel', dispose)
        input.remove()
        if (this._disposeBlockPicker === dispose) this._disposeBlockPicker = null
      }
      const onChange = () => {
        const files = Array.from(input.files || [])
        dispose()
        if (!files.length) return
        if (kind === 'file') return this.insertFileBlocks(files, undefined, block)
        if (this.prepareAssetPickerBlock(block, kind)) return this.insertImageFiles(files)
      }
      input.addEventListener('change', onChange)
      input.addEventListener('cancel', dispose)
      this._disposeBlockPicker = dispose
      source.after(input)
      input.click()
    },
    prepareAssetPickerBlock(block, kind) {
      if (!this.blockInsertCurrent(block) || !isCommandEnabled(this.larkDocConfig, kind, kind === 'image' ? 'images' : 'files')) {
        this.error = '原位置已变化，请重新选择要上传的文件'
        return false
      }
      this.blockAction('addBelow', block.range)
      return this.editor.state.doc !== block.doc
    },
    placeParagraphBelow(transaction, to, content = null) {
      const paragraph = this.editor.schema.nodes.paragraph?.createAndFill(null, content)
      if (!paragraph) return false
      const steps = transaction.steps.length
      transaction.insert(to, paragraph)
      if (transaction.steps.length === steps) return false
      // Fitting between list items may split the list and move the new text position.
      const side = content ? 1 : -1
      const position = transaction.mapping.slice(steps).map(to, side)
      transaction.setSelection(TextSelection.near(transaction.doc.resolve(position), -side))
      return true
    },
    tableHandleAction(id) {
      if (!this.writable() || !this.featureEnabled('tables')) return
      const range = this.handleRange
      if (!range) return
      // 表格命令都按当前选区定位：先把光标落进表格（isActive('table') 才成立）。
      const doc = this.editor.state.doc
      const table = nodeAtSafe(doc, range.from)
      if (table?.type.name !== 'table') return
      const firstTextPos = () => {
        let found = null
        doc.nodesBetween(range.from, Math.min(range.to, doc.content.size), (child, pos) => {
          if (found === null && child.isTextblock) { found = pos + 1; return false }
          return true
        })
        return found
      }
      if (id === 'distributeColumns') {
        // selectedRect 对跨格 TextSelection 仍只取首格，须选择全部行。
        this.closeBlockMenu()
        if (this.selectTableLine('row', 0, table.childCount - 1, { pos: range.from, node: table })) this.tableAction('distributeColumns')
        return
      }
      const first = firstTextPos()
      if (first !== null) this.editor.commands.setTextSelection(Math.min(first, doc.content.size))
      if (id === 'toggleHeaderRow' || id === 'toggleHeaderColumn') {
        // 开关保持菜单展开（飞书同款：点了能直接看到开关翻转）。
        this.tableAction(id)
        // 表格重渲染会派生一次假的 handle mouseleave：短窗口内忽略它。
        this._keepMenuThroughRender = true
        clearTimeout(this._keepMenuTimer)
        this._keepMenuTimer = setTimeout(() => { this._keepMenuThroughRender = false }, 350)
        return
      }
      this.closeBlockMenu()
      this.tableAction(id)
    },
    async copyBlockLink(range) {
      if (!this.shareCan('canView')) return false
      const editor = this.editor, session = this.session, doc = editor?.state.doc
      const node = nodeAtSafe(doc, range?.from), documentLink = this.shareDocumentLink()
      if (!node?.isBlock || !BLOCK_ID_PATTERN.test(node.attrs.blockId || '')) return false
      const current = () => this.editor === editor && !editor.isDestroyed && this.session === session
        && editor.state.doc === doc && this.shareCan('canView') && this.shareDocumentLink() === documentLink
      try {
        const url = new URL(documentLink, window.location.href)
        if (!/^https?:$/.test(url.protocol) || !safeUrl(url.href)) return false
        url.hash = `share-${node.attrs.blockId}`
        if (!await this.copyShareText(url.href)) throw new Error('复制失败，请检查剪贴板权限')
        if (!current()) return false
        this.showShareToast('success', '复制成功')
        return true
      } catch (error) { if (current()) this.error = error?.message || '复制失败，请检查剪贴板权限'; return false }
    },
    blockAlignAction(id) {
      if (!this.writable() || !this.featureEnabled('blockStyle')) return
      const range = this.handleActionRange()
      if (!range) return
      this.closeBlockMenu()
      if (id === 'increaseIndent' || id === 'decreaseIndent') {
        const target = this.blockIndentTarget(range)
        if (!target) return
        const current = Number(target.node.attrs.indent) || 0
        // 增加受前一个块限制；减少只受 0 下限（可以一路减回文档开头）。
        const indent = stepBlockIndent(this.editor.state.doc, target.pos, current, id === 'increaseIndent' ? 1 : -1, this.maxBlockIndent)
        this.applyBlockAttribute(target, 'indent', indent)
        return
      }
      const target = this.blockTextblockTarget(range)
      if (!target) return
      this.applyBlockAttribute(target, 'textAlign', id)
    },
    blockColorAction(value, kind = 'text') {
      if (!this.writable() || !this.featureEnabled('blockStyle') || value && !safeColor(value)) return false
      const target = this.blockTextblockTarget(this.handleActionRange())
      if (!target) return false
      this.closeBlockMenu()
      if (kind === 'background') return this.applyBlockAttribute(target, 'backgroundColor', value)
      const from = target.pos + 1
      const to = target.pos + target.node.nodeSize - 1
      const chain = this.editor.chain().command(({ tr }) => { closeHistory(tr); return true }).setTextSelection({ from, to })
      if (value) chain.setColor(value)
      else {
        if (target.node.attrs.backgroundColor) chain.command(({ tr }) => { tr.setNodeAttribute(target.pos, 'backgroundColor', null); return true })
        chain.unsetColor().unsetBackgroundColor().unsetHighlight()
      }
      const changed = chain.run()
      this.editor.view.focus()
      return changed
    },
    openBlockInsertMenu(event) {
      if (!this.writable() || !this.featureEnabled('insert') || !isBlockActionEnabled(this.larkDocConfig, 'addBelow')) return false
      const trigger = event?.currentTarget
      const editor = this.editor, doc = editor.state.doc
      if (trigger?.ownerDocument.defaultView?.matchMedia?.('(min-width: 761px) and (hover: hover)').matches) {
        const hover = event.type === 'mouseenter'
        this.cancelPopupHoverClose('command')
        const range = this.handleActionRange(), context = this._blockInsertContext
        if (!range) return false
        if (context?.trigger === trigger && this.menuOpen && context.range.from === range.from
          && context.range.to === range.to && this.blockInsertCurrent(context)) {
          if (!hover) this._commandMenuUi?.focusSearch()
          return true
        }
        const session = this.session
        this.blockAlignMenuOpen = false
        this.blockColorMenuOpen = false
        this.openCommandMenu('plus', event, { editor, doc, range, session, documentId: this.documentId, trigger, hover,
          sessionDocumentId: session?.documentId, actorId: session?.user?.id, identity: session?._identityGeneration,
          privateIdentity: session?._privateIdentityGeneration, authorization: session?._authorizationGeneration })
        return true
      }
      const rect = trigger?.getBoundingClientRect?.(), before = doc
      this.blockAction('addBelow')
      if (this.editor.state.doc === before) return false
      this.openCommandMenu('plus')
      // The footer trigger is removed with the block menu. Retain its rect,
      // rather than letting a detached button anchor the picker at (0, 0).
      this.menuTrigger = null
      if (rect) this.menuAnchor = { left: rect.left, top: rect.top, bottom: rect.bottom }
      this.$nextTick(() => this.positionCommandMenu())
      return true

    },
    blockInsertCurrent(context) {
      const session = this.session
      return this.editor === context.editor && this.editor.state.doc === context.doc && session === context.session
        && session?.documentId === context.sessionDocumentId && session?.user?.id === context.actorId
        && session?._identityGeneration === context.identity && session?._privateIdentityGeneration === context.privateIdentity
        && session?._authorizationGeneration === context.authorization
        && this.documentId === context.documentId && this.writable() && this.featureEnabled('insert')
        && isBlockActionEnabled(this.larkDocConfig, 'addBelow')
    },
  }
  return { methods }
}
