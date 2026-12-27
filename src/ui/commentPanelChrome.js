import { createCommentMentionReadOption } from './commentPanelParts'
/**
 * 评论面板的静态骨架 —— 容器壳体、移动端卡片、侧栏头、两个输入区、图片预览、表情选择器。
 *
 * 从 `ui/commentPanel.js` 原样搬出：节点创建顺序、类名、ARIA 与事件接线一行未改。
 * 只做「建一次」的部分；签名驱动的重建仍在 `commentPanel.js`（`render`）与
 * `commentPanelThread.js`（`renderPanel` / `buildReplies`）。
 */

import { iconNode } from './icon'
import { playDocumentLikeConfetti } from './documentLikeConfetti'
import { COMMENT_IMAGE_ACCEPT } from '../components/lark-doc/editor/commentImages'

export function createCommentChrome(ctx) {
  const {
    el, state, call, onAction, richInput, richInputs, bindSubmitShortcut, bindViewerEscape,
    isInlineDocument, hasInlineDocument, hasDesktopDocument, isDocumentMentionOpen, isReferenceDrawer,
    update, setNativeThreadOpen, isDestroyed,
  } = ctx

  const documentFlow = document.createElement('section')
  documentFlow.className = 'lark-doc-comment-layer is-mobile is-inline-document is-drawer-document'
  documentFlow.setAttribute('role', 'region'); documentFlow.setAttribute('aria-label', '全文评论')
  const launcher = document.createElement('div'); launcher.className = 'lark-doc-comment-launcher'
  const launcherButton = document.createElement('button'); launcherButton.type = 'button'
  launcherButton.setAttribute('aria-label', '展开评论'); launcherButton.setAttribute('aria-expanded', 'false')
  launcherButton.title = '展开评论'
  const launcherLabel = document.createElement('span')
  launcherLabel.className = 'lark-doc-comment-launcher-label'
  launcherLabel.textContent = '评论'
  launcherButton.append(launcherLabel, iconNode('comment-sidebar', 18), iconNode('comment-launcher', 18, 'lark-doc-comment-launcher-outline'))
  launcher.appendChild(launcherButton)
  launcherButton.addEventListener('mousedown', event => event.preventDefault())
  launcherButton.addEventListener('click', () => {
    if (!isDestroyed() && launcherButton.isConnected && state.launcher?.visible && !state.sidebarOpen && !state.composer?.open) call('onToggleSidebar')
  })
  const documentHeading = document.createElement('h2')
  const notice = document.createElement('div')
  notice.className = 'lark-doc-comment-media-status lark-doc-comment-notice'
  notice.setAttribute('role', 'alert')
  notice.setAttribute('aria-live', 'assertive')
  notice.setAttribute('aria-atomic', 'true')
  documentHeading.className = 'lark-doc-document-comment-heading'
  documentHeading.textContent = '全文评论'
  documentHeading.tabIndex = -1
  const mobileSheet = document.createElement('section')
  mobileSheet.className = 'lark-doc-comment-mobile-sheet'
  mobileSheet.setAttribute('role', 'dialog')
  mobileSheet.setAttribute('aria-modal', 'true')
  const mobileHead = document.createElement('header')
  mobileHead.className = 'lark-doc-comment-mobile-head'
  const mobileTitle = document.createElement('span')
  mobileTitle.setAttribute('aria-live', 'polite')
  const mobilePrev = document.createElement('button'), mobileNext = document.createElement('button'), mobileClose = document.createElement('button')
  ;[mobilePrev, mobileNext, mobileClose].forEach(button => { button.type = 'button' })
  mobilePrev.setAttribute('aria-label', '上一条评论'); mobilePrev.textContent = '‹'
  mobileNext.setAttribute('aria-label', '下一条评论'); mobileNext.textContent = '›'
  mobileClose.setAttribute('aria-label', '关闭评论'); mobileClose.textContent = '×'
  mobileHead.append(mobileTitle, mobilePrev, mobileNext, mobileClose)
  const mobileCarousel = document.createElement('div')
  mobileCarousel.className = 'lark-doc-comment-mobile-carousel'
  mobileCarousel.setAttribute('aria-label', '选区评论轮播')
  const mobileDocumentList = document.createElement('div')
  mobileDocumentList.className = 'lark-doc-comment-mobile-document-list'

  const sidebarHead = document.createElement('header')
  sidebarHead.className = 'lark-doc-comment-sidebar-head'
  const sidebarTitle = document.createElement('span')
  const historyButton = document.createElement('button')
  historyButton.type = 'button'
  historyButton.className = 'lark-doc-comment-sidebar-history'
  historyButton.addEventListener('click', () => call('onToggleHistory'))
  const collapseButton = document.createElement('button')
  collapseButton.type = 'button'
  collapseButton.className = 'lark-doc-comment-sidebar-collapse'
  collapseButton.setAttribute('aria-label', '收起评论侧栏')
  collapseButton.title = '收起评论'
  collapseButton.appendChild(iconNode('chevron-right', 16))
  collapseButton.addEventListener('click', () => call('onToggleSidebar'))
  const threadReader = document.createElement('button')
  threadReader.type = 'button'; threadReader.textContent = '逐条查看'; threadReader.setAttribute('aria-label', '逐条查看评论')
  threadReader.addEventListener('click', () => { if (!isDestroyed() && isReferenceDrawer()) { setNativeThreadOpen(true); update({}) } })
  sidebarHead.append(sidebarTitle, historyButton, threadReader, collapseButton)

  const emptyState = document.createElement('p')
  emptyState.className = 'lark-doc-comment-state'

  const documentLike = document.createElement('section')
  documentLike.className = 'lark-doc-document-like'
  const likeButton = document.createElement('button'); likeButton.type = 'button'
  const likeBurst = document.createElement('span'); likeBurst.className = 'lark-doc-document-like-burst'
  likeBurst.setAttribute('aria-hidden', 'true')
  for (let index = 0; index < 8; index++) {
    const particle = document.createElement('i')
    particle.style.setProperty('--particle-angle', `${index * 45}deg`)
    particle.style.setProperty('--particle-delay', `${index * 33.33}ms`)
    likeBurst.appendChild(particle)
  }
  likeButton.append(iconNode('document-like', 60), likeBurst)
  const likeDocument = likeButton.ownerDocument
  const likeView = likeDocument.defaultView
  const mobileLike = /mobile|android|iphone|ipad|phone|openharmony/i.test(likeView.navigator.userAgent)
  let likeHoverStarted, likeTouchStart, likeActivation, stopConfetti, likeUnlockTimer
  const unlockLike = () => {
    likeView.clearTimeout(likeUnlockTimer)
    likeUnlockTimer = undefined
    likeButton.classList.remove('is-celebrating')
  }
  const endLikeCelebration = event => {
    if (event.target === likeButton && event.animationName === 'ld-document-like-circle') unlockLike()
  }
  likeButton.addEventListener('animationend', endLikeCelebration)
  likeButton.addEventListener('animationcancel', endLikeCelebration)
  likeButton.addEventListener('pointerenter', () => { likeHoverStarted = likeView.performance.now() })
  likeButton.addEventListener('pointerleave', () => { likeHoverStarted = undefined })
  likeButton.addEventListener('pointerdown', event => {
    likeTouchStart = event.pointerType === 'touch' ? { x: event.clientX, y: event.clientY, time: likeView.performance.now() } : undefined
    likeButton.classList.toggle('is-like-touch-hover', !!likeTouchStart)
  })
  likeButton.addEventListener('pointerup', () => likeButton.classList.remove('is-like-touch-hover'))
  likeButton.addEventListener('pointercancel', () => {
    likeTouchStart = undefined
    likeButton.classList.remove('is-like-touch-hover')
  })
  const updateLikeMotion = (play = false) => {
    stopConfetti?.()
    stopConfetti = undefined
    unlockLike()
    likeButton.classList.remove('is-like-touch-hover')
    if (play && likeActivation && !likeDocument.hidden && !likeView.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      likeButton.classList.add('is-celebrating')
      // A host stylesheet can suppress the 1133ms CSS animation and its end event.
      likeUnlockTimer = likeView.setTimeout(unlockLike, 1200)
      stopConfetti = playDocumentLikeConfetti(likeButton, {
        ...likeActivation, delay: Math.max(0, 400 - (likeView.performance.now() - likeActivation.time)),
      })
    }
    likeActivation = undefined
  }
  const cancelHiddenLikeMotion = () => {
    if (likeDocument.hidden) {
      likeHoverStarted = undefined
      likeTouchStart = undefined
      updateLikeMotion()
    }
  }
  likeDocument.addEventListener('visibilitychange', cancelHiddenLikeMotion)
  const destroyLikeMotion = () => {
    likeDocument.removeEventListener('visibilitychange', cancelHiddenLikeMotion)
    updateLikeMotion()
  }
  onAction(likeButton, event => {
    event.stopPropagation()
    if (!el.isConnected || !hasInlineDocument() || likeButton.disabled || likeButton.classList.contains('is-celebrating')) return
    const time = likeView.performance.now()
    const liked = likeButton.getAttribute('aria-pressed') === 'true'
    const touch = event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents
    const start = likeTouchStart
    likeTouchStart = undefined
    if (touch && start && (Math.abs(event.clientX - start.x) > 5 || Math.abs(event.clientY - start.y) > 5 || (liked && time - start.time >= 300))) return
    updateLikeMotion()
    if (!liked) {
      const hoverStart = touch ? start?.time : likeHoverStarted
      likeActivation = {
        time, mobile: mobileLike || !!touch,
        hoverTime: event.detail && hoverStart !== undefined ? Math.max(0, time - hoverStart - 300) : 0,
      }
    }
    call('onDocumentLike')
  })
  const likeCaption = document.createElement('p'); likeCaption.textContent = '真诚点赞，手留余香'
  likeCaption.setAttribute('aria-live', 'polite')
  const likeCount = document.createElement('span'), likeStatus = document.createElement('span'); likeStatus.setAttribute('role', 'status')
  documentLike.append(likeButton, likeCount, likeCaption, likeStatus)

  const composer = document.createElement('section')
  composer.className = 'lark-doc-comment-composer is-selection'
  composer.setAttribute('role', 'dialog')
  composer.setAttribute('aria-label', '添加评论')
  const callComposer = (name, ...args) => {
    if (el.isConnected && state.open && state.composer?.open && composer.isConnected) return call(name, ...args)
  }
  const composerHead = document.createElement('div')
  composerHead.className = 'lark-doc-comment-head'
  const composerPrivateIndicator = iconNode('comment-private', 14, 'lark-doc-comment-private')
  composerPrivateIndicator.setAttribute('role', 'img')
  composerPrivateIndicator.setAttribute('aria-label', '私有评论')
  composerPrivateIndicator.hidden = true
  const composerQuote = document.createElement('span')
  composerQuote.className = 'lark-doc-comment-quote'
  const composerCancelEmpty = document.createElement('button')
  composerCancelEmpty.type = 'button'
  composerCancelEmpty.className = 'lark-doc-comment-cancel-empty'
  composerCancelEmpty.setAttribute('aria-label', '取消新评论')
  composerCancelEmpty.textContent = '×'
  composerCancelEmpty.addEventListener('click', () => callComposer('onComposerCancel'))
  composerHead.append(composerPrivateIndicator, composerQuote, composerCancelEmpty)
  const composerAuthor = document.createElement('div')
  composerAuthor.className = 'lark-doc-comment-composer-author'
  const composerAvatar = document.createElement('span')
  composerAvatar.className = 'lark-doc-comment-avatar has-initials'
  composerAvatar.setAttribute('aria-hidden', 'true')
  const composerAuthorName = document.createElement('span')
  composerAuthor.append(composerAvatar, composerAuthorName)
  const composerInput = richInput('lark-doc-comment-input-zone', '输入评论', '输入评论', (value, event) => callComposer('onComposerDraft', value, event))
  composerInput.addEventListener('comment-keydown', ({ detail: event }) => {
    if (!event.isComposing && call('onDocumentMentionKeydown', 'selection', event.key) === true) event.preventDefault()
  })
  const composerMentionPicker = document.createElement('div')
  composerMentionPicker.className = 'lark-doc-comment-mention-picker'
  composerMentionPicker.setAttribute('role', 'listbox')
  composerMentionPicker.setAttribute('aria-label', '提及候选人')
  composerMentionPicker.hidden = true
  const selectionMentionRead = createCommentMentionReadOption((key, checked) => callComposer('onCommentMentionReadChange', 'selection', key, checked))
  const composerInputRow = document.createElement('div')
  composerInputRow.className = 'lark-doc-comment-input'
  composerInputRow.appendChild(composerInput)
  const composerImageButton = document.createElement('button')
  composerImageButton.type = 'button'
  composerImageButton.className = 'lark-doc-comment-operation'
  composerImageButton.setAttribute('aria-label', '插入图片')
  composerImageButton.appendChild(iconNode('rev-image', 16))
  onAction(composerImageButton, () => callComposer('onChooseImage', 'selection'))
  const composerImageInput = document.createElement('input')
  composerImageInput.type = 'file'; composerImageInput.multiple = true
  composerImageInput.accept = COMMENT_IMAGE_ACCEPT
  composerImageInput.className = 'lark-doc-file-input'
  composerImageInput.hidden = true
  composerImageInput.dataset.commentImageScope = 'selection'
  composerImageInput.setAttribute('aria-label', '选择评论图片')
  composerImageInput.addEventListener('change', event => callComposer('onUploadImage', 'selection', event))
  composerInputRow.append(composerImageButton, composerImageInput)
  const composerImageDrafts = document.createElement('div')
  composerImageDrafts.className = 'lark-doc-comment-attachments'
  const composerField = document.createElement('div')
  composerField.className = 'lark-doc-comment-selection-field'
  composerField.append(composerInputRow, composerImageDrafts, selectionMentionRead.label)

  const composerActions = document.createElement('div')
  composerActions.className = 'lark-doc-comment-edit-actions'
  const composerPrivateLabel = document.createElement('label')
  const composerPrivate = document.createElement('input')
  composerPrivate.type = 'checkbox'
  composerPrivate.addEventListener('change', event => callComposer('onComposerPrivate', event.target.checked))
  composerPrivateLabel.append(composerPrivate, document.createTextNode('私密评论'))
  const composerMore = document.createElement('details')
  composerMore.className = 'lark-doc-comment-draft-more'
  const composerMoreTrigger = document.createElement('summary')
  composerMoreTrigger.setAttribute('aria-label', '评论设置')
  composerMoreTrigger.appendChild(iconNode('more', 16))
  const composerPrivateMenu = document.createElement('div')
  composerPrivateMenu.className = 'lark-doc-comment-draft-options'
  const composerPrivateRow = document.createElement('div')
  const composerPrivateIcon = iconNode('comment-private', 18)
  composerPrivateIcon.setAttribute('aria-hidden', 'true')
  const composerPrivateTitle = document.createElement('span')
  composerPrivateTitle.textContent = '私有评论'
  const composerPrivateSwitch = document.createElement('button')
  composerPrivateSwitch.type = 'button'
  composerPrivateSwitch.className = 'lark-doc-comment-switch'
  composerPrivateSwitch.setAttribute('role', 'switch')
  composerPrivateSwitch.setAttribute('aria-label', '私有评论')
  const switchHandle = document.createElement('span')
  switchHandle.className = 'lark-doc-comment-switch-handler'
  switchHandle.setAttribute('aria-hidden', 'true')
  composerPrivateSwitch.appendChild(switchHandle)
  onAction(composerPrivateSwitch, () => {
    if (composerMore.open) callComposer('onComposerPrivate', state.composer?.privateOn !== true)
  })
  const composerPrivateHint = document.createElement('p')
  composerPrivateRow.append(composerPrivateIcon, composerPrivateTitle, composerPrivateSwitch)
  composerPrivateMenu.append(composerPrivateRow, composerPrivateHint)
  composerMore.append(composerMoreTrigger, composerPrivateMenu)
  composerMoreTrigger.addEventListener('mousedown', event => event.preventDefault())
  composerMoreTrigger.addEventListener('click', event => {
    if (event.detail === 0 || event.pointerType === 'touch' || event.pointerType === 'pen') return
    event.preventDefault()
    composerMore.open = true
  })
  composerMore.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') composerMore.open = true
  })
  composerMore.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse' && !composerMore.contains(composerMore.getRootNode().activeElement)) composerMore.open = false
  })
  composerMore.addEventListener('focusout', event => {
    if (!composerMore.contains(event.relatedTarget) && !composerMore.matches(':hover')) composerMore.open = false
  })
  const composerCancel = document.createElement('button')
  composerCancel.type = 'button'
  composerCancel.className = 'lark-doc-comment-action is-outlined'
  composerCancel.textContent = '取消'
  composerCancel.addEventListener('click', () => callComposer('onComposerCancel'))
  const composerSend = document.createElement('button')
  composerSend.type = 'button'
  composerSend.className = 'lark-doc-comment-action is-filled'
  composerSend.textContent = '发送'
  composerSend.addEventListener('click', () => {
    if (state.composer?.canSubmit && !state.composer?.readonly) callComposer('onComposerSubmit')
  })
  bindSubmitShortcut(composerInput, composerSend)
  bindViewerEscape(composerInput)
  composerActions.append(composerPrivateLabel, composerCancel, composerSend)
  composer.append(composerHead, composerAuthor, composerField, composerMentionPicker, composerActions)

  const documentComposer = document.createElement('section')
  documentComposer.className = 'lark-doc-document-composer'
  documentComposer.setAttribute('aria-label', '发表全文评论')
  const callDocumentComposer = (name, ...args) => {
    if (el.isConnected && documentComposer.isConnected && state.documentComposer?.open) return call(name, ...args)
  }
  const documentComposerTarget = document.createElement('p')
  documentComposerTarget.className = 'lark-doc-comment-state'
  const documentComposerInputWrap = document.createElement('div')
  documentComposerInputWrap.className = 'lark-doc-document-comment-input lark-doc-comment-rich-input'
  const documentComposerInput = richInput('lark-doc-document-composer-input', '全文评论', '输入全文评论', (value, event) => callDocumentComposer('onDocumentComposerDraft', value, event))
  documentComposerInput.dataset.commentDraftEditor = 'true'
  documentComposerInput.setAttribute('aria-label', '全文评论')
  documentComposerInput.placeholder = '输入全文评论'
  documentComposerInput.addEventListener('comment-keydown', ({ detail: event }) => {
    if (event.isComposing) return
    if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)) return
    if (call('onDocumentMentionKeydown', 'document', event.key) === true) event.preventDefault()
  })
  documentComposerInputWrap.appendChild(documentComposerInput)
  const documentComposerPreview = document.createElement('div')
  documentComposerPreview.className = 'lark-doc-document-composer-rich-preview'
  const documentComposerMentionPicker = document.createElement('div')
  documentComposerMentionPicker.className = 'lark-doc-comment-mention-picker'
  documentComposerMentionPicker.setAttribute('role', 'listbox')
  documentComposerMentionPicker.setAttribute('aria-label', '全文评论提及候选人')
  const documentMentionSheet = document.createElement('section')
  documentMentionSheet.className = 'lark-doc-document-mention-sheet'
  documentMentionSheet.setAttribute('aria-label', '你可能想提及')
  const documentMentionHead = document.createElement('header')
  documentMentionHead.className = 'lark-doc-document-mention-head'
  const documentMentionCancel = document.createElement('button')
  documentMentionCancel.type = 'button'; documentMentionCancel.textContent = '取消'; documentMentionCancel.setAttribute('aria-label', '取消提及选择')
  const cancelDocumentMention = () => { call('onDocumentMentionKeydown', 'document', 'Escape'); richInputs.get(documentComposerInput)?.focus() }
  onAction(documentMentionCancel, cancelDocumentMention)
  const documentMentionTitle = document.createElement('span'); documentMentionTitle.textContent = '你可能想提及'
  documentMentionHead.append(documentMentionCancel, documentMentionTitle)
  documentMentionSheet.append(documentMentionHead, documentComposerMentionPicker)
  documentMentionSheet.addEventListener('keydown', event => {
    if (event.key === 'Tab' && isInlineDocument() && isDocumentMentionOpen()) {
      const controls = [documentMentionCancel, ...documentComposerMentionPicker.querySelectorAll('button:not(:disabled)')]
      const index = controls.indexOf(documentMentionSheet.ownerDocument.activeElement)
      if (event.shiftKey ? index <= 0 : index === controls.length - 1) {
        event.preventDefault(); event.stopPropagation(); controls[event.shiftKey ? controls.length - 1 : 0].focus()
      }
    }
    if (event.key === 'Escape' && !event.defaultPrevented && isDocumentMentionOpen()) {
      event.preventDefault(); event.stopPropagation(); cancelDocumentMention()
    }
  })
  const documentComposerTools = document.createElement('div')
  documentComposerTools.className = 'lark-doc-document-comment-tools'
  const documentComposerImageButton = document.createElement('button')
  documentComposerImageButton.type = 'button'; documentComposerImageButton.className = 'lark-doc-comment-operation'; documentComposerImageButton.appendChild(iconNode('rev-image', 20)); documentComposerImageButton.setAttribute('aria-label', '全文评论插入图片')
  onAction(documentComposerImageButton, () => callDocumentComposer('onChooseImage', 'document'))
  const documentComposerImageInput = document.createElement('input')
  documentComposerImageInput.type = 'file'; documentComposerImageInput.multiple = true; documentComposerImageInput.accept = COMMENT_IMAGE_ACCEPT; documentComposerImageInput.className = 'lark-doc-file-input'; documentComposerImageInput.dataset.commentImageScope = 'document'; documentComposerImageInput.setAttribute('aria-label', '选择全文评论图片')
  documentComposerImageInput.addEventListener('change', event => callDocumentComposer('onUploadImage', 'document', event))
  documentComposerTools.append(documentComposerImageButton, documentComposerImageInput)
  const documentComposerMore = document.createElement('button'); documentComposerMore.type = 'button'
  documentComposerMore.className = 'lark-doc-document-comment-more'; documentComposerMore.setAttribute('aria-label', '更多全文评论操作'); documentComposerMore.setAttribute('aria-expanded', 'false')
  const documentMoreIcon = iconNode('more', 20)
  documentComposerMore.appendChild(documentMoreIcon)
  const documentPrivateDialog = document.createElement('div')
  documentPrivateDialog.className = 'lark-doc-comment-draft-options lark-doc-document-comment-options'
  documentPrivateDialog.setAttribute('role', 'dialog'); documentPrivateDialog.setAttribute('aria-label', '私有评论设置')
  documentPrivateDialog.hidden = true; documentPrivateDialog.tabIndex = -1
  const documentPrivateRow = document.createElement('div')
  const documentPrivateTitle = document.createElement('span'); documentPrivateTitle.textContent = '私有评论'
  const documentPrivateSwitch = document.createElement('button'); documentPrivateSwitch.type = 'button'
  documentPrivateSwitch.className = 'lark-doc-comment-switch'; documentPrivateSwitch.setAttribute('role', 'switch'); documentPrivateSwitch.setAttribute('aria-label', '私有评论')
  const documentPrivateHandle = document.createElement('span'); documentPrivateHandle.className = 'lark-doc-comment-switch-handler'; documentPrivateHandle.setAttribute('aria-hidden', 'true')
  documentPrivateSwitch.appendChild(documentPrivateHandle)
  onAction(documentPrivateSwitch, () => callDocumentComposer('onDocumentComposerPrivate', state.documentComposer?.privateOn !== true))
  const documentPrivateHint = document.createElement('p'); documentPrivateHint.textContent = '开启后，仅提及的协作者、文档所有者、有文档管理权限的用户可见。'
  documentPrivateRow.append(documentPrivateTitle, documentPrivateSwitch); documentPrivateDialog.append(documentPrivateRow, documentPrivateHint)
  const closeDocumentOptions = (restoreFocus = false) => {
    if (documentPrivateDialog.hidden) return
    documentPrivateDialog.hidden = true
    documentComposerMore.setAttribute('aria-expanded', 'false')
    if (restoreFocus) documentComposerMore.focus({ preventScroll: true })
  }
  onAction(documentComposerMore, () => {
    if (!el.isConnected || !hasInlineDocument()) return
    if (hasDesktopDocument()) {
      if (!documentPrivateDialog.hidden) { closeDocumentOptions(true); return }
      documentPrivateDialog.hidden = false
      documentComposerMore.setAttribute('aria-expanded', 'true')
      ;(documentPrivateSwitch.disabled ? documentPrivateDialog : documentPrivateSwitch).focus({ preventScroll: true })
      return
    }
    const open = documentComposerMore.getAttribute('aria-expanded') !== 'true'
    documentComposerMore.setAttribute('aria-expanded', String(open)); documentComposerActions.hidden = !open
  })
  documentComposer.addEventListener('keydown', event => {
    if (documentPrivateDialog.hidden || event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return
    event.preventDefault(); event.stopPropagation(); closeDocumentOptions(true)
  }, true)
  documentComposer.addEventListener('focusout', event => {
    if (!documentPrivateDialog.contains(event.relatedTarget) && event.relatedTarget !== documentComposerMore) closeDocumentOptions()
  })
  const backToTop = document.createElement('button'); backToTop.type = 'button'
  backToTop.className = 'lark-doc-comment-back-top'; backToTop.setAttribute('aria-label', '返回顶部'); backToTop.title = '返回顶部'
  backToTop.appendChild(iconNode('move-up', 22)); onAction(backToTop, () => { if (el.isConnected && hasInlineDocument()) call('onBackToTop') })
  const documentMentionRead = createCommentMentionReadOption((key, checked) => callDocumentComposer('onCommentMentionReadChange', 'document', key, checked))
  const documentComposerImages = document.createElement('div')
  documentComposerImages.className = 'lark-doc-comment-attachments'
  const documentComposerActions = document.createElement('div')
  documentComposerActions.className = 'lark-doc-document-composer-actions'
  const documentComposerPrivateLabel = document.createElement('label')
  const documentComposerPrivate = document.createElement('input')
  documentComposerPrivate.type = 'checkbox'; documentComposerPrivate.addEventListener('change', event => callDocumentComposer('onDocumentComposerPrivate', event.target.checked))
  documentComposerPrivateLabel.append(documentComposerPrivate, document.createTextNode('私密评论'))
  const documentComposerCancel = document.createElement('button')
  documentComposerCancel.type = 'button'; documentComposerCancel.textContent = '取消'; onAction(documentComposerCancel, () => callDocumentComposer('onDocumentComposerCancel'))
  const documentComposerSend = document.createElement('button')
  documentComposerSend.type = 'button'; documentComposerSend.textContent = '发送'; onAction(documentComposerSend, () => callDocumentComposer('onDocumentComposerSubmit'))
  bindSubmitShortcut(documentComposerInput, documentComposerSend)
  documentComposerActions.append(documentComposerPrivateLabel, documentComposerCancel, documentComposerSend)
  documentComposer.append(documentComposerTarget, documentComposerInputWrap, documentPrivateDialog, documentComposerPreview, documentMentionSheet, documentComposerTools, documentComposerImages, documentMentionRead.label, documentComposerActions)

  const imageStatus = document.createElement('div')
  imageStatus.className = 'lark-doc-comment-media-status'; imageStatus.setAttribute('role', 'status')
  const imageStatusText = document.createElement('span')
  const cancelUpload = document.createElement('button')
  cancelUpload.type = 'button'; cancelUpload.textContent = '取消上传'
  cancelUpload.setAttribute('aria-label', '取消评论图片上传')
  onAction(cancelUpload, () => call('onCancelImageUpload'))
  const queryImage = document.createElement('button')
  queryImage.type = 'button'; queryImage.textContent = '查询原图片操作'
  queryImage.setAttribute('aria-label', '查询原图片操作')
  onAction(queryImage, () => call('onQueryImage'))
  const translationRecovery = document.createElement('div')
  translationRecovery.className = 'lark-doc-comment-feedback'
  const queryTranslation = document.createElement('button')
  queryTranslation.type = 'button'; queryTranslation.textContent = '查询翻译结果'
  queryTranslation.setAttribute('aria-label', '查询翻译结果')
  onAction(queryTranslation, () => call('onQueryTranslation'))
  translationRecovery.append(document.createTextNode('翻译任务尚未确认。'), queryTranslation)
  const imageBackdrop = document.createElement('div')
  imageBackdrop.className = 'lark-doc-comment-image-backdrop'
  imageBackdrop.addEventListener('click', event => { if (event.target === imageBackdrop) call('onCloseImage', true) })
  const imageViewer = document.createElement('div')
  imageViewer.className = 'lark-doc-comment-image-viewer'
  imageViewer.setAttribute('role', 'dialog'); imageViewer.setAttribute('aria-modal', 'true')
  imageViewer.setAttribute('aria-label', '评论图片预览')
  const imageClose = document.createElement('button')
  imageClose.type = 'button'; imageClose.textContent = '×'; imageClose.setAttribute('aria-label', '关闭图片预览')
  onAction(imageClose, () => call('onCloseImage', true))
  imageViewer.addEventListener('keydown', event => {
    if (event.key === 'Tab') { event.preventDefault(); imageClose.focus() }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); call('onCloseImage', true) }
  })
  const viewerImage = document.createElement('img'), viewerCaption = document.createElement('p')
  imageViewer.append(imageClose, viewerImage, viewerCaption); imageBackdrop.append(imageViewer)

  // 表情选择器：一张 346×342 的固定板子 —— 上段 276px 可滚的九列网格，下段最近使用。
  // 根节点吃掉 mousedown 的默认行为，别让点表情把焦点从面板里挪走。
  const reactionPicker = document.createElement('div')
  reactionPicker.className = 'lark-doc-comment-reaction-picker'
  reactionPicker.setAttribute('role', 'menu')
  reactionPicker.setAttribute('aria-label', '评论表情回复')
  reactionPicker.addEventListener('mousedown', event => event.preventDefault())
  const reactionScroll = document.createElement('div')
  reactionScroll.className = 'lark-doc-comment-reaction-scroll'
  const reactionTitle = document.createElement('div')
  reactionTitle.className = 'lark-doc-comment-reaction-title'
  reactionTitle.textContent = '默认表情'
  const reactionGrid = document.createElement('div')
  reactionGrid.className = 'lark-doc-comment-reaction-grid'
  const reactionStatus = document.createElement('div')
  reactionStatus.className = 'lark-doc-comment-reaction-title'
  reactionStatus.setAttribute('role', 'status')
  reactionScroll.append(reactionTitle, reactionGrid, reactionStatus)
  const reactionRecentTitle = document.createElement('div')
  reactionRecentTitle.className = 'lark-doc-comment-reaction-title'
  reactionRecentTitle.textContent = '最近使用'
  const reactionRecent = document.createElement('div')
  reactionRecent.className = 'lark-doc-comment-reaction-recent'
  reactionPicker.append(reactionScroll, reactionRecentTitle, reactionRecent)


  return {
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
    composerCancelEmpty,
    composerAuthor,
    composerAvatar,
    composerAuthorName,
    composerInput,
    composerInputRow,
    composerImageButton,
    composerImageInput,
    composerImageDrafts, composerMentionPicker, selectionMentionRead,
    composerActions,
    composerPrivateLabel,
    composerPrivate,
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
    documentMentionSheet,
    documentMentionHead,
    documentMentionCancel,
    documentMentionTitle,
    documentComposerTools,
    documentComposerImageButton,
    documentComposerImageInput,
    documentComposerMore,
    documentMoreIcon,
    documentPrivateDialog,
    documentPrivateSwitch,
    closeDocumentOptions,
    backToTop,
    documentComposerImages, documentMentionRead,
    documentComposerActions,
    documentComposerPrivateLabel,
    documentComposerPrivate,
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
    imageClose,
    viewerImage,
    reactionPicker,
    reactionScroll,
    reactionGrid,
    reactionStatus,
    reactionRecent,
    mobileNext,
    mobileClose,
    likeStatus,
    viewerCaption,
  }
}
