/**
 * blockHandleUiMixin — 区块句柄 + 块菜单（阶段 5 批次 3 原生化接线层）。
 *
 * 与批次 1/2 的 `bubbleMenuMixin` / `toolbarUiMixin` 同一套范式：**渲染层已不是模板**，
 * DOM 由 `src/ui/blockHandle.js`（纯 DOM、零框架）创建，本 mixin 只做
 * 「把状态算成一份 state → 推给 UI」。
 *
 * 三条必须守住的线：
 *
 * 1. **两段式**：`refreshBlockHandle()` 只写句柄本体（`pointermove` 热路径，
 *    每秒几十次，绝不能顺带重算 9 项类型网格）；`refreshBlockMenu()` 才重算菜单内容。
 *    两者都会重排根节点子节点（菜单的挂/摘由同一份 state 决定）。
 * 2. **`handleRange` 是句柄的开关**：`v-if` 时代它一变模板就重画。原生层靠
 *    `watch: handleRange` 兜底 —— 全仓有 5 处直接写 `this.handleRange = null`
 *    （`scheduleHandleHide` / 正文替换 / callout 展开…），逐个补 refresh 必漏。
 * 3. **同步定位**：`openBlockMenu()` 先渲染菜单再 `positionBlockMenu()`，
 *    `getBoundingClientRect()` 当场可量 —— SFC 里那串 `$nextTick` 就此消失。
 */
import { createBlockHandle } from '../../../ui/blockHandle'
import { PARAGRAPH_TEXT_COLORS, PARAGRAPH_BACKGROUNDS, TEXT_BACKGROUND_ROWS } from '../../../ui/palette'
import { blockAiAllowed } from './blockMenuMixin'

const BLOCK_BACKGROUND_COLORS = TEXT_BACKGROUND_ROWS.flat().filter(color => color.value)


export default {
  computed: {
    visibleBlockTypeActions() {
      const maxHeading = Math.min(9, Math.max(3, (this.maxHeadingLevel || 0) + 1))
      return this.blockTypeActions.filter(item => {
        const heading = /^heading/.test(item.id)
        const feature = heading ? 'headings' : { codeBlock: 'codeBlocks', callout: 'callouts' }[item.id] || 'blockStyle'
        return (!heading || Number(item.id.slice(-1)) <= maxHeading)
          && this.featureEnabled('blockStyle') && this.featureEnabled(feature) && this.isBlockActionEnabled(item.id)
      })
    },
  },
  watch: {
    handleRange() { if (!this.handleRange) { this._blockHandleAnchor = null; this._tableHandleContext = null } this.refreshBlockHandle() },
    effectiveReadonly() { this.refreshBlockHandle(); this.refreshBlockMenu() },
    commentEntryAvailable() { this.refreshBlockHandle() },
    larkDocConfig() { this.refreshBlockHandle(); this.refreshBlockMenu() },
    // 颜色子菜单的色板来自内容主题（深/浅色），主题一换选项就换。
    contentTheme() { this.refreshBlockMenu() },
    maxHeadingLevel() { this.refreshBlockMenu() },
    alignNames: { deep: true, handler() { this.refreshBlockMenu() } },
    alignGlyphs: { deep: true, handler() { this.refreshBlockMenu() } },
    // —— 开合与定位：SFC 时代这些是模板插值，Vue 渲染 watcher 自动跟进；原生层必须显式推。
    // 时序也与 SFC 等价：watcher 在 DOM flush 前跑（菜单因此入 DOM），mixin 里
    // `positionBlockMenu` 包的 `$nextTick` 回调晚于 flush，量的就是已布局好的盒子。
    blockMenuOpen() { this.refreshBlockMenu() },
    menuOpen() { this.refreshBlockMenu() },
    blockAlignMenuOpen() { this.refreshBlockMenu() },
    blockColorMenuOpen() { this.refreshBlockMenu() },
    blockMenuStyle() { this.refreshBlockMenu() },
    blockAlignMenuStyle() { this.refreshBlockMenu() },
    blockColorMenuStyle() { this.refreshBlockMenu() },
    // 句柄坐标：`blockHandleStyle` 是 computed，只有 `blockHandlePosition` 会变。
    blockHandlePosition: { deep: true, handler() { this.refreshBlockHandle() } },
  },
  methods: {
    cancelBlockHandleMove() {
      if (this._blockHandleMoveFrame != null) cancelAnimationFrame(this._blockHandleMoveFrame)
      this._blockHandleMoveFrame = null
      this._blockHandlePointer = null
    },
    queueBlockHandleMove(event, gutter = false) {
      this._blockHandlePointer = { target: event.target, clientX: event.clientX, clientY: event.clientY, pointerType: event.pointerType, gutter }
      if (this._blockHandleMoveFrame != null) return
      this._blockHandleMoveFrame = requestAnimationFrame(() => {
        this._blockHandleMoveFrame = null
        const pointer = this._blockHandlePointer
        this._blockHandlePointer = null
        if (this.dragging || this.handlePressed || this.columnResize || this.editor?.isDestroyed) return
        this.updateBlockHandlePointer(pointer)
      })
    },
    updateBlockHandlePointer(event) {
      if (!this.editor?.view || !event) return
      if (event.gutter) {
        const bounds = this.editor.view.dom.getBoundingClientRect()
        const { clientX, clientY } = event
        if (this.handleHovering || clientY < bounds.top || clientY >= bounds.bottom || clientX < bounds.left - 60 || clientX >= bounds.left) return
        const pos = this.editor.view.posAtCoords({ left: bounds.left + 1, top: clientY })?.pos
        const range = Number.isInteger(pos) && this.rangeAt(pos)
        if (range && !(this.blockMenuOpen && range.from === this.handleRange?.from && range.to === this.handleRange?.to)) this.positionBlockHandle(range)
        return
      }
      if (this.editor.view.dom.contains(event.target)) this.onEditorPointerMove(event, true)
    },

    /**
     * 挂载原生句柄（由主组件 `mounted` 调用）。
     *
     * `ref="blockHandleHost"` 只是**锚点**：句柄节点插在它**前面**，作为
     * `.lark-doc-paper` 的直接子节点。位置必须在 `.lark-doc-drop-line` 与
     * `#lark-doc-editor` 之前 —— 落点线是 `top: Npx` 的绝对定位，句柄插到它后面
     * 会让同时出现时的层叠顺序与 SFC 不一致。
     */
    mountBlockHandle() {
      if (this._blockHandleUi) return
      const anchor = this.$refs.blockHandleHost
      if (!anchor || !anchor.parentNode) return
      let ui
      let menuReadyScheduled = false
      const onMenuReady = () => {
        if (menuReadyScheduled) return
        menuReadyScheduled = true
        this.$nextTick(() => {
          const root = this.$refs.root
          if (!ui || this._blockHandleUi !== ui || this._isDestroyed || this._isBeingDestroyed || this.nativeScopeValid === false
            || !root?.isConnected || !ui.el.isConnected || !root.contains(ui.el) || !this.editor || this.editor.isDestroyed
            || this.effectiveReadonly || !this.featureEnabled('blockHandle') || (this.writable && !this.writable())
            || !(this.blockMenuOpen || this.blockAlignMenuOpen || this.blockColorMenuOpen)) return
          this.refreshBlockMenu()
          if (this.blockMenuOpen) this.positionBlockMenu('.lark-doc-block-menu')
          if (this.blockAlignMenuOpen) this.positionBlockAlignMenu()
          if (this.blockColorMenuOpen) this.positionBlockColorMenu()
        })
      }
      ui = createBlockHandle({
        host: anchor.parentNode,
        anchor,
        handlers: this.blockHandleHandlers(),
        onMenuReady,
      })
      this._blockHandleUi = ui
      this.refreshBlockHandle()
      this.refreshBlockMenu()
    },
    destroyBlockHandle() {
      clearTimeout(this._taskLeaveTimer)
      if (!this._blockHandleUi) return
      this._blockHandleUi.destroy()
      this._blockHandleUi = null
      this._blockHandleChrome = null
      this._blockHandleMenu = null
      this._tableHandleContext = null
    },

    /**
     * handler 全表（键名与 `BlockHandleMenu.vue` 里的 `ed.xxx` 一一对应）。
     *
     * 三处**刻意对齐 Vue 的调用形态**：
     * - `openEmptyBlockInsertMenu` / `openBlockMenu`：SFC 是方法引用写法，Vue 把原生
     *   事件当第一参传入。`openEmptyBlockInsertMenu` 靠 `event.currentTarget` 取
     *   rect 定位命令菜单，事件必须原样透传。
     * - `emitAiRequest`：SFC 是内联表达式 `ed.$emit('ai-request','rewrite')`，
     *   没有对应方法，所以直接在这里 emit。
     * - `pressHandle` / `endBlockDrag`：不带参数的方法，别塞事件进去。
     */
    blockHandleHandlers() {
      return {
        onMenuRuntime: (runtime, insert, current, position) => { this._blockMenuState = runtime; this._blockInsertRuntime = insert; this._blockInsertCurrent = current; this._blockMenuPosition = position },
        onHandleEnter: (event) => this.onBlockHandleEnter(event),
        onHandleLeave: (event) => this.onBlockHandleLeave(event),
        onCommentActionEnter: () => this.onCommentActionEnter(),
        onCommentActionLeave: () => this.onCommentActionLeave(),
        onCommentActionFocus: () => this.onCommentActionFocus(),
        onCommentActionBlur: () => this.onCommentActionBlur(),
        openHoveredBlockComment: () => this.openHoveredBlockComment(),
        openEmptyBlockInsertMenu: (event) => this.openEmptyBlockInsertMenu(event),
        scheduleCommandMenuClose: () => this.scheduleCommandMenuClose(),
        openBlockMenuOnHover: (event) => this.openBlockMenuOnHover(event),
        openBlockMenu: (event) => this.openBlockMenu(event),
        pressHandle: () => this.pressHandle(),
        startBlockDrag: (event) => this.startBlockDrag(event),
        endBlockDrag: () => this.endBlockDrag(),
        activateSecondary: (target, event) => this.activateSecondaryHandle(target, event),
        closeBlockSubmenus: () => { this.blockAlignMenuOpen = false; this.blockColorMenuOpen = false },
        onBlockMenuEnter: () => this.onBlockMenuEnter(),
        onBlockMenuLeave: (event) => this.onBlockMenuLeave(event),
        onBlockMenuFocusIn: () => this.onBlockMenuFocusIn(),
        onBlockMenuFocusOut: (event) => this.onBlockMenuFocusOut(event),
        emitAiRequest: (kind) => this.requestBlockAI(kind),

        blockTypeAction: (id) => this.blockTypeAction(id),
        blockAction: (id) => this.blockAction(id),
        openBlockInsertMenu: (event) => this.openBlockInsertMenu(event),
        openBlockAlignMenuOnHover: (event) => this.openBlockAlignMenuOnHover(event),
        openBlockColorMenuOnHover: (event) => this.openBlockColorMenuOnHover(event),
        blockColorAction: (value, kind) => this.blockColorAction(value, kind),
        tableHandleAction: (id) => this.tableHandleAction(id),
        blockAlignAction: (id) => this.blockAlignAction(id),
      }
    },

    taskSyncAction() {
      const session = this.session, editor = this.editor, handler = this.onDocumentAction
      const { from } = this.handleRange
      const doc = editor.state.doc
      let pos = from, node = doc.nodeAt(pos)
      if (node?.type.name !== 'taskItem') {
        const start = doc.resolve(from)
        for (let depth = start.depth; depth > 0; depth--) {
          if (start.node(depth).type.name === 'taskItem') { node = start.node(depth); pos = start.before(depth); break }
        }
      }
      if (node?.type.name !== 'taskItem' || !node.textContent.trim()) return null
      const documentId = session?.documentId, actorId = session?.user?.id, auth = session?._authorizationGeneration
      const key = node.attrs.blockId || node
      if (this._taskSync?.session !== session || this._taskSync?.actorId !== actorId || this._taskSync?.documentId !== documentId)
        this._taskSync = { session, actorId, documentId, states: new Map() }
      const { states } = this._taskSync
      const current = () => this.session === session && session?.user?.id === actorId && session?.documentId === documentId &&
        session?._authorizationGeneration === auth && this.editor === editor && !editor.isDestroyed && this.writable() &&
        this.contentCopyAllowed?.() && this.onDocumentAction === handler && typeof handler === 'function' &&
        Array.isArray(handler.supportedActions) && handler.supportedActions.includes('sync-task')
      const run = async () => {
        if (!current() || this.handleRange?.from !== from || editor.state.doc !== doc || states.has(key)) return
        states.set(key, '正在同步')
        this.refreshBlockHandle()
        let result
        try { result = await handler({ action: 'sync-task', actorId, documentId, pos, blockId: node.attrs.blockId }) } catch { /* 未知不重发 */ }
        if (result === false) states.delete(key)
        else states.set(key, result === true ? '已同步至飞书任务' : '同步结果待确认')
        if (!current()) return
        this.showDocumentToast?.(states.get(key) || '同步失败，请重试', 'info')
        this.refreshBlockHandle()
      }
      return { top: Math.max(0, this.blockHandlePosition.top + 1) + 'px', label: states.get(key),
        run: actorId && documentId && current() && !states.has(key) ? run : null }
    },

    /** 句柄本体 state（热路径，字段越少越好）。 */
    buildBlockHandleState() {
      const blockStyle = this.featureEnabled('blockStyle')
      const mobile = typeof window !== 'undefined' && window.innerWidth <= 760
      const desktopHover = typeof window !== 'undefined' && !mobile
        && (!window.matchMedia || window.matchMedia('(hover: hover) and (pointer: fine)').matches)
      const commentTextRange = this.handleRange && this.blockTypeTextRange?.(this.handleRange)
      const task = desktopHover && this.editor && this.handleRange && this.$refs?.root?.dataset?.themePreset === 'feishu' &&
        this.featureEnabled('blockHandle') && !this.effectiveReadonly && this.taskSyncAction?.()
      const commentActionVisible = !!(!(task && this._pointerOutsideTask) && this.editor && desktopHover && this.commentEntryAvailable
        && commentTextRange && commentTextRange.from < commentTextRange.to)
      const context = this._tableHandleContext?.doc === this.editor?.state?.doc ? this._tableHandleContext : null
      const otherNode = context && this.handleNodeFor(context.other)
      const emptyCellBlock = context && this.handleIsEmptyParagraph
      const type = this.handleBlockNode()?.type?.name
      let icon = this.handleIcon
      if (!mobile && this.$refs?.root?.dataset?.themePreset === 'feishu') {
        if (type === 'fileBlock') icon = 'block-file'
        if (type === 'image') icon = 'pencil-solid'
      }

      return {
        // 模板条件：`ed.editor && !ed.effectiveReadonly && featureEnabled('blockHandle') && handleRange`
        // Keep the table six-dot handle beside the active-cell plus control.
        visible: !!(this.editor && !this.effectiveReadonly && this.featureEnabled('blockHandle') && this.handleRange),
        taskAction: this._pointerOutsideTask ? null : task,
        commentActionVisible,
        commentActionStyle: commentActionVisible ? {
          top: `${Math.max(0, this.blockHandlePosition.top + 1)}px`,
          right: '24px',
        } : null,
        mobile,
        style: this.blockHandleStyle,
        menuOpen: this.blockMenuOpen,
        insertOpen: !!this._blockInsertContext && this.menuOpen,
        alignOpen: !!this.blockAlignMenuOpen && blockStyle,
        blockStyle,
        columnInsert: this.blockHandlePosition?.columnInsert,
        buttonKind: emptyCellBlock ? 'none' : mobile ? 'main' : !this.handleIsEmptyParagraph ? 'main'
          : this.blockHandlePosition?.columnInsert && !this.blockHandlePosition.columnInsertOnly ? 'both' : 'empty',
        scope: this.handleIsTable ? 'table' : context ? 'cell' : null,
        secondary: context?.position && !(otherNode?.type.name === 'paragraph' && !otherNode.content.size) ? {
          doc: context.doc, range: context.other,
          scope: context.other.from === context.table.from ? 'table' : 'cell',
          icon: this.handleIconFor(context.other),
          style: { top: `${context.position.top}px`, left: `${context.position.left}px` },
        } : null,

        glyph: this.handleGlyph,
        icon,
        isCallout: type === 'callout',
        draggable: this.featureEnabled('blockDrag'),
      }
    },

    /** 菜单内容 state（只在开合、配置、文档/选区变化时算）。 */
    buildBlockMenuState() {
      const blockStyle = this.featureEnabled('blockStyle')
      const paragraphMenu = !!this.isFeishuParagraphMenu?.()
      const target = this.blockTextblockTarget(this.handleRange)
      const palette = paragraphMenu && this.contentTheme !== 'dark' && target
      const columns = this.featureEnabled('columns') && this.isBlockActionEnabled('toggleColumnsLayout') && this.columnsLayoutTarget(this.handleRange)
      const activeColors = new Set()
      if (palette && this.blockColorMenuOpen) target.node.forEach(child => {
        if (child.isText) activeColors.add(child.marks.find(mark => mark.type.name === 'textStyle')?.attrs.color?.toLowerCase() || PARAGRAPH_TEXT_COLORS[0].value)
      })
      const aiAllowed = blockAiAllowed(this)
      const commentTarget = this.commentAllowed?.('create') ? this.blockTypeTextRange(this.handleActionRange()) : null
      const commentAllowed = !!commentTarget && commentTarget.from < commentTarget.to
      const aiTitle = aiAllowed ? '问问AI' : 'AI 服务未配置或当前不可用'
      return {
        menuOpen: this.blockMenuOpen,
        alignOpen: !!this.blockAlignMenuOpen && blockStyle,
        colorOpen: !!this.blockColorMenuOpen && blockStyle,
        insertOpen: !!this._blockInsertContext && this.menuOpen,
        blockStyle,
        aiAllowed,
        aiTitle,
        features: {
          ai: this.featureEnabled('ai'),
          blockStyle,
          tables: this.featureEnabled('tables'),
        },
        typeActions: (this.blockTypeTextRange(this.handleRange) ? this.visibleBlockTypeActions : []).map((item) => ({
          id: item.id,
          label: item.label,
          icon: item.icon,
          active: this.blockTypeActive(item.id),
        })),
        listActions: [
          ...(columns ? [{ id: 'toggleColumnsLayout', label: columns.node.attrs.stacked ? '分栏改为横向' : '分栏改为纵向', icon: 'block-columns' }] : []),
          ...(this.isBlockActionEnabled('comment') ? [{ id: 'comment', label: '评论', icon: 'mode-comment', disabled: !commentAllowed, hint: commentAllowed ? '' : '当前文档暂不支持评论' }] : []),
          ...this.visibleBlockListActions.map((item) => ({ id: item.id, label: item.label, icon: item.icon,
            ...(item.id === 'translate' ? { disabled: !aiAllowed, title: aiAllowed ? item.label : aiTitle } : {}) })),
          ...(this.selectionShareAllowed?.() && this.isBlockActionEnabled('share') ? [{ id: 'share', label: '分享', icon: 'share-link' }] : []),
          ...(this.featureEnabled('templates') && this.isBlockActionEnabled('saveTemplate') ? [{ id: 'saveTemplate', label: '保存为模板', icon: 'block-template', disabled: !this.templateSaveAllowed(), hint: this.templateSaveAllowed() ? '' : typeof this.onSaveTemplate === 'function' ? '当前权限无法保存模板' : '当前应用未配置模板保存' }] : []),
          ...(this.shareCan('canView') && this.isBlockActionEnabled('copyLink') ? [{ id: 'copyLink', label: '复制链接', icon: 'link' }] : []),

        ],
        table: this.handleIsTable,
        tableHeader: this.handleTableHeaderState(),
        canDuplicate: this.isBlockActionEnabled('duplicate'),
        canAddBelow: this.featureEnabled('insert') && this.isBlockActionEnabled('addBelow'),
        menuStyle: this.blockMenuStyle,
        alignMenuStyle: this.blockAlignMenuStyle,
        colorMenuStyle: this.blockColorMenuStyle,
        paragraphMenu,
        paragraphColors: palette ? {
          text: activeColors.size === 1 ? [...activeColors][0] : null,
          background: target.node.attrs.backgroundColor?.toLowerCase() || '',
        } : null,
        colors: palette ? PARAGRAPH_TEXT_COLORS : this.colorPaletteOptions.map((color) => ({ value: color.value, label: color.label })),
        backgroundColors: palette ? PARAGRAPH_BACKGROUNDS : target
          ? (this.contentTheme === 'dark' ? this.colorPaletteOptions : BLOCK_BACKGROUND_COLORS) : [],
        align: {
          value: this.blockAlignValue(),
          indent: this.blockAlignIndent(),
          canIncrease: this.blockAlignCanIncrease(),
        },
        alignGlyphs: this.alignGlyphs,
        alignNames: this.alignNames,
      }
    },

    refreshBlockHandle() {
      const ui = this._blockHandleUi
      if (!ui) return
      this._blockHandleChrome = this.buildBlockHandleState()
      if (!this._blockHandleChrome.commentActionVisible && !this._blockHandleChrome.taskAction) {
        this.commentActionHovering = false
        this.commentActionFocused = false
      }
      ui.update({ chrome: this._blockHandleChrome, menu: this._blockHandleMenu })
    },

    refreshBlockMenu() {
      const ui = this._blockHandleUi
      if (!ui) return
      this._blockHandleMenu = this.buildBlockMenuState()
      ui.update({ chrome: this._blockHandleChrome, menu: this._blockHandleMenu })
    },
  },
}
