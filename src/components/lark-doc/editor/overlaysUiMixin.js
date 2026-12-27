/**
 * overlaysUiMixin — 分享 / 导出浮层原生化接线层（阶段 5 批次 5）。
 *
 * shareMixin / exportMixin 继续持有全部状态和业务动作；这里仅把响应式状态
 * 平铺成原生渲染器需要的 state，并负责监听与销毁。
 */
import { createDocumentOverlays } from '../../../ui/overlays'
import { createShareEntry } from '../../../ui/shareEntry'
import { createNotifications } from '../../../ui/notifications'
import { watermarkAttributes } from '../../../core/policy/output'

const refresh = 'refreshOverlays'
const deepRefresh = { deep: true, handler: refresh }

export default {
  watch: {
    imageShare: deepRefresh,
    larkDocConfig: deepRefresh,
    sharePopoverOpen: refresh,
    sharePopoverPos: deepRefresh,
    permissionDialogOpen: refresh,
    sharePolicy: refresh,
    collaboratorManageOpen: refresh,
    collaboratorAddOpen: refresh,
    permissionAdvancedOpen: refresh,
    secureLinkEnabled: refresh,
    secureLinkPassword: refresh,
    secureLinkConfirmOpen: refresh,
    passwordSettingsOpen: refresh,
    passwordDialogOpen: refresh,
    passwordDraft: refresh,
    shareToast: deepRefresh,
    shareInviteQuery: refresh,
    shareMembers: deepRefresh,
    shareDirectory: deepRefresh,
    shareInvitation: deepRefresh,
    shareLinkPerm: refresh,
    shareLinkState: deepRefresh,
    shareLinkBusy: refresh,
    shareLinkPending: refresh,
    shareLinkError: refresh,
    session: refresh,
    exportOpen: refresh,
    exportFormat: refresh,
    exportScope: refresh,
    exportToast: refresh,
    exportBusy: refresh,
    exportRoute: refresh,
    exportPendingOperationId: refresh,
    exportCanExport: refresh,
    exportSubmitDisabled: refresh,
    outputWatermarkAttrs: deepRefresh,
    notifyOpen: refresh,
    notifyStyle: deepRefresh,
    notifyItems: deepRefresh,
    notifyMuted: refresh,
    notifyLoading: refresh,
    notifyWriting: refresh,
    notifyLoadError: refresh,
    notifyHasMore: refresh,
    notifyHistoryLoading: refresh,
    notifyHistoryError: refresh,
    notifyOpeningId: refresh,
    notifyActionError: refresh,
    notifyPendingId: refresh,
    notifyContext: refresh,
    shareEntryMode: refresh,
    shareViewMaskVisible: refresh,
    shareQr: refresh,
  },
  methods: {
    mountOverlays() {
      if (this._overlaysUi) return
      const host = this.$refs.overlayHost
      if (!host) return
      const handlers = this.overlaysHandlers()
      this._shareEntryUi = createShareEntry({ host, handlers })
      this._overlaysUi = createDocumentOverlays({ host, handlers })
      this._notificationsUi = createNotifications({ host, handlers: {
        onToggleMute: () => this.toggleNotifyMute(),
        onMarkAllRead: () => this.markAllNotifyRead(),
        onOpenItem: id => this.openNotification(id),
        // 灰卡里「查看剩余 N 条评论」——飞书这里进的是评论历史弹层（`onScrollHistoryComment`）。
        onOpenHistory: event => this.openCommentHistory(event),
        onLoadMore: () => this.loadMoreNotifications(),
        onClose: restoreFocus => this.closeNotify(restoreFocus),
        onQueryPending: () => this.queryPendingNotification(),
      }, onReady: () => {
        if (this.notifyOpen && this.notifyCurrent(this.notificationContext())) this.measureNotify()
      } })
      window.addEventListener('keydown', this.onColdOverlayKeydown, true)
      this.refreshOverlays()
    },
    destroyOverlays() {
      window.removeEventListener('keydown', this.onColdOverlayKeydown, true)
      this._shareEntryUi?.destroy(); this._shareEntryUi = null
      if (this._notificationsUi) this._notificationsUi.destroy()
      this._notificationsUi = null
      if (this._overlaysUi) this._overlaysUi.destroy()
      this._overlaysUi = null
    },
    onColdOverlayKeydown(event) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || this.editor?.view?.composing
        || this._isDestroyed || this._isBeingDestroyed || !this.$refs.root?.contains(event.target)) return
      if (this.notifyOpen && this.notifyFocusOnOpen !== false && !this._notificationsUi?.el && this.notifyCurrent(this.notificationContext())) {
        event.preventDefault(); event.stopPropagation(); this.closeNotify(true)
      } else if (this.imageShare && !this._overlaysUi?.el) {
        event.preventDefault(); event.stopPropagation(); this.closeImageShareDialog()
      }
    },
    overlaysHandlers() {
      return {
        onLoadError: () => { this.error = '面板暂时无法打开，请关闭后重试' },
        onImageShareClose: () => this.closeImageShareDialog(),
        onImageShareQuery: query => this.searchImageShareRecipients(query),
        onImageShareRecipient: (id, kind) => this.toggleImageShareRecipient(id, kind),
        onImageShareMessage: message => this.setImageShareMessage(message),
        onImageShareSend: () => this.submitImageShare(),
        onRequestAccess: () => this.requestShareAccess(),
        onToggleSharePopover: (event) => this.toggleSharePopover(event),
        onOpenPermissionDialog: () => this.openPermissionDialog(),
        onOpenCollaboratorManage: () => this.openCollaboratorManage(),
        onPrepareShareMemberChange: id => this.prepareShareMemberChange(id),
        onSubmitShareMemberRemoval: () => this.submitShareInvitation(true),
        onBackFromCollaboratorManage: () => this.backFromCollaboratorManage(),
        onOpenCollaboratorAdd: () => this.openCollaboratorAdd(),
        onCloseCollaboratorAdd: () => this.closeCollaboratorAdd(),
        onSetShareInviteQuery: (value) => this.setShareInviteQuery(value),
        onLoadShareMembers: () => this.loadShareMembers(),
        onSearchShareDirectory: () => this.searchShareDirectory(),
        onSelectShareInviteCandidate: id => this.selectShareInviteCandidate(id),
        onSetShareInviteRole: (role, subject) => this.setShareInviteRole(role, subject),
        onSetShareInviteOption: (key, value) => this.setShareInviteOption(key, value),
        onBrowseShareDirectory: parent => { this.setShareInviteQuery(''); return this.readShareDirectory('directory', '', parent) },
        onSubmitShareInvitation: () => this.submitShareInvitation(),
        onQueryShareInvitation: () => this.queryShareInvitation(),
        onCancelShareInvitation: () => this.cancelShareInvitation(),
        onCloseSharePopover: () => this.closeSharePopover(),
        onSetShareLinkPerm: (value) => this.setShareLinkPerm(value),
        onSetShareLinkAudience: value => this.setShareLinkAudience(value),
        onLoadShareLink: () => this.loadShareLink(),
        onQueryShareLink: () => this.queryShareLink(),
        onCopyShareLink: () => this.copyShareLink(),
        onPasswordSetting: () => this.handleSharePasswordSetting(),
        onShareChannel: (id) => this.shareViaChannel(id),
        onCloseShareQrCode: () => this.closeShareQrCode(),
        onEnableShareQrPublicRead: () => this.enableShareQrPublicRead(),
        onClosePermissionDialog: () => this.closePermissionDialog(),
        onSetPermissionValue: (id, value) => this.setPermissionValue(id, value),
        onLoadSharePolicy: () => this.loadSharePolicy(),
        onQuerySharePolicy: () => this.writeSharePolicy(),
        onToggleAdvancedSettings: () => this.toggleAdvancedSettings(),
        onToggleSecureLink: () => this.toggleSecureLink(),
        onCopyLinkAndPassword: () => this.copyLinkAndPassword(),
        onOpenPasswordDialog: () => this.openPasswordDialog(),
        onClosePasswordSettings: () => this.closePasswordSettings(),
        onCancelSecureLinkConfirm: () => this.cancelSecureLinkConfirm(),
        onConfirmSecureLink: () => this.confirmSecureLink(),
        onClosePasswordDialog: () => this.closePasswordDialog(),
        onSetPasswordDraft: (value) => this.setPasswordDraft(value),
        onRandomizePasswordDraft: () => this.randomizePasswordDraft(),
        onSaveSharePassword: () => this.saveSharePassword(),
        onCloseExportDialog: () => this.closeExportDialog(),
        onChooseExportFormat: format => this.openExportDialog(format),
        onCancelExport: () => this.cancelExport(),
        onSelectExportScope: (value) => this.selectExportScope(value),
        onSubmitExport: () => this.submitExport(),
        onSelectExportRoute: route => this.selectExportRoute(route),
        onQueryRemoteExport: () => this.queryRemoteExport(),
      }
    },
    buildOverlaysState() {
      const link = this.shareLinkAvailable && this._shareLinkSnapshotOwner?.() === true ? this.shareLinkState : null
      const shareMethods = this.larkDocConfig?.shareMethodConfig || {}
      const shareCanManagePermission = this.shareCan('canManagePermission')
      const manageShare = shareCanManagePermission && this.shareCan('canView')
      const selectionShare = this.imageShare?.target === 'selection'
      const imageShareAllowed = !selectionShare || this.selectionShareAllowed()
      const imageShareConfigured = typeof (selectionShare ? this.onSelectionShare : this.onImageShare) === 'function'
      return {
        imageShare: this.imageShare,
        imageShareAvailable: imageShareConfigured && imageShareAllowed,
        imageShareUnavailableReason: selectionShare && !imageShareAllowed ? '当前权限不允许分享所选内容'
          : selectionShare && !imageShareConfigured ? '尚未配置选区分享服务，暂时无法发送' : '',
        imageShareNetwork: this.larkDocConfig?.network,
        shareViewMaskVisible: this.shareViewMaskVisible,
        shareEntryVisible: this.shareEntryVisible,
        shareEntryLabel: this.shareEntryLabel,
        shareCanManagePermission,
        sharePopoverOpen: this.sharePopoverOpen && this.shareCan('canView') && (manageShare || this.shareLimitedMode && this.shareCan('canEdit')),
        shareLimited: this.shareLimitedMode && !manageShare,
        shareReadonlyLinkAvailable: this.session?.getProvider?.('authorization')?.isRemote === true && typeof this.session?.getShareLink === 'function',
        shareActorName: this.user?.id === this.session?.user?.id ? this.user?.name : this.session?.user?.name,
        sharePopoverStyle: this.sharePopoverStyle(),
        shareInviteQuery: this.shareInviteQuery,
        shareMembers: this.shareMembers,
        shareDirectory: this.shareDirectory,
        shareInvitation: this.shareInvitation,
        shareLinkState: link,
        shareLinkAvailable: this.shareLinkAvailable,
        shareLinkWritable: this.shareLinkWritable,
        shareLinkBusy: this.shareLinkBusy,
        shareLinkPending: this.shareLinkPending,
        shareLinkError: this.shareLinkError,
        shareLinkPermLabel: this.shareLinkPermLabel,
        shareLinkScopeTag: link ? '仅当前页面' : '未配置',
        shareCopyLabel: link?.passwordAvailable ? '复制链接和密码' : '复制链接',
        sharePasswordEnabled: !!link?.enabled,
        sharePasswordSettingEnabled: shareMethods.passwordSharingEnabled !== false,
        shareScopeText: this.shareScopeText,
        shareToast: this.shareToast,
        shareQr: manageShare ? this.shareQr : null,
        permissionDialogOpen: this.permissionDialogOpen && manageShare,
        shareActorId: this.session?.user?.id,
        shareInviteOptions: this.session?.getProvider?.('authorization')?.shareInviteOptions,
        collaboratorManageOpen: this.collaboratorManageOpen && manageShare,
        collaboratorAddOpen: this.collaboratorAddOpen && manageShare,
        permissionAdvancedOpen: this.permissionAdvancedOpen,
        sharePolicy: this.sharePolicy,
        secureLinkEnabled: !!link?.enabled,
        secureLinkPassword: link?.passwordAvailable ? link.password : '',
        secureLinkConfirmOpen: this.secureLinkConfirmOpen,
        passwordSettingsOpen: this.passwordSettingsOpen && manageShare,
        passwordDialogOpen: this.passwordDialogOpen,
        passwordDraft: this.passwordDraft,
        sharePasswordRules: this.sharePasswordRules,
        sharePasswordSaveDisabled: this.sharePasswordSaveDisabled,
        outputWatermarkAttributes: watermarkAttributes(this.session?.getProvider?.('security')?.policy || {}),
        exportOpen: this.exportOpen,
        exportReturnFocus: this._exportReturnFocus,
        exportRoute: this.exportRoute,
        exportRouteLocked: !!this.versionPreviewPageId,
        exportRemoteAvailable: this.exportRemoteAvailable,
        exportRouteDescription: this.exportRouteDescription,
        exportPendingOperationId: this.exportPendingOperationId,
        exportBusy: this.exportBusy,
        exportFormatPicker: this.exportOpen && !this.exportFormat,
        exportToast: this.exportToast,
        exportPanelTitle: this.exportPanelTitle,
        exportScopeOptions: this.exportScopeOptions,
        exportScopeValue: this.exportScopeValue,
        exportCanExport: this.exportCanExport,
        exportSubmitDisabled: this.exportSubmitDisabled,
      }
    },
    refreshOverlays() {
      if (this._shareEntryUi || this._overlaysUi) {
        const state = this.buildOverlaysState()
        this._shareEntryUi?.update(state)
        this._overlaysUi?.update(state)
      }
      if (this._notificationsUi) this._notificationsUi.update({
        open: this.notifyOpen && this.notifyCurrent(this.notificationContext()),
        focusOnOpen: this.notifyFocusOnOpen,
        animateClose: !!this._notifyClosingContext && this.notifyCurrent(this._notifyClosingContext),
        above: !!this.notifyAnchor && this.notifyStyle.top < this.notifyAnchor.top,
        style: this.notifyStyle,
        items: this.notifyItems.map(item => ({ ...item, actionable: this.notifyItemAvailable(item) })),
        muted: this.notifyMuted,
        loading: this.notifyLoading,
        writing: this.notifyWriting,
        loadError: this.notifyLoadError,
        empty: this.notifyEmpty,
        muteLabel: this.notifyMuteLabel,
        allReadDisabled: this.notifyAllReadDisabled,
        hasMore: this.notifyHasMore,
        historyLoading: this.notifyHistoryLoading,
        historyError: this.notifyHistoryError,
        openingId: this.notifyOpeningId,
        actionError: this.notifyActionError,
        pendingId: this.notifyPendingId,
      })
    },
  },
}
