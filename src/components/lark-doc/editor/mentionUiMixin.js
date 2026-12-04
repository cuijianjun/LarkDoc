import { createLazyView } from '../../../ui/lazy'

export default {
  watch: {
    mentionOpen() { this.refreshMentionPanel() },
    mentionKind() { this.refreshMentionPanel() },
    mentionItems: { deep: true, handler() { this.refreshMentionPanel() } },
    mentionActiveIndex() { this.refreshMentionPanel() },
    mentionNotify() { this.refreshMentionPanel() },
    mentionLoading() { this.refreshMentionPanel() },
    mentionStyle: { deep: true, handler() { this.refreshMentionPanel() } },
    larkDocConfig: { deep: true, handler() {
      if (this.mentionOpen && this.larkDocConfig.features.mention === false) this.closeMentionPanel()
      this.refreshMentionPanel()
    } },
  },
  methods: {
    mountMentionPanel() {
      const host = this.$refs.mentionHost
      if (!host) return
      this._mentionUi = createLazyView(() => import('../../../ui/mention'), 'createMentionPanel', { host, handlers: {
        onKind: (kind) => this.setMentionKind(kind),
        onActive: (index) => this.setMentionActive(index),
        onNotify: (value) => this.setMentionNotify(value),
        onChoose: (item) => this.chooseMention(item),
      } }, { onError: () => { this.error = '界面暂时无法打开，请关闭后重试' }, onReady: () => this.positionMentionPanel() })
      this.refreshMentionPanel()
    },
    buildMentionPanelState() {
      return { open: !!this.mentionOpen && !this.effectiveReadonly, tabs: this.mentionTabs, kind: this.mentionKind, items: this.mentionItems, activeIndex: this.mentionActiveIndex, notify: this.mentionNotify, loading: this.mentionLoading, emptyText: this.mentionEmptyText, style: this.mentionStyle, network: this.larkDocConfig?.network }
    },
    refreshMentionPanel() { if (this._mentionUi) this._mentionUi.update(this.buildMentionPanelState()) },
    destroyMentionPanel() { if (this._mentionUi) { this._mentionUi.destroy(); this._mentionUi = null } },
  },
}
