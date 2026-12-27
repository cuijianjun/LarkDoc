/** Pure DOM image viewer. Viewing never changes the document or its image attributes. */
import { replaceChildren } from '../../utils/replaceChildren'
import { safeUrl } from '../policy/url'
import { imageCropGeometry, normalizeImageCrop } from '../media/image-crop'
import { lockPageScroll } from '../../ui/dom'


const ZOOM_LENS = 'M17.0573 15.9964L20.0381 18.9776C20.1084 19.0479 20.1479 19.1433 20.1479 19.2427C20.1479 19.3422 20.1084 19.4376 20.0381 19.5079L19.5079 20.0381C19.4376 20.1084 19.3422 20.1479 19.2428 20.1479C19.1433 20.1479 19.048 20.1084 18.9776 20.0381L15.9964 17.0569C14.6582 18.1541 12.9805 18.7525 11.25 18.75C7.10775 18.75 3.75 15.3922 3.75 11.25C3.75 7.10775 7.10775 3.75 11.25 3.75C15.3923 3.75 18.75 7.10775 18.75 11.25C18.75 13.0511 18.1151 14.7037 17.0573 15.9964Z'
const ZOOM_RING = 'M11.25 17.25C14.5639 17.25 17.25 14.5639 17.25 11.25C17.25 7.93612 14.5639 5.25 11.25 5.25C7.93613 5.25 5.25 7.93613 5.25 11.25C5.25 14.5639 7.93613 17.25 11.25 17.25Z'
// The preview uses the authorized filled Lark icon paths in a 24px viewBox.
const PATHS = {
  previous: ['M8.72704 12L14.8258 18.0988C14.9723 18.2452 14.9723 18.4827 14.8258 18.6291L14.2955 19.1595C14.1491 19.3059 13.9116 19.3059 13.7652 19.1595L7.13605 12.5303C6.84316 12.2374 6.84316 11.7626 7.13605 11.4697L13.7652 4.84055C13.9116 4.6941 14.1491 4.6941 14.2955 4.84055L14.8258 5.37088C14.9723 5.51732 14.9723 5.75476 14.8258 5.90121L8.72704 12Z'],
  next: ['M15.2086 12L9.10983 5.90121C8.96339 5.75476 8.96339 5.51732 9.10983 5.37088L9.64017 4.84055C9.78661 4.6941 10.024 4.6941 10.1705 4.84055L16.7996 11.4697C17.0925 11.7626 17.0925 12.2374 16.7996 12.5303L10.1705 19.1595C10.024 19.3059 9.78661 19.3059 9.64017 19.1595L9.10983 18.6291C8.96339 18.4827 8.96339 18.2452 9.10983 18.0988L15.2086 12Z'],
  close: ['M12.0001 10.9394L17.7883 5.15122C17.9347 5.00477 18.1722 5.00477 18.3186 5.15122L18.8489 5.68155C18.9954 5.82799 18.9954 6.06543 18.8489 6.21188L13.0608 12L18.8489 17.7881C18.9954 17.9346 18.9954 18.172 18.8489 18.3185L18.3186 18.8488C18.1722 18.9953 17.9347 18.9953 17.7883 18.8488L12.0001 13.0607L6.212 18.8488C6.06555 18.9953 5.82812 18.9953 5.68167 18.8488L5.15134 18.3185C5.00489 18.172 5.00489 17.9346 5.15134 17.7881L10.9395 12L5.15134 6.21188C5.00489 6.06543 5.00489 5.82799 5.15134 5.68155L5.68167 5.15122C5.82812 5.00477 6.06555 5.00477 6.212 5.15122L12.0001 10.9394Z'],
  out: [ZOOM_LENS + ZOOM_RING + 'M8.625 10.5H13.875C13.9242 10.5 13.973 10.5097 14.0185 10.5285C14.064 10.5474 14.1053 10.575 14.1402 10.6098C14.175 10.6447 14.2026 10.686 14.2215 10.7315C14.2403 10.777 14.25 10.8258 14.25 10.875V11.625C14.25 11.6742 14.2403 11.723 14.2215 11.7685C14.2026 11.814 14.175 11.8553 14.1402 11.8902C14.1053 11.925 14.064 11.9526 14.0185 11.9715C13.973 11.9903 13.9242 12 13.875 12H8.625C8.52555 12 8.43016 11.9605 8.35984 11.8902C8.28951 11.8198 8.25 11.7245 8.25 11.625V10.875C8.25 10.7755 8.28951 10.6802 8.35984 10.6098C8.43016 10.5395 8.52555 10.5 8.625 10.5Z'],
  in: [ZOOM_LENS + 'M10.5 10.5V8.625C10.5 8.52554 10.5395 8.43016 10.6098 8.35983C10.6802 8.28951 10.7755 8.25 10.875 8.25H11.625C11.7245 8.25 11.8198 8.28951 11.8902 8.35983C11.9605 8.43016 12 8.52554 12 8.625V10.5H13.875C13.9242 10.5 13.973 10.5097 14.0185 10.5285C14.064 10.5474 14.1053 10.575 14.1402 10.6098C14.175 10.6447 14.2026 10.686 14.2215 10.7315C14.2403 10.777 14.25 10.8258 14.25 10.875V11.625C14.25 11.6742 14.2403 11.723 14.2215 11.7685C14.2026 11.814 14.175 11.8553 14.1402 11.8902C14.1053 11.925 14.064 11.9526 14.0185 11.9715C13.973 11.9903 13.9242 12 13.875 12H12V13.875C12 13.9242 11.9903 13.973 11.9715 14.0185C11.9526 14.064 11.925 14.1053 11.8902 14.1402C11.8553 14.175 11.814 14.2026 11.7685 14.2215C11.723 14.2403 11.6742 14.25 11.625 14.25H10.875C10.7755 14.25 10.6802 14.2105 10.6098 14.1402C10.5395 14.0698 10.5 13.9745 10.5 13.875V12H8.625C8.52555 12 8.43016 11.9605 8.35984 11.8902C8.28951 11.8198 8.25 11.7245 8.25 11.625V10.875C8.25 10.7755 8.28951 10.6802 8.35984 10.6098C8.43016 10.5395 8.52555 10.5 8.625 10.5H10.5Z' + ZOOM_RING],
  original: ['M19.675 5H4.825C4.36937 5 4 5.35554 4 5.79412V17.7059C4 18.1445 4.36937 18.5 4.825 18.5H19.675C20.1306 18.5 20.5 18.1445 20.5 17.7059V5.79412C20.5 5.35554 20.1306 5 19.675 5ZM5.5 17V6.5H19V17H5.5ZM11.5 12.5H13V14H11.5V12.5ZM13 9.5H11.5V11H13V9.5ZM7.2803 10.6979C7.1553 10.7691 7 10.6788 7 10.5349V9.59909C7 9.46373 7.07295 9.33887 7.19088 9.2724L8.03207 8.79831C8.08826 8.76664 8.15168 8.75 8.21619 8.75H9.25C9.45711 8.75 9.625 8.91789 9.625 9.125V14.375C9.625 14.5821 9.45711 14.75 9.25 14.75H8.49279C8.28568 14.75 8.11779 14.5821 8.11779 14.375V10.2209L7.2803 10.6979ZM14.5 10.5349C14.5 10.6788 14.6553 10.7691 14.7803 10.6979L15.6178 10.2209V14.375C15.6178 14.5821 15.7857 14.75 15.9928 14.75H16.75C16.9571 14.75 17.125 14.5821 17.125 14.375V9.125C17.125 8.91789 16.9571 8.75 16.75 8.75H15.7162C15.6517 8.75 15.5883 8.76664 15.5321 8.79831L14.6909 9.2724C14.573 9.33887 14.5 9.46373 14.5 9.59909V10.5349Z'],
  fit: [
    'M4.875 14.25C4.97446 14.25 5.06984 14.2895 5.14017 14.3598C5.21049 14.4302 5.25 14.5255 5.25 14.625V17.25H7.875C7.92425 17.25 7.97301 17.2597 8.01851 17.2785C8.064 17.2974 8.10534 17.325 8.14016 17.3598C8.17499 17.3947 8.20261 17.436 8.22145 17.4815C8.2403 17.527 8.25 17.5758 8.25 17.625V18.375C8.25 18.4242 8.2403 18.473 8.22145 18.5185C8.20261 18.564 8.17499 18.6053 8.14016 18.6402C8.10534 18.675 8.064 18.7026 8.01851 18.7215C7.97301 18.7403 7.92425 18.75 7.875 18.75H4.5C4.30109 18.75 4.11032 18.671 3.96967 18.5303C3.82902 18.3897 3.75 18.1989 3.75 18V14.625C3.75 14.5255 3.78951 14.4302 3.85983 14.3598C3.93016 14.2895 4.02554 14.25 4.125 14.25H4.875V14.25Z' +
    'M19.875 14.25C19.9745 14.25 20.0698 14.2895 20.1402 14.3598C20.2105 14.4302 20.25 14.5255 20.25 14.625V18C20.25 18.1989 20.171 18.3897 20.0303 18.5303C19.8897 18.671 19.6989 18.75 19.5 18.75H16.125C16.0758 18.75 16.027 18.7403 15.9815 18.7215C15.936 18.7026 15.8947 18.675 15.8598 18.6402C15.825 18.6053 15.7974 18.564 15.7785 18.5185C15.7597 18.473 15.75 18.4242 15.75 18.375V17.625C15.75 17.5758 15.7597 17.527 15.7785 17.4815C15.7974 17.436 15.825 17.3947 15.8598 17.3598C15.8947 17.325 15.936 17.2974 15.9815 17.2785C16.027 17.2597 16.0758 17.25 16.125 17.25H18.75V14.625C18.75 14.5758 18.7597 14.527 18.7785 14.4815C18.7974 14.436 18.825 14.3947 18.8598 14.3598C18.8947 14.325 18.936 14.2974 18.9815 14.2785C19.027 14.2597 19.0758 14.25 19.125 14.25H19.875V14.25Z' +
    'M16.5 8.25C16.6989 8.25 16.8897 8.32902 17.0303 8.46967C17.171 8.61032 17.25 8.80109 17.25 9V15C17.25 15.1989 17.171 15.3897 17.0303 15.5303C16.8897 15.671 16.6989 15.75 16.5 15.75H7.5C7.30109 15.75 7.11032 15.671 6.96967 15.5303C6.82902 15.3897 6.75 15.1989 6.75 15V9C6.75 8.80109 6.82902 8.61032 6.96967 8.46967C7.11032 8.32902 7.30109 8.25 7.5 8.25H16.5V8.25ZM15.75 9.75H8.25V14.25H15.75V9.75Z' +
    'M7.875 5.25C7.92425 5.25 7.97301 5.2597 8.01851 5.27855C8.064 5.29739 8.10534 5.32501 8.14016 5.35983C8.17499 5.39466 8.20261 5.436 8.22145 5.48149C8.2403 5.52699 8.25 5.57575 8.25 5.625V6.375C8.25 6.42425 8.2403 6.47301 8.22145 6.51851C8.20261 6.564 8.17499 6.60534 8.14016 6.64017C8.10534 6.67499 8.064 6.70261 8.01851 6.72145C7.97301 6.7403 7.92425 6.75 7.875 6.75H5.25V9.375C5.25 9.47446 5.21049 9.56984 5.14017 9.64017C5.06984 9.71049 4.97446 9.75 4.875 9.75H4.125C4.02554 9.75 3.93016 9.71049 3.85983 9.64017C3.78951 9.56984 3.75 9.47446 3.75 9.375V6C3.75 5.80109 3.82902 5.61032 3.96967 5.46967C4.11032 5.32902 4.30109 5.25 4.5 5.25H7.875V5.25Z' +
    'M19.5 5.25C19.6989 5.25 19.8897 5.32902 20.0303 5.46967C20.171 5.61032 20.25 5.80109 20.25 6V9.375C20.25 9.42425 20.2403 9.47301 20.2215 9.51851C20.2026 9.564 20.175 9.60534 20.1402 9.64017C20.1053 9.67499 20.064 9.70261 20.0185 9.72145C19.973 9.7403 19.9242 9.75 19.875 9.75H19.125C19.0255 9.75 18.9302 9.71049 18.8598 9.64017C18.7895 9.56984 18.75 9.47446 18.75 9.375V6.75H16.125C16.0758 6.75 16.027 6.7403 15.9815 6.72145C15.936 6.70261 15.8947 6.67499 15.8598 6.64017C15.825 6.60534 15.7974 6.564 15.7785 6.51851C15.7597 6.47301 15.75 6.42425 15.75 6.375V5.625C15.75 5.57575 15.7597 5.52699 15.7785 5.48149C15.7974 5.436 15.825 5.39466 15.8598 5.35983C15.8947 5.32501 15.936 5.29739 15.9815 5.27855C16.027 5.2597 16.0758 5.25 16.125 5.25H19.5V5.25Z',
  ],
  rotate: ['M12.375 6H15.0011C17.4862 6 19.5011 8.01488 19.5011 10.5V10.875C19.5011 10.9242 19.4914 10.973 19.4726 11.0185C19.4537 11.064 19.4261 11.1053 19.3913 11.1402C19.3565 11.175 19.3151 11.2026 19.2696 11.2215C19.2241 11.2403 19.1754 11.25 19.1261 11.25H18.3761C18.3269 11.25 18.2781 11.2403 18.2326 11.2215C18.1871 11.2026 18.1458 11.175 18.111 11.1402C18.0761 11.1053 18.0485 11.064 18.0297 11.0185C18.0108 10.973 18.0011 10.9242 18.0011 10.875V10.5C18.0011 9.70435 17.6851 8.94129 17.1224 8.37868C16.5598 7.81607 15.7968 7.5 15.0011 7.5H12.375V8.25C12.375 8.31964 12.3556 8.38791 12.319 8.44715C12.2824 8.50639 12.23 8.55427 12.1677 8.58541C12.1054 8.61656 12.0357 8.62974 11.9663 8.62349C11.897 8.61723 11.8307 8.59179 11.775 8.55L9.77512 7.05C9.72855 7.01507 9.69075 6.96978 9.66471 6.91771C9.63868 6.86563 9.62512 6.80822 9.62512 6.75C9.62512 6.69178 9.63868 6.63437 9.66471 6.5823C9.69075 6.53022 9.72855 6.48493 9.77512 6.45L11.775 4.95C11.8307 4.90822 11.897 4.88277 11.9663 4.87652C12.0357 4.87026 12.1054 4.88345 12.1677 4.91459C12.23 4.94573 12.2824 4.99361 12.319 5.05285C12.3556 5.11209 12.375 5.18036 12.375 5.25V6ZM4.5 18.75V10.875C4.5 10.7765 4.5194 10.679 4.55709 10.588C4.59478 10.497 4.65003 10.4143 4.71967 10.3447C4.78931 10.275 4.87199 10.2198 4.96299 10.1821C5.05398 10.1444 5.15151 10.125 5.25 10.125H14.625C14.8239 10.125 15.0147 10.204 15.1553 10.3447C15.296 10.4853 15.375 10.6761 15.375 10.875V18.75C15.375 18.9489 15.296 19.1397 15.1553 19.2803C15.0147 19.421 14.8239 19.5 14.625 19.5H5.25C5.05109 19.5 4.86032 19.421 4.71967 19.2803C4.57902 19.1397 4.5 18.9489 4.5 18.75ZM6 18H13.875V11.625H6V18Z'],
  download: ['M18.75 16.875V18.75C18.75 19.1642 18.4142 19.5 18 19.5H6C5.58579 19.5 5.25 19.1642 5.25 18.75V16.875C5.25 16.6679 5.41789 16.5 5.625 16.5H6.375C6.58211 16.5 6.75 16.6679 6.75 16.875V18H17.25V16.875C17.25 16.6679 17.4179 16.5 17.625 16.5H18.375C18.5821 16.5 18.75 16.6679 18.75 16.875ZM12.75 13.5268L15.0079 11.2689C15.1543 11.1225 15.3917 11.1225 15.5382 11.2689L16.0685 11.7993C16.215 11.9457 16.215 12.1832 16.0685 12.3296L12.3562 16.0419C12.283 16.1151 12.187 16.1517 12.091 16.1517C11.9951 16.1517 11.8991 16.1151 11.8259 16.0419L8.11356 12.3296C7.96712 12.1832 7.96712 11.9457 8.11356 11.7993L8.64389 11.2689C8.79034 11.1225 9.02778 11.1225 9.17422 11.2689L11.25 13.3447V5.25C11.25 5.04289 11.4179 4.875 11.625 4.875H12.375C12.5821 4.875 12.75 5.04289 12.75 5.25V13.5268Z'],
  comment: [
    'M8.25 11.25A.75.75 0 019 10.5h6a.75.75 0 010 1.5H9a.75.75 0 01-.75-.75z',
    'M4.5 6.75A1.5 1.5 0 016 5.25h12a1.5 1.5 0 011.5 1.5v8.625a1.5 1.5 0 01-1.5 1.5h-2.86a.375.375 0 00-.246.093l-1.906 1.668a1.5 1.5 0 01-1.976 0l-1.906-1.668a.375.375 0 00-.247-.093H6a1.5 1.5 0 01-1.5-1.5V6.75zm1.5 0v8.625h2.86c.453 0 .892.165 1.234.464L12 17.507l1.906-1.668c.342-.3.78-.464 1.235-.464H18V6.75H6z',
  ],
}
const ANNOTATION_PATH = 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5M8 8h8v8H8z'

function icon(name) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', width: '24', height: '24', 'aria-hidden': 'true' })) svg.setAttribute(key, value)
  const annotation = name === 'annotate'
  svg.setAttribute('fill', annotation ? 'none' : 'currentColor')
  if (annotation) {
    svg.setAttribute('stroke', 'currentColor')
    svg.setAttribute('stroke-width', '1.6')
  }
  for (const d of annotation ? [ANNOTATION_PATH] : PATHS[name] || []) {
    const path = document.createElementNS(ns, 'path')
    path.setAttribute('d', d)
    svg.appendChild(path)
  }
  return svg
}

export function createImageViewer({ host, images, index = 0, initialScale, onClose, onComment, onDownload, canLoad, canLoadBlob, canAnnotate, onAnnotate, scrollOwner } = {}) {
  const allowed = src => {
    try {
      return (safeUrl(src, true) || (src?.startsWith('blob:') && canLoadBlob?.(src) === true)) && (!canLoad || canLoad(src))
    } catch (_) { return false }
  }
  const items = (images || []).filter(item => allowed(item.src))
  if (!host || !items.length) return null
  index = Math.max(0, Math.min(items.length - 1, index))
  let destroyed = false, scale = 1, fitScale = 1, rotation = 0, x = 0, y = 0, drag = null
  let commentOpen = false, downloadGeneration = 0
  let stopOwner = null
  let downloadAbort = null
  const phone = window.matchMedia?.('(max-width: 760px) and (pointer: coarse)').matches === true
  const annotationEnabled = !phone && typeof onAnnotate === 'function'
  let annotation = null
  let touch = null, lastTap = null, tapTimer = null
  const previousFocus = document.activeElement
  const root = document.createElement('div')
  root.className = 'lark-doc-image-viewer-shell'
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-label', '图片预览')
  root.setAttribute('data-lark-doc-image-ui', '')
  root.tabIndex = -1
  const stage = document.createElement('div')
  stage.className = 'lark-doc-image-viewer-stage'
  if (phone) stage.style.touchAction = 'none'
  const image = document.createElement('img')
  image.draggable = false
  image.className = 'lark-doc-image-viewer-image'
  const projection = document.createElement('div')
  projection.className = 'lark-doc-image-viewer-projection'
  projection.appendChild(image)
  stage.appendChild(projection)
  const toolbar = document.createElement('div')
  toolbar.className = 'lark-doc-image-viewer-toolbar'
  toolbar.setAttribute('role', 'toolbar')
  toolbar.setAttribute('aria-label', '图片查看工具')
  const error = document.createElement('div')
  error.className = 'lark-doc-image-viewer-message'
  error.setAttribute('role', 'status')
  const buttons = {}
  function setButtonDisabled(element, disabled) {
    const focused = document.activeElement === element
    element.disabled = disabled
    if (focused && disabled) root.focus({ preventScroll: true })
  }
  function button(name, label, action, parent = toolbar) {
    const element = document.createElement('button')
    element.type = 'button'
    element.dataset.viewerAction = name
    element.setAttribute('aria-label', label)
    element.title = label
    element.appendChild(icon(name))
    element.addEventListener('click', event => {
      if (!destroyed && root.isConnected && element.isConnected && !element.disabled && !element.closest('[hidden], [inert]')) action(event)
    })
    parent.appendChild(element)
    buttons[name] = element
    return element
  }
  function divider() {
    const line = document.createElement('span')
    line.className = 'lark-doc-image-viewer-divider'
    line.setAttribute('aria-hidden', 'true')
    toolbar.appendChild(line)
  }
  const position = document.createElement('span')
  position.className = 'lark-doc-image-viewer-position'
  button('previous', '上一张', () => show(index - 1))
  toolbar.appendChild(position)
  button('next', '下一张', () => show(index + 1))
  divider()
  button('out', '缩小', () => zoom(1 / 1.15))
  const percentage = document.createElement('span')
  percentage.className = 'lark-doc-image-viewer-percentage'
  toolbar.appendChild(percentage)
  button('in', '放大', () => zoom(1.15))
  const original = button('original', '原始尺寸', () => { scale = Math.abs(scale - 1) < 0.001 ? fitScale : 1; x = 0; y = 0; paint() })
  divider()
  button('rotate', '旋转', () => { rotation = (rotation + 90) % 360; x = 0; y = 0; paint() })
  button('download', '下载', download)
  function setComments(visible, notify = true) {
    commentOpen = visible
    if (notify && onComment?.(items[index], visible, root) === false) {
      commentOpen = false
      error.textContent = '暂时无法打开图片评论，请检查评论服务和当前权限'
    }
    root.classList.toggle('has-comments', commentOpen)
    buttons.comment?.setAttribute('aria-pressed', String(commentOpen))
    loaded()
  }
  const closeComments = event => { setComments(false, false); if (event.detail?.retired && buttons.comment) buttons.comment.disabled = true }
  root.addEventListener('lark-doc-image-comments-close', closeComments)
  if (typeof onComment === 'function') button('comment', '评论', () => setComments(!commentOpen)).setAttribute('aria-pressed', 'false')
  const annotationControls = annotationEnabled ? document.createElement('div') : null
  if (annotationControls) {
    button('annotate', '框选评论', () => setAnnotation(true))
    annotationControls.className = 'lark-doc-image-viewer-toolbar lark-doc-image-annotation-tools'
    annotationControls.hidden = true
    annotationControls.setAttribute('role', 'group')
    annotationControls.setAttribute('aria-label', '框选工具')
    button('cancel-annotation', '取消', () => setAnnotation(false), annotationControls).textContent = '取消'
    button('insert-annotation', '插入到回复', insertAnnotation, annotationControls).textContent = '插入到回复'
  }
  const close = button('close', '关闭预览', destroy, root)
  close.className = 'lark-doc-image-viewer-close'
  root.appendChild(stage)
  root.appendChild(toolbar)
  if (annotationControls) root.appendChild(annotationControls)
  root.appendChild(error)
  host.appendChild(root)
  const scrollOwners = new Set([root.ownerDocument.body, scrollOwner || host.closest?.('.lark-doc-main')].filter(Boolean))
  const unlockScroll = [...scrollOwners].map(owner => lockPageScroll(owner))

  function paint() {
    const geometry = imageCropGeometry(image.naturalWidth, image.naturalHeight, items[index].crop)
    if (geometry) {
      const [left, top] = geometry.crop
      Object.assign(projection.style, { width: `${geometry.width}px`, height: `${geometry.height}px` })
      Object.assign(image.style, { width: `${geometry.baseWidth}px`, height: `${geometry.baseHeight}px`, left: `${-left * geometry.baseWidth}px`, top: `${-top * geometry.baseHeight}px` })
    }
    const bounds = stage.getBoundingClientRect()
    const width = bounds.width || window.innerWidth, height = bounds.height || window.innerHeight
    const rotated = rotation % 180 !== 0
    const naturalWidth = geometry?.width || image.naturalWidth, naturalHeight = geometry?.height || image.naturalHeight
    const maxX = Math.max(0, ((rotated ? naturalHeight : naturalWidth) * scale - width) / 2)
    const maxY = Math.max(0, ((rotated ? naturalWidth : naturalHeight) * scale - height) / 2)
    x = Math.max(-maxX, Math.min(maxX, x))
    y = Math.max(-maxY, Math.min(maxY, y))
    // 用 `translate(-50%, -50%)` 自己居中，而不是靠 stage 的 `place-items:center`：
    // 投影盒（原图尺寸）比视口高时，grid 居中会把它摆到顶部，再按中心缩放就把图推到底部。
    projection.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px) scale(${scale}) rotate(${rotation}deg)`
    percentage.textContent = `${Math.round(scale * 100)}%`
    original.title = Math.abs(scale - 1) < 0.001 ? '适应窗口' : '原始尺寸'
    original.setAttribute('aria-label', original.title)
    replaceChildren(original, icon(Math.abs(scale - 1) < 0.001 ? 'fit' : 'original'))
    setButtonDisabled(buttons.out, scale <= 0.1)
    setButtonDisabled(buttons.in, scale >= 5)
    const touchZoomed = phone && scale > fitScale + 0.001
    toolbar.hidden = touchZoomed || !!annotation
    toolbar.style.display = toolbar.hidden ? 'none' : ''
    close.hidden = touchZoomed
    close.style.display = touchZoomed ? 'none' : ''
    if (touchZoomed && (toolbar.contains(document.activeElement) || document.activeElement === close)) root.focus({ preventScroll: true })
    if (buttons.annotate) setButtonDisabled(buttons.annotate, !image.complete || !image.naturalWidth || canAnnotate?.(items[index]) === false)
  }
  function loaded() {
    if (destroyed) return
    // 视口口径：横向留 48、纵向扣掉底部工具条（48 高 + 20 底距）与上下留白。
    // 之前的 `innerHeight * 0.9` 没扣工具条，竖图「适应窗口」后下半张会被工具条盖住。
    const bounds = stage.getBoundingClientRect()
    const width = bounds.width || window.innerWidth
    const height = bounds.height || window.innerHeight
    const toolbarHeight = toolbar.getBoundingClientRect().height || 48
    const availableWidth = Math.max(1, width - 48)
    // 上下各留「工具条高度 + 20 底距 + 8 间隙」：整图居中后底边仍然落在工具条上方。
    const availableHeight = Math.max(1, height - 2 * (toolbarHeight + 28))
    const geometry = imageCropGeometry(image.naturalWidth, image.naturalHeight, items[index].crop)
    fitScale = Math.min(2.55, availableWidth / (geometry?.width || image.naturalWidth), availableHeight / (geometry?.height || image.naturalHeight))
    if (!Number.isFinite(fitScale) || fitScale <= 0) fitScale = 1
    scale = Number.isFinite(initialScale) && initialScale > 0 ? Math.max(.1, Math.min(5, initialScale)) : fitScale
    paint()
  }
  function resize() {
    const previous = { scale, x, y }, fitted = Math.abs(scale - fitScale) < .001
    loaded()
    if (!fitted) { scale = previous.scale; x = previous.x; y = previous.y; paint() }
  }
  function show(next) {
    if (destroyed || next < 0 || next >= items.length) return
    if (!allowed(items[next].src)) { error.textContent = '当前网络策略不允许加载此图片'; return }
    cancelTouch()
    if (commentOpen) setComments(false)
    index = next
    downloadGeneration += 1
    downloadAbort?.abort()
    downloadAbort = null
    x = 0; y = 0; rotation = 0; scale = 1; fitScale = 1
    error.textContent = ''
    image.alt = items[index].caption || items[index].alt || '文档图片'
    image.src = items[index].src
    position.textContent = `${index + 1}/${items.length}`
    setButtonDisabled(buttons.previous, index === 0)
    setButtonDisabled(buttons.next, index === items.length - 1)
    paint()
    if (image.complete && image.naturalWidth) loaded()
  }
  function zoom(factor) {
    let next = Math.max(0.1, Math.min(5, scale * factor))
    // The source rounds both visible dimensions up when shrinking below natural size.
    if (factor < 1 && next > 0.1 && next < 1) {
      const geometry = imageCropGeometry(image.naturalWidth, image.naturalHeight, items[index].crop)
      if (geometry) {
        const rounded = Math.max(Math.ceil(geometry.width * next - 1e-9) / geometry.width, Math.ceil(geometry.height * next - 1e-9) / geometry.height)
        // Tiny images / narrow crops must still shrink when a whole pixel exceeds this step.
        if (rounded < scale - 1e-9) next = rounded
      }
    }
    scale = Math.max(0.1, Math.min(5, next))
    paint()
  }
  function setAnnotation(active) {
    if (active) {
      if (!image.complete || !image.naturalWidth || canAnnotate?.(items[index]) === false) return
      stop()
      const overlay = document.createElement('div')
      overlay.className = 'lark-doc-image-annotation-overlay'
      overlay.setAttribute('aria-hidden', 'true')
      annotation = { overlay, rectangles: [], start: null, pending: false, view: { x, y, rotation, scale } }
      projection.appendChild(overlay)
      x = 0; y = 0; rotation = 0; scale = fitScale
      error.textContent = '拖动标记图片，支持连续框选。按 Esc 退出。'
      buttons['insert-annotation'].disabled = true
    } else {
      stop()
      annotation.overlay.remove()
      const view = annotation.view
      x = view.x; y = view.y; rotation = view.rotation; scale = view.scale
      annotation = null
      error.textContent = ''
    }
    annotationControls.hidden = !active
    paint()
    buttons[active ? 'cancel-annotation' : 'annotate'].focus({ preventScroll: true })
  }
  function annotationPoint(event) {
    const bounds = annotation.overlay.getBoundingClientRect()
    const clamp = value => Math.max(0, Math.min(1, value))
    return [clamp((event.clientX - bounds.left) / bounds.width), clamp((event.clientY - bounds.top) / bounds.height)]
  }
  function updateRectangle(event) {
    const [x0, y0] = annotation.start, [x1, y1] = annotationPoint(event)
    const rect = { left: Math.min(x0, x1), top: Math.min(y0, y1), right: Math.max(x0, x1), bottom: Math.max(y0, y1) }
    Object.assign(annotation.box.style, { left: `${100 * rect.left}%`, top: `${100 * rect.top}%`, width: `${100 * (rect.right - rect.left)}%`, height: `${100 * (rect.bottom - rect.top)}%` })
    return rect
  }
  async function insertAnnotation() {
    const draft = annotation, item = items[index]
    if (!draft || draft.pending || !draft.rectangles.length || !allowed(item.src) || canAnnotate?.(item) === false) return
    draft.pending = true
    buttons['insert-annotation'].disabled = true
    try {
      const { renderAnnotatedImage } = await import('../media/image-output')
      if (destroyed || annotation !== draft || !allowed(item.src) || canAnnotate?.(item) === false) return
      const file = await renderAnnotatedImage(image, draft.rectangles)
      if (destroyed || annotation !== draft || !allowed(item.src)) return
      if (canAnnotate?.(item) !== false && onAnnotate(file, item) !== false) destroy(false)
      else error.textContent = '当前评论状态已变化，无法插入标记图片。'
    } catch (_) {
      if (!destroyed && annotation === draft) error.textContent = '无法生成标记图片，请重试。'
    } finally {
      if (!destroyed && annotation === draft) {
        draft.pending = false
        buttons['insert-annotation'].disabled = canAnnotate?.(item) === false
      }
    }
  }
  async function download() {
    const item = items[index], generation = ++downloadGeneration
    downloadAbort?.abort()
    downloadAbort = null
    if (!allowed(item.src)) { error.textContent = '当前网络策略不允许下载此图片'; return }
    const controller = downloadAbort = new AbortController()
    try {
      if (onDownload) { if (await onDownload(item, { signal: controller.signal }) === false) throw new Error('图片下载失败'); return }
      const { downloadViewerImage } = await import('../media/image-output')
      const current = () => !destroyed && generation === downloadGeneration && allowed(item.src)
      await downloadViewerImage(item, { root, signal: controller.signal, crop: normalizeImageCrop(item.crop), current })
    } catch (reason) { if (!destroyed && generation === downloadGeneration) error.textContent = reason?.message || '图片下载失败，请重试' }
    finally { if (downloadAbort === controller) downloadAbort = null }
  }
  function keydown(event) {
    if (destroyed || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (annotation) setAnnotation(false); else if (commentOpen && event.target.closest('.lark-doc-comment-layer')) setComments(false); else destroy(); return }
    if (event.key !== 'Tab' && root.contains(event.target.closest('input,textarea,[contenteditable="true"]'))) return
    if (!annotation && event.key === 'ArrowLeft') { event.preventDefault(); show(index - 1) }
    if (!annotation && event.key === 'ArrowRight') { event.preventDefault(); show(index + 1) }
    if (event.key === 'Tab') {
      const enabled = [...root.querySelectorAll('button:not(:disabled),textarea,input,[tabindex="0"]')].filter(element => !element.closest('[hidden]'))
      if (!enabled.length) { event.preventDefault(); root.focus({ preventScroll: true }); return }
      const current = enabled.indexOf(document.activeElement)
      if (enabled.length && ((event.shiftKey && current <= 0) || (!event.shiftKey && current === enabled.length - 1))) {
        event.preventDefault(); enabled[event.shiftKey ? enabled.length - 1 : 0].focus()
      }
    }
  }
  function move(event) {
    if (annotation?.start) updateRectangle(event)
    else if (drag) { x = drag.x + event.clientX - drag.clientX; y = drag.y + event.clientY - drag.clientY; paint() }
  }
  function stop(event) {
    if (annotation?.start) {
      const rect = event && updateRectangle(event)
      if (rect && rect.right - rect.left >= .004 && rect.bottom - rect.top >= .004) annotation.rectangles.push(rect)
      else annotation.box.remove()
      annotation.start = null
      buttons['insert-annotation'].disabled = !annotation.rectangles.length || canAnnotate?.(items[index]) === false
    }
    drag = null
    window.removeEventListener('mousemove', move)
    window.removeEventListener('mouseup', stop)
  }
  function cancelTouch() {
    touch = null
    lastTap = null
    clearTimeout(tapTimer)
    tapTimer = null
  }
  stage.addEventListener('touchstart', event => {
    if (!phone || destroyed) return
    if (event.touches.length !== 1) { cancelTouch(); return }
    event.preventDefault()
    clearTimeout(tapTimer)
    tapTimer = null
    const point = event.touches[0]
    touch = { id: point.identifier, clientX: point.clientX, clientY: point.clientY, x, y, zoomed: scale > fitScale + 0.001, moved: false }
  }, { passive: false })
  stage.addEventListener('touchmove', event => {
    if (!touch || destroyed) return
    if (event.touches.length !== 1) { cancelTouch(); return }
    const point = event.touches[0]
    if (point.identifier !== touch.id) { cancelTouch(); return }
    event.preventDefault()
    const dx = point.clientX - touch.clientX, dy = point.clientY - touch.clientY
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 8) { touch.moved = true; lastTap = null }
    if (touch.zoomed) { x = touch.x + dx; y = touch.y + dy; paint() }
  }, { passive: false })
  stage.addEventListener('touchend', event => {
    if (!touch || destroyed) return
    const point = [...event.changedTouches].find(item => item.identifier === touch.id)
    if (!point || event.touches.length) { cancelTouch(); return }
    event.preventDefault()
    const gesture = touch
    touch = null
    const dx = point.clientX - gesture.clientX, dy = point.clientY - gesture.clientY
    if (gesture.moved || Math.max(Math.abs(dx), Math.abs(dy)) > 8) {
      lastTap = null
      if (!gesture.zoomed && Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.25) show(index + (dx < 0 ? 1 : -1))
      return
    }
    const now = Date.now()
    if (lastTap && now - lastTap.time <= 300 && Math.hypot(point.clientX - lastTap.x, point.clientY - lastTap.y) <= 36) {
      lastTap = null
      scale = gesture.zoomed ? fitScale : Math.min(5, fitScale * 2)
      x = 0; y = 0
      paint()
      return
    }
    lastTap = { time: now, x: point.clientX, y: point.clientY }
    // Wait for a possible second tap before taking the observed fit-state exit path.
    tapTimer = setTimeout(() => { tapTimer = null; lastTap = null; if (!gesture.zoomed) destroy() }, 300)
  }, { passive: false })
  stage.addEventListener('touchcancel', cancelTouch)
  stage.addEventListener('mousedown', event => {
    if (event.button !== 0) return
    if (annotation) {
      if (event.target !== annotation.overlay || annotation.pending || annotation.start) return
      annotation.start = annotationPoint(event)
      annotation.box = document.createElement('span')
      annotation.overlay.appendChild(annotation.box)
      updateRectangle(event)
    } else {
      if (event.target !== image) return
      drag = { x, y, clientX: event.clientX, clientY: event.clientY }
    }
    event.preventDefault()
    root.focus({ preventScroll: true })
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', stop)
  })
  stage.addEventListener('click', event => { if (!annotation && event.target === stage) destroy() })
  root.addEventListener('keydown', keydown)
  root.addEventListener('wheel', event => {
    if (!stage.contains(event.target)) return
    event.preventDefault()
    if (annotation) return
    x -= event.deltaX
    y -= event.deltaY
    paint()
  }, { passive: false })
  image.addEventListener('load', loaded)
  window.addEventListener('resize', resize)
  function destroy(restore = true) {
    if (destroyed) return
    const restoreFocus = restore !== false && (root.contains(document.activeElement) || document.activeElement === document.body)
    destroyed = true
    stopOwner?.(); stopOwner = null
    downloadGeneration += 1
    downloadAbort?.abort()
    downloadAbort = null
    stop()
    cancelTouch()
    if (commentOpen) onComment?.(items[index], false, root)
    root.removeEventListener('lark-doc-image-comments-close', closeComments)
    image.removeEventListener('load', loaded)
    window.removeEventListener('resize', resize)
    root.remove()
    unlockScroll.forEach(unlock => unlock())
    if (restoreFocus && previousFocus?.isConnected && previousFocus.focus) previousFocus.focus()
    onClose?.()
  }
  show(index)
  stopOwner = onComment?.watchViewer?.(() => destroy(false), items)
  if (destroyed) { stopOwner?.(); stopOwner = null }
  else root.focus()
  return { dom: root, destroy }
}
