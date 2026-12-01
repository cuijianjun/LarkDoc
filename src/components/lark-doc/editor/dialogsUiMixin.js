/**
 * dialogsUiMixin — 弹窗 / 抽屉 / 内嵌浮层原生化接线层（阶段 5 批次 4）。
 *
 * 与 `commandMenuUiMixin` / `bubbleMenuMixin` 同一套范式：DOM 由 `src/ui/dialogs.js`
 * （纯 DOM、零框架）创建，本 mixin 只做「把状态算成一份 state → 推给 UI」。
 * 公式由 core NodeView 处理；其余弹层的开合、校验和落块逻辑在 `toolbarMenusMixin` /
 * `tableToolsMixin` / `commandMenuMixin` 里。
 *
 * 三条必须守住的线：
 *
 * 1. **`open` 就是原 `v-if` 的那个条件**（`tablePicker` / `linkDialog` /
 *    `helpOpen` / `embedDialog`）。原模板里 `v-if` 为假时组件整棵销毁，原生层用
 *    「从宿主摘节点」对齐 —— 断言用 `querySelector` 找不到才是对的，只 `display:none`
 *    会让 `measureDialog()` 多量出一层。
 * 2. **「打开即聚焦」从 `$nextTick` + `querySelector` 改成同步 `focus()`**：原生层
 *    `update()` 里已经把节点插进文档，紧接着 `focus()` 就能生效，不再需要等一拍。
 *    表格选择器尤其依赖这条：聚焦首格会再触发一次 `preview(1, 1)`，稳态 **1 × 1**
 *    是「复位 3×3 → 渲染 → 聚焦首格」三步接力出来的，顺序不能动。
 * 3. **四个弹层共用一个宿主**（`ref="dialogHost"`）。它们各自 `position: fixed`
 *    （内嵌浮层的 `fixed` 由 `embedDialogPos` 给），父级是谁不影响定位，而样式全是
 *    `.lark-doc .lark-doc-dialog*` 后代选择器，多一层空 div 不丢样式。
 */
import { createLazyView } from '../../../ui/lazy'
import { appPreviewOf } from '../../../core/embed/app-preview'

export default {
  watch: {
    /**
     * 表格选择器：复位 → 渲染 → 聚焦首格。
     *
     * 复位必须在渲染前（否则会先画出上一次的 5×3），聚焦必须在渲染后（节点不在文档里
     * `focus()` 静默失败，稳态就卡在 3×3）。原 watch 里 `$nextTick` 的那一拍在这里
     * 由「原生渲染是同步的」替代。
     */
    tablePicker(value) {
      if (value) this.tablePickerHover = { rows: 3, cols: 3 }
      this.refreshDialogs()
      if (value) { this._dialogsUi?.table.focusTableGrid(); this.positionTablePicker() }
    },
    tablePickerHover: { deep: true, handler() { this.refreshDialogs() } },
    // 落点是 span 第二步：`positionTablePicker()` 量完写进这里，再推一次让面板拿到 inline style。
    tablePickerStyle: { deep: true, handler() { this.refreshDialogs() } },
    // 链接：插入 / 编辑两形态差两段（v-if），两个按钮的 disabled 也得跟着算。
    linkDialog(value) { this.refreshDialogs(); if (value) this._dialogsUi?.link.focusFirstField() },
    linkDialogAnchor: { deep: true, handler() { this.refreshDialogs() } },
    linkInsertMode() { this.refreshDialogs() },
    linkValue() { this.refreshDialogs() },
    linkText() { this.refreshDialogs() },
    // 快捷键抽屉：静态内容，只开关 + 关闭即聚焦关闭钮（`Esc` 之后焦点不丢）。
    helpOpen(value) { this.refreshDialogs(); if (value) this._dialogsUi?.help.focusClose() },
    // 内嵌浮层：标题/placeholder 由菜单项现查，拒绝态只改「确认」按钮底色。
    embedDialog(value) { this.refreshDialogs(); if (value) this._dialogsUi?.embed.focusInput() },
    embedValue() { this.refreshDialogs() },
    embedDialogRejected() { this.refreshDialogs() },
    embedDialogPos: { deep: true, handler() { this.refreshDialogs() } },
  },
  methods: {
    /** 挂载四个原生弹层（由主组件 `mounted` 调用，不依赖编辑器实例）。 */
    mountDialogs() {
      if (this._dialogsUi) return
      const host = this.$refs.dialogHost
      if (!host) return
      const handlers = this.dialogsHandlers()
      this._dialogsUi = {
        table: createLazyView(() => import('../../../ui/dialogs'), 'createTablePickerDialog', { host, handlers: handlers.table }, { onError: () => { this.error = '界面暂时无法打开，请关闭后重试' }, onReady: () => this.positionTablePicker() }),
        link: createLazyView(() => import('../../../ui/dialogs'), 'createLinkDialog', { host, handlers: handlers.link }, { onError: () => { this.error = '界面暂时无法打开，请关闭后重试' } }),
        help: createLazyView(() => import('../../../ui/dialogs'), 'createHelpDrawer', { host, handlers: handlers.help }, { onError: () => { this.error = '界面暂时无法打开，请关闭后重试' } }),
        embed: createLazyView(() => import('../../../ui/dialogs'), 'createEmbedDialog', { host, handlers: handlers.embed }, { onError: () => { this.error = '界面暂时无法打开，请关闭后重试' } }),
      }
      this.refreshDialogs()
    },
    openInlineEmojiDialog() {
      const editor = this.editor, host = this.$refs.dialogHost
      if (!editor || !host || !this.writable() || !this.featureEnabled('emoji')) return
      this.closeInlineEmojiDialog()
      const { doc, selection } = editor.state
      const request = {}
      this._inlineEmojiDialog = request
      const current = () => this._inlineEmojiDialog === request && this.editor === editor && !editor.isDestroyed
        && editor.state.doc === doc && this.writable() && this.featureEnabled('emoji')
      Promise.all([import('../../../ui/dialogs'), import('../../../core/emoji/catalog')]).then(([ui, catalog]) => {
        if (!current()) {
          if (this._inlineEmojiDialog === request) this.closeInlineEmojiDialog()
          return
        }
        request.destroy = ui.createInlineEmojiDialog({
          host, search: catalog.searchEmoji,
          onChoose: name => {
            if (current()) editor.chain().setTextSelection({ from: selection.from, to: selection.to }).setEmoji(name).run()
          },
          onClose: () => {
            if (this._inlineEmojiDialog !== request) return
            this._inlineEmojiDialog = null
            if (this.editor === editor && !editor.isDestroyed) editor.view.focus()
          },
        })
      }).catch(() => {
        if (this._inlineEmojiDialog !== request) return
        if (current()) { this.error = '表情面板无法打开，请重试'; editor.view.focus() }
        this.closeInlineEmojiDialog()
      })
    },
    closeInlineEmojiDialog() {
      const dialog = this._inlineEmojiDialog
      this._inlineEmojiDialog = null
      dialog?.destroy?.()
    },
    destroyDialogs() {
      this.closeInlineEmojiDialog()
      const ui = this._dialogsUi
      if (!ui) return
      Object.keys(ui).forEach((key) => ui[key].destroy())
      this._dialogsUi = null
    },

    /**
     * handler 全表（键名与 `src/ui/dialogs.js` 里的 `call('onXxx')` 一一对应）。
     *
     * 关闭一律走 `closeOverlay()` —— 与 SFC 的 `@click.self="ed.closeOverlay"` /
     * `@click="ed.closeOverlay"` 同一个入口（`closeOverlay` 的单行互斥链自己会算
     * 「这次该收哪一层」）。唯一例外是内嵌浮层：它刻意不在那条链里，
     * 关自己只认 `closeEmbedDialog()`。
     */
    dialogsHandlers() {
      return {
        table: {
          onPreview: (rows, cols) => this.previewTableSize(rows, cols),
          onInsert: (rows, cols) => this.insertTable(rows, cols),
          onHoverIn: () => this.cancelPopupHoverClose('tablePicker'),
          onHoverOut: () => this.scheduleTablePickerClose(),
          onClose: () => this.closeOverlay(),
        },
        link: {
          onTextInput: (value) => this.setLinkText(value),
          onValueInput: (value) => this.setLinkValue(value),
          onApply: () => this.applyLink(),
          onClose: () => { this.linkDialog = false; this.editor.view.focus() },
        },
        help: { onClose: () => this.closeOverlay() },
        embed: {
          onInput: (value) => this.setEmbedValue(value),
          onApply: () => this.applyEmbedDialog(),
          onHelp: (viewer) => this.openEmbedHelp(viewer),
          onClose: () => this.closeEmbedDialog(),
        },
      }
    },

    /** 一份 state 推平（原 `<table-picker-dialog :ed :math-dialog :link-dialog :help-dialog :embed-link-dialog>`）。 */
    buildDialogsState() {
      return {
        table: { open: !!this.tablePicker, rows: this.tablePickerHover.rows, cols: this.tablePickerHover.cols, style: this.tablePickerStyle },
        link: {
          open: !!this.linkDialog,
          insertMode: !!this.linkInsertMode,
          value: this.linkValue,
          text: this.linkText,
          selection: this.savedSelection,
          anchor: this.linkDialogAnchor,
        },
        help: { open: !!this.helpOpen },
        embed: {
          open: !!this.embedDialog,
          title: this.embedDialogTitle,
          placeholder: this.embedDialogPlaceholder,
          value: this.embedValue,
          rejected: !!this.embedDialogRejected,
          application: !!appPreviewOf(this.embedDialog),
          position: this.embedDialogPos,
        },
      }
    },

    refreshDialogs() {
      const ui = this._dialogsUi
      if (!ui) return
      const state = this.buildDialogsState()
      ui.table.update(state.table)
      ui.link.update(state.link)
      ui.help.update(state.help)
      ui.embed.update(state.embed)
    },
  },
}
