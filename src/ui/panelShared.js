/**
 * 面板积木的共用小工具（handler 取值、受控输入回写、按钮抢焦点）。
 *
 * 原本和三个面板挤在 `ui/panels.js` 里；拆开后两组面板都要用这几颗，单独成文件，
 * 免得拆出来的两份各存一份实现。
 */
import { isCommentReactionId, isCommentThumbsUp } from '../core/comments/reaction-ids'
import { iconNode } from './icon'

// 从授权飞书离线雪碧图原样裁出，常用反应首帧无需等待完整目录。
const documentThumb = 'data:image/png;base64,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'
const documentApplause = 'data:image/png;base64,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'

/** 统一取 handler：缺项静默（与 `dialogs.js` 同口径，漏接线不该炸在渲染里）。 */
function handlerCaller(handlers) {
  return (name, ...args) => {
    const fn = handlers[name]
    return typeof fn === 'function' ? fn(...args) : undefined
  }
}

/** `:value` —— 走 DOM property，且只在真的变了才写（否则光标被踢到末尾）。 */
function setInputValue(input, value) {
  if (!input) return
  const text = value === null || value === undefined ? '' : String(value)
  if (input.value !== text) input.value = text
}

/** `@mousedown.prevent` —— 点面板内的控件不许把焦点让给 body。 */
function onMouseDownPrevent(node, run) {
  node.addEventListener('mousedown', (event) => {
    event.preventDefault()
    run(event)
  })
}

/**
 * 评论表情图标 —— 目录里那张离线雪碧图的一格。
 *
 * 目录还没加载到（或 id 不在目录里）就退化成文字：chip 仍要读得出来，不能因为
 * 一张按需加载的图没到就炸掉整张卡。
 */
function reactionIcon(catalog, key, size, spriteImage, useDocumentSprite = false) {
  const item = catalog?.items?.find(entry => entry.id === key)
  const thumbsUp = !spriteImage && isCommentThumbsUp(key)
  const documentIcon = useDocumentSprite && (thumbsUp ? documentThumb : key === 'applaud_v2' && !item ? documentApplause : null)
  const localThumb = thumbsUp && !documentIcon
  const icon = localThumb ? iconNode('comment-thumbs-up', size, 'lark-doc-comment-reaction-icon') : document.createElement('span')
  icon.classList.add('lark-doc-comment-reaction-icon')
  icon.removeAttribute('aria-hidden')
  icon.setAttribute('role', 'img')
  icon.setAttribute('aria-label', thumbsUp ? '赞' : documentIcon ? '鼓掌' : item?.name || key)
  icon.style.height = `${size}px`
  if (localThumb) return icon
  if (documentIcon) {
    icon.style.width = `${size}px`
    icon.style.backgroundImage = `url("${documentIcon}")`
    icon.style.backgroundSize = 'contain'
    return icon
  }
  if (!item) {
    if (useDocumentSprite && isCommentReactionId(key)) icon.style.width = `${size}px`
    else icon.textContent = key
    return icon
  }
  const scale = size / item.height
  icon.style.width = `${item.width * scale}px`
  icon.style.backgroundImage = !item.image && spriteImage ? spriteImage : `url("${item.image || catalog.sprite}")`
  if (item.image) icon.style.backgroundSize = 'contain'
  else {
    icon.style.backgroundSize = item.size.split(' ').map(value => `${parseFloat(value) * scale}px`).join(' ')
    icon.style.backgroundPosition = item.pos.split(' ').map(value => `${parseFloat(value) * scale}px`).join(' ')
  }
  return icon
}

function commentAvatarText(name) {
  const value = String(name || '').trim()
  const characters = Array.from(value)
  return /^[\p{Script=Han}]+$/u.test(value) ? characters.slice(-2).join('') : characters[0]?.toLocaleUpperCase() || ''
}

export { handlerCaller, setInputValue, onMouseDownPrevent, reactionIcon, commentAvatarText }
