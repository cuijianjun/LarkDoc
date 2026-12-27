import { replaceChildren } from '../utils/replaceChildren'
/**
 * 分享浮层：邀请、链接权限、分享入口与二维码面板。
 */
import { applyStyle, setAttr, setText, syncChildren } from './dom'
import { iconNode, setIcon } from './icon'
import { MENU_ICON_MARKUP } from './commandIcons'
import { attr, button, callHandler, setInputValue, svgIcon, text } from './overlayShared'
import { createSelect } from './select'
import { createPermissionView } from './permissionView'
import { contactLabel, createManageView, createAddView, createInvitationOptions } from './collaboratorView'
import { createShareQrView } from './shareQrView'

const SHARE_SCOPE_OPTIONS = Object.freeze([
  { value: 'collaborators', label: '未开启' },
  { value: 'tenant', label: '本组织' },
  { value: 'public', label: '互联网获得链接的人' },
  { value: 'partner', label: '本组织及关联组织' },
])
const SHARE_PERM_OPTIONS = Object.freeze([
  { value: '可阅读', label: '可阅读' },
  { value: '可编辑', label: '可编辑' },
])
const SHARE_SCOPE_UNSET = Object.freeze([{ value: '', label: '未配置', disabled: true }])
const desktopShareOpenedClass = 'has-opened-desktop-share'

function createShareView(options) {
  const handlers = options.handlers || {}
  const layer = text('div', 'lark-doc-share-layer')
  const state = {}
  let contactPickerTrigger = null
  function openAdd(trigger) {
    if (state.shareInviteOptions?.browse === true) contactPickerTrigger = trigger
    if (callHandler(handlers, 'onOpenCollaboratorAdd') === false) contactPickerTrigger = null
  }

  const popover = text('div', 'lark-doc-share-popover')
  attr(popover, 'role', 'dialog')
  attr(popover, 'aria-label', '分享文档')
  const popoverInner = text('div', 'lark-doc-share-popover-inner')
  const shareHeader = text('div', 'lark-doc-share-header')
  const shareTitle = text('h3', 'lark-doc-share-header-title', '分享文档')
  const shareHelp = text('a', 'lark-doc-share-header-help')
  attr(shareHelp, 'aria-label', '分享文档帮助')
  shareHelp.href = 'https://www.feishu.cn/hc/zh-CN/articles/360049067490'
  shareHelp.target = '_blank'; shareHelp.rel = 'noopener noreferrer'
  shareHelp.appendChild(svgIcon('MaybeOutlined', 14)); shareTitle.appendChild(shareHelp)
  shareHeader.appendChild(shareTitle)
  const headerActions = text('div', 'lark-doc-share-header-actions')
  const permissionButton = button('lark-doc-share-perm-btn')
  attr(permissionButton, 'aria-label', '权限设置')
  attr(permissionButton, 'data-capability', 'canManagePermission')
  permissionButton.appendChild(svgIcon('SettingOutlined', 16))
  permissionButton.appendChild(text('span', '', '权限设置'))
  permissionButton.addEventListener('click', () => callHandler(handlers, 'onOpenPermissionDialog'))
  headerActions.appendChild(permissionButton)
  shareHeader.appendChild(headerActions)
  popoverInner.appendChild(shareHeader)

  const memberRow = text('div', 'lark-doc-share-member-row')
  memberRow.appendChild(text('span', 'lark-doc-share-member-text', '邀请协作者'))
  const avatars = button('lark-doc-share-avatars', '', () => {
    if (!popover.isConnected || !state.sharePopoverOpen || state.shareCanManagePermission === false) return
    // 桌面端点「我 ▾」进飞书「管理协作者」二级弹窗；移动端保持原单页 members 路由。
    if (isMobile()) { setPage('members'); callHandler(handlers, 'onLoadShareMembers') }
    else callHandler(handlers, 'onOpenCollaboratorManage')
  })
  attr(avatars, 'aria-label', '查看协作者')
  const actorAvatar = text('span', 'lark-doc-share-avatar')
  const collaboratorAvatars = attr(text('span', 'lark-doc-share-avatar-group'), 'aria-hidden', 'true')
  avatars.append(actorAvatar, collaboratorAvatars)
  const membersChevron = text('span', 'lark-doc-share-members-chevron')
  membersChevron.appendChild(svgIcon('ExpandRightFilled', 10))
  avatars.appendChild(membersChevron)
  memberRow.appendChild(avatars)
  popoverInner.appendChild(memberRow)

  const invite = text('div', 'lark-doc-share-invite')
  invite.appendChild(attr(iconNode('search', 16, 'lark-doc-share-invite-icon'), 'aria-hidden', 'true'))
  const inviteInput = document.createElement('input')
  attr(inviteInput, 'aria-label', '邀请协作者')
  attr(inviteInput, 'autocomplete', 'off')
  inviteInput.placeholder = '搜索用户、群组、部门、用户组或智能体'
  inviteInput.addEventListener('input', (event) => {
    if (!popover.isConnected || !state.sharePopoverOpen) return
    callHandler(handlers, 'onSetShareInviteQuery', event.target.value)
    if (isMobile()) setPage('invite')
  })
  invite.appendChild(inviteInput)
  const inviteEntry = attr(button('lark-doc-share-org-entry', '', () => {
    if (!popover.isConnected || !state.sharePopoverOpen) return
    if (isMobile()) setPage('invite')
    else openAdd(inviteEntry)
  }), 'aria-label', '添加协作者')
  inviteEntry.appendChild(svgIcon('AddOutlined', 16)); invite.appendChild(inviteEntry)
  const inviteSuggestions = text('div', 'lark-doc-share-invite-suggestions')
  const inviteResults = text('div')
  const inviteStatus = text('p', 'lark-doc-share-invite-status')
  attr(inviteStatus, 'role', 'status')
  inviteSuggestions.append(inviteResults, inviteStatus)
  popoverInner.append(invite, inviteSuggestions)
  const inviteRows = new Map()

  const lower = text('div', 'lark-doc-share-lower')
  const linkCard = text('div', 'lark-doc-share-link-card')
  const linkHead = text('div', 'lark-doc-share-link-head')
  const linkHeadMain = text('div', 'lark-doc-share-link-head-main')
  linkHeadMain.appendChild(text('span', 'lark-doc-share-link-title', '链接分享'))
  const linkTag = text('span', 'lark-doc-share-link-tag')
  const linkTagValue = text('span')
  linkTag.appendChild(linkTagValue)
  linkHeadMain.appendChild(linkTag)
  const passwordLink = button('lark-doc-share-pwd-link', '启用密码', () => {
    if (popover.isConnected && state.sharePopoverOpen) callHandler(handlers, 'onPasswordSetting')
  })
  linkHead.append(linkHeadMain, passwordLink)
  linkCard.appendChild(linkHead)
  const linkBody = text('div', 'lark-doc-share-link-body')
  const linkIcon = attr(text('span', 'lark-doc-share-link-icon'), 'aria-hidden', 'true')
  const scopeIcon = iconNode('share-group', 14)
  linkIcon.appendChild(scopeIcon)
  linkBody.appendChild(linkIcon)
  const linkMain = text('div', 'lark-doc-share-link-main')
  const scopeSelect = createSelect({
    ariaLabel: '链接范围',
    className: 'lark-doc-share-scope-select',
    menuMinWidth: 240,
    caret: 'share-expand-down',
    options: SHARE_SCOPE_OPTIONS,
    onEscape: closeDesktopShareOnEscape,
    onChange: (value) => {
      if (!popover.isConnected || !state.sharePopoverOpen || !state.shareLinkWritable) return
      callHandler(handlers, 'onSetShareLinkAudience', value)
    },
  })
  linkMain.appendChild(scopeSelect.el)
  const scopeText = text('span', 'lark-doc-share-scope-text')
  linkMain.appendChild(scopeText)
  linkBody.appendChild(linkMain)
  const permSelect = createSelect({
    ariaLabel: '链接权限',
    className: 'lark-doc-share-perm-select',
    menuMinWidth: 120,
    caret: 'share-expand-down',
    options: SHARE_PERM_OPTIONS,
    onEscape: closeDesktopShareOnEscape,
    onChange: (value) => {
      if (!popover.isConnected || !state.sharePopoverOpen || !state.shareLinkWritable) return
      callHandler(handlers, 'onSetShareLinkPerm', value)
    },
  })
  linkBody.appendChild(permSelect.el)
  linkCard.appendChild(linkBody)
  const linkFeedback = text('div', 'lark-doc-share-status')
  attr(linkFeedback, 'role', 'status')
  const linkReload = button('lark-doc-share-btn-outlined', '重新载入', () => {
    if (popover.isConnected && state.sharePopoverOpen && state.shareLinkAvailable && !state.shareLinkBusy) callHandler(handlers, state.shareLinkPending ? 'onQueryShareLink' : 'onLoadShareLink')
  })
  const linkStatus = text('span')
  linkFeedback.append(linkStatus, linkReload)
  linkCard.appendChild(linkFeedback)
  const copyRow = text('div', 'lark-doc-share-copy-row')
  const copyLink = button('lark-doc-share-copy-link', '', () => { if (popover.isConnected && state.sharePopoverOpen) callHandler(handlers, 'onCopyShareLink') })
  const copyLabel = text('span', '', '复制链接')
  copyLink.append(attr(iconNode('link', 14, '', MENU_ICON_MARKUP), 'aria-hidden', 'true'), copyLabel); copyRow.appendChild(copyLink)
  const onChannel = (event) => {
    if (popover.isConnected && state.sharePopoverOpen) {
      callHandler(handlers, 'onShareChannel', event.currentTarget.dataset.shareChannel)
    }
  }
  for (const [channelId, label, icon, size] of [['wechat', '微信', 'WechatColorful', 20], ['qrcode', '二维码', 'QrOutlined', 16], ['secure', '加密链接', 'LinkLockOutlined', 16]]) {
    const channel = button('lark-doc-share-channel', '', onChannel)
    attr(channel, 'aria-label', label); channel.title = label
    attr(channel, 'data-share-channel', channelId)
    channel.appendChild(svgIcon(icon, size)); copyRow.appendChild(channel)
  }
  lower.appendChild(linkCard)
  const limitedInfo = text('p', 'lark-doc-share-limited-info', '获得链接的人仍需有此文档的访问权限。')
  popoverInner.append(lower, limitedInfo, copyRow)
  popover.appendChild(popoverInner)

  // Mobile routes reuse the same guarded business actions as the desktop view.
  const mobile = text('section', 'lark-doc-share-mobile')
  const mobileHead = text('header', 'lark-doc-share-mobile-head')
  const mobileTitle = text('h3', '', '协作者')
  let mobilePage = 'index', mobileVisible = false, restoreFocus = null, unlock = null, invitationStatus = 'idle'
  const directoryRows = new Map()
  const isMobile = () => layer.ownerDocument.defaultView.innerWidth <= 760
  const closeMobile = () => callHandler(handlers, 'onCloseSharePopover')
  const setPage = page => { mobilePage = page; render(state); (page === 'invite' ? mobileInput.hidden ? mobileRole.disabled ? mobileInviteFeedback : mobileRole : mobileInput : mobileBack).focus() }
  const mobileBack = button('', '‹', () => { setPage('index'); inviteInput.focus() })
  attr(mobileBack, 'aria-label', '返回协作者')
  const mobileClose = button('', '×', closeMobile); attr(mobileClose, 'aria-label', '关闭协作者')
  mobileHead.append(mobileBack, mobileTitle, mobileClose); mobile.append(mobileHead)
  const mobileIndex = text('div', 'lark-doc-share-mobile-index')
  const mobileRow = (label, icon, action) => {
    const row = button('lark-doc-share-mobile-row', '', action)
    row.append(iconNode(icon, 20), text('span', '', label))
    return row
  }
  const mobileInvite = mobileRow('邀请协作者', 'members', () => setPage('invite')); attr(mobileInvite, 'aria-label', '邀请协作者')
  mobileInvite.append(text('span', 'lark-doc-share-mobile-chevron', '›'))
  const mobileMembers = mobileRow('协作者', 'members', () => { setPage('members'); callHandler(handlers, 'onLoadShareMembers') }); attr(mobileMembers, 'aria-label', '查看协作者')
  const mobileMemberAvatar = text('span', 'lark-doc-share-mobile-avatar'); mobileMembers.append(mobileMemberAvatar)
  const mobileCopy = mobileRow('复制链接', 'link', () => callHandler(handlers, 'onCopyShareLink'))
  mobileIndex.append(mobileInvite, text('div', 'lark-doc-share-mobile-divider'), mobileMembers, text('div', 'lark-doc-share-mobile-divider'), mobileCopy)
  const mobileSearch = text('div', 'lark-doc-share-mobile-search')
  const mobileInput = document.createElement('input')
  mobileInput.placeholder = inviteInput.placeholder; attr(mobileInput, 'aria-label', '搜索协作者')
  mobileInput.addEventListener('input', event => callHandler(handlers, 'onSetShareInviteQuery', event.target.value))
  const mobileBrowse = button('lark-doc-share-mobile-retry', '选择联系人', () => openAdd(mobileBrowse))
  mobileSearch.append(mobileInput, mobileBrowse)
  const mobileResults = text('div', 'lark-doc-share-mobile-results'); mobileSearch.append(mobileResults)
  const mobileSearchRetry = button('lark-doc-share-mobile-retry', '重试搜索', () => callHandler(handlers, 'onSearchShareDirectory')); mobileSearch.append(mobileSearchRetry)
  const mobileMemberPage = text('div', 'lark-doc-share-mobile-members')
  const mobileMemberList = text('div', 'lark-doc-share-mobile-member-list')
  const mobileMemberRetry = button('lark-doc-share-mobile-retry', '重新加载协作者', () => callHandler(handlers, 'onLoadShareMembers'))
  const mobileSettings = button('lark-doc-share-mobile-settings', '权限与链接设置', () => setPage('settings'))
  mobileMemberPage.append(mobileMemberList, mobileMemberRetry, mobileSettings)
  const mobileStatus = text('p', 'lark-doc-share-mobile-status'); attr(mobileStatus, 'role', 'status')
  mobileSearch.append(mobileStatus)
  const mobileConfirm = text('div', 'lark-doc-share-mobile-confirm')
  const mobileRecipient = text('p', 'lark-doc-share-mobile-recipient')
  const mobileRoleLabel = text('label', 'lark-doc-share-mobile-role', '权限')
  const mobileRole = document.createElement('select'); attr(mobileRole, 'aria-label', '邀请权限')
  ;[['read', '可阅读'], ['edit', '可编辑'], ['manage', '可管理']].forEach(([value, label]) => {
    const option = document.createElement('option'); option.value = value; option.textContent = label; mobileRole.append(option)
  })
  mobileRole.addEventListener('change', () => callHandler(handlers, 'onSetShareInviteRole', mobileRole.value)); mobileRoleLabel.append(mobileRole)
  const mobileInviteFeedback = text('p', 'lark-doc-share-mobile-status'); attr(mobileInviteFeedback, 'role', 'status'); mobileInviteFeedback.tabIndex = -1
  const mobileSend = button('lark-doc-share-mobile-send', '发送', () => callHandler(handlers, 'onSubmitShareInvitation'))
  const mobileQuery = button('lark-doc-share-mobile-retry', '查询原邀请操作', () => callHandler(handlers, 'onQueryShareInvitation'))
  const mobileReselect = button('lark-doc-share-mobile-retry', '重新选择协作者', () => callHandler(handlers, 'onCancelShareInvitation'))
  const mobileInviteOptions = createInvitationOptions(handlers)
  mobileConfirm.append(mobileRecipient, mobileRoleLabel, mobileInviteOptions.el, mobileInviteFeedback, mobileSend, mobileQuery, mobileReselect); mobileSearch.append(mobileConfirm)
  mobile.append(mobileIndex, mobileSearch, mobileMemberPage)
  popover.prepend(mobile)
  const mobileMask = text('div', 'lark-doc-share-mobile-mask')
  mobileMask.addEventListener('click', closeMobile)
  popover.addEventListener('keydown', event => {
    if (!mobileVisible || hasPermissionLayer()) return
    if (event.key === 'Escape') {
      if (state.shareQr) return
      closeShareOnEscape(event)
    } else if (event.key === 'Tab') {
      const nodes = [...popover.querySelectorAll('a[href],button,input,select,textarea')].filter(node => !node.disabled && !node.closest('[hidden]'))
      const first = nodes[0], last = nodes[nodes.length - 1], active = layer.ownerDocument.activeElement
      if (event.shiftKey && active === first || !event.shiftKey && active === last) { event.preventDefault(); (event.shiftKey ? last : first)?.focus() }
    }
  })

  const permissionLayer = createPermissionView({ handlers })
  const manageLayer = createManageView({ handlers })
  const addLayer = createAddView({ handlers })

  const shareQr = createShareQrView(handlers)

  const childStates = {}, childFocus = new Map()
  let desktopShareTrigger = null
  const hasPermissionLayer = () => state.permissionDialogOpen || state.passwordSettingsOpen
  function closeDesktopShareOnEscape(event) {
    if (event.defaultPrevented || isMobile() || !state.sharePopoverOpen || state.shareQr || hasPermissionLayer() || !popover.contains(event.target)) return false
    closeShareOnEscape(event)
    return true
  }
  function closeShareOnEscape(event) {
    event.preventDefault(); event.stopPropagation()
    if (mobileVisible && mobilePage !== 'index') {
      setPage('index')
      inviteInput.focus()
    } else closeMobile()
  }
  popover.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229
      || !state.sharePopoverOpen || state.shareQr || hasPermissionLayer()) return
    const select = [scopeSelect, permSelect].find(item => item.el.contains(event.target))
    // 下拉原语在收起后仍会截住 Escape。只有已收起的下拉可把按键交给分享层。
    if (select && !select.isOpen()) closeShareOnEscape(event)
  }, true)
  const currentPermissionDialog = () => permissionLayer.el.querySelector(state.passwordDialogOpen ? '.lark-doc-share-password'
    : state.secureLinkConfirmOpen ? '.lark-doc-share-confirm' : state.passwordSettingsOpen ? '.lark-doc-share-password-settings' : '.lark-doc-permission-dialog')
  layer.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape' && state.shareQr && !hasPermissionLayer()) {
      event.preventDefault(); event.stopPropagation()
      if (!shareQr.cancelConfirm?.()) callHandler(handlers, 'onCloseShareQrCode')
      return
    }
    if (event.key === 'Escape' && state.collaboratorAddOpen) {
      event.preventDefault(); event.stopPropagation()
      callHandler(handlers, 'onCloseCollaboratorAdd'); return
    }
    if (event.key === 'Escape' && state.collaboratorManageOpen) {
      event.preventDefault(); event.stopPropagation()
      callHandler(handlers, 'onBackFromCollaboratorManage'); return
    }
    if (event.key === 'Escape' && !event.defaultPrevented && state.sharePopoverOpen && !hasPermissionLayer() && popover.contains(event.target)) {
      closeShareOnEscape(event)
      return
    }
    const active = layer.ownerDocument.activeElement
    if (!hasPermissionLayer() || (!permissionLayer.el.contains(event.target) && !permissionLayer.el.contains(active))) return
    const dialog = currentPermissionDialog()
    if (!dialog) return
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation()
      callHandler(handlers, state.passwordDialogOpen ? 'onClosePasswordDialog' : state.secureLinkConfirmOpen ? 'onCancelSecureLinkConfirm'
        : state.passwordSettingsOpen ? 'onClosePasswordSettings' : 'onClosePermissionDialog')
    } else if (event.key === 'Tab') {
      const nodes = [...dialog.querySelectorAll('a[href],button,input,select,[tabindex="0"]')].filter(node => !node.disabled && !node.closest('[hidden]'))
      const first = nodes[0], last = nodes[nodes.length - 1]
      if (event.shiftKey && active === first || !event.shiftKey && active === last) { event.preventDefault(); (event.shiftKey ? last : first)?.focus() }
    }
  })
  layer.appendChild(popover)
  layer.appendChild(permissionLayer.el)
  layer.appendChild(manageLayer.el)
  layer.appendChild(addLayer.el)

  function render(next) {
    const shareWasOpen = state.sharePopoverOpen
    const shareFocusOwned = popover.contains(layer.ownerDocument.activeElement)
    const permissionFocusOwned = permissionLayer.el.contains(layer.ownerDocument.activeElement)
    const inviteFocusOwned = mobileSearch.contains(layer.ownerDocument.activeElement)
    const manageWasOpen = state.collaboratorManageOpen
    const addWasOpen = state.collaboratorAddOpen
    const addFocusOwned = addLayer.el.contains(layer.ownerDocument.activeElement)
    const previousQr = state.shareQr
    Object.assign(state, next || {})
    const restoreChildren = [], openingChildren = []
    for (const key of ['permissionDialogOpen', 'passwordSettingsOpen', 'secureLinkConfirmOpen', 'passwordDialogOpen']) {
      if (state[key] && !childStates[key]) { childFocus.set(key, layer.ownerDocument.activeElement); openingChildren.push(key) }
      if (!state[key] && childStates[key]) { restoreChildren.unshift(childFocus.get(key)); childFocus.delete(key) }
      childStates[key] = !!state[key]
    }
    const limited = state.shareLimited === true
    const visible = !!state.sharePopoverOpen && isMobile()
    if (visible && !mobileVisible) { restoreFocus = layer.ownerDocument.activeElement; mobilePage = 'index' }
    popover.classList.toggle('is-mobile-reference', visible)
    popover.classList.toggle('is-limited', limited)
    popover.classList.toggle('is-qr-view', !!state.shareQr)
    for (const node of [shareHelp, headerActions, memberRow, invite, lower, ...copyRow.querySelectorAll('[data-share-channel]')]) node.hidden = limited
    limitedInfo.hidden = !limited
    copyLink.disabled = limited && state.shareReadonlyLinkAvailable === false
    setText(limitedInfo, copyLink.disabled ? '当前宿主尚未提供文档链接。' : '获得链接的人仍需有此文档的访问权限。')
    // 桌面与手机同父级（弹窗内层），几何差异交给 CSS 的 is-mobile-reference；
    // 渠道行两态都展示：飞书底部是「复制链接 + 渠道」整行，不再按手机态隐藏。
    if (copyRow.parentNode !== popoverInner) popoverInner.appendChild(copyRow)
    copyLink.className = 'lark-doc-share-copy-link'
    popoverInner.hidden = !!state.shareQr || state.sharePopoverOpen && !['index', 'settings'].includes(mobilePage)
    mobile.hidden = !!state.shareQr || !state.sharePopoverOpen || mobilePage === 'index'
    attr(popover, 'aria-label', state.shareQr?.title || (visible && mobilePage !== 'index' ? '协作者' : '分享文档'))
    setAttr(popover, 'aria-modal', visible && !state.shareQr && mobilePage !== 'index' ? 'true' : null)
    if (unlock) { unlock(); unlock = null }
    mobileTitle.textContent = mobilePage === 'invite' ? '邀请协作者' : mobilePage === 'settings' ? '权限与链接设置' : '协作者'
    mobileBack.hidden = mobilePage === 'index'; mobileIndex.hidden = mobilePage !== 'index'; mobileSearch.hidden = mobilePage !== 'invite'; mobileMemberPage.hidden = mobilePage !== 'members'
    setInputValue(mobileInput, state.shareInviteQuery)
    const members = state.shareMembers || {}, directory = state.shareDirectory || {}, invitation = state.shareInvitation || {}
    mobileBrowse.hidden = state.shareInviteOptions?.browse !== true || !!invitation.candidate
    mobileInviteOptions.el.hidden = !invitation.candidate
    mobileInviteOptions.update(state)
    setText(mobileMemberAvatar, members.status === 'ready' && members.items?.length ? members.items[0].principalId.slice(0, 1) : '')
    mobileMemberAvatar.hidden = !mobileMemberAvatar.textContent
    replaceChildren(mobileMemberList)
    if (members.status === 'ready') {
      (members.items || []).forEach(member => {
        const row = text('div', 'lark-doc-share-mobile-member')
        row.append(text('span', 'lark-doc-share-mobile-avatar', member.principalId.slice(0, 1)), text('span', '', member.principalId), text('span', 'lark-doc-share-mobile-scope', member.scopes?.includes('grant.manage') ? '可管理' : member.scopes?.includes('document.write') ? '可编辑' : '可阅读'))
        mobileMemberList.append(row)
      })
      if (!members.items?.length) mobileMemberList.textContent = '暂无协作者'
    } else mobileMemberList.textContent = members.status === 'failed' ? members.error || '无法加载协作者。' : '正在加载协作者…'
    mobileMemberRetry.hidden = members.status !== 'failed'
    const candidates = (directory.items || []).filter(candidate => !candidate.browseOnly)
    const wantedCandidates = new Set(candidates.map(candidate => candidate.principalId))
    directoryRows.forEach((row, id) => { if (!wantedCandidates.has(id)) { row.remove(); directoryRows.delete(id) } })
    syncChildren(mobileResults, candidates.map(candidate => {
      let row = directoryRows.get(candidate.principalId)
      if (!row) { row = button('lark-doc-share-mobile-member', '', () => callHandler(handlers, 'onSelectShareInviteCandidate', candidate.principalId)); directoryRows.set(candidate.principalId, row) }
      setText(row, contactLabel(candidate))
      attr(row, 'aria-label', `选择协作者 ${candidate.displayName || candidate.principalId}`)
      return { node: row, on: true }
    }))
    mobileSearchRetry.hidden = !['failed', 'blocked'].includes(directory.status)
    setText(mobileStatus, directory.status === 'loading' ? '正在搜索…' : ['failed', 'blocked'].includes(directory.status) ? directory.error : directory.status === 'ready' && !candidates.length ? '未找到协作者' : '')
    const confirming = !!invitation.candidate
    mobileConfirm.hidden = !confirming
    mobileInput.hidden = confirming; mobileResults.hidden = confirming; mobileStatus.hidden = confirming
    if (confirming) mobileSearchRetry.hidden = true
    setText(mobileRecipient, invitation.candidate?.displayName || invitation.candidate?.principalId)
    mobileRoleLabel.hidden = mobileRecipient.hidden = !!invitation.items?.[0]?.role
    mobileRole.options[2].disabled = invitation.candidate?.kind === 'department'
    mobileRole.value = invitation.role || 'read'; mobileRole.disabled = invitation.status !== 'confirm'
    setText(mobileSend, state.shareInviteOptions?.notify === true && invitation.options?.notify !== false ? '发送' : '完成')
    mobileSend.hidden = !['confirm', 'sending', 'querying', 'preparing'].includes(invitation.status)
    if (['sending', 'querying'].includes(invitation.status) && mobileConfirm.contains(document.activeElement)) mobileInviteFeedback.focus()
    mobileSend.disabled = invitation.status !== 'confirm'
    mobileQuery.hidden = !(['unknown', 'blocked'].includes(invitation.status) || invitation.status === 'committed' && !invitation.verified)
    mobileReselect.hidden = !(invitation.status === 'failed' || invitation.status === 'committed' && invitation.verified)
    setText(mobileInviteFeedback, invitation.error || (invitation.status === 'preparing' ? '正在确认协作者版本…' : invitation.status === 'sending' ? '正在发送邀请…' : invitation.status === 'querying' ? '正在查询原邀请操作…' : invitation.status === 'committed' && invitation.verified ? '协作者权限已保存' : '确认邀请后，将为此协作者授予所选权限。'))
    shareQr.update(state.shareQr, {
      link: state.shareLinkState,
      writable: state.shareLinkWritable,
      passwordEnabled: state.sharePasswordSettingEnabled !== false && state.shareLinkState?.cryptoReady === true,
      busy: state.shareLinkBusy,
      pending: state.shareLinkPending,
      error: state.shareLinkError,
    })
    if (state.shareQr && !shareQr.el.isConnected) popover.appendChild(shareQr.el)
    else if (!state.shareQr) shareQr.el.remove()
    const collabOpen = !!state.collaboratorManageOpen || !!state.collaboratorAddOpen
    const popoverStyle = state.sharePopoverStyle || {}
    const collaboratorStyle = { ...popoverStyle, maxHeight: `calc(100vh - ${popoverStyle.top || '0px'} - 8px)` }
    // 协作者二级弹窗替换分享 popover 的位置；打开时收起 popover（移动端子页同样收起）。
    manageLayer.update({ ...state, shareMembers: state.shareMembers })
    addLayer.update(state, collaboratorStyle)
    syncChildren(layer, [
      { node: mobileMask, on: false },
      // 权限 Dialog 是两层叠加（popover 保留）；只有协作者弹窗才是替换位置。
      { node: popover, on: !!state.sharePopoverOpen && !collabOpen },
      { node: permissionLayer.el, on: !!hasPermissionLayer() },
      { node: manageLayer.el, on: !!state.collaboratorManageOpen && !state.collaboratorAddOpen },
      { node: addLayer.el, on: !!state.collaboratorAddOpen },
    ])
    permissionButton.disabled = state.shareCanManagePermission === false
    attr(permissionButton, 'aria-disabled', String(permissionButton.disabled))
    applyStyle(popover, { ...popoverStyle, maxHeight: `max(0px, calc(100dvh - ${popoverStyle.top || '0px'} - 8px))` })
    applyStyle(manageLayer.el, collaboratorStyle)
    setInputValue(inviteInput, state.shareInviteQuery)
    const showSuggestions = !limited && !visible && state.sharePopoverOpen && !collabOpen && String(state.shareInviteQuery || '').trim()
    inviteSuggestions.hidden = !showSuggestions
    if (showSuggestions) {
      const candidates = directory.status === 'ready' ? (directory.items || []).filter(candidate => !candidate.browseOnly) : []
      const ids = new Set(candidates.map(candidate => candidate.principalId))
      inviteRows.forEach((row, id) => { if (!ids.has(id)) { row.remove(); inviteRows.delete(id) } })
      syncChildren(inviteResults, candidates.map(candidate => {
        const { principalId } = candidate
        let row = inviteRows.get(principalId)
        if (!row) {
          row = button('lark-doc-collab-candidate', '', () => {
            callHandler(handlers, 'onOpenCollaboratorAdd')
            callHandler(handlers, 'onSelectShareInviteCandidate', principalId)
          })
          inviteRows.set(principalId, row)
        }
        setText(row, contactLabel(candidate))
        return { node: row, on: true }
      }))
      setText(inviteStatus, directory.error || (directory.status === 'loading' ? '正在搜索…'
        : directory.status === 'ready' && !candidates.length ? '未找到协作者' : ''))
      inviteStatus.hidden = !inviteStatus.textContent
    }
    if (state.collaboratorAddOpen && !addWasOpen && (!contactPickerTrigger || !addLayer.openPicker(true))) {
      addLayer.el.querySelector('input')?.focus({ preventScroll: true })
    }
    if (addWasOpen && !state.collaboratorAddOpen) {
      const back = state.collaboratorManageOpen ? manageLayer.el.querySelector('.lark-doc-collab-add-btn') : contactPickerTrigger || inviteEntry
      contactPickerTrigger = null
      if (addFocusOwned && back?.isConnected) back.focus({ preventScroll: true })
    }
    const actorName = state.shareActorName?.trim() || state.shareActorId || ''
    const initials = name => /^[a-z]/i.test(name) ? name[0].toUpperCase() : Array.from(name).slice(-2).join('')
    setText(actorAvatar, initials(actorName))
    actorAvatar.hidden = !actorName
    const previewMembers = !limited && !visible && state.shareMembers?.status === 'ready'
      ? state.shareMembers.items.filter(member => member.principalId !== state.shareActorId && member.scopes?.includes('document.read')).slice(0, 2) : []
    syncChildren(collaboratorAvatars, previewMembers.map(member => {
      const name = member.displayName || member.principalId
      const avatar = text('span', 'lark-doc-share-avatar', initials(name))
      avatar.title = name
      return { node: avatar, on: true }
    }))
    collaboratorAvatars.hidden = !previewMembers.length
    const scopeConfigured = !!state.shareLinkState
    const audience = state.shareLinkState?.audience
    const publicLink = audience === 'public'
    const linkOff = audience === 'collaborators'
    if (!popover.isConnected || hasPermissionLayer() || state.shareQr) { scopeSelect.close(); permSelect.close() }
    setIcon(scopeIcon, publicLink ? 'share-globe' : 'share-group', publicLink ? 16 : 14)
    scopeSelect.update({
      options: scopeConfigured ? SHARE_SCOPE_OPTIONS.map(option => {
        if (option.value === 'tenant') return { ...option, disabled: state.shareLinkState.organizationBypass !== 'available' }
        if (option.value === 'partner') return { ...option, disabled: state.shareLinkState.associatedOrganizations !== true }
        return option
      }) : SHARE_SCOPE_UNSET,
      value: audience ?? '',
      disabled: !state.shareLinkWritable,
    })
    permSelect.update({
      options: scopeConfigured ? SHARE_PERM_OPTIONS : SHARE_SCOPE_UNSET,
      value: scopeConfigured ? state.shareLinkPermLabel || '' : '',
      disabled: !state.shareLinkWritable,
    })
    permSelect.el.hidden = linkOff
    linkTag.hidden = linkOff
    setText(linkStatus, state.shareLinkBusy ? '正在读取或保存链接权限…' : state.shareLinkError || (state.shareLinkPending ? '链接操作待确认，请查询原操作。' : !state.shareLinkAvailable ? '链接权限服务尚未接入，当前不可用。' : ''))
    // 截图是正常态，链接卡里没有「重新载入」这一行；它只在真出错/待查询时才是恢复入口。
    linkReload.hidden = !state.shareLinkAvailable || (!state.shareLinkBusy && !state.shareLinkError && !state.shareLinkPending)
    linkReload.disabled = !!state.shareLinkBusy
    setText(linkReload, state.shareLinkPending ? '查询原操作' : '重新载入')
    // 整条状态行在「无文案且无按钮」时收起来 —— 空 span 仍吃 8px margin-top，
    // 会让链接卡比飞书高 8（196 vs 188）。
    linkFeedback.hidden = !linkStatus.textContent && linkReload.hidden
    setText(linkTagValue, state.shareLinkScopeTag || (scopeConfigured ? state.shareLinkPermLabel : '未配置'))
    setText(copyLabel, limited ? '复制文档链接' : state.shareCopyLabel || '复制链接')
    setText(passwordLink, state.sharePasswordEnabled ? '管理密码' : '启用密码')
    passwordLink.hidden = !publicLink && scopeConfigured || state.sharePasswordSettingEnabled === false
    passwordLink.disabled = !state.shareLinkWritable || !state.shareLinkState?.cryptoReady
    const secureChannel = copyRow.querySelector('[data-share-channel="secure"]')
    secureChannel.disabled = passwordLink.disabled
    secureChannel.hidden = limited || ['tenant', 'partner'].includes(audience) || state.sharePasswordSettingEnabled === false
    for (const id of ['wechat', 'qrcode']) copyRow.querySelector(`[data-share-channel="${id}"]`).disabled = state.shareLinkAvailable === false
    popover.inert = !!hasPermissionLayer()
    setText(scopeText, linkOff ? '仅协作者可访问' : scopeConfigured ? state.shareScopeText : '链接范围与权限服务尚未配置')
    permissionLayer.update(state)
    const dialog = hasPermissionLayer() && currentPermissionDialog()
    const active = layer.ownerDocument.activeElement
    const focusLost = permissionFocusOwned && dialog && (!dialog.contains(active) || active.disabled)
    if (openingChildren.length || restoreChildren.length || focusLost) {
      const previous = !openingChildren.length && restoreChildren.find(node => node?.isConnected && node !== layer.ownerDocument.body && !node.disabled && !node.closest('[hidden]') && (!dialog || dialog.contains(node)))
      const target = previous || (dialog && (dialog.querySelector('.lark-doc-share-password-input input:not(:disabled)') ||
        dialog.querySelector('button:not(:disabled)'))) || (state.shareQr ? shareQr.el.querySelector('.lark-doc-share-qr-back') : permissionButton)
      if (target?.isConnected) target.focus({ preventScroll: true })
    }
    if (state.shareQr && !previousQr) shareQr.el.querySelector('.lark-doc-share-qr-back')?.focus({ preventScroll: true })
    if (!state.shareQr && previousQr && state.sharePopoverOpen) copyRow.querySelector(`[data-share-channel="${previousQr.type}"]`)?.focus({ preventScroll: true })
    const desktopShareVisible = popover.isConnected && !popoverInner.hidden && !visible && !hasPermissionLayer()
    // 桌面分享首次显示后，当前文档的更多菜单使用窄滚动槽。
    if (desktopShareVisible) options.host?.classList.add(desktopShareOpenedClass)
    if (!shareWasOpen && desktopShareVisible) {
      desktopShareTrigger = active
      const initialFocus = limited ? copyLink : inviteInput
      initialFocus.focus({ preventScroll: true })
    }
    if (shareWasOpen && !state.sharePopoverOpen) {
      if (shareFocusOwned && desktopShareTrigger?.isConnected) desktopShareTrigger.focus({ preventScroll: true })
      desktopShareTrigger = null
    }
    if (visible && !mobileVisible && !state.shareQr) (limited ? copyLink : permissionButton).focus()
    if (!manageWasOpen && manageLayer.el.isConnected) {
      manageLayer.el.querySelector('.lark-doc-collab-back')?.focus({ preventScroll: true })
    } else if (manageWasOpen && !state.collaboratorManageOpen && popover.isConnected && !hasPermissionLayer() && !state.shareQr) {
      (popoverInner.hidden ? mobileBack : avatars).focus({ preventScroll: true })
    }
    if (visible && mobilePage === 'invite' && invitationStatus !== (invitation.status || 'idle') && inviteFocusOwned) {
      const focus = invitation.status === 'confirm' ? mobileConfirm.querySelector('.lark-doc-collab-roles select') || mobileRole : ['unknown', 'blocked'].includes(invitation.status) ? mobileQuery : !confirming ? mobileInput : mobileInviteFeedback
      focus.focus({ preventScroll: true })
    }
    invitationStatus = invitation.status || 'idle'
    if (!visible && mobileVisible && restoreFocus?.isConnected && !state.permissionDialogOpen) restoreFocus.focus({ preventScroll: true })
    mobileVisible = visible
  }

  options.mount?.(layer)
  return { el: layer, update: render, destroy() {
    options.host?.classList.remove(desktopShareOpenedClass)
    permissionLayer.destroy(); unlock?.(); unlock = null; layer.remove()
  } }
}

export { createShareView }
