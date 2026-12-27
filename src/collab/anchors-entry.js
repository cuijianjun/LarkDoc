/**
 * 评论锚点按需子入口（P6b / 09 §5.7.2-8）。
 *
 * 为什么单独一条子入口：主入口 `lark-doc/collab` 只该装「进页面就要用」的东西
 * —— 建编辑器、连 provider、恢复离线队列。锚点坐标系是**接了评论才用**的，
 * 不接评论的宿主不该为它付费，而接了评论的宿主多 import 一行就拿全。
 * 签名与从主入口导出时逐字一致：`lark-doc/collab/anchors`。
 *
 * 注意：两个编解码都要真实 `Y.Doc`，`createEditorCommentAnchorCodec` 还靠
 * `ySyncPluginKey` 的 mapping 跨段落转换；块内锚点的 `resolve` / `locate`
 * 由评论宿主提供，别在这里再包一层坐标转换。
 */
export { createYjsAnchorCodec, createEditorCommentAnchorCodec } from './anchors'
