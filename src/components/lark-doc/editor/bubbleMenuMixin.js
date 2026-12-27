/**
 * bubbleMenuMixin — 划词浮动工具条（对齐飞书：豆包 → 文本样式 → 对齐 →
 * 行内格式 → 文字颜色 → 更多 / 分享 / 评论）。
 *
 * 通过 this.editor、this.writable()、this.changeIndent()/this.setAlign()/this.toggleMark()
 * （主组件方法）协作；selectionPacingMixin 的 onSelectionUpdate 会读写 bubbleVisible 并调用
 * closeBubbleAlignMenu / closeBubbleHeadingMenu。
 *
 * 阶段 5 批次 1 起**渲染层已原生化**：`editor/BubbleBar.vue` 删掉了，DOM 由
 * `src/ui/bubbleBar.js`（纯 DOM、零框架）创建，本 mixin 只负责「算状态 → 推给 UI」。
 * 因此：模板不再驱动显隐/定位，任何入口改完状态都必须落到 `refreshBubbleBar()`；
 * 对外口子（`bubbleVisible` / `bubblePosition` / `bubbleSafeTop()` / `closeBubbleAlignMenu()`
 * / `closeBubbleHeadingMenu()` / `positionBubbleAlignMenu()`）一个都不能少 ——
 * `selectionPacingMixin`、`overlayDismissMixin`、`readingModeMixin` 与单测都在用。
 */
import { TextSelection } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { isCommandEnabled } from '../larkDocConfig'
import { maxIndentAt } from '../documentOperations'
import { rememberHeadingListOrigin } from '../../../core/documentSections'
import { orderedListNumbersAt, preserveConvertedListNumbers } from '../../../core/listNumbering'
import { createBubbleBar } from '../../../ui/bubbleBar'
import { evaluateOutputPolicy } from '../../../core/policy/output'
import { aiNetworkAllows, createNetworkPolicy } from '../../../core/policy/network'
import { resolveSystemPrompt } from '../ai/prompt'
import { editorChromeSafeTop, MENU_GAP } from '../../../ui/menuLayout'


// 飞书气泡条的行内格式顺序：加粗 → 删除线 → 斜体 → 下划线 → 链接 → 行内代码 → 文字颜色。
const BUBBLE_MARK_ORDER = [
  { id: 'bold', icon: 'mark-bold', label: '加粗' },
  { id: 'strike', icon: 'mark-strike', label: '删除线' },
  { id: 'italic', icon: 'mark-italic', label: '斜体' },
  { id: 'underline', icon: 'mark-underline', label: '下划线' },
  { id: 'code', icon: 'inlineCode', label: '行内代码' },
]

// 对齐四项的顺序（与 `bubbleBar.js` 里的 `ALIGN_ORDER` 一致，UI 按下标对号入座）。
const BUBBLE_ALIGN_ORDER = ['left', 'center', 'right', 'justify']

// 气泡条的标题级别下拉与工具栏共用 LarkDocHeadingMenu（同一份选项与观感），
// 这里不再维护自己的 opt 列表——两处各写一份就会像以前那样慢慢分叉。

export default {
  data() { return {
    bubbleVisible: false, bubblePosition: { left: 20, top: 120 }, bubbleAlignOpen: false,
    bubbleHeadingOpen: false,
    // 气泡条下拉的 hover 关闭定时器：鼠标离开触发器/弹层后延时关闭（跨 6px 间隙不误关）。
    bubbleCloseTimer: null,
  } },
  computed: {
    bubbleMarkItems() {
      if (!this.larkDocConfig.features.marks) return []
      const allow = this.larkDocConfig.toolbar.marksAllow
      const allowSet = Array.isArray(allow) ? allow : null
      return BUBBLE_MARK_ORDER.filter((item) => !allowSet || allowSet.includes(item.id))
    },
    bubbleHighlightAllowed() {
      if (!this.larkDocConfig.features.marks) return false
      const allow = this.larkDocConfig.toolbar.marksAllow
      return !Array.isArray(allow) || allow.includes('highlight')
    },
  },
  // 原生化之后 DOM 不再由模板驱动：这四个字段是气泡条的全部输入，
  // 任何一处变化都要重新算 state 推给 `src/ui/bubbleBar.js`。
  // Vue 的 watcher 在渲染帧前批量触发，节奏与过去模板重渲染一致。
  watch: {
    blockMenuOpen() { this.refreshBubbleBar() },
    bubbleVisible() { this.refreshBubbleBar() },
    bubblePosition() { this.refreshBubbleBar() },
    bubbleAlignOpen() { this.refreshBubbleBar() },
    bubbleHeadingOpen() { this.refreshBubbleBar() },
    aiProvider() { this.closeSelectionTranslation() },
    session() { this.closeSelectionTranslation() },
    larkDocConfig() {
      if (this.bubbleVisible && this.$refs?.root?.dataset?.themePreset === 'feishu') this.scheduleSelectionLayout()
      if (this._selectionTranslation && !this.selectionTranslationCurrent(this._selectionTranslation)) this.closeSelectionTranslation()
    },
    colorPaletteOpen() { this.refreshBubbleBar() },
    appliedTextStyle: { deep: true, handler() { this.refreshBubbleBar() } },
  },
  methods: {
    /**
     * 挂载原生气泡条（由主组件 `mounted` 调用）。
     * 宿主是模板里 `<div ref="bubbleHost" />` 那个空 div —— 它必须在
     * `ref="root"` 的 `<section class="lark-doc">` 内：气泡条所有样式都带
     * `.lark-doc ` 前缀，挂在外面等于全部失效。
     */
    mountBubbleBar() {
      if (this._bubbleUi) return
      const host = this.$refs.bubbleHost
      if (!host) return
      const root = this.$refs.root
      const updateCaret = event => {
        const view = this.editor?.view
        if (host.contains(event.target) || !view || root.dataset.themePreset !== 'feishu' || this._mobileEditorMedia?.matches) return
        let { selection } = view.state
        const inside = event.type === 'click' && view.dom.contains(event.target)
        // click 早于 PM 的 selectionchange，按浏览器实际落点匹配下一帧，不派发选区事务。
        const native = inside && view.root?.getSelection?.()
        if (native?.isCollapsed && native.anchorNode?.nodeType === Node.TEXT_NODE && view.dom.contains(native.anchorNode)) {
          const pos = view.posAtDOM(native.anchorNode, native.anchorOffset)
          if (pos >= 0 && (selection.from !== pos || !selection.empty)) selection = TextSelection.create(view.state.doc, pos)
        }
        const clicked = inside && selection.empty &&
          !view.composing && !this.effectiveReadonly && selection.$from.parent.isTextblock &&
          !selection.$from.parent.type.spec.code && !!selection.$from.parent.textContent.trim()
        if (!clicked && !this._clickedCaret) return
        this._clickedCaret = clicked ? selection : null
        this.scheduleSelectionLayout()
      }
      const events = ['click', 'beforeinput', 'compositionstart', 'keydown']
      events.forEach(type => root?.addEventListener(type, updateCaret))
      this._clearCaretEvents = () => events.forEach(type => root?.removeEventListener(type, updateCaret))
      this._bubbleUi = createBubbleBar(host, {
        config: this.bubbleBarConfig(),
        handlers: {
          safeTop: () => this.bubbleSafeTop(),
          onAi: () => this.$emit('ai-request', this.larkDocConfig.layout.aiToolbarOpensChat ? { action: 'chat' } : 'rewrite'),
          onCancelHoverClose: () => this.cancelBubbleHoverClose(),
          onHeadingOpen: () => this.openBubbleHeadingMenu(),
          onHeadingLeave: () => this.scheduleBubbleHeadingClose(),
          onHeadingChoose: level => {
            if (this.bubbleHeadingOpen && this.bubbleHeadingCurrent()) this.bubbleHeadingAction(level)
          },
          canChooseHeading: level => this.bubbleHeadingAllowed(level),
          onStyle: id => this.bubbleStyleAction(id),
          onAlignOpen: () => this.openBubbleAlignMenu(),
          onAlignLeave: () => this.scheduleBubbleAlignClose(),
          onAlignAction: id => {
            if (!this.bubbleAlignOpen || (this._bubbleAlignCurrent && !this._bubbleAlignCurrent())) return
            if (this._bubbleAlignCurrent) this.rememberSelection(true)
            this.bubbleAlignAction(id)
          },
          onMoreGuard: () => this.bubbleSelectionGuard(),
          onCopyAnchor: () => {
            if (this.bubbleCanCopyAnchor()) return this.copyBlockLink({ from: this.editor.state.selection.$from.before() })
          },
          onInlineCode: () => {
            if (!this.writable() || !this.bubbleMarkItems.some(item => item.id === 'code')) return
            this.rememberSelection(true)
            this.toggleMark('code')
          },
          onToggleMark: id => {
            if (id === 'highlight') {
              if (!this.bubbleHighlightAllowed || !this.writable() || this.editor.state.selection.empty) return
              this.rememberSelection()
            }
            this.toggleMark(id)
          },
          onColumns: () => {
            const current = this.bubbleSelectionGuard()
            this.closeBubbleHeadingMenu()
            this.closeBubbleAlignMenu()
            return count => {
              if (!current() || !this.selectionColumnChoices().includes(count)) return
              this.rememberSelection(true)
              this.executeCommand('columns' + count)
            }
          },
          onIndent: () => {
            if (!this.writable() || !this.featureEnabled('blockStyle') || !this.bubbleAlignCanIncrease()) return
            this.rememberSelection(true)
            this.bubbleAlignAction('increaseIndent')
          },
          onPalette: (event) => this.toggleColorPalette('textBackground', event),
          onApplyBackground: () => this.toggleSelectionBackground(),
          onPaletteEnter: (event) => this.openColorPaletteOnHover(event, 'textBackground'),
          onPaletteLeave: () => this.scheduleColorPaletteClose(),
          onCopy: () => this.bubbleCopy(),
          onCut: () => this.bubbleCopy(true),
          onShare: () => {
            if (this.featureEnabled('share') && this.nativeScopeValid !== false) this.openSelectionShareDialog()
          },
          onLink: () => this.openLinkDialog(false),
          onTranslate: () => this.openSelectionTranslation(),
          onWorkspaceSearch: (trigger) => {
            if (!this.contentCopyAllowed() || !this._topBarUi?.canOpenWorkspaceSearch?.()) return false
            const { selection, doc } = this.editor.state
            if (selection.empty || selection.node) return false
            const query = doc.textBetween(selection.from, selection.to, '\n').trim()
            return query ? this._topBarUi.openWorkspaceSearch(false, trigger, query) : false
          },
          onSelectAll: () => {
            if (this.contentCopyAllowed()) { this.editor.commands.selectAll(); this.editor.view.focus() }
          },
          onComment: () => {
            if (this.effectiveReadonly && !this._mobileEditorMedia?.matches && !this.readonlyCommentSelection(true)) return
            if (this.openSelectionComment()) this.bubbleVisible = false
          },
        },
      })
      this.refreshBubbleBar()
    },
    destroyBubbleBar() {
      this._clearCaretEvents?.()
      this._clickedCaret = null
      this.closeSelectionTranslation()
      if (!this._bubbleUi) return
      this._bubbleUi.destroy()
      this._bubbleUi = null
    },
    readonlyCommentSelection(requireCurrent = false) {
      if (!this.commentEntryVisible || !this.commentRemote || !this.commentAllowed?.('create')) return null
      const view = this.editor?.view
      const dom = view?.dom
      const native = view?.root?.getSelection?.() ?? dom?.ownerDocument.getSelection()
      if (!dom || !native || native.isCollapsed || !dom.contains(native.anchorNode) || !dom.contains(native.focusNode)) return null
      try {
        const anchor = view.posAtDOM(native.anchorNode, native.anchorOffset)
        const head = view.posAtDOM(native.focusNode, native.focusOffset)
        const from = Math.min(anchor, head), to = Math.max(anchor, head)
        if (from === to || requireCurrent && (view.state.selection.from !== from || view.state.selection.to !== to)) return null
        return { from, to }
      } catch { return null }
    },
    syncReadonlyCommentSelection() {
      if (!this.effectiveReadonly || this._mobileEditorMedia?.matches) return
      const range = this.readonlyCommentSelection()
      if (!range) {
        if (this.bubbleVisible) this.bubbleVisible = false
        return
      }
      const { selection } = this.editor.state
      if (selection.from !== range.from || selection.to !== range.to) this.editor.commands.setTextSelection(range)
      else this.scheduleSelectionLayout()
    },
    bubbleCanCopyAnchor() {
      const selection = this.editor?.state.selection
      return selection instanceof TextSelection && !selection.empty && selection.$from.sameParent(selection.$to) &&
        !!selection.$from.parent.attrs.blockId && this.shareCan('canView') && this.contentCopyAllowed() && this.isBlockActionEnabled('copyLink')
    },
    /** 特性快照：气泡条哪几段存在由它决定（段序断言依赖于此）。 */
    bubbleBarConfig() {
      const feishu = this.$refs?.root?.dataset?.themePreset === 'feishu' && !this._mobileEditorMedia?.matches
      return {
        feishu,
        canCopyAnchor: feishu && this.bubbleCanCopyAnchor(),
        canCode: feishu && this.bubbleMarkItems.some(item => item.id === 'code'),
        columnOnly: feishu && !!this.bubblePosition?.column && this.editor?.state.selection.empty,
        columns: feishu ? this.selectionColumnChoices() : [],
        mobile: !!this._mobileEditorMedia?.matches,
        readonly: this.effectiveReadonly,
        canCopy: this.contentCopyAllowed(),
        canComment: this.commentAllowed?.('create') === true,
        canShare: this.featureEnabled('share') && this.selectionShareAllowed?.() === true,
        canTranslate: this.featureEnabled('ai') && this.translationAllowed(),
        canLink: this.writable() && this.featureEnabled('marks') && this.linkCommandEnabled?.() !== false
          && !this.editor?.state?.selection?.empty && !this.editor?.state?.selection?.node,
        canWorkspaceSearch: this.contentCopyAllowed() && !this.editor?.state?.selection?.empty
          && !this.editor?.state?.selection?.node && this._topBarUi?.canOpenWorkspaceSearch?.() === true,
        comment: this.commentEntryVisible && this.featureEnabled('comments'),
        ai: this.featureEnabled('ai'),
        canAi: !this.effectiveReadonly,
        aiUnavailableReason: this.effectiveReadonly ? '当前文档未配置只读问答服务' : '',
        blockStyle: this.featureEnabled('blockStyle'),
        marks: this.bubbleMarkItems,
        highlightAllowed: this.bubbleHighlightAllowed,
      }
    },
    /**
     * 气泡条 DOM 的唯一写入口：显隐、位置、按钮选中态、菜单开合一次推平。
     * 隐藏态走最便宜的分支（只比对布尔，不碰文档）。
     */
    refreshBubbleBar() {
      const bar = this._bubbleUi
      if (!bar) return
      // v7 第二道闸：即便 bubbleVisible 已由选区置真，只要唯一表格浮窗开着
      // （mode=text / table），气泡条必须真从 DOM 摘掉，杜绝两个浮窗并存。
      if (!this.bubbleVisible || this.blockMenuOpen || (this.effectiveReadonly && !this._mobileEditorMedia?.matches && !this.readonlyCommentSelection(true))
        || this.buildTableToolsState?.().open === true) { bar.hide(); return }
      if (this.bubbleAlignOpen && this._bubbleAlignCurrent && !this._bubbleAlignCurrent()) this.closeBubbleAlignMenu()
      if (this.bubbleHeadingOpen && this._bubbleHeadingCurrent && !this._bubbleHeadingCurrent()) this.closeBubbleHeadingMenu()
      const config = this.bubbleBarConfig()
      bar.setConfig(config)
      const alignValue = this.bubbleAlignValue()
      bar.update({
        open: true,
        ...this.bubblePosition,
        headingValue: this.bubbleHeadingValue(),
        headingOpen: this.bubbleHeadingOpen,
        headingLevel: this.bubbleHeadingLevel(),
        styles: this.bubbleHeadingOpen && config.feishu ? this.bubbleStyleOptions() : null,
        alignOpen: this.bubbleAlignOpen,
        alignValue,
        alignItems: BUBBLE_ALIGN_ORDER.map((id) => ({ id, glyph: this.alignGlyphs[id], name: this.alignNames[id], tooltip: this.bubbleAlignTooltip(id), active: alignValue === id })),
        canIncrease: this.bubbleAlignCanIncrease(),
        increaseTooltip: this.bubbleAlignTooltip('increaseIndent'),
        canDecrease: this.bubbleAlignIndent() > 0,
        decreaseTooltip: this.bubbleAlignTooltip('decreaseIndent'),
        marks: this.bubbleMarkItems.map((item) => ({ id: item.id, active: this.isActive(item.id) })),
        highlightActive: this.isActive('highlight'),
        empty: this.editor?.state.selection.empty,
        paletteOpen: this.colorPaletteOpen === 'textBackground',
        textStyle: this.appliedTextStyle,
      })
      if (this.colorPaletteOpen && this.colorPalettePosition?.selection) {
        const rect = bar.el?.querySelector('.lark-doc-bubble-caret-button')?.getBoundingClientRect()
        if (rect) this.colorPalettePosition = { top: rect.bottom + MENU_GAP, left: rect.left, selection: true }
      }
    },
    /**
     * 顶部安全线：sticky/fixed 的顶栏（标题栏、工具栏）会盖住视口上沿，
     * 气泡条下拉是 `position: fixed`，必须让下界至少排到这些栏的底边之下，
     * 否则菜单会压到功能栏上（飞书里弹层永远在工具栏下面）。
     */
    bubbleSafeTop() { return editorChromeSafeTop(this.$refs.root) },
    cancelBubbleHoverClose() { if (this.bubbleCloseTimer) { clearTimeout(this.bubbleCloseTimer); this.bubbleCloseTimer = null } },
    /** 鼠标离开触发器或弹层：延时关闭（进入另一侧会取消，跨间隙不闪）。 */
    scheduleBubbleHoverClose(close) {
      this.cancelBubbleHoverClose()
      this.bubbleCloseTimer = setTimeout(() => { this.bubbleCloseTimer = null; close() }, 160)
    },
    scheduleBubbleHeadingClose() { this.scheduleBubbleHoverClose(() => { if (this.bubbleHeadingOpen) this.closeBubbleHeadingMenu() }) },
    scheduleBubbleAlignClose() { this.scheduleBubbleHoverClose(() => { if (this.bubbleAlignOpen) this.closeBubbleAlignMenu() }) },
    bubbleAlignNode() {
      if (!this.editor || this.editor.state.selection.node) return null
      const { $from } = this.editor.state.selection
      for (let depth = $from.depth; depth > 0; depth -= 1) {
        const node = $from.node(depth)
        if (node.type.name === 'paragraph' || node.type.name === 'heading') return node
      }
      return null
    },
    bubbleAlignValue() { return this.bubbleAlignNode()?.attrs?.textAlign || 'left' },
    bubbleAlignIndent() { return Number(this.bubbleAlignNode()?.attrs?.indent) || 0 },
    bubbleAlignPos() {
      if (!this.editor) return -1
      const { $from } = this.editor.state.selection
      for (let depth = $from.depth; depth > 0; depth -= 1) {
        const node = $from.node(depth)
        if (node.type.name === 'paragraph' || node.type.name === 'heading') return $from.before(depth)
        if (Number.isInteger(node.attrs?.indent)) return $from.before(depth)
      }
      return -1
    },
    // 增加缩进的上限由「前一个块」决定（缩进 = 成为上一个块的子块）。
    bubbleAlignIndentLimit() {
      if (!this.editor) return 0
      return maxIndentAt(this.editor.state.doc, this.bubbleAlignPos(), this.maxBlockIndent)
    },
    bubbleAlignCanIncrease() { return this.bubbleAlignIndent() < this.bubbleAlignIndentLimit() },
    bubbleAlignTooltip(id) {
      const shortcuts = { left: '⌘ + Shift + L', center: '⌘ + Shift + E', right: '⌘ + Shift + R', justify: '⌘ + Shift + J' }
      if (shortcuts[id]) return shortcuts[id]
      if (id === 'increaseIndent' && !this.bubbleAlignCanIncrease()) return '当前内容块已达最大缩进层级'
      if (id === 'decreaseIndent' && this.bubbleAlignIndent() <= 0) return '当前内容块已达最小缩进层级'
      return id === 'increaseIndent' ? '增加缩进' : '减少缩进'
    },
    openBubbleAlignMenu() {
      if (!this.bubbleVisible || !this.writable()) return
      this.cancelBubbleHoverClose()
      // 已经开着：只是位置要跟着选区/滚动重算一次。
      if (this.bubbleAlignOpen) { this.positionBubbleAlignMenu(); return }
      this.closeBubbleHeadingMenu()
      if (this.$refs?.root?.dataset?.themePreset === 'feishu') this._bubbleAlignCurrent = this.bubbleSelectionGuard()
      this.bubbleAlignOpen = true
      // 原生 DOM 同步插入即可同步测量，旧版这里的 `$nextTick(() => position…)` 已删除。
      this.refreshBubbleBar()
    },
    closeBubbleAlignMenu() {
      this.cancelBubbleHoverClose()
      if (!this.bubbleAlignOpen) return
      this._bubbleAlignCurrent = null
      this.bubbleAlignOpen = false
    },
    /** 滚动/尺寸变化时由主组件的 rAF 调用（菜单已开才动）。 */
    positionBubbleAlignMenu() { if (this._bubbleUi) this._bubbleUi.positionAlignMenu() },
    bubbleAlignAction(id) {
      if (!this.writable() || !this.featureEnabled('blockStyle')) return
      if (id === 'increaseIndent') this.changeIndent(1)
      else if (id === 'decreaseIndent') this.changeIndent(-1)
      else this.setAlign(id)
      this.closeBubbleAlignMenu()
    },
    // —— 标题级别下拉（飞书气泡条第二组：把选中的正文/标题在 H1~H9 与正文之间互转）——
    /** 当前块的标题级别：null = 正文，1~9 = H1~H9（传给共用的 LarkDocHeadingMenu 做选中态）。 */
    bubbleHeadingLevel() {
      const node = this.bubbleAlignNode()
      if (!node || node.type.name !== 'heading') return null
      const level = Number(node.attrs?.level)
      return Number.isInteger(level) ? level : 1
    },
    bubbleHeadingValue() { const level = this.bubbleHeadingLevel(); return level == null ? '正文' : `H${level}` },
    // 飞书口径：标题级别下拉与「缩进和对齐」同构——悬停 / 聚焦 / 点击入口都展开，无需二次点击。
    openBubbleHeadingMenu() {
      if (!this.bubbleVisible || !this.writable()) return
      this.cancelBubbleHoverClose()
      if (this.bubbleHeadingOpen) { this.positionBubbleHeadingMenu(); return }
      this.closeBubbleAlignMenu()
      if (this.$refs?.root?.dataset?.themePreset === 'feishu') this._bubbleHeadingCurrent = this.bubbleSelectionGuard()
      this.bubbleHeadingOpen = true
      this.refreshBubbleBar()
    },
    toggleBubbleHeadingMenu() {
      if (this.bubbleHeadingOpen) this.closeBubbleHeadingMenu()
      else this.openBubbleHeadingMenu()
    },
    closeBubbleHeadingMenu() {
      this.cancelBubbleHoverClose()
      if (!this.bubbleHeadingOpen) return
      this._bubbleHeadingCurrent = null
      this.bubbleHeadingOpen = false
    },
    positionBubbleHeadingMenu() { if (this._bubbleUi) this._bubbleUi.positionHeadingMenu() },
    bubbleSelectionGuard() {
      const { editor, session } = this
      const { selection, doc } = editor.state
      const generation = session?._authorizationGeneration, actor = session?.user?.id, documentId = session?.documentId
      const tenant = session?.tenantId, identity = session?._privateIdentityGeneration, callback = this.onDocumentAction
      return () => this.bubbleVisible && this.nativeScopeValid !== false && !this._isDestroyed && !this._isBeingDestroyed &&
        this.editor === editor && !editor.isDestroyed && session === this.session && !session?._destroyed && !this.versionPreviewPageId &&
        callback === this.onDocumentAction && tenant === session?.tenantId && identity === session?._privateIdentityGeneration &&
        actor === session?.user?.id && documentId === session?.documentId && generation === session?._authorizationGeneration &&
        doc === editor.state.doc && selection.eq(editor.state.selection) && !editor.view.composing && !this._mobileEditorMedia?.matches
    },
    bubbleHeadingCurrent() {
      if (!this._bubbleHeadingCurrent || this._bubbleHeadingCurrent()) return true
      this.closeBubbleHeadingMenu()
      return false
    },
    bubbleHeadingAllowed(level) {
      return this.$refs?.root?.dataset?.themePreset !== 'feishu' ||
        (this.featureEnabled('blockStyle') && (!level || this.featureEnabled('headings')) &&
          this.isBlockActionEnabled(level ? 'heading' + level : 'paragraph'))
    },
    bubbleStyleRange() {
      const { selection, doc } = this.editor.state
      if (!(selection instanceof TextSelection) || this.editor.view.composing) return null
      const { $from, $to } = selection
      if ($from.sameParent($to) && ['listItem', 'taskItem'].includes($from.node(-1)?.type.name)) {
        return { from: $from.before($from.depth - 1), to: $from.after($from.depth - 1) }
      }
      const range = $from.blockRange($to)
      if (!range || range.parent.type.name === 'columns') return null
      const node = doc.nodeAt(range.start)
      if (!node?.isTextblock) return null
      for (let i = range.startIndex; i < range.endIndex; i++) {
        if (!range.parent.child(i).isTextblock) return null
      }
      return { from: range.start, to: range.end }
    },
    bubbleStyleOptions() {
      const range = this.bubbleStyleRange()
      const items = this.visibleBlockTypeActions.filter(item => !/^heading/.test(item.id) && item.id !== 'paragraph')
      const block = range && this.editor.state.doc.nodeAt(range.from)
      // Code blocks only accept text. Converting a partial selection also converts its entire paragraph.
      let hasAtom = false
      if (range) this.editor.state.doc.nodesBetween(range.from, range.to, node => {
        if (node.isInline && !node.isText) hasAtom = true
        return !hasAtom
      })
      const pending = this._bubbleSyncPending?.some(request => request.session === this.session &&
        request.documentId === this.session?.documentId && request.blockId === block?.attrs.blockId)
      const sync = !pending && this.nativeScopeValid !== false && isCommandEnabled(this.larkDocConfig, 'source_synced', 'insert')
        && this.session?.can?.('canView') !== false && typeof this.onDocumentAction === 'function' && this.onDocumentAction.supportedActions?.includes('source_synced')
        && this.session?.documentId && this.session?.user?.id && block?.attrs.blockId && range.to === range.from + block.nodeSize
        && this.contentCopyAllowed() && this.isBlockActionEnabled('source_synced')
      return [...items.map(item => ({ ...item, disabled: !range || (item.id === 'codeBlock' && hasAtom), active: this.blockTypeActive(item.id, range) })),
        { id: 'source_synced', label: '同步块', icon: 'insert-synced', disabled: !sync }]
    },
    async bubbleStyleAction(id) {
      if (!this.bubbleVisible || !this.bubbleHeadingOpen || !this.bubbleHeadingCurrent() || !this.writable() || !this.featureEnabled('blockStyle') ||
        !this.bubbleStyleOptions().some(item => item.id === id && !item.disabled)) return false
      const range = this.bubbleStyleRange()
      this.closeBubbleHeadingMenu()
      if (id !== 'source_synced') return this.blockTypeAction(id, range)
      const { session, onDocumentAction, editor } = this
      const documentId = session.documentId, actorId = session.user.id
      const blockId = editor.state.doc.nodeAt(range.from).attrs.blockId
      const request = { session, documentId, blockId }
      const pending = this._bubbleSyncPending || (this._bubbleSyncPending = [])
      pending.push(request)
      try {
        if (await onDocumentAction(Object.freeze({ action: id, blockId, documentId, actorId })) === true) return true
      } catch { /* 只向当前宿主报告失败 */ } finally {
        pending.splice(pending.indexOf(request), 1)
        if (!editor.isDestroyed && this.bubbleHeadingOpen) this.refreshBubbleBar()
      }
      if (this.nativeScopeValid !== false && this.session === session && this.editor === editor && !editor.isDestroyed && this.onDocumentAction === onDocumentAction &&
        session.user?.id === actorId && session.documentId === documentId && this.writable()) this.showDocumentToast?.('同步块未创建，请在文档服务中核对。', 'info')
      return false
    },
    /** @param {number|null} level 标题级别（null = 正文），由 LarkDocHeadingMenu 的 choose 事件传入。 */
    bubbleHeadingAction(level) {
      if (!this.writable()) return
      const { state } = this.editor
      const target = Number.isInteger(level) ? level : null
      if (!this.bubbleHeadingAllowed(target)) return
      const targetType = target == null ? state.schema.nodes.paragraph : state.schema.nodes.heading
      if (!targetType) { this.closeBubbleHeadingMenu(); return }
      const { blocks, listItems } = this.bubbleHeadingTargets()
      if (blocks.length || listItems.length) this.editor.view.dispatch(closeHistory(state.tr))
      if (blocks.length) {
        const tr = this.editor.state.tr
        blocks.forEach((pos) => {
          const node = tr.doc.nodeAt(pos)
          if (!node || node.type !== targetType || (target != null && Number(node.attrs?.level) !== target)) {
            tr.setNodeMarkup(pos, targetType, { ...node.attrs, level: target == null ? null : target })
          }
        })
        if (tr.docChanged) this.editor.view.dispatch(tr)
      }
      // 列表项不能直接变标题（listItem 的内容约束是 paragraph + block），先从列表里提出来再改类型。
      // 倒序处理：每提一个位置都会变，靠 blockId 重新定位，不受前面的偏移影响。
      listItems.slice().reverse().forEach((item) => this.convertListItemToBlock(item, target))
      if (this.editor.state.doc !== state.doc) this.editor.view.dispatch(closeHistory(this.editor.state.tr))
      // 只收起下拉、不收起气泡条：选区还在，气泡条跟着选区走（mark 按钮那边才会收起）。
      this.closeBubbleHeadingMenu()
    },
    /** 按 blockId 找当前位置（列表项被提出去后位置会变）。 */
    blockPosById(blockId) {
      if (typeof blockId !== 'string' || !this.editor) return -1
      let found = -1
      this.editor.state.doc.descendants((node, pos) => {
        if (found !== -1) return false
        if (node.attrs && node.attrs.blockId === blockId) { found = pos; return false }
        return true
      })
      return found
    },
    /**
     * 选区里可改块类型的文本块。
     * - `blocks`：直接改类型的块位置（正文 / 标题）
     * - `listItems`：列表里的文本块，要「先提出列表再改类型」，附带是否有序（有序的序号要转成标题编号）
     * 引用 / 高亮块内部的文本块不参与（与飞书一致：气泡条标题下拉不改容器内的块）。
     */
    bubbleHeadingTargets() {
      const { state } = this.editor
      const { from, to } = state.selection
      const blocks = []
      const listItems = []
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isTextblock) return true
        if (node.type.name !== 'paragraph' && node.type.name !== 'heading') return false
        const $pos = state.doc.resolve(pos)
        const parent = $pos.parent
        if (parent?.type?.name === 'listItem' || parent?.type?.name === 'taskItem') {
          listItems.push({ blockId: node.attrs?.blockId, type: parent.type.name })
          return false
        }
        if (['blockquote', 'callout'].includes(parent?.type?.name)) return false
        blocks.push(pos)
        return false
      })
      return { blocks, listItems }
    },
    /**
     * 列表项 → 普通块：`liftListItem` 把它从列表里提出来（列表在前后各留一段），再改成标题 / 正文。
     * 有序列表的序号顺势落到标题编号上（飞书里「2.」变标题后仍是「2.」），
     * 后面那半段列表显式记住起点（index + 1），不至于因为被标题隔开又从 1. 数。
     */
    convertListItemToBlock(item, level) {
      if (!this.editor) return false
      const start = this.blockPosById(item.blockId)
      if (start < 0) return false
      const { doc, schema } = this.editor.state
      const $start = doc.resolve(start)
      if ($start.parent.type.name !== item.type || item.type === 'taskItem' && $start.parent.childCount !== 1) return false
      const type = level == null ? schema.nodes.paragraph : schema.nodes.heading
      if (!type) return false
      const numbers = orderedListNumbersAt(doc, $start.before())
      const listOrigin = level == null ? null : rememberHeadingListOrigin(doc.resolve($start.before()), numbers)
      return this.editor.chain().setTextSelection(start + 1).command(({ commands, tr }) => {
        if (!commands.liftListItem(item.type)) { tr.setMeta('preventDispatch', true); return false }
        const { $from } = tr.selection
        if ($from.parent.attrs.blockId !== item.blockId || $from.node(-1).type.name === item.type) {
          tr.setMeta('preventDispatch', true)
          return false
        }
        const pos = $from.before()
        tr.setNodeMarkup(pos, type, { ...$from.parent.attrs, level, listOrigin })
        preserveConvertedListNumbers(tr, pos, numbers)
        return true
      }).run()
    },
    /** 复制选中的纯文本（飞书气泡条最右侧的复制入口）。 */
    translationAllowed() {
      return this.larkDocConfig?.features?.translation !== false && this.contentCopyAllowed()
    },
    contentCopyAllowed() {
      return !!this.editor && !this.editor.isDestroyed && !this._isDestroyed && !this._isBeingDestroyed
        && !this.session?._destroyed
        && this.session?.can?.('canView') !== false && this.session?.can?.('canCopy') !== false
        && evaluateOutputPolicy(this.session?.getProvider?.('security')?.policy, 'copy').allowed
    },
    contentCopyContext() {
      const session = this.session
      return { owner: this, editor: this.editor, doc: this.editor.state.doc, session,
        provider: session?.getProvider?.('authorization'), principal: session?.user?.id,
        security: session?.getProvider?.('security'),
        identity: session?._privateIdentityGeneration, auth: session?._authorizationGeneration, documentId: session?.documentId }
    },
    bubbleCopy(cut = false) {
      if (!this.contentCopyAllowed()) return false
      if (cut && !this.writable()) return false
      const context = this.contentCopyContext()
      const selection = context.editor.state.selection, { from, to, empty } = selection
      if (empty) return false
      return import(/* webpackChunkName: "content-clipboard" */ '../../../utils/contentClipboard')
        .then(async module => {
          const copied = await module.copySelection(context, { from, to }, cut)
          if (copied && !cut && this._mobileEditorMedia?.matches && module.copyContextCurrent(context)
            && context.editor.state.selection.eq(selection)) {
            this.bubbleVisible = false; this.refreshBubbleBar()
          }
          return copied
        }).catch(() => false)
    },
    selectionTranslationCurrent(target) {
      const context = target?.context, session = this.session
      return !!context && this._selectionTranslation === target && !target.closed && this.translationAllowed() && this.featureEnabled('ai')
        && context.editor === this.editor && context.doc === this.editor.state.doc && context.session === session
        && context.provider === session?.getProvider?.('authorization') && context.security === session?.getProvider?.('security')
        && context.principal === session?.user?.id && context.identity === session?._privateIdentityGeneration
        && context.auth === session?._authorizationGeneration && context.documentId === session?.documentId
        && target.provider === this.aiProvider
        && target.network === JSON.stringify(this.larkDocConfig?.network || {})
    },
    closeSelectionTranslation() {
      const target = this._selectionTranslation
      this._selectionTranslation = null
      if (!target) return
      target.closed = true; target.request += 1
      try { target.stream?.cancel?.() } catch { /* 宿主取消失败也必须退休旧界面。 */ }
      target.offs?.forEach(off => { try { off() } catch { /* 继续清除其他订阅。 */ } }); target.ui?.destroy()
    },
    async openSelectionTranslation() {
      if (!this.translationAllowed() || !this.featureEnabled('ai') || this.editor.state.selection.empty || this.editor.state.selection.node) return false
      const context = this.contentCopyContext(), { from, to } = context.editor.state.selection
      const text = context.doc.textBetween(from, to, '\n')
      if (!text.trim()) return false
      this.closeSelectionTranslation()
      const target = { context, text, from, to, provider: this.aiProvider,
        language: (this._mobileEditorMedia?.matches && this._preferredTranslationLanguage) || 'en', request: 0, offs: [], closed: false,
        network: JSON.stringify(this.larkDocConfig?.network || {}) }
      this._selectionTranslation = target
      const check = () => { if (this._selectionTranslation === target && !this.selectionTranslationCurrent(target)) this.closeSelectionTranslation() }
      context.editor.on('transaction', check); context.editor.on('destroy', check)
      target.offs.push(() => context.editor.off('transaction', check), () => context.editor.off('destroy', check))
      for (const event of ['provider', 'provider-changed', 'identity', 'editor', 'connection', 'capabilities']) {
        const off = context.session?.on?.(event, check)
        if (typeof off === 'function') target.offs.push(off)
      }
      try {
        const module = await import(/* webpackChunkName: "dialogs" */ '../../../ui/dialogs')
        if (!this.selectionTranslationCurrent(target)) { check(); return false }
        target.ui = module.createSelectionTranslationDialog({ host: this.$refs.root, handlers: {
          onClose: () => { if (this._selectionTranslation === target) this.closeSelectionTranslation() },
          onLanguage: language => {
            if (!this.selectionTranslationCurrent(target)) { check(); return }
            target.language = language
            if (this._mobileEditorMedia?.matches) this._preferredTranslationLanguage = language
            this.runSelectionTranslation(target)
          },
          onCopy: () => this.copySelectionTranslationResult(target),
        } })
        this.bubbleVisible = false; this.refreshBubbleBar?.()
        this.runSelectionTranslation(target)
        return true
      } catch {
        if (this._selectionTranslation === target) this.closeSelectionTranslation()
        return false
      }
    },
    runSelectionTranslation(target) {
      if (!this.selectionTranslationCurrent(target)) {
        if (this._selectionTranslation === target) this.closeSelectionTranslation()
        return
      }
      const request = ++target.request
      try { target.stream?.cancel?.() } catch { /* 此请求已退休，继续新语种。 */ }
      target.stream = null; target.result = ''; target.completed = false
      const current = () => {
        if (target.request !== request || target.closed || this._selectionTranslation !== target) return false
        if (!this.selectionTranslationCurrent(target)) { this.closeSelectionTranslation(); return false }
        return true
      }
      const render = (message = '', busy = false) => target.ui.update({ source: target.text, result: target.result,
        language: target.language, message, busy })
      if (!target.provider || typeof target.provider.stream !== 'function') { render('未配置翻译服务，请联系文档管理员。'); return }
      if (target.provider.kind === 'endpoint' && !aiNetworkAllows(target.provider.endpoint || target.provider.baseURL,
        createNetworkPolicy(this.larkDocConfig?.network), this.$refs.root?.ownerDocument.defaultView?.location?.href)) {
        render('当前网络策略禁止访问翻译服务。'); return
      }
      render('翻译中…', true)
      let settled = false
      const valid = () => !settled && current()
      const callbacks = {
        onStart: () => { if (valid()) render('翻译中…', true) },
        onChunk: chunk => { if (valid()) { target.result += String(chunk || ''); render('翻译中…', true) } },
        onDone: () => { if (valid()) { settled = true; target.completed = !!target.result; render(target.result ? '' : '翻译服务未返回译文。') } },
        onCancelled: () => { if (valid()) { settled = true; target.result = ''; render('翻译已停止。') } },
        onError: () => { if (valid()) { settled = true; target.result = ''; render('翻译失败，请切换语种后重试。') } },
      }
      try {
        const handle = target.provider.stream({ action: 'translate', text: target.text, language: target.language,
          system: resolveSystemPrompt('translate', target.language), prompt: '请翻译以下内容，只输出译文。',
          range: { from: target.from, to: target.to, source: 'selection' },
          context: { text: target.text, from: target.from, to: target.to, source: 'selection' }, ...callbacks })
        const stream = typeof handle === 'function' ? { cancel: handle } : handle
        stream?.done?.catch?.(() => {})
        if (!current()) stream?.cancel?.()
        else target.stream = stream
      } catch { callbacks.onError() }
    },
    async copySelectionTranslationResult(target) {
      if (!this.selectionTranslationCurrent(target) || !target.completed || !target.result) return false
      const text = target.result, request = target.request
      const current = () => this.selectionTranslationCurrent(target) && request === target.request && text === target.result
      try {
        const module = await import(/* webpackChunkName: "content-clipboard" */ '../../../utils/contentClipboard')
        if (!current()) return false
        const copied = await module.copySelectionTranslation(target.context, text, current)
        if (current()) target.ui.update({ source: target.text, result: target.result, language: target.language,
          message: copied ? '已复制译文' : '无法访问剪贴板，请手动选择译文复制。' })
        return copied
      } catch { return false }
    },
  },
  beforeDestroy() { this.closeSelectionTranslation() },
}
