import { createLazyView } from '../../../ui/lazy'

export default {
  watch: {
    searchOpen() { this.refreshSearchPanel() },
    searchTab() { this.refreshSearchPanel() },
    searchQuery() { this.refreshSearchPanel() },
    replacement() { this.refreshSearchPanel() },
    searchMatches: { deep: true, handler() { this.refreshSearchPanel() } },
    searchIndex() { this.refreshSearchPanel() },
    searchPanelPos: { deep: true, handler() { this.refreshSearchPanel() } },
    effectiveReadonly() { this.refreshSearchPanel() },
  },
  methods: {
    mountSearchPanel() {
      const host = this.$refs.searchPanelHost
      if (!host) return
      this._searchUi = createLazyView(() => import('../../../ui/searchPanel'), 'createSearchPanel', {
        host,
        handlers: {
          onTab: (tab) => this.setSearchTab(tab),
          onQuery: (event) => { this.setSearchQuery(event.target.value); this.scheduleSearchUpdate() },
          onReplacement: (event) => this.setReplacement(event.target.value),
          onNext: (step) => this.nextMatch(step),
          onReplace: (all) => this.replace(all),
          onClose: () => {
            this.closeSearch()
            if (!this.versionPreviewPageId) this.editor.view.focus()
          },
          onPosition: (pos) => this.setSearchPanelPos(pos),
        },
      }, { onError: () => { this.error = '界面暂时无法打开，请关闭后重试' } })
      this.refreshSearchPanel()
    },
    buildSearchPanelState() {
      const total = this.searchMatches.length
      const blockedCount = this.searchTitleMatches.length
      const pos = this.searchPanelPos
      const style = {}
      if (pos) {
        style.left = `min(${pos.left}px, var(--ld-search-max-left, 100vw))`
        style.top = `${pos.top}px`
      }
      return {
        open: !!this.searchOpen && this.featureEnabled('search'),
        isReplace: this.searchTab === 'replace',
        height: this.searchTab === 'replace' ? 286 : 186,
        style,
        query: this.searchQuery,
        replacement: this.replacement,
        counterText: `${total ? this.searchIndex + 1 : 0} / ${total}`,
        readonly: this.effectiveReadonly || !!this.versionPreviewPageId,
        findOnly: !!this.versionPreviewPageId,
        hasMatches: !!total,
        blockedCount,
        allBlocked: total === blockedCount,
        currentBlocked: this.searchMatches[this.searchIndex]?.title === true,
      }
    },
    refreshSearchPanel() {
      if (this._searchUi) this._searchUi.update(this.buildSearchPanelState())
    },
    focusSearchPanel() {
      if (this._searchUi) this._searchUi.focus()
    },
    destroySearchPanel() {
      if (this._searchUi) { this._searchUi.destroy(); this._searchUi = null }
    },
  },
}
