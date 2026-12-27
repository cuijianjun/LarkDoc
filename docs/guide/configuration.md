---
outline: 2
---

# 配置总览

第一次接入，先到[示例中心](/examples/)选好环境，准备 SDK 和容器。之后按本页配置，复杂功能在需要时再展开查。

## 先用这段配置 {#最常用的一段}

```js
const doc = new LarkDoc({
  element: '#editor',
  title: '未命名文档',
  content: '<p>开始编辑</p>',
  storage: 'none',
  onUpdate: ({ json }) => {
    console.log(json) // 换成应用自己的保存逻辑
  },
})
```

浏览器草稿默认关闭。单机可显式使用 `storage: 'local'`，同时提供稳定的 `storageNamespace` 和 `documentId`。有账号的接入可使用会话中的 `tenantId`、`user.id` 和 `documentId`。应用的持久化 Provider 继续支持独立配置。

### 外部应用预览

电子表格、多维表格、画板/思维导图/流程图/UML、子页面列表/知识库动态、Jira/Meego 和订阅号文章入口只插入链接预览卡片，点击卡片跳转真实应用。应用内编辑和协同由对应业务系统处理。旧 `sheet`、`bitable` 和企业 `cardEmbed` 节点继续兼容读取。

后端已有链接与预览信息时直接插卡；只给链接时，现有 `unfurlProvider(url)` 可异步返回 `{ title, desc, cover, favicon }`。抓取失败保留可跳转的简卡，不丢链接。媒体仍受编辑器网络策略约束。

正文内的飞书或 Lark 电子表格和多维表格直达链接，可由 `DocumentSession` 的 `providers.appPreview` 提供悬浮预览。该函数接收 `{ url, kind, tenantId, documentId, principalId, signal }`，其中 `kind` 表示链接的应用类型，值为 `sheet` 或 `bitable`。宿主应按本次请求的真实登录会话核验源文档及目标资源权限，并保留 URL 指定的数据表和视图。会话字段仅用于绑定上下文，最终授权由服务端完成。

- 看板返回 `{ status: 'ready', kind: 'board', updatedAt, columns }`，列使用 `{ title, cards: string[] }`。
- 表格返回 `{ status: 'ready', kind: 'table', updatedAt, headers, rows }`，单元格支持文本、数字、布尔值和 `null`。`updatedAt` 使用目标系统返回的带时区 ISO 时间。
- 目标拒绝访问时返回 `{ status: 'denied' }`。缺少可用预览时返回 `{ status: 'unavailable' }`。请求出错时可抛出异常，切换引用或收起卡片时 SDK 会中止旧请求。预览请求受编辑器网络策略约束，预览内容只在悬浮周期内持有。

```js
doc.getEditor().commands.setBookmark({
  appKind: 'bitable', // sheet / whiteboard / mindMap / flowChart / umlDiagram / folderManager / wikiRecent / jiraIssue / jiraFilter / meegoView / meegoDetail / subscribeArticle
  url: application.url,
  title: application.title,
  desc: application.summary,
  cover: application.previewImage,
})
```

这些入口统一受 `features.insert` 与 `commands.disabled/allow` 控制，不会因链接域名匹配播放器而插入 iframe。同步块和转子文档仍不提供入口。
离开页面时调用 `doc.destroy()`。Vue、React 等环境的创建和销毁位置，见对应环境的完整示例。

## 按要做的事查配置

| 你要做什么 | 入口与配置 |
| --- | --- |
| 读取或保存正文 | `onUpdate`、`getJSON()`，见[实例与事件](/guide/instance)。 |
| 上传图片到服务器，再用返回地址插图 | `uploader.action`、`response` 与回调，见[上传器](/blocks/uploader)。 |
| 减少工具栏按钮 | `toolbarKeys` / `toolbarExcludes`，见[工具栏配置](/guide/toolbar)。 |
| 开关 AI、图表等功能 | `features`，展开下方[功能开关](#features-能力开关)。 |
| 打开/隐藏版本历史入口，调自动记录频率 | `features.versionHistory` + `autoSnapshot`，见[版本历史](#versionhistory-版本历史)。 |
| 设置只读、修订或阅读模式 | `readonly` / `modes`，见[视图模式](/blocks/view-modes)。 |
| 限制导入或导出格式 | `importExport`，见[导入导出](/blocks/import-export)。 |
| 设置右下角问号菜单 | `help` 控制开关、菜单和点击回调，展开下方[帮助菜单](#help)。 |
| 接入协同、权限与评论 | 见[协同与权限](/guide/collaboration)。 |

## 保存区块为模板

六点菜单保留「保存为模板」。传入 `onSaveTemplate({ name, content, html, documentId, blockId, signal })` 接应用自己的保存服务；`content` 为可独立载入的 Tiptap 文档，`html` 保留区块格式，两者均不带来源区块 ID。保存成功必须返回 `{ id: '实际保存的模板标识' }`，拒绝或抛错会显示失败并允许重试。取消、换文档或权限变化会中止 `signal`，服务端也应处理取消和重复请求。

应用将已保存模板作为 `templates: [{ id, label, html }]` 传入，或用 `doc.patchProps({ templates })` 更新，即可在「插入 → 模板 → 更多模板」预览、再次插入。未配置回调时入口保留并明确禁用；同步块和转子文档不提供入口。

## 完整参数参考

以下按需展开。配置仍传给 `new LarkDoc({ ... })`；关闭能力会阻止新操作，已有 JSON 内容仍可打开。

<span id="顶层配置"></span>

:::: details 基本参数

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `element` | 必填 | 挂载容器，CSS 选择器或 `HTMLElement`。 |
| `content` | `''` | 初始内容，HTML / Tiptap JSON / DocumentRecord 都行。 |
| `title` | `'未命名文档'` | 文档标题。 |
| `placeholder` | `'输入正文，或输入 / 插入内容'` | 空文档提示。 |
| `readonly` | `false` | 只读模式。 |
| `theme` | `'light'` | 主题。 |
| `storage` | `'none'` | `'local'` 启用有作用域的草稿及本地快照，按 IndexedDB、localStorage、内存顺序降级。 |
| `storageNamespace` / `tenantId` | — | 单机命名空间，或账号模式下的租户 ID。均需搭配稳定的文档 ID。 |
| `autofocus` | `false` | 挂载后自动聚焦。 |
| `contentFormat` | `'auto'` | 旧数据归一化：`'auto'` / `'vditor'` / `'html'`，见[旧数据导入](/guide/vditor-import)。 |
| `toolbarKeys` / `toolbarExcludes` | - | 工具栏白名单 / 黑名单，见[工具栏配置](/guide/toolbar)。 |
| `features` | 除 `versionHistory` 和 `shortcutHelp` 默认关闭外，其余默认开启 | 能力开关，见下表。 |
| `autoSnapshot` | 跟随 `features.versionHistory` | 版本历史自动记录，见[版本历史](#versionhistory-版本历史)。 |
| `uploader` | 内置本地读取 | 图片上传钩子，见[上传器](/blocks/uploader)。 |
| `uploadFile` | 回落到当前 `uploader` 自定义函数 | 附件函数或分片配置对象，见[附件上传](/blocks/uploader#附件上传)。 |
| `ai` | 内置 Mock | AI 服务接管，见 [AI 组件](/blocks/ai)。 |
| `network` | `{ mode: 'open' }` | 出网策略，见[网络策略](/blocks/network)。 |
| `mode` / `documentId` / `user` / `capabilities` | - | 会话与权限，见[协同与权限](/guide/collaboration)。 |
| `collaboration` / `authorization` / `versioning` / `comments` | - | 五大 Provider 快捷注入。 |
| `onReady` / `onUpdate` / `onSave` / `onError` / `onDestroy` | - | 生命周期回调，见[实例与事件](/guide/instance)。 |

::::

<span id="features-能力开关"></span>

:::: details 功能开关（features）

`features: { ai: false }` 就关掉 AI 入口。键名全表：

| 键 | 对应能力 | 键 | 对应能力 |
| --- | --- | --- | --- |
| `history` | 撤销 / 重做 | `search` | 查找替换 |
| `headings` | 标题 | `outline` | 目录 |
| `marks` | 行内格式 | `folding` | 折叠块 |
| `textStyle` | 文字样式 | `blockHandle` | 块句柄 |
| `blockStyle` | 段落样式 | `blockDrag` | 块拖拽 |
| `tables` | 表格 | `ai` | AI 组件 |
| `images` | 图片 | `viewModes` | 视图模式 |
| `codeBlocks` | 代码块 | `shortcuts` | 正文编辑快捷键 |
| `shortcutHelp` | 快捷键帮助（默认关） | `mention` | 正文 @ 提及 |
| `math` | 数学公式 | `insert` | 插入菜单 |
| `emoji` | 表情 | `persistence` | 草稿持久化 |
| `templates` | 模板 | `importExport` | 导入导出 |
| `callouts` | 高亮块 | `diagram` | 图表（mermaid） |
| `columns` | 分栏 | `versionHistory` | 版本历史入口（默认关） |
| `translation` | 文档翻译（六点菜单、划词、表格选区、AI 面板） | | |

`features: { translation: false }` 隐藏文档翻译入口，其他 AI 操作仍可用。

正文输入 `@` 可检索用户、群组和文档。宿主可提供 `mentionSource`，接入远端授权时按当前身份过滤候选。将 `features.mention` 或 `features.insert` 设为 `false` 可关闭新增提及，已有提及保留。将 `features.translation` 设为 `false` 可关闭翻译。

::::

<span id="几组高频配置"></span>

<span id="autosave-自动保存"></span>

:::: details 自动保存：浏览器草稿

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 默认开。改完正文后 `delay` 毫秒落一次草稿。 |
| `delay` | `650` | 防抖毫秒；`0` = 每次改动立刻存。填负数 / NaN 会回落到 650。 |

两种「关」不一样，别混：

- `autosave.enabled: false` → 停止编辑后的防抖保存；手动保存、离页及销毁时的最后一次草稿保存仍可用；
- `features.persistence: false` 或 `storage: 'none'` → 整套持久化下线，不读草稿也不写。

构造期、运行时、声明式三条入口配置的是同一份状态：

```js
// 1) 构造期
const doc = new LarkDoc({ element, autosave: { enabled: true, delay: 1200 } })

// 2) 运行时热更（不重建实例、不丢光标与选区）
doc.setAutoSave({ enabled: false })      // 关掉自动落盘
doc.setAutoSave({ delay: 2000 })         // 防抖改成 2 秒
doc.setAutoSave({ enabled: true, delay: 0 }) // 重新开启且每次改动立刻存
doc.getAutoSave()                        // { enabled, delay, effective }
```

`setAutoSave()` 会把 `options.autosave` / `config.autosave`（也就是 `getConfig()`）一并同步，并**重排已排队的保存定时器**：关闭时直接取消（不会出现「刚关闭却仍落一次盘」），改延迟时从当前时刻按新值重新计时。空闲时改配置不会凭空产生一次落盘。手动 `save()` 与离页 `flush` 不受影响。

`effective` 是叠加持久化总闸后的实际生效值——`features.persistence:false` 或 `storage:'none'`（且宿主未注入 persistence 适配器）时，即使 `enabled:true`，`effective` 也是 `false`。

```html
<!-- 3) Web Component 声明式：整段 JSON 初始化 + 两个标量热更 -->
<lark-doc autosave='{"enabled":true,"delay":1200}'
          autosave-enabled="false" autosave-delay="650"></lark-doc>
```

`autosave` 是整段 JSON（变更后重建实例），`autosave-enabled` / `autosave-delay` 是 live 属性，运行中修改走 `setAutoSave()` 原地热更；同名字段以标量为准。属性被移除时回落默认值（`enabled:true` / `delay:650`）。命令式 API 与属性映射见[实例与事件](/guide/instance)、[Web Component](/guide/web-component)。

::::

<span id="versionhistory-版本历史"></span>

:::: details 版本历史：入口开关与自动记录

顶栏两个入口——「另存为版本」（手动存一版）和「历史记录」（按天时间线）——由**独立开关** `features.versionHistory` 管，**默认关闭**：

```js
new LarkDoc({ element, features: { versionHistory: true } })   // 打开两个入口
```

关闭时两个入口都不渲染，对应的公开方法 `openVersionPanel()` / `openSaveVersionDialog()` / `confirmSaveVersion()` 也直接返回，宿主直调绕不过开关。**不要用 `features.history` 代替**：那个开关同时管工具栏的撤销 / 重做，拿它关版本历史会把 undo/redo 一起下线。

历史记录按飞书语义自动攒，用户不需要点保存：编辑停止 `debounce` 毫秒后落一条 `kind: 'auto'`，`minInterval` 内最多一条，正文没变不重复写。

| `autoSnapshot` | 默认 | 说明 |
| --- | --- | --- |
| 缺省 | 跟随 `features.versionHistory` | 入口关着就不在后台攒：面板打不开，写进 Provider 的也没人看。 |
| `true` / `{ enabled: true }` | - | 面板仍关着也强制后台记录（宿主自建时间线时用）。 |
| `false` / `{ enabled: false }` | - | 只读预览、按次数断言的自动化测试用。 |
| `debounce` | `2500` | 编辑停止多久后落一条。 |
| `minInterval` | `60000` | 两条自动快照的最小间隔；没到点不丢改动，定时器推到窗口尾部再落。 |

```js
new LarkDoc({ element, features: { versionHistory: true }, autoSnapshot: { debounce: 3000, minInterval: 300000 } })
doc.getSession().setAutoSnapshot({ enabled: false })   // 运行中关掉
```

落盘还有两个前提，缺一个就静默跳过（不打断编辑）：注入了 `versioning` Provider，且 `canCreateVersion` 为真。结果走会话事件 `version-created` / `version-error`，见[协同与权限](/guide/collaboration#版本与评论)。

::: tip 自动快照不是你手动存的版本
`kind: 'auto'` 的条目可被保留策略淘汰（默认按 `keepAuto` 留最近 20 份）；`manual`（手动命名）与 `restore`（恢复点）永久保留。见 `pruneSnapshots` / `DEFAULT_POLICY`。
:::

::::

<span id="importexport-导入-导出"></span>

:::: details 导入与导出

两个入口各自显隐，格式也各自白名单。`features.importExport` 是它们共同的总闸。

```js
importExport: {
  importEnabled: true,                                  // false = 「导入」按钮消失
  exportEnabled: true,                                  // false = 「导出」下拉消失
  browserOnlyExport: false,                             // true = 宿主对当前正文和已存快照仅启用浏览器导出
  importLabel: '导入', exportLabel: '导出',
  importFormats: ['html', 'json', 'md', 'docx'],
  exportFormats: ['html', 'json', 'md', 'txt', 'docx', 'pdf'],   // 按数组顺序显示，pdf 兼容原来的 print
}
```

`importFormats` 同时决定文件选择框的 `accept`；不在白名单里的扩展名会被挡下并提示，不会静默失败。格式 id 对照见[导入导出](/blocks/import-export)。

::::

<span id="media-媒体在-html-里的写法"></span>

:::: details HTML 中的图片与链接

只影响 **HTML 产物**（`getHTML()`、导出 HTML）；JSON 不动，永远可无损往返。

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `htmlMode` | `'inline'` | `inline` = 直出 `<figure><img>`，正文能直接看到图；`link` = 只留一条媒体地址链接。两种档位都**原样保留** `src` 是 `https://…` 的远程地址，不转存、不转 base64。 |
| `linkText` | `''` | `link` 档的链接文案，支持 `{name}` / `{url}` / `{type}` 占位；留空用地址本身。 |
| `newTab` | `true` | `link` 档是否新窗口打开。 |

```js
// 全局：只留地址，适合贴到邮件 / IM / 工单系统
new LarkDoc({ element: '#editor', media: { htmlMode: 'link', linkText: '{name}' } })

// 单次覆盖，不改实例配置
const html = doc.getHTML({ media: { mode: 'link' } })
```

`link` 档是**单向**的：链接态 HTML 再导回编辑器会变成普通超链接，图片不会复原。要可逆请用 JSON。

::::

<span id="modes-顶栏「编辑-修订-阅读」"></span>

:::: details 编辑、修订与阅读模式

`config.modes` 配置编辑、修订、阅读，也支持构造参数顶层别名 `modes`。当前默认隐藏顶栏模式入口，设置 `visible: true` 可显示按钮和下拉。

```js
modes: {
  visible: true,                           // 整个顶栏模式入口显隐
  default: 'edit',                          // 首屏模式 'edit' | 'suggest' | 'read'
  allow: ['edit', 'suggest', 'read'],       // 下拉里保留哪几项
  persist: true,                            // 是否记住用户上次选的
  labels: { read: '预览' },                  // 改某一项的叫法
  shortcuts: true,                          // 要不要 ⌘⌥E / ⌘⌥X / ⌘⌥V
}
```

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `visible` | `false` | 设为 `true` 显示顶栏按钮和下拉。模式配置、快捷键和工具栏阅读入口继续生效。 |
| `default` | `'edit'` | 初始模式。不在 `allow` 里就自动回落到 `allow[0]`。 |
| `allow` | 三项全留 | 下拉裁剪。只剩一项时按钮变成静态文字（无箭头、点不动）。传空数组或非法值会回落成三项全留 —— 想关切换请写 `allow: ['edit']`。 |
| `persist` | `true` | `false` = 不读写 `localStorage`，每次打开都从 `default` 开始。 |
| `labels` | `{}` | 只认 `edit` / `suggest` / `read` 三个键，值是非空字符串；提示卡片跟着改写（`已切换为预览模式`）。 |
| `shortcuts` | `true` | `false` = 三套键位全部不接管，也不会 `preventDefault`，宿主可以自己用这些组合键。 |

```js
// 下拉仅保留「编辑 / 预览」，顺序固定为编辑 → 修订 → 阅读中的允许项
new LarkDoc({ element: '#editor', config: { modes: { visible: true, allow: ['edit', 'read'], labels: { read: '预览' } } } })

// 只隐藏顶栏模式入口，不锁定模式或编辑权限
new LarkDoc({ element: '#editor', config: { modes: { visible: false } } })

// 阅读预览：不留修订入口，打开即阅读态，也不记住状态；并非权限锁定
new LarkDoc({ element: '#viewer', modes: { allow: ['edit', 'read'], default: 'read', persist: false } })
```

::: tip 配置压不过协同权限
会话里没有编辑权限时，`suggest` 会被服务端降级成 `read` —— 配 `allow: ['suggest']` 也强开不出修订态。详见[协同与权限](/guide/collaboration)。
:::

**已知边界**：`shortcuts: false` 只关实际按键，快捷键帮助面板（⌘/）里那三行仍是静态文案，不会跟着消失。

::::

<span id="其余分组"></span>

:::: details 命令、布局与内容上限

限制命令、布局或内容上限时，可按下表配置。`commands`、`blockMenu`、`performance` 放在 `config` 内，其余分组也支持下表所示的顶层写法。

| 分组 | 关键字段 | 用途 |
| --- | --- | --- |
| `config.commands` | `disabled` / `allow` | 按命令 id 禁用或白名单。 |
| `config.blockMenu` | `disabled` / `allow` | 块句柄菜单动作裁剪（`duplicate` / `delete` 等）。 |
| `layout` | `headerVisible` / `titleBarFixed` / `toolbarFixed` / `aiToolbarOpensChat` | 顶栏显隐与吸附。`headerVisible: false` 时操作入口收进工具栏「⋯」。`aiToolbarOpensChat: true` 时，桌面工具栏打开 AI 问答并带入当前选区，用户发送后才请求服务。默认 `false`。 |
| `modes` | `visible` / `default` / `allow` / `persist` / `labels` / `shortcuts` | 顶栏编辑 / 修订 / 阅读入口及三态，见上一节。 |
| `limits` | `titleLength` 120、`maxLength` 0、`maxImageSize` 5MB、`maxTableRows` 9、`maxIndent` 5、`maxSnapshots` 20 | 各项上限（`maxLength: 0` = 不限）。 |
| `config.performance` | `changeDebounce` 16、`syntaxHighlight` true、`diagramScriptUrl` null | 通知防抖、代码高亮、图表脚本地址（默认走包内懒加载，内网不用配）。 |

`layout.headerVisible: false` 时，默认把文件与版本操作放进“更多”。设置 `layout.documentActions: 'separate'` 可使用独立的“文档操作”按钮。全屏时导入和导出跟随工具栏宽度折叠。

`layout.headerActionsInMore` 仅在顶栏隐藏并使用“更多”时生效。把对应项设为 `false` 即可在「更多」中隐藏，例如 `layout: { headerVisible: false, headerActionsInMore: { import: false, saveStatus: false } }`。

窄屏时，若工具栏分组也收进「更多」，模板、导入和导出会在「文档操作」下居中显示。模板和导出的箭头朝右，子菜单优先向左展开，空间不足时自动避让。仅需限制文件类型时，使用[导入导出格式配置](/blocks/import-export#demo)。

「更多」默认隐藏 `localBadge`（本地 Demo）、`maxLength`（字数上限）和 `saveStatus`（保存状态），设为 `true` 可恢复。其他可配置项包括 `save`、`templates`、`import`、`export`、`saveVersion`、`versionHistory`、`commentHistory`，各项仍受对应功能开关和权限控制。编辑器全屏时，导入与导出随工具栏可用宽度切换到行内或「更多」。

::::

<span id="help"></span>

:::: details 右下角帮助菜单（help）

```js
new LarkDoc({
  element: '#editor',
  features: { shortcutHelp: true },
  help: {
    enabled: true,
    items: ['help-center', 'shortcuts'],
    onAction: ({ id, label }) => {
      console.log('帮助菜单', id, label) // 在这里接入你自己的帮助页或客服
    },
  },
})
```

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `false` | 控制整个右下角问号菜单。`false` 会收起并移除它。 |
| `items` | 下述五项 | 按数组顺序显示已知项，去重并忽略未知 ID；`[]` 隐藏菜单。 |
| `onAction` | `null` | 每次点击通知应用 `{ id, label }`；异常进入实例 `onError` 通道。 |

可选 ID：`upload-log`（上传日志）、`support`（联系客服）、`whats-new`（功能更新）、`help-center`（帮助中心）、`shortcuts`（快捷键）。开启帮助菜单后，默认使用这五项。开启 `features.shortcutHelp` 才会显示「快捷键」，其余入口由应用通过 `onAction` 提供。

```js
// 整体关闭
help: { enabled: false }

// 只保留内置快捷键
features: { shortcutHelp: true },
help: { enabled: true, items: ['shortcuts'] }
```

`features.shortcutHelp: true` 开启快捷键帮助，包括工具栏入口、问号菜单中的快捷键项，以及 Ctrl/Cmd + /。`toolbar.shortcuts: false` 可单独隐藏工具栏入口。正文编辑快捷键由各自功能控制。
也可把这组设置放入 `config.help`；同时提供时，顶层 `help` 的设置优先。

::::
