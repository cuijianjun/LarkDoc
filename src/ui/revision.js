import { replaceChildren } from '../utils/replaceChildren'
/** RevisionPanel 原生 DOM 积木（阶段 5-G）。 */
import { validateUploadFile } from '../core/media/upload'
import { iconNode } from './icon'
import { applyStyle, mountNode, setAttr, setText, syncChildren } from './dom'

const ICONS = { 'go-next': 'rev-next', 'go-previous': 'rev-prev', copyAnchor: 'link', reject: 'close', accept: 'rev-accept' }

function makeButton(button, item, handlers) {
  const node = document.createElement('button')
  node.type = 'button'
  node.className = 'lark-doc-revision-btn'
  if (button.tone === 'danger') node.classList.add('is-reject')
  if (button.tone === 'success') node.classList.add('is-accept')
  node.dataset.revisionAction = button.id
  setAttr(node, 'aria-label', button.tooltip || (button.id === 'go-previous' ? '上一个 (↑)' : button.id))
  node.appendChild(iconNode(ICONS[button.id], button.iconSize))
  node.addEventListener('mousedown', event => event.preventDefault())
  node.addEventListener('click', () => { if (node.isConnected && !node.disabled) handlers.onButton?.(button.id, item.id) })
  return node
}

function createPanel(item, buttons, handlers) {
  const panel = document.createElement('div')
  panel.className = 'lark-doc-revision-panel'
  panel.setAttribute('role', 'dialog')
  panel.addEventListener('mouseenter', () => handlers.onEnter(item.id))
  panel.addEventListener('mouseleave', () => handlers.onLeave())
  const head = document.createElement('div'); head.className = 'lark-doc-revision-head'
  const label = document.createElement('span'); label.className = 'lark-doc-revision-label'; head.appendChild(label)
  const controls = document.createElement('div'); controls.className = 'lark-doc-revision-controls'
  const cells = buttons.map((button) => {
    const cell = document.createElement('span'); cell.className = 'lark-doc-revision-cell'
    if (button.split) { const split = document.createElement('span'); split.className = 'lark-doc-revision-split'; split.setAttribute('aria-hidden', 'true'); cell.appendChild(split) }
    else cell.appendChild(makeButton(button, item, handlers))
    return cell
  })
  syncChildren(controls, cells.map((node) => ({ node, on: true }))); head.appendChild(controls)
  const reply = document.createElement('div'); reply.className = 'lark-doc-revision-reply'
  const avatar = document.createElement('span'); avatar.className = 'lark-doc-revision-avatar'; avatar.setAttribute('aria-hidden', 'true'); avatar.appendChild(iconNode('rev-avatar', 18))
  const main = document.createElement('div'); main.className = 'lark-doc-revision-main'
  const meta = document.createElement('div'); meta.className = 'lark-doc-revision-meta'
  const author = document.createElement('span'); author.className = 'lark-doc-revision-author'
  const time = document.createElement('span'); time.className = 'lark-doc-revision-time'; time.textContent = '时间未知'; meta.append(author, time)
  const body = document.createElement('div'); body.className = 'lark-doc-revision-body'; const strong = document.createElement('b'); body.appendChild(strong); main.append(meta, body); reply.append(avatar, main)
  const input = document.createElement('div'); input.className = 'lark-doc-revision-input'
  const zone = document.createElement('textarea'); zone.className = 'lark-doc-revision-input-zone'; zone.setAttribute('aria-label', '回复'); zone.placeholder = '回复...'; zone.disabled = true; zone.textContent = '修订讨论服务尚未接入，暂不可用。'
  const image = document.createElement('button'); image.type = 'button'; image.className = 'lark-doc-revision-input-btn'; image.setAttribute('aria-label', '插入图片'); image.disabled = true; image.addEventListener('mousedown', (event) => event.preventDefault()); image.appendChild(iconNode('rev-image', 16)); input.append(zone, image)
  panel.append(head, reply)
  panel.__ld = { label, controls, buttons: cells.flatMap((cell) => [...cell.querySelectorAll('button')]), author, strong, body, input, main, zone, image }
  return panel
}

// 讨论存储、去重与附件权限归宿主。面板只保留当前输入和服务已确认的回复。
function bindDiscussion(panel, id, service) {
  const { main, input, zone, image } = panel.__ld
  const list = document.createElement('div'), status = document.createElement('span')
  list.className = 'lark-doc-revision-replies'
  status.setAttribute('role', 'status')
  main.append(list, status)
  const picker = document.createElement('input'), send = document.createElement('button')
  picker.hidden = true
  picker.type = 'file'
  picker.accept = 'image/png,image/jpeg,image/webp,image/gif'
  send.type = 'button'
  send.textContent = '发送'
  send.setAttribute('aria-label', '发送回复')
  input.append(picker, send)
  panel.classList.add('has-discussion')
  zone.value = ''
  let file, thread, busy = true
  const valid = () => panel.isConnected && service.current()
  function sync() {
    zone.disabled = busy || !!service.pending(id) || thread?.canReply !== true || !service.canReply()
    image.disabled = zone.disabled || thread?.canUpload !== true
    image.setAttribute('aria-label', file ? '移除图片' : '插入图片')
    send.disabled = zone.disabled || (!zone.value.trim() && !file)
  }
  function show(value) {
    thread = value
    replaceChildren(list)
    for (const reply of thread?.replies || []) {
      if (!reply || reply.tombstone) continue
      const row = document.createElement('div')
      row.textContent = [reply.author, reply.text].filter(x => typeof x === 'string').join(' · ')
      if (typeof reply.image === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/]+=*$/i.test(reply.image)) {
        const img = document.createElement('img')
        img.alt = '回复图片'
        img.src = reply.image
        row.append(img)
      }
      list.append(row)
    }
    busy = false
    sync()
  }
  sync()
  image.onclick = () => {
    if (!valid() || image.disabled) return
    if (!file) return picker.click()
    file = null; status.textContent = ''; sync()
  }
  picker.onchange = () => {
    const next = picker.files?.[0]
    picker.value = ''
    if (!valid() || image.disabled || !next) return
    try {
      validateUploadFile(next, { maxSize: service.maxSize, mime: picker.accept.split(',') })
      file = next
      status.textContent = file.name
    } catch (error) { status.textContent = error.message }
    sync()
  }
  zone.oninput = sync
  zone.onkeydown = event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return
    event.preventDefault()
    send.click()
  }
  send.onclick = async () => {
    if (!valid() || !input.isConnected || send.disabled || busy || !service.canReply() || (file && !thread.canUpload)) return
    const text = zone.value.trim()
    if (!text && !file) return
    busy = true
    sync()
    status.textContent = '发送中…'
    let result
    try {
      result = await service.request(id, { text, threadId: thread.threadId, ...(file ? { image: file } : {}) })
    } catch { /* 结果未知时不重发 */ }
    if (!valid()) return
    if (result === false) {
      busy = false
      status.textContent = '发送失败，请重试'
      sync()
    } else if (result) {
      zone.value = ''; status.textContent = ''; file = null
      show(result)
      list.parentElement.parentElement.scrollTop = list.parentElement.parentElement.scrollHeight
    } else status.textContent = '发送结果待确认，请勿重复提交'
  }
  return async () => {
    let result
    try { result = await service.request(id) } catch { /* 读取失败保持禁用 */ }
    if (!valid()) return
    status.textContent = service.pending(id) ? '发送结果待确认，请勿重复提交' : result ? '' : '无法读取修订讨论'
    show(result)
  }
}

export function createRevisionPanels({ host, handlers = {} } = {}) {
  const layer = document.createElement('div'); layer.className = 'lark-doc-revision-layer'
  const entries = new Map()
  let owner
  function updateItem(entry, item, state) {
    const panel = entry.node; const d = panel.__ld
    panel.className = `lark-doc-revision-panel${state.readonly ? ' is-readonly' : ''}${entry.bound ? ' has-discussion' : ''}`
    setAttr(panel, 'aria-label', state.title); applyStyle(panel, { ...item.style, height: `${item.height}px` })
    setText(d.label, state.title); setText(d.author, item.author); setText(d.strong, `${item.summary.label}：`)
    setText(d.body, `“${item.summary.text}”`); d.body.insertBefore(d.strong, d.body.firstChild)
    d.buttons.forEach(button => { button.disabled = item.disabled.includes(button.dataset.revisionAction) })
    syncChildren(panel, [{ node: panel.children[0], on: true }, { node: panel.children[1], on: true }, { node: d.input, on: item.active && !state.readonly }])
  }
  return {
    el: layer,
    update(state = {}) {
      const service = state.discussion
      if (owner?.key !== service?.key || owner?.handler !== service?.handler || owner?.session !== service?.session || owner?.editor !== service?.editor) {
        entries.forEach(entry => entry.node.remove())
        entries.clear()
      }
      owner = service
      const items = state.items || []; const wanted = new Set(items.map((item) => item.id))
      items.forEach((item) => { let entry = entries.get(item.id); if (!entry) { entry = { node: createPanel(item, state.buttons || [], handlers) }; entries.set(item.id, entry) } updateItem(entry, item, state) })
      entries.forEach((entry, id) => { if (!wanted.has(id)) { if (entry.node.parentNode) entry.node.remove(); entries.delete(id) } })
      syncChildren(layer, items.map((item) => ({ node: entries.get(item.id).node, on: true })))
      mountNode(host, layer, items.length > 0)
      if (service?.current()) for (const item of items) {
        const entry = entries.get(item.id)
        if (!item.active || entry.bound) continue
        entry.bound = true
        const load = bindDiscussion(entry.node, item.id, service)
        void load()
      }
    },
    destroy() { entries.forEach((entry) => entry.node.remove()); entries.clear(); layer.remove() },
  }
}
