/**
 * CalloutTools 原生渲染接线层（阶段 5-G）。业务仍在 calloutColorMixin，
 * 本层只把 Vue 状态推给 src/ui/calloutTools.js。
 */
import { createLazyView } from '../../../ui/lazy'

export default {
  watch: {
    calloutEmojiOpen() { this.refreshCalloutTools() },
    calloutEmojiQuery() { this.refreshCalloutTools() },
    calloutEmojiRecent() { this.refreshCalloutTools() },
    calloutToolsPosition: { deep: true, handler() { this.refreshCalloutTools() } },
    effectiveReadonly() {
      if (this.effectiveReadonly) this.closeCalloutEmoji()
      this.refreshCalloutTools()
    },
    larkDocConfig() {
      if (!this.featureEnabled('callouts')) this.closeCalloutEmoji()
      this.refreshCalloutTools()
    },
    contentTheme() { this.refreshCalloutTools() },
  },
  methods: {
    mountCalloutTools() {
      if (this._calloutToolsUi) return
      const host = this.$refs.calloutToolsHost
      if (!host) return
      this._calloutToolsUi = createLazyView(() => import('../../../ui/calloutTools'), 'createCalloutTools', {
        host,
        handlers: {
          onPalette: (target, event) => this.toggleColorPalette(target, event),
          onColor: (name, value) => this.setCalloutColor(name, value),
          onToggleEmoji: (anchor) => {
            const icon = this.activeCalloutElement()?.querySelector(':scope > .lark-doc-callout-emoji-trigger')
            if (icon) this.toggleCalloutEmoji(anchor, icon.__ldCalloutPosition)
          },
          onClose: () => this.closeCalloutEmoji(true),
          onReset: () => this.resetCalloutStyle(),
          onDelete: () => this.deleteActiveCallout(),
          onQuery: (value) => this.setCalloutEmojiQuery(value),
          onRandom: () => this.setCalloutEmoji(this.pickRandomCalloutEmoji()),
          onEmoji: (value) => this.setCalloutEmoji(value),
        },
      }, { onError: () => { this.error = '界面暂时无法打开，请关闭后重试' }, isOpen: state => !!(state.visible || state.emojiOpen), onReady: () => this.updateCalloutTools() })
      this.refreshCalloutTools()
    },
    buildCalloutToolsState() {
      const enabled = this.featureEnabled('callouts') && !this.effectiveReadonly
      const visible = !!this.activeCalloutVisible && enabled
      const anchor = this.calloutEmojiTarget?.anchor
      const emojiOpen = !!(this.calloutEmojiOpen && anchor?.isConnected && enabled)
      if (!visible && !emojiOpen) return { visible: false, emojiOpen: false }
      return {
        visible,
        style: this.calloutToolsStyle,
        color: this.calloutColor('color'),
        backgroundColor: this.calloutColor('backgroundColor'),
        borderColor: this.calloutColor('borderColor'),
        emojiOpen,
        anchor,
        query: this.calloutEmojiQuery,
        categories: this.calloutEmojiCategories,
        recentItems: this.recentCalloutEmojiItems,
        items: this.filteredCalloutEmojiItems,
      }
    },
    refreshCalloutTools() {
      if (!this._calloutToolsUi) return
      this._calloutToolsUi.update(this.buildCalloutToolsState())
    },
    destroyCalloutTools() {
      if (!this._calloutToolsUi) return
      this._calloutToolsUi.destroy()
      this._calloutToolsUi = null
    },
  },
}
