/**
 * viewModesMixin — 阅读模式 / 演示模式 / 全屏 / 宽度模式 / 大纲 / 折叠 / 字数 / 查找替换等视图级状态。
 * 通过 this.editor、this.error、this.featureEnabled()、this.localTitle 等读写主组件共享状态；
 * 主组件的 watch、lifecycle（refreshDocumentState、onWindowKeydown、fullscreenchange 监听）会调用本组方法。
 * 采用 mixin 而非子组件：模板结构保持不变，依赖 Vue 2 的 data/computed/methods 合并语义。
 */
import { findTextMatches, foldedRange, isPageHeading, replaceText } from '../documentOperations'
import { closeHistory } from '@tiptap/pm/history'
import { createTrailingDebounce, SEARCH_DEBOUNCE_MS } from '../../../core/pacing'
import { getTransactionMetadata, TRANSACTION_ORIGINS } from '../../../core/transactionMetadata'
import { DEFAULT_MODES_CONFIG, MODE_ICONS, MODE_STORAGE_KEY, MODE_TOAST_MS, isDocMode, isEditableTarget, modeFromShortcut, modeMeta, modeToastText, normalizeModesConfig, resolveModeOptions } from './docModes'

function scrollDocumentPosition(editor, match) {
  // PM scrolls the selected text range, including a hit inside a tall block,
  // and honors nested scroll owners plus the toolbar margin from the renderer.
  const scroll = () => { if (!match?.attribute) editor.commands.scrollIntoView() }
  if (editor.storage?.larkDoc?.pagedView?.navigate) editor.storage.larkDoc.pagedView.navigate(scroll, match)
  else {
    scroll()
    const root = editor.view.dom, selection = editor.state.selection, doc = editor.state.doc
    if (root && (match?.attribute || !root.contains(root.ownerDocument.getSelection()?.focusNode))) return import('../../../editor/pagedDocumentView').then(module => {
      if (!editor.isDestroyed && editor.state.doc === doc && selection.eq(editor.state.selection)) module.scrollDocumentSelection(editor, match)
    })
  }
}

/**
 * 把目录点击的目标标题滚到吸顶工具栏的正下方，而不是视口中部。
 * PM 的 `scrollIntoView()` 默认居中，且 `pagedDocumentView.scrollDocumentSelection`
 * 也是居中（`(rect.top+rect.bottom - top-bottom)/2`）。这里直接读标题坐标，
 * 扣掉吸顶 chrome 高度后把滚动容器 scrollTop 一次到位。
 */
function scrollSelectionToTop(editor, pos) {
  const view = editor.view
  // pos 是标题节点起始位，`nodeDOM` 一定返回标题元素本身。
  const node = pos != null ? view.nodeDOM(pos) : null
  if (!(node instanceof Element)) { editor.commands.scrollIntoView(); return }
  const ownerDoc = view.root?.ownerDocument || node.ownerDocument
  const win = ownerDoc?.defaultView || window
  // 找到真正的滚动容器（overflow-y 可滚的祖先），与 pagedDocumentView 同口径。
  let scrollOwner = view.dom.parentElement
  while (scrollOwner && scrollOwner !== ownerDoc.body && !(scrollOwner.scrollHeight > scrollOwner.clientHeight + 1 && /(auto|scroll|overlay)/.test(win.getComputedStyle(scrollOwner).overflowY))) scrollOwner = scrollOwner.parentElement
  if (scrollOwner === ownerDoc.body) scrollOwner = null
  // 吸顶 chrome 高度 = sticky/fixed 的 topbar + toolbar 高度之和。
  const shell = node.closest?.('.lark-doc') || view.dom.closest?.('.lark-doc')
  let inset = 0
  if (shell) {
    for (const bar of shell.querySelectorAll('.lark-doc-topbar, .lark-doc-toolbar')) {
      const barStyle = win.getComputedStyle(bar)
      if (barStyle.display === 'none') continue
      if (/^(sticky|fixed)$/.test(barStyle.position)) inset += bar.getBoundingClientRect().height
    }
  }
  // 标题 `margin: 1em 0 8px`：`getBoundingClientRect` 是 border box 不含 margin，
  // 减去 margin-top 让标题含 margin 的顶部贴住 toolbar 下方（不残留上一段正文）。
  const rect = node.getBoundingClientRect()
  const marginTop = parseFloat(win.getComputedStyle(node).marginTop) || 0
  const currentScroll = scrollOwner ? scrollOwner.scrollTop : (win.pageYOffset ?? ownerDoc.documentElement.scrollTop ?? 0)
  const targetTop = Math.max(0, rect.top + currentScroll - marginTop - inset)
  // 直接用 scrollTop 赋值（真实浏览器 / jsdom 都有效），避开 jsdom `scrollTo` 的 not-implemented。
  if (scrollOwner) scrollOwner.scrollTop = targetTop
  else if (ownerDoc.documentElement) ownerDoc.documentElement.scrollTop = targetTop
}

export default {
  data() { return {
    // P4-06：三态模式（07 §1）。`reading` 不再单独存一个布尔 —— 它由 mode 派生
    // （见 computed.reading），否则「顶栏切到阅读」和「工具栏点阅读模式」会有两个真相。
    mode: 'edit', modeToast: '', modeToastTimer: null,
    slides: false, fullscreen: false, widthMode: 'standard',
    // `outlinePending`：目录是**水合的占位值**时的闸门（见 hydrateOutline）。为 true 时
    // 面板照常显示，但不允许按目录跳转 —— 正文还没灌进去，`pos` 指向的是空文档。
    maxHeadingLevel: 0, outlineOpen: window.innerWidth > 760, outline: [], outlinePending: false, outlineCollapsed: new Set(), activeHeading: -1, folded: new Set(), wordCount: 0,
    searchOpen: false, searchQuery: '', replacement: '', searchMatches: [], searchIndex: 0, slideIndex: 0,
    // P4-05 查找替换浮层：tab 决定面板高度（find 186 / replace 286，04 §3.2）；
    // pos 是拖拽后的 fixed 坐标，null 表示用 CSS 默认位（右上角）。
    searchTab: 'find', searchPanelPos: null,
  } },
  computed: {
    // 阅读态的唯一来源。工具栏「阅读模式」按钮、顶栏副标题、effectiveReadonly 都读它，
    // 所以三态切换后这三处自动一致，不用各自同步。
    reading() { return this.mode === 'read' },
    /**
     * 三态配置（`config.modes`）。这里再归一化一次而不是信任上游：
     * `LarkDoc` 命令式入口会过 `createLarkDocConfig`，但宿主也可能直接把 config
     * 传给 Vue 组件（`LarkDocWorkspace`），那条路不过归一化。函数幂等，成本是 3 个 id。
     */
    modesConfig() {
      const raw = this.larkDocConfig && this.larkDocConfig.modes
      if (!raw) return DEFAULT_MODES_CONFIG
      return normalizeModesConfig(raw)
    },
    // 顶栏按钮只读这几样：文案、图标、下拉选项、能不能弹菜单。
    modeLabel() {
      const found = this.modeOptions.filter((item) => item.id === this.mode)[0]
      return found ? found.label : modeMeta(this.mode).label
    },
    modeIcon() { return MODE_ICONS[this.mode] || MODE_ICONS.edit },
    modeOptions() { return resolveModeOptions(this.modesConfig) },
    // `allow` 只剩一项时按钮退化成静态文字：点它弹一个「只有当前项」的菜单没有意义。
    modeSwitchable() { return this.modeOptions.length > 1 },
    outlineItems() {
      const hiddenLevels = []
      return this.outline.reduce((items, item, index) => {
        while (hiddenLevels.length && item.level <= hiddenLevels[hiddenLevels.length - 1]) hiddenLevels.pop()
        const next = this.outline[index + 1]
        const hasChildren = Boolean(next && next.level > item.level)
        if (hiddenLevels.length) return items
        const collapsed = this.outlineCollapsed.has(item.pos)
        items.push({ ...item, hasChildren, collapsed })
        if (collapsed && hasChildren) hiddenLevels.push(item.level)
        return items
      }, [])
    },
  },
  methods: {
    syncFoldState() {
      if (!this.editor) return
      const current = this.editor.storage.larkDoc?.folded || new Set()
      const next = new Set(current)
      if (next.size === this.folded.size && [...next].every((pos) => this.folded.has(pos))) return
      this.folded = next
    },
    syncOutlineCollapseState() {
      const positions = new Set(this.outline.map((item) => item.pos))
      const next = new Set([...this.outlineCollapsed].filter((pos) => positions.has(pos)))
      if (next.size === this.outlineCollapsed.size && [...next].every((pos) => this.outlineCollapsed.has(pos))) return
      this.outlineCollapsed = next
    },
    /**
     * 早期水合（P7-03）：正文还没灌进编辑器的时候（2,000 块要几十秒），先用落库时算好的
     * 目录把目录面板填上，用户不必对着空面板等。
     *
     * 只有 `validateDerivedSnapshot` 判过「这份快照确实是这份正文的」才会走到这里，
     * 所以 `pos` 直接可用；正文一到位，`refreshDocumentState()` 立刻用实测值覆盖。
     * 这里**不做**「已经实测过就拒绝」的闸门 —— 恢复快照时正文本来就在，拒绝会让那条路
     * 永远享受不到。判伪的责任在校验器，不在这里。
     *
     * 水合期间 `outlinePending` 置 true：面板能看、不能跳（跳转会作用在还没有正文的编辑器上，
     * 轻则跳到文末、重则 `domAtPos` 越界抛错）。正文一到位 `refreshDocumentState()`
     * 用实测目录覆盖，闸门随之落下 —— 清除点就放在那里，不再需要调用方记得回调。
     */
    hydrateOutline(outline) {
      if (!Array.isArray(outline) || !outline.length) return false
      this.outline = outline.map((item) => ({ pos: item.pos, level: item.level, text: item.text }))
      this.outlinePending = true
      return true
    },
    toggleOutline(pos) {
      if (!this.featureEnabled('outline')) return
      const next = new Set(this.outlineCollapsed)
      if (next.has(pos)) next.delete(pos)
      else next.add(pos)
      this.outlineCollapsed = next
    },
    jumpHeading(pos) {
      // 占位目录（水合期）+ 越界 pos 都不跳：这两种情况下 doc 里根本没有那个标题，
      // 往下走会把选区丢到文末，还可能让 `domAtPos` 抛 RangeError。
      if (!this.editor || this.outlinePending) return
      if (!Number.isFinite(pos) || pos < 0 || pos >= this.editor.state.doc.content.size) return
      // 13.6.1：目标标题被祖先章节折叠时，先展开所有正文祖先再定位；
      // 目标自身的折叠位不动（不自动展开它的子章节）。
      const state = this.editor.state
      const folded = this.editor.storage.larkDoc?.folded
      if (folded && folded.size) {
        const ancestors = []
        state.doc.descendants((node, at) => {
          const foldId = node.attrs && node.attrs.blockId
          if (node.type.name !== 'heading' || !isPageHeading(state.doc, at) || !foldId || !folded.has(foldId) || at >= pos) return
          const range = foldedRange(state.doc, at)
          if (range && pos > at && pos < range.to) ancestors.push(at)
        })
        ancestors.forEach((at) => this.editor.commands.toggleLarkDocFold(at))
      }
      this.editor.commands.setTextSelection(Math.min(pos + 1, this.editor.state.doc.content.size))
      this.activeHeading = pos
      // 跳转锁定：点击目录主动跳转时，`nativeEditorHost.scheduleActiveHeading` 的滚动检测
      // 会在 `scrollIntoView(center)` 后把 activeHeading 覆盖成「顶部 <=170px 的可见标题」，
      // 当目标被滚到视口中部（top>170）时就会跳到上一个标题，出现「两个标题先后高亮」。
      // 锁定一小段时间，让跳转目标的高亮先稳定住，用户真正滚动时才交回滚动检测。
      this._headingJumpLock = { pos, until: Date.now() + 600 }
      // 目录跳转要「吸顶」而不是居中：直接置顶滚动，绕过 `scrollDocumentPosition`
      // 里 `pagedDocumentView.scrollDocumentSelection` 的居中兜底。
      if (this.editor.storage?.larkDoc?.pagedView?.navigate) return scrollDocumentPosition(this.editor)
      scrollSelectionToTop(this.editor, pos)
      return undefined
    },
    /**
     * 重算命中并刷新高亮（P7-04）。
     *
     * 三个入口（输入框逐字符、编辑后重搜、替换后）都汇到这里，但**逐字符与编辑后
     * 重搜必须先走 `scheduleSearchUpdate()` 去抖** —— 一次 `updateSearch` 是
     * 「全量扫文档 + 两次 transaction」，2,000 块正文上单次就是几十毫秒，
     * 而每个字符、每次按键都会触发它。
     *
     * 幂等短路：文档对象与查询词都没变时直接返回。`setLarkDocSearch` /
     * `revealLarkDocMatch` 各发一个 transaction，而每个 transaction 都会连带
     * 折叠同步、句柄遮罩、表格裁剪整圈重测 —— 不值得为一个「什么都没变」重跑。
     */
    updateSearch() {
      if (!this.editor || !this.featureEnabled('search')) return
      if (this.editor.storage?.larkDoc?.pagedView?.isDocument(this.editor.state.doc)) return this.editor.storage.larkDoc.pagedView.updateSearch(this)
      const doc = this.editor.state.doc, signature = `${this.searchQuery}\u0000${this.searchIndex}`
      if (this._searchDoc === doc && this._searchSignature === signature) return
      this.searchMatches = findTextMatches(doc, this.searchQuery)
      this.searchIndex = Math.min(this.searchIndex, Math.max(0, this.searchMatches.length - 1))
      this._searchDoc = doc; this._searchSignature = `${this.searchQuery}\u0000${this.searchIndex}`
      if (this.searchMatches.length) { const match = this.searchMatches[this.searchIndex]; this.editor.commands.revealLarkDocMatch(match.from, match.to) }
      this.editor.commands.setLarkDocSearch(this.searchQuery, this.searchIndex)
    },

    /** 去抖入口：连续输入 / 连续编辑只留最后一次。`$timers` 是单测注入的假时钟。 */
    scheduleSearchUpdate() {
      if (!this.editor || !this.featureEnabled('search')) return
      if (!this._searchDebounce) {
        this._searchDebounce = createTrailingDebounce({ delay: SEARCH_DEBOUNCE_MS, timers: this.$timers })
      }
      this._searchDebounce.schedule(() => this.updateSearch())
    },
    /** 需要「当前输入的命中」时先落地待办（输入后立刻按 Enter 就是这种场景）。 */
    flushSearchUpdate() { if (this._searchDebounce) this._searchDebounce.flush() },
    nextMatch(step) {
      // 输入框刚改完、去抖还没到点就按了 Enter：先把待办 flush 掉，
      // 否则跳的是上一轮命中的位置。
      this.flushSearchUpdate()
      const pending = this.updateSearch(), generation = this._searchGeneration
      if (pending) return pending.then(() => { if (generation === this._searchGeneration) this.nextMatch(step) })
      if (!this.searchMatches.length) return
      this.searchIndex = (this.searchIndex + step + this.searchMatches.length) % this.searchMatches.length
      const match = this.searchMatches[this.searchIndex]
      this.editor.commands.revealLarkDocMatch(match.from, match.to)
      this.editor.commands.setLarkDocSearch(this.searchQuery, this.searchIndex)
      if (match.attribute) this.editor.commands.setNodeSelection(match.from)
      else this.editor.commands.setTextSelection(match)
      return scrollDocumentPosition(this.editor, match)
    },
    replace(all) {
      if (!this.writable() || !this.featureEnabled('search') || !this.searchQuery) return
      this.flushSearchUpdate()
      const pending = this.updateSearch(), generation = this._searchGeneration
      if (pending) return pending.then(() => { if (generation === this._searchGeneration) this.replace(all) })
      this.editor.view.dispatch(closeHistory(this.editor.state.tr))
      if (all) { replaceText(this.editor, this.searchQuery, this.replacement, true, this.searchMatches) } else {
        // A query change or document update may still be waiting for the debounce.
        // Resolve the current range before changing document text.
        this.updateSearch()
        const match = this.searchMatches[this.searchIndex]
        if (!match) return
        replaceText(this.editor, this.searchQuery, this.replacement, false, [match])
      }
      this.editor.view.dispatch(closeHistory(this.editor.state.tr))
      this.updateSearch()
    },
    // P4-05：关闭时把 tab 归位到「查找」（下次打开不带上次痕迹），拖拽位置刻意保留。
    closeSearch() {
      this.searchOpen = false; this.searchQuery = ''; this.searchMatches = []; this.searchTab = 'find'
      // 挂起的去抖必须取消：否则关面板 120ms 后还会拿空查询再全量扫一遍文档。
      if (this._searchDebounce) this._searchDebounce.cancel()
      this._searchDoc = null; this._searchSignature = ''
      this._searchGeneration = (this._searchGeneration || 0) + 1; this._searchPending = null
      this.editor?.commands.setLarkDocSearch('')
      this.focus()
    },
    // P4-06 第 2 条：三态模式切换（07 §1 / §1.1 / §12.1）。入口只有两个 ——
    // 顶栏「编辑」下拉与下面的键位；「更多」菜单里**刻意没有**修订入口（07 §12.1 实测）。
    // 修订态的标记 DOM / 建议面板属于第 3 条，本节只负责把状态切对。
    /**
     * `modesConfig`（computed）的兜底读法。真实组件里 computed 恒有值，但本仓库的单测会
     * 用「只挂 methods 的假宿主」直测 onWindowKeydown / setMode —— 那时 computed 不存在，
     * 直接读 `this.modesConfig.allow` 会抛 TypeError。回落到缺省值，比让假宿主炸掉合理。
     */
    modeRules() { return this.modesConfig || DEFAULT_MODES_CONFIG },
    setMode(id) {
      // 不在 `allow` 里 = 宿主没开放这一项。快捷键、外部调用、下拉都汇到这里，
      // 统一在一个点上拦，别在三个入口各判一次。
      if (!isDocMode(id) || this.modeRules().allow.indexOf(id) < 0 || id === this.mode) return
      this.mode = id
      this.persistMode(id)
      this.notifyMode(id)
      // 修订态开关**不重建编辑器**：只翻 tracker 的 `storage.active`。重建会丢选区、
      // 折叠与 undo 栈；guard 一下是为了让单测能单独挂本 mixin（没有 revisionMixin 时跳过）。
      if (typeof this.syncRevisionTracking === 'function') this.syncRevisionTracking()
    },
    // 下拉开合 / 定位 / Esc / 外部点击一律归 `ui/select.js`（与工具栏「字号」同一套），
    // 顶栏只把选项表推过去。这里不再有 toggleModeMenu / closeModeMenu —— 别再手搓一套。
    // 刷新 / 重新打开后保持（07 §1.1）。三闸门写法同 foldPersistMixin：
    // 拿不到 window（Node 单测）、隐私模式禁写都静默降级成「本会话有效」，不打断初始化。
    persistMode(id) {
      // `modes.persist: false` = 不记忆选择，每次打开回到 default（发布页 / 一次性预览）。
      if (!this.modeRules().persist) return
      try { window.localStorage.setItem(MODE_STORAGE_KEY, id) } catch (_) { /* 静默降级：模式仅本会话有效 */ }
    },
    restoreMode() {
      const modes = this.modeRules()
      if (!modes.persist) { this.mode = modes.default; return }
      let saved = ''
      try { saved = window.localStorage.getItem(MODE_STORAGE_KEY) || '' } catch (_) { saved = '' }
      // 上次存的模式可能已被这次的 `allow` 摘掉（宿主改了配置）→ 照样回落 default。
      this.mode = modes.allow.indexOf(saved) >= 0 ? saved : modes.default
    },
    // 「已切换为 X 模式」走顶部中性提示条（07 §1.1 文案 + 06 §6.2 位置/层级），
    // 存活时长取 07 §10 ② 实测 toast 的 3302ms。文案覆盖过时按覆盖后的 label 拼。
    notifyMode(id) {
      const found = resolveModeOptions(this.modeRules()).filter((item) => item.id === id)[0]
      const text = found && found.label !== modeMeta(id).label ? `已切换为${found.label}模式` : modeToastText(id)
      this.modeToast = text
      if (this.modeToastTimer) clearTimeout(this.modeToastTimer)
      this.modeToastTimer = setTimeout(() => { this.modeToast = ''; this.modeToastTimer = null }, MODE_TOAST_MS)
    },
    // 键位入口：返回 true 表示已消费，调用方直接 return，不再进其它分支
    // （现有 ⌘+F / ⌘+Shift+H / ⌘+/ 那条分支排斥 alt，模式键带 alt，两者不交叉）。
    applyModeShortcut(event) {
      // `modes.shortcuts: false` 时整组模式键下线（宿主可能拿这几个组合键做别的事）。
      const modes = this.modeRules()
      if (!modes.shortcuts) return false
      const id = modeFromShortcut(event, isEditableTarget(event && event.target))
      // 命中但宿主没开放这一项时**不** preventDefault —— 否则白吞用户的组合键。
      if (!id || modes.allow.indexOf(id) < 0) return false
      event.preventDefault()
      this.setMode(id)
      return true
    },
    // 工具栏「阅读模式」按钮是二态入口：进阅读 / 退回编辑。三态靠顶栏下拉区分「修订」。
    toggleReading() { this.setMode(this.reading ? 'edit' : 'read') },
    // P0-03：模板级赋值收敛为方法——拆出的子组件模板经 ed. 调用，避免 vue/no-mutating-props。
    toggleSearchOpen() { this.searchOpen = !this.searchOpen },
    // P4-05：⌘+F / ⌘+Shift+H / 工具栏入口统一走这里。已开时只切 tab 并回焦输入框
    // （面板是常驻浮层，不销毁重建，所以 mounted 的聚焦不会再来一次）。
    openSearch(tab) {
      if (!this.featureEnabled('search')) return
      this.searchTab = tab === 'replace' ? 'replace' : 'find'
      if (!this.searchOpen) { this.searchOpen = true; return }
      this.$nextTick(() => this.focusSearchPanel())
    },
    setSearchTab(tab) { this.searchTab = tab === 'replace' ? 'replace' : 'find' },
    setSearchPanelPos(pos) { this.searchPanelPos = pos },
    toggleOutlineOpen() { this.outlineOpen = !this.outlineOpen },
    toggleHelpOpen() { this.helpOpen = !this.helpOpen && this.featureEnabled('shortcutHelp') },
    setWidthMode(v) { this.widthMode = v },
    setSearchQuery(v) { this.searchQuery = v },
    setReplacement(v) { this.replacement = v },
    async toggleFullscreen() {
      const root = this.$refs.root, owner = root?.ownerDocument
      if (!owner) return false
      try {
        if (owner.fullscreenElement && root.contains(owner.fullscreenElement)) {
          if (typeof owner.exitFullscreen !== 'function') throw new Error('当前环境不支持退出全屏')
          await owner.exitFullscreen()
        } else {
          if (typeof root.requestFullscreen !== 'function') throw new Error('当前环境不支持全屏')
          await root.requestFullscreen()
        }
        this.onFullscreenChange()
        return this.fullscreen
      } catch (error) {
        this.onFullscreenChange()
        this.error = error?.message || '无法切换全屏'
        return false
      }
    },
    onFullscreenChange() {
      const element = this.$refs.root.ownerDocument.fullscreenElement
      this.fullscreen = element === this.$refs.root
      const scope = this._presentation
      if (!scope) return
      if (element && scope.root.contains(element)) scope.enteredFullscreen = true
      else if (scope.enteredFullscreen) this.exitSlides(false)
    },
    presentationCurrent(scope = this._presentation) {
      return !!scope && !scope.closed && this.slides && this.editor === scope.editor && !scope.editor.isDestroyed
        && this.session === scope.session && this.documentId === scope.documentId
        && this.session?.documentId === scope.sessionDocumentId && this.session?.can?.('canView') !== false
    },
    toggleSlides() {
      if (this.slides) return this.exitSlides()
      const editor = this.editor, root = this.$refs.root
      if (!editor || editor.isDestroyed || !root || this.session?.can?.('canView') === false) return false
      const owner = root.ownerDocument
      const scope = { editor, root, session: this.session, documentId: this.documentId,
        sessionDocumentId: this.session?.documentId, mode: this.mode, bookmark: editor.state.selection.getBookmark(),
        focus: owner.activeElement, enteredFullscreen: owner.fullscreenElement === root,
        alreadyFullscreen: owner.fullscreenElement === root, closed: false }
      this._presentation = scope
      this.slides = true
      this.slideIndex = 0
      scope.onTransaction = ({ transaction }) => {
        if (!this.presentationCurrent(scope)) { this.exitSlides(true, false); return }
        if (!transaction.docChanged) return
        const origin = getTransactionMetadata(transaction)?.origin
        if (origin === TRANSACTION_ORIGINS.HOST || origin === TRANSACTION_ORIGINS.RESTORE
          || transaction.steps.some(step => step.from === 0 && step.to >= transaction.before.content.size)) {
          this.exitSlides(true, false)
          return
        }
        scope.bookmark = scope.bookmark.map(transaction.mapping)
        this.refreshStage?.()
      }
      editor.on('transaction', scope.onTransaction)
      scope.offCapabilities = this.session?.on?.('capabilities', () => {
        if (!this.presentationCurrent(scope)) this.exitSlides(true, false)
      })
      this.applyInteractionMode?.()
      this.refreshStage?.()
      this.$nextTick(() => { if (this.presentationCurrent(scope)) this._stageUi?.focus() })
      // A denied/unsupported native request still leaves the full-viewport presentation usable.
      if (!scope.alreadyFullscreen && typeof root.requestFullscreen === 'function') {
        try {
          Promise.resolve(root.requestFullscreen()).then(() => {
            if (this._presentation === scope && !scope.closed) scope.enteredFullscreen = owner.fullscreenElement === root
            else if (!this._presentation && owner.fullscreenElement === root) Promise.resolve(owner.exitFullscreen?.()).catch(() => {})
          }).catch(() => {})
        } catch (_) { /* Fullscreen may require a trusted user gesture. */ }
      }
      return true
    },
    exitSlides(exitFullscreen = true, restore = true) {
      const scope = this._presentation
      if (!scope && !this.slides) return false
      const current = this.presentationCurrent(scope)
      this._presentation = null
      if (scope) {
        scope.closed = true
        scope.editor.off('transaction', scope.onTransaction)
        scope.offCapabilities?.()
      }
      this.slides = false
      this.slideIndex = 0
      if (current && restore) this.mode = scope.mode
      this.applyInteractionMode?.()
      this.refreshStage?.()
      const owner = scope?.root.ownerDocument
      if (exitFullscreen && scope && !scope.alreadyFullscreen && owner.fullscreenElement && scope.root.contains(owner.fullscreenElement)) {
        try { Promise.resolve(owner.exitFullscreen?.()).catch(() => {}) } catch (_) { /* Already exiting. */ }
      }
      if (current && restore) {
        try {
          const selection = scope.bookmark.resolve(scope.editor.state.doc)
          if (!selection.eq(scope.editor.state.selection)) scope.editor.view.dispatch(scope.editor.state.tr.setSelection(selection).setMeta('addToHistory', false))
        } catch (_) { /* A remotely removed selection has no surviving bookmark. */ }
        this.$nextTick(() => {
          if (this._presentation || this.editor !== scope.editor || this.session !== scope.session
            || this.documentId !== scope.documentId || this.session?.documentId !== scope.sessionDocumentId || scope.editor.isDestroyed) return
          if (scope.focus?.isConnected) scope.focus.focus?.({ preventScroll: true })
          else scope.editor.view.focus()
        })
      }
      return true
    },
    // Kept for existing callers; presentation navigation is now continuous document scrolling.
    prevSlide() { this._stageUi?.el?.scrollBy?.({ top: -window.innerHeight * 0.8 }) },
    nextSlide() { this._stageUi?.el?.scrollBy?.({ top: window.innerHeight * 0.8 }) },
  },
  // 提示条定时器必须在卸载前清掉：单页应用里反复挂载/卸载编辑器，
  // 残留的 setTimeout 会在实例销毁后写 `this.modeToast`。
  beforeDestroy() {
    this._searchGeneration = (this._searchGeneration || 0) + 1
    this.exitSlides(true, false)
    if (this.modeToastTimer) { clearTimeout(this.modeToastTimer); this.modeToastTimer = null }
    // 查找去抖同理：卸载后不许再有回调去摸 editor。
    if (this._searchDebounce) { this._searchDebounce.dispose(); this._searchDebounce = null }
  },
}
