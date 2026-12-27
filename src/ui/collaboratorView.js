import { replaceChildren } from '../utils/replaceChildren'
/**
 * 协作者二级弹窗（飞书 04 §4.2.3）：管理协作者 → 添加协作者。
 *
 * 两个弹窗替换分享 popover 的位置而**不加暗遮罩**（真身截图背景文档清晰可见，
 * 顶部「分享 / 编辑」按钮仍可辨）——与权限设置 Dialog 的半透明遮罩不同。
 * 返回箭头与 Escape 返回上一层，点外部关闭分享浮层。
 *
 * 几何全部照真身 2× 截图量取（CSS = device/2）：
 * - 头 56 高、左内边距 16、箭头 20（chevron 旋转 180°）、标题 14/600、箭头到标题 6；
 * - 成员行头像 32（蓝渐变 #3F7AFF→#2663F1，字取名字后两字）、姓名 14、
 *   「所有者 / 外部」标签 12/高 16/圆角 4/底 #D2DEFD/字 #1556F0、部门 13 灰；
 *   右侧角色是**纯文字**（真身实测「可管理」后面没有三角，不是下拉）；
 * - 底部「添加协作者」行 60 高、上边框、图标 18 + 文字 14。
 *
 * 业务全走既有 shareMembers / shareDirectory / shareInvitation 状态与 handler，
 * 这里只做渲染与显隐路由，不新增写入语义。
 */
import { applyStyle, setText, syncChildren } from './dom'
import { iconNode } from './icon'
import { attr, button, callHandler, setInputValue, text } from './overlayShared'
import { editableShareSource, isApprovalShareSource } from '../components/lark-doc/editor/shareContent'

/** 返回箭头：飞书头部是 20 的细线左尖角，复用 chevron-right 旋转 180°（见 CSS）。 */
function backHeader(title, className, onBack) {
  const header = text('div', className)
  const back = button('lark-doc-collab-back', '', onBack)
  attr(back, 'aria-label', '返回')
  back.appendChild(iconNode('chevron-right', 20))
  header.appendChild(back)
  header.appendChild(text('h3', 'lark-doc-collab-title', title))
  return header
}

/**
 * 头像字：真身账号「崔健军」在 32 头像里显示「健军」——取名字后两字；
 * 拉丁名（bob）取首字母大写。
 */
export function contactLabel(candidate) {
  const type = { group: '群组', 'user-group': '用户组', agent: '机器人', department: '部门' }[candidate.kind]
  return [candidate.displayName || candidate.principalId, type, candidate.memberCount && candidate.memberCount + ' 人',
    candidate.isExternal && '外部', candidate.department].filter(Boolean).join(' · ')
}

function avatarLabel(name) {
  const value = String(name || '')
  if (!value) return ''
  if (/[\u4e00-\u9fa5]/.test(value)) return value.slice(-2)
  return value.slice(0, 1).toUpperCase()
}

/** 角色口径（05 §5.5.1 + shareModel INVITE_SCOPES）。 */
function roleLabel(member) {
  const scopes = member.scopes || []
  if (scopes.includes('grant.manage')) return '可管理'
  if (scopes.includes('document.write')) return '可编辑'
  return scopes.includes('document.read') ? '可阅读' : '无访问权限'
}

function createRoleControl(handlers, person) {
  const label = text('label', 'lark-doc-collab-role-label', person?.displayName || '授予权限')
  const select = document.createElement('select')
  select.className = 'lark-doc-collab-role-select'
  for (const [value, name] of [['read', '可阅读'], ['edit', '可编辑'], ['manage', '可管理']]) {
    const option = text('option', '', name); option.value = value; select.appendChild(option)
  }
  select.addEventListener('change', () => callHandler(handlers, 'onSetShareInviteRole', select.value, ...(person ? [person.principalId] : [])))
  label.appendChild(select)
  return { label, select }
}

function createManageView(options) {
  const handlers = options.handlers || {}
  const state = {}
  const root = text('div', 'lark-doc-collab-manage')
  attr(root, 'role', 'dialog'); attr(root, 'aria-label', '管理协作者')

  root.appendChild(backHeader('管理协作者', 'lark-doc-collab-header', () => callHandler(handlers, 'onBackFromCollaboratorManage')))
  root.appendChild(text('p', 'lark-doc-collab-subtitle', '所有可访问此文档的用户'))

  const list = text('div', 'lark-doc-collab-list')
  root.appendChild(list)

  const footer = text('div', 'lark-doc-collab-footer')
  const add = button('lark-doc-collab-add-btn', '', () => callHandler(handlers, 'onOpenCollaboratorAdd'))
  attr(add, 'aria-label', '添加协作者')
  add.appendChild(iconNode('members', 18))
  add.appendChild(text('span', '', '添加协作者'))
  footer.appendChild(add)
  root.appendChild(footer)

  const memberActions = text('div', 'lark-doc-collab-footer')
  const { label: memberRole, select } = createRoleControl(handlers)
  const feedback = text('p', 'lark-doc-collab-status'); attr(feedback, 'role', 'status')
  const save = button('lark-doc-collab-btn-filled', '保存权限', () => callHandler(handlers, 'onSubmitShareInvitation'))
  let removing = false
  const remove = button('lark-doc-collab-btn-outlined', '移除协作者', () => { removing = true; render() })
  const confirmRemove = button('lark-doc-collab-btn-filled', '确认移除', () => { removing = false; callHandler(handlers, 'onSubmitShareMemberRemoval') })
  const cancel = button('lark-doc-collab-btn-outlined', '返回', () => { removing = false; callHandler(handlers, 'onCancelShareInvitation') })
  const query = button('lark-doc-collab-btn-outlined', '查询原操作', () => callHandler(handlers, 'onQueryShareInvitation'))
  memberActions.append(memberRole, feedback, save, remove, confirmRemove, cancel, query)
  root.insertBefore(memberActions, footer)

  const rows = new Map()
  function render() {
    const members = state.shareMembers || {}
    const items = members.status === 'ready' ? members.items || [] : []
    const invitation = state.shareInvitation || {}
    if (!invitation.changeMember || invitation.status !== 'confirm') removing = false
    const editing = invitation.changeMember && invitation.status === 'confirm'
    memberActions.hidden = !invitation.changeMember
    add.disabled = !!invitation.changeMember && (editing || ['sending', 'unknown', 'querying', 'blocked'].includes(invitation.status) ||
      invitation.status === 'committed' && !invitation.verified)
    select.options[2].disabled = invitation.candidate?.kind === 'department' || isApprovalShareSource(invitation)
    select.value = invitation.role || 'read'
    memberRole.hidden = !editing || removing
    save.hidden = remove.hidden = !editing || removing
    confirmRemove.hidden = !editing || !removing
    cancel.hidden = !['failed', 'confirm', 'committed'].includes(invitation.status) || invitation.status === 'committed' && !invitation.verified
    query.hidden = !(['unknown', 'blocked'].includes(invitation.status) || invitation.status === 'committed' && !invitation.verified)
    const name = invitation.candidate?.displayName || ''
    setText(feedback, invitation.error || (removing ? `移除 ${name} 的${isApprovalShareSource(invitation) ? '申请授权' : '分享权限'}？` : editing ? name :
      invitation.verified ? '协作者权限已更新' : '正在确认协作者权限…'))
    setText(list, members.status === 'loading' ? '正在加载协作者…'
      : members.status === 'failed' ? members.error || '无法加载协作者，请重试。'
      : !items.length ? '暂无协作者' : '')
    if (members.status !== 'ready' || !items.length) {
      rows.forEach(node => node.remove()); rows.clear(); return
    }
    syncChildren(list, items.map(member => {
      let row = rows.get(member.principalId)
      if (!row) {
        row = text('div', 'lark-doc-collab-member')
        const avatar = text('span', 'lark-doc-collab-avatar')
        const main = text('div', 'lark-doc-collab-member-main')
        const title = text('div', 'lark-doc-collab-member-title')
        const name = text('span', 'lark-doc-collab-name')
        const tag = text('span', 'lark-doc-collab-tag')
        const dept = text('span', 'lark-doc-collab-dept')
        title.append(name, tag)
        main.append(title, dept)
        const role = text('span', 'lark-doc-collab-role')
        const edit = button('lark-doc-collab-btn-outlined', '管理权限', () => callHandler(handlers, 'onPrepareShareMemberChange', member.principalId))
        row.append(avatar, main, role, edit)
        row._parts = { avatar, name, tag, dept, role, edit }
        rows.set(member.principalId, row)
      }
      const parts = row._parts
      // listMembers 只回 principalId/scopes/sources（providers/authorization.js:348）。
      // displayName / department / isOwner / isExternal 缺哪个就隐藏哪个，不臆造。
      const label = member.displayName || member.principalId || ''
      setText(parts.avatar, ({ group: '群', agent: '机', department: '部', 'user-group': '组' })[member.kind] || avatarLabel(label))
      setText(parts.name, label)
      const tagText = member.isOwner ? '所有者' : member.isExternal ? '外部' : ''
      setText(parts.tag, tagText)
      parts.tag.hidden = !tagText
      setText(parts.dept, member.department || '')
      parts.dept.hidden = !member.department
      setText(parts.role, roleLabel(member))
      const source = editableShareSource(member), approval = isApprovalShareSource(source)
      parts.edit.hidden = member.isOwner === true || member.principalId === state.shareActorId || !source
      parts.edit.disabled = add.disabled
      setText(parts.edit, approval ? '管理申请权限' : '管理权限')
      attr(parts.edit, 'aria-label', `管理 ${label} 的${approval ? '申请权限' : '权限'}`)
      return { node: row, on: true }
    }))
  }

  return {
    el: root,
    update(next) { Object.assign(state, next); render() },
  }
}

function createAddView(options) {
  const handlers = options.handlers || {}
  const state = {}
  const root = text('div', 'lark-doc-collab-add')
  attr(root, 'role', 'dialog'); attr(root, 'aria-label', '添加协作者')

  const form = text('div')
  form.appendChild(backHeader('添加协作者', 'lark-doc-collab-header', () => callHandler(handlers, 'onCloseCollaboratorAdd')))

  const search = text('div', 'lark-doc-collab-search')
  let pickerOpen = false, cancelBackToShare = false, trail = []
  let anchorStyle
  const staged = new Map()
  const input = document.createElement('input')
  attr(input, 'aria-label', '搜索用户、群组、部门、用户组或智能体')
  input.placeholder = '搜索用户、群组、部门、用户组或智能体'
  input.addEventListener('input', event => callHandler(handlers, 'onSetShareInviteQuery', event.target.value))
  search.appendChild(input)
  const addSign = button('lark-doc-collab-search-add', '', () => {
    if (state.shareInviteOptions?.browse === true) {
      openPicker()
      return
    }
    input.focus()
    if (input.value.trim()) callHandler(handlers, 'onSearchShareDirectory')
  })
  attr(addSign, 'aria-label', '搜索协作者')
  addSign.appendChild(iconNode('plus', 16))
  search.appendChild(addSign)
  form.appendChild(search)

  const results = text('div', 'lark-doc-collab-results')
  form.appendChild(results)
  const status = text('p', 'lark-doc-collab-status'); attr(status, 'role', 'status')
  form.appendChild(status)
  const { label: roleLabel, select: role } = createRoleControl(handlers)
  form.appendChild(roleLabel)
  const invitationOptions = createInvitationOptions(handlers)
  form.appendChild(invitationOptions.el)

  const footer = text('div', 'lark-doc-collab-add-footer')
  const cancel = button('lark-doc-collab-btn-outlined', '取消', () => callHandler(handlers, 'onCloseCollaboratorAdd'))
  const send = button('lark-doc-collab-btn-filled', '发送', () => callHandler(handlers, 'onSubmitShareInvitation'))
  const query = button('lark-doc-collab-btn-outlined', '查询原邀请操作', () => callHandler(handlers, 'onQueryShareInvitation'))
  footer.append(cancel, query, send)
  form.appendChild(footer)

  const picker = text('section', 'lark-doc-collab-picker')
  const pickerSearch = text('div', 'lark-doc-collab-search')
  const pickerInput = document.createElement('input')
  attr(pickerInput, 'aria-label', '搜索联系人')
  pickerInput.placeholder = input.placeholder
  pickerInput.addEventListener('input', () => {
    if (!state.shareInviteOptions?.batch) staged.clear()
    if (pickerInput.value.trim()) {
      callHandler(handlers, 'onSetShareInviteQuery', pickerInput.value)
    } else browse(trail[trail.length - 1] || null)
  })
  pickerSearch.appendChild(pickerInput)
  const organization = button('lark-doc-collab-btn-outlined', '组织架构', () => {
    const parent = state.shareInviteOptions?.organizationRoot || null
    trail = parent ? [parent] : []
    browse(parent)
  })
  const upper = button('lark-doc-collab-btn-outlined', '返回上级', () => {
    trail.pop(); browse(trail[trail.length - 1] || null); (upper.hidden ? organization : upper).focus()
  })
  const picked = text('span', 'lark-doc-collab-status'); attr(picked, 'role', 'status')
  const tree = text('div', 'lark-doc-collab-results')
  const pickerCancel = button('lark-doc-collab-btn-outlined', '取消', () => {
    pickerOpen = false; staged.clear()
    callHandler(handlers, 'onSetShareInviteQuery', '')
    if (cancelBackToShare) callHandler(handlers, 'onCloseCollaboratorAdd')
    else { render(); addSign.focus() }
  })
  const pick = button('lark-doc-collab-btn-filled', '确认', () => {
    if (!staged.size) return
    const selection = state.shareInviteOptions?.batch ? [...staged.values()] : staged.keys().next().value
    pickerOpen = false; staged.clear(); render(); input.focus()
    callHandler(handlers, 'onSelectShareInviteCandidate', selection)
  })
  const pickerFooter = text('div', 'lark-doc-collab-add-footer'); pickerFooter.append(picked, pickerCancel, pick)
  picker.append(backHeader('选择联系人', 'lark-doc-collab-header', () => pickerCancel.click()), pickerSearch, organization, upper, tree, pickerFooter)
  picker.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    if (event.isComposing) return
    event.preventDefault()
    pickerCancel.click()
  })
  root.append(form, picker)
  function openPicker(backToShare = false) {
    if (addSign.disabled || state.shareInviteOptions?.browse !== true) return false
    pickerOpen = true
    staged.clear()
    cancelBackToShare = backToShare
    browse(null)
    pickerInput.focus({ preventScroll: true })
    return true
  }
  function browse(parent) {
    if (!parent) trail = []
    if (!state.shareInviteOptions?.batch) staged.clear()
    callHandler(handlers, 'onBrowseShareDirectory', parent); render()
  }

  const rows = new Map()
  function render() {
    const directory = state.shareDirectory || {}, invitation = state.shareInvitation || {}
    setInputValue(input, state.shareInviteQuery)
    setInputValue(pickerInput, state.shareInviteQuery)
    const items = directory.status === 'ready' ? (directory.items || []).filter(item => pickerOpen || !item.browseOnly) : []
    if (!state.collaboratorAddOpen || state.shareInviteOptions?.browse !== true) { pickerOpen = false; staged.clear() }
    picker.hidden = !pickerOpen
    form.hidden = pickerOpen
    root.classList.toggle('is-contact-picker', pickerOpen)
    applyStyle(root, pickerOpen ? null : anchorStyle)
    const confirming = !!invitation.candidate
    const heading = confirming ? '邀请协作者' : '添加协作者'
    attr(root, 'aria-label', pickerOpen ? '选择联系人' : heading)
    setText(form.querySelector('h3'), heading)
    search.hidden = results.hidden = confirming
    invitationOptions.update(state)
    attr(addSign, 'aria-label', state.shareInviteOptions?.browse === true ? '选择联系人' : '搜索协作者')
    addSign.disabled = ['sending', 'querying', 'unknown', 'blocked'].includes(invitation.status)
    if (pickerOpen) {
      upper.hidden = trail.length === 0
      setText(picked, `已选：${staged.size} 个`)
      pick.disabled = !staged.size
      replaceChildren(tree, ...items.map((candidate, index) => {
        const row = text('div', 'lark-doc-collab-picker-row')
        const selected = staged.has(candidate.principalId)
        const choose = button('lark-doc-collab-candidate', contactLabel(candidate), () => {
          if (staged.has(candidate.principalId)) staged.delete(candidate.principalId)
          else {
            if (!state.shareInviteOptions?.batch) staged.clear()
            staged.set(candidate.principalId, candidate)
          }
          render()
          if (state.shareInviteOptions?.batch) tree.children[index]?.firstElementChild?.focus()
          else (pick.disabled ? organization : pick).focus()
        })
        choose.disabled = candidate.browseOnly === true || (!selected && staged.size >= 20)
        attr(choose, 'aria-pressed', String(selected))
        row.append(choose)
        if (candidate.kind === 'department') {
          const lower = button('lark-doc-collab-btn-outlined', '下级', () => {
            trail.push(candidate.principalId); browse(candidate.principalId); upper.focus()
          })
          attr(lower, 'aria-label', `查看 ${candidate.displayName} 的下级`); row.append(lower)
        }
        return row
      }))
      if (!items.length) setText(tree, directory.error || (directory.status === 'loading' ? '正在加载…' : '暂无联系人'))
    }
    const verifying = invitation.status === 'committed' && !invitation.verified
    const canQuery = !!invitation.operationId && (verifying || ['unknown', 'blocked'].includes(invitation.status))
    const invitationMessage = invitation.error || {
      preparing: '正在确认协作者版本…', sending: '正在发送邀请…', querying: '正在查询原邀请操作…',
      confirm: invitation.candidates?.length > 1 ? `已选择 ${invitation.candidates.length} 个联系人` :
        invitation.candidate ? `已选择 ${invitation.candidate.displayName || invitation.candidate.principalId}` : '',
      committed: verifying ? '正在确认协作者权限…' : '协作者权限已保存',
    }[invitation.status]
    setText(status, invitationMessage || (directory.status === 'loading' ? '正在搜索…'
      : ['failed', 'blocked'].includes(directory.status) ? directory.error || '搜索失败，请重试。'
      : directory.status === 'ready' && !items.length ? '未找到协作者' : ''))
    rows.forEach(node => { if (!items.some(item => item.principalId === node.dataset.principal)) { node.remove(); rows.delete(node.dataset.principal) } })
    syncChildren(results, items.map(candidate => {
      let row = rows.get(candidate.principalId)
      if (!row) {
        row = button('lark-doc-collab-candidate', '', () => callHandler(handlers, 'onSelectShareInviteCandidate', candidate.principalId))
        row.dataset.principal = candidate.principalId
        // 真身候选行是「头像 + 主名（+ 外部标签）/ 部门」两行结构；群组行尾是
        // 全角括号人数「（20）」。resolveMentions 只回 displayName/kind，缺的字段
        // （部门 / 外部 / 人数）就不画，等协议补齐再显示。
        const avatar = text('span', 'lark-doc-collab-avatar')
        const main = text('div', 'lark-doc-collab-member-main')
        const title = text('div', 'lark-doc-collab-member-title')
        const name = text('span', 'lark-doc-collab-name')
        const tag = text('span', 'lark-doc-collab-tag')
        const count = text('span', 'lark-doc-collab-count')
        const dept = text('span', 'lark-doc-collab-dept')
        title.append(name, tag, count)
        main.append(title, dept)
        row.append(avatar, main)
        row._parts = { avatar, name, tag, count, dept }
        rows.set(candidate.principalId, row)
      }
      const parts = row._parts
      const label = candidate.displayName || candidate.principalId || ''
      setText(parts.avatar, ({ group: '群', agent: '机', department: '部', 'user-group': '组' })[candidate.kind] || avatarLabel(label))
      setText(parts.name, label)
      setText(parts.tag, candidate.isExternal ? '外部' : '')
      parts.tag.hidden = !candidate.isExternal
      setText(parts.count, candidate.memberCount ? `（${candidate.memberCount}）` : '')
      parts.count.hidden = !candidate.memberCount
      setText(parts.dept, candidate.department || '')
      parts.dept.hidden = !candidate.department
      attr(row, 'aria-label', `选择协作者 ${label}`)
      return { node: row, on: true }
    }))
    roleLabel.hidden = !invitation.candidate || !!invitation.items?.[0]?.role
    role.disabled = invitation.status !== 'confirm'
    role.options[2].disabled = invitation.items?.some(item => item.kind === 'department') === true
    role.value = invitation.role || 'read'
    setText(send, state.shareInviteOptions?.notify === true && invitation.options?.notify !== false ? '发送' : '完成')
    send.disabled = !invitation.candidate || invitation.status !== 'confirm'
    query.hidden = !canQuery
  }

  return {
    el: root,
    openPicker,
    update(next, style) { anchorStyle = style; Object.assign(state, next); render() },
  }
}

function inviteCheckbox(handlers, key, label, desc) {
  const row = text('label', 'lark-doc-collab-check-row')
  const box = document.createElement('input')
  box.type = 'checkbox'
  box.className = 'lark-doc-collab-checkbox'
  box.addEventListener('change', () => callHandler(handlers, 'onSetShareInviteOption', key, box.checked))
  row.appendChild(box)
  row.appendChild(text('span', 'lark-doc-collab-check-label', label))
  if (desc) row.appendChild(text('span', 'lark-doc-collab-check-desc', desc))
  return { row, box }
}

function createInvitationOptions(handlers) {
  const el = text('div', 'lark-doc-collab-invite-options')
  const warning = text('p', 'lark-doc-collab-warning')
  attr(warning, 'aria-live', 'polite')
  const rows = new Map(), roles = text('div', 'lark-doc-collab-roles')
  const subpages = inviteCheckbox(handlers, 'includeSubpages', '允许协作者同时访问子页面', '尚未勾选，则添加的协作者仅可访问当前页面')
  const notify = inviteCheckbox(handlers, 'notify', '发送通知')
  const note = document.createElement('textarea'); attr(note, 'aria-label', '邀请备注'); note.maxLength = 500
  note.addEventListener('input', () => callHandler(handlers, 'onSetShareInviteOption', 'note', note.value))
  el.append(warning, roles, subpages.row, notify.row, note)
  return { el, update(state) {
    const capabilities = state.shareInviteOptions || {}, invitation = state.shareInvitation || {}, draft = invitation.options || {}
    const external = invitation.candidate?.isExternal || invitation.candidates?.some(item => item.isExternal)
    warning.hidden = !external
    setText(warning, external ? '注意：所选协作者中有外部用户。分享具有文档分享权限的外部用户可查看协作者列表。' : '')
    const entries = invitation.items?.filter(item => item.role) || []
    if (!entries.length) rows.clear()
    syncChildren(roles, entries.map(item => {
      const person = invitation.candidates.find(candidate => candidate.principalId === item.subject)
      if (!rows.has(item.subject)) rows.set(item.subject, createRoleControl(handlers, person))
      const { label, select } = rows.get(item.subject)
      select.disabled = invitation.status !== 'confirm'
      select.options[2].disabled = item.kind === 'department'
      select.value = item.role
      return { node: label, on: true }
    }))
    const locked = !['idle', 'preparing', 'confirm'].includes(invitation.status || 'idle')
    for (const [key, field] of [['includeSubpages', subpages], ['notify', notify]]) {
      field.box.checked = capabilities[key] === true && (key === 'notify' ? draft[key] !== false : draft[key] === true)
      field.box.disabled = capabilities[key] !== true || locked
      field.box.classList.toggle('is-on', field.box.checked)
    }
    setText(subpages.row.lastElementChild, subpages.box.checked ? '已勾选，则添加的协作者可以访问当前页面及子页面' : '尚未勾选，则添加的协作者仅可访问当前页面')
    note.placeholder = capabilities.notify === true ? '添加备注（消息会发送到飞书会话）' : '当前宿主未配置邀请消息'
    note.disabled = notify.box.disabled || !notify.box.checked
    note.hidden = !notify.box.checked
    setInputValue(note, draft.note)
  } }
}

export { createManageView, createAddView, createInvitationOptions }
