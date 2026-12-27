# LarkDoc

基于 Tiptap 3 和 ProseMirror 的块编辑器。核心用原生 DOM 渲染，可直接调用 JavaScript API，也可在 Vue 2、Vue 3、React 或 Web Component 中使用。

[在线试用](https://cuijianjun.github.io/LarkDoc/demo/) · [接入示例](https://cuijianjun.github.io/LarkDoc/examples/) · [配置](docs/guide/configuration.md) · [实例与事件](docs/guide/instance.md) · [开发与部署](DEVELOPMENT.md)

## 版本与安装

| 需要的代码 | 取得方式 |
| --- | --- |
| 合并后的实现 | 检出 `master` 并构建，交付时记录 Git SHA |
| 合并前的 master | Git 标签 `1.0.0`，对应 `2372e24` |
| 已发布的 npm 版 | `npm install lark-doc@latest --save-exact`，以实际安装的版本为准 |
| Windows 隔离网络 | [内网迁移](docs/guide/intranet-migration.md)，使用带独立修订号和 SHA256 的离线包 |

源码清单仍为 `0.14.15`。Git 标签、Pages 部署和 npm 发布各自独立。需要本次合并的功能时，请从源码构建。

```bash
git clone --branch master https://github.com/cuijianjun/LarkDoc.git
cd LarkDoc
nvm use 22
npm ci
nvm use 14.21.3
NODE_OPTIONS=--max-old-space-size=8192 npm run build:all
python3 -m http.server 8080 --bind 127.0.0.1
```

打开 [Element 示例](http://127.0.0.1:8080/examples/element-demo.html)，在正文输入 `/` 插入表格或图表。需要在业务项目安装同一份代码时，在构建通过后运行 `npm pack`，将输出的 tgz 交给宿主安装。

## 最小示例

准备一个独立的 `<div id="editor"></div>`，等容器挂载后初始化。

```js
import { LarkDoc } from 'lark-doc'
import 'lark-doc/style.css'

const doc = new LarkDoc({
  element: '#editor',
  title: '项目周报',
  content: '<p>本周进展</p>',
  storage: 'none',
  config: {
    modes: { visible: true, allow: ['edit', 'suggest', 'read'] },
    importExport: {
      importFormats: ['docx', 'md', 'html', 'json'],
      exportFormats: ['pdf', 'docx', 'json', 'md', 'txt', 'html'],
    },
  },
})

function readDocument() {
  return { title: doc.getTitle(), content: doc.getJSON() }
}

function unmountEditor() {
  doc.destroy()
}
```

保存时将 `readDocument()` 的结果和业务文档 ID 提交到后端。重开时分别传回 `title` 与 `content`。示例关闭了内置草稿，刷新前请先保存。组件卸载时调用 `unmountEditor()`。正文 JSON 用于继续编辑，`getHTML()` 用于展示，`getText()` 用于索引。评论、附件、历史版本和协同状态需要分别持久化。

## 接入路线

| 场景 | 说明 |
| --- | --- |
| 框架示例 | [Vue 2 + Webpack 4](docs/examples/vue2-webpack4.md)、[Vue 2 + Webpack 5](docs/examples/vue2-webpack5.md)、[Vue 3 + Vite](docs/examples/vue3-vite.md)、[React + Vite](docs/examples/react-vite.md)、[原生 HTML](docs/examples/html-cdn.md)、[Web Component](docs/examples/web-component.md) |
| 编辑与排版 | [标题](docs/blocks/heading.md)、[列表](docs/blocks/lists.md)、[表格](docs/blocks/table.md)、[分栏](docs/blocks/columns.md)、公式、图表与高亮块。支持块句柄、文本气泡、目录、查找和替换 |
| 文件与图片 | [上传器](docs/blocks/uploader.md)连接宿主存储。导入先确认再替换正文。支持 Word、Markdown、HTML、JSON 和显式启用的 Confluence HTML ZIP。PDF 调用浏览器打印 |
| 包体与大文档 | [产物表](docs/guide/build-artifacts.md)说明默认、full、lite、features 和 Element 入口。大文件见[分页处理](docs/guide/large-documents.md) |
| 多人编辑 | [协同与权限](docs/guide/collaboration.md)说明会话、身份和访问控制。`lark-doc/collab` 与 `lark-doc/collab/anchors` 按需接入。多人同步还要部署[协同服务](docs/guide/collab-server.md) |
| 业务服务 | `/providers`、`/comments`、`/versioning`、`/templates`、`/migrations` 按需引入。搜索、提及、通知、分享、AI 和翻译依赖各自的数据源和权限。示例数据仅供本地演示 |

## 常用调整

- 设置 `config.layout.headerVisible: false` 后，文件和版本操作进入工具栏“更多”。使用 `layout.headerActionsInMore` 控制单项，或设置 `layout.documentActions: 'separate'` 恢复独立“文档操作”按钮。
- `config.help.enabled`、`config.features.shortcutHelp`、`config.modes.visible` 分别开启帮助菜单、快捷键帮助和模式选择。`features.mention` 与 `features.translation` 可分别关闭。服务端仍须复核读写、复制和导出权限。
- [导入导出](docs/blocks/import-export.md)按配置顺序显示。`pdf` 与 `print` 合并为一个打印操作。空数组回退到默认格式，单独关闭请设 `importEnabled` 或 `exportEnabled` 为 `false`。
- 流程图、时序图、甘特图、饼图、状态图和类图均保存在正文。编辑源码后可以直接保存，重开确认可继续编辑。保存 HTML 时需保留换行、缩进和转义字符。

## 离线与维护

静态部署时复制整套 `dist/`，保留动态区块、PM 模块、字体和资源的相对路径。外部链接、上传和远端服务需单独配置，详见[离线说明](docs/guide/offline.md)。

在联网的 macOS 或 Linux 上使用 Node 22.13+ 执行 `npm run pack:intranet:windows -- --revision 4`。打包机还需 Python 3 和 Node 14.21.3。示例修订号为 4，已有同名目录时换用新编号。`dist-intranet/` 下提供 SDK、Vue 2 + Webpack 4 和 Vue 3 + Vite 示例、安装说明及校验清单。已有项目须备齐自身的依赖缓存。

修改源码请从[维护手册](DEVELOPMENT.md)选择检查命令，按[专题索引](dev/00-INDEX.md)定位具体实现。复现问题请附提交号、入口、浏览器、配置和脱敏正文。

## 免责声明

1. **非官方、无授权**：本项目与飞书、Lark、字节跳动及其关联公司**没有任何隶属、合作、授权或背书关系**，
   不是其官方产品或衍生版本。「飞书 / Lark / Feishu」仅为描述交互风格时的指代性说明。
2. **禁止商用**：不得用于任何商业用途，包括但不限于对外销售、交付、运营，或用于面向客户/用户的收费服务。
   仅允许个人学习、研究与技术评估。
3. **侵权风险自负**：界面与交互的模仿在部分司法辖区可能涉及知识产权、外观设计或不正当竞争风险。
   使用者应自行完成合规评估并承担全部后果；作者不对因使用、修改、分发本软件产生的任何直接或间接责任负责。
4. **按现状提供**：软件按「AS IS」提供，不附带任何明示或默示担保（见 [LICENSE](./LICENSE)）。

## 第三方资源与协议

包内所有静态资源均为本地化打包，不请求 CDN，各自遵循原始开源协议：

| 资源 | 用途 | 协议 |
|---|---|---|
| KaTeX（样式 + 字体） | 数学公式渲染 | MIT |
| highlight.js | 代码高亮 | BSD-3-Clause |
| emojibase | Emoji 数据 | MIT |
| docx / mammoth | Word 导出 / 导入 | MIT / BSD-2-Clause |
| marked / turndown | Markdown 互转 | MIT |
| Tiptap / ProseMirror | 编辑器内核 | MIT |

## 开源协议

[MIT](./LICENSE) —— 允许自由使用、复制、修改、合并、发布、分发、再许可，**但须保留版权声明与许可声明**，
且**附加声明中的「禁止商用」为使用建议与风险提示**，请务必遵守。软件按「AS IS」提供，作者不承担任何责任。
