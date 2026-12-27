/**
 * CalloutTools 原生渲染接线层（阶段 5-G）。业务仍在 calloutColorMixin，
 * 本层只把 Vue 状态推给 src/ui/calloutTools.js。
 */
import { EMOJI_GROUP_META } from '../../../core/emoji/identity'
import { createCalloutTools } from '../../../ui/calloutTools'
import { loadFeature, readFeature } from '../../../core/features/registry'

function calloutActions(host) {
  const root = host.$refs?.root, editor = host.editor
  if (root?.dataset?.themePreset !== 'feishu' || root.ownerDocument.defaultView.innerWidth <= 760) return null
  const { $from } = editor.state.selection
  let depth = $from.depth
  while (depth && $from.node(depth).type.name !== 'callout') depth--
  if (!depth) return null
  const node = $from.node(depth), from = $from.before(depth), range = { from, to: from + node.nodeSize }
  const session = host.session, handler = host.onDocumentAction
  const documentId = session?.documentId, actorId = session?.user?.id
  const identity = session?._privateIdentityGeneration, auth = session?._authorizationGeneration
  const current = () => !host._isDestroyed && !host._isBeingDestroyed && host.nativeScopeValid !== false &&
    host.editor === editor && !editor.isDestroyed && host.writable() && host.featureEnabled('callouts') &&
    host.session === session && session?.documentId === documentId && session?.user?.id === actorId &&
    session?._privateIdentityGeneration === identity && session?._authorizationGeneration === auth &&
    host.activeCalloutElement() === editor.view.nodeDOM(from) && editor.state.doc.nodeAt(from) === node &&
    root.dataset.themePreset === 'feishu' && root.ownerDocument.defaultView.innerWidth > 760 && host.shareCan('canView')
  const copy = () => host.contentCopyAllowed?.() && host.isBlockActionEnabled('copyLink')
  const reference = () => copy() && actorId && documentId && handler === host.onDocumentAction &&
    typeof handler === 'function' && Array.isArray(handler.supportedActions) && handler.supportedActions.includes('callout-reference')
  const comment = () => host.commentEntryAvailable && host.isBlockActionEnabled('comment') && node.textContent.trim()
  return {
    node,
    copy: copy() ? () => current() && copy() && host.copyBlockLink(range) : null,
    comment: comment() ? () => current() && comment() && host.openHoveredBlockComment(range) : null,
    reference: reference() ? async () => {
      if (!current() || !reference()) return
      try {
        if (await handler({ action: 'callout-reference', documentId, actorId, pos: from, blockId: node.attrs.blockId }) !== false) return
      } catch { /* 失败不重发 */ }
      if (current()) host.showDocumentToast('引用未完成', 'info')
    } : null,
  }
}

export default {
  watch: {
    calloutEmojiOpen() { this.refreshCalloutTools() },
    calloutEmojiQuery() { this.refreshCalloutTools() },
    calloutEmojiCategory() { this.refreshCalloutTools() },
    calloutEmojiRecent() { this.refreshCalloutTools() },
    calloutEmojiPlacement() { this.refreshCalloutTools() },
    calloutToolsPosition: { deep: true, handler() { this.refreshCalloutTools() } },
    effectiveReadonly() { this.refreshCalloutTools() },
    larkDocConfig() { this.refreshCalloutTools() },
    contentTheme() { this.refreshCalloutTools() },
  },
  methods: {
    mountCalloutTools() {
      if (this._calloutToolsUi) return
      const host = this.$refs.calloutToolsHost
      if (!host) return
      const root = this.$refs.root
      this._calloutEmojiClick = event => {
        const element = event.target
        if (!element.matches?.('.ProseMirror div[data-type="callout"]') || root.dataset.themePreset !== 'feishu' ||
            root.ownerDocument.defaultView.innerWidth <= 760 || !this.writable() || !this.featureEnabled('callouts')) return
        // 行首表情由 ::before 绘制，仅在图标范围内打开选择器。
        const rect = element.getBoundingClientRect(), style = getComputedStyle(element, '::before')
        const x = event.clientX - rect.left - element.clientLeft - parseFloat(style.left)
        const y = event.clientY - rect.top - element.clientTop - parseFloat(style.top)
        if (!(x >= 0 && x <= parseFloat(style.width) && y >= 0 && y <= parseFloat(style.height))) return
        if (this.activeCalloutElement() !== element) this.editor.commands.setTextSelection(this.editor.view.posAtDOM(element, 0) + 1)
        if (this.activeCalloutElement() === element) this.toggleCalloutEmoji()
      }
      root?.addEventListener('click', this._calloutEmojiClick)
      let ui
      const onReady = () => {
        if (!ui || this._calloutToolsUi !== ui || this._isDestroyed || this._isBeingDestroyed) return
        this.calloutPresentationRevision = (this.calloutPresentationRevision || 0) + 1
        this.refreshCalloutTools()
        this.prefetchCalloutEmoji(ui)
      }
      ui = this._calloutToolsUi = createCalloutTools({
        host,
        onReady,
        handlers: {
          onPalette: (target, event) => this.toggleColorPalette(target, event),
          onColor: (name, value) => this.setCalloutColor(name, value),
          onToggleEmoji: anchor => this.toggleCalloutEmoji(anchor),
          onClose: () => this.closeCalloutEmoji(true),
          onReset: () => this.resetCalloutStyle(),
          onDelete: () => this.deleteActiveCallout(),
          onQuery: (value) => this.setCalloutEmojiQuery(value),
          onCategory: (value) => this.setCalloutEmojiCategory(value),
          onRandom: () => this.setCalloutEmoji(this.pickRandomCalloutEmoji()),
          onEmoji: (value) => this.setCalloutEmoji(value),
        },
      }, { onError: () => { this.error = '界面暂时无法打开，请关闭后重试' }, isOpen: state => !!state.visible, onReady: () => this.updateCalloutTools() })
      this.refreshCalloutTools()
    },
    buildCalloutToolsState() {
      const visible = !!this.activeCalloutVisible && this.featureEnabled('callouts') && !this.effectiveReadonly
      if (!visible) return { visible: false, emojiOpen: false }
      return {
        visible: true,
        actions: calloutActions(this),
        style: this.calloutToolsStyle,
        color: this.calloutColor('color'),
        backgroundColor: this.calloutColor('backgroundColor'),
        borderColor: this.calloutColor('borderColor'),
        emojiOpen: this.calloutEmojiOpen,
        anchor: this._calloutEmojiAnchor,
        groups: EMOJI_GROUP_META,
        recentItems: this.calloutEmojiOpen && !this.calloutEmojiQuery
          ? (this.calloutEmojiRecent || []).map(name => this.filteredCalloutEmojiItems.find(item => item.value === name)).filter(Boolean)
          : [],
        placement: this.calloutEmojiPlacement,
        query: this.calloutEmojiQuery,
        category: this.calloutEmojiCategory,
        categories: this.calloutEmojiOpen ? this.calloutEmojiCategories : [],
        items: this.calloutEmojiOpen ? this.filteredCalloutEmojiItems : [],
      }
    },
    refreshCalloutTools() {
      if (!this._calloutToolsUi) return
      this._calloutToolsUi.update(this.buildCalloutToolsState())
    },
    /**
     * 高亮块表情表只随侧栏面板包（`ui.panels`）下发——它和评论/版本面板共用同一份
     * emoji 数据，放 A 包会让这 77 KB 在两个包里各打一遍。
     *
     * 代价是「点开表情选择器时数据可能还没到」，所以不等用户点：工具条一出现
     * （选中高亮块就会触发）就开始拉包，等手指挪到表情按钮上时早已就位。
     * 非 Element 宿主从 features/ui.js 拿全集，这里第一步就是 no-op。
     */
    prefetchCalloutEmoji(ui) {
      if (readFeature('ui.ready')?.createCalloutPresentation) return
      const alive = () => ui && this._calloutToolsUi === ui && !this._isDestroyed && !this._isBeingDestroyed
      loadFeature('ui.panels').then(() => {
        if (!alive()) return
        this.calloutPresentationRevision = (this.calloutPresentationRevision || 0) + 1
        this.refreshCalloutTools()
      }, () => { /* 包缺失时表情列表留空，工具条其余部分照常可用 */ })
    },
    destroyCalloutTools() {
      if (!this._calloutToolsUi) return
      this.$refs.root?.removeEventListener('click', this._calloutEmojiClick)
      this._calloutToolsUi.destroy()
      this._calloutToolsUi = null
    },
  },
}
