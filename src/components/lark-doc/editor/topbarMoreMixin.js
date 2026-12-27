import { evaluateOutputPolicy } from '../../../core/policy/output'
import { feishuDesktop, historyBlockedBySidebar, compactDesktop, dispatchWorkspaceImport, documentStatistics, supportsDocumentAction } from './documentMenuView'
import { readReferenceMoreModel, topbarMoreComputed } from './topbarMoreModel'
import { isNamedVersion } from '../../../core/versioning/types'
import { anchorPopoverStyle } from './popoverPosition'

export { TOPBAR_MORE_CAPABILITY, TOPBAR_MORE_WIDTH_TIP } from './constants'

const referenceMenu = host => host._mobileEditorMedia ? host._mobileEditorMedia.matches === true : typeof window !== 'undefined' && window.innerWidth <= 760

/**
 * 定位纯函数：一级菜单。
 *
 * 飞书实测 popover 在触发按钮下方 4px、右边缘与按钮右边缘基本对齐（§4.2 里 popover
 * x=1073..1248、more-btn x=1235），所以规则是「右对齐锚点右边缘 + 下方 4px」，
 * 放不下就翻到上方，左右再各夹 8px 视口边距。
 *
 * @param {{left:number,top:number,right:number,bottom:number}} anchor 触发按钮 rect
 * @param {{width:number,height:number}} size 菜单实测尺寸（宽度自适应，运行时给）
 * @param {{width:number,height:number}} viewport 视口尺寸
 * @returns {{left:number,top:number}} fixed 定位坐标（px）
 */
export function topbarMoreMenuStyle(anchor, size, viewport, belowGap) {
  return anchorPopoverStyle(anchor, size, viewport, { belowGap })
}

/** 窄屏命中区大于26px视觉图标；弹层跟视觉图标定位，给底部系统区域留白。 */
export function referenceTopbarMoreMenuStyle(anchor, size, viewport) {
  if (!anchor || !size) return { left: 0, top: 0 }
  const width = anchor.width || anchor.right - anchor.left, height = anchor.height || anchor.bottom - anchor.top
  const visualRight = anchor.right - Math.max(0, (width - 26) / 2)
  const visualBottom = anchor.bottom - Math.max(0, (height - 26) / 2)
  const left = Math.max(16, Math.min(visualRight - 4 - size.width, viewport.width - size.width - 16))
  const top = Math.max(8, Math.round(visualBottom + 4))
  return { left, top, maxHeight: Math.max(32, viewport.height - top - 27) }
}

/**
 * 定位纯函数：二级子面板。
 *
 * §4.2 ④-4「子面板贴边规律（补）」：主菜单右边缘 1247 = 子面板左边缘 1247 ⇒ **零间隙
 * 贴靠**，不是常见的 +4 偏移（内容区才从 +4 起）。右侧放不下时翻到父菜单左侧。
 *
 * `mode === 'left-start'` 是页宽浮层专用的口径（2026-11-23 Playwright 实测）：
 * 它**无条件**贴在父菜单左侧 —— 实测父菜单右缘 1175、视口 1440、浮层宽 242 明明放得下，
 * 飞书仍然翻到左边（popper 的 `data-popper-placement="left-start"`）。另外两处偏差：
 *
 *   ① 横向上浮层的右缘压住父菜单左缘 **1px**（实测浮层 x 759 / 父菜单 x 1000 / 宽 242），
 *      不是零间隙 —— 所以这里 `+1`；
 *   ② 纵向直接对齐被 hover 的那一行**顶边**（实测浮层 y 57 = 行 y 57），没有通用的 -2。
 *
 * @param {{left:number,top:number,right:number}} menu 一级菜单 rect
 * @param {{top:number,height:number}} item 被 hover 的一级项 rect
 * @param {{width:number,height:number}} size 子面板尺寸
 * @param {{width:number,height:number}} viewport 视口尺寸
 * @param {'right-start'|'left-start'} [mode] 贴靠方向（默认右侧优先、放不下才翻左）
 */
export function topbarMoreSubmenuStyle(menu, item, size, viewport, mode = 'right-start') {
  if (!menu || !size) return { left: 0, top: 0 }
  const width = size.width || 0
  const height = size.height || 0
  const right = menu.right || 0
  const limitRight = viewport && viewport.width ? viewport.width : Infinity
  const forceLeft = mode === 'left-start'
  const leftOfMenu = (menu.left || 0) - width + (forceLeft ? 1 : 0)
  const fitsLeft = leftOfMenu >= 8
  const fitsRight = right + width <= limitRight - 8
  const leanLeft = fitsLeft ? forceLeft || !fitsRight : !fitsRight && menu.left > limitRight - right
  const left = Math.min(Math.max(8, limitRight - width - 8), Math.max(8, leanLeft ? leftOfMenu : right))
  let top = item && typeof item.top === 'number' ? item.top - (forceLeft ? 0 : 2) : (menu.top || 0)
  const limit = (viewport && viewport.height ? viewport.height : Infinity) - height - 8
  if (top > limit) top = Math.max(8, limit)
  return { left, top: Math.max(8, top) }
}

/** 单项是否展示右侧箭头（submenu / route 且有 affordance）。 */
export function topbarMoreHasArrow(item) {
  return Boolean(item) && item.affordance === 'arrow'
}

export default {
  data() {
    return {
      topbarMoreOpen: false,
      topbarSavedVersions: [],
      topbarSavedVersionsStatus: '',
      /** 触发按钮的 rect（渲染后按实测尺寸定位时需要）。 */
      topbarMoreAnchor: null,
      /** 当前展开的子面板 id（'' = 无）。 */
      topbarMoreSubmenu: '',
      /** 一级菜单/子面板的 fixed 定位样式。 */
      topbarMoreStyle: { left: 0, top: 0 },
      topbarMoreSubmenuStyle: { left: 0, top: 0 },
      /** 「在段落前显示作者 / 设为离线可使用」两个 switch 的本地态。 */
      topbarMoreShowAuthor: false,
      topbarMoreOffline: false,
      topbarMoreMessage: '',
      topbarMoreBusy: false,
      /** 关注状态来自 Provider（非 Vue 响应式），成功后靠 revision 强制刷新开关。 */
      topbarMoreRevision: 0,
      docToast: '',
      /** 飞书消息条栈：连续操作各占一条，互不替换（真身截图两条上下并存）。 */
      docToasts: [],
    }
  },
  computed: {
    topbarNamedVersions() {
      const versions = this.topbarSavedVersions
      return this.versionOperationMatches(this._desktopSavedVersionsContext) ? versions : []
    },
    ...topbarMoreComputed,
  },
  watch: {
    topbarMoreMessage() { this.refreshTopBar?.() },
    topbarMoreBusy() { this.refreshTopBar?.() },
    session() { this.closeDocumentInformation(); this.retireSavedVersionsMenu() },
    'session.user.id'() { this.closeDocumentInformation(); this.retireSavedVersionsMenu() },
    versionProvider() { this.retireSavedVersionsMenu() },
  },
  beforeDestroy() {
    this.closeDocumentInformation(); this.retireSavedVersionsMenu()
    this._paragraphAuthors?.destroy()
    this._documentAppDialog?.destroy()
    this._mentionsDialog?.destroy()
    this._printOptionsDialog?.destroy?.(); this._printOptionsDialog = null
    if (this._docToastTimers) { this._docToastTimers.forEach(clearTimeout); this._docToastTimers = null }
  },
  methods: {
    /**
     * 飞书文档级消息条（关注/取消关注）：顶部居中、每条独立 3s 自收、连续操作上下堆叠。
     * 真身两条并存（见 specs/008 的 REA 截图），所以不再用单条替换。
     * `docToast` 保留为最后一条的影子，兼容旧调用方与测试。
     */
    showDocumentToast(text = '', tone = 'success') {
      if (!text) {
        if (this._docToastTimers) { this._docToastTimers.forEach(clearTimeout); this._docToastTimers = [] }
        this.docToasts = []; this.docToast = ''
        this.refreshTopBar?.()
        return
      }
      const timers = this._docToastTimers || (this._docToastTimers = [])
      if (!this._docToastSeq) this._docToastSeq = 0
      const id = ++this._docToastSeq
      this.docToasts = [...(this.docToasts || []), { id, text, tone }]
      this.docToast = text
      this.refreshTopBar?.()
      // 用闭包 id 精确摘除自己，避免并发时误删别的消息条。
      const timer = setTimeout(() => {
        const at = timers.indexOf(timer)
        if (at >= 0) timers.splice(at, 1)
        this.docToasts = (this.docToasts || []).filter(item => item.id !== id)
        this.docToast = this.docToasts.length ? this.docToasts[this.docToasts.length - 1].text : ''
        this.refreshTopBar?.()
      }, 3000)
      timers.push(timer)
    },
    retireSavedVersionsMenu() {
      this._savedVersionsMenuRead = null
      this._desktopSavedVersionsContext = null
      this.topbarSavedVersions = []
      this.topbarSavedVersionsStatus = ''
      if (['saved-versions', 'view-versions'].includes(this.topbarMoreSubmenu)) this.topbarMoreSubmenu = ''
    },
    async refreshDesktopSavedVersionsMenu() {
      const epoch = this._referenceMoreEpoch
      const context = { session: this.session, provider: this.versionProvider, editor: this.editor,
        documentId: this.documentId, scope: this.versionOperationScope() }
      if (typeof context.provider?.list !== 'function' || !this.versionOperationMatches(context)) return
      this.topbarSavedVersionsStatus = '正在加载已存版本…'
      let versions
      try { versions = await context.provider.list({ documentId: context.session?.documentId }) } catch (_) { versions = null }
      if (epoch !== this._referenceMoreEpoch || !this.topbarMoreOpen || this._isBeingDestroyed || !this.versionOperationMatches(context)) return
      this._desktopSavedVersionsContext = context
      this.topbarSavedVersionsStatus = Array.isArray(versions) ? '' : '已存版本加载失败，请关闭后重试'
      this.topbarSavedVersions = Array.isArray(versions) ? versions
        .filter(item => isNamedVersion(item) && typeof item.id === 'string' && item.id.trim())
        .map(({ id, label }) => ({ id, label })) : []
      this.refreshTopBar?.()
      this.$nextTick(() => {
        this.measureTopbarMore()
        this.measureTopbarMoreSubmenu()
      })
    },
    async loadSavedVersionsMenu() {
      const ticket = this._savedVersionsMenuRead = {}, epoch = this._referenceMoreEpoch
      const context = { session: this.session, provider: this.versionProvider, editor: this.editor,
        documentId: this.documentId, scope: this.versionOperationScope() }
      const current = () => this._savedVersionsMenuRead === ticket && epoch === this._referenceMoreEpoch
        && this.topbarMoreOpen && this.topbarMoreSubmenu === 'saved-versions' && !this._isBeingDestroyed
        && this.versionOperationMatches(context) && this.shareCan('canView')
      if (!current()) return false
      await this.loadVersions(this.compactHeader ? 'saved' : undefined)
      if (!current()) return false
      this.refreshTopBar?.()
      this.$nextTick(() => { if (current()) this.measureTopbarMoreSubmenu() })
      return true
    },
    closeDocumentInformation() {
      this._documentInformationTicket = null
      this._documentInformationOff?.splice(0).forEach(off => off?.())
      const panel = this._documentInformationPanel; this._documentInformationPanel = null
      panel?.destroy()
    },
    async openDocumentInformation(view = 'information', actionCurrent = () => true) {
      this.closeDocumentInformation()
      const ticket = this._documentInformationTicket = {}
      const session = this.session, editor = this.editor, provider = session?.getProvider?.('authorization'),
        principal = session?.user?.id, identity = session?._privateIdentityGeneration, auth = session?._authorizationGeneration,
        documentId = session?.documentId
      const current = () => this._documentInformationTicket === ticket && !this._isDestroyed && !this._isBeingDestroyed
        && session === this.session && !session?._destroyed && editor === this.editor && !editor?.isDestroyed && documentId === session?.documentId && principal === session?.user?.id
        && identity === session?._privateIdentityGeneration && auth === session?._authorizationGeneration
        && provider === session?.getProvider?.('authorization') && (!session?.can || session.can('canView'))
      const { createDocumentInformationPanel } = await import('../../../ui/documentInformation')
      if (!current() || !actionCurrent()) return false
      if (typeof session?.on === 'function') this._documentInformationOff = ['capabilities', 'identity', 'provider-changed', 'comments-reset'].map(name => session.on(name, () => this.closeDocumentInformation()))
      this._documentInformationPanel = createDocumentInformationPanel({ host: this.$el, initialView: view, current,
        statistics: documentStatistics(this), returnFocus: this._topbarMoreTrigger || this.$el?.querySelector('.lark-doc-more-btn'),
        read: typeof provider?.documentInformation === 'function'
          ? input => provider.documentInformation(provider.documentInformationPanel === true ? 'readPanel' : 'read', input) : undefined,
        privacyPort: provider?.documentInformationPanel === true && typeof provider.documentInformation === 'function'
          ? (method, input) => { if (current()) return provider.documentInformation(method, input) } : undefined,
        onClose: () => { this._documentInformationTicket = null; this._documentInformationPanel = null; this._documentInformationOff?.splice(0).forEach(off => off?.()) },
      })
      if (!this._documentInformationPanel) this.closeDocumentInformation()
      return Boolean(this._documentInformationPanel)
    },
    /** 顶栏「更多」按钮点击：同一按钮二次点击收起（与分享 popover 同口径）。 */
    toggleTopbarMore(event) {
      if (this.topbarMoreOpen) {
        this.closeTopbarMore()
        return
      }
      const trigger = event?.currentTarget
      const rect = trigger?.getBoundingClientRect?.()
      if (!rect) return
      this._topbarMoreTrigger = trigger
      this.topbarMoreAnchor = rect
      // 首次计算可能早于主题挂载，打开时重读当前主题和宿主状态。
      this.topbarMoreRevision += 1
      this.topbarMoreOpen = true
      this._referenceMoreEpoch = (this._referenceMoreEpoch || 0) + 1
      this.topbarMoreMessage = ''
      this.topbarMoreSubmenu = ''
      this.$nextTick(this.measureTopbarMore)
      if (!this.versionPreviewPageId && (compactDesktop(this) ||
        (feishuDesktop(this) && this.shareCan('canView') && this.shareCan('canRestoreVersion')))) {
        this._desktopSavedVersionsContext = null
        this.topbarSavedVersions = []
        void this.refreshDesktopSavedVersionsMenu()
      }
    },
    closeTopbarMore() {
      this._referenceMoreEpoch = (this._referenceMoreEpoch || 0) + 1
      this.topbarMoreOpen = false
      this.closeTopbarMoreSubmenu()
    },
    closeTopbarMoreSubmenu() {
      this._savedVersionsMenuRead = null
      this.topbarMoreSubmenu = ''
    },
    /** 打开后按实测尺寸定位（宽度自适应 ⇒ 必须先渲染再量）。 */
    measureTopbarMore() {
      const menu = this.$refs && this.$refs.topbarMoreMenu
      if (!menu || !this.topbarMoreOpen) return
      const rect = menu.getBoundingClientRect()
      const list = menu.querySelector('.lark-doc-topbar-more-list')
      const css = getComputedStyle(menu)
      const paddingAndBorder = side => (parseFloat(css[`padding${side}`]) || 0) + (parseFloat(css[`border${side}Width`]) || 0)
      const offset = list ? list.getBoundingClientRect().top - rect.top : 0
      const inset = Math.max(paddingAndBorder('Top'), Number.isFinite(offset) ? offset : 0) + paddingAndBorder('Bottom')
      const size = { width: rect.width, height: Math.max(rect.height, (list?.scrollHeight || 0) + inset) }
      const viewport = {
        width: window.innerWidth,
        height: window.innerHeight,
      }
      const mobile = referenceMenu(this)
      const compact = !mobile && menu.classList.contains('is-compact-document-menu')
      const heightLimit = compact ? Math.max(0, viewport.height - 80) : Infinity
      size.height = Math.min(size.height, heightLimit)
      const liveAnchor = this._topbarMoreTrigger?.getBoundingClientRect()
      const anchor = liveAnchor?.width > 0 ? liveAnchor : this.topbarMoreAnchor
      const position = mobile
        ? referenceTopbarMoreMenuStyle(anchor, size, viewport)
        : topbarMoreMenuStyle(anchor, size, viewport, compact && !this.versionPreviewPageId ? 8 : undefined)
      if (compact && position.maxHeight !== undefined) position.maxHeight = Math.min(position.maxHeight, heightLimit)
      if (list) {
        list.style.boxSizing = 'border-box'
        list.style.padding = mobile ? '2px 0' : ''
        list.style.maxHeight = `${Math.min(mobile || compact ? Infinity : 760, Math.max(0, position.maxHeight - inset))}px`
        if (compact) {
          // 安装新的限高后，滚动槽可能出现或消失，重新按实际宽度贴齐入口。
          const width = menu.getBoundingClientRect().width
          if (width !== size.width) position.left = topbarMoreMenuStyle(anchor, { ...size, width }, viewport).left
        }
      }
      this.topbarMoreStyle = position
    },
    /** 一级项：submenu 展开子面板，其余立即执行。 */
    onTopbarMoreItem(item, event) {
      if (!this.versionPreviewPageId && (referenceMenu(this) || this.compactHeader)) {
        if (!this.topbarMoreOpen || this.topbarMoreBusy) return
        const current = readReferenceMoreModel()?.referenceDocumentMenuItems(this).find(entry => entry.id === item?.id)
        if (!current || !current.enabled) return
        if (item.preferenceIntent || current.preferenceIntent) {
          return current.preferenceIntent && this.runReferenceMoreAction(current.id, item.preferenceIntent, event)
        }
        if (!this.compactHeader && current.id === 'download' && window.matchMedia?.('(max-width:760px) and (pointer:coarse)').matches) {
          this.closeTopbarMore(); this.openExportFormatPicker(); return
        }
        if (current.id === 'translate' && event?.type === 'click' && !event.target?.closest?.('.lark-doc-topbar-more-item-arrow')) {
          return this.runReferenceMoreAction('translate', 'en', event)
        }
        if (current.kind === 'submenu') {
          const keepWidthOpen = current.id === 'width' && compactDesktop(this) && event?.pointerType === 'mouse'
          this.topbarMoreSubmenu = this.topbarMoreSubmenu === current.id && !keepWidthOpen ? '' : current.id
          this.$nextTick(() => {
            this.measureTopbarMoreSubmenu()
            if (this.compactHeader && event?.detail === 0 && this.topbarMoreSubmenu === current.id) {
              const submenu = this.$refs.topbarMoreSubmenu
              const selected = current.id === 'width' && submenu?.querySelector('button[aria-checked="true"]:not(:disabled)')
              ;(selected || submenu?.querySelector('button:not(:disabled)'))?.focus()
            }
          })
          if (this.topbarMoreSubmenu === 'saved-versions' && !compactDesktop(this)) return this.loadSavedVersionsMenu()
          this._savedVersionsMenuRead = null
          return
        }
        return this.runReferenceMoreAction(current.id, undefined, event)
      }
      if (!item || item.enabled === false) return
      if (item.preferenceIntent) return !this.versionPreviewPageId && this.runReferenceMoreAction(item.id, item.preferenceIntent, event)
      // 预览态的一级开关「在段落前显示作者」（编辑态它藏在「更多」子面板里）：
      // 只翻本地态 + 抛事件给宿主，菜单不关 —— 与 `onTopbarMoreSubmenuItem` 同口径。
      if (item.kind === 'switch' && item.id === 'show-author') {
        if (this.versionPreviewPageId) return this.toggleVersionParagraphAuthors()
        this.topbarMoreShowAuthor = !this.topbarMoreShowAuthor
        this.$emit('topbar-more', { action: item.action, on: this.topbarMoreShowAuthor })
        return
      }
      // 关注文档更新：原地翻开关并写 documentBusiness，菜单不关（飞书同款）。
      if (item.kind === 'switch') return this.runReferenceMoreAction(item.id, undefined, event)
      if (item.kind === 'submenu') {
        this.topbarMoreSubmenu = this.topbarMoreSubmenu === item.id ? '' : item.id
        this.$nextTick(this.measureTopbarMoreSubmenu)
        return
      }
      this.runTopbarMoreAction(item.action, item)
    },
    /** hover 一级项时切换子面板（§4.2 ④-3：hover ≥2000ms 才展开，这里简化为即展）。 */
    hoverTopbarMoreItem(item) {
      if (!this.versionPreviewPageId && (referenceMenu(this) || this.compactHeader)) return
      if (!item || item.kind !== 'submenu' || item.enabled === false) return
      if (this.topbarMoreSubmenu === item.id) return
      this.topbarMoreSubmenu = item.id
      this.$nextTick(this.measureTopbarMoreSubmenu)
    },
    measureTopbarMoreSubmenu() {
      const menu = this.$refs && this.$refs.topbarMoreMenu
      const sub = this.$refs && this.$refs.topbarMoreSubmenu
      if (!menu || !sub || !this.topbarMoreSubmenu) return
      // 用 data 属性而不是 ref 数组： items 与 divider 混排在同一层，
      // ref-in-v-for 的下标会把分隔线也算进去，导致面板对齐到错误的行。
      const anchor = menu.querySelector(`[data-topbar-more-id="${this.topbarMoreSubmenu}"]`)
      const itemRect = anchor ? anchor.getBoundingClientRect() : menu.getBoundingClientRect()
      const listRect = anchor?.parentElement?.getBoundingClientRect()
      if (listRect?.height && (itemRect.bottom <= listRect.top || itemRect.top >= listRect.bottom)) return this.closeTopbarMoreSubmenu()
      const menuRect = menu.getBoundingClientRect(), subRect = sub.getBoundingClientRect()
      const savedFitsLeft = sub.classList.contains('is-saved-versions-menu') && menuRect.left >= subRect.width + 8
      const mode = this.topbarMoreSubmenu === 'width' || savedFitsLeft ? 'left-start' : 'right-start'
      this.topbarMoreSubmenuStyle = topbarMoreSubmenuStyle(menuRect, itemRect, subRect, {
        width: window.innerWidth,
        height: window.innerHeight,
      }, mode)
    },
    /** 子面板项点击。switch 项只翻本地态，不关菜单（与飞书 Switch 行为一致）。 */
    onTopbarMoreSubmenuItem(entry, event) {
      const permissions = this.topbarMoreSubmenu === 'doc-permission' && feishuDesktop(this)
      if (entry?.transferCurrent && !entry.transferCurrent()) return false
      if (!this.versionPreviewPageId && (referenceMenu(this) || this.compactHeader || permissions)) {
        if (!this.topbarMoreOpen || !this.topbarMoreSubmenu || this.topbarMoreBusy) return
        const current = readReferenceMoreModel()?.referenceDocumentMenuChildren(this, permissions ? 'permissions' : this.topbarMoreSubmenu)
          .find(item => item.id === entry?.id && item.value === entry?.value)
        if (!current || current.enabled === false || current.disabled) return
        if (current.transferCurrent && !entry.transferCurrent) return false
        // The native file chooser must run inside the trusted click, even when actions are cold.
        if (current.action === 'document:import' && this.shareCan('canView')) return dispatchWorkspaceImport(this, current.value)
        return this.runReferenceMoreAction(current.action.slice('document:'.length), current.value, event)
      }
      if (!entry || entry.enabled === false || entry.disabled) return
      if (entry.id === 'saved-versions' || entry.id === 'version-trash') {
        const context = this._desktopSavedVersionsContext
        if (!feishuDesktop(this) || !this.topbarMoreOpen || this.topbarMoreSubmenu !== 'view-versions' ||
            !this.versionOperationMatches(context) || !this.shareCan('canRestoreVersion')) return false
        if (entry.id === 'version-trash') {
          if (!this.versionCanManageTrash) return false
          this.closeTopbarMore()
          const opening = this.openVersionPanel({ kind: 'saved' })
          const load = this._versionLoadToken
          return opening.then(() => load === this._versionLoadToken && this.versionPanelKind === 'saved' &&
            this.versionPanelOpen && this.versionOperationMatches(context) && this.versionCanManageTrash && this.openVersionTrash())
        }
        if (!this.topbarNamedVersions.some(version => version.id === entry.value)) return false
        this.closeTopbarMore()
        return this.enterVersionPreview(entry.value)
      }
      if (this.topbarMoreSubmenu === 'theme') {
        const session = this.session, editor = this.editor, principal = session?.user?.id
        const current = () => !this._isDestroyed && !this._isBeingDestroyed && this.session === session &&
          this.editor === editor && !editor?.isDestroyed && session?.user?.id === principal && this.shareCan('canView')
        this.closeTopbarMore()
        return import('./documentMenuActions').then(({ runDocumentMenuAction }) =>
          current() && runDocumentMenuAction(this, 'theme', entry.value, event, current)).catch(() => false)
      }
      if (!this.versionPreviewPageId && this.$refs?.root?.dataset?.themePreset === 'feishu') {
        if (entry.action === 'more.add-app') return this.runReferenceMoreAction('applications')
        if (entry.action === 'more.show-author') return this.runReferenceMoreAction('authors')
        if (feishuDesktop(this) && (entry.id === 'offline' || entry.id === 'report')) return this.runReferenceMoreAction(entry.id)
      }
      if (entry.kind === 'switch') {
        if (entry.id === 'references' || entry.action === 'more.references') {
          const session = this.session, editor = this.editor, principal = session?.user?.id
          const current = () => !this._isDestroyed && !this._isBeingDestroyed && this.session === session &&
            this.editor === editor && !editor?.isDestroyed && session?.user?.id === principal && this.shareCan('canView')
          return import('./documentMenuActions').then(({ runReferenceVisibilityToggle }) =>
            current() && runReferenceVisibilityToggle(this, current)).catch(() => false)
        }
        if (entry.id === 'show-author') this.topbarMoreShowAuthor = !this.topbarMoreShowAuthor
        if (entry.id === 'offline') this.topbarMoreOffline = !this.topbarMoreOffline
        this.$emit('topbar-more', { action: entry.action, on: entry.id === 'show-author' ? this.topbarMoreShowAuthor : this.topbarMoreOffline })
        return
      }
      this.runTopbarMoreAction(entry.action, entry)
    },
    async runReferenceMoreAction(id, value, event, fromTitle = false) {
      if (this.topbarMoreBusy) return false
      if (!fromTitle) this.topbarMoreMessage = ''
      const desktopTransfer = id === 'transfer-ownership' && feishuDesktop(this)
      const location = id === 'shortcut' || id === 'move' || id === 'duplicate'
      const preference = id === 'pin' || id === 'favorite' || id === 'template'
      const opener = location ? this._topbarMoreTrigger : null
      const ticket = {}, epoch = this._referenceMoreEpoch
      this._referenceMoreTicket = ticket; this.topbarMoreBusy = true
      const session = this.session, editor = this.editor, handler = this.onDocumentAction,
        principal = session?.user?.id, identity = session?._privateIdentityGeneration, auth = session?._authorizationGeneration,
        documentId = session?.documentId, business = session?.getProvider?.('documentBusiness'), followedBefore = business?.getState?.()?.followed
      const actionEvent = event && { currentTarget: event.currentTarget, detail: event.detail, target: event.target, type: event.type }
      const referenceProvider = id === 'references' && session?.getProvider?.('referencePanel')
      const scopeCurrent = () => (!fromTitle || this.nativeScopeValid !== false && !this.versionPreviewPageId)
        && (id !== 'references' || referenceProvider === session?.getProvider?.('referencePanel'))
        && !this._isDestroyed && !this._isBeingDestroyed && session === this.session && editor === this.editor
        && handler === this.onDocumentAction && principal === session?.user?.id && identity === session?._privateIdentityGeneration
        && auth === session?._authorizationGeneration && this.shareCan('canView') && documentId === session?.documentId
        && (!desktopTransfer || feishuDesktop(this) && this.nativeScopeValid !== false &&
          business === session?.getProvider?.('documentBusiness'))
      const current = () => this._referenceMoreTicket === ticket && (fromTitle || epoch === this._referenceMoreEpoch) && scopeCurrent()
      try {
        const { runReferenceDocumentMenuAction } = await import('./documentMenuActions')
        if (!current()) return false
        if (id === 'references') {
          // 确认框接管后按文档防重，旧回执不能占用新文档的菜单。
          this._referenceMoreTicket = null
          this.topbarMoreBusy = false
          this.closeTopbarMore()
          return await runReferenceDocumentMenuAction(this, id, value, actionEvent, scopeCurrent)
        }
        const done = await runReferenceDocumentMenuAction(this, id, value, actionEvent, current)
        if (current() && !fromTitle) {
          if (location) {
            const active = opener?.ownerDocument.activeElement
            const restore = active === opener?.ownerDocument.body || this.$refs.topbarMoreMenu?.contains(active)
            this.closeTopbarMore()
            if (restore && opener?.isConnected) opener.focus({ preventScroll: true })
          } else if (done) {
            if (['follow', 'authors', 'offline', 'template'].includes(id)) {
              this.topbarMoreRevision += 1
              this.refreshTopBar?.()
              const followed = business?.getState?.()?.followed
              if (id === 'follow' && typeof followedBefore === 'boolean' && typeof followed === 'boolean' && followedBefore !== followed) {
                this.showDocumentToast(followed ? '已关注，你将会收到该文档的内容更新提醒' : '已取消关注，你将不再收到该文档的内容更新提醒。')
              }
            } else {
              this.closeTopbarMore()
              if ((id === 'width' || preference) && event?.detail === 0) this._topbarMoreTrigger?.focus({ preventScroll: true })
            }
          } else this.topbarMoreMessage = preference && business?.getPending?.()?.[0]?.kind === id
            ? '结果待确认，请查询上次操作。' : '操作未完成，请在文档服务中核对。'
        }
        return done
      } catch {
        if (current()) {
          if (fromTitle) this.showDocumentToast('置顶操作未完成，请重试。', 'info')
          else this.topbarMoreMessage = '操作未完成，请在文档服务中核对。'
        }
        return false
      }
      finally { if (this._referenceMoreTicket === ticket) { this._referenceMoreTicket = null; this.topbarMoreBusy = false } }
    },
    /**
     * action 分发。
     *
     * 只有 `真正接了线` 的能力在这里落地；其余一律 `topbar-more` 事件抛给宿主
     * （§4.2 ④-2 复刻口径：无数据时允许静默失败 —— 抛事件而不是弹一个空对话框）。
     * 这样「哪些是编辑器内核真的做了的」在这一个 switch 里可以一眼数清。
     */
    runTopbarMoreAction(action, payload) {
      switch (action) {
        case 'slides':
          this.closeTopbarMore()
          this.toggleSlides()
          return
        case 'find':
          this.closeTopbarMore()
          this.openSearch(this.versionPreviewPageId ? 'find' : 'replace')
          return
        case 'width.standard':
        case 'width.wide':
        case 'width.full':
          this.setWidthMode(action.slice('width.'.length))
          this.closeTopbarMore()
          return
        case 'export.word':
        case 'export.pdf':
        case 'export.markdown':
          this.closeTopbarMore()
          this.openExportDialog(action.slice('export.'.length))
          return
        case 'duplicate':
          if (this.shareCan && !this.shareCan('canCopy')) return
          this.closeTopbarMore()
          this.$emit('duplicate-document', {
            title: this.localTitle || this.title || '未命名文档',
            document: this.editor && typeof this.editor.getJSON === 'function' ? this.editor.getJSON() : null,
          })
          return
        case 'history-comments':
          if (historyBlockedBySidebar(this) || this.commentCanViewHistory?.() !== true) return false
          this.closeTopbarMore()
          this.openCommentHistory({ currentTarget: this._topbarMoreTrigger })
          return
        case 'version.open':
          this.closeTopbarMore()
          this.openVersionPanel()
          return
        case 'save-version':
          this.closeTopbarMore()
          this.openSaveVersion(this._topbarMoreTrigger)
          return
        // 预览态独有：改的是**这条版本**的名字，不是文档名（编辑态 23 项里没有它）。
        case 'rename':
          this.closeTopbarMore()
          {
            const id = this.versionPreviewPageId
            return this.openRenameVersion(id, this._topbarMoreTrigger, () => this.versionPreviewPageId === id && this.versionPageCanRename)
          }
        case 'delete':
          if (this.versionPreviewPageId) {
            this.closeTopbarMore()
            return this.deletePreviewVersion()
          }
          break
        case 'translate':
          if (!this.translationAllowed()) return false
          if (this.versionPreviewPageId) {
            this.closeTopbarMore()
            return this.translateSavedVersion()
          }
          this.closeTopbarMore()
          return this.openTranslationMode?.(payload?.type || payload?.value || 'en')
        case 'doc-info':
          if (feishuDesktop(this)) return this.runReferenceMoreAction('information')
          break
        case 'mentioned':
          if (this.$refs?.root?.dataset?.themePreset === 'feishu') return this.runReferenceMoreAction('mentions')
          break
        case 'widgets':
          this.closeTopbarMore()
          this.runDocumentWidget(payload && payload.value)
          return
        case 'permission.manage':
          this.closeTopbarMore()
          this.openCollaboratorManage?.()
          return
        case 'permission.settings':
          this.closeTopbarMore()
          this.openPermissionDialog()
          return
        case 'print':
          this.closeTopbarMore()
          this.printDocument()
          return
        case 'history':
          if (this.session?.can?.('canEdit') === false) return false
          if (this.larkDocConfig?.features?.versionHistory && this.versionProvider && this.shareCan('canView')) {
            this.closeTopbarMore()
            return this.openVersionPanel()
          }
          // Falls through to the host-owned action when no local history is configured.
        default:
          break
      }
      this.$emit('topbar-more', { action, item: payload || null })
      this.closeTopbarMore()
    },
    canTranslateVersion() {
      return this.versionPageReady && this.translationAllowed() && supportsDocumentAction(this, 'translate-version')
    },
    async translateSavedVersion() {
      if (!this.canTranslateVersion()) return false
      const versionId = this.versionPreviewPageId, editor = this._versionPageEditor, handler = this.onDocumentAction, session = this.session
      const scope = this.versionOperationScope()
      const isCurrent = () => this.versionPreviewPageId === versionId && this._versionPageEditor === editor && !editor?.isDestroyed &&
        this.session === session && this.onDocumentAction === handler && this.versionOperationScope() === scope && this.canTranslateVersion()
      try {
        const dialog = await handler(Object.freeze({ action: 'translate-version', editor, type: 'en', versionId, isCurrent,
          documentId: session?.documentId ?? null, actorId: session?.user?.id ?? null }))
        if (dialog === false) return false
        if (!isCurrent()) { dialog?.destroy?.(); return false }
        this._versionTranslation = dialog
        return true
      } catch {
        if (isCurrent()) this.showDocumentToast('暂时无法打开版本翻译，请重试')
        return false
      }
    },
    /** 已存版本由配置的宿主复核，最终仍由浏览器打印。 */
    canPrintVersion() {
      return this.versionPageReady && this.exportCanExport &&
        evaluateOutputPolicy(this.session?.getProvider?.('security')?.policy, 'print').allowed
    },
    /** 仅无弹窗宿主的旧接入返回 undefined。重复请求、取消或过期一律终止。 */
    async openPrintOptionsDialog() {
      if (this._printOptionsDialog) return null
      const host = this.$refs?.dialogHost || this.$el
      const { session, editor } = this
      const authority = session?.getProvider?.('authorization')
      const doc = editor?.state?.doc, id = session?.documentId, actor = session?.user?.id
      const identity = session?._privateIdentityGeneration, auth = session?._authorizationGeneration
      const current = () => !this._isDestroyed && !this._isBeingDestroyed && this.nativeScopeValid !== false &&
        this.session === session && !session?._destroyed && this.editor === editor && !editor?.isDestroyed && editor?.state?.doc === doc &&
        !this.versionPreviewPageId && session?.getProvider?.('authorization') === authority &&
        session?.documentId === id && session?.user?.id === actor && session?._privateIdentityGeneration === identity &&
        session?._authorizationGeneration === auth && this.exportCanExport !== false &&
        (!session?.can || session.can('canView') && session.can('canExport')) &&
        evaluateOutputPolicy(session?.getProvider?.('security')?.policy, 'print').allowed
      if (!current()) return null
      if (!host && !this.$refs?.root) return undefined
      if (!host?.isConnected) return null
      let createPrintOptionsDialog
      try { ({ createPrintOptionsDialog } = await import('../../../ui/dialogs')) } catch { return null }
      if (this._printOptionsDialog || !host.isConnected || !current()) return null
      const dialog = createPrintOptionsDialog({ host })
      this._printOptionsDialog = dialog
      try {
        const scope = await dialog.result
        if (!scope || !host.isConnected || !current()) return null
        if (this.$refs?.root?.dataset.themePreset === 'feishu' && host.ownerDocument.defaultView.innerWidth > 760) {
          this.showDocumentToast?.('文档打印中', 'info')
        }
        return scope
      } finally { if (this._printOptionsDialog === dialog) this._printOptionsDialog = null }
    },
    async printDocument() {
      if (this.versionPreviewPageId) {
        if (!this.canPrintVersion()) return
        if (typeof this.session?.getProvider?.('authorization')?.authorizeExport === 'function') {
          return this.submitLocalExport('pdf', 'contentOnly')
        }
        if (typeof window !== 'undefined' && typeof window.print === 'function') window.print()
        return
      }
      const scope = await this.openPrintOptionsDialog()
      if (scope === null) return
      if (scope === 'withComments' || typeof this.session?.getProvider?.('authorization')?.authorizeExport === 'function') {
        return this.submitLocalExport?.('pdf', scope || 'contentOnly')
      }
      if (typeof window !== 'undefined' && typeof window.print === 'function') window.print()
    },
    /** 供 overlayDismissMixin 判定「点击是否落在菜单内」。 */
    topbarMoreContains(node) {
      return Boolean(node && node.closest && node.closest('.lark-doc-topbar-more, .lark-doc-more-btn'))
    },
  },
}
