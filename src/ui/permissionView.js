import { replaceChildren } from '../utils/replaceChildren'
/**
 * 权限浮层（原 PermissionDialog.vue 的渲染层）：成员与链接权限两段、安全确认、密码校验。
 *
 * 权限角色和可写状态由宿主的权限服务提供。
 */
import { SHARE_POLICY_LABELS, SHARE_POLICY_SWITCHES, SECURE_CONFIRM_MESSAGES, SECURE_LINK_TIP } from '../components/lark-doc/editor/shareContent'
import { setAttr, setText, syncChildren } from './dom'
import { iconNode } from './icon'
import { placeMenu } from './menuLayout'
import { attr, button, callHandler, makeShareClose, setInputValue, svgIcon, text } from './overlayShared'

/** 权限下拉三档（飞书源码 i18n，见文件头）。 */
const SCOPE_OPTIONS = Object.values(SHARE_POLICY_LABELS)

const PERMISSION_HELP_URL = 'https://www.feishu.cn/hc/zh-CN/articles/360025093793-快速上手云文档权限'
/** 申请引用文档权限项后的 info tooltip：源码 `LarkCCM_Docs_Perm_DisableViewDescription_Tooltip_1_Common`。 */
const REQUEST_ACCESS_TIP = '如文档内的引用文档涉及敏感信息可勾选此选项'
const POLICY_UNAVAILABLE_REASONS = Object.freeze({
  allowExternalSharing: '宿主未提供对外分享设置。',
  externalSharingManagersOnly: '宿主未提供对外分享设置。',
  collaboratorsOrganizationOnly: '宿主未提供此组织内限制设置。',
})

function createPermissionView(options) {
  const handlers = options.handlers || {}
  const layer = text('div', 'lark-doc-permission-layer')
  const mask = text('div', 'lark-doc-permission-mask')
  let current = {}
  const closeTop = () => callHandler(handlers, current.passwordDialogOpen ? 'onClosePasswordDialog'
    : current.secureLinkConfirmOpen ? 'onCancelSecureLinkConfirm'
      : current.passwordSettingsOpen ? 'onClosePasswordSettings' : 'onClosePermissionDialog')
  mask.addEventListener('click', closeTop)

  const dialog = text('div', 'lark-doc-permission-dialog')
  attr(dialog, 'role', 'dialog')
  attr(dialog, 'aria-label', '权限设置')

  // —— header：72 高、右侧留 56px 给绝对定位的关闭按钮，无下边框 ——
  const header = text('div', 'lark-doc-permission-header')
  const titleWrap = text('div', 'lark-doc-permission-title-wrap')
  titleWrap.appendChild(text('h3', 'lark-doc-permission-title', '权限设置'))
  const help = text('a', 'lark-doc-permission-help')
  help.href = PERMISSION_HELP_URL
  help.target = '_blank'
  help.rel = 'noopener noreferrer'
  help.title = '权限帮助'
  attr(help, 'aria-label', '权限帮助（新标签页）')
  help.appendChild(iconNode('menu-help', 16))
  titleWrap.appendChild(help)
  header.appendChild(titleWrap)
  const closeButton = button('lark-doc-share-close', '', () => callHandler(handlers, 'onClosePermissionDialog'))
  attr(closeButton, 'aria-label', '关闭')
  closeButton.appendChild(svgIcon('CloseOutlined', 20))
  header.appendChild(closeButton)
  dialog.appendChild(header)

  const body = text('div', 'lark-doc-permission-body')
  const column = text('div', 'lark-doc-permission-column')

  const items = []
  const scopeSelects = {}
  const policySwitches = new Map()
  const policyNotice = text('div', 'lark-doc-permission-ruleset')
  const policyStatus = text('span', 'lark-doc-permission-rule-tip')
  attr(policyStatus, 'role', 'status')
  const policyRetry = button('lark-doc-secure-link-copy-btn', '重新加载', () => callHandler(handlers, 'onLoadSharePolicy'))
  const policyQuery = button('lark-doc-secure-link-copy-btn', '查询原操作', () => callHandler(handlers, 'onQuerySharePolicy'))
  policyNotice.append(policyStatus, policyRetry, policyQuery)
  column.appendChild(policyNotice)

  /** 建一组：标题行 + 规则集容器（组间距由 `.is-first` 控制，首组 20 其余 32）。 */
  function createItem(title, opts = {}) {
    const root = text('div', 'lark-doc-permission-item')
    if (opts.first) root.classList.add('is-first')
    const heading = text('div', 'lark-doc-permission-item-title')
    heading.appendChild(text('span', '', title))
    if (opts.tip) {
      const tip = text('span', 'lark-doc-permission-item-tip')
      tip.appendChild(iconNode('menu-info', 14))
      attr(tip, 'title', opts.tip)
      attr(tip, 'role', 'img')
      attr(tip, 'aria-label', opts.tip)
      heading.appendChild(tip)
    }
    root.appendChild(heading)
    const content = text('div', 'lark-doc-permission-content')
    root.appendChild(content)
    column.appendChild(root)
    items.push(root)
    return { root, content }
  }

  const outsideItem = createItem('对外分享', { first: true })
  const outsideUnavailable = createRuleTip('宿主未提供对外分享设置。')
  outsideItem.content.append(
    createPolicySwitch('allowExternalSharing'),
    createPolicySwitch('externalSharingManagersOnly'),
  )

  // 加密链接区（mt 8，紧随「对外分享」组）。
  const secure = createSecureSection(handlers)
  column.append(secure.root, outsideUnavailable)

  const collaboratorsItem = createItem('谁可以查看、添加、移除协作者')
  const collaboratorsUnavailable = createRuleTip('宿主未提供此组织内限制设置。')
  collaboratorsItem.content.append(
    createScopeSelect('collaborators', '谁可以查看、添加、移除协作者'),
    createPolicySwitch('collaboratorsOrganizationOnly'),
  )
  column.appendChild(collaboratorsUnavailable)

  // #2 ~ #4 单下拉三组。
  ;[
    ['copy', '谁可以复制内容'],
    ['duplicate', '谁可以创建副本、打印和下载'],
    ['comment', '谁可以评论'],
  ].forEach(([id, title]) => {
    const item = createItem(title)
    item.content.appendChild(createScopeSelect(id, title))
  })

  // —— 更多高级设置（ud__collapse，容器只有上边框）——
  const collapse = text('div', 'lark-doc-permission-collapse')
  const collapseHead = button('lark-doc-permission-collapse-head', '', () => callHandler(handlers, 'onToggleAdvancedSettings'))
  const caret = text('span', 'lark-doc-permission-caret')
  attr(caret, 'aria-hidden', 'true')
  caret.appendChild(svgIcon('ExpandRightFilled', 10))
  collapseHead.appendChild(caret)
  collapseHead.appendChild(text('span', 'lark-doc-permission-collapse-text', '更多高级设置'))
  collapse.appendChild(collapseHead)
  const collapseContent = text('div', 'lark-doc-permission-collapse-content')
  collapse.appendChild(collapseContent)
  column.appendChild(collapse)

  // 折叠内三组：企业信息公开设置（两条复选）/ 访问者头像（下拉）/ 申请引用（一条复选）。
  const advancedItems = []
  const pushAdvanced = (item) => { advancedItems.push(item.root); collapseContent.appendChild(item.root) }
  const infoItem = createItem('企业信息公开设置')
  infoItem.content.append(createPolicySwitch('ownerSuperiorAutoApprove'), createPolicySwitch('ownerSuperiorCanDiscover'))
  pushAdvanced(infoItem)

  const avatarItem = createItem('谁可以查看访问者头像和点赞者头像')
  avatarItem.content.appendChild(createScopeSelect('visitorAvatar', '谁可以查看访问者头像和点赞者头像'))
  pushAdvanced(avatarItem)

  const applyItem = createItem('谁可以在文档内申请引用文档访问权限', { tip: REQUEST_ACCESS_TIP })
  applyItem.content.appendChild(createPolicySwitch('referenceAccessManagersOnly'))
  pushAdvanced(applyItem)

  body.appendChild(column)
  dialog.appendChild(body)
  layer.appendChild(mask)
  layer.appendChild(dialog)

  const confirm = createConfirmView(handlers)
  const password = createPasswordView(handlers)
  const passwordSettings = text('div', 'lark-doc-share-password-settings')
  attr(passwordSettings, 'role', 'dialog')
  attr(passwordSettings, 'aria-label', '链接密码设置')
  const passwordSettingsHeader = text('div', 'lark-doc-share-modal-header')
  passwordSettingsHeader.append(text('h3', 'lark-doc-share-password-title', '链接密码设置'),
    makeShareClose('lark-doc-share-close', '关闭', () => callHandler(handlers, 'onClosePasswordSettings')))
  const settingsSecure = createSecureSection(handlers, { standalone: true })
  const settingsFeedback = text('p', 'lark-doc-share-settings-feedback')
  attr(settingsFeedback, 'role', 'status')
  const settingsRetry = button('lark-doc-share-btn-outlined', '重新载入', () => callHandler(handlers, 'onLoadShareLink'))
  const settingsFooter = text('div', 'lark-doc-share-confirm-footer')
  settingsFooter.append(settingsRetry, button('lark-doc-share-btn-filled', '完成', () => callHandler(handlers, 'onClosePasswordSettings')))
  passwordSettings.append(passwordSettingsHeader, settingsSecure.root, settingsFeedback, settingsFooter)
  const nestedMask = text('div', 'lark-doc-share-modal-mask')
  nestedMask.addEventListener('click', closeTop)

  /** 菜单挂到弹窗以避开内部滚动裁剪，选项由策略服务限定。 */
  function createScopeSelect(id, label) {
    const root = text('div', 'lark-doc-permission-ruleset')
    const wrap = text('div', 'lark-doc-permission-value lark-doc-select')
    const trigger = button('lark-doc-permission-select')
    attr(trigger, 'aria-label', label)
    attr(trigger, 'aria-haspopup', 'listbox')
    attr(trigger, 'aria-expanded', 'false')
    const content = text('span', 'lark-doc-permission-select-content', SCOPE_OPTIONS[0])
    trigger.appendChild(content)
    const arrow = text('span', 'lark-doc-permission-select-arrow')
    arrow.appendChild(svgIcon('DownBoldOutlined', 12))
    trigger.appendChild(arrow)
    wrap.appendChild(trigger)
    root.appendChild(wrap)

    const menu = text('div', 'lark-doc-select-list')
    attr(menu, 'role', 'listbox')
    const optionNodes = SCOPE_OPTIONS.map((option) => {
      const node = text('div', 'lark-doc-select-option')
      attr(node, 'role', 'option')
      node.tabIndex = -1
      attr(node, 'aria-disabled', 'false')
      node.appendChild(text('span', 'lark-doc-select-option-text', option))
      const check = text('span', 'lark-doc-select-option-check')
      check.appendChild(svgIcon('ListCheckBoldOutlined', 12))
      node.appendChild(check)
      node.addEventListener('click', () => {
        if (!trigger.isConnected || trigger.disabled || node.hidden) return
        close()
        callHandler(handlers, 'onSetPermissionValue', id, option)
      })
      return node
    })
    optionNodes.forEach(node => menu.appendChild(node))

    let open = false
    const doc = menu.ownerDocument
    const win = doc.defaultView
    const place = () => placeMenu(menu, trigger)
    const onDocDown = (event) => {
      if (menu.contains(event.target) || trigger.contains(event.target)) return
      close()
    }
    function close() {
      if (!open) return
      open = false
      menu.remove()
      attr(trigger, 'aria-expanded', 'false')
      trigger.classList.remove('is-open')
      doc.removeEventListener('mousedown', onDocDown, true)
      body.removeEventListener('scroll', place)
      win.removeEventListener('resize', place)
    }
    function openMenu() {
      if (open || trigger.disabled) return
      open = true
      dialog.appendChild(menu)
      place()
      attr(trigger, 'aria-expanded', 'true')
      trigger.classList.add('is-open')
      doc.addEventListener('mousedown', onDocDown, true)
      body.addEventListener('scroll', place, { passive: true })
      win.addEventListener('resize', place)
    }
    trigger.addEventListener('click', (event) => {
      event.stopPropagation()
      if (open) close(); else openMenu()
    })

    const availableOptions = () => optionNodes.filter(node => !node.hidden)
    trigger.addEventListener('keydown', (event) => {
      if (event.isComposing || event.keyCode === 229) return
      if (open && event.key === 'Escape' && win.innerWidth <= 760) {
        event.preventDefault(); event.stopPropagation(); close(); return
      }
      if (event.key === 'Tab') close()
      if (!['ArrowDown', 'ArrowUp'].includes(event.key) || trigger.disabled) return
      event.preventDefault()
      openMenu()
      const ordered = availableOptions()
      ;(ordered.find(node => node.getAttribute('aria-selected') === 'true') || ordered[0])?.focus()
    })
    menu.addEventListener('keydown', (event) => {
      if (event.isComposing || event.keyCode === 229) return
      const ordered = availableOptions()
      if (event.key === 'Tab') { close(); trigger.focus({ preventScroll: true }); return }
      if (event.key === 'Escape') {
        if (win.innerWidth <= 760) { event.stopPropagation(); close(); trigger.focus() }
        return
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault(); event.target.click(); trigger.focus(); return
      }
      if (!ordered.length || !['ArrowDown', 'ArrowUp'].includes(event.key)) return
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      ordered[(ordered.indexOf(event.target) + step + ordered.length) % ordered.length].focus()
    })

    const api = {
      el: root,
      trigger,
      close,
      setValue(value, allowed) {
        const next = SCOPE_OPTIONS.includes(value) ? value : '未配置'
        setText(content, next)
        optionNodes.forEach((node, index) => {
          node.hidden = !allowed.includes(SCOPE_OPTIONS[index])
          const on = SCOPE_OPTIONS[index] === next
          node.classList.toggle('is-selected', on)
          attr(node, 'aria-selected', on ? 'true' : 'false')
        })
      },
    }
    scopeSelects[id] = api
    return api.el
  }

  function createPolicySwitch(id) {
    const label = SHARE_POLICY_SWITCHES[id]
    const root = text('div', 'lark-doc-permission-ruleset')
    const row = text('div', 'lark-doc-permission-row')
    const toggle = button('lark-doc-permission-switch', '', () => {
      if (toggle.isConnected && !toggle.disabled) callHandler(handlers, 'onSetPermissionValue', id, toggle.getAttribute('aria-checked') !== 'true')
    })
    attr(toggle, 'aria-label', label)
    attr(toggle, 'data-capability', 'canManagePermission')
    const caption = text('span', 'lark-doc-permission-check-label', label)
    caption.addEventListener('click', () => { if (!toggle.disabled) { toggle.focus(); toggle.click() } })
    row.append(toggle, caption)
    root.appendChild(row)
    policySwitches.set(id, { toggle, root })
    return root
  }

  /**
   * 规则说明文字：真身 `_ruleset` 里的灰色 helper（12/18、缩进对齐复选文案起点），
   * 只是说明，不可点。
   */
  function createRuleTip(label) {
    return text('div', 'lark-doc-permission-rule-tip', label)
  }

  function update(state) {
    current = state
    const nested = !!state.passwordDialogOpen || !!state.secureLinkConfirmOpen
    dialog.inert = nested
    passwordSettings.inert = nested
    setAttr(dialog, 'aria-modal', !nested ? 'true' : null)
    setAttr(passwordSettings, 'aria-modal', !nested ? 'true' : null)
    const policy = state.sharePolicy || {}
    const snapshot = policy.snapshot
    const hasSwitch = id => typeof snapshot?.values?.[id] === 'boolean' && Array.isArray(snapshot?.supported?.[id])
    const externalSharingAvailable = hasSwitch('allowExternalSharing')
    for (const [id, { toggle, root }] of policySwitches) {
      const available = hasSwitch(id)
      const checked = snapshot?.values?.[id] === true
      toggle.disabled = !available || policy.status !== 'ready' || !snapshot?.canManage || !snapshot.supported[id].includes(!checked)
      root.classList.toggle('is-disabled', toggle.disabled)
      setAttr(toggle, 'role', available ? 'checkbox' : null)
      setAttr(toggle, 'aria-checked', available ? String(checked) : null)
      attr(toggle, 'aria-disabled', String(toggle.disabled))
      const unavailableReason = id === 'externalSharingManagersOnly' && externalSharingAvailable
        ? '宿主未提供仅管理者对外分享设置。' : POLICY_UNAVAILABLE_REASONS[id] || '宿主未提供此设置。'
      setAttr(toggle, 'aria-description', !available ? unavailableReason : null)
      toggle.title = !available ? unavailableReason : ''
      setText(toggle, available && checked ? '✓' : '')
    }
    outsideUnavailable.hidden = externalSharingAvailable || hasSwitch('externalSharingManagersOnly')
    collaboratorsUnavailable.hidden = hasSwitch('collaboratorsOrganizationOnly')
    setText(policyStatus, policy.error || ({ loading: '正在读取权限设置…', saving: '正在保存权限设置…' }[policy.status] || (!snapshot ? '权限策略服务未就绪' : '')))
    policyRetry.hidden = policy.status !== 'failed'
    policyQuery.hidden = policy.status !== 'unknown'
    policyNotice.hidden = !policyStatus.textContent
    secure.update(state)
    Object.keys(scopeSelects).forEach((id) => {
      const select = scopeSelects[id]
      const allowed = (snapshot?.supported?.[id] || []).map(code => SHARE_POLICY_LABELS[code])
      select.setValue(SHARE_POLICY_LABELS[snapshot?.values?.[id]], allowed)
      select.trigger.disabled = policy.status !== 'ready' || !snapshot?.canManage || !allowed.length
      if (select.trigger.disabled || !state.permissionDialogOpen || id === 'visitorAvatar' && !state.permissionAdvancedOpen) select.close()
      select.trigger.title = allowed.length ? '' : '当前宿主未提供此权限设置'
    })
    attr(collapseHead, 'aria-expanded', state.permissionAdvancedOpen ? 'true' : 'false')
    collapse.classList.toggle('is-open', !!state.permissionAdvancedOpen)
    caret.classList.toggle('is-open', !!state.permissionAdvancedOpen)
    syncChildren(collapseContent, advancedItems.map(node => ({ node, on: !!state.permissionAdvancedOpen })))
    syncChildren(layer, [
      { node: mask, on: true },
      { node: dialog, on: !!state.permissionDialogOpen && !state.passwordSettingsOpen },
      { node: passwordSettings, on: !!state.passwordSettingsOpen },
      { node: nestedMask, on: nested },
      { node: confirm.el, on: !!state.secureLinkConfirmOpen },
      { node: password.el, on: !!state.passwordDialogOpen },
    ])
    confirm.update(state)
    password.update(state)
    settingsSecure.update(state)
    setText(settingsFeedback, state.shareLinkError || (state.shareLinkBusy ? '正在更新链接设置…' : ''))
    settingsFeedback.hidden = !settingsFeedback.textContent
    settingsRetry.hidden = !state.shareLinkError && !state.shareLinkPending
    settingsRetry.disabled = !!state.shareLinkBusy
    setText(settingsRetry, state.shareLinkPending ? '查询原操作' : '重新载入')
  }

  return { el: layer, update, destroy() { Object.values(scopeSelects).forEach(select => select.close()) } }
}

function createSecureSection(handlers, { standalone = false } = {}) {
  let current = {}
  const root = text('div', 'lark-doc-secure-link')
  const operation = text('label', 'lark-doc-secure-link-operation')
  const checkbox = document.createElement('input')
  checkbox.className = 'lark-doc-secure-link-checkbox'
  checkbox.type = 'checkbox'
  const label = standalone ? '启用密码' : '启用加密链接'
  attr(checkbox, 'aria-label', label)
  checkbox.addEventListener('change', () => {
    checkbox.checked = !!current.secureLinkEnabled
    if (root.isConnected && !checkbox.disabled) callHandler(handlers, 'onToggleSecureLink')
  })
  operation.append(checkbox, text('span', 'lark-doc-secure-link-desc', label))
  root.appendChild(operation)
  const passwordArea = text('div', 'lark-doc-secure-link-password-area')
  const passwordRow = text('div', 'lark-doc-secure-link-password-row')
  passwordRow.appendChild(text('span', 'lark-doc-secure-link-password-label', '密码：'))
  const passwordValue = button('lark-doc-secure-link-password-val')
  const copyPassword = () => { if (root.isConnected && current.shareLinkWritable && current.shareLinkState?.passwordAvailable) callHandler(handlers, 'onCopyLinkAndPassword') }
  passwordValue.addEventListener('click', copyPassword)
  passwordRow.appendChild(passwordValue)
  const editPassword = button('lark-doc-secure-link-edit', '', () => { if (root.isConnected && !editPassword.disabled) callHandler(handlers, 'onOpenPasswordDialog') })
  attr(editPassword, 'aria-label', '修改密码')
  // 真身是空心描边铅笔（`EditOutlined`），不是实心块。
  editPassword.appendChild(svgIcon('EditOutlined', 16))
  if (standalone) editPassword.appendChild(text('span', '', '修改密码'))
  passwordRow.appendChild(editPassword)
  const copy = button('lark-doc-secure-link-copy-btn', '复制链接和密码', copyPassword)
  passwordRow.appendChild(copy)
  passwordArea.appendChild(passwordRow)
  const tip = text('p', 'lark-doc-secure-link-tip', SECURE_LINK_TIP)
  root.appendChild(passwordArea)
  root.appendChild(tip)
  return {
    root,
    update(state) {
      current = state
      checkbox.disabled = !state.shareLinkWritable || !state.secureLinkEnabled && !state.shareLinkState?.cryptoReady
      editPassword.disabled = !state.shareLinkWritable || !state.shareLinkState?.cryptoReady
      copy.disabled = passwordValue.disabled = !state.shareLinkWritable || !state.shareLinkState?.passwordAvailable
      checkbox.checked = !!state.secureLinkEnabled
      checkbox.classList.toggle('is-on', !!state.secureLinkEnabled)
      setText(passwordValue, state.secureLinkPassword)
      syncChildren(root, [
        { node: operation, on: true },
        { node: passwordArea, on: !!state.secureLinkEnabled },
        { node: tip, on: !!state.secureLinkEnabled },
      ])
    },
  }
}

function createConfirmView(handlers) {
  let current = {}
  const el = text('div', 'lark-doc-share-confirm')
  attr(el, 'role', 'dialog'); attr(el, 'aria-label', '提示'); attr(el, 'aria-modal', 'true')
  const header = text('div', 'lark-doc-share-modal-header')
  header.appendChild(text('h3', 'lark-doc-share-confirm-title', '启用链接密码'))
  const close = makeShareClose('lark-doc-share-close', '关闭', () => callHandler(handlers, 'onCancelSecureLinkConfirm'))
  replaceChildren(close, svgIcon('CloseOutlined', 20))
  header.appendChild(close)
  const body = text('div', 'lark-doc-share-confirm-body')
  SECURE_CONFIRM_MESSAGES.forEach(message => body.appendChild(text('p', 'lark-doc-share-confirm-text', message)))
  const footer = text('div', 'lark-doc-share-confirm-footer')
  footer.appendChild(button('lark-doc-share-btn-outlined', '取消', () => callHandler(handlers, 'onCancelSecureLinkConfirm')))
  const confirm = button('lark-doc-share-btn-filled', '确认', () => { if (el.isConnected && current.secureLinkConfirmOpen && !confirm.disabled) callHandler(handlers, 'onConfirmSecureLink') })
  footer.appendChild(confirm)
  el.appendChild(header); el.appendChild(body); el.appendChild(footer)
  return { el, update(state) { current = state; confirm.disabled = !state.shareLinkWritable || !state.shareLinkState?.cryptoReady } }
}

function createPasswordView(handlers) {
  let current = {}
  const el = text('div', 'lark-doc-share-password')
  attr(el, 'role', 'dialog'); attr(el, 'aria-label', '修改密码'); attr(el, 'aria-modal', 'true')
  const header = text('div', 'lark-doc-share-password-header')
  header.appendChild(text('h3', 'lark-doc-share-password-title', '修改密码'))
  header.appendChild(makeShareClose('lark-doc-share-close', '关闭', () => callHandler(handlers, 'onClosePasswordDialog')))
  const body = text('div', 'lark-doc-share-password-body')
  const content = text('div', 'lark-doc-share-password-content')
  const inputRow = text('div', 'lark-doc-share-password-input-row')
  const inputWrap = text('div', 'lark-doc-share-password-input')
  const input = document.createElement('input'); attr(input, 'aria-label', '请输入新密码'); input.placeholder = '请输入新密码'
  input.addEventListener('input', (event) => { if (el.isConnected && current.passwordDialogOpen && !input.disabled) callHandler(handlers, 'onSetPasswordDraft', event.target.value) })
  const clear = button('lark-doc-share-password-clear', '✕', () => callHandler(handlers, 'onSetPasswordDraft', ''))
  attr(clear, 'aria-label', '清空')
  inputWrap.appendChild(input); inputWrap.appendChild(clear)
  inputRow.appendChild(inputWrap)
  const random = button('lark-doc-share-btn-outlined lark-doc-share-password-random', '', () => callHandler(handlers, 'onRandomizePasswordDraft'))
  random.appendChild(svgIcon('gear')); random.appendChild(text('span', '', '随机生成'))
  inputRow.appendChild(random); content.appendChild(inputRow)
  const rules = text('div', 'lark-doc-share-password-rules'); content.appendChild(rules)
  content.appendChild(text('p', 'lark-doc-share-password-hints', '安全提示：请勿使用个人常用或其他平台中的密码'))
  const footer = text('div', 'lark-doc-share-password-footer')
  footer.appendChild(button('lark-doc-share-btn-outlined', '取消', () => callHandler(handlers, 'onClosePasswordDialog')))
  const save = button('lark-doc-share-btn-filled', '保存', () => { if (el.isConnected && current.passwordDialogOpen && !save.disabled) callHandler(handlers, 'onSaveSharePassword') })
  footer.appendChild(save)
  content.appendChild(footer); body.appendChild(content); el.appendChild(header); el.appendChild(body)
  function update(state) {
    current = state
    input.disabled = !state.shareLinkWritable
    clear.disabled = random.disabled = !state.shareLinkWritable
    setInputValue(input, state.passwordDraft)
    save.disabled = !!state.sharePasswordSaveDisabled
    setAttr(save, 'aria-disabled', state.sharePasswordSaveDisabled ? 'true' : 'false')
    clear.style.display = state.passwordDraft ? '' : 'none'
    rules.textContent = ''
    ;(state.sharePasswordRules || []).forEach((rule) => {
      const row = text('div', `lark-doc-share-password-rule is-${rule.state}`)
      const icon = text('span', 'lark-doc-share-password-rule-icon')
      icon.innerHTML = rule.state === 'error' ? '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor"/><path d="m7.5 8.5 9 7m0-7-9 7" stroke="var(--ld-share-surface)" stroke-width="2"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor"/><path d="m7 12 3.2 3.2L17 8.8" stroke="var(--ld-share-surface)" stroke-width="2"/></svg>'
      row.appendChild(icon); row.appendChild(text('span', 'lark-doc-share-password-rule-text', rule.text)); rules.appendChild(row)
    })
    syncChildren(inputWrap, [{ node: input, on: true }, { node: clear, on: !!state.passwordDraft }])
  }
  return { el, update }
}

export { createPermissionView }
