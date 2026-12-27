/**
 * 评论线程卡片 —— 一张卡的建节点（`createPanelNode`）、控件条重建（`ensureControls`）、
 * 回复流重建（`buildReplies`）与签名驱动的整体刷新（`renderPanel`）。
 *
 * 从 `ui/commentPanel.js` 原样搬出，DOM 结构与断言口径一行未改。跨模块的可变状态
 * （悬停菜单计时器、删除确认、富文本输入注册表）全部留在 `commentPanel.js`，
 * 这里只通过 `ctx` 调用，不持有副本。
 */

import { applyStyle, setAttr, setText, syncChildren } from './dom'
import { COMMENT_IMAGE_ACCEPT } from '../components/lark-doc/editor/commentImages'
import { isCommentThumbsUp } from '../core/comments/reaction-ids'
import { iconNode } from './icon'
import { placeMenu } from './menuLayout'
import { setInputValue, reactionIcon, onMouseDownPrevent, commentAvatarText } from './panelShared'
import { createCommentMentionReadOption, renderCommentSegments } from './commentPanelParts'
import { commentAttachmentNodes } from './commentAttachments'

const COMMENT_LANGUAGE_CHOICES = [
  ['zh-CN', '简体中文'], ['en', '英语'], ['ja', '日语'], ['th', '泰语'], ['hi', '印地语'],
  ['id', '印度尼西亚语'], ['zh-TW', '繁体中文'], ['fr', '法语'], ['es', '西班牙语'], ['pt', '葡萄牙语'],
  ['ko', '韩语'], ['vi', '越南语'], ['ru', '俄语'], ['de', '德语'], ['it', '意大利语'], ['ar', '阿拉伯语'],
  ['pl', '波兰语'], ['fil', '菲律宾语'], ['ms', '马来语'], ['tr', '土耳其语'], ['hu', '匈牙利语'],
  ['my', '缅甸语'], ['bn', '孟加拉语'], ['km', '高棉文'],
]

export function placeCommentLanguageMenu(menu) {
  const languages = menu.querySelector('.lark-doc-comment-language-list:not([hidden])')
  if (!languages?.isConnected) return
  placeMenu(languages, languages.previousElementSibling, 8, { side: 'left', gap: 0 })
}

export function createThreadCard(ctx) {
  const {
    state, call, onAction, richInput, updateRichInput, bindSubmitShortcut, bindViewerEscape,
    imageDraftNodes, renderMentionPicker, isReferenceDrawer, hasInlineDocument, isMobile, isDesktopComments,
    moveMobile, requestDeleteConfirmation, requestResolveConfirmation, cancelReplyMenuClose, hoverReply, enterReplyMenu,
    leaveReplyMenu, trackReplyHover, cancelReactionClose, scheduleReactionClose,
    isNativeThreadOpen,
  } = ctx

  function createPanelNode(id) {
    const root = document.createElement('div')
    root.className = 'lark-doc-comment-panel'
    root.dataset.commentThread = id
    root.setAttribute('role', 'dialog')

    const head = document.createElement('div')
    head.className = 'lark-doc-comment-head'
    const quote = document.createElement('span')
    quote.className = 'lark-doc-comment-quote'
    const privateIcon = iconNode('comment-private', 14, 'lark-doc-comment-private')
    privateIcon.setAttribute('role', 'img')
    privateIcon.setAttribute('aria-label', '私有评论')
    const controls = document.createElement('div')
    controls.className = 'lark-doc-comment-controls'
    const drawerActions = document.createElement('details'); drawerActions.className = 'lark-doc-comment-drawer-actions'
    const drawerSummary = document.createElement('summary'); drawerSummary.setAttribute('aria-label', '评论操作'); drawerSummary.appendChild(iconNode('more', 18))
    // A focus-driven render during the compatibility press can retarget the touch click.
    drawerSummary.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation() })
    drawerActions.appendChild(drawerSummary)
    head.appendChild(quote)
    head.appendChild(controls)

    const replies = document.createElement('div')
    replies.className = 'lark-doc-comment-replies'
    const threadScroll = document.createElement('div'); threadScroll.className = 'lark-doc-comment-thread-scroll'
    let edgeGesture = null
    threadScroll.addEventListener('touchstart', event => {
      if (!isNativeThreadOpen() || event.touches.length !== 1) { edgeGesture = null; return }
      const touch = event.touches[0]
      edgeGesture = { x: touch.clientX, y: touch.clientY, top: threadScroll.scrollTop <= 1,
        bottom: threadScroll.scrollTop + threadScroll.clientHeight >= threadScroll.scrollHeight - 1 }
    }, { passive: true })
    threadScroll.addEventListener('touchcancel', () => { edgeGesture = null })
    threadScroll.addEventListener('touchend', event => {
      const start = edgeGesture; edgeGesture = null
      if (!start || !isNativeThreadOpen() || !threadScroll.isConnected) return
      const touch = event.changedTouches[0]; if (!touch) return
      const dy = touch.clientY - start.y, dx = touch.clientX - start.x
      if (Math.abs(dy) < 65 || Math.abs(dy) <= Math.abs(dx) * 1.3) return
      if (dy < 0 && start.bottom) moveMobile(1)
      else if (dy > 0 && start.top) moveMobile(-1)
    }, { passive: true })

    const textareaWrap = document.createElement('div')
    textareaWrap.className = 'lark-doc-comment-textarea'
    const mentionRead = createCommentMentionReadOption((key, checked) => call('onCommentMentionReadChange', `reply/${id}`, key, checked))
    const replyField = document.createElement('div')
    replyField.className = 'lark-doc-comment-reply-field'
    const inputRow = document.createElement('div')
    inputRow.className = 'lark-doc-comment-input'
    const textarea = richInput('lark-doc-comment-input-zone', '回复', '回复评论', (value, event) => call('onDraft', id, value, event))
    const replyPreview = document.createElement('button')
    replyPreview.type = 'button'
    replyPreview.className = 'lark-doc-comment-reply-placeholder'
    replyPreview.textContent = '回复…'
    replyPreview.setAttribute('aria-label', '回复此评论')
    const focusReply = () => {
      const focusRoot = root.getRootNode(), previousFocus = focusRoot.activeElement
      const focus = () => {
        const focused = focusRoot.activeElement
        if (textarea.isConnected && root.classList.contains('is-active') && !textarea.readOnly && textarea.getAttribute('aria-readonly') !== 'true' &&
          (!focused || focused === previousFocus || focused === root.ownerDocument.body)) textarea.focus({ preventScroll: true })
      }
      if (root.classList.contains('is-active')) focus()
      else root.ownerDocument.defaultView.requestAnimationFrame(focus)
    }
    const openReply = () => {
      focusReply()
      if (!root.classList.contains('is-active')) call('onActivate', id)
    }
    onAction(replyPreview, openReply)
    const interactiveTarget = 'a, button, input, textarea, [role="button"], [contenteditable]'
    const isDesktopReplyBody = target => isDesktopComments() && !root.classList.contains('is-document') &&
      target.closest?.('.lark-doc-comment-body') && !target.closest?.(interactiveTarget)
    root.addEventListener('contextmenu', event => {
      if (event.defaultPrevented || !isDesktopReplyBody(event.target) ||
        root.ownerDocument.getSelection()?.isCollapsed === false) return
      event.preventDefault()
      call('onActivate', id)
    })
    root.addEventListener('mousedown', event => {
      // Activating early can replace the text node while Chrome is selecting it.
      if (!isReferenceDrawer() && !isDesktopReplyBody(event.target)) call('onActivate', id)
    })
    root.addEventListener('click', event => {
      if (!root.isConnected) return
      if (isReferenceDrawer()) call('onActivate', id)
      else if (isDesktopComments() && !root.classList.contains('is-document') &&
        !event.target.closest?.(interactiveTarget) &&
        root.ownerDocument.getSelection()?.isCollapsed !== false) {
        if (isDesktopReplyBody(event.target)) {
          if (!replyPreview.disabled && !root.querySelector('.lark-doc-comment-reply.is-editing')) focusReply()
          else root.focus({ preventScroll: true })
          call('onActivate', id)
        } else root.focus({ preventScroll: true })
      }
    })
    textarea.addEventListener('comment-keydown', ({ detail: event }) => {
      if (event.isComposing) return
      if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)) return
      if (call('onMentionKeydown', id, event.key) === true) event.preventDefault()
    })
    bindViewerEscape(textarea)
    const operation = document.createElement('button')
    operation.type = 'button'
    operation.className = 'lark-doc-comment-operation'
    operation.setAttribute('aria-label', '插入图片')
    operation.appendChild(iconNode('rev-image', 16))
    onAction(operation, () => call('onChooseImage', id))
    const imageInput = document.createElement('input')
    imageInput.type = 'file'
    imageInput.multiple = true
    imageInput.accept = COMMENT_IMAGE_ACCEPT
    imageInput.className = 'lark-doc-file-input'
    imageInput.dataset.commentImageScope = id
    imageInput.setAttribute('aria-label', '选择评论图片')
    imageInput.addEventListener('change', event => call('onUploadImage', id, event))
    inputRow.appendChild(textarea)
    inputRow.appendChild(operation)
    inputRow.appendChild(imageInput)

    const draftImages = document.createElement('div')
    draftImages.className = 'lark-doc-comment-attachments'
    const actions = document.createElement('div')
    actions.className = 'lark-doc-comment-actions'
    const cancelAction = document.createElement('button')
    cancelAction.type = 'button'
    cancelAction.className = 'lark-doc-comment-action is-outlined'
    cancelAction.textContent = '取消'
    onAction(cancelAction, () => {
      call('onClearDraft', id)
      if (isDesktopComments() && !root.classList.contains('is-document')) {
        call('onActivate', '')
        if (root.isConnected) root.focus({ preventScroll: true })
      }
    })
    const sendAction = document.createElement('button')
    sendAction.type = 'button'
    sendAction.className = 'lark-doc-comment-action is-filled'
    sendAction.textContent = '回复'
    onAction(sendAction, () => call('onSubmit', id))
    bindSubmitShortcut(textarea, sendAction)
    actions.appendChild(cancelAction)
    actions.appendChild(sendAction)

    textareaWrap.appendChild(inputRow)
    textareaWrap.appendChild(actions)
    const mentionPicker = document.createElement('div')
    mentionPicker.className = 'lark-doc-comment-mention-picker'
    mentionPicker.setAttribute('role', 'listbox')
    mentionPicker.setAttribute('aria-label', '提及候选人')
    textareaWrap.appendChild(mentionPicker)

    const edit = document.createElement('section')
    edit.className = 'lark-doc-comment-edit'
    edit.setAttribute('aria-label', '编辑评论')
    const editInput = richInput('lark-doc-comment-edit-input', '编辑评论', '', (value, event) => call('onEditDraft', id, edit.dataset.replyId || '', value, event))
    editInput.addEventListener('comment-keydown', ({ detail: event }) => {
      if (event.isComposing) return
      if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)) return
      if (call('onDocumentMentionKeydown', `edit/${id}/${edit.dataset.replyId || ''}`, event.key) === true) event.preventDefault()
    })
    bindViewerEscape(editInput)
    const editMentionPicker = document.createElement('div')
    editMentionPicker.className = 'lark-doc-comment-mention-picker'
    editMentionPicker.setAttribute('role', 'listbox')
    editMentionPicker.setAttribute('aria-label', '编辑评论提及候选人')
    const editMentionRead = createCommentMentionReadOption((key, checked) => call('onCommentMentionReadChange', edit.dataset.scope, key, checked))
    const editTools = document.createElement('div')
    editTools.className = 'lark-doc-comment-edit-tools'
    const editImageButton = document.createElement('button')
    editImageButton.type = 'button'; editImageButton.textContent = '图片'; editImageButton.setAttribute('aria-label', '编辑评论插入图片')
    onAction(editImageButton, () => call('onChooseImage', edit.dataset.scope || ''))
    const editImageInput = document.createElement('input')
    editImageInput.type = 'file'; editImageInput.multiple = true; editImageInput.accept = COMMENT_IMAGE_ACCEPT; editImageInput.className = 'lark-doc-file-input'
    editImageInput.addEventListener('change', event => call('onUploadImage', edit.dataset.scope || '', event))
    editTools.append(editImageButton, editImageInput)
    const editActions = document.createElement('div')
    const editDraftImages = document.createElement('div')
    editDraftImages.className = 'lark-doc-comment-attachments'
    editActions.className = 'lark-doc-comment-edit-actions'
    const editCancel = document.createElement('button')
    editCancel.type = 'button'; editCancel.textContent = '取消'; onAction(editCancel, () => call('onCancelEdit'))
    const editSave = document.createElement('button')
    editSave.type = 'button'; editSave.textContent = '确定'; onAction(editSave, () => call('onSaveEdit'))
    editActions.append(editCancel, editSave)
    edit.append(editInput, editMentionPicker, editTools, editActions)

    const translation = document.createElement('section')
    translation.className = 'lark-doc-comment-translation'
    translation.setAttribute('role', 'status')
    const translationHint = document.createElement('p')
    const translationMessage = document.createElement('p')
    const translationResult = document.createElement('p')
    translationResult.setAttribute('role', 'status'); translationResult.setAttribute('aria-live', 'polite')
    const translationLabel = document.createElement('label')
    translationLabel.textContent = '翻译成'
    const translationLanguages = [['zh-CN', '简体中文'], ['zh-TW', '繁體中文'], ['en', '英语'], ['ja', '日语'], ['ko', '韩语'], ['fr', '法语'], ['de', '德语'], ['es', '西班牙语']]
    const translationSelect = document.createElement('select')
    translationSelect.setAttribute('aria-label', '翻译语言')
    ;[...translationLanguages, ['custom', '其他语言…']].forEach(([value, label]) => {
      const option = document.createElement('option'); option.value = value; option.textContent = label; translationSelect.appendChild(option)
    })
    const translationInput = document.createElement('input')
    translationInput.setAttribute('aria-label', '其他翻译语言')
    translationInput.placeholder = '语言代码，例如 pt-BR'
    translationInput.hidden = true
    translationInput.addEventListener('input', event => call('onTranslationLanguage', event.target.value))
    translationSelect.addEventListener('change', event => {
      const custom = event.target.value === 'custom'
      translation.dataset.customLanguage = String(custom)
      translationInput.hidden = !custom
      if (custom) { translationInput.focus(); translationInput.select() }
      else call('onTranslationLanguage', event.target.value)
    })
    translationLabel.append(translationSelect, translationInput)
    const translationActions = document.createElement('div')
    translationActions.className = 'lark-doc-comment-translation-actions'
    const translationClose = document.createElement('button')
    translationClose.type = 'button'; translationClose.textContent = '关闭'; onAction(translationClose, () => call('onCloseTranslation'))
    const translationSubmit = document.createElement('button')
    translationSubmit.type = 'button'; translationSubmit.textContent = '翻译'; onAction(translationSubmit, () => call('onSubmitTranslation'))
    const translationQuery = document.createElement('button')
    translationQuery.type = 'button'; translationQuery.textContent = '查询翻译结果'; translationQuery.setAttribute('aria-label', '查询翻译结果')
    onAction(translationQuery, () => call('onQueryTranslation'))
    translationActions.append(translationClose, translationSubmit)
    translation.append(translationHint, translationLabel, translationMessage, translationResult, translationActions)

    const moreMenu = document.createElement('div')
    moreMenu.className = 'lark-doc-comment-more-menu'
    const moreRow = document.createElement('div')
    moreRow.className = 'lark-doc-comment-more-row'
    const moreIcon = document.createElement('span')
    moreIcon.className = 'lark-doc-comment-more-icon'
    moreIcon.setAttribute('aria-hidden', 'true')
    moreIcon.appendChild(iconNode('block-task', 20))
    const moreTitle = document.createElement('span')
    moreTitle.className = 'lark-doc-comment-more-title'
    const switchButton = document.createElement('button')
    switchButton.type = 'button'
    switchButton.className = 'lark-doc-comment-switch'
    switchButton.setAttribute('role', 'switch')
    const switchHandler = document.createElement('span')
    switchHandler.className = 'lark-doc-comment-switch-handler'
    switchHandler.setAttribute('aria-hidden', 'true')
    switchButton.appendChild(switchHandler)
    onAction(switchButton, () => call('onTogglePrivate', id))
    moreRow.appendChild(moreIcon)
    moreRow.appendChild(moreTitle)
    moreRow.appendChild(switchButton)
    const moreHint = document.createElement('p')
    moreHint.className = 'lark-doc-comment-more-hint'
    moreMenu.appendChild(moreRow)
    moreMenu.appendChild(moreHint)

    return {
      root,
      // 控件条只在签名变化时重建，所以回调里必须读实时 id，不能闭包 `id`。
      threadId: id,
      head,
      quote,
      privateIcon,
      controls,
      drawerActions,
      controlCells: [],
      controlSignature: null,
      replies,
      threadScroll,
      repliesSignature: null,
      textareaWrap,
      replyField,
      mentionRead,
      replyPreview,
      mentionPicker,
      edit,
      editInput,
      editMentionPicker,
      editMentionRead,
      editDraftImages,
      editTools,
      editActions,
      editImageButton,
      editImageInput,
      editCancel,
      editSave,
      translation,
      translationHint,
      translationLabel,
      translationSelect,
      translationLanguages,
      translationInput,
      translationMessage,
      translationResult,
      translationClose,
      translationSubmit,
      translationQuery,
      translationActions,
      inputRow,
      textarea,
      imageInput,
      draftImages,
      draftImagesSignature: null,
      actions,
      cancelAction,
      operation,
      sendAction,
      moreMenu,
      moreTitle,
      switchButton,
      moreHint,
    }
  }

  /** 控件条六格：分隔条走 `split` 分支，其余是带图标（或圆点）的按钮。 */
  function ensureControls(entry) {
    const signature = state.controls.map((control) => control.id).join(',')
    if (entry.controlSignature === signature) return
    entry.controlSignature = signature
    entry.controlCells = []
    entry.controls.textContent = ''
    state.controls.forEach((control) => {
      const cell = document.createElement('span')
      cell.className = 'lark-doc-comment-cell'
      if (control.split) {
        const split = document.createElement('span')
        split.className = 'lark-doc-comment-split'
        split.setAttribute('aria-hidden', 'true')
        cell.appendChild(split)
      } else {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'lark-doc-comment-btn'
        button.setAttribute('aria-label', control.label)
        if (control.id === 'go-next' || control.id === 'go-previous') button.dataset.commentNavigation = control.id
        if (control.hint) button.title = control.hint
        if (control.icon) button.appendChild(iconNode(control.icon, control.iconSize))
        else {
          const dots = document.createElement('span')
          dots.className = 'lark-doc-comment-dots'
          dots.setAttribute('aria-hidden', 'true')
          button.appendChild(dots)
        }
        onAction(button, () => {
          if (control.id === 'resolve' && state.confirmAnchoredResolution && isMobile()) requestResolveConfirmation(entry.threadId, button)
          else call('onControl', control.id, entry.threadId)
        })
        cell.appendChild(button)
      }
      entry.controls.appendChild(cell)
      entry.controlCells.push({ cell, control })
    })
  }

  function buildReplies(item) {
    const nodes = []
    const desktop = isDesktopComments() && !item.archived
    const rail = desktop && !item.documentOnly
    const documentBadges = item.documentOnly && !item.archived
    const controlId = control => control.id || ({ '添加表情回复': 'emoji', '引用回复': 'quote', '更多菜单': 'more' }[control.label] || '')
    ;(item.replies || []).forEach((reply) => {
      const rowControls = item.archived ? [] : reply.controls || state.replyControls
      const compactControls = !desktop && hasInlineDocument() && item.documentOnly === true && rowControls.some(control => controlId(control) === 'more')
      const root = document.createElement('div')
      root.className = 'lark-doc-comment-reply'
      root.dataset.commentReply = reply.id

      const main = document.createElement('div')
      main.className = 'lark-doc-comment-reply-main'
      const avatar = document.createElement('span')
      avatar.className = 'lark-doc-comment-avatar'
      avatar.setAttribute('aria-hidden', 'true')
      if ((desktop || isMobile() || item.archived) && reply.name) {
        avatar.textContent = commentAvatarText(reply.name)
        avatar.classList.add('has-initials')
      } else avatar.appendChild(iconNode('rev-avatar', 18))
      const right = document.createElement('div')
      right.className = 'lark-doc-comment-reply-right'
      const info = document.createElement('div')
      info.className = 'lark-doc-comment-info'
      const name = document.createElement('span')
      name.className = 'lark-doc-comment-name'
      name.textContent = reply.name == null ? '' : String(reply.name)
      const time = document.createElement('span')
      time.className = 'lark-doc-comment-time'
      time.textContent = reply.time == null ? '' : String(reply.time)
      info.appendChild(name)
      info.appendChild(time)
      const body = document.createElement('div')
      body.className = 'lark-doc-comment-body'
      // 译文只在「译文来源等于当前正文」时生效 —— 原文一改，展示立即回落。
      const translation = reply.translation?.source === reply.body ? reply.translation : null
      if (translation?.content) body.textContent = translation.content
      else if (Array.isArray(reply.richSegments)) renderCommentSegments(body, reply.richSegments, (reference, event) => call('onDocumentReference', item.id, reply.id, reference, event))
      else if (Array.isArray(reply.segments)) renderCommentSegments(body, reply.segments, (reference, event) => call('onDocumentReference', item.id, reply.id, reference, event))
      else body.textContent = reply.body == null ? '' : String(reply.body)
      if (reply.attachments?.length) {
        const attachments = document.createElement('div')
        attachments.className = 'lark-doc-comment-body-attachments'
        attachments.append(...commentAttachmentNodes(reply.attachments, false,
          (name, index) => call(name, item.id, reply.id, index)))
        body.classList.toggle('is-image-only', !reply.body)
        body.appendChild(attachments)
      }
      if (translation?.content && !reply.editing) {
        const original = document.createElement('button')
        original.type = 'button'
        original.setAttribute('aria-label', '查看原文')
        if (desktop && item.documentOnly) {
          original.className = 'lark-doc-document-comment-original'
          original.setAttribute('data-tooltip', '原文')
          original.appendChild(iconNode('document-comment-original', 16))
          onAction(original, () => call('onCancelTranslation', item.id, reply.id))
          body.appendChild(original)
        } else {
          const label = document.createElement('span')
          label.className = 'lark-doc-comment-translation-label'
          label.textContent = 'Translated by AI'
          original.className = 'lark-doc-comment-original'
          original.textContent = '查看原文'
          const originalText = document.createElement('span')
          originalText.className = 'lark-doc-comment-original-text'
          originalText.textContent = translation.source
          original.appendChild(originalText)
          onMouseDownPrevent(original, () => call('onCancelTranslation', item.id, reply.id))
          body.append(label, original)
        }
      }
      if (reply.edited) {
        const edited = document.createElement('span')
        edited.className = 'lark-doc-comment-edited'
        edited.textContent = desktop ? '（编辑过）' : '（已编辑）'
        ;(desktop ? info : body).appendChild(edited)
      }
      right.appendChild(info)
      right.appendChild(body)
      if (!reply.tombstone && Array.isArray(reply.reactions) && reply.reactions.length) {
        root.classList.add('has-reactions')
        const reactions = document.createElement('div')
        reactions.className = 'lark-doc-comment-reactions'
        reactions.setAttribute('aria-label', '表情回复')
        const ordered = documentBadges ? [...reply.reactions].sort((a, b) =>
          Number(isCommentThumbsUp(b.emoji)) - Number(isCommentThumbsUp(a.emoji))) : reply.reactions
        ordered.forEach(reaction => {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = `lark-doc-comment-reaction${reaction.reactedByMe === true ? ' is-mine' : ''}`
          const emoji = reaction.emoji == null ? '' : String(reaction.emoji)
          const names = reaction.people || ''
          button.setAttribute('aria-pressed', String(reaction.reactedByMe === true))
          button.setAttribute('aria-label', `${reaction.label || emoji}: ${names}`)
          if (!documentBadges) button.title = button.getAttribute('aria-label')
          button.disabled = item.archived || reaction.canReact === false
          button.appendChild(reactionIcon(state.reactionCatalog, emoji, 18, undefined, documentBadges))
          if (names && (rail || documentBadges)) {
            const people = document.createElement('span')
            people.className = 'lark-doc-comment-reaction-people'
            if (documentBadges) {
              const name = document.createElement('span')
              name.textContent = names
              people.appendChild(name)
            } else people.textContent = names
            button.appendChild(people)
          } else if (names) button.append(document.createTextNode(`｜${names}`))
          onAction(button, () => call('onReaction', item.id, reply.id, emoji, reaction.reactedByMe !== true))
          reactions.appendChild(button)
        })
        right.appendChild(reactions)
      }
      main.appendChild(avatar)
      main.appendChild(right)

      const replyControls = document.createElement('div')
      replyControls.className = 'lark-doc-comment-reply-controls'
      const disabledControl = control => control.disabled === true || (controlId(control) === 'emoji' && (reply.tombstone || reply.canReact === false)) || (['quote', 'document-reply'].includes(controlId(control)) && (reply.tombstone || reply.canReply === false))
      rowControls.forEach((control) => {
        const id = controlId(control)
        if (compactControls && id !== 'more') return
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'lark-doc-comment-icon-btn'
        button.dataset.commentReplyControl = id
        button.disabled = disabledControl(control)
        // The card root activates a thread on mousedown. Stop that gesture at
        // the reply control so a mobile tap cannot replace the button before
        // its click handler opens the picker/menu.
        button.addEventListener('mousedown', event => event.stopPropagation())
        button.setAttribute('aria-label', control.label)
        if (control.hint) button.title = control.hint
        if (id === 'quote' || id === 'document-reply') button.dataset.commentHint = '回复'
        if (id === 'resolve') button.dataset.commentHint = '解决并隐藏'
        if (control.icon) button.appendChild(iconNode(control.icon, control.iconSize))
        else {
          const dots = document.createElement('span')
          dots.className = 'lark-doc-comment-dots'
          dots.setAttribute('aria-hidden', 'true')
          button.appendChild(dots)
        }
        if (id === 'emoji') {
          // 悬停开表情板、按下就是快捷点赞 —— 与源站分工一致。
          const touchActivation = event => rail && (event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents === true ||
            button.ownerDocument.defaultView.matchMedia?.('(hover: none)').matches === true)
          const chooseFirst = () => !!button.closest('[data-theme-preset="feishu"]') && window.innerWidth > 760
          button.dataset.commentReactionTrigger = ''
          button.setAttribute('aria-haspopup', 'menu')
          button.addEventListener('mouseenter', (event) => {
            if (button.disabled || touchActivation(event)) return
            cancelReactionClose()
            call('onReplyControl', id, item.id, reply.id, event)
          })
          button.addEventListener('mouseleave', scheduleReactionClose)
          button.addEventListener('mousedown', event => { if (!button.disabled && !chooseFirst() && !touchActivation(event)) call('onQuickReaction', item.id, reply.id) })
          // 键盘与触屏没有可靠的 hover，直接打开表情盘。
          onAction(button, event => { if (chooseFirst() || event.detail === 0 || touchActivation(event)) call('onReplyControl', id, item.id, reply.id, event) })
        } else {
          onAction(button, event => {
            trackReplyHover(id, item.id, reply.id, button, event)
            call('onReplyControl', id, item.id, reply.id, event)
          })
        }
        if (id === 'more') {
          button.setAttribute('aria-haspopup', 'menu'); button.setAttribute('aria-expanded', String(!!reply.menuOpen))
          if (!reply.mobileMenu) {
            button.addEventListener('mouseenter', event => enterReplyMenu(button, item.id, reply.id, event))
            button.addEventListener('mouseleave', event => leaveReplyMenu(button, item.id, reply.id, event))
          }
        }
        replyControls.appendChild(button)
      })

      const menuBox = document.createElement('div')
      menuBox.className = 'lark-doc-comment-reply-menu'
      menuBox.setAttribute('role', 'menu')
      menuBox.setAttribute('aria-label', '评论更多菜单')
      menuBox.classList.toggle('is-mobile-menu', reply.mobileMenu === true)
      menuBox.classList.toggle('is-desktop-menu', desktop)
      if (!reply.mobileMenu) {
        menuBox.addEventListener('mouseenter', event => { if (hoverReply(menuBox, item.id, reply.id, event)) cancelReplyMenuClose() })
        menuBox.addEventListener('mouseleave', event => leaveReplyMenu(menuBox, item.id, reply.id, event))
      }
      const menuList = document.createElement('ul')
      menuList.className = 'lark-doc-comment-menu-list'
      menuBox.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229 && !event.defaultPrevented) {
          if (reply.mobileMenu && (!menuBox.isConnected || !reply.menuScope?.current())) return
          event.preventDefault(); event.stopPropagation()
          call('onCloseMenus', { threadId: item.id, replyId: reply.id, restoreFocus: !reply.mobileMenu || menuBox.contains(menuBox.ownerDocument.activeElement) })
        }
      })
      const replyMenus = item.archived ? [] : compactControls && !reply.mobileMenu ? [
        ...state.replyControls.filter(control => controlId(control) !== 'more' && !reply.tombstone).map(control => ({ ...control, replyControlId: controlId(control), visible: true, disabled: disabledControl(control) })),
        ...(reply.menus || []),
      ] : reply.menus || []
      menuBox.classList.toggle('is-mobile-document-menu', reply.mobileMenu === true && item.documentOnly === true && replyMenus.filter(menu => menu.visible).length === 9)
      replyMenus.forEach((menu) => {
        if (!menu.visible) return
        const li = document.createElement('li')
        li.className = 'lark-doc-comment-menu-item'
        if (menu.id === 'delete') li.classList.add('is-destructive')
        li.setAttribute('role', 'menuitem')
        const menuDisabled = menu.disabled === true
        li.setAttribute('aria-disabled', String(menuDisabled))
        const reason = menuDisabled && typeof menu.reason === 'string' ? menu.reason : ''
        setAttr(li, 'title', reason || null)
        setAttr(li, 'aria-description', reason || null)
        li.tabIndex = menuDisabled ? -1 : 0
        if (menu.languageMenu && !menuDisabled) {
          li.classList.add('lark-doc-comment-menu-translate')
          li.setAttribute('role', 'none')
          li.removeAttribute('tabindex')
          const row = document.createElement('div')
          const translate = document.createElement('button')
          translate.type = 'button'
          translate.setAttribute('role', 'menuitem')
          translate.textContent = menu.label
          const language = menu.translationDefault || 'en'
          translate.disabled = menu.translationLanguages?.includes(language) === false
          onAction(translate, () => call('onMenuItem', menu.id, item.id, reply.id, language))
          const toggle = document.createElement('button')
          toggle.type = 'button'
          toggle.setAttribute('aria-label', '选择评论翻译语言')
          toggle.setAttribute('aria-haspopup', 'menu')
          toggle.setAttribute('aria-expanded', 'false')
          toggle.dataset.commentLanguageToggle = ''
          toggle.append(iconNode(documentBadges ? 'document-comment-menu-chevron' : 'chevronDown', 12))
          const languages = document.createElement('div')
          languages.className = 'lark-doc-comment-language-list'
          languages.hidden = true
          languages.setAttribute('role', 'menu')
          languages.setAttribute('aria-label', '评论翻译语言')
          const feishu = ctx.isFeishu?.()
          const choices = feishu ? COMMENT_LANGUAGE_CHOICES.slice(0, 22) : COMMENT_LANGUAGE_CHOICES
          for (const [language, label] of choices) {
            const option = document.createElement('button')
            option.type = 'button'
            option.setAttribute('role', 'menuitem')
            option.textContent = label
            option.disabled = menu.translationLanguages?.includes(language) === false
            if (option.disabled) option.title = '当前翻译服务未启用此语言'
            onAction(option, () => call('onMenuItem', menu.id, item.id, reply.id, language))
            languages.append(option)
          }
          let languageTimer
          const setLanguagesOpen = (open, focus = false) => {
            clearTimeout(languageTimer)
            languages.hidden = !open
            toggle.setAttribute('aria-expanded', String(open))
            if (!open) return
            placeCommentLanguageMenu(menuBox)
            if (focus) languages.querySelector('button:not(:disabled)')?.focus()
          }
          onAction(toggle, () => setLanguagesOpen(languages.hidden, true))
          toggle.addEventListener('mouseenter', event => {
            if (hoverReply(toggle, item.id, reply.id, event)) setLanguagesOpen(true)
          })
          li.addEventListener('mouseenter', () => clearTimeout(languageTimer))
          li.addEventListener('mouseleave', () => {
            const close = () => {
              if (languages.isConnected && !languages.contains(languages.getRootNode().activeElement)) setLanguagesOpen(false)
            }
            if (feishu) languageTimer = setTimeout(close, 600)
            else close()
          })
          row.addEventListener('keydown', event => {
            if (event.key !== 'ArrowRight' || event.isComposing || event.keyCode === 229) return
            event.preventDefault()
            setLanguagesOpen(true, true)
          })
          languages.addEventListener('keydown', event => {
            if (event.isComposing || event.keyCode === 229) return
            if (event.key === 'ArrowLeft') {
              event.preventDefault()
              setLanguagesOpen(false); toggle.focus({ preventScroll: true })
            } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              const buttons = Array.from(languages.querySelectorAll('button:not(:disabled)'))
              if (!buttons.length) return
              event.preventDefault()
              const index = buttons.indexOf(languages.ownerDocument.activeElement)
              buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus()
            }
          })
          row.append(translate, toggle)
          li.append(row, languages)
          menuList.append(li)
          return
        }
        const activate = event => {
          if (menuDisabled || (reply.mobileMenu && !reply.menuScope?.current())) return
          if (reply.mobileMenu && menu.id === 'delete') requestDeleteConfirmation(item.id, reply.id, reply.menuScope)
          else if (reply.mobileMenu) call('onMobileMenuItem', menu.id, item.id, reply.id, reply.menuScope)
          else if (menu.replyControlId) call('onReplyControl', menu.replyControlId, item.id, reply.id, event)
          else call('onMenuItem', menu.id, item.id, reply.id)
        }
        onAction(li, activate)
        li.addEventListener('keydown', event => {
          if (menuDisabled) return
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(event) }
        })
        const menuLabel = document.createElement('span')
        menuLabel.className = 'lark-doc-comment-menu-label'
        menuLabel.textContent = menu.label == null ? '' : String(menu.label)
        if (reply.mobileMenu && menu.glyph) {
          const glyph = document.createElement('span'); glyph.className = 'lark-doc-icon'
          glyph.dataset.commentMenuGlyph = menu.id; glyph.setAttribute('aria-hidden', 'true'); glyph.textContent = menu.glyph
          Object.assign(glyph.style, { width: '20px', height: '20px', fontSize: '20px', lineHeight: '20px' })
          li.appendChild(glyph)
        } else if (reply.mobileMenu && menu.icon) li.appendChild(iconNode(menu.icon, 20))
        li.appendChild(menuLabel)
        if (menu.submenu) li.appendChild(iconNode('chevronDown', 12, 'lark-doc-comment-menu-arrow'))
        menuList.appendChild(li)
      })
      menuBox.appendChild(menuList)
      if (reply.mobileMenu && !reply.tombstone) {
        const quick = document.createElement('div'); quick.className = 'lark-doc-comment-quick-reactions'; quick.setAttribute('role', 'group'); quick.setAttribute('aria-label', '快捷表情回复')
        ;(reply.quickReactions || []).forEach(reaction => {
          const button = document.createElement('button'); button.type = 'button'; button.textContent = reaction.emoji
          button.dataset.commentQuickReaction = reaction.emoji; button.setAttribute('aria-label', reaction.label || reaction.emoji)
          button.setAttribute('aria-pressed', String(reaction.active === true)); button.disabled = reply.canReact === false
          if (button.disabled) button.title = reply.reactionDisabledReason || '当前无法添加表情回复'
          onAction(button, () => {
            if (!reply.menuScope?.current()) return
            call('onReaction', item.id, reply.id, reaction.emoji, reaction.active !== true); call('onCloseMenus')
          })
          quick.append(button)
        })
        const more = document.createElement('button'); more.type = 'button'; more.textContent = '＋'; more.setAttribute('aria-label', '更多表情回复'); more.disabled = reply.canReact === false
        if (more.disabled) more.title = reply.reactionDisabledReason || '当前无法添加表情回复'
        onAction(more, event => { if (reply.menuScope?.current()) call('onReplyControl', 'emoji', item.id, reply.id, event) })
        quick.append(more); menuBox.append(quick)
      }

      root.appendChild(main)
      const inlineControls = rail && ctx.isFeishu?.()
      if (inlineControls) info.appendChild(replyControls)
      root.appendChild(menuBox)
      syncChildren(root, [
        { node: main, on: true },
        { node: replyControls, on: !inlineControls && (!isReferenceDrawer() || state.activeThreadId === item.id) },
        { node: menuBox, on: !item.archived && !!reply.menuOpen && (!isReferenceDrawer() || state.activeThreadId === item.id) },
      ])
      if (reply.menuOpen && !reply.mobileMenu && !desktop) queueMicrotask(() => {
        if (!menuBox.isConnected) return
        const win = menuBox.ownerDocument.defaultView
        const viewport = win.visualViewport
        const bottom = (viewport?.offsetTop || 0) + (viewport?.height || win.innerHeight)
        if (menuBox.getBoundingClientRect().bottom <= bottom - 8) return
        const trigger = replyControls.querySelector('[data-comment-reply-control="more"]')
        if (!trigger?.isConnected) return
        Object.assign(menuBox.style, { position: 'fixed', overflowY: 'auto' })
        placeMenu(menuBox, trigger, 8, { align: 'end' })
      })
      nodes.push(root)
    })
    return nodes
  }

  function renderPanel(entry, item) {
    entry.threadId = item.id
    const rail = isDesktopComments() && !item.documentOnly
    const feishuRail = rail && ctx.isFeishu?.()
    entry.editSave.textContent = feishuRail ? '确认' : '确定'
    const active = state.activeThreadId === item.id
    setAttr(entry.root, 'aria-label', item.documentOnly && isDesktopComments() ? '全文评论' : state.title)
    entry.root.classList.toggle('is-document', item.documentOnly === true)
    setAttr(entry.root, 'tabindex', rail ? '-1' : null)
    const interactive = !isReferenceDrawer() || active
    entry.root.classList.toggle('is-active', active)
    entry.root.setAttribute('role', item.documentOnly || rail ? 'group' : 'dialog')
    // SFC 是数组形式（合并语义）；接线层已经把 `{left, top}` 与 `{height}` 合成一份。
    applyStyle(entry.root, isNativeThreadOpen() && !item.documentOnly ? { ...item.style, marginTop: '0px' } : item.style)
    setText(entry.quote, item.quote)
    if (rail && item.privateOn) {
      if (entry.privateIcon.parentNode !== entry.head) entry.quote.before(entry.privateIcon)
    } else entry.privateIcon.remove()
    setAttr(entry.quote, 'title', rail ? item.quote : null)
    setAttr(entry.quote, 'aria-current', rail && active ? 'true' : null)
    entry.quote.setAttribute('role', 'button'); entry.quote.tabIndex = 0
    entry.quote.onclick = () => { if (entry.quote.isConnected) call('onLocate', item.id) }
    entry.quote.onkeydown = event => {
      if (!event.isComposing && event.keyCode !== 229 && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault()
        entry.quote.click()
      }
    }

    ensureControls(entry)
    if (isReferenceDrawer()) {
      if (entry.controls.parentNode !== entry.drawerActions) entry.drawerActions.appendChild(entry.controls)
      if (entry.drawerActions.parentNode !== entry.head) entry.head.appendChild(entry.drawerActions)
      entry.drawerActions.hidden = !interactive
      if (!interactive) entry.drawerActions.open = false
    } else {
      if (entry.controls.parentNode !== entry.head) entry.head.appendChild(entry.controls)
      entry.drawerActions.remove()
    }
    const disabled = new Set(item.disabled || [])
    entry.controlCells.forEach(({ cell, control }) => {
      if (control.split) return
      const button = cell.children[0]
      if (!button) return
      button.classList.toggle('is-primary', control.tone === 'primary')
      button.classList.toggle('is-disabled', disabled.has(control.id))
      button.disabled = disabled.has(control.id)
      const label = control.id === 'go-previous' ? '上一条' : control.hint
      const hint = feishuRail && !button.disabled ? label : null
      setAttr(button, 'data-comment-hint', hint)
      if (button.dataset.commentNavigation) setAttr(button, 'title', hint)
      setAttr(button, 'aria-disabled', String(disabled.has(control.id)))
      setAttr(button, 'data-capability', control.id === 'resolve' ? 'canResolveComment' : 'canComment')
    })

    const editState = item.edit || null
    const repliesSignature = JSON.stringify([hasInlineDocument(), isDesktopComments(), item.documentOnly === true, interactive, state.replyControls, item.replies || []])
    if (repliesSignature !== entry.repliesSignature) {
      const focused = entry.replies.ownerDocument.activeElement
      const focusedControl = isDesktopComments() && entry.replies.contains(focused) &&
        focused.closest('.lark-doc-comment-reply-menu, [data-comment-reply-control="more"], .lark-doc-document-comment-original')
      const focusedReplyId = focusedControl ? focused.closest('[data-comment-reply]')?.dataset.commentReply : null
      entry.repliesSignature = repliesSignature
      const replies = buildReplies(item)
      const editing = interactive && editState?.replyId ? entry.edit.parentElement : null
      const editedIndex = editing && editing.dataset.commentReply === editState.replyId
        ? replies.findIndex(reply => reply.dataset.commentReply === editState.replyId) : -1
      if (editedIndex >= 0) {
        // Keep the editor and its reply attached while replacing the other controls.
        for (const child of [...editing.children]) {
          if (child !== entry.edit) child.remove()
        }
        editing.prepend(...replies[editedIndex].children)
        replies[editedIndex] = editing
        for (const reply of [...entry.replies.children]) {
          if (reply !== editing) reply.remove()
        }
      }
      syncChildren(entry.replies, replies.map(node => ({ node, on: true })))
      if (focusedReplyId) {
        const reply = replies.find(node => node.dataset.commentReply === focusedReplyId)
        const original = focused.classList.contains('lark-doc-document-comment-original')
          ? reply?.querySelector('.lark-doc-document-comment-original') : null
        const firstItem = reply?.querySelector('.lark-doc-comment-reply-menu [role="menuitem"]:not([aria-disabled="true"]):not(:disabled)')
        const trigger = reply?.querySelector('[data-comment-reply-control="more"]')
        ;(original || firstItem || trigger)?.focus({ preventScroll: true })
      }
    }

    const textareaState = item.textarea || {}
    applyStyle(entry.textareaWrap, { height: `${textareaState.height}px` })
    updateRichInput(entry.textarea, textareaState, `reply/${item.id}`)
    const placeholder = rail ? '回复' : '回复评论'
    setAttr(entry.textarea, 'data-placeholder', placeholder)
    if (entry.textarea.tagName === 'TEXTAREA') entry.textarea.placeholder = placeholder
    const sendDisabled = !item.allowedReply || item.draftReady === false || item.submitting === true
    setText(entry.sendAction, item.submitting ? '回复中…' : '回复')
    setAttr(entry.sendAction, 'aria-busy', item.submitting ? 'true' : null)
    entry.replyPreview.disabled = textareaState.readonly === true
    entry.sendAction.classList.toggle('is-disabled', sendDisabled)
    entry.sendAction.disabled = sendDisabled
    entry.cancelAction.disabled = !item.hasDraft
    entry.operation.disabled = item.canUploadImage === false
    const draftImagesSignature = JSON.stringify(item.draftImages || [])
    if (entry.draftImagesSignature !== draftImagesSignature) {
      entry.draftImagesSignature = draftImagesSignature
      syncChildren(entry.draftImages, imageDraftNodes(item.id, item.draftImages))
    }
    entry.mentionRead.update(textareaState.mentionRead, textareaState.readonly)
    if (rail) syncChildren(entry.replyField, [
      { node: entry.inputRow, on: true },
      { node: entry.draftImages, on: !!item.draftImages?.length },
      { node: entry.mentionRead.label, on: !!textareaState.mentionRead },
    ])
    syncChildren(entry.textareaWrap, [
      { node: rail ? entry.replyField : entry.inputRow, on: true },
      { node: entry.draftImages, on: !rail && !!item.draftImages?.length },
      { node: entry.mentionRead.label, on: !rail && !!textareaState.mentionRead },
      { node: entry.actions, on: !!item.hasDraft },
      { node: entry.mentionPicker, on: !!(item.mentionPicker?.status || item.mentionPicker?.candidates?.length) },
    ])
    renderMentionPicker(entry.mentionPicker, item.mentionPicker, entry.textarea, `reply/${item.id}`)

    if (!editState) updateRichInput(entry.editInput, { value: '' }, `closed-edit/${item.id}`)
    if (editState) {
      entry.edit.dataset.replyId = editState.replyId || ''
      entry.edit.dataset.scope = `edit/${item.id}/${editState.replyId || ''}`
      updateRichInput(entry.editInput, editState, `edit/${item.id}/${editState.replyId}`)
      entry.editMentionRead.update(editState.mentionRead, editState.readonly)
      entry.editImageButton.disabled = editState.canUploadImage === false
      entry.editImageInput.dataset.commentImageScope = entry.edit.dataset.scope
      entry.editCancel.disabled = false
      entry.editSave.disabled = !!editState.readonly || editState.attachmentsPending === true ||
        (!String(editState.value || '').trim() && !(editState.draftImages || []).length)
      renderMentionPicker(entry.editMentionPicker, editState.mentionPicker, entry.editInput, `edit/${item.id}/${editState.replyId}`)
      entry.editMentionPicker.hidden = editState.readonly === true || !(editState.mentionPicker?.status || editState.mentionPicker?.candidates?.length)
      syncChildren(entry.editDraftImages, imageDraftNodes(entry.edit.dataset.scope, editState.draftImages))
      syncChildren(entry.edit, [
        { node: entry.editInput, on: true },
        { node: entry.editMentionPicker, on: true },
        { node: entry.editTools, on: true },
        { node: entry.editDraftImages, on: !!editState.draftImages?.length },
        { node: entry.editMentionRead.label, on: !!editState.mentionRead },
        { node: entry.editActions, on: true },
      ])
    }

    const translationState = item.translation || null
    if (translationState) {
      setText(entry.translationHint, '翻译仅处理当前回复，译文不会覆盖原文。')
      const contextKey = `${translationState.replyId || ''}/${translationState.sourceRevision || ''}`
      if (entry.translation.dataset.context !== contextKey) { entry.translation.dataset.context = contextKey; delete entry.translation.dataset.customLanguage }
      const customLanguage = entry.translation.dataset.customLanguage === 'true' || !entry.translationLanguages.some(([value]) => value === translationState.language)
      setInputValue(entry.translationSelect, customLanguage ? 'custom' : translationState.language)
      entry.translationSelect.disabled = !!translationState.busy || !!translationState.pending
      entry.translationInput.hidden = !customLanguage
      setInputValue(entry.translationInput, translationState.language || '')
      entry.translationInput.readOnly = !!translationState.busy || !!translationState.pending
      if (translationState.fixedLanguage) entry.translationLabel.remove()
      else if (!entry.translationLabel.isConnected) entry.translationHint.after(entry.translationLabel)
      setText(entry.translationMessage, translationState.current === false ? '来源已失效或当前不可见，请重新选择回复。' : (translationState.message || ''))
      setText(entry.translationResult, translationState.translatedText || '')
      entry.translationSubmit.disabled = !!translationState.busy || !!translationState.pending || translationState.current === false
      entry.translationQuery.disabled = !!translationState.busy
      syncChildren(entry.translationActions, [{ node: entry.translationClose, on: true },
        { node: entry.translationSubmit, on: !translationState.pending },
        { node: entry.translationQuery, on: !!translationState.pending }])
    }

    setText(entry.moreTitle, state.moreTitle)
    setText(entry.moreHint, state.moreHint)
    entry.switchButton.classList.toggle('is-on', !!item.privateOn)
    entry.switchButton.disabled = item.privateEnabled === false
    setAttr(entry.switchButton, 'aria-checked', item.privateOn ? 'true' : 'false')

    const threadContent = [
      { node: entry.head, on: !item.documentOnly }, { node: entry.replies, on: true },
      { node: entry.edit, on: !!editState && interactive && !editState.replyId }, { node: entry.translation, on: !!translationState && interactive },
    ]
    if (isNativeThreadOpen() && !item.documentOnly) syncChildren(entry.threadScroll, threadContent)
    syncChildren(entry.root, [
      ...(isNativeThreadOpen() && !item.documentOnly ? [{ node: entry.threadScroll, on: true }] : threadContent),
      { node: entry.replyPreview, on: rail && !active },
      { node: entry.textareaWrap, on: !item.documentOnly && interactive && (!rail || active) },
      { node: entry.moreMenu, on: !!item.moreOpen && interactive },
    ])
    // 与源站一致：编辑态长在被编辑的那条回复里，且编辑时回复正文让位给输入框。
    const editReply = editState && interactive && editState.replyId
      ? [...entry.replies.children].find(reply => reply.dataset.commentReply === editState.replyId) : null
    entry.replies.querySelectorAll('.lark-doc-comment-reply.is-editing').forEach((node) => {
      if (node === editReply) return
      node.classList.remove('is-editing')
      const body = node.querySelector('.lark-doc-comment-body')
      if (body) body.hidden = false
    })
    if (editReply) {
      editReply.classList.add('is-editing')
      const body = editReply.querySelector('.lark-doc-comment-body')
      if (body) body.hidden = true
      if (entry.edit.parentNode !== editReply) editReply.appendChild(entry.edit)
    } else if (entry.edit.parentNode) entry.edit.remove()
  }


  return { createPanelNode, renderPanel, buildReplies }
}
