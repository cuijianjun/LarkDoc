/**
 * popover、权限 Dialog、加密链接与密码、复制与提示 —— capability 投影、弹窗开关、
 * 权限项读写、密码规则状态机、剪贴板与 toast。
 *
 * 从 `shareMixin.js` 原样搬出，方法体一行未改；以对象展开并入 `methods`。
 */

/* global globalThis */
import { LINK_PERM_OPTIONS, SHARE_POPOVER, SHARE_TOAST, SHARE_TOAST_TEXTS, buildShareLinkText, buildShareClipboardText, readCapability, capabilityUiState, isPasswordValid, SHARE_KEEP_OPEN_SELECTORS, unresolvedInvitation } from './shareModel'

export const shareDialogMethods = {
    // —— 权限读取（唯一入口，禁止在模板里直接读 session 字段）——
    shareCan(key) {
      return readCapability(this.session, key)
    },
    /** 取一项 capability 的 UI 落值（B24 逐条）。 */
    shareCapabilityState(key) {
      return capabilityUiState(this.session, key)
    },
    /** 置灰样式：有权限返回 null，无权限返回统一置灰视觉（保留 pointer-events）。 */
    shareGrayStyle(key) {
      return capabilityUiState(this.session, key).style
    },

    // —— 一级 popover ——
    /** 阅读者直接复制链接，编辑者可打开精简分享面板。 */
    toggleSharePopover(event) {
      if (!this.shareCan('canView')) return
      const canManage = this.shareCan('canManagePermission')
      if (!canManage && !this.shareCan('canEdit')) {
        this.copyShareLink()
        return
      }
      if (this.sharePopoverOpen) {
        this.closeSharePopover()
        return
      }
      this.closeOtherTopbarPopups?.('share')
      this.positionSharePopover(event?.currentTarget)
      this.shareLimitedMode = !canManage
      this.sharePopoverOpen = true
      if (canManage) {
        void this.loadShareLink()
        void this.loadShareMembers()
      }
    },
    positionSharePopover(anchor) {
      if (!anchor) {
        const anchors = this.$refs.root?.querySelectorAll('.lark-doc-mobile-members, .lark-doc-share-entry')
        anchor = Array.from(anchors || []).find(node => node.getBoundingClientRect().width > 0)
      }
      const bounds = anchor?.getBoundingClientRect?.()
      const rect = bounds?.width > 0 ? bounds : null
      // 实测 popover @(596,52)、按钮本体 @(996,16) 80×32 ⇒ 顶边 = 按钮底边 + 4，
      // 右缘与按钮右缘**对齐**（1076 = 996+80），故 `right` 直接用视口宽减按钮右缘。
      const viewportWidth = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 0
      this.sharePopoverAnchor = rect ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width } : null
      this.sharePopoverPos = {
        top: rect ? rect.bottom + 4 : 52,
        right: rect ? Math.min(Math.max(8, viewportWidth - rect.right), Math.max(8, viewportWidth - SHARE_POPOVER.width - 8)) : 436,
      }
    },
    sharePopoverStyle() {
      if (typeof window !== 'undefined' && window.innerWidth <= 760) {
        const anchor = this.sharePopoverAnchor
        const top = Math.round(Math.min(anchor ? anchor.bottom + 6 : 54, Math.max(8, window.innerHeight - Math.min(329, window.innerHeight - 68) - 8)))
        return { left: '24px', right: '0px', top: `${top}px`, bottom: '' }
      }
      return { left: '', bottom: '', top: `${this.sharePopoverPos.top}px`, right: `${this.sharePopoverPos.right}px` }
    },
    onShareViewportResize() {
      if (this.sharePopoverOpen || this.collaboratorManageOpen || this.collaboratorAddOpen) {
        this.positionSharePopover()
        this.refreshOverlays?.()
      }
    },
    closeSharePopover() {
      this.sharePopoverOpen = false
      this.shareLimitedMode = false
      this.resetShareLink()
      this.closePermissionDialog()
      this.closeCollaboratorManage()
      this.closeShareQrCode()
      const keepInvitation = unresolvedInvitation(this.shareInvitation)
      // Reads may be discarded on dismissal; an unresolved write must retain its query guard.
      this.clearShareReads?.({ keepInvitation })
    },
    /** 点外部关闭。权限 Dialog 打开时**不收 popover**（04 §4.1.1 ①：两层叠加）。 */
    onSharePointerDown(event) {
      if (!this.sharePopoverOpen && !this.collaboratorManageOpen && !this.collaboratorAddOpen) return
      const target = event.target
      if (!target || typeof target.closest !== 'function') return
      for (let i = 0; i < SHARE_KEEP_OPEN_SELECTORS.length; i += 1) {
        if (target.closest(SHARE_KEEP_OPEN_SELECTORS[i])) return
      }
      this.closeSharePopover()
    },
    /** Esc 逐层收（互斥链，一次只收一层）：改密 → 提示 → 权限 → 添加协作者 → 管理协作者 → popover。 */
    onShareWindowKeydown(event) {
      if (!event || event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return
      if (this.passwordDialogOpen) this.closePasswordDialog()
      else if (this.secureLinkConfirmOpen) this.cancelSecureLinkConfirm()
      else if (this.passwordSettingsOpen) this.closePasswordSettings()
      else if (this.permissionDialogOpen) this.closePermissionDialog()
      else if (this.collaboratorAddOpen) this.closeCollaboratorAdd()
      else if (this.collaboratorManageOpen) this.backFromCollaboratorManage()
      else if (this.shareQr) this.closeShareQrCode()
      else if (this.sharePopoverOpen) this.closeSharePopover()
    },

    // —— 协作者二级弹窗（04 §4.2.3）——
    openCollaboratorManage() {
      if (!this.shareCan('canView') || !this.shareCan('canManagePermission')) return
      if (!this.sharePopoverOpen) this.positionSharePopover()
      this.collaboratorManageOpen = true
      this.collaboratorAddOpen = false
      void this.loadShareMembers()
    },
    backFromCollaboratorManage() {
      if (!this.collaboratorManageOpen) return
      this.closeCollaboratorManage()
      if (this.sharePopoverOpen || !this.shareCan('canView') || !this.shareCan('canManagePermission')) return
      this.sharePopoverOpen = true
      void this.loadShareLink()
      if (this.shareMembers.status !== 'ready') void this.loadShareMembers()
    },
    closeCollaboratorManage() {
      this.collaboratorManageOpen = false
      this.collaboratorAddOpen = false
      if (this.shareInvitation?.changeMember) this.cancelShareInvitation()
    },
    openCollaboratorAdd() {
      if (this.shareInvitation?.changeMember && unresolvedInvitation(this.shareInvitation)) return false
      if (this.shareInvitation?.changeMember) this.cancelShareInvitation()
      if (!this.shareCan('canView') || !this.shareCan('canManagePermission')) return false
      if (this.permissionDialogOpen) this.closePermissionDialog()
      if (!this.sharePopoverOpen && !this.collaboratorManageOpen) this.positionSharePopover()
      this.collaboratorAddOpen = true
    },
    closeCollaboratorAdd() {
      this.collaboratorAddOpen = false
      this.cancelShareInvitation()
    },

    // —— 二级权限 Dialog ——
    openPermissionDialog() {
      // 降级形态连二级面板都没有，这里再挡一次（入口已经不弹 popover，防的是外部直调）。
      if (!this.shareCan('canView') || !this.shareCan('canManagePermission')) return
      this.permissionDialogOpen = true
      if (!this.sharePolicy.operationId) void this.loadSharePolicy()
      if (!this.shareLinkState && !this.shareLinkBusy) void this.loadShareLink()
    },
    closePermissionDialog() {
      this.permissionDialogOpen = false
      this.secureLinkConfirmOpen = false
      this.passwordSettingsOpen = false
      this.passwordDialogOpen = false
      this.passwordDraft = ''
      if (!this.sharePopoverOpen) this.resetShareLink()
    },
    /** 邀请输入框。受控写法：模板 `:value` + `@input`，不引 v-model（本仓统一口径）。 */
    setShareInviteQuery(value) {
      if (unresolvedInvitation(this.shareInvitation)) return
      this.shareInviteQuery = String(value == null ? '' : value)
      clearTimeout(this._shareDirectoryTimer)
      if (this._shareReadTokens) delete this._shareReadTokens.directory
      this.shareDirectory = { status: 'idle', items: [], error: '' }
      if (this.shareInviteQuery.trim()) this._shareDirectoryTimer = setTimeout(() => this.searchShareDirectory(), 250)
    },
    /** 一级 popover 的链接权限下拉。 */
    setShareLinkPerm(value) {
      if (!LINK_PERM_OPTIONS.includes(value) || !this.shareLinkWritable) return null
      return this.shareLinkAction('permission', value)
    },
    toggleAdvancedSettings() {
      this.permissionAdvancedOpen = !this.permissionAdvancedOpen
    },

    // —— 加密链接状态机（⑤-1 / ⑤-10）——
    /**
     * 点复选框。**开启**要走「提示」二次确认（⑤-1 步 1→2），**关闭**是直接回落
     * （04 只记了开启弹确认，关闭只写「`link_share_entity` 回落到普通枚举」）。
     */
    toggleSecureLink() {
      if (!this.shareLinkWritable) return null
      return this.shareLinkAction('toggle')
    },
    confirmSecureLink() {
      if (!this.secureLinkConfirmOpen || !this.shareLinkWritable || !this.shareLinkState?.cryptoReady) return null
      return this.shareLinkAction('confirm')
    },
    /** 「取消」= 丢弃：复选框回到未勾选，密码区不长出来。 */
    cancelSecureLinkConfirm() {
      this.secureLinkConfirmOpen = false
    },
    applySecureLink(on) {
      if (!this.shareLinkWritable || on && !this.shareLinkState?.cryptoReady) return null
      return on ? this.confirmSecureLink() : this.shareLinkAction('save', { enabled: false })
    },

    // —— 修改密码弹窗（⑤-5 / ⑤-9）——
    openPasswordDialog() {
      if (!this.shareLinkWritable || !this.shareLinkState?.enabled || !this.shareLinkState?.cryptoReady) return
      this.passwordDraft = ''
      this.passwordDialogOpen = true
    },
    /** 取消即丢弃：密码值不变（⑤-10 `k_afterCancel`）。 */
    closePasswordDialog() {
      this.passwordDialogOpen = false
      this.passwordDraft = ''
    },
    setPasswordDraft(value) {
      if (!this.passwordDialogOpen || !this.shareLinkWritable) return
      this.passwordDraft = String(value == null ? '' : value)
    },
    randomizePasswordDraft() {
      if (!this.passwordDialogOpen || !this.shareLinkWritable) return null
      return this.shareLinkAction('random')
    },
    /**
     * 保存。按钮恒可点，非法输入**在提交时静默拦截**：弹窗不关、密码值不变、
     * 不做 shake，只出橙色 warning toast（⑤-9）。
     */
    saveSharePassword() {
      if (!this.passwordDialogOpen || !this.shareLinkWritable || !this.shareLinkState?.enabled || !this.shareLinkState.cryptoReady) return false
      if (!isPasswordValid(this.passwordDraft)) {
        this.showShareToast('warning', SHARE_TOAST_TEXTS.invalidPassword)
        return false
      }
      return this.shareLinkAction('password', this.passwordDraft)
    },

    // —— 底部渠道（web-scripts/279-33888.b3a2968c.js 真实 handler 口径）——
    /** `handleWechat` / `handleQrcode` / `handlePasswordSetting` 进入各自面板。
     *  用户口径只保留这三枚：飞书会话 logo 与订阅号紫星连同功能一起去掉。 */
    async shareViaChannel(id) {
      if (!this.shareCan('canView')) return false
      if (id === 'wechat' || id === 'qrcode') return this.showShareQrCode(id)
      if (id === 'secure') return this.handleSharePasswordSetting()
      return false
    },
    async handleSharePasswordSetting() {
      if (this.larkDocConfig?.shareMethodConfig?.passwordSharingEnabled === false || !this.shareLinkWritable || !this.shareLinkState?.cryptoReady) return false
      this.passwordSettingsOpen = true
      if (!this.shareLinkState.enabled) await this.toggleSecureLink()
      return true
    },
    closePasswordSettings() {
      this.passwordSettingsOpen = false
      this.closePasswordDialog()
      this.cancelSecureLinkConfirm()
    },
    closeShareQrCode() { this._shareQrRequest = null; this.shareQr = null },
    enableShareQrPublicRead() {
      if (!this.shareQr || !this.shareLinkWritable || this.shareLinkState?.audience !== 'collaborators') return false
      return this.shareLinkAction('save', { audience: 'public', permission: 'read' })
    },

    // —— 复制 ——
    /** 复制链接 + 密码（⑤-4 两个入口行为完全等价：复制按钮 / 点密码值本体）。 */
    copyLinkAndPassword() {
      return this.copyManagedShareLink('copy-password')
    },
    /** 协作者复制普通文档地址，管理者可以复制已配置的公开链接。 */
    copyShareLink() {
      if ((this.sharePopoverOpen || this.permissionDialogOpen) && this.shareCan('canManagePermission')) return this.copyManagedShareLink('copy')
      return this.copyReadonlyDocumentLink()
    },
    async copyManagedShareLink(action) {
      const { current } = this.remoteShareScope()
      if (!current()) return false
      let withPassword = false
      let access
      try {
        await this.writeShareClipboard(async () => {
          const data = await this.shareLinkAction(action)
          if (!current() || !data?.url) return null
          withPassword = !!data.password
          const audience = { public: '', tenant: '本组织内', partner: '本组织及关联组织内' }
          access = Object.hasOwn(audience, data.audience)
            ? `${audience[data.audience]}获得链接${withPassword ? '和密码' : ''}的人可${data.permission === 'edit' ? '编辑' : '阅读'}`
            : '已有文档权限的人可访问'
          return withPassword ? buildShareClipboardText(data.url, data.password) : buildShareLinkText(data.url)
        }, current)
        if (current()) this.showShareToast('success', `${withPassword ? '链接和密码已复制' : SHARE_TOAST_TEXTS.copiedLink}，${access}。`)
        return true
      } catch { if (current()) this.showShareToast('warning', this.shareLinkError || '链接未能复制，请重试。'); return false }
    },
    async copyReadonlyDocumentLink() {
      const scope = this.remoteShareScope(), provider = scope.provider
      const current = () => scope.owner() && this.shareCan('canView') && provider?.isRemote === true
      if (!current() || typeof this.session?.getShareLink !== 'function') { this.showShareToast('warning', '文档链接服务尚未接入，当前不可用。'); return false }
      try {
        await this.writeShareClipboard(async () => {
          const url = await scope.session.getShareLink()
          return current() ? buildShareLinkText(url) : null
        }, current)
        if (current()) this.showShareToast('success', SHARE_TOAST_TEXTS.copiedLink)
        return true
      } catch { if (current()) this.showShareToast('warning', '链接未能复制，请重试。'); return false }
    },
    async writeShareClipboard(loadText, current) {
      const clipboard = this.shareClipboardWriter()
      // Safari requires write() to start while handling the user gesture.
      const text = loadText()
      if (typeof globalThis.ClipboardItem === 'function' && typeof clipboard?.write === 'function') {
        const blob = text.then(value => {
          if (!current() || typeof value !== 'string' || !value) throw new Error('share link unavailable')
          return new Blob([value], { type: 'text/plain' })
        })
        blob.catch(() => {})
        await clipboard.write([new globalThis.ClipboardItem({ 'text/plain': blob })])
      } else {
        const value = await text
        if (!current() || !value || !clipboard?.writeText) throw new Error('clipboard unavailable')
        await clipboard.writeText(value)
      }
    },
    /** 文档链接：宿主赋值优先，缺省取当前地址。 */
    shareDocumentLink() {
      if (this.shareLink) return this.shareLink
      return typeof window !== 'undefined' && window.location ? window.location.href : ''
    },
    copyShareText(text) {
      const clipboard = this.shareClipboardWriter()
      if (clipboard && typeof clipboard.writeText === 'function') {
        return clipboard.writeText(text).then(() => true).catch(() => this.copyShareTextFallback(text))
      }
      return Promise.resolve(this.copyShareTextFallback(text))
    },
    /** 拆成方法是为了让 http 页面（非安全上下文）与单测都能替换剪贴板实现。 */
    shareClipboardWriter() {
      return typeof navigator !== 'undefined' && navigator.clipboard ? navigator.clipboard : null
    },
    /** 兜底路径：textarea + execCommand（与 `revisionMixin.copyRevisionAnchorFallback` 同写法）。 */
    copyShareTextFallback(text) {
      let area
      try {
        area = document.createElement('textarea')
        area.value = text
        area.setAttribute('readonly', 'readonly')
        area.style.position = 'fixed'
        area.style.top = '-1000px'
        document.body.appendChild(area)
        area.select()
        return document.execCommand('copy') === true
      } catch (error) {
        return false
      } finally { area?.remove() }
    },

    // —— toast ——
    showShareToast(kind, text) {
      this.hideShareToast()
      this.shareToast = { kind, text }
      this._shareToastTimer = setTimeout(() => this.hideShareToast(), SHARE_TOAST.duration)
    },
    hideShareToast() {
      if (this._shareToastTimer) {
        clearTimeout(this._shareToastTimer)
        this._shareToastTimer = null
      }
      this.shareToast = null
    },

    // —— 只读遮罩 ——
    /**
     * 「申请权限」按钮。04 §4.1.1 ⑥ 明写申请流程**诚实未采**（需双账号），
     * 所以这里只把点击抛给宿主，不自造审批流。
     */
    requestShareAccess() {
      try { if (this.openDocumentAccessRequests?.() === true) return true }
      catch { this.showShareToast?.('warning', '权限申请入口暂不可用。'); return false }
      if (typeof this.onRequestAccess === 'function') return this.onRequestAccess()
      return false
    },
}
