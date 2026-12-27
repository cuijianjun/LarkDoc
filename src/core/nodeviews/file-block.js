import { replaceChildren } from '../../utils/replaceChildren'
/**
 * 文件 / 视频块 NodeView —— 纯 DOM，core 零 UI 框架依赖（P2-04）。
 *
 * 规格来源 02 §19.5：
 *   - 块壳 534×453（默认栏）：`453 = preview 409 + footer 42 + 2(border)`，
 *     宽 `534 = preview 532 + 2`；容器 8px 圆角、iframe 只圆上方两角；
 *   - **三种形态同一个壳**：`video/*` → 播放器、`application/pdf` → iframe
 *     viewer、其余 → 卡片 + 下载。形态由 `mimeType` 决定，不新增节点类型；
 *   - **失败态照常落块**（与图片相反）：预览元素报错就换兜底文案 + 保留下载入口。
 *     文案按形态分两套（③-octies B 段实测视频那一套字不一样）；
 *   - **上传中态由外层覆盖层负责**（推翻 ③-quinquies 那条「飞书没有上传中态」的结论：
 *     那次采样停在 90 秒窗口，未命中不代表不存在）。占位节点无 `src`，本 NodeView 会走
 *     `is-fallback` 分支；`file-upload-tasks.js` 在 `dom` 上补 `.is-uploading` 并 append
 *     一块 `data-lark-doc-file-ui` 的覆盖层把它盖住，进度只改覆盖层里的 `width`。
 *     NodeView 自身**不碰进度**：`stopEvent` / `ignoreMutation` 已让外部子节点不进事务。
 *
 * 状态判据（③-ter）刻意**不从 DOM 类名反推**：`status` 只由预览元素自己的事件
 * （video 的 `error` / `loadeddata`）驱动，避免「成功/失败/上传中三态都挂同一个
 * loading 容器」那类误判。
 */
import { safeAttachmentId, safeUrl } from '../documentOperations'
import { syncAsyncBlockDomState } from '../blocks/shared'
import { FILE_KIND, fileFallbackText, fileFooterText, fileKindOf, isPreviewableKind, safeFileUrl } from '../media/file-block'
import { iconNode } from '../../ui/icon'
import { bindHoverTips } from '../../ui/hoverTips'
import { attachAtomDom } from './lazy-atom'

/** 标记「属于 NodeView 自己的交互元素」：事件停在这里，不进 ProseMirror。 */
const UI_ATTR = 'data-lark-doc-file-ui'

/**
 * 块外工具条图标：全部 24 栅格实心路径（飞书 `universe-icon` 是 24 viewBox、渲染 18px），
 * 形状取自 obs/b10-04-file-click.json 实测的 path 前缀 + 实拍图，跟飞书同一套视觉。
 */
const BLOCK_ICON = {
  // ↖↗ 对角双箭头（飞书 fullscreen）
  fullscreen: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M14.3 2.6a1 1 0 0 1 1-1h6.1a1 1 0 0 1 1 1v6.1a1 1 0 1 1-2 0V5.4l-5.3 5.3a1 1 0 0 1-1.4-1.4l5.3-5.3h-3.7a1 1 0 0 1-1-1Z"/><path d="M9.7 21.4a1 1 0 0 1-1 1H2.6a1 1 0 0 1-1-1v-6.1a1 1 0 1 1 2 0v3.3l5.3-5.3a1 1 0 0 1 1.4 1.4l-5.3 5.3h3.7a1 1 0 0 1 1 1Z"/></svg>',
  // 箭头入托盘（飞书 download：M20 18… 底槽 + 竖箭头）
  download: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20 18a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-2a1 1 0 1 1 2 0v1h14v-1a1 1 0 0 1 1-1Z"/><path d="M12 2a1 1 0 0 1 1 1v9.586l3.293-3.293a1 1 0 0 1 1.414 1.414l-5 5a1 1 0 0 1-1.414 0l-5-5a1 1 0 1 1 1.414-1.414L11 12.586V3a1 1 0 0 1 1-1Z"/></svg>',
  // 短横 + 长横（飞书 inline view 原始 path：y=11 一行）
  inlineView: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2 11a1 1 0 1 0 0 2h2a1 1 0 1 0 0-2H2Zm6 0a1 1 0 1 0 0 2h14a1 1 0 1 0 0-2H8Z"/></svg>',
  // 圆角卡片 + 内条（飞书 card view：M3 7.5h18c.552…）
  cardView: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 7.5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-9Zm2 1v7h14v-7H5Z"/><rect x="7" y="10.6" width="10" height="2.6" rx="1"/></svg>',
  // 显示器 + 底座横线（飞书 preview view：M3 5… + M4 19…）
  previewView: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5Zm2 0v9h14V5H5Z"/><path d="M4 19a1 1 0 0 1 1-1h14a1 1 0 1 1 0 2H5a1 1 0 0 1-1-1Z"/></svg>',
  // 双叠方块（飞书 copyAnchorLink）
  link: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 3.7h9.8a2 2 0 0 1 2 2v9.8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5.7a2 2 0 0 1 2-2Zm0 2v9.8h9.8V5.7H8Z"/><path d="M4.2 7.3a1 1 0 0 1 1 1v10.4h10.4a1 1 0 1 1 0 2H4.2a1 1 0 0 1-1-1V8.3a1 1 0 0 1 1-1Z"/></svg>',
  // 三条递减横线 + 右箭头（飞书 shareTextLink）
  share: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2.5 4.6h18.4a1 1 0 1 1 0 2H2.5a1 1 0 0 1 0-2Z"/><path d="M2.5 10.7h11.4a1 1 0 1 1 0 2H2.5a1 1 0 0 1 0-2Z"/><path d="M2.5 16.8h7.2a1 1 0 1 1 0 2H2.5a1 1 0 0 1 0-2Z"/><path d="M16.6 15.9l3.7 2.2a1 1 0 0 1 0 1.7l-3.7 2.2z"/></svg>',
  // 气泡 + 内横线（飞书 comment 的两条原始 path）
  comment: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2 5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v11.5a2 2 0 0 1-2 2h-3.812a.5.5 0 0 0-.33.124l-2.541 2.224a2 2 0 0 1-2.634 0l-2.542-2.224a.5.5 0 0 0-.329-.124H4a2 2 0 0 1-2-2V5Zm2 0v11.5h3.812a2.5 2.5 0 0 1 1.646.619L12 19.343l2.542-2.224a2.5 2.5 0 0 1 1.646-.619H20V5H4Z"/><path d="M7 11a1 1 0 0 1 1-1h8a1 1 0 1 1 0 2H8a1 1 0 0 1-1-1Z"/></svg>',
  // 垃圾桶：飞书这条工具条没有删除，这个按钮是本项目生命周期需要的，形状按同一套 24 栅格画。
  trash: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9.2 2.5a1 1 0 0 1 1-1h3.6a1 1 0 0 1 1 1V4h3.3a1 1 0 1 1 0 2h-1l-.85 13.1A1.9 1.9 0 0 1 14.36 21H9.64a1.9 1.9 0 0 1-1.89-1.9L6.9 6h-1a1 1 0 0 1 0-2h3.3V2.5Zm2 .5V4h1.6V3h-1.6ZM8.94 6l.83 12.9a.1.1 0 0 0 .1.1h4.26a.1.1 0 0 0 .1-.1L15.06 6H8.94Z"/></svg>',
}

/**
 * 视频播放器自绘图标：全部 currentColor，随控制条的浅色文字走；不写字面色。
 * 图形沿用参考播放器的 24px viewBox，颜色随控制条主题。
 */
const videoIcon = path => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${path}"/></svg>`
const VIDEO_ICON = {
  play: videoIcon('M21.073 13.698a2.018 2.018 0 0 0 0-3.396L7.116 1.325C5.771.459 4 1.425 4 3.023v17.954c0 1.599 1.771 2.564 3.116 1.698l13.957-8.977Z'),
  pause: videoIcon('M5 2a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H5Zm12 0a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2h-2Z'),
  volume: videoIcon('M11.554 2.487 6 7v10l5.554 4.513c.98.796 2.446.099 2.446-1.164V3.652c0-1.264-1.466-1.961-2.446-1.165ZM2 7a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h2V7H2Zm14.371 1.223a1 1 0 0 1 1.406.148c.813 1.004 1.334 2.17 1.334 3.63 0 1.458-.521 2.624-1.334 3.628a1 1 0 1 1-1.554-1.258c.577-.714.888-1.448.888-2.37 0-.924-.31-1.658-.888-2.372a1 1 0 0 1 .148-1.406Z M19.667 4.547a1 1 0 1 0-1.334 1.49A7.977 7.977 0 0 1 21 12a7.977 7.977 0 0 1-2.667 5.963 1 1 0 0 0 1.334 1.49A9.977 9.977 0 0 0 23 12a9.977 9.977 0 0 0-3.333-7.453Z'),
  muted: videoIcon('m6 7 5.554-4.513C12.534 1.691 14 2.388 14 3.652v16.697c0 1.263-1.466 1.96-2.446 1.164L6 17V7ZM1 8a1 1 0 0 1 1-1h2v10H2a1 1 0 0 1-1-1V8Zm15.207 7.425a1 1 0 0 1 0-1.415l1.987-1.987-1.901-1.902a1 1 0 0 1 1.414-1.414l1.902 1.902 1.901-1.902a1 1 0 0 1 1.414 1.414l-1.901 1.902 1.987 1.988a1 1 0 0 1-1.414 1.414l-1.987-1.988-1.988 1.988a1 1 0 0 1-1.414 0Z'),
  pip: videoIcon('M11 16a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-4a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v4Z M3 3a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2H3Zm0 16V5h18v14H3Z'),
  exitPip: videoIcon('M14.031 8.98v1.646l4.303-4.303a1 1 0 0 1 1.415 1.414l-4.243 4.243h1.526a1 1 0 0 1 0 2h-4a1 1 0 0 1-1-1v-4a1 1 0 1 1 2 0Z M1 5c0-1.1.9-2 2-2h18c1.1 0 2 .9 2 2v14c0 1.1-.9 2-2 2H3c-1.1 0-2-.9-2-2V5Zm20 0H3v14h18V5Z'),
  fullscreen: videoIcon('M6.4 19H9a1 1 0 1 1 0 2H4a.997.997 0 0 1-1-1v-5a1 1 0 1 1 2 0v2.571l4.486-4.486a.979.979 0 0 1 1.389 0c.393.396.4 1.04.005 1.435L6.4 19ZM18.985 6.5l-4.428 4.429a.993.993 0 0 1-1.405 0 1.006 1.006 0 0 1-.003-1.421L17.657 5h-2.672a1 1 0 1 1 0-2h5a.997.997 0 0 1 1 1v5a1 1 0 1 1-2 0V6.5Z'),
  exitFullscreen: videoIcon('M18.648 9.417h-2.6l4.48-4.48a1.019 1.019 0 0 0-.005-1.435.979.979 0 0 0-1.388 0l-4.487 4.486V5.417a1 1 0 1 0-2 0v5a.997.997 0 0 0 1 1h5a1 1 0 1 0 0-2ZM5.38 14.596h2.6l-4.48 4.48a1.019 1.019 0 0 0 .005 1.435.979.979 0 0 0 1.389 0l4.486-4.486v2.571a1 1 0 1 0 2 0v-5a.997.997 0 0 0-1-1h-5a1 1 0 1 0 0 2Z'),
}

/** 分享：宿主还没接分享面板，块工具条上先只隐藏 UI。
    按钮构建、tips 与 `lark-doc:file-action` 事件出口全部保留，把这个开关打开即恢复。 */
const SHOW_SHARE = false

/** 评论：宿主还没接评论面板，视频里**所有**评论按钮（播放器顶栏 + 块工具条）统一隐藏 UI，
    按钮构建与事件出口同样保留。 */
const SHOW_COMMENT = false

/** 秒 → mm:ss（时长徽标与进度时间共用；无效值给空串，不显示 NaN）。 */
function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return ''
  const total = Math.floor(seconds)
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/** 控制条时间 `mm:ss/mm:ss`（飞书无空格；无效侧用 00:00 兜底，不出现 NaN/空半截）。 */
function formatClock(current, duration) {
  return `${formatDuration(current) || '00:00'}/${formatDuration(duration) || '00:00'}`
}

/** 预览区状态：`loading` 只在视频真正开始解码前存在（不画进度条，只挡兜底文案）。 */
const STATUS = Object.freeze({ LOADING: 'loading', READY: 'ready', ERROR: 'error' })

function el(tag, className, attrs = {}) {
  const element = document.createElement(tag)
  if (className) element.className = className
  Object.keys(attrs).forEach((key) => element.setAttribute(key, attrs[key]))
  return element
}

function markUi(element) {
  element.setAttribute(UI_ATTR, '')
  return element
}


/**
 * 换票结果按「编辑器 + token」缓存。
 *
 * Tiptap 首次挂载会把同一个节点视图**重建一次**（帧里只留得下一个 figure，但换票函数
 * 会被调两遍）。这一层让同一个附件只发一次请求；换票失败时立刻把缓存删掉，
 * 好让 `refresh()` 能重试，也不会把一次失败永久钉死。
 */
const resolveCache = new WeakMap()

function resolveTokenOnce(editor, token, resolver, node, ownerCurrent) {
  if (!editor || typeof editor !== 'object') return Promise.resolve().then(() => resolver(token, node))
  let cache = resolveCache.get(editor)
  if (!cache) {
    cache = new Map()
    resolveCache.set(editor, cache)
  }
  if (!cache.has(token) || cache.get(token).ownerCurrent?.() === false) {
    const entry = { ownerCurrent, result: Promise.resolve()
      .then(() => resolver(token, node))
      .catch((error) => {
        if (cache.get(token) === entry) cache.delete(token)
        throw error
      }) }
    cache.set(token, entry)
  }
  return cache.get(token).result
}

/** Keep the first control action while the optional video menu module arrives. */
function loadVideoPopups(options) {
  const triggers = [options.rate, options.quality, options.volume]
  const events = ['pointerenter', 'pointerleave', 'click', 'keydown']
  let active = true
  let loading = false
  let pending = null
  let unbind

  const detach = () => {
    triggers.forEach(trigger => events.forEach(name => trigger.removeEventListener(name, queue)))
  }
  function load() {
    if (loading) return
    loading = true
    import('./video-popups').then(({ bindVideoPopups }) => {
      if (!active) return
      detach()
      unbind = bindVideoPopups(options)
      if (pending) {
        const { trigger, event } = pending
        trigger.dispatchEvent(new event.constructor(event.type, event))
      }
      pending = null
    }, () => { loading = false; pending = null })
  }
  function queue(event) {
    if (event.type === 'pointerleave') {
      if (pending?.event.type === 'pointerenter' && pending.trigger === event.currentTarget) pending = null
      return
    }
    if (event.type === 'keydown' && (event.currentTarget !== options.volume || !['ArrowUp', 'ArrowDown'].includes(event.key))) return
    if (event.type === 'pointerenter' && event.pointerType === 'touch') return
    if (event.type === 'keydown') event.preventDefault()
    event.stopPropagation()
    if (event.type !== 'pointerenter' || !pending || pending.event.type === 'pointerenter') pending = { trigger: event.currentTarget, event }
    load()
  }
  triggers.forEach(trigger => events.forEach(name => trigger.addEventListener(name, queue)))
  load()
  return () => { active = false; pending = null; detach(); unbind?.() }
}

export function createFileBlockNodeView(props, target) {

  const { editor, node, extension, getPos } = props
  const resolveFileUrl = extension && extension.options ? extension.options.resolveFileUrl : null
  let currentNode = node
  let status = STATUS.LOADING
  let resolvedSrc = null
  let videoTracks = null
  let resolvedVideoSources = null
  let resolvedOwnerCurrent = null
  let attemptedToken = null
  let attemptedOwnerCurrent = null
  let resolutionRetry
  let generation = 0
  let destroyed = false
  const allows = (action, url) => !destroyed && !editor?.isDestroyed &&
    (!['edit', 'delete'].includes(action) || editor?.isEditable !== false) &&
    extension?.options?.allowFileAction?.(action, url) !== false

  const attrs = () => currentNode.attrs || {}
  const kind = () => fileKindOf(attrs().mimeType)
  const resolvedAddress = (url) => {
    if (!safeFileUrl(url) || url.includes('\\')) return null
    const doc = dom.ownerDocument
    try {
      const target = new URL(url, doc.baseURI)
      const policyUrl = target.origin === doc.location?.origin ? url : target.href
      return allows('preview', policyUrl) ? target.href : null
    } catch (_) { return null }
  }

  /**
   * 被出网策略拦下的块：`src` 空了但 `originalSrc` 有值（见 policy/network.js 的 applyDocument）。
   * 这种块不许再走换票 —— 否则策略刚挡掉一个远端地址，换票又用一个远端地址补回来。
   */
  const blockedByPolicy = () => !safeFileUrl(attrs().src) && safeFileUrl(attrs().originalSrc)

  /* ---------- DOM 骨架 ----------
     figure.lark-doc-file.docx-file-block
       > div.lark-doc-file-preview   （409）
       > div.lark-doc-file-footer    （42）
     失败态与成功态共用同一个 preview 容器，只换里面的内容，
     所以「块高恒定 453」这条在失败态下也成立（02 L3911：别用块高判断成败）。 */
  const dom = attachAtomDom(target, el('figure', 'lark-doc-file docx-file-block', { 'data-type': 'file', 'data-block-type': 'file', contenteditable: 'false' }))
  const preview = markUi(el('div', 'lark-doc-file-preview'))
  const footer = markUi(el('div', 'lark-doc-file-footer'))
  dom.appendChild(preview)
  dom.appendChild(footer)

  /* ---------- 三种形态的预览内容（按需挂载，避免无意义的外部请求） ---------- */
  let media = null
  let mediaKind = null
  let mediaSrc = null
  /** 当前视频播放器控制条引用的 video（自绘 UI 的事件挂它；destroy 时一并清空）。 */
  let videoEl = null
  /** 播放器弹层挂的 document 级监听 / 提示句柄：随 media 一起销毁，换源也不残留。 */
  const videoCleanups = []

  /** 下载文件名：优先块 attrs.name，其次 URL 尾段；没扩展名时按 mimeType 补。 */
  function downloadName(url) {
    const fallback = (() => {
      try {
        const path = new (dom.ownerDocument.defaultView.URL)(url, dom.ownerDocument.baseURI).pathname
        return decodeURIComponent(path.split('/').pop() || '')
      } catch (_) { return '' }
    })()
    let name = String(attrs().name || '').trim() || fallback || 'download'
    if (!/\.[a-z0-9]{1,8}$/i.test(name)) {
      const mime = String(attrs().mimeType || '')
      const ext = mime === 'video/mp4' ? '.mp4'
        : mime === 'video/webm' ? '.webm'
          : mime === 'application/pdf' ? '.pdf'
            : mime.startsWith('image/') ? `.${mime.slice(6).replace('jpeg', 'jpg')}`
              : ''
      name += ext
    }
    return name
  }

  async function downloadFile(url) {
    if (!url || !allows('download', url)) return
    const downloadGeneration = generation
    const ownerCurrent = extension?.options?.captureFileOwner?.()
    const current = () => (!ownerCurrent || ownerCurrent()) && generation === downloadGeneration && allows('download', url)
    const name = downloadName(url)
    try {
      const { downloadFile: download } = await import('./file-download')
      if (current()) await download(dom.ownerDocument, url, name, current)
    } catch (error) {
      if (current()) dom.dispatchEvent(new dom.ownerDocument.defaultView.CustomEvent('lark-doc-error', { bubbles: true, detail: { error } }))
    }
  }

  /** 块外部浮动工具条的 tips 句柄（随块销毁清理）。 */
  let blockToolbarTips = null

  let theater
  function closeTheater(restore = false) {
    if (!theater) return
    const { dialog, link } = theater
    theater = null
    dialog.close?.()
    dialog.remove()
    teardownMedia()
    if (restore && link.isConnected) link.focus({ preventScroll: true })
  }

  function teardownMedia() {
    if (theater) return closeTheater()
    if (!media) return
    while (videoCleanups.length) {
      const dispose = videoCleanups.pop()
      try { dispose() } catch (_) { /* 已失效的监听/句柄不影响换源 */ }
    }
    const oldVideo = videoEl
    videoEl = null
    oldVideo?.removeAttribute('src')
    if (oldVideo?.networkState > 0) oldVideo.load()
    media.remove()
    media = null
    mediaKind = null
    mediaSrc = null
    dom.classList.remove('is-video-ready')
  }

  /**
   * 飞书式视频播放器（完成态）。
   *
   * 关键差异（相对旧的「裸 video + 固定 409 + contain」）：
   *   - 容器按视频真实宽高比自适应（`aspect-ratio`），画面 `object-fit: cover` 铺满 —— 消除上下灰留白；
   *   - 静态态：中央大播放键 + 右下角时长徽标；悬浮态：左上角文件名 + 底部自绘控制条
   *     （播放/暂停、进度、时间、倍速、清晰度、画中画、音量、全屏）。
   *   - 原生 `controls` 保留在 DOM 上供无 JS / 无障碍回退，但被 CSS 隐藏，视觉交给自绘条。
   * 全部交互元素走 `markUi`，事件被 stopEvent 吃掉，不进 ProseMirror 事务。
   */
  function buildVideo(src) {
    const shell = markUi(el('div', 'lark-doc-video-player'))
    const sources = { '原画': src, ...resolvedVideoSources }
    const initialQuality = sources['480p'] ? '480p' : '原画'
    let switching = null
    let decoded = false

    const video = el('video', 'lark-doc-file-video', {
      controls: 'controls', // 保留原生控件作无障碍回退；CSS 隐藏，视觉交给自绘条（测试契约也依赖此属性）。
      playsinline: 'playsinline',
      preload: 'metadata',
      src: sources[initialQuality],
      'aria-label': String(attrs().name || '视频'),
    })
    videoEl = video

    // 中央播放键（静态态）。
    const centerPlay = markUi(el('button', 'lark-doc-video-center-play', { type: 'button', 'aria-label': '播放视频' }))
    centerPlay.innerHTML = VIDEO_ICON.play

    // 左上角文件名浮层（悬浮态）。
    const nameOverlay = el('div', 'lark-doc-video-name')
    nameOverlay.textContent = String(attrs().name || '未命名视频')

    // 右下角时长徽标（静态态）。
    const durationBadge = el('span', 'lark-doc-video-duration')

    // 底部自绘控制条（悬浮态）：进度条位于控制栏顶部通栏；按钮按飞书顺序。
    const controls = markUi(el('div', 'lark-doc-video-controls'))
    const seek = markUi(el('div', 'lark-doc-video-seek', { role: 'slider', tabindex: '0', 'aria-label': '播放进度', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' }))
    const seekFill = el('div', 'lark-doc-video-seek-fill')
    seek.appendChild(seekFill)
    const toggle = markUi(el('button', 'lark-doc-video-btn lark-doc-video-toggle', { type: 'button', 'aria-label': '播放' }))
    toggle.innerHTML = VIDEO_ICON.play
    const time = el('span', 'lark-doc-video-time')
    time.textContent = '00:00/00:00'
    const spacer = el('span', 'lark-doc-video-spacer')
    const rate = markUi(el('button', 'lark-doc-video-text-btn', { type: 'button', 'aria-label': '播放速度', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }))
    rate.textContent = '1x'
    const quality = markUi(el('button', 'lark-doc-video-text-btn', { type: 'button', 'aria-label': '清晰度', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }))
    quality.textContent = initialQuality
    const pip = markUi(el('button', 'lark-doc-video-btn', { type: 'button', 'aria-label': '画中画' }))
    pip.innerHTML = VIDEO_ICON.pip
    const volume = markUi(el('button', 'lark-doc-video-btn', { type: 'button', 'aria-label': '静音', 'aria-expanded': 'false', 'data-tooltip-none': '' }))
    volume.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown')
    volume.innerHTML = VIDEO_ICON.volume
    const fullscreen = markUi(el('button', 'lark-doc-video-btn lark-doc-video-fullscreen', { type: 'button', 'aria-label': '进入全屏' }))
    fullscreen.innerHTML = VIDEO_ICON.fullscreen

    // 进度条先入 DOM（绝对定位在控制栏顶部），再放一排按钮。
    controls.appendChild(seek)
    controls.appendChild(toggle)
    controls.appendChild(time)
    controls.appendChild(spacer)
    const currentTrack = () => videoEl === video && desktopVideo() && resolvedOwnerCurrent?.() !== false && allows('preview')
    if (Array.isArray(videoTracks?.chapters)) {
      const chapters = markUi(el('select', 'lark-doc-video-text-btn video-extra', { 'aria-label': '章节' }))
      chapters.add(new Option('章节', ''))
      for (const item of videoTracks.chapters) {
        if (typeof item?.title === 'string' && item.title.trim() && Number.isFinite(item.startTime) && item.startTime >= 0)
          chapters.add(new Option(item.title, String(item.startTime)))
      }
      chapters.onchange = () => {
        if (currentTrack() && chapters.value && !switching) video.currentTime = Number(chapters.value)
        chapters.value = ''
      }
      if (chapters.length > 1) controls.append(chapters)
    }
    controls.appendChild(rate)
    if (Array.isArray(videoTracks?.subtitles) && typeof VTTCue === 'function' && video.addTextTrack) {
      const lines = videoTracks.subtitles.filter(x => typeof x?.text === 'string' && x.text.trim() &&
        Number.isFinite(x.startTime) && x.startTime >= 0 && Number.isFinite(x.endTime) && x.endTime > x.startTime)
      if (lines.length) {
        const cc = markUi(el('button', 'lark-doc-video-text-btn video-extra', { type: 'button', 'aria-label': '字幕', 'aria-pressed': 'false' }))
        cc.textContent = 'CC'
        let track
        cc.onclick = () => {
          if (!currentTrack()) return
          if (!track) {
            track = video.addTextTrack('subtitles', '字幕')
            track.mode = 'disabled'
            for (const line of lines) track.addCue(new VTTCue(line.startTime, line.endTime, line.text))
          }
          track.mode = track.mode === 'showing' ? 'disabled' : 'showing'
          cc.setAttribute('aria-pressed', String(track.mode === 'showing'))
        }
        controls.append(cc)
      }
    }
    controls.appendChild(quality)
    controls.appendChild(pip)
    controls.appendChild(volume)
    controls.appendChild(fullscreen)

    const pipStatus = markUi(el('div', 'lark-doc-video-pip-status', { role: 'status' }))
    const pipName = el('span')
    pipName.textContent = nameOverlay.textContent
    pipStatus.innerHTML = VIDEO_ICON.pip
    pipStatus.append(pipName, '正在以画中画形式播放')
    shell.appendChild(video)
    shell.appendChild(pipStatus)
    shell.appendChild(nameOverlay)
    const parsing = markUi(el('span', 'lark-doc-video-parsing', { role: 'status', 'aria-label': '视频解析中' }))
    shell.appendChild(parsing)
    shell.appendChild(centerPlay)
    shell.appendChild(durationBadge)
    shell.appendChild(controls)

    /* ---- 播放态切换：中央键 ↔ 暂停键，静态徽标 ↔ 悬浮条 ---- */
    const syncPlaying = () => {
      const playing = switching?.playing ?? (!video.paused && !video.ended)
      shell.classList.toggle('is-playing', playing)
      toggle.innerHTML = playing ? VIDEO_ICON.pause : VIDEO_ICON.play
      toggle.setAttribute('aria-label', playing ? '暂停' : '播放')
    }
    const canPlay = () => {
      if (video !== videoEl) return false
      if (!theater || (effectiveSrc() === src && resolvedAddress(src) && resolvedAddress(video.getAttribute('src')))) return true
      closeTheater(true)
      return false
    }
    const togglePlay = () => {
      if (!canPlay()) return
      if (switching) {
        switching.playing = !switching.playing
        syncPlaying()
        return
      }
      if (video.paused || video.ended) video.play().catch(() => {})
      else video.pause()
    }
    centerPlay.addEventListener('click', togglePlay)
    toggle.addEventListener('click', togglePlay)
    // 点画面本身也切换（与飞书一致），但控制条上的按钮不算（各自 stopPropagation）。
    video.addEventListener('click', togglePlay)
    video.addEventListener('play', () => { if (canPlay()) syncPlaying() })
    video.addEventListener('pause', syncPlaying)
    video.addEventListener('ended', syncPlaying)

    const syncTime = () => {
      if (switching) return
      const dur = Number.isFinite(video.duration) ? video.duration : 0
      const cur = Number.isFinite(video.currentTime) ? video.currentTime : 0
      const percent = dur > 0 ? Math.min(100, Math.round(cur / dur * 100)) : 0
      time.textContent = formatClock(cur, dur)
      seekFill.style.width = `${percent}%`
      seek.setAttribute('aria-valuenow', String(percent))
    }
    video.addEventListener('timeupdate', syncTime)
    video.addEventListener('durationchange', () => {
      durationBadge.textContent = formatDuration(video.duration)
      syncTime()
    })

    const seekTo = (clientX) => {
      if (switching) return
      const dur = Number.isFinite(video.duration) ? video.duration : 0
      if (dur <= 0) return
      const rect = seek.getBoundingClientRect()
      if (!rect.width) return
      video.currentTime = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * dur
    }
    seek.addEventListener('click', (event) => { event.stopPropagation(); seekTo(event.clientX) })
    seek.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      event.stopPropagation()
      if (switching) return
      const step = Number.isFinite(video.duration) ? video.duration * 0.05 : 5
      video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + (event.key === 'ArrowRight' ? step : -step)))
    })

    function switchQuality(name, restoring = false) {
      if (resolvedOwnerCurrent?.() === false) {
        syncAll()
        maybeResolveToken()
        return false
      }
      const src = sources[name]
      if (!resolvedAddress(src) || (switching?.name ?? quality.textContent) === name) return false
      const ownerCurrent = extension?.options?.captureFileOwner?.('asset')
      switching = {
        time: video.currentTime,
        playing: !video.paused && !video.ended,
        rate: video.playbackRate,
        ...switching,
        name,
        ownerCurrent,
        restoring,
      }
      quality.setAttribute('aria-busy', 'true')
      rate.disabled = true
      seek.setAttribute('aria-disabled', 'true')
      video.preload = 'auto'
      video.src = src
      return true
    }

    const doc = dom.ownerDocument
    videoCleanups.push(loadVideoPopups({ shell, video, rate, quality, volume, el, markUi, icons: VIDEO_ICON,
      qualities: Object.keys(sources), switchQuality }))

    pip.addEventListener('click', (event) => {
      event.stopPropagation()
      if (video.getRootNode().pictureInPictureElement === video || doc.pictureInPictureElement === video) doc.exitPictureInPicture?.().catch(() => {})
      else video.requestPictureInPicture?.().catch(() => {})
    })
    const syncPip = event => {
      if (video !== videoEl) return
      const active = event.type === 'enterpictureinpicture'
      shell.classList.toggle('is-pip', active)
      pip.innerHTML = active ? VIDEO_ICON.exitPip : VIDEO_ICON.pip
      pip.setAttribute('aria-label', active ? '退出画中画' : '画中画')
    }
    video.addEventListener('enterpictureinpicture', syncPip)
    video.addEventListener('leavepictureinpicture', syncPip)
    fullscreen.addEventListener('click', (event) => {
      event.stopPropagation()
      if (doc.fullscreenElement === shell) doc.exitFullscreen?.().catch(() => {})
      else if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen?.()
      else if (shell.requestFullscreen) shell.requestFullscreen().catch(() => {})
      else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen()
    })
    // 全屏按钮的中文提示随状态切换（飞书：进入全屏 / 退出全屏）。
    const syncFullscreenLabel = () => {
      const active = doc.fullscreenElement === shell || Boolean(video.webkitDisplayingFullscreen)
      fullscreen.innerHTML = active ? VIDEO_ICON.exitFullscreen : VIDEO_ICON.fullscreen
      fullscreen.setAttribute('aria-label', active ? '退出全屏' : '进入全屏')
    }
    doc.addEventListener('fullscreenchange', syncFullscreenLabel)
    videoCleanups.push(() => doc.removeEventListener('fullscreenchange', syncFullscreenLabel))
    video.addEventListener('webkitbeginfullscreen', syncFullscreenLabel)
    video.addEventListener('webkitendfullscreen', syncFullscreenLabel)
    // 播放、画中画和全屏悬停时显示动作提示。
    const controlTips = bindHoverTips(controls)
    videoCleanups.push(() => controlTips.destroy())

    // 封面走 `coverUrl`（⑤ 的既有属性，此前没有任何消费者）。被出网策略拦下时
    // 它已经是本地透明占位，不会发请求。
    if (safeUrl(attrs().coverUrl, true)) video.setAttribute('poster', attrs().coverUrl)
    const markReady = () => {
      parsing.remove()
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        shell.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`
      }
      durationBadge.textContent = formatDuration(video.duration)
      syncTime()
      if (!theater) dom.classList.add('is-video-ready')
      status = STATUS.READY
      syncPreview()
    }
    const currentVideo = () => video === videoEl && (!video.currentSrc || video.currentSrc === video.src)
    video.addEventListener('loadedmetadata', () => {
      if (!currentVideo()) return
      if (!switching) { markReady(); return }
      video.currentTime = Math.min(switching.time, video.duration || switching.time)
    })
    // 等目标档实际解码后再确认档位，首帧解码失败仍能恢复原来的源。
    video.addEventListener('loadeddata', () => {
      if (!currentVideo()) return
      decoded = true
      if (switching) {
        const request = switching
        if (request.ownerCurrent?.() === false) { syncAll(); maybeResolveToken(); return }
        switching = null
        quality.textContent = request.name
        quality.removeAttribute('aria-busy')
        rate.disabled = false
        seek.removeAttribute('aria-disabled')
        video.preload = 'metadata'
        video.playbackRate = request.rate
        if (request.playing && canPlay()) video.play().catch(syncPlaying)
        syncPlaying()
      }
      markReady()
    })
    video.addEventListener('error', () => {
      if (!currentVideo()) return
      if (resolvedOwnerCurrent?.() === false) { syncAll(); maybeResolveToken(); return }
      if (switching && !switching.restoring && switchQuality(quality.textContent, true)) return
      if (!switching && !decoded && initialQuality === '480p' && switchQuality('原画', true)) return
      parsing.remove()
      status = STATUS.ERROR
      syncPreview()
    })
    return shell
  }

  function buildFrame(src) {
    // PDF 没有可靠的失败事件（③-ter：唯一可靠判据就是 iframe 本身在不在），
    // 所以这里只负责挂上，成不成交给浏览器；宿主想强制走卡片就传 viewType: 'Card'。
    const frame = markUi(el('iframe', 'lark-doc-file-frame', {
      src,
      title: String(attrs().name || '文件预览'),
      loading: 'lazy',
    }))
    return frame
  }

  function videoFileIcon() {
    const icon = el('span', 'lark-doc-video-file-icon', { 'aria-hidden': 'true' })
    icon.innerHTML = '<svg viewBox="0 0 44 50" fill="currentColor"><path d="M5 0h24l15 15v30a5 5 0 0 1-5 5H5a5 5 0 0 1-5-5V5a5 5 0 0 1 5-5Z"/><path fill="var(--ld-text-on-brand)" opacity=".5" d="M29 0v11a4 4 0 0 0 4 4h11Z"/><path fill="var(--ld-text-on-brand)" d="M11 21h13a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2V23a2 2 0 0 1 2-2Zm17 5 7-5v14l-7-5Z"/></svg>'
    return icon
  }

  function buildCard() {
    const card = markUi(el('div', 'lark-doc-file-card'))
    const icon = el('span', 'lark-doc-file-card-icon', { 'aria-hidden': 'true' })
    const body = el('div', 'lark-doc-file-card-body')
    const title = el('span', 'lark-doc-file-card-name')
    title.textContent = String(attrs().name || '未命名文件')
    const sub = el('span', 'lark-doc-file-card-sub')
    sub.textContent = fileFooterText('', attrs().size)
    body.appendChild(title)
    body.appendChild(sub)
    card.appendChild(icon)
    if (kind() === FILE_KIND.VIDEO) {
      const play = markUi(el('button', 'lark-doc-video-card-play video-extra', { type: 'button', 'aria-label': '播放视频' }))
      play.innerHTML = VIDEO_ICON.play
      play.disabled = !resolvedAddress(effectiveSrc())
      play.addEventListener('click', event => { event.stopPropagation(); openTheater(play) })
      card.append(videoFileIcon(), body, play)
    } else card.appendChild(body)
    return card
  }

  function openTheater(link) {
    const src = effectiveSrc(), root = dom.closest('.lark-doc[data-theme-preset="feishu"]')
    if (!root || !desktopVideo() || !preview.contains(link) || !link.isConnected || theater ||
        !resolvedAddress(src) || kind() !== FILE_KIND.VIDEO) return
    status = STATUS.LOADING
    const dialog = el('dialog', 'lark-doc-video-theater', { 'aria-label': '视频剧场' })
    const header = el('header')
    const leave = el('button', null, { type: 'button', 'aria-label': '退出剧场' })
    leave.textContent = '× 退出'
    leave.addEventListener('click', () => closeTheater(true))
    // 原生 cancel 负责还焦，避免编辑器根节点随后抢回焦点。
    dialog.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation() })
    dialog.addEventListener('cancel', event => { event.preventDefault(); closeTheater(true) })
    const details = el('div', 'lark-doc-video-theater-details')
    const name = el('span'), size = el('span')
    name.textContent = String(attrs().name || '未命名视频')
    size.textContent = fileFooterText('', attrs().size).replace(/([0-9])([A-Z]+)$/, '$1 $2')
    details.append(name, size)
    const save = el('button', null, { type: 'button' })
    save.textContent = '下载'
    save.disabled = !allows('download', src)
    save.addEventListener('click', () => { if (theater?.dialog === dialog && effectiveSrc() === src) downloadFile(src) })
    header.append(leave, videoFileIcon(), details, save)
    media = buildVideo(src)
    mediaSrc = src
    mediaKind = FILE_KIND.VIDEO
    theater = { dialog, link, viewType: attrs().viewType, name: attrs().name, size: attrs().size }
    dialog.append(header, media)
    root.appendChild(dialog)
    if (dialog.showModal) dialog.showModal()
    else dialog.setAttribute('open', '')
    leave.focus()
    videoEl.play()?.catch(() => {})
  }

  /** 文本视图（飞书 inline view）：图标 + 文件名 + 大小，一行紧凑展示，点击走下载。 */
  function buildInline() {
    const row = markUi(el('div', 'lark-doc-file-inline', { role: 'group', 'aria-label': '文本视图' }))
    const icon = el('span', 'lark-doc-file-inline-icon', { 'aria-hidden': 'true' })
    icon.appendChild(iconNode('slides', 16))
    const link = markUi(el('a', 'lark-doc-file-inline-link', { role: 'button' }))
    link.textContent = String(attrs().name || '未命名文件')
    const href = effectiveSrc()
    if (href) link.setAttribute('data-href', href)
    else link.setAttribute('aria-disabled', 'true')
    const inlineVideo = () => kind() === FILE_KIND.VIDEO && dom.closest('[data-theme-preset="feishu"]') && window.innerWidth > 760
    link.tabIndex = href ? 0 : -1
    link.addEventListener('click', event => {
      event.stopPropagation()
      if (!inlineVideo()) downloadFile(link.getAttribute('data-href'))
      else if (!event.detail) openTheater(link)
    })
    link.addEventListener('dblclick', event => {
      if (inlineVideo()) { event.preventDefault(); event.stopPropagation(); openTheater(link) }
    })
    link.addEventListener('keydown', event => {
      if (event.isComposing || !['Enter', ' '].includes(event.key)) return
      event.preventDefault()
      link.click()
    })
    const sub = el('span', 'lark-doc-file-inline-size')
    sub.textContent = fileFooterText('', attrs().size)
    row.appendChild(icon)
    row.appendChild(link)
    row.appendChild(sub)
    return row
  }

  function buildFallback(text) {
    const box = markUi(el('div', 'lark-doc-file-fallback', { role: 'img', 'aria-label': text }))
    const line = el('p', 'lark-doc-media-error')
    line.textContent = text
    // 第二行是 `<文件名> · <大小>`（02 L3853 实测），与 footer 同源同一份格式化。
    const meta = el('p', 'lark-doc-file-fallback-meta')
    meta.textContent = fileFooterText(attrs().name, attrs().size)
    box.appendChild(line)
    box.appendChild(meta)
    return box
  }

  /* ---------- footer：文件名 · 大小 + 下载 ---------- */
  const footerName = el('span', 'lark-doc-file-name')
  const footerSep = el('span', 'lark-doc-file-sep', { 'aria-hidden': 'true' })
  footerSep.textContent = '·'
  const footerSize = el('span', 'lark-doc-file-size')
  const download = markUi(el('a', 'lark-doc-file-download', { download: '', role: 'button' }))
  download.textContent = '下载'
  // 与视频工具条同一个出口：取字节 → a[download] 落盘（href 留着给右键/中键用）。
  download.addEventListener('click', (event) => {
    event.preventDefault()
    if (download.getAttribute('aria-disabled') === 'true') return
    downloadFile(effectiveSrc())
  })
  for (const event of ['auxclick', 'contextmenu']) {
    download.addEventListener(event, e => { if (!allows('download', effectiveSrc())) e.preventDefault() })
  }
  footer.appendChild(footerName)
  footer.appendChild(footerSep)
  footer.appendChild(footerSize)
  footer.appendChild(download)

  function syncFooter() {
    const name = String(attrs().name || '').trim()
    footerName.textContent = name || '未命名文件'
    footerSep.hidden = !name
    footerSize.textContent = fileFooterText('', attrs().size)
    const href = effectiveSrc()
    if (href && allows('download', href)) {
      download.setAttribute('href', href)
      download.setAttribute('download', downloadName(href))
      download.setAttribute('aria-label', `下载 ${name || '文件'}`)
      download.removeAttribute('aria-disabled')
      download.removeAttribute('tabindex')
    } else {
      download.removeAttribute('href')
      download.setAttribute('aria-disabled', 'true')
      download.setAttribute('tabindex', '-1')
    }
  }

  function effectiveSrc() {
    const direct = attrs().src
    if (safeFileUrl(direct)) return direct
    if (safeFileUrl(resolvedSrc) && resolvedOwnerCurrent?.() !== false) return resolvedSrc
    return null
  }

  /* ---------- 块外部浮动工具条（飞书 b10-04-file-click.json） ----------
     飞书文档里视频/文件块**只有这一条**工具条：浮在块上方、块外，选中/悬浮出现。
     顺序按实测 data-name：fullscreen | download — text/card/preview view — copy link |
     （share — comment 暂时隐藏，见 SHOW_SHARE / SHOW_COMMENT）| delete。全部 markUi，事件不进 ProseMirror。 */
  let blockToolbar = null
  const viewButtons = {}

  /* 工具条浮在块外 8px 之上：鼠标从画面移过去会穿过这段「既不在块内、也不在条内」的空隙，
     纯 CSS `:hover` 会在这几帧里断掉 → opacity 归 0、pointer-events 回 none，按钮就点不住了。
     所以用「进入即开、离开延时关」的显隐类兜住这段过渡（图片工具条同款做法）。 */
  const TOOLBAR_OPEN_CLASS = 'is-toolbar-open'
  const TOOLBAR_HIDE_DELAY = 180
  let toolbarHideTimer = null

  let syncVideoTools
  const desktopVideo = () => !!dom.closest('[data-theme-preset="feishu"]') && window.innerWidth > 760
  function openBlockToolbar() {
    if (blockToolbar?.hidden) return
    if (toolbarHideTimer != null) { clearTimeout(toolbarHideTimer); toolbarHideTimer = null }
    syncVideoTools?.()
    if (desktopVideo()) {
      const actions = extension?.options?.getVideoActions?.()
      for (const button of blockToolbar.querySelectorAll('[data-video-action]')) button.disabled = !actions?.[button.dataset.videoAction]
    }
    dom.classList.add(TOOLBAR_OPEN_CLASS)
  }

  function closeBlockToolbarSoon() {
    if (blockToolbar?.hidden) return
    if (toolbarHideTimer != null) clearTimeout(toolbarHideTimer)
    toolbarHideTimer = setTimeout(() => {
      toolbarHideTimer = null
      dom.classList.remove(TOOLBAR_OPEN_CLASS)
    }, TOOLBAR_HIDE_DELAY)
  }

  function disposeBlockToolbar() {
    if (toolbarHideTimer != null) { clearTimeout(toolbarHideTimer); toolbarHideTimer = null }
    dom.classList.remove(TOOLBAR_OPEN_CLASS)
  }

  const blockIconButton = (name, label, icon, extra = {}) => {
    const button = markUi(el('button', 'lark-doc-block-tool-btn', {
      type: 'button', 'aria-label': label, 'data-name': name, ...extra,
    }))
    button.innerHTML = icon
    return button
  }

  function fireFileAction(action) {
    const detail = { action, source: 'file', ...currentNode.attrs }
    const pos = typeof getPos === 'function' ? getPos() : null
    if (pos != null) detail.pos = pos
    dom.dispatchEvent(new dom.ownerDocument.defaultView.CustomEvent('lark-doc:file-action', {
      bubbles: true, detail,
    }))
  }

  function setViewType(viewType) {
    if (!allows('edit')) return
    const pos = typeof getPos === 'function' ? getPos() : null
    if (pos == null || !editor || !editor.view) return
    try {
      const at = editor.state.doc.nodeAt(pos)
      if (at !== currentNode || at.attrs.viewType === viewType) return
      editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...at.attrs, viewType }))
    } catch (_) { /* 编辑器正在销毁*/ }
  }

  function deleteBlock() {
    if (!allows('delete')) return
    const pos = typeof getPos === 'function' ? getPos() : null
    if (pos == null || !editor || !editor.view) return
    try {
      const at = editor.state.doc.nodeAt(pos)
      if (at !== currentNode) return
      editor.view.dispatch(editor.state.tr.delete(pos, pos + at.nodeSize))
      // 删块后把焦点交回编辑器，否则 Ctrl+Z 落在别处、history 收不到（飞书删除即可撤销）。
      editor.view.focus()
    } catch (_) { /* 编辑器正在销毁*/ }
  }

  function copyBlockLink() {
    if (!allows('copy') || !attrs().blockId) return
    fireFileAction('copyLink')
  }

  function buildBlockToolbar() {
    const bar = markUi(el('div', 'lark-doc-file-block-toolbar', { role: 'toolbar', 'aria-label': '文件工具' }))
    // 别让按钮抢走编辑器焦点，否则删完块 Ctrl+Z 进不到 history（图片工具条同款做法）。
    bar.addEventListener('mousedown', (event) => event.preventDefault())
    // 飞书两档分隔线：组内 1×20；三态视图后那条是 override-full-height（贴满 40 高容器）。
    const divider = (full = false) => el('span',
      `lark-doc-block-tool-divider${full ? ' is-full' : ''}`,
      { 'aria-hidden': 'true' })

    const fullscreen = blockIconButton('fullscreen', '全屏', BLOCK_ICON.fullscreen)
    fullscreen.addEventListener('click', (event) => {
      event.stopPropagation()
      const player = preview.querySelector('.lark-doc-video-player')
      if (player?.requestFullscreen) player.requestFullscreen().catch(() => {})
      else if (videoEl?.webkitEnterFullscreen) videoEl.webkitEnterFullscreen()
    })
    const download = blockIconButton('download', '下载', BLOCK_ICON.download)
    download.addEventListener('click', (event) => { event.stopPropagation(); downloadFile(effectiveSrc()) })
    const extra = (name, label, icon) => {
      const button = blockIconButton(name, label, icon, { 'data-tooltip-none': '' })
      button.classList.add('video-extra')
      return button
    }
    const hostButton = (key, label, icon) => {
      const button = extra(key, label, icon)
      button.dataset.videoAction = key
      button.disabled = true
      button.onclick = event => {
        event.stopPropagation()
        const pos = getPos?.()
        if (desktopVideo() && allows('preview') && pos != null && editor.state.doc.nodeAt(pos) === currentNode)
          extension.options.getVideoActions?.()?.[key]?.(pos, currentNode)
      }
      return button
    }
    const fit = extra('fit', '适应宽度', '↔')
    const zoom = extra('zoom', '缩小', '↙')
    function resizePreview(event) {
      event.stopPropagation()
      if (!desktopVideo() || !preview.contains(videoEl) || !allows('preview')) return
      const compact = dom.classList.toggle('is-small-video')
      dom.classList.toggle('is-zoomed-out', compact && event.currentTarget === zoom)
      syncVideoTools()
    }
    fit.onclick = zoom.onclick = resizePreview
    bar.addEventListener('focusin', openBlockToolbar)
    bar.addEventListener('focusout', closeBlockToolbarSoon)
    const ai = hostButton('video-ai', '问问豆包', 'AI')
    bar.appendChild(fullscreen)
    bar.appendChild(download)
    bar.appendChild(divider())

    const triplets = [
      ['text view', '文本视图', 'Inline', BLOCK_ICON.inlineView],
      ['card view', '卡片视图', 'Card', BLOCK_ICON.cardView],
      ['preview view', '预览视图', 'Preview', BLOCK_ICON.previewView],
    ]
    triplets.forEach(([name, label, value, icon]) => {
      const button = blockIconButton(name, label, icon, { 'aria-pressed': 'false' })
      button.addEventListener('click', (event) => { event.stopPropagation(); setViewType(value) })
      viewButtons[value] = button
      bar.appendChild(button)
    })
    bar.appendChild(divider(true))

    const copyLink = blockIconButton('copyAnchorLink', '复制链接', BLOCK_ICON.link)
    copyLink.addEventListener('click', (event) => { event.stopPropagation(); copyBlockLink() })
    const share = blockIconButton('shareTextLink', '分享', BLOCK_ICON.share)
    share.addEventListener('click', (event) => { event.stopPropagation(); fireFileAction('share') })
    bar.append(copyLink)
    const reference = hostButton('video-reference', '引用', BLOCK_ICON.share)
    const discussion = hostButton('video-comment', '评论', BLOCK_ICON.comment)

    const comment = blockIconButton('comment', '评论', BLOCK_ICON.comment)
    comment.addEventListener('click', (event) => { event.stopPropagation(); fireFileAction('comment') })
    // 分享 / 评论暂时隐藏 UI（宿主未接面板），按钮与事件出口照旧保留。
    if (SHOW_SHARE) bar.appendChild(share)
    if (SHOW_SHARE || SHOW_COMMENT) bar.appendChild(divider())
    if (SHOW_COMMENT) bar.appendChild(comment)
    bar.appendChild(divider())
    const remove = blockIconButton('delete', '删除', BLOCK_ICON.trash)
    remove.addEventListener('click', (event) => { event.stopPropagation(); deleteBlock() })
    bar.appendChild(remove)

    const original = Array.from(bar.children)
    const tools = [ai, divider(), zoom, download, viewButtons.Inline, divider(), fit, fullscreen,
      divider(), copyLink, reference, discussion, divider(true), viewButtons.Card, viewButtons.Preview, divider(), remove]
    syncVideoTools = () => {
      const desktop = desktopVideo()
      if (desktop !== !!fit.parentNode) {
        replaceChildren(bar, ...(desktop ? tools : original))
        viewButtons.Inline.setAttribute('aria-label', desktop ? '收起为行内链接' : '文本视图')
        for (const button of bar.querySelectorAll('button')) button.toggleAttribute('data-tooltip-none', desktop)
        if (!desktop) dom.classList.remove('is-small-video', 'is-zoomed-out')
      }
      viewButtons.Inline.disabled = desktop && (attrs().viewType === 'Inline' || !allows('edit'))
      if (!desktop) { fullscreen.disabled = false; return }
      const compact = dom.classList.contains('is-small-video')
      fit.setAttribute('aria-pressed', String(!compact))
      zoom.setAttribute('aria-label', compact ? '放大' : '缩小')
      zoom.textContent = compact ? '↗' : '↙'
      fit.disabled = zoom.disabled = fullscreen.disabled = !preview.contains(videoEl) || !allows('preview')
    }
    return bar
  }

  function syncBlockToolbar() {
    // 只给视频形态挂这条（用户本轮聚焦视频；其它 file 块保持原样不动）。
    const isVideo = kind() === FILE_KIND.VIDEO
    dom.classList.toggle('has-block-toolbar', isVideo)
    if (!isVideo) {
      if (blockToolbar) {
        disposeBlockToolbar()
        blockToolbarTips.hide()
        blockToolbar.hidden = true
      }
      return
    }
    if (!blockToolbar) {
      blockToolbar = buildBlockToolbar()
      dom.appendChild(blockToolbar)
      blockToolbarTips = bindHoverTips(blockToolbar)
      // 块与条各自进出都走同一对开关；跨 8px 空隙时靠 180ms 延时兜住。
      window.addEventListener('resize', syncVideoTools)
      dom.addEventListener('pointerenter', openBlockToolbar)
      dom.addEventListener('pointerleave', closeBlockToolbarSoon)
      blockToolbar.addEventListener('pointerenter', openBlockToolbar)
      blockToolbar.addEventListener('pointerleave', closeBlockToolbarSoon)
    }
    blockToolbar.hidden = false
    syncVideoTools()
    const current = ['Preview', 'Card', 'Inline'].includes(attrs().viewType) ? attrs().viewType : 'Card'
    Object.keys(viewButtons).forEach(value => {
      viewButtons[value].setAttribute('aria-pressed', String(value === current))
    })
  }

  /* ---------- 预览区同步（唯一出口，避免状态与 DOM 分叉） ---------- */
  function syncPreview() {
    const src = effectiveSrc()
    const shape = kind()
    const viewType = ['Preview', 'Card', 'Inline'].includes(attrs().viewType)
      ? attrs().viewType
      : (isPreviewableKind(shape) ? 'Preview' : 'Card')

    if (theater && viewType === theater.viewType && attrs().name === theater.name && attrs().size === theater.size &&
        src && src === mediaSrc && shape === mediaKind && resolvedAddress(src)) {
      if (status === STATUS.ERROR) {
        const message = el('p', 'lark-doc-media-error', { role: 'alert' })
        message.textContent = '视频加载失败，请退出后重试'
        replaceChildren(media, message)
      }
      return
    }
    if (theater) closeTheater()
    preview.classList.remove('is-fallback', 'is-card', 'is-inline')

    // 没有地址 / 宿主明确要卡片 / 形态本身不该内嵌 → 三条路都不挂预览元素。
    if (!src) {
      teardownMedia()
      preview.classList.add('is-fallback')
      replacePreview(buildFallback(fileFallbackText(shape)))
      return
    }
    if (viewType === 'Inline') {
      teardownMedia()
      preview.classList.add('is-inline')
      replacePreview(buildInline())
      return
    }
    if (shape === FILE_KIND.CARD || viewType === 'Card') {
      teardownMedia()
      preview.classList.add('is-card')
      replacePreview(buildCard())
      return
    }
    if (status === STATUS.ERROR) {
      teardownMedia()
      preview.classList.add('is-fallback')
      replacePreview(buildFallback(fileFallbackText(shape)))
      return
    }
    if (media && mediaKind === shape && mediaSrc === src) {
      if (videoEl) {
        const name = String(attrs().name || '未命名视频')
        const title = media.querySelector('.lark-doc-video-name')
        if (title.textContent !== name) {
          title.textContent = name
          media.querySelector('.lark-doc-video-pip-status span').textContent = name
        }
        videoEl.setAttribute('aria-label', String(attrs().name || '视频'))
      }
      replacePreview(media, true)
      return
    }
    teardownMedia()
    media = shape === FILE_KIND.VIDEO ? buildVideo(src) : buildFrame(src)
    mediaKind = shape
    mediaSrc = src
    if (shape !== FILE_KIND.VIDEO) status = STATUS.READY
    replacePreview(media)
  }

  /** 把一个元素放进预览区；`keep` 为真时不重排（同源同形态只更新属性）。 */
  function replacePreview(element, keep = false) {
    if (!keep) {
      while (preview.firstChild) preview.removeChild(preview.firstChild)
      preview.appendChild(element)
      return
    }
    if (preview.firstChild !== element) {
      while (preview.firstChild) preview.removeChild(preview.firstChild)
      preview.appendChild(element)
    }
  }

  /**
   * `token` → `src` 的换票（可选）。
   *
   * 本仓库没有飞书的预览 SDK，`src` 属性是 V1 的主路径；宿主真的只存 token 时，
   * 由适配层注入 `resolveFileUrl(token, node)` 换出直链。异步，且要防回调打穿已销毁的块。
   *
   * `attemptedToken` 是「同一个 token 只换一次」的闸门：Tiptap 在首次渲染后会再走一遍
   * `update()`，没有这道闸门就会对同一个 token 发两遍请求（也已经换过票的块不该再换）。
   * 需要重试一律走 `refresh()`。
   */
  function maybeResolveToken() {

    const token = attrs().token
    if (blockedByPolicy()) return
    if (safeFileUrl(attrs().src) || safeFileUrl(resolvedSrc) || !safeAttachmentId(token) || typeof resolveFileUrl !== 'function') return
    if (!allows('preview')) return
    if (attemptedToken === token && attemptedOwnerCurrent?.() !== false) return
    clearTimeout(resolutionRetry)
    attemptedToken = token
    const current = ++generation
    const ownerCurrent = extension?.options?.captureFileOwner?.()
    const assetOwnerCurrent = extension?.options?.captureFileOwner?.('asset')
    attemptedOwnerCurrent = ownerCurrent
    const currentResolution = () => {
      if (current !== generation) return false
      if (ownerCurrent?.() !== false) return true
      // Renewal may briefly suspend canView while the same actor is waiting for derivatives.
      const until = Date.now() + 3000
      const retry = () => {
        if (current !== generation || assetOwnerCurrent?.() !== true) return
        if (allows('preview')) maybeResolveToken()
        else if (Date.now() < until) resolutionRetry = setTimeout(retry, 150)
      }
      retry()
      return false
    }
    resolveTokenOnce(editor, token, resolveFileUrl, currentNode, ownerCurrent)
      .then((result) => {
        if (!currentResolution()) return
        const url = typeof result === 'string' ? result : result?.url
        const original = resolvedAddress(url)
        if (!original) {
          if (!allows('preview')) attemptedToken = null
          status = STATUS.ERROR
          syncPreview()
          return
        }
        resolvedSrc = url
        resolvedOwnerCurrent = extension?.options?.captureFileOwner?.('asset')
        if (kind() === FILE_KIND.VIDEO) {
          const seen = new Set([original])
          videoTracks = { chapters: result?.chapters, subtitles: result?.subtitles }
          resolvedVideoSources = {}
          for (const quality of ['480p', '360p']) {
            const source = result?.videoSources?.[quality]
            const address = resolvedAddress(source)
            if (!address || seen.has(address)) continue
            seen.add(address)
            resolvedVideoSources[quality] = source
          }
        }
        status = STATUS.LOADING
        syncFooter()
        syncPreview()
      })
      .catch(() => {
        if (!currentResolution()) return
        status = STATUS.ERROR
        syncPreview()
      })
  }

  function resetResolvedSource() {
    clearTimeout(resolutionRetry)
    status = STATUS.LOADING
    resolvedSrc = null
    videoTracks = null
    resolvedVideoSources = null
    resolvedOwnerCurrent = null
    attemptedToken = null
    attemptedOwnerCurrent = null
  }

  function syncAll() {
    if (resolvedOwnerCurrent?.() === false) resetResolvedSource()
    dom.setAttribute('data-block-type', 'file')
    syncAsyncBlockDomState(dom, attrs().asyncState)
    dom.setAttribute('data-view-type', attrs().viewType || 'Card')
    if (safeAttachmentId(attrs().token)) dom.setAttribute('data-token', attrs().token)
    else dom.removeAttribute('data-token')
    if (safeFileUrl(attrs().src)) dom.setAttribute('data-src', attrs().src)
    else dom.removeAttribute('data-src')
    if (blockedByPolicy()) dom.setAttribute('data-network-blocked', 'true')
    else dom.removeAttribute('data-network-blocked')
    // 原地址留在 DOM 上，宿主做「重新上传替换」时能从这里取回被拦下的地址。
    if (safeFileUrl(attrs().originalSrc)) dom.setAttribute('data-original-src', attrs().originalSrc)
    else dom.removeAttribute('data-original-src')
    syncFooter()
    syncPreview()
    syncBlockToolbar()
  }

  syncAll()
  maybeResolveToken()

  return {
    dom,
    update(newNode) {
      if (!newNode || !newNode.type || newNode.type.name !== currentNode.type.name) return false
      // 换源才复位状态机，否则上一份的 error 会粘住新文件。
      // src/token 两侧都归一到 null 再比，避免 schema 补默认值被误判成换源。
      const previousSrc = attrs().src || null
      const previousToken = attrs().token || null
      currentNode = newNode
      if (previousSrc !== (attrs().src || null) || previousToken !== (attrs().token || null)) {
        closeTheater()
        generation += 1
        resetResolvedSource()
      }
      syncAll()
      maybeResolveToken()
      return true
    },
    selectNode() { dom.classList.add('is-selected') },
    deselectNode() { dom.classList.remove('is-selected') },
    /** 播放器控件 / 下载链接 / iframe 里的事件都停在这里，不进 ProseMirror。 */
    stopEvent(event) {
      const target = event && event.target
      return Boolean(target && typeof target.closest === 'function' && target.closest(`[${UI_ATTR}]`))
    },
    ignoreMutation() { return true },
    destroy() {
      destroyed = true
      generation += 1
      clearTimeout(resolutionRetry)
      teardownMedia()
      disposeBlockToolbar()
      if (syncVideoTools) window.removeEventListener('resize', syncVideoTools)
      blockToolbarTips?.destroy()
      blockToolbarTips = null
      blockToolbar?.remove()
      blockToolbar = null
    },
    // 测试与宿主联调通道。
    status() { return status },
    kind() { return kind() },
    refresh() { attemptedToken = null; syncAll(); maybeResolveToken() },
    downloadUrl: effectiveSrc,
  }
}

export default createFileBlockNodeView
