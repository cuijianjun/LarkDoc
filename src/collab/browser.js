// Optional browser host entry: installed collaboration peers share the SDK's PM modules.
export * from './index'
// 浏览器宿主档是「全量便利档」（示例 element-demo 直接用），不参与分包：锚点编解码在这里补齐。
export { createYjsAnchorCodec, createEditorCommentAnchorCodec } from './anchors'
export { createDocumentSession } from '../session/DocumentSession'
