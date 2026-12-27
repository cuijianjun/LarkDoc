# 协同服务端契约

::: warning 源码开发参考
本仓库构建提供 `lark-doc/collab` 和 `lark-doc/collab/anchors`。标准 SDK 与宿主共享协同依赖，Windows 私有 SDK 在打包时预编译这些依赖。实时同步需连接独立的协同服务。常规接入请看[会话与权限](/guide/collaboration)。
:::

lark-doc 的协同服务端是**独立 package `@lark-doc/collab-server`**（独立仓库、独立发布），不在本仓库。本页是它的**实现契约**：任何满足本契约的服务端（自研或第三方）都能驱动 lark-doc 客户端，客户端代码只对契约编程。

本仓库只保留三样：① 客户端入口 `lark-doc/collab`（`src/collab/index.js`）；② 本契约文档；③ e2e 里用第三方 `@hocuspocus/server` 起内存实例。

## 产物矩阵：打包器子入口（UMD 刻意不发）

`09 §3.6` 原本列了四个入口，第四个 `dist/lark-doc-collab.umd.min.js`（CDN 协同）
**决定不实现**，原因只有一条：

> UMD 协同产物按「只 external `yjs`、其余内联」做出来，会自带一份 `@tiptap/core`
> 与 `prosemirror-*`。而 CDN 用户手里已经有一份 `lark-doc-element.umd.min.js`（它也内联了
> 同一批包）。两份共存时：`Node`/`Slice` 的 `instanceof` 失效，`ySyncPluginKey` 也不是
> 同一个对象 —— 现象是「连上了、peer 数正常、正文永不同步」，且只在生产环境出现。

协同的本质是「把扩展注册进**宿主已有的那个编辑器**」，所以协同产物必须是**引用**
宿主实例的薄层，而不是自带一份实现。公开 ESM/CJS 子入口外置全部依赖，由宿主解析并共享实例，
UMD 做不到 —— tiptap 家族不发 UMD 包，没有全局对象可引用。

因此：

| 场景 | 用什么 |
| --- | --- |
| 有打包器的宿主（Vue2/Vue3/React/vite/webpack） | `import ... from 'lark-doc/collab'`（由宿主解析 ESM/CJS 子入口） |
| 纯 CDN `<script>` + `lark-doc-element` | 暂不支持协同；要做的话正确形态是「element 产物内建协同」，属新 API，另行决策 |

## 协议版本

- 契约版本常量：`COLLAB_PROTOCOL_VERSION = 1`（`import { COLLAB_PROTOCOL_VERSION } from 'lark-doc/collab'`）。
- 握手时**双向校验**：客户端与服务端各自上报版本，不一致 → 客户端抛 `E_PROTOCOL_MISMATCH`，**不回退、不静默、不半连**。
- 破坏性协议变更走 `/2` 新版本，不做兼容层。

## 客户端入口（P6a 已实现）

产物为 `dist/lark-doc-collab.esm.js` 与 `dist/lark-doc-collab.common.js`，通过 `lark-doc/collab` 引入。
公开 npm 版的 yjs / `@tiptap/extension-collaboration` / `@hocuspocus/provider` **全部是 external**：
产物里只有本仓库自己的代码，运行时由宿主提供。这不是为了省体积，是正确性 ——
协同扩展要注册进宿主的编辑器，`@tiptap/core` 与 `prosemirror-*` 必须是同一个模块实例
（两份 prosemirror-model 会让 `Node`/`Slice` 的 `instanceof` 全线失效）。

```ts
import {
  Yjs, createCollabExtensions, createHocuspocusBridge, createCommentAnchors, isRemoteTransaction,
  COLLAB_PROTOCOL_VERSION, COLLAB_CONTENT_FIELD,
} from 'lark-doc/collab'

createCollabExtensions({ ydoc, provider?, user? }) // → [Collaboration, CollaborationCaret?]
createHocuspocusBridge({ url, documentId, token?, ...callbacks }) // → { ydoc, provider, destroy }
createCommentAnchors({ ydoc, type? })              // Y.RelativePosition 编解码（UI 在 P6b）
isRemoteTransaction(tr)                            // core 只认这个谓词
```

接评论面板的宿主还要多引一行按需子入口（不接评论就不用引，主入口不含这段坐标编解码）：

```ts
import { createYjsAnchorCodec, createEditorCommentAnchorCodec } from 'lark-doc/collab/anchors'
```

签名与从 `lark-doc/collab` 导出时逐字一致；两者只是换个入口加载。

正文所在的 fragment 名统一走 `COLLAB_CONTENT_FIELD`（值为 `default`，与
`@tiptap/extension-collaboration` 的默认 `field` 一致）。**写错名字的症状是「连上了、
peer 数正常、正文永远空白」**——它会另建一份 fragment，所以这个常量只允许一个出处。

宿主侧最小接法（Vue 2）：

```js
import { Yjs, createCollabExtensions, isRemoteTransaction } from 'lark-doc/collab'
import { HocuspocusProvider } from '@hocuspocus/provider'

const ydoc = new Yjs.Doc({ gc: false })          // gc:false 是硬要求（评论锚点用相对位置）
const provider = new HocuspocusProvider({ url, name: documentId, document: ydoc })
const collab = {
  extensions: createCollabExtensions({ ydoc, provider, user: { name, color } }),
  isRemoteTransaction,
}
// <LarkDocEditor :collab="collab" />
```

公开 npm 版与宿主共享 Yjs。使用 `lark-doc/collab` 导出的 `Yjs` 创建 `Y.Doc`，或确认宿主的 `yjs` 与 SDK 解析到同一个模块实例。内网 `0.14.6-intranet.1` 自带依赖，可从 SDK 导出创建文档，也可用 `createHocuspocusBridge` 创建文档与 Provider。

不同物理副本的 Yjs 即使版本相同也不能混用；同一物理包的 ESM/CJS 加载也可能产生不同实例，仅统一模块格式不足以保证身份一致。`ydoc` 必须是协同入口实际运行时的真实 `Y.Doc`，不能用形似对象绕过检查。接入自建 Provider 时也需验证它与 SDK 共享 Yjs 实例。

`collab` 通道做两件事：透传扩展；**协同下不传 `content`**（初始正文只由首个客户端播种一次）。
撤销不需要额外接线：`@tiptap/extension-collaboration` 自带 `undo`/`redo` 命令与
`yUndoPlugin`（内部 `Y.UndoManager`，只跟踪本地 origin），
所以协同模式下 `StarterKit` 的 `undoRedo` 必须关掉——两套栈并存会互相打架。

## 本仓库的验收（`test/collab/`）

| 文件 | 验什么 |
| --- | --- |
| `converge.test.js` | C1–C9 收敛行为：两个独立 Y.Doc 之间直接投递 update，把「线」抽掉只留协议 |
| `hocuspocus-wire.test.js` | 真 WebSocket：起第三方 `@hocuspocus/server` 内存实例、随机端口，验 sync / 增量 / 断线重连 / 鉴权失败 |
| `../unit/collab-policies.test.js` | B22 UI 状态、B23 离线快照、B24 capability 交集、首次播种、协议校验（纯函数） |

## 服务端契约

| 项 | 契约 |
| --- | --- |
| 传输 | WebSocket，Hocuspocus 兼容协议（`@hocuspocus/server` 可直接满足） |
| 文档键 | `documentId` 由宿主给（建议 `<workspaceId>/<docId>`），服务端只当**不透明字符串**，不做解析 |
| 落盘格式 | 键 = `documentId`，值 = `Y.encodeStateAsUpdate` 二进制，与 Yjs 小版本解耦；具体存储由服务端负责 |
| 鉴权 | `onAuthenticate({ token, documentName })` → `{ user: { id, name, color }, capabilities }`；失败直接拒连 |
| 只读双保险 | `capabilities.canEdit === false` 时**服务端也要拒写**——客户端 `setEditable(false)` 只是 UI，双保险才算数 |
| 版本快照 | HTTP 形状：`POST /documents/:id/snapshots`、`GET /documents/:id/snapshots/:sid`，返回二进制 + 元信息；编辑器只消费，不实现 |
| 播种 | 空文档首次连接由服务端播种初始状态；同一文档多个客户端进入，初始正文只出现一次 |

## 评论锚点边界

评论 anchor 用 `Y.RelativePosition`（要求 `new Y.Doc({ gc: false })`）+ `blockId` 双保险，不用瞬时 from/to 坐标；并发编辑下锚点不漂移。

## 嵌入块协同边界（C9）

iframe 里的运行时归那个 app 管：两端 iframe 各自独立加载、不互相驱动；编辑器只同步「打开它的钥匙」（`providerId` / `src` / `title` / `height` 等 attrs），`src` 冲突以最后写入为准。若嵌入应用自身支持多人协同（如 Luckysheet），多人同时编辑由它负责——编辑器**不假装**替它做协同。

## 开发联调（本仓库 e2e）

```js
// 仅 test/ 下允许出现；CI 断言 hocuspocus 不得泄漏到 src/
import { Server } from '@hocuspocus/server'
const server = new Server({ port: 0, extensions: [] }) // 内存实例、随机端口
```

## 部署（nginx 反代）

```nginx
location /collab {
  proxy_pass http://127.0.0.1:9010;
  proxy_set_header Upgrade $http_upgrade;   # WebSocket 升级
  proxy_set_header Connection "upgrade";
  proxy_read_timeout 3600s;                  # 长连接不断
}
```

## 服务端代码为什么不在本仓库

1. Node 版本不同：本仓构建链 Node 14，服务端 18+；
2. 发布节奏不同：客户端跟版本走，服务端跟部署走；
3. 服务端要接 Postgres / Redis / 鉴权 / 多实例，属运维领域——塞进来会污染本仓 `files` 白名单与 CI。

边界靠 CI 守：`hocuspocus/server` 只准出现在 `test/`，出现第二个位置就红（`scripts/check-architecture.js` 断言）。


文档软删除后，业务 metadata 流继续提供当前受权的回收站状态，编辑正文隐藏，原 Y.Doc/pending 保留。明确的 `deleted → active` 推送才触发 Session 的受保护 `connect()`；宿主 collaboration 端口可调用 bridge 的 `resumeAuthorization()`，以新票据恢复曾因认证超时/续票次数限制隔离的连接。该显式入口不清 pending/receipt、不重发 UPDATE，epoch/receipt/数据损坏隔离仍拒绝恢复。普通自动续票仍使用原 `connect()`，保留三次/15 秒的失败封顶。
