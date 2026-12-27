/**
 * toolbarUiMixin — 顶栏 + 工具栏（阶段 5 批次 2 原生化接线层）。
 *
 * 与批次 1 的 `bubbleMenuMixin` 同一套范式：**渲染层已不是模板**，DOM 由
 * `src/ui/topBar.js` / `src/ui/toolbar.js`（纯 DOM、零框架）创建，本 mixin 只做
 * 「把散落在十几个 mixin 里的状态算成一份 state → 推给 UI」。
 *
 * 三条必须守住的线：
 *
 * 1. **DOM 不再由 Vue 驱动**，所以任何一处改了状态都不会自动重画 —— 每个输入字段
 *    都要在 `watch` 里落到 `refreshToolbar()` / `refreshTopBar()`。漏一个就是
 *    「点了没反应」。
 * 2. **`isActive()` / `currentBlockLabel` / `blockIndentLevel()` 读的是编辑器实时
 *    state，不是响应式数据**，watcher 抓不到。它们靠 `onTransaction` 与
 *    `onSelectionUpdate`（主组件里显式调用 `refreshToolbar()`）兜底 ——
 *    `selectionPacingMixin.runSelectionLayout()` 确认不刷工具栏，别指望它。
 * 3. **`header-actions` 是 Vue 插槽**，原生层接不住：主组件持有一个常驻宿主节点
 *    （模板里的隐藏 `ref="actionsHost"`，内部仍是 `<slot name="header-actions" />`，
 *    内容照旧由 Vue 渲染），工具栏/顶栏只负责把它搬进自己的容器。关菜单后宿主
 *    自动回到停泊位（`topBar.js` 每次 update 都会比对父节点），插槽内容不受影响。
 */
import { createToolbar } from '../../../ui/toolbar'
import { captureDocumentSearchScope } from './documentSearchMixin'
import { openCommentDocumentTarget } from './commentPanelView'
import { currentBusinessState, documentPreference, feishuDesktop, supportsDocumentAction } from './documentMenuView'
import { isCommandEnabled } from '../larkDocConfig'

export default {
  // 原生化之后这些字段就是 UI 的唯一输入。Vue 的 watcher 在渲染帧前批量触发，
  // 节奏与过去模板重渲染一致。
  watch: {
    /* ---------- 工具栏：分组折叠 ---------- */
    collapsedGroups() { this.refreshToolbar() },
    /* ---------- 工具栏：四个下拉 ---------- */
    headingOpen() { this.refreshToolbar() },
    headingStyle() { this.refreshToolbar() },
    headerMenuOpen() { this.refreshToolbar() },
    headerMenuStyle() { this.refreshToolbar() },
    diagramMenuOpen() { this.refreshToolbar() },
    diagramMenuStyle() { this.refreshToolbar() },
    // 表格选择下拉只影响按钮的 aria-expanded（面板本体由 dialogsUiMixin 挂）。
    tablePicker() { this.refreshToolbar() },
    moreMenuOpen() { this.refreshToolbar() },
    moreMenuStyle() { this.refreshToolbar() },
    /* ---------- 工具栏：取色面板 ---------- */
    colorPaletteOpen() { this.refreshToolbar() },
    // `appliedTextStyle` 是**按键写**的（`this.appliedTextStyle.textColor = x`），
    // 浅比较抓不到，必须 deep。
    appliedTextStyle: { deep: true, handler() { this.refreshToolbar() } },
    /* ---------- 工具栏：只读 / 视图态 ---------- */
    effectiveReadonly() { this.refreshToolbar(); this.refreshTopBar() },
    widthMode() { this.refreshToolbar() },
    outlineOpen() { this.refreshToolbar(); this.refreshTopBar() },
    outlineItems() { this.refreshTopBar() },
    outlinePending() { this.refreshTopBar() },
    activeHeading() { this.refreshTopBar() },
    reading() { this.refreshToolbar() },
    fullscreen() { this.refreshToolbar() },
    slides() { this.refreshToolbar() },
    helpOpen() { this.refreshToolbar() },
    // 对齐按钮的文案来自 alignNames（宿主可换语言），换配置要跟着变。
    alignNames: { deep: true, handler() { this.refreshToolbar() } },
    // `larkDocConfig` 是 computed，配置一变就是新对象：分组显隐（toolbarEnabled）、
    // 「文档操作」按钮（layout.headerVisible）全在它身上。
    larkDocConfig() { this.refreshToolbar(); this.refreshTopBar() },
    /* ---------- 顶栏 ---------- */
    // 模式下拉的开合不在这里：它由 `ui/select.js` 自己管（hover/click/Esc/外部点击），
    // 顶栏只在 mode / 标题变化时重推一次状态。
    mode() { this.refreshTopBar() },
    localTitle() { this.refreshTopBar(); if (this.searchOpen) this.scheduleSearchUpdate() },
    coverValue() { this.refreshTopBar() },
    user() { this.refreshTopBar() },
    onDocumentAction() { this.refreshTopBar() },
    sharePopoverOpen() { this.refreshTopBar() },
    shareLinkState() { this.refreshTopBar() },
    shareEntryMode() { this.refreshTopBar() },
    translationModeOpen() { this.refreshTopBar() },
    translationLanguage() { this.refreshTopBar() },
    translationLanguageMenuOpen() { this.refreshTopBar() },
    translationPreferencesOpen() { this.refreshTopBar() },
  },
  methods: {
    /**
     * 挂载原生工具栏（由主组件 `mounted` 调用）。
     *
     * 模板里的 `<div ref="toolbarHost" />` 只是**锚点**：原生节点插在它**前面**、做
     * `<section class="lark-doc">` 的直接子节点，而不是塞进锚点里。原因很硬：
     * `position: sticky` 只在「包含块内部还有可移动余量」时才吸附，套一层恰好的
     * 包裹 div 会让工具栏的包含块只有 45px 高 —— 表面 `computedStyle` 还是 sticky，
     * 滚动时却跟着内容一起滚走（批次 2 踩过）。
     */
    mountToolbarBar() {
      if (this._toolbarUi) return
      const anchor = this.$refs.toolbarHost
      if (!anchor || !anchor.parentNode) return
      this._toolbarUi = createToolbar({
        handlers: this.toolbarHandlers(),
        actionsHost: this.$refs.actionsHost || null,
        actionsPark: this.$refs.actionsPark,
        alignNames: this.alignNames,
      })
      anchor.parentNode.insertBefore(this._toolbarUi.el, anchor)
      this.refreshToolbar()
      // 折叠测量（`toolbarCollapseMixin`）依赖 `.lark-doc-toolbar` 真实节点：
      // mixin 的 `mounted` 早于本组件的 `mounted`，那时工具栏还不存在，
      // 所以 ResizeObserver 必须在这里补挂。
      if (typeof this.attachToolbarResizeObserver === 'function') this.attachToolbarResizeObserver()
      if (typeof this.evaluateToolbarFit === 'function') this.scheduleToolbarFit()
    },
    destroyToolbarBar() {
      if (!this._toolbarUi) return
      this._toolbarUi.destroy()
      this._toolbarUi = null
    },
    onTopbarMenusReady(topBar) {
      if (!topBar || this._topBarUi !== topBar || this._isDestroyed || this._isBeingDestroyed) return
      if (this.createMenuOpen) this.measureCreateMenu()
      if (this.notifyOpen) this.measureNotify()
      if (this.topbarMoreOpen) {
        this.topbarMoreRevision += 1
        this.refreshTopBar()
        this.measureTopbarMore?.()
        if (this.topbarMoreSubmenu) this.$nextTick(this.measureTopbarMoreSubmenu)
      }
    },
    destroyTopBar() {
      this._stopHeaderBusiness?.()
      this._stopHeaderBusiness = null
      this._headerBusiness = null
      this._templateUse = null
      if (!this._topBarUi) return
      this._topBarUi.destroy()
      this._topBarUi = null
    },

    /**
     * 工具栏 handler 全表（键名与 `ToolbarBar.vue` 里的 `ed.xxx` 一一对应）。
     *
     * 两处**刻意对齐 Vue 的调用形态**，不能想当然简化：
     * - `rememberSelection`：SFC 是 `@mousedown="ed.rememberSelection"`（方法引用，
     *   Vue 把原生事件当第一参 → `includeCursor` 恒为真）。若这里不传 `true`，
     *   空选区时不会刷新 `savedSelection`，后续 `run()` 的 `restoreSelection()`
     *   就会把光标拉回上一次的旧范围。
     * - `openColorPaletteOnHover` / `toggleColorPalette`：面板定位靠
     *   `event.currentTarget.getBoundingClientRect()`，事件必须原样透传。
     */
    toolbarHandlers() {
      return {
        /* ---------- 历史 ---------- */
        run: (command, ...args) => this.run(command, ...args),
        /* ---------- 标题级别 ---------- */
        rememberSelection: () => this.rememberSelection(true),
        openHeadingMenuOnHover: () => this.openHeadingMenuOnHover(),
        scheduleHeadingMenuClose: () => this.scheduleHeadingMenuClose(),
        toggleHeadingMenu: () => this.toggleHeadingMenu(),
        setHeading: (level) => this.setHeading(level),
        cancelPopupHoverClose: (owner) => this.cancelPopupHoverClose(owner),
        /* ---------- 行内格式 ---------- */
        toggleMark: (id) => this.toggleMark(id),
        /* ---------- 文字样式 ---------- */
        openLinkDialog: () => this.openLinkDialog(),
        applyTextStyle: (key, value) => this.applyTextStyle(key, value),
        openColorPaletteOnHover: (event) => this.openColorPaletteOnHover(event),
        scheduleColorPaletteClose: () => this.scheduleColorPaletteClose(),
        toggleColorPalette: (target, event) => this.toggleColorPalette(target, event),
        applyTextColor: (value) => this.applyTextColor(value),
        applyTextBackground: (value) => this.applyTextBackground(value),
        /* ---------- 段落样式 ---------- */
        applyLineHeight: (value) => this.applyLineHeight(value),
        setAlign: (value) => this.setAlign(value),
        changeIndent: (delta) => this.changeIndent(delta),
        clearFormatting: () => this.clearFormatting(),
        /* ---------- 插入 / 表格 / 图表 / AI ---------- */
        openCommandMenu: (kind, event) => this.openCommandMenu(kind, event),
        scheduleCommandMenuClose: () => this.scheduleCommandMenuClose(),
        onTableToolbarClick: () => this.onTableToolbarClick(),
        openTablePickerOnHover: () => this.openTablePickerOnHover(),
        scheduleTablePickerClose: () => this.scheduleTablePickerClose(),
        toggleDiagramMenu: () => this.toggleDiagramMenu(),
        openDiagramMenuOnHover: () => this.openDiagramMenuOnHover(),
        scheduleDiagramMenuClose: () => this.scheduleDiagramMenuClose(),
        insertDiagramType: (id) => this.insertDiagramType(id),
        positionDiagramMenu: () => this.positionDiagramMenu(),
        onDiagramError: () => { this.error = '图表菜单暂时无法打开，请重试' },
        emitAiRequest: (kind, fromDesktopToolbar) => fromDesktopToolbar
          ? this.openDesktopToolbarAI()
          : this.$emit('ai-request', kind),
        /* ---------- 收尾：视图与工具 ---------- */
        // SFC 是 `ed.toggleSearchOpen(); ed.$nextTick(() => ed.$refs.searchInput?.focus())`
        // 这条内联表达式 —— 两件事都要做，不能只留一件。
        openSearchPanel: () => {
          this.toggleSearchOpen()
          this.$nextTick(() => this.focusSearchPanel())
        },
        toggleOutlineOpen: () => this.toggleOutlineOpen(),
        setWidthMode: (value) => this.setWidthMode(value),
        toggleReading: () => this.toggleReading(),
        toggleFullscreen: () => this.toggleFullscreen(),
        toggleSlides: () => this.toggleSlides(),
        toggleHelpOpen: () => this.toggleHelpOpen(),
        /* ---------- 收尾：文档操作 / 更多 ---------- */
        toggleHeaderMenu: () => this.toggleHeaderMenu(),
        openMoreMenuOnHover: () => this.openMoreMenuOnHover(),
        scheduleMoreMenuClose: () => this.scheduleMoreMenuClose(),
        toggleMoreMenuGuarded: () => this.toggleMoreMenuGuarded(),
        runMoreItem: (item, event) => this.runMoreItem(item, event),
      }
    },

    /**
     * `header-actions` 宿主的归属只有一个真相：**在 DOM 里就行**。
     * 顶栏可见 → 在顶栏右侧；「⋯」菜单开 → 在下拉里；两者都不成立（顶栏被隐藏、
     * 菜单又没开）→ 宿主的祖先已被整体摘掉，这时搬回停泊位，让 Vue 的插槽内容
     * 始终落在一个挂着的子树里（否则宿主的 DOM 更新会落进游离节点）。
     */
    parkActionsHost() {
      const host = this.$refs.actionsHost
      if (!host) return
      const park = this.$refs.actionsPark
      if (!park) return
      if (host.parentNode === park) return
      // 顶栏自己持有时一律不动 —— 哪怕这一刻整棵顶栏还没插进文档
      // （首次挂载的插入钩子晚于 `mounted`）。判据用「归属」而不是「是否在文档里」，
      // 否则会在挂载瞬间把宿主搬进停泊位，顶栏就永远拿不到它。
      if (this._topBarUi && this._topBarUi.el && this._topBarUi.el.contains(host)) return
      if (typeof document === 'undefined' || !document.contains(host)) park.appendChild(host)
    },

    /**
     * 顶栏 state —— 与 `TopBar.vue` 读的 `ed.xxx` 逐字段对应。
     */
    buildTopBarState() {
      this._mentionsDialog?.check()
      this._documentAppDialog?.check()
      this._paragraphAuthors?.check()
      const readable = !this.session || this.session.can?.('canView') === true
      const actor = readable ? (this.session ? this.session.user : this.user) : null
      // A host profile belongs to this actor only. A stale options.user must
      // never repaint the previous account after a remote identity changes.
      const profile = actor && this.user?.id === actor.id ? this.user : actor
      const hostNavigation = action => readable && supportsDocumentAction(this, action)
      const manageMembers = readable && this.shareCan?.('canManagePermission') === true
      const sharePopup = manageMembers || readable && this.shareCan?.('canEdit') === true
      const suppliedMetadata = this.onDocumentAction?.documentMetadata
      const currentDocumentId = this.session ? this.session.documentId : this.documentId
      const documentMetadata = readable && suppliedMetadata && typeof suppliedMetadata === 'object'
        && typeof currentDocumentId === 'string' && currentDocumentId.trim() !== ''
        && suppliedMetadata.documentId === currentDocumentId ? suppliedMetadata : null
      const outlineSession = this.session, documentId = outlineSession?.documentId, identity = outlineSession?._privateIdentityGeneration
      const outlineCurrent = () => !this._isDestroyed && !this._isBeingDestroyed && this.nativeScopeValid !== false && this.session === outlineSession
        && this.session?.documentId === documentId && this.session?._privateIdentityGeneration === identity
        && (!this.session || this.session.can?.('canView') === true)
      const layout = this.larkDocConfig.layout
      const information = outlineSession?.getProvider?.('authorization')
      const canEditAppearance = () => outlineCurrent() && !this.effectiveReadonly && !this.versionPreviewTopBar &&
        (!outlineSession || outlineSession.can('canEdit') === true)
      const documentAction = this.onDocumentAction
      const appearanceActions = documentAction?.supportedActions
      const business = readable && (this.compactHeader || feishuDesktop(this)) && !this.versionPreviewPageId &&
        this.session?.getProvider?.('documentBusiness')
      const businessState = currentBusinessState(this, business?.getState?.())
      const titlePin = businessState?.status === 'active' && typeof businessState.pinned === 'boolean' && businessState.capabilities?.canPin === true
        ? documentPreference(this, 'pin', '添加到“置顶”', business, businessState)
        : null
      const templateSource = businessState && JSON.stringify([businessState.docId, actor?.id, this.session?._privateIdentityGeneration])
      const authorization = this.session?._authorizationGeneration
      const templateUse = this._templateUse?.provider === business && this._templateUse?.source === templateSource ? this._templateUse : null
      const pending = templateSource && business.getPending?.()[0]
      const pendingTemplateId = templateUse?.operationId ?? business?.getPendingTemplate?.()
      const retry = pending?.kind === 'duplicate' && pending.operationId === pendingTemplateId
      const newDocumentUrl = templateUse?.authorization === authorization ? templateUse?.url : null
      const retryOpen = !!templateUse?.newDocId && !newDocumentUrl
      const desktop = this.$refs?.root?.dataset?.themePreset === 'feishu' && this.compactHeader && !this.versionPreviewPageId
      const translationMode = this.translationModeTopBarState?.() || null
      if (desktop && translationMode?.open && readable) {
        const favorite = documentPreference(this, 'favorite', '添加到收藏', business, businessState)
        const valid = () => outlineCurrent() && this.translationModeOpen && this.session?.user?.id === actor?.id &&
          authorization === this.session?._authorizationGeneration && business === this.session?.getProvider?.('documentBusiness')
        const preference = (id, model) => model && !model.disabled && !this.topbarMoreBusy
          ? event => valid() && this.runReferenceMoreAction(id, model.preferenceIntent, event) : null
        translationMode.more = {
          valid, pin: titlePin?.label, favorite: favorite?.label,
          find: this.featureEnabled?.('search') ? () => { if (valid()) this.openSearch('find') } : null,
          togglePin: preference('pin', titlePin),
          toggleFavorite: preference('favorite', favorite),
          locations: async () => {
            if (!valid() || !business?.folders || !currentBusinessState(this, business.getState?.())) return []
            const rows = await business.folders()
            return valid() ? rows : []
          },
        }
      }
      let membersHint = sharePopup ? '分享文档' : '复制只读链接'
      if (manageMembers) {
        membersHint = '查看链接范围与访问权限'
        if (desktop && this._shareScopeHint?.current?.() && !this.shareLinkPending && !this.shareLinkError) {
          membersHint = '分享设置：' + this._shareScopeHint.text
        } else if (this.shareLinkState && this._shareLinkSnapshotOwner?.()) {
          const scope = this.shareLinkState.audience === 'collaborators' ? '仅协作者可访问' : this.shareScopeText
          membersHint = desktop ? '分享设置：' + scope : this.shareScopeText
        }
      }
      const requestEdit = feishuDesktop(this) && readable && !!actor?.id && !!currentDocumentId && outlineSession?.can?.('canEdit') === false
      const ownerLabel = (id, metadata) => id && (id === actor?.id ? profile?.name :
        metadata?.authors?.find?.(person => person.id === id)?.name)
      const ownerName = ownerLabel(businessState?.ownerId, documentMetadata)
      const requestOwnerId = businessState?.ownerId || documentMetadata?.ownerId
      const ownerConflict = (id, metadata) => !!(id && metadata?.ownerId && id !== metadata.ownerId)
      const requestOwner = ownerConflict(businessState?.ownerId, documentMetadata) ? null : ownerName || documentMetadata?.ownerName
      const sameRequestOwner = () => {
        const source = this.onDocumentAction?.documentMetadata
        const metadata = source?.documentId === currentDocumentId ? source : null
        const port = outlineSession?.getProvider?.('documentBusiness')
        const id = currentBusinessState(this, port?.getState?.())?.ownerId
        return !ownerConflict(id, metadata) && (id || metadata?.ownerId) === requestOwnerId &&
          (ownerLabel(id, metadata) || metadata?.ownerName) === requestOwner
      }
      const headerAction = action => {
        const allowed = () => (desktop || (feishuDesktop(this) && ['admin', 'settings', 'help', 'logout', 'set-language', 'document-summary', 'request-edit'].includes(action))) && !!actor?.id && !!currentDocumentId && outlineCurrent() &&
          !this.versionPreviewPageId && outlineSession?.user?.id === actor.id && outlineSession?._authorizationGeneration === authorization &&
          this.onDocumentAction === documentAction && typeof documentAction === 'function' &&
          Array.isArray(documentAction.supportedActions) && documentAction.supportedActions.includes(action) &&
          (action !== 'request-edit' || (requestEdit && feishuDesktop(this) && outlineSession.can('canEdit') === false && sameRequestOwner())) &&
          (action !== 'document-summary' || (this.featureEnabled('ai') && this.contentCopyAllowed?.())) &&
          (action !== 'author-copy-link' || this.contentCopyAllowed?.() === true)
        if (!allowed()) return null
        return async (data = {}) => {
          if (!allowed()) return false
          if (action.startsWith('author-') && (!data.authorId || documentAction.documentMetadata !== documentMetadata ||
            !documentMetadata?.authors?.some?.(person => person.id === data.authorId) ||
            (action === 'author-signature' && data.authorId !== actor.id))) return false
          const result = await documentAction({ ...data, action, actorId: actor.id, documentId: currentDocumentId })
          return allowed() ? result : null
        }
      }
      const templateBanner = businessState?.status === 'active' && (businessState.isTemplate === true || retry || retryOpen)
        ? { active: businessState.isTemplate, ownerName, retry, retryOpen, source: templateSource, authorization, provider: business,
          operationId: retry ? pending.operationId : null, newDocId: retryOpen ? templateUse.newDocId : null,
          enabled: !!retry || retryOpen || (businessState.isTemplate === true && !pending && businessState.capabilities?.canDuplicate === true && typeof business.folders === 'function' &&
            typeof business.execute === 'function' && !!business.getDocumentUrl?.(businessState.docId)),
          newDocumentUrl }
        : null
      return {
        documentMetadata, titlePin, templateBanner, requestEdit, headerAction: desktop || feishuDesktop(this) ? headerAction : null,
        tenantId: outlineSession?.tenantId,
        openDocumentChat: feishuDesktop(this) && canEditAppearance() && this.featureEnabled?.('ai') && this.contentCopyAllowed?.()
          ? () => { if (feishuDesktop(this) && canEditAppearance() && this.featureEnabled('ai') && this.contentCopyAllowed()) this.$emit('ai-request', 'document-chat') } : null,
        summaryEnabled: feishuDesktop(this) && readable && this.featureEnabled?.('ai') &&
          (!!documentMetadata?.summary?.trim?.() || !!headerAction('document-summary')),
        copySummary: feishuDesktop(this) && this.contentCopyAllowed?.() ? async text => {
          if (!outlineCurrent() || !feishuDesktop(this) || !this.featureEnabled('ai') || !this.contentCopyAllowed() || !navigator.clipboard?.writeText) return false
          await navigator.clipboard.writeText(text)
          return true
        } : null,
        requestOwner, requestOwnerId,
        documentDetailsEditable: canEditAppearance(),
        writeDocumentAuthors: canEditAppearance() && typeof documentAction === 'function' && Array.isArray(appearanceActions) && appearanceActions.includes('set-document-authors')
          ? async authorIds => {
            if (!canEditAppearance() || this.onDocumentAction !== documentAction) return false
            const result = await documentAction({ action: 'set-document-authors', documentId: currentDocumentId, actorId: actor?.id, authorIds })
            if (!canEditAppearance() || this.onDocumentAction !== documentAction || result !== true) return false
            this.refreshTopBar()
            return true
          } : null,
        addTitleCover: canEditAppearance() && this.coverCanWrite?.() !== false && !this.coverExists && typeof this.pickRandomCover === 'function'
          ? () => {
            if (!canEditAppearance() || this.coverCanWrite?.() === false || this.coverExists) return
            if (this.$refs.root?.dataset.themePreset === 'feishu' && this.onDocumentAction?.titleCoverPresets?.length) this.addCover()
            else this.pickRandomCover()
          } : null,
        writeTitleIcon: canEditAppearance() && typeof documentAction === 'function' && Array.isArray(appearanceActions) && appearanceActions.includes('set-title-icon')
          ? async icon => {
            if (!canEditAppearance() || this.onDocumentAction !== documentAction) return false
            const result = await documentAction({ action: 'set-title-icon', documentId: currentDocumentId, actorId: actor?.id, icon })
            if (!canEditAppearance() || this.onDocumentAction !== documentAction || result !== true) return false
            this.refreshTopBar()
            return true
          } : null,
        readDocumentMetadata: readable && typeof information?.documentInformation === 'function'
          ? async () => { const value = await information.documentInformation('read', 'information'); return outlineCurrent() ? value : null }
          : null,
        subscribeDocumentMetadata: readable && typeof outlineSession?.on === 'function'
          ? listener => outlineSession.on('document-body-committed', change => { if (outlineCurrent()) listener(change) }) : null,
        collaborationUsers: readable ? this.collaborationUsers : [],
        currentUser: actor?.id ? {
          id: actor.id, name: profile?.name || '我',
          ...(Number.isSafeInteger(profile?.documentChatCount) && profile.documentChatCount >= 0 ? { documentChatCount: profile.documentChatCount } : {}),
          ...(typeof profile?.organization === 'string' && profile.organization.trim() ? { organization: profile.organization.trim() } : {}),
          ...(profile?.verified === true ? { verified: true } : {}),
        } : null,
        homeEnabled: hostNavigation('home'),
        headerCreate: hostNavigation('create') && Array.isArray(this.onDocumentAction.supportedCreateTypes) &&
          this.createMenuRows.some(row => row.enabled && this.onDocumentAction.supportedCreateTypes.includes(row.id)),
        profileEnabled: hostNavigation('profile') && !!actor?.id,
        hostCreateEnabled: this.versionPreviewPageId
          ? hostNavigation('create') && this.createMenuRows?.some(row => row.kind === 'item' && row.enabled) === true
          : !Array.isArray(this.onDocumentAction?.supportedActions) || hostNavigation('create'),
        membersEnabled: readable && typeof this.toggleSharePopover === 'function',
        membersLabel: sharePopup ? '分享' : (this.shareEntryLabel || '分享只读链接'),
        membersText: sharePopup ? '分享' : (this.shareEntryLabel || '分享只读链接'),
        membersHasPopup: sharePopup,
        membersHint: this.sharePopoverOpen ? '' : membersHint,
        membersExpanded: sharePopup && this.sharePopoverOpen === true,
        referenceMobileMenu: true,
        mobileShortcutCapabilities: Object.fromEntries(['add-navigation', 'floating-window', 'offline'].map(action => [action, hostNavigation(action)])),
        libraryEnabled: typeof this.session?.getProvider === 'function' && !!captureDocumentSearchScope(this),
        currentDocumentId,
        outlineOpen: this.outlineOpen,
        outlineVisible: this.outlineAvailable,
        outlineItems: this.outlineItems || [], outlinePending: this.outlinePending, activeHeading: this.activeHeading,
        documentContent: readable ? this.editor?.view.dom : null,
        headingElement: pos => outlineCurrent() ? this.editor?.view.nodeDOM(pos) : null,
        onOutlineHeading: pos => { if (outlineCurrent()) this.jumpHeading?.(pos) },
        onOutlineStart: () => { if (outlineCurrent()) this.jumpDocumentStart?.() },
        mobileHostHandler: this.onDocumentAction,
        mobileOpenInAppLabel: this.onDocumentAction?.openInAppLabel,
        mobileAuthority: this.session?.getProvider?.('authorization'),
        mobileContextKey: [this.session?.documentId, actor?.id, this.session?._identityGeneration, this.session?._privateIdentityGeneration, this.session?._authorizationGeneration, readable].join('|'),
        headerVisible: layout.headerVisible !== false,
        // 已存版本整页预览态：顶栏换 `当前版本：<名> ⌄` + 「回到源文档」「复制版本链接」。
        versionPreview: this.versionPreviewTopBar || null,
        // 翻译态：顶栏四控件 + 语言下拉（FR-616~621）；缺省由 topBar.js 容错。
        translationMode,
        stackToolbar: layout.titleBarFixed && layout.toolbarFixed,
        title: this.localTitle,
        titleLength: this.titleLength,
        titleReadonly: this.independentTitle && !this.session?.can('canCreateVersion'),
        importing: this.importing,
        readonly: this.effectiveReadonly,
        mode: this.mode,
        modeVisible: this.modesConfig.visible,
        modeLabel: this.modeLabel,
        modeIcon: this.modeIcon,
        modeOptions: this.modeOptions,
        // `modes.allow` 只剩一项时顶栏按钮退化成静态文字（不弹菜单、不显示 caret）。
        modeSwitchable: this.modeSwitchable,
      }
    },
    async useDocumentTemplate(intent) {
      if (this.topbarMoreBusy || !intent?.enabled || this.versionPreviewPageId) return false
      const { provider, source, authorization } = intent
      const desktop = feishuDesktop(this)
      const session = this.session, documentId = session?.documentId
      if (!provider || !session) return false
      const owns = () => !this._isDestroyed && !this._isBeingDestroyed && this.session === session &&
        session.documentId === documentId && provider === session.getProvider?.('documentBusiness') &&
        source === JSON.stringify([documentId, session.user?.id, session._privateIdentityGeneration])
      const valid = () => owns() && (!desktop || feishuDesktop(this)) && this.nativeScopeValid !== false && !this.versionPreviewPageId &&
        session.can?.('canView') === true && authorization === session._authorizationGeneration
      if (!valid()) return false
      const previous = provider.getPending?.()[0]
      const stored = this._templateUse?.provider === provider && this._templateUse?.source === source ? this._templateUse : null
      const pendingTemplateId = stored?.operationId ?? provider.getPendingTemplate?.()
      const recoveryId = stored?.newDocId && (!stored.url || stored.authorization !== authorization) ? stored.newDocId : null
      if (intent.retry ? (!previous || previous.kind !== 'duplicate' || intent.operationId !== previous.operationId ||
          pendingTemplateId !== previous.operationId) : !!previous) return false
      if (intent.retryOpen ? (!recoveryId || intent.newDocId !== recoveryId) : !!recoveryId) return false
      const notice = (message, tone = 'info') => { if (valid()) this.showDocumentToast?.(message, tone) }
      this.topbarMoreBusy = true
      try {
        let newDocId = recoveryId
        if (!newDocId) {
          let receipt
          if (previous) {
            this._templateUse = { provider, source, operationId: previous.operationId }
            receipt = await provider.query(previous.operationId)
          }
          else {
            const state = currentBusinessState(this, await provider.load())
            if (!valid()) return false
            if (state?.status !== 'active' || state.isTemplate !== true || state.capabilities?.canDuplicate !== true) {
              notice('模板状态或创建权限已变化。')
              return false
            }
            const folders = await provider.folders()
            const home = folders.find(folder => folder.canWrite === true && folder.parentId === null &&
              (folder.kind === 'personal' || folder.kind === undefined && /^home-[a-f0-9]{40}$/.test(folder.id)))
            const latest = currentBusinessState(this, provider.getState())
            if (!valid()) return false
            if (latest?.status !== 'active' || latest.isTemplate !== true || latest.capabilities?.canDuplicate !== true ||
                latest.revision !== state.revision || latest.ownerId !== state.ownerId || latest.contentRevision !== state.contentRevision ||
                latest.epoch !== state.epoch || provider.getPending?.().length) {
              notice('文档状态已更新，请核对后再使用模板。')
              return false
            }
            if (!home) {
              notice('当前没有可写的个人文档目录。')
              return false
            }
            const operationId = 'business-' + Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
            this._templateUse = { provider, source, operationId }
            const command = { kind: 'duplicate', operationId, expectedRevision: latest.revision,
              folderId: home.id, name: latest.title.trim().slice(0, 100) || '新文档',
              sourceEpoch: latest.epoch, sourceRevision: latest.contentRevision }
            receipt = typeof provider.executeTemplate === 'function' ? await provider.executeTemplate(command) : await provider.execute(command)
          }
          if (!owns()) return false
          if (receipt?.status !== 'committed' || receipt.kind !== 'duplicate' || receipt.operationId !== this._templateUse?.operationId) {
            notice('创建结果待确认，请查询上次创建。')
            return false
          }
          newDocId = receipt.newDocId
          this._templateUse = { provider, source, newDocId }
        }
        if (!valid()) return false
        const here = this.$el.ownerDocument.defaultView.location
        let url
        try {
          const raw = newDocId !== documentId && provider.getDocumentUrl?.(newDocId)
          if (raw) url = new URL(raw, here.href)
        } catch { /* The acknowledged document remains available for route recovery. */ }
        if (!url || url.origin !== here.origin || !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
            url.href === here.href || /^\/editor\/(?:v1|integration)\//.test(url.pathname)) {
          notice('新文档已创建，打开地址暂时不可用。')
          return false
        }
        this._templateUse = { provider, source, authorization, newDocId, url: url.href }
        notice('新文档已创建', 'success')
        return true
      } catch (error) {
        if (error?.code === 'BUSINESS_TEMPLATE_NOT_SUBMITTED') {
          notice('上次操作未提交，可以重新使用该模板。')
          return false
        }
        if (error?.code === 'PG_BUSINESS_CONFLICT') {
          try { await provider.load() } catch { /* Preserve the last authorized state for the next read. */ }
        }
        notice(provider.getPending?.()[0]?.operationId === this._templateUse?.operationId && this._templateUse?.operationId
          ? '创建结果待确认，请查询上次创建。' : '暂时无法使用该模板，请确认正文已同步后重试。')
        return false
      } finally {
        this.topbarMoreBusy = false
      }
    },
    async onMobileHeaderAction(action) {
      if (this.nativeScopeValid === false || this._isDestroyed || this._isBeingDestroyed || !['home', 'profile', 'open-in-app', 'report', 'add-navigation', 'floating-window', 'offline'].includes(action) || (this.session && this.session.can?.('canView') !== true) || !supportsDocumentAction(this, action)) return false
      const actorId = (this.session ? this.session.user?.id : this.user?.id) ?? null
      if (action === 'profile' && !actorId) return false
      const handler = this.onDocumentAction
      const session = this.session, documentId = session?.documentId, identity = session?._identityGeneration, privateIdentity = session?._privateIdentityGeneration, authorization = session?._authorizationGeneration, authority = session?.getProvider?.('authorization')
      try {
        const value = await handler(Object.freeze({ action, documentId: session?.documentId ?? null, actorId, source: 'mobile-header' }))
        return this.nativeScopeValid !== false && !this._isDestroyed && !this._isBeingDestroyed && this.session === session && session?.documentId === documentId && this.onDocumentAction === handler && session?._identityGeneration === identity && session?._privateIdentityGeneration === privateIdentity && session?._authorizationGeneration === authorization && session?.getProvider?.('authorization') === authority &&
          (!session || session.can?.('canView') === true && session.user?.id === actorId) && (['home', 'profile'].includes(action) || value === true)
      } catch (_) { return false }
    },
    mobileLibraryScope() { return captureDocumentSearchScope(this) },
    async mobileLibraryDirectory() {
      const scope = captureDocumentSearchScope(this), handler = this.onDocumentAction
      if (!scope || !supportsDocumentAction(this, 'list-knowledge-library')) return null
      const value = await handler(Object.freeze({ action: 'list-knowledge-library', documentId: this.session.documentId, actorId: this.session.user?.id ?? null }))
      if (!scope.current() || handler !== this.onDocumentAction) throw new Error('LIBRARY_CONTEXT_CHANGED')
      return value
    },
    async openMobileLibraryDocument(id, options) {
      const scope = captureDocumentSearchScope(this)
      if (!scope) return false
      if (id === this.session.documentId && options?.newTab !== true) {
        if (scope.current() && options?.blockId) {
          const element = this.editor.storage?.larkDoc?.projection?.revealBlockId?.(options.blockId)
            || [...this.editor.view.dom.querySelectorAll('[data-block-id]')].find(node => node.dataset.blockId === options.blockId)
          element?.scrollIntoView?.({ block: 'center' })
        }
        return scope.current()
      }
      return openCommentDocumentTarget(this, id, { reportError: false, newTab: options?.newTab, blockId: options?.blockId })
    },

    /**
     * 工具栏 state —— 与 `ToolbarBar.vue` 的模板表达式逐条对应。
     *
     * 注意三处**条件不是单字段**，照抄模板：
     * - `insert` 分组的 `v-if` 是 `insert || tables || ai` 三者取或；
     * - 图表按钮要 `toolbarEnabled('insert')` **且** `features.diagram`；
     * - 「文档操作」按钮要 `!headerVisible` **且** 宿主真的传了 `header-actions` 插槽。
     */
    buildToolbarState() {
      const layout = this.larkDocConfig.layout
      const headerActions = !this.larkDocConfig.layout.headerVisible && !!this._moreHeaderActionsVisible
      const fullscreenFiles = this.fullscreen && this._hasFileActions
      const filesInMore = fullscreenFiles && this.collapsedGroups.includes('fileActions')
      const moreVisible = headerActions || filesInMore || this.collapsedGroups.some(group => group !== 'fileActions')
      const docOps = !layout.headerVisible && layout.documentActions === 'separate' && !!this.$slots['header-actions']

      const marks = this.visibleMarks
      const active = {}
      marks.forEach((item) => { active[item.id] = this.isActive(item.id) })
      ;['link', 'table', 'taskList', 'orderedList', 'bulletList', 'codeBlock', 'blockquote'].forEach(id => { active[id] = this.isActive(id) })

      return {
        groups: {
          history: this.toolbarEnabled('history'),
          headings: this.toolbarEnabled('headings'),
          marks: this.toolbarEnabled('marks'),
          textStyle: this.toolbarEnabled('textStyle'),
          blockStyle: this.toolbarEnabled('blockStyle'),
          insert: this.toolbarEnabled('insert') || this.toolbarEnabled('tables') || this.toolbarEnabled('ai'),
        },
        readonly: this.effectiveReadonly,
        compactHeader: this.compactHeader,
        collapsed: this.collapsedGroups,
        alignNames: this.alignNames,
        heading: {
          open: this.headingOpen,
          label: this.currentBlockLabel,
          level: this.headingActiveLevel,
          style: this.headingStyle,
        },
        marks,
        active,
        linkAllowed: this.linkCommandEnabled?.() !== false,
        textStyle: this.appliedTextStyle,
        colorOpenFor: this.colorPaletteOpen,
        options: {
          fontFamily: this.fontFamilyOptions,
          fontSize: this.fontSizeOptions,
          lineHeight: this.lineHeightOptions,
          widthMode: this.widthModeOptions,
        },
        indent: {
          level: this.blockIndentLevel(),
          canIncrease: this.canIncreaseIndent(),
        },
        features: {
          insert: this.toolbarEnabled('insert'),
          tables: this.toolbarEnabled('tables'),
          codeBlocks: isCommandEnabled(this.larkDocConfig, 'code', 'codeBlocks'),
          blockquote: isCommandEnabled(this.larkDocConfig, 'blockquote'),
          diagram: this.toolbarEnabled('insert') && isCommandEnabled(this.larkDocConfig, 'diagram', 'diagram'),
          ai: this.toolbarEnabled('ai'),
          search: this.toolbarEnabled('search'),
          outline: this.outlineAvailable && this.toolbarEnabled('outline'),
          viewModes: this.toolbarEnabled('viewModes'),
          // `modes.allow` 不含 read 时，「阅读模式」按钮没有意义（点了也不会切）→ 一并隐藏。
          read: !this.compactHeader && this.modesConfig.allow.indexOf('read') >= 0,
          shortcuts: this.toolbarEnabled('shortcuts'),
          docOps,
        },
        table: { open: !!this.tablePicker && !this.effectiveReadonly && this.toolbarEnabled('tables') },
        diagram: {
          open: this.diagramMenuOpen && !this.effectiveReadonly && this.toolbarEnabled('insert') && isCommandEnabled(this.larkDocConfig, 'diagram', 'diagram'),
          style: this.diagramMenuStyle,
          types: this.diagramTypes,
        },
        view: {
          reading: this.reading,
          fullscreen: this.fullscreen,
          slides: this.slides,
          outlineOpen: this.outlineOpen,
        },
        widthMode: this.widthMode,
        headerMenu: { open: this.headerMenuOpen, style: this.headerMenuStyle },
        fileActions: this._workspaceFileActions,
        filesInline: fullscreenFiles && !filesInMore,
        more: {
          visible: moreVisible,
          headerActions,
          files: filesInMore,
          open: moreVisible && this.moreMenuOpen,
          // `visibleToolbarSections` 是 computed，而里面的 `isActive()` 读编辑器实时
          // state（非响应式）—— 缓存值在选区变化后是旧的。所以只在弹层打开时取：
          // 打开动作一定会让 `moreMenuOpen` 变化并重新触发本方法，而弹层内的勾选态
          // 只会随「点某一项」变化，那一下本来就会关掉弹层。
          sections: this.moreMenuOpen ? this.visibleToolbarSections : [],
          style: this.moreMenuStyle,
        },
      }
    },
  },
  beforeDestroy() {
    // mixin 的 `beforeDestroy` 早于组件自身的 `beforeDestroy`：这时 editor 还活着，
    // 拆 DOM 不会读到已置空的 `this.editor`。
    this.destroyToolbarBar()
    this.destroyTopBar()
  },
}
