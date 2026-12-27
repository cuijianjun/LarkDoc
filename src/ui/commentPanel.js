import { replaceChildren } from '../utils/replaceChildren'
/**
 * 评论面板层 —— 原生 DOM 版（`display:contents` 容器 + 每线程一张卡）。
 *
 * 从 `ui/panels.js` 原样搬出，函数体与断言口径一行未改。这里只剩**有状态的那一层**：
 * 面板 state、移动端/抽屉的分支判定、滚动锁、删除确认、回复菜单悬停计时器、
 * 提及候选与草稿图片、以及签名驱动的 `render` / `update`。
 *
 * 另三份同目录实现（都只通过 `ctx` 回调，不持有可变状态副本）：
 * - `commentPanelChrome.js`：只建一次的静态骨架（壳体、侧栏头、两个输入区、图片预览、表情选择器）。
 * - `commentPanelThread.js`：单张线程卡片的建节点 / 控件条 / 回复流 / `renderPanel`。
 * - `commentPanelParts.js`：两段无闭包依赖的纯函数（富文本输入兜底、评论分段渲染）。
 *
 * 拆分代价实测：`feature:uiPanels:umd` raw 324,465 → 328,172、gzip 96,113 → 97,449
 * （+1.34%），全部来自「63 个节点出参 + 78 个节点回参」两份名单。该包是**懒加载**，
 * 首屏 601,740 B 一分未动；再往下压需要把这些节点推进各自的 `update`，属另一轮重构。
 */

import { applyStyle, lockPageScroll, mountNode, setAttr, setText, syncChildren, verticalScrollRoot } from './dom'
import { iconNode, setIcon } from './icon'
import { isEmojiGlyph } from '../core/emoji/identity'
import { handlerCaller, reactionIcon, commentAvatarText } from './panelShared'
import { placeMenu } from './menuLayout'
import { createPlainCommentInput, renderCommentSegments } from './commentPanelParts'
import { setDesktopCommentRailOffset } from './commentRail'
import { createTooltip } from './tooltip'
import { createCommentChrome } from './commentPanelChrome'
import { createThreadCard, placeCommentLanguageMenu } from './commentPanelThread'
import { createCommentHistory } from './commentHistory'
import { commentAttachmentNodes } from './commentAttachments'
import { createReferencePanel, createReferenceVisibilityDialog } from './referencePanel'
import { createReferenceGraph } from './referenceGraph'

/* ═══════════════════════ ④ 评论面板层 ═══════════════════════ */

/**
 * 评论面板层（`CommentPanel.vue`）。
 *
 * 容器 `.lark-doc-comment-layer` 是 `display: contents`（`styles/comments.css`）——
 * 它不产生盒子，每张卡自己 `position: fixed`。断言量 `getComputedStyle(layer).display === 'contents'`。
 *
 * 一张卡由四段组成（顺序固定）：头（引用 + 六格控件条）/ 回复流 / 输入区 / 面板头「更多」。
 * 头、输入区、「更多」在 `createCommentChrome` 里建一次；回复流按签名重建（回复与菜单都可能随时变）。
 *
 * 五条实测负结论（SFC 文件头），别「补全」：
 * 1. 两套「更多」不合并：面板头是「私有评论」开关，回复行是四项菜单。
 * 2. 紧凑桌面端用 Enter 发送、Shift+Enter 换行；普通嵌入继续支持修饰键 + Enter。
 * 3. 删除无二次确认、无红色变体。
 * 4. 面板头「更多」里没有删除 / 解决 / 重开。
 * 5. 无权限是**置灰**（`is-disabled`）而不是隐藏，点下去由 mixin 的闸门 return。
 *
 * state:
 * ```
 * {
 *   open, title,
 *   controls: [{ id, label, split, icon, iconSize, tone }],
 *   replyControls: [{ id, label, icon, iconSize }],
 *   moreTitle, moreHint,
 *   items: [{
 *     id, style,
 *     quote,
 *     disabled: [controlId…],
 *     replies: [{ id, name, time, body, menuOpen, menus: [{ id, label, submenu, visible }] }],
 *     textarea: { value, readonly, height },
 *     hasDraft, allowedReply, moreOpen, privateOn,
 *   }],
 * }
 * ```
 */

export function createCommentPanel(options = {}) {
  const host = options.host || null
  let destroyed = false
  const invoke = handlerCaller(options.handlers || {})
  const call = (...args) => { if (!destroyed && (!state.viewerHost || state.viewerCurrent?.() === true)) return invoke(...args) }
  const Observer = (host?.ownerDocument || document).defaultView?.IntersectionObserver
  const imageObserver = Observer ? new Observer(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting || !entry.target.isConnected || entry.target.closest('[hidden], [inert]')) continue
      imageObserver.unobserve(entry.target)
      call('onVisibleAttachment', entry.target.dataset.commentImageKey)
    }
  }, { rootMargin: '128px' }) : null
  const richInputs = new Map()
  const richInput = (className, label, placeholder, onChange) => {
    const editor = (options.composerFactory || createPlainCommentInput)({ label, placeholder,
      onPasteImages: files => call('onPasteImages', editor.el.dataset.commentUploadScope, files),
      onChange: draft => {
      const event = new CustomEvent('comment-input', { detail: draft })
      event.commentDraft = draft
      onChange(draft.content, event)
    } })
    editor.el.classList.add(className)
    richInputs.set(editor.el, editor)
    return editor.el
  }
  const updateRichInput = (input, draft, scope) => {
    input.dataset.commentUploadScope = scope.startsWith('reply/') ? scope.slice(6) : scope
    richInputs.get(input).update({ ...draft, scopeKey: `${state.identityGeneration || 0}/${scope}` })
  }
  // Preserve the editing selection on pointer press; activate through native click
  // so keyboard and assistive-technology activation follow the same guarded path.
  const onAction = (node, run) => {
    node.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation() })
    // Wait for the browser's click. A pointerup action can replace this node
    // and retarget the compatibility click into the newly opened picker.
    node.addEventListener('click', event => {
      if (!node.isConnected || !el.isConnected || node.closest('[hidden], details:not([open])') || node.disabled || node.getAttribute('aria-disabled') === 'true') return
      run(event)
    })
  }
  // The injected rich input forwards this only after its ProseMirror IME guard.
  const bindSubmitShortcut = (input, send) => {
    input.addEventListener('comment-keydown', ({ detail: event }) => {
      const modified = event.metaKey || event.ctrlKey
      if (event.defaultPrevented || event.key !== 'Enter' || (isDesktopComments() ? modified : !modified) || event.altKey || event.shiftKey
        || event.isComposing || event.keyCode === 229 || input.__composing) return
      event.preventDefault(); event.stopPropagation()
      if (!destroyed && el.isConnected && input.isConnected && send.isConnected && !input.readOnly
        && input.getAttribute('aria-readonly') !== 'true' && input.getAttribute('contenteditable') !== 'false'
        && !send.disabled && send.getAttribute('aria-disabled') !== 'true' && !send.classList.contains('is-disabled')) send.click()
    })
  }
  // PM consumes native Escape (keyCode 27) after its DOM hook. Close the image
  // portal here, after child pickers but before that default can hide the intent.
  const bindViewerEscape = input => input.addEventListener('comment-keydown', ({ detail: event }) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229 || input.__composing
      || !state.viewerHost || state.viewerCurrent?.() !== true || !el.isConnected || !input.isConnected || !state.open) return
    event.preventDefault(); event.stopPropagation()
    call('onToggleSidebar')
  })
  const imageDraftNodes = (scope, images = []) => commentAttachmentNodes(images, true,
    (name, id) => call(name, scope, id)).map(node => ({ node, on: true }))
  let floatingMention = null, mentionFrame = 0
  const positionFloatingMention = () => {
    if (!floatingMention) return
    const { node, input } = floatingMention
    if (!node.isConnected || !input.isConnected || node.closest('[hidden]')) return
    const win = node.ownerDocument.defaultView, viewport = win.visualViewport
    const leftEdge = (viewport?.offsetLeft || 0) + 12, topEdge = (viewport?.offsetTop || 0) + 12
    const rightEdge = leftEdge + (viewport?.width || win.innerWidth) - 24
    const bottomEdge = topEdge + (viewport?.height || win.innerHeight) - 24
    const selection = input.getRootNode().getSelection?.() || input.ownerDocument.getSelection()
    const inputRect = input.getBoundingClientRect()
    let anchor = inputRect
    if (selection?.rangeCount && input.contains(selection.focusNode)) {
      const range = selection.getRangeAt(0).cloneRange()
      range.collapse(false)
      const caret = range.getBoundingClientRect?.()
      if (caret?.height) anchor = caret
    }
    const { width, height } = node.getBoundingClientRect()
    node.style.left = `${Math.max(leftEdge, Math.min(anchor.left - width - 8, rightEdge - width))}px`
    const top = anchor.bottom + height + 4 <= bottomEdge ? anchor.bottom + 4 : anchor.top - height - 4
    node.style.top = `${Math.max(topEdge, Math.min(top, bottomEdge - height))}px`
    const scrollBox = input.closest('.lark-doc-comment-layer.is-remote')?.getBoundingClientRect()
    node.style.visibility = anchor.bottom <= Math.max(topEdge, scrollBox?.top || 0) ||
      anchor.top >= Math.min(bottomEdge, scrollBox?.bottom || bottomEdge) ? 'hidden' : ''
  }
  const renderMentionPicker = (node, picker, input, scope = 'document') => {
    const editable = () => !input.readOnly && input.getAttribute('aria-readonly') !== 'true'
    const focused = node.getRootNode().activeElement
    const ownedFocus = node.contains(focused)
    const focusedIndex = [...node.querySelectorAll('[role="option"]')].indexOf(focused)
    const floating = !!picker && isDesktopComments()
    node.classList.toggle('is-desktop-floating', floating)
    node.setAttribute('aria-label', '提及人员或文档')
    if (floating) {
      floatingMention = { node, input, scope }
      const win = node.ownerDocument.defaultView
      win.cancelAnimationFrame(mentionFrame)
      mentionFrame = win.requestAnimationFrame(positionFloatingMention)
    } else if (floatingMention?.node === node) {
      floatingMention = null
      node.style.removeProperty('left'); node.style.removeProperty('top'); node.style.removeProperty('visibility')
    }
    node.textContent = ''
    const pending = picker?.status && picker.status !== 'ready'
    setAttr(node, 'role', pending ? 'group' : 'listbox')
    setAttr(node, 'aria-busy', picker?.status === 'loading' ? 'true' : null)
    if (pending) {
      const message = document.createElement('p'); message.className = 'lark-doc-comment-mention-status'; message.setAttribute('role', 'status')
      message.textContent = picker.status === 'loading' ? '加载中…' : picker.status === 'empty' ? '未找到可提及对象' : picker.status === 'unknown' ? '结果尚未确定，请查询原操作。' : picker.status === 'blocked' ? '目录暂不可用，请稍后重试。' : '加载失败，请重试。'
      node.append(message)
      if (picker.status === 'loading') {
        const skeleton = document.createElement('div'); skeleton.className = 'lark-doc-comment-mention-skeleton'; skeleton.setAttribute('aria-hidden', 'true')
        for (let i = 0; i < 4; i++) skeleton.append(document.createElement('span'))
        node.append(skeleton)
      } else if (picker.status === 'error' || (['unknown', 'blocked'].includes(picker.status) && picker.operationId)) {
        const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'lark-doc-comment-mention-retry'
        retry.textContent = picker.operationId ? '查询原提及操作' : '重试'; retry.setAttribute('aria-label', retry.textContent)
        retry.disabled = !editable()
        onAction(retry, () => { if (retry.parentElement === node && !node.closest('[hidden]') && editable()) call('onRetryDocumentMention', scope) }); node.append(retry)
      }
    }
    (picker?.candidates || []).forEach((candidate, index) => {
      const button = document.createElement('button')
      button.type = 'button'; button.setAttribute('role', 'option'); button.setAttribute('aria-selected', String(index === picker.index))
      button.disabled = !editable()
      const label = candidate.displayName || candidate.name || candidate.principalId || candidate.docId || ''
      button.setAttribute('aria-label', label)
      if (floating || node === documentComposerMentionPicker || candidate.docId) {
        const avatar = document.createElement('span'), name = document.createElement('span')
        avatar.className = 'lark-doc-comment-mention-avatar'; avatar.setAttribute('aria-hidden', 'true')
        if (candidate.docId) { avatar.classList.add('is-document'); avatar.append(iconNode('library-document', 16)) }
        else avatar.textContent = Array.from(label)[0] || ''
        name.className = 'lark-doc-comment-mention-name'; name.textContent = label
        if (candidate.docId) button.dataset.mentionKind = 'document'
        else button.dataset.mentionKind = 'person'
        button.setAttribute('aria-description', candidate.docId ? '文档' : '人员')
        button.append(avatar, name)
      } else button.textContent = label
      button.addEventListener('mousedown', event => event.stopPropagation())
      onAction(button, () => {
        if (button.parentElement !== node || node.closest('[hidden]') || !editable() || (node === documentComposerMentionPicker && !isDocumentMentionOpen())) return
        call(scope.startsWith('reply/') ? 'onChooseMention' : 'onChooseDocumentMention', candidate); richInputs.get(input)?.focus()
      })
      node.appendChild(button)
    })
    if (floating && picker.index >= 0) {
      const active = node.querySelector('[aria-selected="true"]')
      if (active && (active.offsetTop < node.scrollTop || active.offsetTop + active.offsetHeight > node.scrollTop + node.clientHeight)) {
        node.scrollTop = active.offsetTop - (active.offsetTop < node.scrollTop ? 0 : node.clientHeight - active.offsetHeight)
      }
    }
    if (ownedFocus) {
      const option = focusedIndex >= 0 ? node.querySelectorAll('[role="option"]')[focusedIndex] :
        node.querySelector('.lark-doc-comment-mention-retry:enabled')
      if (option) option.focus({ preventScroll: true })
      else if (node === documentComposerMentionPicker && isDocumentMentionOpen()) documentMentionCancel.focus({ preventScroll: true })
      else richInputs.get(input)?.focus()
    }
  }

  const state = {
    open: false,
    remote: false,
    title: '评论',
    controls: [],
    replyControls: [],
    moreTitle: '',
    moreHint: '',
    emptyText: '',
    sidebarOpen: false,
    historyOpen: false,
    historyStyle: {},
    historyItems: [],
    composer: { open: false },
    items: [],
    reference: { available: false, visible: true },
  }


  const el = document.createElement('div')
  el.className = 'lark-doc-comment-layer'
  const loadDocumentComments = document.createElement('button')
  loadDocumentComments.type = 'button'
  loadDocumentComments.textContent = '查看全文评论'
  const documentJump = document.createElement('button')
  documentJump.type = 'button'
  documentJump.className = 'lark-doc-document-comment-jump'
  documentJump.setAttribute('aria-label', '查看全文评论')
  documentJump.title = '查看全文评论'
  const documentJumpIcon = iconNode('document-comments', 18)
  documentJump.appendChild(documentJumpIcon)
  let jumpScrollRoot = null, jumpFrame = 0, atDocumentComments = false
  function jumpViewportTop() {
    const page = ownerDocument.scrollingElement || ownerDocument.documentElement
    return !jumpScrollRoot || jumpScrollRoot === page ? 0 : jumpScrollRoot.getBoundingClientRect().top + jumpScrollRoot.clientTop
  }
  function syncDocumentJump() {
    const win = ownerDocument.defaultView
    const bottom = Math.min(win.innerHeight, jumpViewportTop() + (jumpScrollRoot?.clientHeight || win.innerHeight))
    const reached = documentJump.isConnected && documentHeading.isConnected && jumpScrollRoot?.scrollTop > 0 &&
      documentHeading.getBoundingClientRect().top < bottom
    documentJump.classList.toggle('is-reached', reached)
    if (reached === atDocumentComments) return
    atDocumentComments = reached
    const label = reached ? '返回顶部' : '查看全文评论'
    documentJump.title = label
    documentJump.setAttribute('aria-label', label)
    setIcon(documentJumpIcon, reached ? 'move-up' : 'document-comments', reached ? 20 : 18)
  }
  documentJump.addEventListener('click', () => {
    if (destroyed || !documentJump.isConnected || !jumpScrollRoot || !state.launcher?.available ||
      !hasDesktopDocument() || !(state.documentCommentCount > 0)) return
    syncDocumentJump()
    const win = ownerDocument.defaultView
    const behavior = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
    const headerEdge = parseFloat(documentHeading.style.scrollMarginTop) || 0
    const top = atDocumentComments ? 0 :
      jumpScrollRoot.scrollTop + documentHeading.getBoundingClientRect().top - Math.max(jumpViewportTop(), headerEdge)
    jumpScrollRoot.scrollTo?.({ top, behavior })
    if (!atDocumentComments) documentHeading.focus({ preventScroll: true })
  })
  onAction(loadDocumentComments, () => {
    if (state.documentCommentsDeferred) {
      documentCommentsRequested = true
      stopObservingDocumentComments()
      call('onLoadDocumentComments')
    }
  })
  let documentObserver = null, documentCommentsRequested = false
  function stopObservingDocumentComments() {
    documentObserver?.disconnect()
    documentObserver = null
  }
  function observeDocumentComments() {
    const Observer = el.ownerDocument.defaultView.IntersectionObserver
    if (!Observer || documentObserver || documentCommentsRequested) return
    documentObserver = new Observer(entries => {
      if (loadDocumentComments.isConnected && entries.some(entry => entry.isIntersecting)) loadDocumentComments.click()
    })
    documentObserver.observe(loadDocumentComments)
  }

  /** @type {Map<string, ReturnType<typeof createThreadCard>['createPanelNode']>} */
  const panelNodes = new Map()
  el.addEventListener('keydown', event => {
    if (!isDesktopComments() || !state.sidebarOpen || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !['ArrowDown', 'ArrowUp'].includes(event.key)) return
    const active = panelNodes.get(state.activeThreadId)
    if (!active || (event.target !== active.root && event.target !== active.quote &&
      !(event.target.dataset?.commentNavigation && active.root.contains(event.target)))) return
    const control = event.key === 'ArrowDown' ? 'go-next' : 'go-previous'
    const button = active.root.querySelector(`[data-comment-navigation="${control}"]:not(:disabled)`)
    if (!button?.isConnected) return
    event.preventDefault()
    event.stopPropagation()
    button.click()
  })

  let mobileIds = [], mobileActive = '', scrollFrame = 0, restoreMobileFocus = null, wasMobileOpen = false, mobileScope = '', unlockScroll = null
  let nativeThreadOpen = false
  let locatedLinkTarget = null
  const syncScrollLock = enabled => {
    if (enabled && !unlockScroll) {
      const targets = [el.ownerDocument.body, options.inlineHost?.closest('.lark-doc-main')].filter(Boolean)
      const release = [...new Set(targets)].map(lockPageScroll)
      unlockScroll = () => release.reverse().forEach(unlock => unlock())
    }
    else if (!enabled && unlockScroll) { unlockScroll(); unlockScroll = null }
  }
  const isMobile = () => !state.viewerHost && el.ownerDocument.defaultView.innerWidth <= 760
  let confirmationDialog = null
  const closeCommentConfirmation = (restore = false) => {
    const confirmation = confirmationDialog
    if (!confirmation) return
    const ownedFocus = confirmation.ownedFocus()
    confirmationDialog = null; confirmation.el.remove(); confirmation.unlock()
    if (restore && confirmation.intent.current() && ownedFocus) {
      const entry = panelNodes.get(confirmation.threadId)
      const reply = [...(entry?.replies.querySelectorAll('[data-comment-reply]') || [])].find(node => node.dataset.commentReply === confirmation.replyId)
      const trigger = confirmation.trigger || reply?.querySelector('[data-comment-reply-control="more"]')
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    }
  }
  const requestDeleteConfirmation = (threadId, replyId, scope) => {
    if (!scope?.current()) return
    openCommentConfirmation(threadId, replyId, call('onRequestDelete', threadId, replyId, scope))
  }
  const requestResolveConfirmation = (threadId, trigger) => {
    openCommentConfirmation(threadId, '', call('onRequestResolve', threadId), trigger)
  }
  const openCommentConfirmation = (threadId, replyId, intent, trigger) => {
    if (!intent?.current()) return
    closeCommentConfirmation()
    call('onCloseMenus')
    const backdrop = document.createElement('div'); backdrop.className = 'lark-doc-comment-delete-mask'
    const dialog = document.createElement('section'); dialog.className = 'lark-doc-comment-delete-dialog'
    const label = replyId ? '删除评论' : '解决并隐藏'
    dialog.setAttribute('role', 'alertdialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-label', label)
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = '取消'; cancel.setAttribute('aria-label', replyId ? '取消删除评论' : '取消解决评论')
    const confirm = document.createElement('button'); confirm.type = 'button'; confirm.textContent = label; confirm.setAttribute('aria-label', '确认' + label)
    const focus = () => dialog.getRootNode().activeElement || dialog.ownerDocument.activeElement
    const targets = [el.ownerDocument.body, options.inlineHost?.closest('.lark-doc-main')].filter(Boolean)
    const release = [...new Set(targets)].map(lockPageScroll)
    const confirmation = { el: backdrop, intent, threadId, replyId, trigger,
      ownedFocus: () => dialog.contains(focus()), unlock: () => release.reverse().forEach(unlock => unlock()) }
    onAction(cancel, () => closeCommentConfirmation(true))
    onAction(confirm, () => {
      if (confirmationDialog !== confirmation) return
      if (!intent.current() || (state.viewerHost && state.viewerCurrent?.() !== true)) { closeCommentConfirmation(); return }
      closeCommentConfirmation()
      void intent.confirm()
    })
    dialog.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeCommentConfirmation(true) }
      if (event.key === 'Tab') { event.preventDefault(); (focus() === cancel ? confirm : cancel).focus() }
    })
    backdrop.addEventListener('click', event => { if (event.target === backdrop && confirmationDialog === confirmation) closeCommentConfirmation(true) })
    dialog.append(confirm, cancel); backdrop.append(dialog)
    confirmationDialog = confirmation
    ;(state.viewerHost || host || el.parentElement).append(backdrop)
    cancel.focus({ preventScroll: true })
  }
  const positionReplyMenus = () => {
    positionComposerMenu()
    panelNodes.forEach(entry => entry.replies.querySelectorAll('.is-mobile-menu, .is-desktop-menu').forEach(menu => {
      const trigger = menu.closest('[data-comment-reply]')?.querySelector('[data-comment-reply-control="more"]')
      if (menu.isConnected && trigger?.isConnected) {
        placeMenu(menu, trigger, 8, { align: 'end', maxWidth: menu.classList.contains('is-mobile-document-menu') ? 326 : 328 })
        placeCommentLanguageMenu(menu)
      }
    }))
  }
  let replyMenuCloseTimer = null, replyMenuOpenTimer = null, dismissedReplyHover = null
  const cancelReplyMenuOpen = () => { clearTimeout(replyMenuOpenTimer); replyMenuOpenTimer = null }
  const cancelReplyMenuClose = () => {
    cancelReplyMenuOpen()
    clearTimeout(replyMenuCloseTimer); replyMenuCloseTimer = null
  }
  const hoverReply = (node, threadId, replyId, event) => {
    const view = el.ownerDocument.defaultView
    if (destroyed || (!state.open && !hasDesktopDocument()) || !el.isConnected || !node.isConnected ||
        !(el.contains(node) || documentFlow.contains(node)) || node.closest('[hidden], [inert]') ||
        view.innerWidth <= 760 || event?.sourceCapabilities?.firesTouchEvents || (event?.pointerType && event.pointerType !== 'mouse') ||
        (view.matchMedia && (!view.matchMedia('(hover: hover)').matches || view.matchMedia('(pointer: coarse)').matches))) return null
    const reply = state.items?.find(item => item.id === threadId)?.replies?.find(item => item.id === replyId && !item.tombstone)
    return reply || null
  }
  const enterReplyMenu = (node, threadId, replyId, event) => {
    const reply = hoverReply(node, threadId, replyId, event)
    if (!reply || node.disabled || (dismissedReplyHover?.threadId === threadId && dismissedReplyHover.replyId === replyId)) return
    cancelReplyMenuOpen()
    if (reply.menuOpen) { cancelReplyMenuClose(); return }
    if (!feishuDesktop()) { call('onReplyControl', 'more', threadId, replyId, event); return }
    const identity = state.identityGeneration
    replyMenuOpenTimer = setTimeout(() => {
      replyMenuOpenTimer = null
      const current = hoverReply(node, threadId, replyId)
      if (current && !current.menuOpen && !node.disabled && identity === state.identityGeneration) {
        call('onReplyControl', 'more', threadId, replyId, event)
      }
    }, 150)
  }
  const leaveReplyMenu = (node, threadId, replyId, event) => {
    const reply = hoverReply(node, threadId, replyId, event)
    if (!reply) return
    cancelReplyMenuOpen()
    if (dismissedReplyHover?.threadId === threadId && dismissedReplyHover.replyId === replyId) { dismissedReplyHover = null; return }
    if (!reply.menuOpen) return
    const region = node.closest('.lark-doc-comment-reply'), next = event.relatedTarget
    if (next?.nodeType && region?.contains(next) && next.closest?.('[data-comment-reply-control="more"], .lark-doc-comment-reply-menu')) { cancelReplyMenuClose(); return }
    cancelReplyMenuClose()
    const identity = state.identityGeneration
    replyMenuCloseTimer = setTimeout(() => {
      replyMenuCloseTimer = null
      if (identity === state.identityGeneration && hoverReply(node, threadId, replyId)?.menuOpen &&
          !region?.querySelector('.lark-doc-comment-language-list:focus-within')) call('onCloseMenus')
    }, feishuDesktop() && region?.querySelector('.lark-doc-comment-language-list:not([hidden])') ? 600 : 150)
  }
  const isInlineDocument = () => !!options.inlineHost && state.documentInline === true && isMobile() && (!state.open || (state.mobileScope !== 'selection' && !state.composer?.open))
  const isReferenceDrawer = () => !nativeThreadOpen && isMobile() && state.open && state.sidebarOpen && state.mobileScope === 'selection' && !state.composer?.open && !state.historical
  const isMobileBackdrop = () => isMobile() && !isInlineDocument() && !isReferenceDrawer()
  const isDesktopComments = () => state.desktopComments === true && !isMobile() && !state.viewerHost
  const hasDesktopDocument = () => isDesktopComments() && !!options.inlineHost && state.documentInline === true
  const hasInlineDocument = () => hasDesktopDocument() || isInlineDocument() || (isReferenceDrawer() && state.documentInline === true)
  const isDocumentMentionOpen = () => state.documentComposer?.open === true && state.documentComposer.readonly !== true && !!(state.documentComposer.mentionPicker?.status || state.documentComposer.mentionPicker?.candidates?.length) && !state.imageViewer && !state.reactionPicker?.open
  const dismissMobile = () => {
    if (nativeThreadOpen) { nativeThreadOpen = false; update({}); return }
    if (state.composer?.open) call('onComposerCancel')
    call('onCloseMobile')
  }

  const trackReplyHover = (id, threadId, replyId, node, event) => {
    cancelReplyMenuClose()
    dismissedReplyHover = id === 'more' && hoverReply(node, threadId, replyId, event)?.menuOpen ? { threadId, replyId } : null
  }

  const {
    documentFlow,
    launcher,
    launcherButton,
    documentHeading,
    notice,
    mobileSheet,
    mobileHead,
    mobileTitle,
    mobilePrev,
    mobileCarousel,
    mobileDocumentList,
    sidebarHead,
    sidebarTitle,
    historyButton,
    collapseButton,
    threadReader,
    emptyState,
    documentLike,
    likeButton,
    updateLikeMotion,
    destroyLikeMotion,
    likeCaption,
    likeCount,
    composer,
    composerHead,
    composerPrivateIndicator,
    composerQuote,
    composerAvatar,
    composerAuthorName,
    composerInput,
    composerImageButton,
    composerImageDrafts, composerMentionPicker, selectionMentionRead,
    composerActions,
    composerPrivate,
    composerPrivateLabel,
    composerMore,
    composerMoreTrigger,
    composerPrivateMenu,
    composerPrivateHint,
    composerPrivateSwitch,
    composerCancel,
    composerSend,
    documentComposer,
    documentComposerTarget,
    documentComposerInputWrap,
    documentComposerInput,
    documentComposerPreview,
    documentComposerMentionPicker,
    documentMentionCancel,
    documentMentionSheet,
    documentComposerTools,
    documentComposerImageButton,
    documentComposerMore,
    documentMoreIcon,
    documentPrivateDialog,
    documentPrivateSwitch,
    closeDocumentOptions,
    backToTop,
    documentComposerImages, documentMentionRead,
    documentComposerActions,
    documentComposerPrivate,
    documentComposerPrivateLabel,
    documentComposerCancel,
    documentComposerSend,
    imageStatus,
    imageStatusText,
    cancelUpload,
    queryImage,
    translationRecovery,
    queryTranslation,
    imageBackdrop,
    imageViewer,
    viewerImage,
    reactionPicker,
    reactionGrid,
    reactionStatus,
    reactionRecent,
    mobileNext,
    mobileClose,
    likeStatus,
    viewerCaption,
  } = createCommentChrome({
    el, state, call, onAction, richInput, richInputs, bindSubmitShortcut, bindViewerEscape,
    isMobile, isInlineDocument, hasInlineDocument, hasDesktopDocument, isDocumentMentionOpen, isReferenceDrawer,
    update, setNativeThreadOpen: open => { nativeThreadOpen = open }, isDestroyed: () => destroyed,
  })

  onAction(mobileClose, dismissMobile)
  // 悬停打开的表情板要留 180ms 过桥时间：从「添加表情回复」挪到板子上的路上
  // 会经过面板空白，立刻关就等于不给点。
  let reactionCloseTimer = null
  const cancelReactionClose = () => { clearTimeout(reactionCloseTimer); reactionCloseTimer = null }
  const scheduleReactionClose = () => {
    cancelReactionClose()
    const identity = state.identityGeneration
    reactionCloseTimer = setTimeout(() => {
      reactionCloseTimer = null
      if (identity === state.identityGeneration && state.reactionPicker?.open) call('onCloseReaction')
    }, 180)
  }
  const feishuDesktop = () => isDesktopComments() && host?.closest('.lark-doc')?.dataset.themePreset === 'feishu'
  let hoveredThread = ''
  const setHover = id => {
    if (hoveredThread === id) return
    hoveredThread = id
    call('onHoverThread', id)
  }
  el.addEventListener('mouseover', event => {
    const card = event.target.closest('.is-desktop-sidebar > [data-comment-thread]')
    if (card && feishuDesktop()) setHover(card.dataset.commentThread)
  })
  el.addEventListener('mouseout', event => {
    const card = event.target.closest('[data-comment-thread]')
    if (card && !card.contains(event.relatedTarget)) setHover('')
  })

  const controlTip = createTooltip({ host: host || el, variant: 'comment' })
  const sideTip = createTooltip({ host: host || el, variant: 'comment-side', placement: 'left' })
  const jumpTip = createTooltip({ host: host || el, variant: 'comment-jump', placement: 'left' })
  sideTip.bind(launcherButton, () => ({ title: '展开评论' }), feishuDesktop)
  sideTip.bind(collapseButton, () => ({ title: '收起评论' }), feishuDesktop)
  jumpTip.bind(documentJump, () => ({ title: documentJump.getAttribute('aria-label') }), feishuDesktop)
  for (const layer of [el, documentFlow]) {
    const show = event => {
      const button = event.target.closest('button[data-comment-hint]')
      if (!button || button.disabled || !feishuDesktop()) return
      controlTip.show(button, () => !button.disabled && { title: button.dataset.commentHint })
    }
    layer.addEventListener('mouseover', show)
    layer.addEventListener('focusin', show)
    layer.addEventListener('mouseout', event => {
      const button = event.target.closest('button[data-comment-hint]')
      if (button && !button.contains(event.relatedTarget)) controlTip.hide()
    })
    layer.addEventListener('focusout', controlTip.hide)
    layer.addEventListener('mousedown', controlTip.hide)
  }
  const reactionTip = createTooltip({ host: host || el, delay: 900 })
  reactionPicker.addEventListener('mouseenter', cancelReactionClose)
  reactionPicker.addEventListener('mouseleave', scheduleReactionClose)
  const moveMobile = delta => {
    const index = mobileIds.indexOf(mobileActive), next = mobileIds[index + delta]
    if (next) call('onActivate', next)
  }
  onAction(mobilePrev, () => moveMobile(-1))
  onAction(mobileNext, () => moveMobile(1))
  mobileCarousel.addEventListener('scroll', () => {
    if (nativeThreadOpen) return
    cancelAnimationFrame(scrollFrame)
    scrollFrame = requestAnimationFrame(() => {
      const width = mobileCarousel.clientWidth
      if (!width) return
      const id = mobileIds[Math.round(mobileCarousel.scrollLeft / width)]
      if (id && id !== mobileActive) { mobileActive = id; call('onActivate', id) }
    })
  }, { passive: true })
  let backdropPointer = null
  el.addEventListener('pointerdown', event => { backdropPointer = isMobileBackdrop() && event.target === el ? event.pointerId : null })
  el.addEventListener('pointercancel', () => { backdropPointer = null })
  el.addEventListener('click', event => {
    // Opening an anchored comment on pointerdown can retarget its compatibility
    // click to this new mask. Dismiss only a gesture that started on the mask.
    const startedOnBackdrop = backdropPointer !== null
    backdropPointer = null
    if (isMobileBackdrop() && event.target === el && startedOnBackdrop) dismissMobile()
  })
  const stopBackdropScroll = event => { if (isMobileBackdrop() && event.target === el) event.preventDefault() }
  el.addEventListener('touchmove', stopBackdropScroll, { passive: false })
  el.addEventListener('wheel', stopBackdropScroll, { passive: false })
  el.addEventListener('keydown', event => {
    if (!isMobile() || (!state.open && !isInlineDocument()) || event.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape' && !event.defaultPrevented) {
      if (isInlineDocument() && !state.imageViewer && !state.reactionPicker?.open) return
      event.preventDefault(); event.stopPropagation()
      if (state.imageViewer) call('onCloseImage', true)
      else if (state.reactionPicker?.open) call('onCloseReaction', true)
      else dismissMobile()
    }
    if (event.key !== 'Tab' || event.defaultPrevented) return
    if (isInlineDocument() && !state.imageViewer && !state.reactionPicker?.open) return
    const focusScope = state.imageViewer ? imageViewer : state.reactionPicker?.open ? reactionPicker : mobileSheet
    const items = [...focusScope.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), [contenteditable="true"], [tabindex="0"]')].filter(node => {
      const rect = node.getBoundingClientRect()
      return rect.width && rect.height && rect.left >= 0 && rect.right <= window.innerWidth && rect.bottom > 0 && rect.top < window.innerHeight && !node.closest('[hidden], [inert], [aria-hidden="true"]')
    })
    if (!items.length) return
    const index = items.indexOf(document.activeElement)
    if (event.shiftKey ? index <= 0 : index < 0 || index === items.length - 1) {
      event.preventDefault(); items[event.shiftKey ? items.length - 1 : 0].focus()
    }
  })
  function positionComposerMenu() {
    if (composerMore.open && composerMore.isConnected) placeMenu(composerPrivateMenu, composerMoreTrigger, 8, { align: 'end', gap: 0 })
  }
  composerMore.addEventListener('toggle', positionComposerMenu)
  composer.addEventListener('keydown', event => {
    if (!composerMore.open || event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return
    event.preventDefault(); event.stopPropagation()
    composerMore.open = false
    if (composerMore.contains(event.target)) composerMoreTrigger.focus({ preventScroll: true })
  }, true)
  const resizeMobile = () => update({})
  window.addEventListener('resize', resizeMobile)
  const menuViewport = el.ownerDocument.defaultView.visualViewport
  menuViewport?.addEventListener('resize', positionReplyMenus)
  menuViewport?.addEventListener('scroll', positionReplyMenus)
  const dismissComposerOutside = event => {
    const path = event.composedPath()
    if (composerMore.open && !path.includes(composerMore) &&
      event.target !== composerMore.getRootNode().host) composerMore.open = false
    if (!documentPrivateDialog.hidden && !path.includes(documentPrivateDialog) && !path.includes(documentComposerMore) &&
      event.target !== documentPrivateDialog.getRootNode().host) closeDocumentOptions()
  }
  const commentShadow = host?.getRootNode()
  if (commentShadow?.host) commentShadow.addEventListener('pointerdown', dismissComposerOutside, true)
  const dismissDesktopReplyMenu = event => {
    if (!isDesktopComments()) return
    if (event.type === 'pointerdown') dismissComposerOutside(event)
    if (event.type === 'scroll' && event.target !== floatingMention?.node) positionFloatingMention()
    if (composerMore.open) {
      if (event.type === 'scroll' && !composerPrivateMenu.contains(event.target)) positionComposerMenu()
      if (event.type === 'keydown') return
    }
    if (event.type === 'scroll' && (event.target === ownerDocument || event.target === jumpScrollRoot) &&
      documentJump.isConnected && !jumpFrame) {
      jumpFrame = ownerDocument.defaultView.requestAnimationFrame(() => {
        jumpFrame = 0
        syncDocumentJump()
      })
    }
    const selector = '.lark-doc-comment-reply-controls [aria-expanded="true"]'
    const trigger = el.querySelector(selector) || documentFlow.querySelector(selector)
    const reply = trigger?.closest('[data-comment-reply]')
    if (!reply || !(el.contains(reply) || documentFlow.contains(reply))) return
    const keyboard = event.type === 'keydown'
    if (keyboard ? event.key !== 'Escape' || event.isComposing || event.keyCode === 229 : reply.contains(event.target)) return
    const threadId = reply.closest('[data-comment-thread]')?.dataset.commentThread
    const replyId = reply.dataset.commentReply
    if (keyboard) {
      event.preventDefault(); event.stopPropagation()
      if (trigger.matches(':hover')) trackReplyHover('more', threadId, replyId, trigger, event)
    }
    call('onCloseMenus', { threadId, replyId, restoreFocus: keyboard })
  }
  const ownerDocument = el.ownerDocument
  let pressedCommentEntry = false
  const dismissDesktopSelection = event => {
    if (!isDesktopComments()) return
    const path = event.composedPath()
    if (event.target === commentShadow?.host ||
      (event.currentTarget === ownerDocument && commentShadow?.host && path.includes(commentShadow))) return
    const commentEntry = path.some(node => node.matches?.('.lark-doc-comment[data-thread-id], .lark-doc-comment-count, .lark-doc-block-comment-action') &&
      node.closest('.lark-doc') === host.closest('.lark-doc'))
    if (event.type === 'pointerdown') {
      if (floatingMention && !path.includes(floatingMention.node) && !path.includes(floatingMention.input)) {
        const { scope } = floatingMention
        if (scope.startsWith('reply/')) call('onMentionKeydown', scope.slice(6), 'Escape')
        else call('onDocumentMentionKeydown', scope, 'Escape')
      }
      pressedCommentEntry = commentEntry
      return
    }
    // Opening the rail can move a body highlight out from under the pointer before click.
    const fromCommentEntry = event.detail > 0 && pressedCommentEntry
    pressedCommentEntry = false
    if (!state.sidebarOpen || !el.isConnected || confirmationDialog || state.imageViewer ||
      fromCommentEntry || commentEntry || path.includes(el)) return
    const draft = state.composer
    if (draft?.open && !String(draft.value || '').trim() && !draft.draftImages?.length) call('onComposerCancel', { restoreFocus: false })
    const active = state.activeThreadId
    if (panelNodes.get(active)?.root.parentElement === el &&
      !state.items?.some(item => item.id === active && item.hasDraft)) call('onActivate', '')
  }
  for (const type of ['pointerdown', 'click']) {
    ownerDocument.addEventListener(type, dismissDesktopSelection, true)
    if (commentShadow?.host) commentShadow.addEventListener(type, dismissDesktopSelection, true)
  }
  ownerDocument.addEventListener('pointerdown', dismissDesktopReplyMenu, true)
  ownerDocument.addEventListener('keydown', dismissDesktopReplyMenu, true)
  ownerDocument.addEventListener('scroll', dismissDesktopReplyMenu, true)
  if (commentShadow?.host) commentShadow.addEventListener('scroll', dismissDesktopReplyMenu, true)


  const { createPanelNode, renderPanel, buildReplies } = createThreadCard({
    isFeishu: () => !!host.closest('.lark-doc[data-theme-preset="feishu"]'),
    state, call, onAction, richInput, updateRichInput, bindSubmitShortcut, bindViewerEscape,
    imageDraftNodes, renderMentionPicker, isReferenceDrawer, hasInlineDocument, isMobile, isDesktopComments,
    moveMobile, requestDeleteConfirmation, requestResolveConfirmation, cancelReplyMenuClose, hoverReply, enterReplyMenu,
    leaveReplyMenu, trackReplyHover, cancelReactionClose, scheduleReactionClose,
    isNativeThreadOpen: () => nativeThreadOpen,
  })

  const historyLayer = createCommentHistory({ buildReplies, call, ownerDocument: el.ownerDocument, host })

  // ── 文档尾引用列表 / 关系图：挂在点赞区上方；显隐写回走 handlers.onReferenceVisibility ──
  let referencePanel = null, referenceDialog = null, referenceGraph = null
  const referenceHost = () => options.inlineHost?.closest('.lark-doc') || state.viewerHost || host || ownerDocument.body
  const referenceProvider = () => {
    const reference = state.reference
    return typeof reference?.provider === 'function' ? reference.provider() : null
  }
  let activeReferenceProvider
  function closeReferenceDialog() { referenceDialog?.destroy(); referenceDialog = null }
  function closeReferenceGraph() { referenceGraph?.destroy(); referenceGraph = null }
  function resetReferencePanel() { referencePanel?.destroy(); referencePanel = null }
  function ensureReferencePanel() {
    if (!referencePanel) {
      activeReferenceProvider = referenceProvider()
      referencePanel = createReferencePanel({ provider: activeReferenceProvider, current: state.reference.current, onAction: handleReferenceAction })
      referencePanel.setModalHost(referenceHost())
    }
    return referencePanel
  }
  function handleReferenceAction(action, payload) {
    if (!referencePanel || referenceProvider() !== activeReferenceProvider || state.reference?.current?.() === false) return
    if (action === 'open-reference') { call('onOpenReference', payload); return }
    if (action === 'open-reference-graph') {
      closeReferenceGraph()
      const panelState = referencePanel?.getState?.() || {}
      const scrollRoot = verticalScrollRoot(referencePanel.node)
      const entryState = { scrollTop: scrollRoot?.scrollTop ?? 0, tab: panelState.tab || 'forward' }
      const restore = state => {
        closeReferenceGraph()
        referencePanel?.node.querySelector('.ld-ref-graph-btn')?.focus({ preventScroll: true })
        const passed = state || entryState
        if (typeof passed.scrollTop === 'number' && scrollRoot) scrollRoot.scrollTop = passed.scrollTop
        if (passed.tab && referencePanel && referencePanel.getState().tab !== passed.tab) {
          referencePanel.node.querySelector(`[data-tab="${passed.tab}"]`)?.click()
        }
      }
      referenceGraph = createReferenceGraph({
        provider: activeReferenceProvider, current: state.reference.current, entryState, onClose: restore,
        onOpenReference: item => handleReferenceAction('open-reference', item),
      })
      referenceHost().appendChild(referenceGraph.node)
      referenceGraph.focus()
      return
    }
    if (action === 'hide-reference-panel') {
      closeReferenceDialog()
      const ref = state.reference
      const confirm = skip => {
        referenceDialog = null
        if (ref.current?.() === false || ref.provider?.() !== referenceProvider()) return
        if (skip) call('onReferenceVisibility', false, true)
        else call('onReferenceVisibility', false)
      }
      if (ref.skipPrompt) return confirm()
      referenceDialog = createReferenceVisibilityDialog({
        kind: 'hide', host: payload?.host || ownerDocument.body,
        onConfirm: confirm,
        onCancel: () => { referenceDialog = null },
      })
    }
  }
  const noticeText = document.createElement('span'), queryCommentOperation = document.createElement('button')
  notice.append(noticeText)
  queryCommentOperation.type = 'button'
  queryCommentOperation.textContent = '查询原评论操作'
  onAction(queryCommentOperation, () => call('onQueryCommentOperation'))

  // Closing the picker detaches it. Keep its buttons for the next hover.
  let reactionGridCatalog, reactionRecentSignature = '', documentReactionPicker = false
  function reactionButton(catalog, item, size) {
    const button = document.createElement('button')
    button.type = 'button'
    button.setAttribute('role', 'menuitem')
    button.setAttribute('aria-label', item.name)
    button.title = item.name
    const hint = () => {
      if (button.closest('[data-theme-preset="feishu"]')) reactionTip.show(button, () => ({ title: item.name }))
    }
    button.addEventListener('mouseenter', hint)
    button.addEventListener('focus', hint)
    button.addEventListener('mouseleave', reactionTip.hide)
    button.addEventListener('blur', reactionTip.hide)
    const sprite = catalog && item.id !== 'thumbsup_v2' ? 'var(--ld-comment-reaction-sprite)' : undefined
    if (item.id === 'thumbsup_v2') button.dataset.commentPickerThumb = ''
    button.appendChild(reactionIcon(catalog, item.id, size, sprite, documentReactionPicker))
    onAction(button, () => call('onChooseReaction', item.id))
    return button
  }
  function renderReactionPicker(catalog, recent, failed) {
    const documentScope = state.reactionPicker?.documentOnly === true
    if (documentScope !== documentReactionPicker) {
      documentReactionPicker = documentScope
      for (const [group, size] of [[reactionGrid, 24], [reactionRecent, 28]]) {
        const thumb = group.querySelector('[data-comment-picker-thumb]')
        if (thumb) replaceChildren(thumb,
          reactionIcon(catalog, 'thumbsup_v2', size, undefined, documentReactionPicker),
        )
      }
    }
    reactionStatus.hidden = !!catalog
    if (!catalog) {
      setText(reactionStatus, failed ? '完整表情加载失败，重新打开可重试。' : '正在加载表情…')
      if (reactionGridCatalog !== null) {
        const quick = reactionButton(null, { id: 'thumbsup_v2', name: '赞' }, 24)
        quick.style.gridColumn = '2'
        replaceChildren(reactionGrid, quick)
        reactionGridCatalog = null
        replaceChildren(reactionRecent)
        reactionRecentSignature = ''
      }
      return
    }
    if (catalog !== reactionGridCatalog) {
      const quick = reactionGridCatalog === null ? reactionGrid.firstElementChild : null
      reactionGridCatalog = catalog
      reactionPicker.style.setProperty('--ld-comment-reaction-sprite', `url("${catalog.sprite}")`)
      syncChildren(reactionGrid, catalog.items.map(item => ({
        node: quick && item.id === 'thumbsup_v2' ? quick : reactionButton(catalog, item, 24), on: true,
      })))
      // The shortcut already sits in slot two so an in-progress click survives the upgrade.
      quick?.style.removeProperty('grid-column')
    }
    const defaults = host?.closest('.lark-doc[data-theme-preset="feishu"]') ? []
      : ['applaud_v2', 'thumbsup_v2', 'typing', 'fighton_v2', 'ok_v2', 'heart', 'plusone']
    const keys = [...new Set([...(recent || []), ...defaults])].slice(0, 7)
    const signature = keys.join('|')
    if (signature === reactionRecentSignature) return
    reactionRecentSignature = signature
    replaceChildren(reactionRecent, ...keys
      .map(key => catalog.items.find(item => item.id === key) || (isEmojiGlyph(key) && { id: key, name: key })).filter(Boolean)
      .map(item => reactionButton(catalog, item, 28)))
  }

  let celebratedLikeRevision = null
  function render() {
    if (!state.open || !isMobile()) nativeThreadOpen = false
    threadReader.hidden = !isReferenceDrawer()
    let focusMobile = false, scrollMobile = null
    syncScrollLock(isMobile() && ((!isInlineDocument() && !isReferenceDrawer() && state.open) || !!state.imageViewer || (hasInlineDocument() && isDocumentMentionOpen())))
    const alive = new Set()
    const slots = []
    ;(state.items || []).forEach((item) => {
      alive.add(item.id)
      let entry = panelNodes.get(item.id)
      if (!entry) {
        entry = createPanelNode(item.id)
        panelNodes.set(item.id, entry)
      }
      renderPanel(entry, item)
      slots.push({ node: entry.root, on: true, item })
    })
    Array.from(panelNodes.keys()).forEach((id) => {
      if (!alive.has(id)) {
        const entry = panelNodes.get(id)
        ;[entry.textarea, entry.editInput].forEach(input => { richInputs.get(input)?.destroy(); richInputs.delete(input) })
        panelNodes.delete(id)
      }
    })
    const chrome = []
    const desktopComments = isDesktopComments()
    const desktopDocument = hasDesktopDocument()
    if ((state.remote && !desktopComments) || (desktopComments && state.sidebarOpen) || isReferenceDrawer() || state.viewerHost) {
      setText(sidebarTitle, state.title)
      setText(historyButton, state.composer?.history || '')
      historyButton.hidden = desktopComments || !state.sidebarOpen || !!state.viewerHost
      collapseButton.hidden = !state.sidebarOpen
      collapseButton.setAttribute('aria-label', state.viewerHost ? '关闭图片评论' : '折叠评论')
      setIcon(collapseButton.firstElementChild, desktopComments ? 'chevrons-right' : 'chevron-right', 16)
      chrome.push({ node: sidebarHead, on: true })
    }
    const nextComposer = state.composer || {}
    applyStyle(composer, state.viewerHost ? { position: 'relative', right: 'auto', bottom: 'auto', width: '100%', boxSizing: 'border-box', flexShrink: '0' }
      : desktopComments ? { marginTop: `${nextComposer.gap || 0}px` } : {})
    setText(composerQuote, nextComposer.quote || '')
    setText(composerAuthorName, nextComposer.author || '')
    setText(composerAvatar, commentAvatarText(nextComposer.author))
    composerAvatar.hidden = !desktopComments || !nextComposer.author
    updateRichInput(composerInput, nextComposer, 'selection')
    renderMentionPicker(composerMentionPicker, nextComposer.mentionPicker, composerInput, 'selection')
    composerMentionPicker.hidden = !(nextComposer.mentionPicker?.status || nextComposer.mentionPicker?.candidates?.length)
    selectionMentionRead.update(nextComposer.mentionRead, nextComposer.readonly)
    composerPrivate.checked = !!nextComposer.privateOn
    composerPrivateIndicator.hidden = !desktopComments || !composerPrivate.checked
    composerPrivate.disabled = !!nextComposer.readonly || (nextComposer.privateAvailable === false && !nextComposer.privateOn)
    composerPrivateLabel.lastChild.nodeValue = nextComposer.privateAvailable === false ? '私密评论（仅全文支持）' : '私密评论'
    composerPrivateLabel.hidden = desktopComments
    composerPrivateSwitch.disabled = composerPrivate.disabled
    composerPrivateSwitch.classList.toggle('is-on', composerPrivate.checked)
    composerPrivateSwitch.setAttribute('aria-checked', String(composerPrivate.checked))
    setText(composerPrivateHint, nextComposer.privateHint || '')
    setAttr(composerPrivateSwitch, 'aria-description', nextComposer.privateHint || null)
    mountNode(composerHead, composerMore, desktopComments)
    if (!nextComposer.open || !desktopComments) composerMore.open = false
    composerSend.disabled = !nextComposer.canSubmit || (!String(nextComposer.value || '').trim() && !nextComposer.hasImages)
    composerCancel.disabled = false
    composerImageButton.disabled = nextComposer.canUploadImage === false
    composerActions.hidden = desktopComments && !String(nextComposer.value || '').trim() && !nextComposer.draftImages?.length
    syncChildren(composerImageDrafts, imageDraftNodes('selection', nextComposer.draftImages))
    composerImageDrafts.hidden = !nextComposer.draftImages?.length
    chrome.push({ node: composer, on: !!nextComposer.open })
    const nextDocumentComposer = state.documentComposer || {}
    const inlineDocument = hasInlineDocument()
    const like = state.like || {}, snapshot = like.snapshot
    likeButton.disabled = !like.available || !!like.busy || (!snapshot && !like.pending)
    likeButton.setAttribute('aria-pressed', String(snapshot?.liked === true))
    const likeCelebration = like.celebrate === true ? snapshot?.revision ?? null : null
    if (likeCelebration !== celebratedLikeRevision) {
      celebratedLikeRevision = likeCelebration
      updateLikeMotion(likeCelebration !== null && inlineDocument && like.available && snapshot?.liked === true)
    }
    likeButton.setAttribute('aria-label', like.pending ? '查询点赞结果' : snapshot?.liked ? '取消文档点赞' : '点赞文档')
    likeButton.title = !like.available ? '未配置文档点赞服务' : like.error || ''
    const total = String(snapshot?.total ?? '0')
    setText(likeCaption, snapshot?.liked ? '你已赞' : '真诚点赞，手留余香')
    setText(likeCount, total); likeCount.hidden = total === '0' || (total === '1' && snapshot?.liked === true)
    setText(likeStatus, like.error || ''); likeStatus.hidden = !like.error
    const documentHasDraft = Boolean(String(nextDocumentComposer.value || '').trim()) || Boolean(nextDocumentComposer.replyTarget) || Boolean(nextDocumentComposer.draftImages?.length)
    setText(documentComposerTarget, nextDocumentComposer.replyTarget ? `回复：${nextDocumentComposer.replyTarget.displayName || nextDocumentComposer.replyTarget.principalId || ''}` : '')
    updateRichInput(documentComposerInput, nextDocumentComposer, 'document')
    documentComposerInput.title = nextDocumentComposer.reason || ''
    documentComposerInputWrap.classList.toggle('is-multiline', String(nextDocumentComposer.value || '').includes('\n'))
    documentMentionRead.update(nextDocumentComposer.mentionRead, nextDocumentComposer.readonly)
    documentComposerPrivate.checked = !!nextDocumentComposer.privateOn
    documentComposerPrivate.disabled = !!nextDocumentComposer.readonly
    documentComposerPrivateLabel.hidden = desktopDocument
    documentPrivateSwitch.disabled = !!nextDocumentComposer.readonly
    documentPrivateSwitch.setAttribute('aria-checked', String(!!nextDocumentComposer.privateOn))
    documentPrivateSwitch.classList.toggle('is-on', !!nextDocumentComposer.privateOn)
    if (!desktopDocument || !nextDocumentComposer.open) closeDocumentOptions()
    if (desktopDocument) documentComposerMore.setAttribute('aria-expanded', String(!documentPrivateDialog.hidden))
    setIcon(documentComposerImageButton.firstElementChild, desktopDocument ? 'document-comment-image' : 'rev-image', 20)
    setIcon(documentMoreIcon, desktopDocument ? 'menu-more' : 'more', desktopDocument ? 14 : 20)
    setAttr(documentComposerMore, 'aria-haspopup', desktopDocument ? 'dialog' : null)
    documentComposerImageButton.disabled = nextDocumentComposer.canUploadImage === false
    documentComposerSend.disabled = !nextDocumentComposer.canSubmit || (!String(nextDocumentComposer.value || '').trim() && !nextDocumentComposer.hasImages)
    const iconSend = inlineDocument && !desktopDocument
    const sendHost = iconSend ? documentComposerInputWrap : documentComposerActions
    if (documentComposerSend.parentNode !== sendHost) sendHost.appendChild(documentComposerSend)
    setAttr(documentComposerSend, 'aria-label', inlineDocument ? '发送全文评论' : null)
    if (iconSend) {
      if (!documentComposerSend.firstElementChild) replaceChildren(documentComposerSend, iconNode('comment-send', 24))
    } else setText(documentComposerSend, '发送')
    const documentPlaceholder = inlineDocument ? '输入评论' : '输入全文评论'
    documentComposerInput.setAttribute('data-placeholder', documentPlaceholder)
    documentComposerInput.placeholder = documentPlaceholder
    documentComposerCancel.disabled = false
    renderCommentSegments(documentComposerPreview, nextDocumentComposer.segments || [])
    renderMentionPicker(documentComposerMentionPicker, nextDocumentComposer.mentionPicker, documentComposerInput)
    documentComposerMentionPicker.hidden = !(nextDocumentComposer.mentionPicker?.status || nextDocumentComposer.mentionPicker?.candidates?.length)
    documentMentionSheet.hidden = !isDocumentMentionOpen()
    documentComposer.classList.toggle('is-mention-open', isInlineDocument() && !documentMentionSheet.hidden)
    setAttr(documentMentionSheet, 'role', isInlineDocument() && !documentMentionSheet.hidden ? 'dialog' : null)
    syncChildren(documentComposerImages, imageDraftNodes('document', nextDocumentComposer.draftImages))
    documentComposerTarget.hidden = desktopDocument || !nextDocumentComposer.replyTarget
    documentComposerPreview.hidden = true
    documentComposerTools.hidden = !documentHasDraft
    documentComposerImages.hidden = !nextDocumentComposer.draftImages?.length
    const inlineActionsOpened = !desktopDocument && inlineDocument && documentComposerMore.getAttribute('aria-expanded') === 'true'
    documentComposerActions.hidden = !documentHasDraft && !inlineActionsOpened
    chrome.push({ node: documentComposer, on: nextDocumentComposer.open === true && !desktopDocument })
    setText(emptyState, state.emptyText || '')
    chrome.push({ node: emptyState, on: !!state.emptyText && !nextComposer.open && !(state.items || []).length })
    const media = state.imageStatus || {}
    setText(imageStatusText, media.busy ? '正在处理图片…' : '图片上传结果尚未确认')
    queryImage.disabled = !media.canQuery
    syncChildren(imageStatus, [{ node: imageStatusText, on: true }, { node: cancelUpload, on: !!media.busy && !!media.canCancel }, { node: queryImage, on: !!media.pending }])
    const viewer = state.imageViewer
    if (viewer) { viewerImage.src = viewer.url; viewerImage.alt = viewer.fileName || ''; setText(viewerCaption, viewer.fileName) }
    else viewerImage.removeAttribute('src')
    const picker = state.reactionPicker || {}
    if (!picker.open) reactionTip.hide()
    reactionPicker.classList.toggle('is-below', !!picker.position?.below)
    if (picker.position) applyStyle(reactionPicker, {
      position: 'fixed',
      left: `${picker.position.left}px`,
      top: `${picker.position.top}px`,
    })
    if (picker.open) renderReactionPicker(picker.catalog || null, picker.recent, picker.catalogFailed)
    queryTranslation.disabled = !state.translationRecovery?.canQuery
    let content = [...chrome, ...slots], documentContent = []
    if (inlineDocument) {
      slots.forEach(slot => { slot.node.inert = false; slot.node.removeAttribute('aria-hidden') })
      const documentSlots = slots.filter(slot => slot.item.documentOnly)
      if (!documentSlots.length && !desktopDocument) setText(emptyState, '暂无全文评论')
      if (documentComposerImageButton.parentNode !== documentComposerInputWrap) documentComposerInputWrap.append(documentComposerImageButton, documentComposerMore)
      documentComposerMore.hidden = !desktopDocument && documentHasDraft
      documentComposerSend.hidden = !documentHasDraft
      // 引用面板能力可用 && 可见才渲染，挂在点赞区（likeButton 所在容器）之前。
      const reference = state.reference || {}
      const referenceVisible = reference.available === true && reference.visible !== false
      const panel = referenceVisible ? ensureReferencePanel() : referencePanel
      if (panel) panel.setModalHost(referenceHost())
      documentContent = [...(panel ? [{ node: panel.node, on: referenceVisible }] : []), { node: documentLike, on: true },
        { node: documentHeading, on: !desktopDocument || state.documentCommentCount > 0 || documentSlots.length > 0 }, ...documentSlots,
        { node: loadDocumentComments, on: !documentSlots.length && state.documentCommentsDeferred === true },
        { node: emptyState, on: !desktopDocument && !documentSlots.length && !state.documentCommentsDeferred },
        { node: documentComposer, on: nextDocumentComposer.open === true }, { node: backToTop, on: !desktopDocument }]
    }
    if (desktopComments) {
      content = state.sidebarOpen ? [...chrome, ...slots.filter(slot => !slot.item.documentOnly)] : []
      documentFlow.classList.add('is-desktop-document')
      documentFlow.classList.remove('is-mobile')
      documentFlow.setAttribute('aria-label', '全文评论')
      documentFlow.classList.remove('is-remote')
      syncChildren(documentFlow, documentContent)
      mountNode(options.inlineHost, documentFlow, desktopDocument)
      if (desktopDocument && loadDocumentComments.isConnected) observeDocumentComments()
      else stopObservingDocumentComments()
    } else if (isInlineDocument()) {
      content = documentContent
      wasMobileOpen = false
    } else if (isReferenceDrawer()) {
      const cards = slots.filter(slot => !slot.item.documentOnly)
      documentFlow.classList.remove('is-desktop-document')
      documentFlow.classList.add('is-mobile')
      documentFlow.classList.toggle('is-remote', state.remote === true)
      syncChildren(documentFlow, documentContent)
      mountNode(options.inlineHost, documentFlow, state.documentInline === true)
      setText(sidebarTitle, state.title)
      collapseButton.hidden = false; collapseButton.setAttribute('aria-label', '折叠评论')
      historyButton.hidden = true
      content = [{ node: sidebarHead, on: true }, ...cards]
      cards.forEach(slot => { slot.node.inert = false; slot.node.removeAttribute('aria-hidden') })
      wasMobileOpen = false
    } else if (isMobile()) {
      documentComposerSend.hidden = false
      if (documentComposerImageButton.parentNode !== documentComposerTools) documentComposerTools.prepend(documentComposerImageButton)
      documentComposerMore.remove()
      const selection = state.mobileScope === 'selection' || !!nextComposer.open
      const cards = slots.filter(slot => !slot.item.documentOnly)
      mobileIds = cards.map(slot => slot.item.id)
      const requested = mobileIds.includes(state.activeThreadId) ? state.activeThreadId : mobileIds.includes(mobileActive) ? mobileActive : mobileIds[0] || ''
      const activeChanged = requested !== mobileActive
      mobileActive = requested
      const index = Math.max(0, mobileIds.indexOf(mobileActive))
      setText(mobileTitle, selection ? `评论${mobileIds.length ? ` ${index + 1}/${mobileIds.length}` : ''}` : '全文评论 · 扩展')
      mobilePrev.hidden = mobileNext.hidden = !selection || mobileIds.length < 2 || !!nextComposer.open
      mobilePrev.disabled = index === 0; mobileNext.disabled = index >= mobileIds.length - 1
      mobileSheet.setAttribute('aria-label', selection ? '选区评论' : '全文评论扩展')
      mobileSheet.classList.toggle('is-selection', selection)
      mobileSheet.classList.toggle('is-vertical-thread', nativeThreadOpen)
      mobileSheet.classList.toggle('is-document', !selection)
      if (!selection && !slots.some(slot => slot.item.documentOnly)) setText(emptyState, '暂无全文评论')
      cards.forEach((slot, cardIndex) => {
        slot.node.setAttribute('aria-label', `评论 ${cardIndex + 1}/${cards.length}`)
        slot.node.setAttribute('aria-hidden', String(selection && slot.item.id !== mobileActive))
        slot.node.inert = selection && slot.item.id !== mobileActive
      })
      syncChildren(mobileCarousel, nativeThreadOpen ? cards.filter(slot => slot.item.id === mobileActive) : cards)
      if (nativeThreadOpen && (activeChanged || !wasMobileOpen)) { const active = panelNodes.get(mobileActive); if (active) active.threadScroll.scrollTop = 0 }
      syncChildren(mobileDocumentList, [...slots.filter(slot => slot.item.documentOnly), { node: emptyState, on: !slots.some(slot => slot.item.documentOnly) }])
      syncChildren(mobileSheet, [{ node: mobileHead, on: true },
        { node: composer, on: selection && !!nextComposer.open },
        { node: mobileCarousel, on: selection && !nextComposer.open && cards.length > 0 },
        { node: emptyState, on: selection && !nextComposer.open && !cards.length },
        { node: mobileDocumentList, on: !selection },
        { node: documentComposer, on: !selection && nextDocumentComposer.open === true }])
      content = [{ node: mobileSheet, on: true }]
      if (selection && (activeChanged || !wasMobileOpen || mobileScope !== 'selection')) scrollMobile = index
      mobileScope = selection ? 'selection' : 'document'
      if (!wasMobileOpen) {
        focusMobile = !nextComposer.open
      }
      wasMobileOpen = true
    } else {
      documentComposerSend.hidden = false
      if (documentComposerImageButton.parentNode !== documentComposerTools) documentComposerTools.prepend(documentComposerImageButton)
      documentComposerMore.remove()
      slots.forEach(slot => { slot.node.inert = false; slot.node.removeAttribute('aria-hidden') })
      wasMobileOpen = false
    }
    historyLayer.render(state)
    syncChildren(el, [...content, { node: imageStatus, on: !!media.busy || !!media.pending },
      { node: translationRecovery, on: !!state.translationRecovery?.pending },
      { node: historyLayer.history, on: !!state.historyOpen },
      { node: imageBackdrop, on: !!viewer }, { node: reactionPicker, on: picker.open === true }])
    const target = state.linkTarget
    if (target && target !== locatedLinkTarget) {
      const card = target.history
        ? Array.from(historyLayer.history.querySelectorAll('[data-comment-thread]')).find(node => node.dataset.commentThread === target.id)
        : panelNodes.get(target.id)?.root
      if (card?.isConnected) {
        locatedLinkTarget = target
        card.scrollIntoView?.({ block: 'center' })
      }
    }
    // Measure soft wrapping only after the composer is attached in its current scope.
    const composerStyle = inlineDocument ? documentComposerInput.ownerDocument.defaultView?.getComputedStyle(documentComposerInput) : null
    const metric = (name, fallback) => { const value = parseFloat(composerStyle?.[name]); return Number.isFinite(value) ? value : fallback }
    const minimumHeight = metric('minHeight', 40)
    documentComposerInput.style.height = `${minimumHeight}px`
    if (documentHasDraft) {
      const lines = String(nextDocumentComposer.value || '').split('\n').length
      const lineHeight = metric('lineHeight', inlineDocument ? 24 : 22)
      const border = metric('borderTopWidth', 1) + metric('borderBottomWidth', 1)
      const inset = metric('paddingTop', 7) + metric('paddingBottom', 7) + border
      const contentHeight = inlineDocument ? Math.max(lines * lineHeight + inset, documentComposerInput.scrollHeight + border) : 40 + Math.max(0, lines - 1) * lineHeight
      documentComposerInput.style.height = `${Math.min(Math.max(minimumHeight, contentHeight), Math.max(minimumHeight, Math.round((documentComposerInput.ownerDocument.defaultView?.innerHeight || 800) * 0.4)))}px`
    }
    if (scrollMobile !== null && !nativeThreadOpen) mobileCarousel.scrollLeft = scrollMobile * mobileCarousel.clientWidth
    positionReplyMenus()
    if (focusMobile) mobileClose.focus({ preventScroll: true })
  }

  function update(patch) {
    if (destroyed) return
    imageObserver?.disconnect()
    const identityChanged = patch && Object.hasOwn(patch, 'identityGeneration') && patch.identityGeneration !== state.identityGeneration
    const activeElement = launcherButton.getRootNode().activeElement || el.ownerDocument.activeElement
    const sidebarWasOpen = state.sidebarOpen === true
    const composerWasMounted = composer.isConnected
    const previousThread = panelNodes.get(state.activeThreadId)
    const referenceExpired = state.reference?.current?.() === false
    Object.assign(state, patch || {})
    const referenceNowVisible = state.reference?.available === true && state.reference?.visible !== false
    if (!referenceNowVisible || referenceExpired || referenceProvider() !== activeReferenceProvider) {
      closeReferenceDialog(); closeReferenceGraph(); resetReferencePanel()
    }
    if (identityChanged || !hasInlineDocument() || !state.like?.available) updateLikeMotion()
    if (confirmationDialog) {
      const { threadId, replyId, intent } = confirmationDialog
      const thread = state.items?.find(item => item.id === threadId)
      if (identityChanged || !thread || (replyId && !thread.replies?.some(reply => reply.id === replyId && !reply.tombstone)) ||
        !intent.current() || (state.viewerHost && state.viewerCurrent?.() !== true)) closeCommentConfirmation()
    }
    if (identityChanged || (state.open === false && !hasDesktopDocument())) { cancelReplyMenuClose(); dismissedReplyHover = null }
    if (identityChanged) {
      celebratedLikeRevision = null
      closeReferenceDialog(); closeReferenceGraph(); resetReferencePanel()
      if (!Object.hasOwn(patch, 'reference')) state.reference = { available: false, visible: true }
      closeDocumentOptions()
      locatedLinkTarget = null
      documentCommentsRequested = false
      stopObservingDocumentComments()
      if (!Object.hasOwn(patch, 'message')) state.message = ''
      syncScrollLock(false)
      restoreMobileFocus = null
      richInputs.forEach(editor => editor.update({ value: '', readonly: true, scopeKey: `${state.identityGeneration}/cleared` }))
      panelNodes.forEach(entry => {
        const inputs = [entry.textarea, entry.editInput]
        inputs.forEach(input => { richInputs.get(input)?.destroy(); richInputs.delete(input) })
        replaceChildren(entry.root)
      })
      panelNodes.clear()
      replaceChildren(mobileCarousel); replaceChildren(mobileDocumentList); replaceChildren(mobileSheet); replaceChildren(documentFlow); replaceChildren(el)
      composerQuote.textContent = ''; replaceChildren(composerImageDrafts); replaceChildren(documentComposerImages); documentComposerPreview.textContent = ''; documentComposerTarget.textContent = ''
      viewerImage.removeAttribute('src'); viewerCaption.textContent = ''
      if (!patch.items) state.items = []
      if (!Object.hasOwn(patch, 'documentComposer')) state.documentComposer = { open: false }
      if (!Object.hasOwn(patch, 'launcher')) state.launcher = { visible: false }
    }
    const message = typeof state.message === 'string' ? state.message : ''
    launcher.style.top = `${Math.max(0, state.launcher?.top || 0)}px`
    launcher.style.right = `${Math.max(0, state.launcher?.right || 0)}px`
    launcherButton.setAttribute('aria-expanded', String(!!state.sidebarOpen))
    const launcherWasMounted = launcher.isConnected
    const commentRoot = options.inlineHost?.closest('.lark-doc') || host
    mountNode(commentRoot, launcher, (isMobile() || state.launcher?.desktop) && state.launcher?.visible === true && !state.sidebarOpen && !state.composer?.open)
    if (!launcherWasMounted && launcher.isConnected) call('onLauncherShown')
    documentHeading.style.scrollMarginTop = `${state.launcher?.top || 0}px`
    mountNode(commentRoot, documentJump, !!state.launcher?.available && hasDesktopDocument() && state.documentCommentCount > 0)
    setText(noticeText, message)
    const queryFocused = queryCommentOperation.getRootNode().activeElement === queryCommentOperation
    queryCommentOperation.disabled = state.commentQueryBusy === true
    mountNode(notice, queryCommentOperation, state.commentQueryAvailable === true)
    mountNode(state.historyOpen ? historyLayer.history : state.viewerHost || host, notice,
      Boolean(state.commentQueryAvailable || message))
    if (queryFocused && state.historyOpen && (queryCommentOperation.disabled || !state.commentQueryAvailable)) {
      historyLayer.history.focus({ preventScroll: true })
    }
    const desktopComments = isDesktopComments()
    el.classList.toggle('is-remote', state.remote === true && (!desktopComments || state.sidebarOpen))
    el.classList.toggle('is-desktop-sidebar', desktopComments && state.sidebarOpen)
    el.classList.toggle('is-mobile', isMobile())
    const inline = isInlineDocument()
    el.classList.toggle('is-inline-document', inline)
    const drawer = isReferenceDrawer()
    el.classList.toggle('is-reference-drawer', drawer)
    if (drawer) el.style.setProperty('--ld-comment-drawer-width', `${Math.round(Math.min(300, el.ownerDocument.defaultView.innerWidth * 0.75))}px`)
    if (!drawer && !hasDesktopDocument()) { mountNode(null, documentFlow, false); stopObservingDocumentComments() }
    setAttr(el, 'role', inline ? 'region' : drawer || (desktopComments && state.sidebarOpen) ? 'complementary' : null)
    setAttr(el, 'aria-label', inline ? '全文评论' : drawer || (desktopComments && state.sidebarOpen) ? state.title : null)
    const visible = inline || hasDesktopDocument() || (!!state.open && (!isMobile() || state.mobileOpen !== false))
    const restoreInline = inline && wasMobileOpen ? restoreMobileFocus : null
    if (visible && isMobile() && !inline && !wasMobileOpen) restoreMobileFocus = el.ownerDocument.activeElement
    const drawerHost = drawer && options.inlineHost?.closest('.lark-doc-main')
    const viewerBounds = state.viewerHost?.getBoundingClientRect()
    const viewerClose = state.viewerHost?.querySelector('[data-viewer-action="close"]')?.getBoundingClientRect()
    const viewerToolbar = state.viewerHost?.querySelector('.lark-doc-image-viewer-toolbar')?.getBoundingClientRect()
    // 查看器评论栏（295px 的 `lark-doc-image-viewer-comments`）由外面建好，面板只是它里面的一张卡；
    // 没有右栏时才退回「面板自己绝对定位成右栏」的老路子。
    const viewerSidebar = !!state.viewerHost && !state.viewerColumn
    applyStyle(el, viewerSidebar ? { position: 'absolute', left: 'auto', right: '0',
      top: `${viewerClose?.height ? Math.max(0, viewerClose.bottom - viewerBounds.top + 8) : 56}px`,
      bottom: `${viewerToolbar?.height ? Math.max(0, viewerBounds.bottom - viewerToolbar.top + 8) : 95}px`, width: `${Math.min(300, el.ownerDocument.defaultView.innerWidth * .75)}px`, maxWidth: '100%',
      display: 'flex', flexDirection: 'column', gap: '12px', padding: '16px', boxSizing: 'border-box', overflow: 'auto', overscrollBehavior: 'contain',
      background: 'var(--ld-comment-surface)', color: 'var(--ld-text)', pointerEvents: 'auto', zIndex: '1003' }
      : desktopComments && state.sidebarOpen && state.launcher ? {
        top: `${state.launcher.top || 0}px`, right: 'var(--ld-comment-rail-right, 0px)',
      } : {})
    const editorRoot = host.closest('.lark-doc')
    const desktopSidebarVisible = visible && desktopComments && state.sidebarOpen
    if (hoveredThread && (!desktopSidebarVisible || identityChanged || !feishuDesktop() ||
        !state.items?.some(item => item.id === hoveredThread))) setHover('')
    if (identityChanged || sidebarWasOpen !== state.sidebarOpen || !feishuDesktop()) {
      controlTip.hide(); sideTip.hide(); jumpTip.hide()
    } else {
      controlTip.refresh(); sideTip.refresh(); jumpTip.refresh()
    }
    const desktopLauncherVisible = desktopComments && launcher.isConnected
    setDesktopCommentRailOffset(editorRoot, (desktopSidebarVisible || desktopLauncherVisible) ? state.launcher?.railRight || 0 : null, desktopSidebarVisible)
    if (editorRoot && options.inlineHost) {
      editorRoot.toggleAttribute('data-mobile-comment-overlay', visible && isMobile() && !inline)
      const launcherBottom = isMobile() && launcher.isConnected ? `${Math.ceil(launcher.getBoundingClientRect().bottom) + 8}px` : ''
      if (editorRoot.style.getPropertyValue('--ld-mobile-comment-launcher-bottom') !== launcherBottom) {
        editorRoot.style.setProperty('--ld-mobile-comment-launcher-bottom', launcherBottom)
      }
    }
    mountNode(state.viewerColumn || state.viewerHost || (inline ? options.inlineHost : drawerHost || host), el, visible)
    if (drawerHost) el.style.minHeight = `${Math.max(drawerHost.clientHeight, options.inlineHost.scrollHeight)}px`
    else el.style.minHeight = ''
    // 普通页头或未接入评论时，引用仍由文档尾独立承载。
    if (referenceNowVisible && options.inlineHost && !hasInlineDocument() && (!isMobile() || !state.documentInline)) {
      mountNode(options.inlineHost, ensureReferencePanel().node, true)
    }
    if (!visible) {
      historyLayer.render({ historyOpen: false })
      closeCommentConfirmation()
      syncScrollLock(false)
      if (wasMobileOpen && restoreMobileFocus?.isConnected) restoreMobileFocus.focus({ preventScroll: true })
      wasMobileOpen = false
      return
    }
    render()
    jumpScrollRoot = documentJump.isConnected && documentHeading.isConnected ? verticalScrollRoot(documentHeading) : null
    syncDocumentJump()
    if (!identityChanged && desktopComments) {
      if (!composerWasMounted && composer.isConnected && !state.composer?.readonly) {
        richInputs.get(composerInput).focus()
      } else if (!sidebarWasOpen && state.sidebarOpen && activeElement === launcherButton && collapseButton.isConnected) {
        collapseButton.focus({ preventScroll: true })
      } else if (!sidebarWasOpen && state.sidebarOpen && state.activeThreadId && !state.composer?.open) {
        const current = panelNodes.get(state.activeThreadId)?.root
        if (activeElement?.classList.contains('lark-doc-comment-count')) {
          const target = current || collapseButton
          target.focus({ preventScroll: true })
        }
        current?.scrollIntoView?.({ block: 'nearest' })
      } else if (sidebarWasOpen && !state.sidebarOpen && activeElement === collapseButton && launcherButton.isConnected) {
        launcherButton.focus({ preventScroll: true })
      } else if (state.sidebarOpen && previousThread && previousThread.threadId !== state.activeThreadId &&
        previousThread.root.contains(activeElement) && (activeElement === previousThread.root || activeElement === previousThread.quote || activeElement.dataset?.commentNavigation)) {
        const current = panelNodes.get(state.activeThreadId)?.root
        if (current?.isConnected) {
          current.focus({ preventScroll: true })
          current.scrollIntoView?.({ block: 'nearest' })
        }
      }
    }
    for (const root of [el, documentFlow]) {
      if (!root.isConnected) continue
      for (const node of root.querySelectorAll('[data-comment-image-key]')) {
        if (imageObserver) imageObserver.observe(node)
        else if (!node.closest('[hidden], [inert]')) call('onVisibleAttachment', node.dataset.commentImageKey)
      }
    }
    if (restoreInline?.isConnected && !state.imageViewer && !state.reactionPicker?.open) restoreInline.focus({ preventScroll: true })
  }

  return {
    el,
    update,
    destroy() {
      if (destroyed) return
      setHover(''); controlTip.destroy(); sideTip.destroy(); jumpTip.destroy()
      destroyed = true; reactionTip.destroy(); imageObserver?.disconnect(); stopObservingDocumentComments(); closeCommentConfirmation(); historyLayer.destroy()
      closeReferenceDialog(); closeReferenceGraph(); resetReferencePanel()
      destroyLikeMotion()
      const editorRoot = host.closest('.lark-doc')
      setDesktopCommentRailOffset(editorRoot, null)
      if (options.inlineHost) {
        editorRoot?.removeAttribute('data-mobile-comment-overlay')
        editorRoot?.style.removeProperty('--ld-mobile-comment-launcher-bottom')
      }
      for (const type of ['pointerdown', 'keydown', 'scroll']) ownerDocument.removeEventListener(type, dismissDesktopReplyMenu, true)
      if (commentShadow?.host) commentShadow.removeEventListener('scroll', dismissDesktopReplyMenu, true)
      for (const type of ['pointerdown', 'click']) {
        ownerDocument.removeEventListener(type, dismissDesktopSelection, true)
        if (commentShadow?.host) commentShadow.removeEventListener(type, dismissDesktopSelection, true)
      }
      menuViewport?.removeEventListener('resize', positionReplyMenus); menuViewport?.removeEventListener('scroll', positionReplyMenus)
      if (commentShadow?.host) commentShadow.removeEventListener('pointerdown', dismissComposerOutside, true)
      cancelReplyMenuClose(); dismissedReplyHover = null; syncScrollLock(false)
      ownerDocument.defaultView.cancelAnimationFrame(jumpFrame)
      ownerDocument.defaultView.cancelAnimationFrame(mentionFrame)
      launcher.remove(); documentJump.remove(); notice.remove(); documentFlow.remove(); window.removeEventListener('resize', resizeMobile); cancelAnimationFrame(scrollFrame)
      richInputs.forEach(input => input.destroy()); richInputs.clear(); el.remove()
    },
  }
}
