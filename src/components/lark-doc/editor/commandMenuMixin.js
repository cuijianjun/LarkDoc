/**
 * commandMenuMixin — 命令菜单（/ 斜杠触发 + plus 插入菜单）的打开、定位、键盘导航与命令执行。
 * 通过 this.editor、this.writable()、this.featureEnabled()、this.savedSelection 等与主组件协作；
 * 会调用 blockHandleMixin 的 closeBlockMenu、tableToolsMixin 的 insertTable、toolbarMenusMixin 的 openLinkDialog。
 * 采用 mixin 而非子组件：菜单模板留在主 SFC，命令执行复用主组件的 run/featureEnabled 管线。
 */
import { replaceChildren } from '../../../utils/replaceChildren'
import { TextSelection } from '@tiptap/pm/state'
import { DOMParser, DOMSerializer } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import { containerDepthAt, maxContainerDepthWithin, CONTAINER_NESTING_MAX, wrapContainerAllowed } from '../../../core/blocks/container-depth'
import { collectBlockIdFixes, sanitizeHTML } from '../../../core/documentOperations'
import { createNetworkPolicy } from '../../../core/policy/network'
import { getTransactionMetadata, TRANSACTION_ORIGINS } from '../../../core/transactionMetadata'
import { createLazyView } from '../../../ui/lazy'
import { filterCommands, commandFeatureOf } from '../commands'
import { appPreviewOf } from '../../../core/embed/app-preview'
import { ENTERPRISE_TOOLTIP } from '../../../core/embed/enterprise'
import { isCommandEnabled } from '../larkDocConfig'
import { diagramTypes } from './constants'

// The menu exposes “columns”; columns2–5 are its internal count choices.
// Explicit child/parent denials still win before slash text or selection changes.
function commandEnabled(config, id) {
  const feature = commandFeatureOf(id)
  if (!/^columns[2-5]$/.test(id)) return isCommandEnabled(config, id, feature)
  const disabled = config?.commands?.disabled
  if (Array.isArray(disabled) && (disabled.includes('columns') || disabled.includes(id))) return false
  return isCommandEnabled(config, id, feature) || isCommandEnabled(config, 'columns', feature)
}

export default {
  data() { return {
    menuOpen: false, menuKind: '', menuQuery: '', menuPosition: { left: 20, top: 120 }, menuMaxHeight: '', menuAnchor: null, activeCommandIndex: 0, slashMatch: null, menuTrigger: null,
    // 工具栏「图表」下拉：按类型插入 mermaid 图表块，承接图表的全部插入入口。
    diagramMenuOpen: false, diagramMenuStyle: {}, diagramTypes,
  } },
  computed: {
    filteredCommands() { return filterCommands(this.menuQuery, this.menuKind || 'slash', this.larkDocConfig, this.editor?.isActive('table') ? 'cell' : 'block') },
    activeCommandId() { return this.filteredCommands[this.activeCommandIndex]?.id || '' },
    menuStyle() { return { left: `${this.menuPosition.left}px`, top: `${this.menuPosition.top}px`, ...(this.menuMaxHeight ? { maxHeight: `${this.menuMaxHeight}px` } : {}) } },
  },
  watch: {
    session(value, previous) { if (value !== previous) this.closeTemplateLibrary(false) },
    documentId() { this.closeTemplateLibrary(false) },
    effectiveReadonly() { this.reconcileTemplateLibrary() },
    larkDocConfig: { deep: true, handler() { this.reconcileTemplateLibrary() } },
    templates() { this.reconcileTemplateLibrary() },
  },
  beforeDestroy() { this.closeTemplateLibrary(false); this.stopTemplateMenuTracking() },
  methods: {
    templateInsertionAllowed() {
      return !!this.editor && !this.editor.isDestroyed && this.writable()
        && this.session?.can?.('canView') !== false && this.session?.can?.('canEdit') !== false
        && this.featureEnabled('insert') && isCommandEnabled(this.larkDocConfig, 'template', 'templates')
    },
    templateInsertionScope() {
      if (this.menuOpen && this.menuKind === 'plus' && this._templateMenuScope) return this.templateInsertionCurrent(this._templateMenuScope) ? this._templateMenuScope : null
      if (!this.templateInsertionAllowed()) return null
      const editor = this.editor, doc = editor.state.doc
      const range = this.menuKind === 'slash' && this.slashMatch ? this.slashMatch
        : this.menuKind === 'plus' && this.savedSelection ? this.savedSelection : editor.state.selection
      try {
        const selection = TextSelection.create(doc, range.from, range.to)
        return { editor, session: this.session, documentId: this.documentId, sessionDocumentId: this.session?.documentId,
          templates: this.templates, network: JSON.stringify(this.larkDocConfig.network || {}), imageProxy: this.larkDocConfig.network?.imageProxy,
          bookmark: selection.getBookmark(), doc, library: false, append: this._blockInsertContext || null }
      } catch (_) { return null }
    },
    templateInsertionCurrent(scope) {
      return !!scope && !scope.invalid && (!scope.append || (scope.append.doc === scope.editor.state.doc && this.isBlockActionEnabled('addBelow'))) && (!scope.library || this._templateInsertion === scope) && this.templateInsertionAllowed()
        && this.editor === scope.editor && this.session === scope.session && this.documentId === scope.documentId
        && this.session?.documentId === scope.sessionDocumentId && this.templates === scope.templates
        && JSON.stringify(this.larkDocConfig.network || {}) === scope.network && this.larkDocConfig.network?.imageProxy === scope.imageProxy
    },
    prepareEditorTemplate(templateId) {
      const template = (this.templates || []).find(item => item.id === templateId)
      if (!template || typeof template.html !== 'string') throw new Error('模板正文尚不可用，请选择其它模板')
      if (this.editorController?.prepareContent) return this.editorController.prepareContent(template.html).next
      const container = this.editor.view.dom.ownerDocument.createElement('div')
      const network = createNetworkPolicy(this.larkDocConfig.network)
      container.innerHTML = network.filterHtml(sanitizeHTML(template.html))
      return this.editor.schema.nodeFromJSON(network.applyDocument(DOMParser.fromSchema(this.editor.schema).parse(container).toJSON()))
    },
    closeTemplateHistory(editor) {
      // The PM and optional collaboration histories must both isolate a template insertion.
      editor.state.plugins.forEach(plugin => plugin.getState(editor.state)?.undoManager?.stopCapturing?.())
    },
    mapTemplateInsertion(scope, transaction) {
      if (!this.templateInsertionCurrent(scope)) return false
      if (!transaction.docChanged || scope.doc === scope.editor.state.doc) return true
      const origin = getTransactionMetadata(transaction)?.origin
      if (origin === TRANSACTION_ORIGINS.HOST || origin === TRANSACTION_ORIGINS.RESTORE) return false
      try {
        const previous = scope.bookmark.resolve(transaction.before)
        const from = transaction.mapping.mapResult(previous.from, 1), to = transaction.mapping.mapResult(previous.to, -1)
        if (from.deletedAcross || to.deletedAcross || from.pos > to.pos) return false
        const bookmark = scope.bookmark.map(transaction.mapping)
        const next = bookmark.resolve(scope.editor.state.doc)
        if (!previous.empty && transaction.before.textBetween(previous.from, previous.to) !== scope.editor.state.doc.textBetween(next.from, next.to)) return false
        scope.bookmark = bookmark
        scope.doc = scope.editor.state.doc
        return true
      } catch (_) { return false }
    },
    stopTemplateMenuTracking() {
      if (this._templateMenuScope && this._templateMenuListener) this._templateMenuScope.editor.off('transaction', this._templateMenuListener)
      this._templateMenuScope = null
      this._templateMenuListener = null
    },
    trackTemplateMenu() {
      this.stopTemplateMenuTracking()
      if (!this.menuOpen || this.menuKind !== 'plus') return
      const scope = this.templateInsertionScope()
      if (!scope) return
      this._templateMenuScope = scope
      this._templateMenuListener = ({ transaction }) => {
        if (this._templateMenuScope === scope && !this.mapTemplateInsertion(scope, transaction)) scope.invalid = true
      }
      scope.editor.on('transaction', this._templateMenuListener)
    },
    insertEditorTemplate(templateId, scope = this.templateInsertionScope()) {
      if (!this.templateInsertionCurrent(scope)) return false
      try {
        const content = this.prepareEditorTemplate(templateId)
        if (!this.templateInsertionCurrent(scope)) return false
        const editor = scope.editor
        const selection = scope.append ? { from: scope.append.range.to, to: scope.append.range.to } : scope.bookmark.resolve(editor.state.doc)
        if (containerDepthAt(editor.state.doc, selection.from) + maxContainerDepthWithin(content, 0, content.content.size) > CONTAINER_NESTING_MAX) {
          this.error = '容器嵌套最多 5 层'
          return false
        }
        if (scope.append) this.closeBlockMenu()
        this.closeTemplateHistory(editor)
        const inserted = editor.chain().command(({ tr }) => { closeHistory(tr); return true })
          .insertContentAt({ from: selection.from, to: selection.to }, content.content.toJSON(), { updateSelection: true })
          .command(({ tr }) => {
            // StarterKit's TrailingNode would append an unkeyed node in a second
            // transaction. Include that same node before assigning IDs so a
            // later non-history ID repair cannot swallow this Yjs undo event.
            const trailing = editor.extensionManager.extensions.find(extension => extension.name === 'trailingNode')
            if (trailing) {
              const name = trailing.options.node || editor.schema.topNodeType.contentMatch.defaultType?.name || 'paragraph'
              if (!(trailing.options.notAfter || []).concat(name).includes(tr.doc.lastChild?.type.name)) {
                tr.insert(tr.doc.content.size, editor.schema.nodes[name].create())
              }
            }
            if (this.effectiveMaxLength > 0 && editor.storage.characterCount.characters({ node: tr.doc }) > this.effectiveMaxLength) { tr.setMeta('preventDispatch', true); return false }
            collectBlockIdFixes(tr.doc, { doc: tr.before, mapping: tr.mapping }).forEach(({ pos, id }) => {
              const node = tr.doc.nodeAt(pos)
              tr.setNodeMarkup(pos, node.type, { ...node.attrs, blockId: id })
            })
            return true
          }).run()
        if (!inserted) { this.error = '模板未插入，请检查正文长度或当前编辑权限'; return false }
        editor.view.dispatch(closeHistory(editor.state.tr))
        this.closeTemplateHistory(editor)
        this.closeCommandMenu(false)
        this.closeTemplateLibrary(false)
        this.savedSelection = null
        editor.view.focus()
        return true
      } catch (error) { this.error = error?.message || '模板插入失败，请重试'; return false }
    },
    openTemplateLibrary() {
      const scope = this.templateInsertionScope()
      if (!scope) return false
      this.closeTemplateLibrary(false)
      this.closeCommandMenu(false)
      scope.library = true
      this._templateInsertion = scope
      this._templateMapListener = ({ transaction }) => { if (!this.mapTemplateInsertion(scope, transaction)) this.closeTemplateLibrary(false) }
      scope.editor.on('transaction', this._templateMapListener)
      const document = scope.editor.view.dom.ownerDocument
      this._templateLibraryUi = createLazyView(() => import('../../../ui/templateLibrary'), 'createTemplateLibrary', { host: this.$refs.panelHost || this.$refs.root, mode: 'insert',
        renderDocument: (element, template) => {
          if (!this.templateInsertionCurrent(scope)) return
          const content = this.prepareEditorTemplate(template.id)
          const body = document.createElement('div')
          body.className = 'ProseMirror lark-doc-template-document'
          body.setAttribute('contenteditable', 'false')
          body.appendChild(DOMSerializer.fromSchema(scope.editor.schema).serializeFragment(content.content, { document }))
          body.querySelectorAll('input, textarea, select, button').forEach(control => { control.disabled = true })
          replaceChildren(element, body)
        },
        handlers: {
          onClose: () => { if (this._templateInsertion === scope) this.closeTemplateLibrary(true) },
          onInsert: template => this.insertEditorTemplate(template.id, scope),
          isCurrent: () => this.templateInsertionCurrent(scope),
        },
      }, { onError: () => { this.error = '界面暂时无法打开，请关闭后重试' } })
      this._templateLibraryUi.update({ open: true, templates: (this.templates || []).map(item => ({ ...item, name: item.label || item.title || item.id })) })
      this._templateLibraryUi.focusSearch()
      return true
    },
    reconcileTemplateLibrary() {
      if (this._templateInsertion && !this.templateInsertionCurrent(this._templateInsertion)) this.closeTemplateLibrary(false)
    },
    closeTemplateLibrary(restoreFocus = false) {
      const scope = this._templateInsertion
      const editor = scope?.editor
      const restore = restoreFocus && this.templateInsertionCurrent(scope)
      if (editor && this._templateMapListener) editor.off('transaction', this._templateMapListener)
      this._templateMapListener = null
      this._templateInsertion = null
      this._templateLibraryUi?.destroy()
      this._templateLibraryUi = null
      if (scope) this.savedSelection = null
      if (restore) {
        try { editor.view.dispatch(editor.state.tr.setSelection(scope.bookmark.resolve(editor.state.doc)).setMeta('addToHistory', false)) }
        catch (_) { /* The document may have replaced the old insertion target. */ }
        editor.view.focus()
      }
    },
    openCommandMenu(kind, event) {
      if (!this.writable() || !this.featureEnabled('insert')) return
      this.cancelPopupHoverClose('command')
      if (this.menuOpen && this.menuKind === kind) { this.closeCommandMenu(true); return }
      this.rememberSelection(kind === 'plus')
      this.menuKind = kind
      this.menuTrigger = event?.currentTarget || null
      this.menuQuery = kind === 'slash' ? this.slashMatch?.query || '' : ''
      this.activeCommandIndex = kind === 'plus' ? -1 : 0
      const rect = event?.currentTarget?.getBoundingClientRect()
      this.menuAnchor = { left: rect?.left ?? 30, top: rect?.top ?? 90, bottom: rect?.bottom ?? 120 }
      this.menuPosition = { left: Math.max(8, this.menuAnchor.left), top: Math.max(8, this.menuAnchor.bottom + 6) }
      this.menuMaxHeight = ''
      this.menuOpen = true
      this.headingOpen = false
      this.headingStyle = {}
      if (!this._blockInsertContext) this.closeBlockMenu()
      this.trackTemplateMenu()
      this.$nextTick(() => {
        this.positionCommandMenu()
        // plus 菜单打开即可打字：焦点交给搜索框。
        // 阶段 5 批次 3：菜单 DOM 已由 `src/ui/commandMenu.js` 建（不再有子组件实例），
        // 原来靠 `$children.find(name === 'LarkDocCommandMenu')` 摸子组件，现在直接问原生层。
        if (kind === 'plus') this._commandMenuUi?.focusSearch()
      })
    },
    openEmptyBlockInsertMenu(event) {
      if (!this.writable() || !this.handleIsEmptyParagraph) return
      this.cancelPopupHoverClose('command')
      this.closeBlockMenu()
      const cursor = this.handleRange.from + 1
      // Hover opens this menu before the pointer click event; keep the same
      // insertion menu instead of treating that click as a second toggle.
      if (this.menuOpen && this.menuKind === 'plus') {
        this.savedSelection = { from: cursor, to: cursor }
        this.trackTemplateMenu()
        this.menuTrigger = event?.currentTarget || this.menuTrigger
        const rect = event?.currentTarget?.getBoundingClientRect?.()
        if (rect) this.menuAnchor = { left: rect.left, top: rect.top, bottom: rect.bottom }
        this.$nextTick(() => this.positionCommandMenu())
        return
      }
      this.openCommandMenu('plus', event)
      this.savedSelection = { from: cursor, to: cursor }
      this.trackTemplateMenu()
    },
    onSlash(match) {
      if (this._isDestroyed) return
      if (!this.featureEnabled('insert')) { this.closeCommandMenu(); return }
      this.slashMatch = match
      if (!match || !this.writable()) { if (this.menuKind === 'slash') this.closeCommandMenu(); return }
      const coords = this.editor.view.coordsAtPos(match.from)
      this.menuKind = 'slash'
      this.menuQuery = match.query
      this.activeCommandIndex = 0
      this.menuAnchor = { left: coords.left, top: coords.top, bottom: coords.bottom }
      this.menuPosition = { left: Math.max(8, coords.left), top: Math.max(8, coords.bottom + 6) }
      this.menuMaxHeight = ''
      this.menuOpen = true
      this.$nextTick(() => this.positionCommandMenu())
    },
    positionCommandMenu() {
      if (!this.menuOpen || !this.menuAnchor) return
      if (this.menuTrigger?.getBoundingClientRect) {
        const triggerRect = this.menuTrigger.getBoundingClientRect()
        this.menuAnchor = { left: triggerRect.left, top: triggerRect.top, bottom: triggerRect.bottom }
      } else if (this.menuKind === 'slash' && this.slashMatch && this.editor) {
        const coords = this.editor.view.coordsAtPos(this.slashMatch.from)
        this.menuAnchor = { left: coords.left, top: coords.top, bottom: coords.bottom }
      }
      // 阶段 5 批次 3：菜单 DOM 由 `src/ui/commandMenu.js` 建、挂在 `commandMenuHost` 里，
      // 仍是 `.lark-doc` 的后代 ⇒ 从根节点查得到（定位只看真实尺寸，不认谁建的节点）。
      const menu = this.$refs.root?.querySelector('.lark-doc-command-menu')
      if (!menu) return
      const margin = 8
      const plus = this.menuKind === 'plus'
      const win = menu.ownerDocument.defaultView
      const viewport = plus ? win.visualViewport : null
      const viewLeft = (viewport?.offsetLeft || 0) + margin
      const viewTop = (viewport?.offsetTop || 0) + margin
      const viewRight = viewLeft + (viewport?.width || win.innerWidth) - 2 * margin
      const viewBottom = viewTop + (viewport?.height || win.innerHeight) - 2 * margin
      const rect = menu.getBoundingClientRect()
      const viewportSpace = Math.max(40, viewBottom - viewTop)
      const borderHeight = plus ? menu.offsetHeight - menu.clientHeight : 0
      const naturalHeight = Math.max(menu.scrollHeight + borderHeight, rect.height)
      const desiredHeight = Math.min(naturalHeight, viewportSpace)
      const { left: anchorLeft, top: anchorTop, bottom: anchorBottom } = this.menuAnchor
      const below = Math.max(0, viewBottom - anchorBottom)
      const above = Math.max(0, anchorTop - viewTop)
      const width = Math.min(rect.width || 232, viewRight - viewLeft)
      const handleRow = plus && this.menuTrigger?.closest?.('.has-column-insert')
      const sideLeft = (handleRow ? handleRow.getBoundingClientRect().left : anchorLeft) - width - 4
      // 「在下方添加」弹出的插入菜单：底部与块菜单（「在下方添加」按钮）底部平齐，
      // 菜单向上展开。这样左右两个面板下沿对齐，鼠标横向滑过去时两条边在同一条水平线上。
      if (plus && this._blockInsertContext) {
        const gap = 6
        const available = Math.max(0, Math.min(viewportSpace, below + (anchorBottom - anchorTop) - gap))
        const maxHeight = Math.max(40, Math.min(desiredHeight, available))
        const rawTop = anchorBottom - maxHeight
        const top = Math.max(viewTop, Math.min(viewBottom - maxHeight, rawTop))
        this.menuPosition = { left: anchorLeft, top }
        this.menuMaxHeight = Math.round(maxHeight)
        return
      }
      if (plus && sideLeft >= viewLeft && Math.max(above, below) < desiredHeight + 6) {
        const centeredTop = (anchorTop + anchorBottom - desiredHeight) / 2
        const top = Math.max(viewTop, Math.min(viewBottom - desiredHeight, centeredTop))
        this.menuPosition = { left: sideLeft, top }
        this.menuMaxHeight = Math.floor(desiredHeight)
        return
      }
      // 飞书在视口底部向上展开斜杠菜单，不能把可点击项裁在屏幕外。
      const useAbove = below < desiredHeight && above > below
      const gap = useAbove && this.menuKind === 'slash' ? 2 : 6
      const available = Math.max(0, Math.min(viewportSpace, (useAbove ? above : below) - gap))
      const maxHeight = Math.max(40, Math.min(desiredHeight, available || viewportSpace))
      const rawTop = useAbove ? anchorTop - maxHeight - gap : anchorBottom + gap
      const top = Math.max(viewTop, Math.min(viewBottom - maxHeight, rawTop))
      const left = Math.max(viewLeft, Math.min(viewRight - width, anchorLeft))
      this.menuPosition = { left, top }
      this.menuMaxHeight = Math.round(maxHeight)
    },
    scheduleCommandMenuClose() {
      this.schedulePopupHoverClose(() => {
        if (this.menuOpen && this.menuKind === 'plus') this.closeCommandMenu()
      }, 'command')
    },
    /**
     * 从「在下方添加」弹出的插入菜单，鼠标滑回块菜单（句柄/块菜单）不该算「离开」——
     * 否则左右两个面板之间横向来回移动时，插入菜单会因为短暂 mouseleave 被误关。
     */
    onCommandMenuLeave(event) {
      const target = event?.relatedTarget
      if (target && this.$refs.root?.contains(target)) {
        const handle = this.$refs.root.querySelector('.lark-doc-block-handle')
        if (handle && handle.contains(target)) return
      }
      this.scheduleCommandMenuClose()
    },
    closeCommandMenu(restoreFocus = false) {
      this._blockInsertContext = null
      this.cancelPopupHoverClose()
      this.stopTemplateMenuTracking()
      this.menuOpen = false
      this.menuKind = ''
      this.menuTrigger = null
      this.menuAnchor = null
      this.menuMaxHeight = ''
      this.slashMatch = null
      if (restoreFocus) {
        // 菜单按钮点击会先夺走焦点；结构命令提交前同步回到编辑器，避免紧接着输入落到 body。
        this.editor.view.focus()
      }
    },
    /**
     * 上下键移动。
     *
     * P5-06：`tier: 'skip'` 的 8 项在菜单里可见（09 §245「没做是可见的取舍」），
     * 但它们不可执行 ⇒ 高亮必须**跳过**它们，否则 Enter 会落在一条永远不动手的项上。
     * 全表都是 skip 时（例如搜「jira」只命中一条）停在原地，交给 `chooseCommand` 出提示。
     */
    moveCommand(step) {
      const items = this.filteredCommands
      const length = items.length
      if (!length) return
      let index = this.activeCommandIndex < 0 && step < 0 ? 0 : this.activeCommandIndex
      for (let hop = 0; hop < length; hop += 1) {
        index = (index + step + length) % length
        if (items[index].tier !== 'skip') break
      }
      this.activeCommandIndex = index
    },
    onEditorKeydown(event) {
      // P4-01：`@` 面板先接管。两者互斥（onMention 打开时会关掉斜杠菜单），
      // 所以顺序只影响「同一帧谁先看到 ↑↓/Enter」，交给面板就够了。
      if (typeof this.onMentionKeydown === 'function' && this.onMentionKeydown(event)) return
      // P4-02a：日历浮层同样要接管 Esc / Enter（浮层会吃掉这两个键，别让它们穿透到正文）。
      if (typeof this.onReminderKeydown === 'function' && this.onReminderKeydown(event)) return
      if (event.isComposing || this.editor?.view.composing || !this.menuOpen) return
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); this.moveCommand(event.key === 'ArrowDown' ? 1 : -1) }
      else if (event.key === 'Enter') {
        event.preventDefault()
        if (typeof this._commandMenuUi?.choose === 'function') this._commandMenuUi.choose()
        else {
          const item = this.filteredCommands[this.activeCommandIndex]
          if (item?.submenu && (this.menuKind === 'plus' || ['columns', 'templates', 'diagram'].includes(item.submenuType))) this._commandMenuUi?.showSubmenu(item.id)
          else this.chooseCommand(item)
        }
      } else if (event.key === 'Escape') { event.preventDefault(); this.closeCommandMenu() }
    },
    chooseCommand(item) {
      if (!item || !this.writable()) return
      if (!this.featureEnabled('insert') || !commandEnabled(this.larkDocConfig, item.id)) return
      const append = this._blockInsertContext
      if (append && !this.blockInsertionCurrent(append)) { this.closeBlockMenu(); return false }
      // Picker callbacks may outlive a config or selection change. Apply the
      // same execution gate as direct commands before restoring/deleting text.
      if (item.id === 'table' && item.tableSize && (this.menuKind !== 'plus' || !this.filteredCommands.some(entry => entry.id === 'table' && entry.submenuType === 'table'))) return
      if (item.id === 'template') return item.templateLibrary ? this.openTemplateLibrary() : this.insertEditorTemplate(item.templateId)
      if (append && item.id === 'diagram') { this.closeBlockMenu(); return this.insertDiagramType(item.diagramType || 'flowchart', append) }
      /**
       * P5-06：skip 项不可执行。菜单里它们本来就 `disabled`（鼠标点不动），
       * 这条拦的是**键盘 Enter**（`CommandMenu` 自己也会挡住，但两条路径都走
       * `chooseCommand`，所以拦在这里才是唯一的关卡）。
       * 出提示而不是静默返回：09 §245 要的是「可见的取舍」，静默等于「点了没反应」。
       */
      if (item.tier === 'skip') {
        this.closeCommandMenu(false)
        this.error = ENTERPRISE_TOOLTIP
        return
      }
      const isTableSize = item.id === 'table' && item.tableSize
      // 开浮层 / 开选择器型命令不抢焦点（浮层自己要聚焦输入框）。
      // 🔴 内嵌网页 15 条走 commandFeatureOf 派生，**别**把 15 个 id 手抄进数组：
      // 那会和 EMBED_MENU_ITEMS 形成第二份清单，改一条就漂。
      // 🔴 P4-01 的 mentionUser/mentionChat/mentionPage **故意不**进排除名单：`@` 面板
      // 没有输入框（查询串就是正文里 `@` 后面那截），焦点必须留在正文，用户接着敲字
      // 才能筛候选。放进名单反而会把焦点丢给 body，面板开着却打不进字。
      // 🔴 P4-02a 的 reminder **要**进排除名单：插完 chip 立刻弹日历浮层（02 §19.4 ⑤），
      // 这里若 focus() 一次，浮层会被顶掉。与上面三条 mention 恰好相反 —— 差别在
      // 「mention 的面板要正文焦点才能筛候选，reminder 的浮层自己就是交互面」。
      // 🔴 P4-02b 的 calendar_event 同 reminder：点了要开「插入日程」搜索面板（540×360），
      // 面板里的输入框要自己拿焦点，这里 focus() 一次会把它顶掉。
      // 🔴 P4-04 的 3 个按钮同 calendar_event：点了要开 270×386 的按钮配置面板，
      // 里面「按钮文字」输入框要自己拿焦点。目录导航（`catalogue`）**故意不**进名单 ——
      // 它不弹面板，选完就地插块，焦点该还给编辑器。
      // 🔴 P5-03 的 poll 进名单：它也不弹面板，但焦点要落在**块内**标题 textarea
      // （02 §23 ⑤），交给 `focusPollTitle()` 自己处理；这里若 focus() 一次就前功尽弃。
      const focusAfter = !appPreviewOf(item.id) && commandFeatureOf(item.id) !== 'embed' && !['table', 'image', 'file', 'inlineMath', 'blockMath', 'emoji', 'link', 'template', 'ai', 'reminder', 'calendar_event', 'open_link', 'duplicate_page', 'follow_page', 'poll'].includes(item.id)
      if (append) {
        this._blockInsertContext = null
        this.blockAction('addBelow', append.range)
        if (this.editor.state.doc === append.doc) return false
        this.savedSelection = null
      } else if (this.menuKind === 'plus') this.restoreSelection(true)
      if (this.menuKind === 'slash' && this.slashMatch) { const { from, to } = this.slashMatch; const tr = this.editor.state.tr.delete(from, to); tr.setSelection(TextSelection.create(tr.doc, from)); this.editor.view.dispatch(tr); this.savedSelection = null }
      this.closeCommandMenu(focusAfter)
      const result = isTableSize ? this.insertTable(item.tableSize.rows, item.tableSize.cols) : this.executeCommand(item.id, item.templateId, item.diagramType)
      const finish = () => { if (append && !append.editor.isDestroyed && this.editor === append.editor) this.editor.view.dispatch(closeHistory(this.editor.state.tr)) }
      if (result?.then) return result.finally(finish)
      finish()
      return result
    },
    /** 工具栏「图表」按钮：打开类型下拉（fixed 定位贴按钮下方）。 */
    openDiagramMenuOnHover() {
      if (!this.writable() || !this.featureEnabled('insert') || !commandEnabled(this.larkDocConfig, 'diagram')) return
      this.cancelPopupHoverClose('diagram')
      if (this.diagramMenuOpen) return
      this._diagramHoverOpened = true
      this.diagramMenuOpen = true
      this.diagramMenuStyle = {}
      this.$nextTick(() => this.positionDiagramMenu())
    },
    scheduleDiagramMenuClose() {
      this.schedulePopupHoverClose(() => {
        this._diagramHoverOpened = false
        if (this.diagramMenuOpen) this.closeDiagramMenu()
      }, 'diagram')
    },
    toggleDiagramMenu() {
      if (!this.writable() || !this.featureEnabled('insert') || !commandEnabled(this.larkDocConfig, 'diagram')) return
      if (this._diagramHoverOpened && this.diagramMenuOpen) return
      this._diagramHoverOpened = false
      this.cancelPopupHoverClose('diagram')
      this.diagramMenuOpen = !this.diagramMenuOpen
      this.diagramMenuStyle = {}
      if (this.diagramMenuOpen) this.$nextTick(() => this.positionDiagramMenu())
    },
    closeDiagramMenu() { this.cancelPopupHoverClose(); this._diagramHoverOpened = false; this.diagramMenuOpen = false; this.diagramMenuStyle = {} },
    positionDiagramMenu() {
      if (!this.diagramMenuOpen) return
      const root = this.$refs.root
      this.diagramMenuStyle = this.positionToolbarPopup(root?.querySelector('button[aria-label="图表"]'), root?.querySelector('.lark-doc-diagram-menu'), 120)
    },
    /** 按类型插入 mermaid 图表块；插入菜单「图表」命令也走这里（默认流程图）。 */
    async insertDiagramType(typeId, append = null) {
      const item = (this.diagramTypes || diagramTypes).find(entry => entry.id === typeId)
      const allowed = () => this.writable() && this.featureEnabled('insert') && commandEnabled(this.larkDocConfig, 'diagram')
      if (!item || !allowed()) return false
      const editor = this.editor, doc = editor.state.doc, selection = editor.state.selection, saved = this.savedSelection
      const request = this._diagramInsertRequest = {}
      const current = () => request === this._diagramInsertRequest && this.editor === editor && !editor.isDestroyed && (append ? this.blockInsertionCurrent(append) : editor.state.doc === doc && selection.eq(editor.state.selection)) && allowed()
      this.closeDiagramMenu()
      try {
        const { DIAGRAM_SOURCES, insertDiagramContent } = await import('../../../ui/diagramMenu')
        if (!current()) return false
        const source = DIAGRAM_SOURCES[item.id]
        if (!source) return false
        return insertDiagramContent.call(this, source, append, saved)
      } catch (_) { if (current()) this.error = '图表加载失败，请重试'; return false }
    },
    /** 应用入口共用链接预览；正文原生块走各自命令。 */
    executeCommand(id, templateId = '', diagramType = '') {
      if (!this.writable()) return
      if (!commandEnabled(this.larkDocConfig, id)) return
      if (appPreviewOf(id)) { this.openEmbedDialog(id); return }
      if (id === 'paragraph') this.run('setParagraph')
      else if (/^heading[1-9]$/.test(id)) this.run('setHeading', { level: Number(id.slice(-1)) })
      else if (id === 'bulletList') this.run('toggleBulletList')
      else if (id === 'orderedList') this.run('toggleOrderedList')
      else if (id === 'taskList') this.run('toggleTaskList')
      else if (id === 'blockquote') this.run('toggleBlockquote')
      else if (id === 'divider') this.run('setHorizontalRule')
      else if (id === 'details') this.run('setDetails')
      else if (id === 'code') this.run('setCodeBlock')
      else if (id === 'diagram') return this.insertDiagramType(diagramType || 'flowchart')
      else if (id === 'callout') {
        // P1-05：容器嵌套上限守卫（命令层守卫覆盖不到 insertContent 型入口）。
        const { from, to } = this.editor.state.selection
        if (!wrapContainerAllowed(this.editor.state, from, to, 1)) { this.error = '容器嵌套最多 5 层'; return }
        this.run('insertContent', { type: 'callout', content: [{ type: 'paragraph' }] })
      }
      else if (id === 'columns') this.executeCommand('columns2')
      else if (/^columns[2-5]$/.test(id)) {
        const count = Number(id.slice(-1))
        const { from, to } = this.editor.state.selection
        if (!wrapContainerAllowed(this.editor.state, from, to, 1)) { this.error = '容器嵌套最多 5 层'; return }
        this.run('insertColumns', count)
      }
      else if (id === 'table') this.insertTable()
      else if (id === 'image') this.$refs.imageInput.click()
      // P2-04：视频与文件同一个入口，accept 不限类型（02 L4168：斜杠 file 的 accept 为 null）。
      else if (id === 'file') this.$refs.fileInput.click()
      // P5-03：投票块同样**无对话框**（02 §23 ⑤「插入 → 不再弹配置面板」），落一张空投票卡，
      // 然后把焦点交给标题 textarea —— 真飞书插完就能直接打字，不用再点一次标题。
      // 它必须同时在 `focusAfter` 排除名单里，否则上面那句 `this.focus()` 会把焦点抢回正文。
      else if (id === 'poll') { this.run('setPoll'); this.focusPollTitle() }
      else if (id === 'agenda') this.run('insertAgenda')
      else if (id === 'inlineMath' || id === 'blockMath') this.insertMathAtSelection()
      else if (id === 'emoji') this.openInlineEmojiDialog()
      else if (id === 'link') this.openLinkDialog(true)
      // P3-07：15 条内嵌网页命令共用这一个分支（03 §⑫：它们不是二级面板，点了就开 540×164 浮层）。
      // 菜单项只决定浮层里的**文案**；落 iframe 块还是书签卡由粘贴链接的 host 决定（04 §4.3 ⑤.1）。
      else if (commandFeatureOf(id) === 'embed') this.openEmbedDialog(id)
      else if (id === 'template') {
        this.insertEditorTemplate(templateId)
      }
      else if (id === 'ai') this.$emit('ai-request', 'rewrite')
      // P4-01：三条 mention 只决定面板默认 tab，正文里补 `@` 之后由插件回调接上
      // （与手敲 `@` 走同一条路，不另造开面板逻辑）。
      else if (id === 'mentionUser' || id === 'mentionChat' || id === 'mentionPage') this.startMention(id)
      // P4-02a：插默认 chip（当前时刻 +24h、分钟归零 → 文案「明天 HH:00」）并立刻弹浮层。
      else if (id === 'reminder') this.startReminder()
      // P4-02b：日程**先开「插入日程」搜索面板**（540×360），选一条才落卡片。
      // 「插入 ≠ 新建」—— 面板里刻意没有「新建日程」入口（02 §26 ⑨），这里也就不能
      // 像 reminder 那样直接往正文塞一个默认块：没有 eventId 的日程卡片是空壳。
      else if (id === 'calendar_event') this.startCalendarEvent()
      // P4-04：3 个按钮共用同一个 `isv` 节点（`kind: 'button'`），命令 id 直接就是 action ——
      // 差异只在面板里「执行操作」那一项的初值，落块后由 NodeView 按 `action` 决定点击行为。
      // 「先弹窗后落块」（02 §22 ⑤-1）：这里只开面板，取消 / Esc 连块都不建。
      else if (id === 'open_link' || id === 'duplicate_page' || id === 'follow_page') this.startIsvButton(id)
      // P4-04：目录导航**不弹面板**，选完就地插目录块（标题树由 NodeView 现算）。
      else if (id === 'catalogue') this.startCatalogue()
      if (id === 'details') {
        let detailsPos = null
        this.editor.state.doc.descendants((node, pos) => { if (detailsPos === null && node.type.name === 'details') detailsPos = pos })
        if (detailsPos !== null) {
          this.editor.commands.setTextSelection(Math.min(this.editor.state.doc.content.size, detailsPos + 2))
          this.editor.commands.focus()
        }
      }
    },
    /**
     * P5-03：把焦点交给刚插入的投票块标题输入框（02 §23 ⑤「插入 → 光标落在标题」）。
     *
     * 不走 `focusAfter` 的原因：那条路只会 `editor.commands.focus()` 把焦点还给**正文**，
     * 而这里要落在一个 NodeView 内部的原生 textarea 上。优先挑 `is-selected` 的那张卡
     * （`selectNode` 会打这个类，插入后正好是选中态），退化取第一张；都没有就静默跳过 ——
     * 焦点抢不到不值得报错。
     */
    focusPollTitle() {
      this.$nextTick(() => {
        const root = this.$refs.root
        if (!root || typeof root.querySelector !== 'function') return
        const box = root.querySelector('.lark-doc-poll.is-selected') || root.querySelector('.lark-doc-poll')
        const input = box && box.querySelector('.lark-doc-poll-title-input')
        if (input && typeof input.focus === 'function') input.focus()
      })
    },
  },
}
