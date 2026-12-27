/**
 * 扩展装配入口。
 *
 * createLarkDocExtensions 是 schema 的唯一来源：这里决定文档 JSON 认识哪些
 * 节点、mark 和属性；config.features 开关在此映射为各 Tiptap 扩展的启停，
 * 关闭能力只隐藏入口，历史 JSON 仍可解析。
 *
 * P0-04 起本文件只做装配：块定义在 core/blocks/*.js，经 registry/blocks.js
 * 汇入；这里的扩展数组顺序逐项保持与拆分前一致 —— 顺序影响 schema 与
 * 插件优先级，schema 快照（test/fixtures/schema-v1.json）必须逐字节相同。
 */
import StarterKit from '@tiptap/starter-kit'
import { CharacterCount, UndoRedo } from '@tiptap/extensions'
import FileHandler from '@tiptap/extension-file-handler'
import { Details, DetailsSummary, DetailsContent } from '@tiptap/extension-details'
import Highlight from '@tiptap/extension-highlight'
import Placeholder from '@tiptap/extension-placeholder'
import Subscript from '@tiptap/extension-subscript'
import Superscript from '@tiptap/extension-superscript'
import { TableRow, TableCell, TableHeader } from '@tiptap/extension-table'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import TextAlign from '@tiptap/extension-text-align'
import { TextStyleKit } from '@tiptap/extension-text-style'
import Typography from '@tiptap/extension-typography'
import { safeUrl } from '../../core/documentOperations'
import { createNetworkPolicy } from '../../core/policy/network'
import { assertCollabRuntime } from '../../core/collabRuntime'
import { closeEditorHistory } from '../../core/editorHistory'
import { createUnfurlProvider, withUnfurlGate } from '../../core/embed/unfurl'
import { wrapContainerAllowed } from '../../core/blocks/container-depth'
import { imageUploadTasksExtension } from '../../core/media/image-upload-tasks'
import { IMAGE_MIME_ALLOWLIST } from '../../core/media/image-insert'
import { createImageUploadPlaceholder } from '../../ui/imageUploadPlaceholder'
import { isCommandEnabled } from './larkDocConfig'
import { imageUrlPasteExtension } from '../../core/blocks/image-paste'
import { blockClipboardExtension } from '../../core/blocks/block-clipboard'
import { LarkDocExternalDelete } from '../../core/blocks/external-delete'
import {
  LarkDocHeading, LarkDocOrderedList, LarkDocTable, Callout, Columns, Column, Formatting,
  LarkDocBlockId, LarkDocListItemNumber, LarkDocEmoji, LarkDocMention, LarkDocReminder, LarkDocBlockquote,
  LarkDocRevision, LarkDocRevisionBoundary, LarkDocRevisionTracker, LarkDocRevisionHighlight, LarkDocComment, UnknownBlock, codeExtension, imageExtension, mathExtension, documentExtension,
  FileBlock, WebEmbed, CardEmbed, Bookmark, LinkEmbed, CalendarEvent, Isv, Sheet, Poll, Bitable, ExternalBlock,
  Agenda, AgendaItem, AgendaTitle, AgendaContent,
} from '../../registry/blocks'

const LarkDocTaskItem = TaskItem.extend({
  addNodeView() {
    const createNodeView = this.parent()
    return props => {
      const nodeView = createNodeView(props)
      const checkbox = nodeView.dom.querySelector('input[type="checkbox"]')
      const closeHistory = () => { if (props.editor.isEditable) closeEditorHistory(props.editor) }
      // Keep native pointer and keyboard toggles as separate undo steps.
      checkbox.addEventListener('change', closeHistory, true)
      checkbox.addEventListener('change', closeHistory)
      return nodeView
    }
  },
})

const RuntimeFileHandler = FileHandler.extend({
  addStorage() { return { dropPoint: null } },
  addProseMirrorPlugins() {
    return (this.parent?.() || []).map(plugin => {
      for (const name of ['handlePaste', 'handleDrop']) {
        const original = plugin.props[name]
        if (original) plugin.props[name] = (...args) => {
          if (!this.options.isEnabled()) return false
          if (name === 'handleDrop' && this.storage) this.storage.dropPoint = { x: args[1].clientX, y: args[1].clientY }
          try { return original.apply(plugin, args) }
          finally { if (name === 'handleDrop' && this.storage) this.storage.dropPoint = null }
        }
      }
      return plugin
    })
  },
})

// prosemirror-history 的 depth 是软上限（额外容忍 20 组）。V1 要严格 100 组，
// 包装原 state.apply，保留原历史映射/选择书签，不另建历史栈；升级依赖时由真实事务测试守住。
const LarkDocUndoRedo = UndoRedo.extend({
  addProseMirrorPlugins() {
    return this.parent().map((plugin) => {
      const apply = plugin.spec.state.apply
      plugin.spec.state.apply = (tr, value, oldState, newState) => {
        const next = apply(tr, value, oldState, newState)
        const overflow = next.done.eventCount - 100
        if (overflow <= 0) return next
        let remaining = overflow
        let cut = 0
        next.done.items.forEach((item, index) => {
          if (item.selection && remaining-- === 0) {
            cut = index
            return false
          }
          return undefined
        })
        const done = Object.assign(Object.create(Object.getPrototypeOf(next.done)), next.done, {
          items: next.done.items.slice(cut), eventCount: 100,
        })
        return Object.assign(Object.create(Object.getPrototypeOf(next)), next, { done })
      }
      return plugin
    })
  },
})
const LarkDocStarterKit = StarterKit.extend({
  addExtensions() {
    return this.parent().map(extension => extension.name === 'undoRedo'
      ? LarkDocUndoRedo.configure(this.options.undoRedo) : extension)
  },
})

const LarkDocCharacterCount = CharacterCount.extend({
  addProseMirrorPlugins() {
    // 官方 filter 持有本次 options；只更新该 limit，保留插件、光标与正文历史。
    this.storage.setLimit = (limit) => { this.options.limit = limit > 0 ? limit : 0 }
    return this.parent()
  },
})

// P1-05：setDetails 命令层深度守卫——折叠块套在已达上限的容器链里时拒绝（纯 wrap 语义，无拆引用分支）。
const LarkDocDetails = Details.extend({
  addCommands() {
    const parentCommands = this.parent?.() ?? {}
    return {
      setDetails: (...args) => (props) => {
        const { from, to } = props.state.selection
        if (!wrapContainerAllowed(props.state, from, to, 1)) return false
        return parentCommands.setDetails?.(...args)?.(props) ?? false
      },
    }
  },
})

// 工厂不加载 Vue 单文件组件，可在无 DOM 的 Node 14 中检查 schema。
export function createLarkDocExtensions(options = {}) {
  const enabled = (name) => options.config?.features?.[name] !== false
  const imagesEnabled = () => options.getImageOptions?.()?.enabled ?? isCommandEnabled(options.config, 'image', 'images')
  /**
   * 出网策略的**唯一实例**（P3-06）：粘贴过滤（`document.js` 的 `transformPastedHTML`）、
   * 载入降级（`LarkDocEditor.setContent`）、内嵌网页闸门、卡片抓取闸门共用它。
   *
   * core 不 import 策略 —— 判定实现与「谁是策略」解耦，三端换一套只需换注入的东西：
   * 这里做「策略 → 闸门」的转换，core 只收 `canEmbed` 谓词 / `allows` 谓词。
   * 默认档是 `open`，两个闸门都**不接线**，行为与 P3-05 逐字节一致。
   */
  const network = createNetworkPolicy(options.config?.network)
  const gated = network.mode !== 'open'
  const unfurl = typeof options.unfurlProvider === 'function' ? createUnfurlProvider(options.unfurlProvider) : options.unfurlProvider || null
  const gatedUnfurl = gated ? withUnfurlGate(unfurl, network.allows) : unfurl
  /**
   * 协同模式（P6a）：宿主传 `collab = { extensions, isRemoteTransaction }`，
   * 两处行为因此改变 —— 别的什么都不动：
   *   ① `undoRedo` 关掉。协同下撤销必须只看自己（§5.7.2-2），
   *      由 `Y.UndoManager(trackedOrigins: [本地 origin])` 接管，两套栈并存会互相打架；
   *   ② 远端事务不补 blockId（§5.7.2-1，实现在 core/blocks/document.js）。
   * 非协同宿主（绝大多数）拿到的是 `null`，行为与 P5 逐字节一致。
   */
  const collab = options.collab && typeof options.collab === 'object' ? options.collab : null
  assertCollabRuntime(collab)
  const collabExtensions = collab && Array.isArray(collab.extensions) ? collab.extensions : []
  return [
    // blockquote 换成自有 LarkDocBlockquote（P1-01：quote_container 兼容读取），
    // schema 规格与 StarterKit 内置版逐字节一致（content: 'block+' 容器），
    // 仅追加 parseHTML 规则；位置紧随 StarterKit，命令与 inputRule 原样继承。
    LarkDocStarterKit.configure({ undoRedo: collab ? false : { depth: 100, newGroupDelay: 800 }, trailingNode: { notAfter: ['documentSegment'] }, heading: false, codeBlock: false, orderedList: false, blockquote: false, link: { openOnClick: false, autolink: true, isAllowedUri: (url) => safeUrl(url), HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } } }),

    // 协同扩展紧跟 StarterKit：`Collaboration` 要接管 doc 的 transaction 过滤，
    // 排在业务块之前才能先看到远端 update。空数组时展开为「没有变化」。
    ...collabExtensions,
    LarkDocBlockquote,
    LarkDocHeading, LarkDocOrderedList, codeExtension(options.config, options.canCopy), imageExtension(options.resolveImageFile, options.getImageOptions, gated ? network.allows : null),
    // P2-04：文件 / 视频块紧跟在图片之后——两者是同层原子块，schema 顺序沿用
    // 「图片 → 文件」的落位直觉；关掉 features.files 只藏入口，节点仍在 schema 里，
    // 历史 JSON 照样解析（P0-04 约定）。
    FileBlock.configure({ resolveFileUrl: options.resolveFileUrl || null, allowFileAction: options.allowFileAction || null, getVideoActions: options.getVideoActions, captureFileOwner: options.captureFileOwner || null }),
    // P3-01：内嵌网页紧跟文件块——同为「外部内容占位」的同层原子块。
    // `canEmbed` 是出网策略闸门（P3-06 接线）：offline / allowlist 下返回 false 的
    // src 连 iframe 都不造（`STATUS.BLOCKED`），有 poster 就只显示快照图。
    // 宿主显式传 `canEmbed` 时以宿主为准（自备一套判定）；`open` 档不接线，
    // 保持 P3-01 的「不干预」。
    // 桥回调（标题回写 / 嵌入内容存盘）也走这里注入，core 不认识宿主。
    WebEmbed.configure({
      canEmbed: options.canEmbed || (gated ? (src) => network.allows(src) : null),
      sandbox: options.embedSandbox || null,
      allow: options.embedAllow || null,
      bridgeTimeout: options.embedBridgeTimeout,
      onSetTitle: options.onEmbedTitle || null,
      onSave: options.onEmbedSave || null,
    }),
    // P3-04：卡片块紧跟内嵌网页——同为「外部内容占位」，区别在渲染方式（DOM / iframe）。
    // `onAction` 是动作冒泡通道（编辑器不持 token，跳转与提交都由宿主决定）；
    // `providers` 为 null = 全认，宿主声明后未列出的 providerId 才降级成占位卡。
    CardEmbed.configure({
      onAction: options.onEmbedCardAction || null,
      providers: options.embedProviders || null,
    }),
    // P3-05：网页卡片紧跟卡片块——同样的 chrome，不同的事（一张固定的 URL 卡）。
    // `unfurl` 是第 6 个可选 provider（09 §265）：不传就降级成「URL + 域名标题」，
    // **不阻塞任何能力**；`onOpen` 交出「点了去哪」的决定权，不传就自己 `window.open`。
    // P3-06：抓取同样过出网闸门 —— 被拦的地址不进宿主函数（offline 下零外部请求）。
    Bookmark.configure({
      unfurl: gatedUnfurl,
      canLoadMedia: gated ? (src) => network.allows(src) : null,
      onOpen: options.onBookmarkOpen || null,
    }),
    LinkEmbed.configure({
      canEmbed: options.canEmbed || (gated ? (src) => network.allows(src) : null),
      canLoadMedia: gated ? (src) => network.allows(src) : null,
      sandbox: options.embedSandbox || null,
      allow: options.embedAllow || null,
      unfurl: gatedUnfurl,
    }),
    // P4-02b：日程卡片紧跟网页卡片 —— 同为「引用外部对象」的同层原子块（一块只存
    // `eventId` + 允许过期的快照）。`onJoin` 是「加入日程」按钮的通道：不传就是个
    // 不响的按钮（飞书点下去也是零视觉变化，02 §26 ④ 主动留白）；`refetch` 只作为
    // NodeView `refresh()` 的显式刷新通道，**不自动拉**（快照允许过期）。
    CalendarEvent.configure({
      onJoin: options.onCalendarEventJoin || null,
      refetch: options.calendarEventRefetch || null,
      getRuntimeOptions: options.getCalendarEventOptions || null,
    }),
    // P4-04：文档小组件紧跟日程卡片 —— 同为「外部对象引用」的同层原子块，区别在它一个
    // 节点背两种形态（目录导航 / 按钮，`kind` 分叉）。两个回调都是**宿主能力通道**：
    // `onIsvButtonAction` 管「创建副本 / 关注文档更新」（core 不认文档系统，不自己发明）；
    // `onIsvCatalogJump` 管目录项跳转（不传就自己 scrollIntoView，④-5 实测行为）。
    Agenda.configure({ isEnabled: options.isAgendaEnabled || (() => isCommandEnabled(options.config, 'agenda', 'insert')) }), AgendaItem, AgendaTitle, AgendaContent,
    Isv.configure({
      onButtonAction: options.onIsvButtonAction || null,
      onCatalogJump: options.onIsvCatalogJump || null,
      getRuntimeOptions: options.getIsvOptions || null,
    }),
    // P5-02：电子表格紧跟文档小组件 —— 同为「落在正文里的独立块」，区别在它画 canvas
    // （§25 ④ 的像素直方图就是它的绘制契约）。两个回调都是可选宿主通道：
    // `onMenu` 管悬停手柄点击（不传 = 手柄只有视觉，点了不响，同飞书 §26 ④ 的留白口径）；
    // `onScroll` 管横向滚动通知（不传 = 滚动纯本地，不进文档、不产生 transaction）。
    Sheet.configure({
      onMenu: options.onSheetMenu || null,
      onScroll: options.onSheetScroll || null,
    }),
    // P5-03：投票块紧跟电子表格 —— 同为「落在正文里的独立块」，区别在它自己持有本地
    // 状态机（标题 / 选项 / 三开关 / 发布 / 投票）并把结果写回 `attrs.poll`。
    // 两个回调都是可选宿主通道：`onMenu` 管 header 标签行的点击（V1 不自己开菜单）；
    // `onVote` 管投票落地后的通知（不传 = 票数只存本地，不发请求）。
    Poll.configure({
      onMenu: options.onPollMenu || null,
      onVote: options.onPollVote || null,
    }),
    // P5-04：多维表格紧跟投票块 —— 同为「落在正文里的独立块」，区别在它自己持有 5 种视图
    // （表格 / 看板 / 甘特图 / 画册 / 关联），切视图写回 `attrs.bitable.view`。
    // 两个回调都是可选宿主通道：`onMenu` 管悬停手柄 / footer 菜单的点击（V1 只转交，
    // 编辑器不认识宿主的块菜单面板）；`onChange` 管切视图后的通知（不传 = 视图只存本地）。
    Bitable.configure({
      onMenu: options.onBitableMenu || null,
      onChange: options.onBitableChange || null,
    }),
    LarkDocDetails.configure({ persist: true }), DetailsSummary, DetailsContent,
    Callout.configure({ onEmojiClick: options.onCalloutEmoji }), Columns.configure({ isEnabled: options.isColumnsEnabled || (() => enabled('columns')) }), Column, Formatting, LarkDocBlockId, LarkDocListItemNumber, Highlight.configure({ multicolor: true }),
    TaskList, LarkDocTaskItem.configure({ nested: true }), TextAlign.configure({ types: ['paragraph', 'heading'] }),
    // P4-02a：日期提醒紧跟提及之后 —— 同为「行内小物件」，但它是 **mark**（挂在文本上，
    // 文案即 chip 文字），不是 atom。位置放这里只为可读性：mark 注册在 schema.marks 里，
    // 顺序只影响 fixture 字节，不影响行为。
    // P4-06：修订建议紧跟日期提醒 —— 同为 **mark**。挂上它只改 DOM 外观（两层 span +
    // 下划线 / 删除线），不拦截任何命令；真正「键入即落标记」的跟踪在
    // core/revision/tracker.js（suggest 模式才接线），「接受 / 拒绝」在
    // core/revision/commands.js，这里只管注册。
    TextStyleKit, Subscript, Superscript, Typography, LarkDocEmoji, LarkDocMention, LarkDocReminder,
    // P6b-01：评论 mark 与修订同层注册（两者都是「挂在文本上的标记」）。它只带
    // `threadId`，不落位置 —— 位置是块内相对偏移，由 `core/comments/anchor.js` 管。
    // 注册进 schema 才有 `setComment` 命令，正文高亮与面板连线才成立。
    LarkDocRevision, LarkDocRevisionBoundary, LarkDocComment, UnknownBlock,
    // 17 §17.5 的 tier C / P3 批次（11 块族 / 22 个官方 type）紧跟未知块 —— 同为
    // 「认不出或接不上的外部内容」的降级形态：unknownBlock = 认不出，
    // externalBlock = 认得出但没接服务。目录与能力判定在 core/embed/external-block.js，
    // 载入降级映射在 core/documentOperations.js，这里只管注册进 schema。
    ExternalBlock,
    // 17 §17.5：删除 externalBlock 的键位收口到 `BlockModuleAPI.remove`（优先级 1001，
    // 抢在 baseKeymap 的 deleteSelection / joinBackward 之前）。它不产生节点、不改 schema，
    // 只加一组键盘处理，所以放在 schema 相关的节点之后不影响快照。
    LarkDocExternalDelete,
    // 修订的运行时：`tracker` 只在宿主把 storage.active 打开（suggest 模式）后拦截键入 /
    // 退格并补 mark，其余模式零行为；`highlight` 只画激活态那一条的底色。
    LarkDocRevisionTracker.configure({ isRemoteTransaction: collab && collab.isRemoteTransaction }), LarkDocRevisionHighlight,
    LarkDocCharacterCount.configure({ limit: options.maxLength > 0 ? options.maxLength : 0, autoTrim: false, textCounter: (text) => Array.from(text).length }),
    imageUploadTasksExtension(createImageUploadPlaceholder),
    RuntimeFileHandler.configure({
      isEnabled: imagesEnabled,
      allowedMimeTypes: IMAGE_MIME_ALLOWLIST, consumePasteEvent: true,
      onPaste: (editor, files) => { if (imagesEnabled() && editor.isEditable && options.onImageFiles) options.onImageFiles(files, editor.state.selection.from, 'paste') },
      onDrop: (editor, files, pos) => { if (imagesEnabled() && editor.isEditable && options.onImageFiles) options.onImageFiles(files, pos, 'drop', editor.storage?.fileHandler?.dropPoint) },
    }),
    // P2-03：没有文件、只有一个图片地址的粘贴走这里（见 core/blocks/image-paste.js）。
    blockClipboardExtension({ canCopy: options.canCopy, onError: options.onError, filterDocument: network.applyDocument }),
    imageUrlPasteExtension({ enabled: imagesEnabled, onImageFiles: options.onImageFiles }),
    mathExtension('inlineMath', options.onError, options.getMathOptions || (() => ({ enabled: enabled('math') }))), mathExtension('blockMath', options.onError, options.getMathOptions || (() => ({ enabled: enabled('math') }))),
    LarkDocTable.configure({ resizable: true, cellMinWidth: 50, canInsert: () => enabled('tables') }), TableRow, TableCell, TableHeader,
    Placeholder.configure({ placeholder: (options.config && options.config.text && options.config.text.placeholder) || '输入正文，或输入 / 插入内容' }),
    documentExtension({ ...options, isRemoteTransaction: collab && collab.isRemoteTransaction }, network),
  ]
}

export { applyLineStartMarker } from '../../registry/blocks'
