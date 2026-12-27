import { button, callHandler, text } from './overlayShared'
import { iconNode } from './icon'
import { QR_CODE_DARK, QR_CODE_LIGHT } from './palette'

export function createShareQrView(handlers) {
  const layer = text('div', 'lark-doc-share-qr-dialog')
  const head = text('header', 'lark-doc-share-qr-head')
  const title = text('strong', 'lark-doc-share-qr-title')
  const back = button('lark-doc-share-qr-back', '', () => callHandler(handlers, 'onCloseShareQrCode'))
  back.setAttribute('aria-label', '返回分享')
  back.appendChild(iconNode('chevronDown', 16))
  head.append(back, title)
  const canvas = document.createElement('canvas')
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', '文档二维码')
  const desc = text('p', 'lark-doc-share-qr-desc')
  const status = text('p', 'lark-doc-share-qr-status')
  status.setAttribute('role', 'status')
  const retry = button('lark-doc-share-qr-action', '重试', () => {
    if (!current) return
    if (options.pending) callHandler(handlers, 'onQueryShareLink')
    else callHandler(handlers, 'onShareChannel', current.type)
  })
  const details = text('div', 'lark-doc-share-qr-tip')
  const message = text('span', '')
  const password = text('code', 'lark-doc-share-qr-password')
  const changeScope = button('lark-doc-share-qr-action', '点击开启', () => {
    if (changeScope.disabled) return
    confirming = true
    update(current, options)
    cancel.focus({ preventScroll: true })
  })
  const setPassword = button('lark-doc-share-qr-action', '启用密码', () => callHandler(handlers, 'onPasswordSetting'))
  details.append(message, password, changeScope, setPassword)
  const prompt = text('div', 'lark-doc-share-qr-tip')
  const cancel = button('lark-doc-share-qr-action', '取消', () => {
    confirming = false
    update(current, options)
    changeScope.focus({ preventScroll: true })
  })
  const confirm = button('lark-doc-share-qr-action', '开启', () => {
    if (confirm.disabled || !confirming) return
    confirming = false
    update(current, options)
    callHandler(handlers, 'onEnableShareQrPublicRead')
    back.focus({ preventScroll: true })
  })
  prompt.append(text('span', '', '开启后，获得此链接的人可阅读文档。'), cancel, confirm)
  layer.append(head, canvas, desc, status, retry, details, prompt)
  let current, options, confirming = false, drawn

  function update(qr, next = {}) {
    if (!qr) {
      if (drawn) canvas.width = canvas.height = 0
      current = drawn = null
      confirming = false
      password.textContent = ''
      return
    }
    if (current?.type !== qr.type) confirming = false
    current = qr
    options = next
    const { link, writable, passwordEnabled, error } = next
    const ready = !!qr.modules && !!link && qr.revision === link.revision && !error
    title.textContent = qr.title
    desc.textContent = qr.type === 'wechat' ? '用微信扫码打开文档' : '扫码分享文档'
    canvas.hidden = desc.hidden = !ready
    const failure = qr.error || error
    status.hidden = ready
    status.textContent = ready ? '' : failure || '正在准备二维码…'
    retry.textContent = next.pending ? '查询原操作' : '重试'
    retry.hidden = !failure && !next.pending
    retry.disabled = !!next.busy

    const restricted = link?.audience === 'collaborators'
    if (!ready || !restricted || !writable) confirming = false
    details.hidden = !ready || confirming || (!restricted && !passwordEnabled)
    message.textContent = !ready ? '' : restricted ? '在应用外分享前，请开启链接阅读权限。'
      : link.enabled ? '访问需要密码' : '分享链接支持设置密码'
    password.textContent = ready && passwordEnabled && link.enabled && link.passwordAvailable ? link.password : ''
    password.hidden = !password.textContent
    changeScope.hidden = !restricted || !writable
    changeScope.disabled = !writable
    setPassword.hidden = !ready || restricted || link.enabled || !passwordEnabled
    setPassword.disabled = !writable
    prompt.hidden = !confirming
    confirm.disabled = !confirming || !writable

    if (!ready) {
      if (drawn) canvas.width = canvas.height = 0
      drawn = null
      return
    }
    if (drawn === qr.modules) return
    drawn = qr.modules
    const scale = 5, quiet = 4, side = (qr.size + quiet * 2) * scale
    canvas.width = canvas.height = side
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = QR_CODE_LIGHT; ctx.fillRect(0, 0, side, side); ctx.fillStyle = QR_CODE_DARK
    for (let i = 0; i < qr.modules.length; i += 1) {
      if (qr.modules[i]) ctx.fillRect(((i % qr.size) + quiet) * scale, (Math.floor(i / qr.size) + quiet) * scale, scale, scale)
    }
  }
  return {
    el: layer,
    update,
    cancelConfirm() {
      if (!confirming) return false
      cancel.click()
      return true
    },
  }
}
