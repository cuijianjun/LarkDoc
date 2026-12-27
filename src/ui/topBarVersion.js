import { replaceChildren } from '../utils/replaceChildren'
import { setAttr, setText } from './dom'
import { iconNode } from './icon'

export function createTopBarVersion(options) {
  const { el, overlayHost, call, actionButton, headerActions, searchButton, moreButton, homeButton } = options
  const document = el.ownerDocument
  const win = document.defaultView
  let latestPreview, disposed = false

  // ——————————————————— 版本预览态（已存版本整页预览） ———————————————————
  // 飞书真身：`当前版本：<名> ⌄` 顶掉标题输入框；右侧多出「回到源文档」「复制版本链接」
  // 两枚胶囊（前者黑字灰描边、后者蓝字蓝描边 + 链条图标），`···` 仍在。
  // 模式切换 / 新建 / 通知整块不出现；竖线后的搜索与头像照旧。
  const versionIndicatorWrap = document.createElement('div')
  versionIndicatorWrap.className = 'lark-doc-version-indicator-wrap'
  const versionIndicator = document.createElement('button')
  versionIndicator.type = 'button'
  versionIndicator.className = 'lark-doc-version-indicator'
  versionIndicator.setAttribute('aria-haspopup', 'listbox')
  versionIndicator.setAttribute('aria-expanded', 'false')
  versionIndicator.addEventListener('click', () => call('toggleVersionIndicator'))
  const versionIndicatorPrefix = document.createElement('span')
  versionIndicatorPrefix.className = 'lark-doc-version-indicator-prefix'
  versionIndicatorPrefix.textContent = '当前版本：'
  const versionIndicatorName = document.createElement('span')
  versionIndicatorName.className = 'lark-doc-version-indicator-name'
  const versionIndicatorCaret = document.createElement('span')
  versionIndicatorCaret.className = 'lark-doc-version-indicator-caret'
  versionIndicatorCaret.appendChild(iconNode('chevronDown', 12))
  versionIndicator.append(versionIndicatorName, versionIndicatorCaret)
  versionIndicatorWrap.append(versionIndicatorPrefix, versionIndicator)

  /** 预览态胶囊按钮：图标 + 文本，无 `aria-haspopup`（都是动作，不展开）。 */
  function previewPill(className, label, icon, handler) {
    const node = document.createElement('button')
    node.type = 'button'
    node.className = className
    node.setAttribute('aria-label', label)
    node.appendChild(iconNode(icon, 14))
    node.appendChild(document.createTextNode(label))
    node.addEventListener('click', () => call(handler))
    return node
  }
  const copyVersionLinkButton = previewPill('lark-doc-version-preview-copy', '复制版本链接', 'version-preview-link', 'copyVersionLink')
  const versionOutlineButton = actionButton('lark-doc-version-outline-button', '版本目录', 'outline', null, 'toggleVersionOutline')
  const versionActionsDivider = document.createElement('span')
  versionActionsDivider.className = 'lark-doc-version-actions-divider'
  versionActionsDivider.setAttribute('aria-hidden', 'true')

  // 版本列表和保存时间提示共用顶栏的浮层宿主。
  const versionMenu = document.createElement('div')
  versionMenu.className = 'lark-doc-version-menu'
  versionMenu.id = `lark-doc-version-menu-${Math.random().toString(36).slice(2)}`
  versionMenu.tabIndex = -1
  versionMenu.setAttribute('role', 'listbox')
  versionMenu.setAttribute('aria-label', '版本列表')
  versionIndicator.setAttribute('aria-controls', versionMenu.id)
  const versionTip = document.createElement('div')
  versionTip.className = 'lark-doc-version-tip'
  versionTip.setAttribute('role', 'tooltip')

  function hideVersionTip() { if (versionTip.parentNode) versionTip.remove() }
  /**
   * 气泡挂在锚点正下方并水平居中，小三角由 CSS `::before` 画在上缘。
   * 位置用 `position: fixed`：`.lark-doc-header-actions` 是 `overflow-x: auto`，
   * 放进去的 absolute 浮层会被裁掉（同模式下拉那条教训）。
   */
  function showVersionTip(anchor, text) {
    if (disposed || !text || !anchor.isConnected) return
    versionTip.textContent = text
    const hostNode = overlayHost
    if (versionTip.parentNode !== hostNode) hostNode.appendChild(versionTip)
    const rect = anchor.getBoundingClientRect(), box = versionTip.getBoundingClientRect()
    versionTip.style.left = `${Math.max(8, Math.min(rect.left + rect.width / 2 - box.width / 2, win.innerWidth - box.width - 8))}px`
    versionTip.style.top = `${rect.bottom + 6}px`
  }

  /** 下拉每行：文本 + （当前版本才有的）蓝勾。 */
  let versionMenuSignature = ''
  function renderVersionMenu(preview) {
    const list = Array.isArray(preview.options) ? preview.options : []
    replaceChildren(versionMenu)
    for (const option of list) {
      const row = document.createElement('button')
      row.type = 'button'
      row.tabIndex = -1
      row.className = 'lark-doc-version-menu-item'
      row.dataset.versionId = option.id
      row.setAttribute('role', 'option')
      row.setAttribute('aria-selected', String(option.current === true))
      row.classList.toggle('is-current', option.current === true)
      const text = document.createElement('span')
      text.className = 'lark-doc-version-menu-text'
      text.textContent = option.name == null ? '' : String(option.name)
      row.appendChild(text)
      if (option.current === true) {
        const tick = document.createElement('span')
        tick.className = 'lark-doc-version-menu-check'
        tick.setAttribute('aria-hidden', 'true')
        tick.appendChild(iconNode('check', 16))
        row.appendChild(tick)
      }
      row.addEventListener('click', () => {
        versionIndicator.focus({ preventScroll: true })
        call('selectVersionPreview', option.id)
      })
      versionMenu.appendChild(row)
    }
    versionMenuSignature = JSON.stringify(list.map(option => [option.id, option.name, option.current]))
  }

  function placeVersionMenu() {
    if (!versionMenu.parentNode) return
    const rect = versionIndicator.getBoundingClientRect()
    const margin = 8
    const top = rect.bottom + 4
    versionMenu.style.top = `${top}px`
    versionMenu.style.maxHeight = `${Math.max(0, Math.min(320, win.innerHeight - top - margin))}px`
    versionMenu.style.minWidth = `${Math.min(rect.width, win.innerWidth - 2 * margin)}px`
    const rightmost = win.innerWidth - versionMenu.offsetWidth - margin
    versionMenu.style.left = `${Math.max(margin, Math.min(rect.left, rightmost))}px`
  }
  const repositionVersionMenu = () => { if (versionMenu.parentNode) placeVersionMenu() }
  // fixed 坐标不跟滚动：开着的时候滚一下就得重算，否则面板会"留在原地"。
  win.addEventListener('scroll', repositionVersionMenu, true)
  win.addEventListener('resize', repositionVersionMenu)
  const topBarDocument = el.ownerDocument
  const closeVersionMenuOutside = event => {
    if (!versionMenu.parentNode) return
    if (versionMenu.contains(event.target) || versionIndicator.contains(event.target)) return
    hideVersionTip()
    call('closeVersionIndicator')
  }
  const closeVersionMenuEscape = event => {
    if (event.key !== 'Escape' || !versionMenu.parentNode) return
    event.preventDefault()
    event.stopPropagation()
    if (versionMenu.contains(topBarDocument.activeElement)) versionIndicator.focus({ preventScroll: true })
    call('closeVersionIndicator')
  }
  topBarDocument.addEventListener('pointerdown', closeVersionMenuOutside, true)
  topBarDocument.addEventListener('keydown', closeVersionMenuEscape, true)

  versionIndicator.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    if (!versionMenu.parentNode) call('toggleVersionIndicator')
  })
  versionMenu.addEventListener('keydown', event => {
    if (event.key === 'Tab') {
      versionIndicator.focus({ preventScroll: true })
      call('closeVersionIndicator')
      return
    }
    const rows = Array.from(versionMenu.children)
    const index = rows.indexOf(topBarDocument.activeElement)
    let next
    switch (event.key) {
      case 'ArrowDown': next = Math.min(index + 1, rows.length - 1); break
      case 'ArrowUp': next = Math.max(index - 1, 0); break
      case 'Home': next = 0; break
      case 'End': next = rows.length - 1; break
      default: return
    }
    event.preventDefault()
    rows[next]?.focus()
  })

  versionIndicator.addEventListener('mouseenter', () => {
    const preview = latestPreview
    if (!preview?.open || preview.menuOpen) return
    showVersionTip(versionIndicator, [preview.author, preview.savedAt ? `保存于 ${preview.savedAt}` : ''].filter(Boolean).join(' '))
  })
  versionIndicator.addEventListener('mouseleave', hideVersionTip)
  // 复制链接的说明气泡：飞书原文「有文档阅读权限的用户可通过链接阅读此版本」。
  copyVersionLinkButton.addEventListener('mouseenter', () => {
    showVersionTip(copyVersionLinkButton, '有文档阅读权限的用户可通过链接阅读此版本')
  })
  copyVersionLinkButton.addEventListener('mouseleave', hideVersionTip)

  function update({ preview, desktopVersion, open: previewOpen }) {
    latestPreview = previewOpen ? preview : null
    if (previewOpen) {
      const versionName = preview.name == null ? '' : String(preview.name)
      setText(versionIndicatorName, versionName)
      setAttr(versionIndicator, 'aria-label', versionName ? `当前版本：${versionName}` : '当前版本')
      setAttr(versionIndicator, 'aria-expanded', String(preview.menuOpen === true))
      if (versionIndicatorWrap.parentNode !== el) el.insertBefore(versionIndicatorWrap, headerActions)
      if (desktopVersion && preview.outlineAvailable) {
        if (versionOutlineButton.parentNode !== el) el.insertBefore(versionOutlineButton, homeButton)
      } else versionOutlineButton.remove()
      setAttr(versionOutlineButton, 'aria-expanded', String(!!preview.outlineOpen))
      if (desktopVersion && searchButton.parentNode === headerActions) headerActions.insertBefore(versionActionsDivider, searchButton)
      else versionActionsDivider.remove()
      copyVersionLinkButton.disabled = !preview.ready
      if (copyVersionLinkButton.parentNode !== headerActions) headerActions.insertBefore(copyVersionLinkButton, moreButton)
    } else {
      versionIndicatorWrap.remove()
      copyVersionLinkButton.remove()
      versionOutlineButton.remove()
      versionActionsDivider.remove()
    }

    // ②'' 版本指示下拉：开合与坐标都跟着指示器走；收起时连节点一起摘。
    if (previewOpen && preview.menuOpen === true) {
      const list = Array.isArray(preview.options) ? preview.options : []
      const signature = JSON.stringify(list.map(option => [option.id, option.name, option.current]))
      const opening = !versionMenu.parentNode
      const shouldRestoreFocus = signature !== versionMenuSignature && versionMenu.contains(topBarDocument.activeElement)
      if (signature !== versionMenuSignature) renderVersionMenu(preview)
      const hostNode = overlayHost
      if (versionMenu.parentNode !== hostNode) hostNode.appendChild(versionMenu)
      if (opening) hideVersionTip()
      placeVersionMenu()
      if (opening || shouldRestoreFocus) {
        const selected = versionMenu.querySelector('[aria-selected="true"]') || versionMenu.firstElementChild || versionMenu
        selected.focus()
      }
    } else if (versionMenu.parentNode) {
      versionMenu.remove()
    }
    // 退出预览态时提示条必须一起收：它锚的是预览态才有的节点。
    if (!previewOpen) hideVersionTip()

  }

  return { update, destroy() {
    disposed = true
    update({ open: false })
    win.removeEventListener('scroll', repositionVersionMenu, true)
    win.removeEventListener('resize', repositionVersionMenu)
    topBarDocument.removeEventListener('pointerdown', closeVersionMenuOutside, true)
    topBarDocument.removeEventListener('keydown', closeVersionMenuEscape, true)
    hideVersionTip()
    if (versionMenu.parentNode) versionMenu.remove()
  } }
}
