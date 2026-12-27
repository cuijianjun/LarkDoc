/**
 * 右下角帮助菜单接线：配置控制入口和项目，开合及160ms定时器仍由原生积木持有。
 * 快捷键使用内置抽屉，飞书档的功能更新在宿主未接管时使用采集确认的帮助文章。
 */
import { createNetworkPolicy } from '../../../core/policy/network'
import { createHelpFab } from '../../../ui/helpFab'
import { HELP_MENU_ITEMS } from '../../../ui/helpMenuItems'

const HELP_URL = 'https://www.feishu.cn/hc/zh-CN/categories-detail?category-id=6933474571605508097'
const UPDATE_URL = 'https://www.feishu.cn/hc/zh-CN/articles/360049067483-云文档功能更新日志'

export default {
  watch: {
    'larkDocConfig.help': { deep: true, handler() { this.refreshHelpFab() } },
    'larkDocConfig.features.shortcutHelp'(enabled) {
      if (!enabled) this.helpOpen = false
      this.refreshHelpFab()
    },
  },
  methods: {
    /** 挂载（由主组件 `mounted` 调用，不依赖编辑器实例）。 */
    mountHelpFab() {
      this.refreshHelpFab()
    },
    refreshHelpFab() {
      const config = this.larkDocConfig.help
      if (!config.enabled) { this.destroyHelpFab(); return }
      const items = config.items
        .filter(id => id !== 'shortcuts' || this.featureEnabled('shortcutHelp'))
        .map(id => HELP_MENU_ITEMS.find(item => item.id === id))
      if (!items.length) { this.destroyHelpFab(); return }
      const host = this.$refs.helpFabHost
      if (!host) return
      if (this._helpFabUi) { this._helpFabUi.update({ items }); return }
      this._helpFabUi = createHelpFab({
        host,
        items,
        handlers: { onRun: (item) => this.runHelpItem(item) },
      })
    },
    destroyHelpFab() {
      if (!this._helpFabUi) return
      this._helpFabUi.destroy()
      this._helpFabUi = null
    },
    runHelpItem(item) {
      if (item && item.id === 'shortcuts') this.toggleHelpOpen()
      const onAction = this.larkDocConfig.help.onAction
      const root = this.$refs.root
      const feishu = root?.dataset.themePreset === 'feishu'
      if (!item || (feishu && item.id === 'upload-log')) return
      if (typeof onAction !== 'function') {
        if (!feishu) return
        if (item.id === 'support') this.showDocumentToast?.('当前未接入在线客服，请联系文档管理员。', 'info')
        if (item.id === 'whats-new' || item.id === 'help-center') {
          const url = item.id === 'help-center' ? HELP_URL : UPDATE_URL
          if (!createNetworkPolicy(this.larkDocConfig.network).allows(url)) {
            this.showDocumentToast?.('当前网络策略禁止打开' + item.label + '。', 'info')
            return
          }
          root.ownerDocument.defaultView.open(url, '_blank', 'noopener,noreferrer')
        }
        return
      }
      const reportError = error => this.$emit('error', error)
      try {
        Promise.resolve(onAction({ id: item.id, label: item.label })).catch(reportError)
      } catch (error) { reportError(error) }
    },
  },
}
