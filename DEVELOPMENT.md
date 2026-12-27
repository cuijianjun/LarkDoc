# LarkDoc 开发与维护手册

本文针对合并后的 `master`。接入应用先看 [README](README.md)，维护具体交互时查[开发专题](dev/00-INDEX.md)。排查问题先记录 Git SHA、构建入口、运行时、浏览器、主题、权限和输入文档。`1.0.0` 标记合并前的 `2372e24`，与 `package.json` 中的 npm 版本分开管理。

## 1. 从干净检出开始

使用仓库的 `package-lock.json`。Node 22.13+ 负责安装、Vitest、Vite 示例和工具脚本。`.nvmrc` 指定 Node 14.21.3，库和 Webpack 示例要在此运行时验证。构建机使用 npm 8.19.4，VitePress 使用 Node 20。还需 Python 3、Git 和浏览器。安装前用 `node -v` 和 `npm -v` 核对当前环境。

```bash
git clone --branch master https://github.com/cuijianjun/LarkDoc.git
cd LarkDoc
nvm use 22
npm ci
npm run check:quick
nvm use 14.21.3
NODE_OPTIONS=--max-old-space-size=8192 npm run build:all
npm run size
python3 -m http.server 8080 --bind 127.0.0.1
```

访问 [Element 演示](http://127.0.0.1:8080/examples/element-demo.html)。修改源码后需重新构建有关入口。不要并发写同一份 `dist`。构建中变更输入会使指纹失效，构建器会拒绝记录该结果。

## 2. 从用户操作找到代码

| 责任 | 入口 | 修改时同时检查 |
| --- | --- | --- |
| 对外 API | `src/index.js`、`src/LarkDoc.js` | 生命周期、配置覆盖、事件、销毁、`package.json#exports` |
| 原生挂载 | `src/mount/domRenderer.js`、`src/editor/nativeEditorHost.js` | 工作区投影、宿主引用、监听器解绑、焦点与热更新 |
| 框架接入 | `src/adapters/`、`src/web-component/`、`src/legacy-vue/` | props 更新、重复挂载、事件转发、Shadow DOM |
| 文档结构 | `src/core/blocks/`、`src/core/documentValidation.js`、`src/core/documentSections.js` | JSON 校验、HTML 解析和输出、旧文档、稳定块 ID、列表与折叠 |
| 编辑命令 | `src/core/commands/`、`src/components/lark-doc/editor/` | 斜杠、加号、快捷键、划词、块菜单、表格和移动触控共用的权限与撤销边界 |
| 视图 | `src/ui/`、`src/components/lark-doc/lark-doc.css`、`src/styles/` | DOM 节点复用、浮层定位、暗色、窄屏、只读、输入法、键盘与减弱动态效果 |
| 工作区 | `src/workspace/WorkspaceController.js`、同目录的业务方法 | 文件、草稿、模板、快照、打印、AI、异步请求归属和取消 |
| 大文档与导入 | `src/editor/pagedDocumentSource.js`、`src/editor/pagedDocumentImportRuntime.js` | 确认前正文变化、只读切换、失败项重试、回滚与完整内容导出 |
| 数据与协作 | `src/session/`、`src/providers/`、`src/collab/` | 文档和用户隔离、权限撤销、连接重建、评论锚点、未知写入的原编号 |
| 交付 | `rollup.config.mjs`、`scripts/`、`.github/workflows/` | 多入口、动态依赖、浏览器语法、资源清单、压缩大小与示例 |

界面状态从配置和会话投影到 DOM。组件适配层负责对接宿主，正文修改走编辑器事务。换文档、切换身份、权限变化和实例销毁后，未完成请求必须重新校验归属。遇到结果未知的写操作，先查询原请求，避免重发产生重复数据。

## 3. 功能开发与兼容约束

1. 在 `src/components/lark-doc/larkDocConfig.js` 查默认值、白名单与合并逻辑。入口可见性、命令可用性和服务端授权分别验证。隐藏顶栏时默认使用“更多”，独立“文档操作”通过 `layout.documentActions` 选择。
2. 新增正文属性时同步声明 schema、校验和序列化。用 JSON 重载、HTML 往返、旧版本样本和非法属性验证。涉及标题与列表时检查两侧列表项、起始编号、任务勾选、续段和撤销。图表要覆盖编辑后不预览直接保存。
3. 新增菜单时同时测试鼠标进入与移出、点击、Escape、Tab、滚动、视口边缘和中文输入法组合键。全屏或折叠重排要保留输入节点与焦点。旧内核替换节点用 `src/utils/replaceChildren.js`，避免修改宿主原型。
4. 文件导入在确认后才锁定正文。读取期间核对编辑器、文档、权限和会话。导出需校验格式、输出策略和授权，打印失败也要清理打印样式并恢复折叠。翻译结果在复制授权被撤销时应失效。
5. 需要服务端的能力使用 Provider 或宿主回调。开发样例与真实验收分别记录。业务接口的身份认证、存储、审计和幂等由后端执行。请勿将密钥、客户文档或机器路径写入公共示例。
6. 依赖 ProseMirror 实例身份的代码须使用同一模块图。协作与锚点使用独立入口。新增动态入口要核对包导出、构建目标、懒加载白名单、离线打包和真实消费者。

## 4. 验证顺序

先写能复现问题的用例，再修复并运行受影响检查。跨入口、共享模型或发布变更执行完整矩阵。完整测试依赖已经构建的 CJS、Element、协同和插件产物。

```bash
nvm use 22
npm run test:affected -- test/unit/workspace-controller.test.js
npm run check:quick
npm run check:code
npm run check
npm run verify:list
```

| 命令 | 核验内容 |
| --- | --- |
| `check:quick` | 架构边界、已有契约的新鲜度、lint |
| `check:code` | 文档及工作区、AI、架构、单元与构建契约 |
| `check` | 部署依赖、代码、主题、lint、产物完整性、旧语法、体积和压缩文件 |
| `verify:all` | 实际浏览器交互。启动下述宿主后执行 |
| `npm run size` | 按 `package.json` 的预算计算构建图。区分首屏、共享依赖与延迟加载 |

需要兼容宿主时，准备包含 Vue 2 演示源码的 `vue2-webpack-node14` 工程。验证宿主只读该工程。完成 `npm run check` 后，在相同 Node 22 环境核对指纹。脚本依赖匹配版本的 Vue 2 和模板编译器，可直接复用示例工程安装的依赖。另开终端执行浏览器检查，结束后停止服务。

```bash
node scripts/demo-build-examples.mjs --install
NODE_PATH="$PWD/docs/examples/apps/vue2-webpack4/node_modules" \
  LARK_DOC_DEMO_HOST=/path/to/vue2-webpack-node14 PORT=8877 node scripts/verify-host.mjs --current
# 另一个终端，指向装有 playwright-core 的 node_modules 及本机浏览器
export NODE_PATH=/path/to/node_modules
export PLAYWRIGHT_CHROMIUM_PATH=/path/to/chrome
BASE_URL=http://127.0.0.1:8877/lark-doc npm run verify:all
```

查看[浏览器验证说明](docs/guide/browser-verification.md)。先确认页面加载的提交与当前源码一致，再分析断言。端口不可达、测试跳过、缺少外部凭据或未运行的真机检查均需独立记录。

<a id="distribution"></a>

## 5. SDK 与内网交付

- [构建产物](docs/guide/build-artifacts.md)列出 ESM、CJS、Element、框架适配、协同和功能区块。仅调试一个入口可运行 `npm run build:esm`、`build:cjs`、`build:element` 或 `build:collab`。交付前恢复 `build:all`。
- 普通 SDK 用 `npm pack` 打包，先用新工程安装生成的 tgz，确认样式、入口和资源可达。静态托管应保持完整目录结构，先上传区块和字体，再切换引用入口。
- Windows 内网交付在联网的 macOS 或 Linux 上以 Node 22 运行 `npm run pack:intranet:windows -- --revision 4`。按版本选择未占用的修订号。用随包校验清单核对文件，分别在受支持的 Windows x64 宿主验证 Vue 2、Vue 3、离线启动、编辑、保存和重开。详见[迁移手册](docs/guide/intranet-migration.md)。
- [协同服务](docs/guide/collab-server.md)单独部署。只交付编辑器或文档站不会自动开通上传、账号、存储、协作和 AI 服务。

## 6. 文档站构建与发布

修改对外行为时同步更新 `docs/guide/`、`docs/blocks/` 和相关示例。示例应用位于 `docs/examples/apps/`。与 [Pages 工作流](.github/workflows/deploy-docs.yml) 一致的本地流程如下。

```bash
nvm use 22
npm ci
node scripts/demo-build-examples.mjs --install
nvm use 14.21.3
NODE_OPTIONS=--max-old-space-size=8192 npm run build:all
node scripts/demo-sync-vendor.mjs
node scripts/demo-sync-vendor.mjs --check
node scripts/demo-build-examples.mjs --webpack
nvm use 22
node scripts/demo-build-examples.mjs --vite
node scripts/demo-build-examples.mjs --check
nvm use 20
npm ci --prefix docs
npm --prefix docs run docs:build
```

VitePress 输出到 `docs/.vitepress/dist/`。Pages 基路径为 `/LarkDoc/`，自托管可用 `DOCS_BASE` 设置子目录。推送命中工作流路径的 master 变更后，核对对应 SHA 的 CI 与 Pages 任务，访问[线上首页](https://cuijianjun.github.io/LarkDoc/)、配置页和示例，确认静态资源与动态区块均来自本次构建。详见[文档站部署](docs/guide/deployment-docs-site.md)。

## 7. 回退与历史

先确认错误层级。文档站可重新部署上一个已验证的静态构建。应用依赖回退到已验证的 tgz 和锁文件。源码回退应通过可审查的还原提交，保留共享历史。需要对照合并前的 master 时执行 `git show 1.0.0`。回退 UI 前检查新属性、协同记录和迁移兼容性，防止旧版重写数据。

<a id="release-history"></a>

## 变更与上线记录

### 本次 master 合并

- 版本基线为合并前的 `1.0.0`，开发线从 `355e02a` 接续。可用 `git diff --stat 1.0.0..master` 查看净变化，用 `git log --first-parent master` 核对合入顺序。
- 编辑体验保留桌面和窄屏文档操作、帮助与模式入口开关、列表与标题互转、表格行列选择、图表源码和离线渲染。原有页面依赖独立文件按钮时，检查 `layout.documentActions`。
- SDK 保留协同与锚点子路径。部署前分别核对标准包和内网包中的入口、共享依赖与动态分块。Web Component 需同时验证先注册再传参、先传参再加载运行时两种挂载顺序。
- 先核对远端提交，再核对该提交的 Actions 和 Pages。npm 与 Windows 交付需另行记录版本、校验值及验收结果。下方历史记录按当时版本保留。

### 历史开发记录（以对应提交为准）

- **开发文档**。更新当前分支预览、Vue 3 示例、Docker 后端联调和提交前检查的入门步骤，补充按入口构建、按改动选择检查和产物验证。
- **master合入说明（2026-11-15）**：下列v5–v23是master原工作区的历史测量；本轮合入dev后需重新验证，不能当作新集成结果。合并前dev路径说明另保留如下。
- **大文档与图片交互增量（历史测量与当前路径分列）**：此前 30M 本地压测为 31,891,759 bytes、52,144 blocks、408 段、mount 7.79s、input 1.45s、程序化滚动 6 FPS、toolbar 1.23s、pageErrors 0；这是历史版本/CSS 的记录，不是当前 dev 的性能验收，固定 intrinsic CSS 曾退至 4 FPS 并已撤回。2026-11-15 T072 将 128 顶层块段模型/typed-array Worker 接回生产挂载、替换、刷新和销毁路径，补 abort/旧文档隔离；大文档默认 debounce 的 change 使用现有缓存合作快照，显式 changeDebounce:0 保持同步。根节点仍只保留段元数据，完整 ProseMirror DOM 与选区映射保留；这不是虚拟化，也不代表 60 FPS 已达标。当前路径的 2000 块 jsdom 无布局样本及不变块只序列化一次由 document-snapshot 测试记录；30M 真浏览器当前帧率仍待独立验收。
- **2026-11-20 master 可见功能验收 · 0.14.12 候选**。窄屏「更多」保留四种对齐、选中反馈与关闭后焦点，高图滚出顶部后图片工具条仍可编辑。双吸顶栏按顶栏实测高度衔接。在 320、393、1440px 验证吸顶与图片操作。热更新保留宿主保存总闸，启用保存的实例可重开恢复正文。最终 Chrome 工具栏 60/60、宿主配置 11/11、分页 58/58、AI 11/11。全量 Vitest 110 文件，3,129 项通过、1 项跳过。离线、包契约、lint、架构和主题通过。Node 14 产物 25/25，指纹 `1ac085f4`。2,000 块性能门禁 7/7，冷就绪 1,474 ms、首个实际输入 850 ms、击键 P95 130 ms、滚动 60.3 FPS。证据及 AI 接入验证范围见 [Spec Kit 验收任务](./specs/008-master-visible-acceptance/tasks.md)。

- **2026-11-19 插入菜单、分页块柄、链接失败恢复和 AI 接入**。斜杠默认高亮正文，静止指针不会覆盖默认高亮，支持鼠标和键盘切换。加号打开时不预选，键盘首次 ↓ 高亮一级标题。分页验收按可访问菜单名定位并校验标题的真实对齐结果。链接和内嵌对拒绝输入提供无障碍状态，正文与草稿可保留后重试。AI 支持仅接口地址或 `baseurl` 与 `api_key`，直连默认模型为 `gpt-4o-mini`。HTTP 失败不进入生成预览，错误遮蔽请求密钥，取消后的迟到响应不再读取。增量单测 687 项，Chrome 菜单 82/82、分页 58/58、链接与内嵌 74/74、AI 11/11。性能门禁 7/7，2,000 块首个实际输入 919.1 ms，P95 击键 125 ms。Node 14 产物 25/25（`18926066`）。详见 [Spec Kit 验收任务](./specs/008-master-visible-acceptance/tasks.md) 与 [AI 接入指南](./docs/blocks/ai.md)。

- **2026-11-19 加号菜单避让与 AI 助手居中**。上下均放不下时，在有空间的情况下将「＋」菜单移到左侧，并在缩放窗口后重新计算。AI 助手首次单独打开时靠右、上下居中，保留内部滚动和自由拖动。Chrome 1440×700 下菜单可见高度从 336 增至 590 px，左侧间隔 4 px，扩高窗口后切回下方。393×700 下菜单向上可滚动，AI 助手上下各留 140 px。增量 Vitest 66 项通过，Node 14 产物 25/25，指纹 `4910fe3d`。详见 [008 环境与验收](./specs/008-master-visible-acceptance/tasks.md#b2--加号菜单避让与-ai-助手居中)。

- **2026-11-19 master 可见功能核对与窄屏修复**。393px 查找替换操作完整可达，划词浮条换行后保留 11 个按钮和同一套色板。表格浮条换行并将下拉锚在实际按钮行。图片块工具条按可用宽度定位和换行，查看器计数较长时允许换行并为整图留足空间。Chrome 查找替换 11/11、表格 141/141；图片编辑在 320/393/1440px 核验，查看器在 320px 单图及 320/393px 的 100 张图场景完成实际下载。全量 Vitest 110 文件、3,121 通过、1 跳过；Node 14.21.3 产物 25/25，指纹 `8d452f31`。性能探针新增冷导航至编辑器就绪与载入到实际首字事务，历史门禁口径保留。浏览器证据和可见功能待验项见 [008 验收任务](./specs/008-master-visible-acceptance/tasks.md)。协同、评论、分享按当前范围排除。

- **2026-11-19 视频、划词取色与目录交互复验**。视频和划词入口共用靠右 AI 浮卡，标题栏支持双轴拖动，内容区可滚动并隐藏滚动条。视频预览填满正文栏，倍速、清晰度和音量悬停可操作，播放、画中画和全屏有对应提示。划词取色复用顶部颜色按钮的图标和色板，目录收起提示挂到编辑器浮层。增量 Vitest 4 文件 595 项通过，最后调整后再跑 2 文件 73 项通过。Chrome 1440×900 实测视频从 532×299 扩至 693×390，AI 卡从 (1158,125) 拖到 (1088,245)，纸宽 870。393×850 下音量竖轨 48.75px，图片查看器无裁切或遮挡。Node 14.21.3 构建通过，25/25 产物指纹 `cb5bbd44`。本地未提交，npm 与文档站发布仍待办。

- **2026-11-19 界面按飞书收口（视频弹层 / 图片全屏 / 分享下线 / 目录与间距，本地未发布）**：按「先确认前后几步再一起改」的口径把 6 项反馈合并处理。①视频「问问AI」不再分栏挤压正文：删掉 `.lark-doc-body` 的 400px 右内边距，面板改 270px 纯浮卡（`top:125 right:12`，无边框/阴影），实测 `paper=870 / bodyPad=0 / panel 270×755 @x=1158`，与选中文字后的 AI 面板同宽同位。②视频自绘控制条每个按钮补齐浮层：倍速与清晰度改成飞书同款菜单（216 宽、行高 44、当前档 ✓，`role=menu` + `aria-checked`），音量改竖滑杆面板（4×168 轨道、蓝色填充、白圆钮、百分比，拖拽 + `↑/↓`），画中画/全屏补悬停提示与 `aria-haspopup`/`aria-expanded`，同一时刻只开一个、点外部或 Escape 关闭；监听与提示句柄登记进 `videoCleanups`，换源/销毁逐个解绑。③选区气泡条的高亮取色按钮补 `text-color` 图标（不再是裸箭头），caret 独立 30px 触发区。④分享入口整体下线：`features.share` 默认改 `false`，表格浮窗、块句柄菜单、链接卡片/预览条、图片工具条全部真摘除——表格由 `syncBar` 从 `TAIL` 里摘掉、图片由 `SHOW_SHARE` 控制，都不留占位与孤立分隔线。⑤图片工具条去掉写死宽度与绝对定位分隔线（改流式 `width:auto` + `flex:0 0 1px`），右侧空位消失。⑥图片全屏修「显示不全」：查看器宿主从被裁剪的 picture figure 移到 `.lark-doc` 根部，`fitScale` 扣掉工具条高度与上下留白，投影盒用 `translate(-50%,-50%)` 自居中，实测整图 `345×748`、裁切 0、被工具条遮挡 0；评论按钮在查看器与工具条同时下线。另按第 2 轮反馈：`ProseMirror > .tableWrapper` 补 16px 上下边距（与飞书段间距一致）；「展开目录」从 `fixed top:118px`（压在工具栏内、tips 被遮）改成 `absolute top:30px left:6px` 与正文 paper 顶齐平，气泡移到按钮右侧垂直居中，实测不再重叠。验证：全量单测 **110 文件 / 3118 通过 / 1 跳过**；`lint`、`check:architecture`、`check:theme-tokens`（354 文件 0 新增）、`check:theme-contrast`（70 组 0 失败）全通过；Vue2 预览 + Chrome 实测三态表格浮窗 `cmds=14` 且 `share-link`/`comment` 均 0、`trailingGap=0`，图片工具条 7 项无空位，视频菜单/音量面板/提示均正常，`0 JS 错误`。文档同步 `docs/blocks/image.md`、`docs/blocks/link.md`、`docs/blocks/uploader.md`。尚未提交、未发 npm、文档与 Demo 未部署。

- **2026-11-19 element UMD 命名空间修复（0.14.11 候选）**：element 主文件拆成 loader 后，loader 建的 `window.LarkDoc` 只有 `loadLarkDocRuntime` / `runtimeReady`，runtime 却挂在自己的 `window.LarkDocRuntime` 上，两份命名空间从未合并。后果是文档承诺的 `new window.LarkDoc.LarkDoc(...)` 抛 `TypeError`：线上 demo 首屏显示「没加载到 lark-doc」，`/examples/html-cdn` 白屏（0.14.10 实测复现）。修复：`loader.js` 新增 `adoptRuntime()`，runtime 到位后把导出（含 `default`，不搬 `__esModule`）并入 `window.LarkDoc`，两个全局名同时有效；`playground.js`、`_export.html`、`html-cdn.html` 改为等 `window.LarkDoc.runtimeReady` 再取构造器（runtime 10 MB+，页面脚本解析时通常还没到位）；`docs/examples/html-cdn.md` 写清主入口是异步的。新增 `test/unit/web-component-loader.test.js`（合并后 `LarkDoc` 可 `new`、loader 自身 API 与 runtime 全局都保留、runtime 未到位返回 `null`）。验证：本地 demo（`docs/public/demo` 静态服务）实测编辑器挂载、首屏状态「已生效 · 149ms」、`window.LarkDoc` 同时含 loader 与 runtime 导出、块把手 `title=null` / `data-tooltip-none` / tooltip 0；4 个单测文件 66 例通过、主题令牌 lint 354 文件 0 新增。提交 `9f81c58` 已合入 master 并触发 Pages 部署。

- **2026-11-18 视频与附件块对齐飞书（本地未发布）**：文件/视频块补齐从上传到删除的完整链路。上传中先落占位块（一笔事务、一条撤销记录），盖进度卡（0% 灰 / 进行中蓝 / 100% 绿）并支持「取消上传」，进度只改覆盖层 DOM、不进事务，避免 NodeView 反复重建 `video`；取消、删除占位、切文档或销毁都会 abort 请求并删占位。播放器控制条按飞书 1:1 实现（播放/暂停、时间、倍速循环、清晰度占位、画中画、静音、全屏），进度条通栏贴播放器顶部，控制在 hover/focus 时显示；框内顶栏已删除，只保留选中块后浮在块外的工具条（全屏、下载、三种视图切换、复制链接），分享与评论按钮暂时隐藏但功能保留。下载改为 `fetch → blob → a[download]` 真落盘，不再 `window.open`，跨域无 CORS 时退化为同源直链或隐藏 `iframe`，当前页不导航。块外工具条跨 8px 间隙「点不住」的问题改为 JS 显隐类 + 180ms 延时修复；文件/视频块的六点把手补回形针类型图标（14px）、与块顶齐平、贴块左 6px，并移除把手自身的悬停提示（`data-tooltip-none`），菜单内提示规则不变。文档同步 `docs/blocks/block-handle.md`、`docs/blocks/uploader.md`（上传中状态、视频块、下载、本地 blob 与生产直传的区别）。本地增量验证：6 个单测文件 616 例通过、主题令牌 lint 354 文件 0 新增、`check-lark-doc-core` 全 PASS；Vue2 预览实测下载落盘 2995B、页面数 1→1、`window.open` 0 次、把手悬停 tooltip 0 个。lite 体积预算由 300 KB 调整为 310 KB 并与 ESM 对齐（实测 lite 303,650 / ESM 303,605 B，两者只差几十字节，300 KB 已容不下任何功能增量），原因记录在 `dev/06-打包与体积.md`。尚未合入 master、未发 npm、文档与 Demo 未部署。

- **2026-11-14 视口一致性与导入分时（本地未发布）**：冷页实测高度低于估算时，原挂载范围可能把已经进入视口的下一页留作占位；现在在既有第二轮协调前按实测重选窗口，导航揭示页也保留到最终窗口确定后再消费。滚动事件立即刷新并保留一次合并帧回调，处理同帧后续滚动；待同步的原生文本选区按公共位置接口归一后比较，避免覆盖拖选，打印路径完整挂载后恢复窗口。导入无限额时跳过无效码点数组分配；有上限时保留 Unicode 计数。分页装饰在提交锁内分步准备折叠、标题编号、有序和无序列表分析，复用既有 DerivedIndex 缓存；默认让行使用 8ms 协作预算、帧后独立任务和 32ms 后台兜底。取消、只读和替代异步导入均保留回滚及文档身份检查。
- **v20 已完成的本机 30M 滚动样本**：Chromium 145.0.7632.6、1440×900、Intel UHD630 Metal / GraphiteDawnMetal，基线 59.98 FPS；夹具 31,891,759 UTF-16 长度、84,994,391 UTF-8 字节、52,144 块、408 导入批次和 1,630 渲染页。5 秒正/反全文扫描 **56.33 / 56.42 FPS**，40/40 次中心采样命中正文；六轮 ×10秒原生滚动 **59.35–59.93 FPS**，p95 **16.7–16.8ms**、最大帧间隔 **33.4ms**、无 >50ms 主线程任务、59/59 次正文采样无空白，最多挂载112块，Worker对应当前文档，JS错误0。原始证据 `/tmp/larkdoc-paged-30m-v20-metal.log`。这是已完成样本，采样不等同逐帧无空白；该版尚未记录急扫最大帧间隔。默认无头 Chromium 实际使用 SwiftShader 软件渲染，旧软件结果与本次硬件结果不可混作代码收益。
- **v23 输入增量缓存与新 30M 短验**：在既有按需加载分页模块内缓存四项结构分析，单步纯文字事务只映射位置和受影响节点；结构、属性、多步事务或解析器变化仍失效重算。块 ID 校验仅对已校验文档及导入器精确绑定的本次完成文档启用纯文字快路，未知、重复、伪完成及远端更新保留原校验边界。新冷/热装饰等价、撤销重做、取消与远端边界回归已通过。`/tmp/larkdoc-paged-30m-v23-initial.log` 使用上述同夹具、Chromium、Metal 和 50 FPS 基线门槛，无性能诊断开关；模拟器及其他任务保持运行。小文档基线 **59.97 FPS**；导入 **4.86s**、最大帧间隔 **33.4ms**、无 >50ms 主线程任务；5 秒正反全文扫描 **56.38 / 57.13 FPS**、最大帧间隔 **49.9 / 33.4ms**，40/40 中心采样命中正文、未见未挂载空页。中部/尾部 API 输入至两次帧回调 **35.2 / 26.1ms**，工具栏操作 **30.7ms**；该导入/扫描/编辑短验全过程无 >50ms 主线程任务，JS 错误0。不是恒定 60 FPS 或逐帧无空白保证；首段输入指标129.3ms包含脚本固定100ms等待，不视作输入阻塞。v23 六文件增量 **135项通过、185项未选中**，lint与独立复核通过，真实浏览器 **59/59** 通过。
- **历史失败与边界**：v20导入最大帧间隔316.6ms；v21导入9.28s、最大100ms、最长主线程任务106ms。v22正式短验导入7.91s、扫描45.29/42.47 FPS，输入和工具栏仍有120–155ms主线程任务，促成v23缓存修复；此前两次24 FPS小文档基线失败未进入30M，不能当作大文档结果或归因为其他任务。v20六轮原生滚动是历史样本，本次未重复六轮。完整PM模型仍在主线程，70M、Windows及更高负载持续运行未验收。最终 ESM/CJS/lite 构建、产物尺寸、608 个入口/区块语法及 CJS API 检查已通过；lite 编辑器预算对象299,420 B gzip /300,000 B（含外部静态依赖的全部初始图472,106 B）。预览已恢复并返回 HTTP200。未提交、推送或发布。

- **历史 v9 正式 30M 验证**：本地 Vue2 预览、Chromium 145.0.7632.6、1440×900，公开 `setContentAsync`；未开 trace、实验样式或渲染加速开关，未并发构建/压测。夹具 HTML 为 31,891,759 UTF-16 长度、84,994,391 UTF-8 字节，52,144 个逻辑顶层块，408 个导入批次、1,630 个内部渲染页。单段机器基线 59.97 FPS；默认异步调用初始同步段约 0.6 ms、总导入 6.15 s（稳定挂载另含 250 ms 等待），每批 prepare/commit 最长 18/28 ms。下表是同夹具两次完成样本，不是统计显著性结论。

  | 指标 | v7 正式样本 | v9 正式样本 |
  | --- | --- | --- |
  | 6×10 秒首/中/尾原生滚动 FPS | 56.67–58.97 | 58.54–59.33 |
  | 六轮 p95 帧间隔 | 16.8 ms | 16.7–16.8 ms |
  | 六轮最大帧间隔 | 183.4 ms | 116.7 ms |
  | 原生滚动最长主线程长任务 | 169 ms | 54 ms |
  | 本次最大挂载正文块 | 176 | 112 |
  | 空白采样 / JS 错误 | 0/54 / 0 | 0/54 / 0 |

  v9 六个末点均命中正文，滚动期间正文和 Worker 段模型未改变，Worker 对应当前文档。最终 19 项分页回归、53/53 浏览器增量、Node14 core/lite 构建及 608 产物语法检查通过；独立审查无阻断。lite/ESM 编辑器 gzip 为 298,873/300,000 B、298,862/310,000 B，预算未提高、未增加依赖。正式日志为本机 `/tmp/larkdoc-paged-30m-v9.log`。
- **v9 剩余边界（历史）**：尚未达到全程无长帧。v9 导入阶段最大帧间隔 250 ms；5 秒全篇急速正/反扫描为 15.83/14.55 FPS，区别于上表正常速度的原生滚动。完整 ProseMirror 模型与撤销历史仍在主线程；飞书发布脚本的布局/缓存机制不证明其当前页面开关或 Worker 权威模型。70M、Windows 和发布全量验收未执行。旧 v5、v7、v8 与带 trace 的诊断数字均保留为历史，不能当作 v9 新结果。

- **2026-11-14 v8/v9 飞书式增量绘制**：已分析本地校验过的飞书 Docx `1.0.18.1533` 发布模块 `296916`，可见脏布局树、视口/缓冲/活动节点集合、分片绘制与挂载、占位/缓存回收及视口锚点；这些是静态实现分支，当前页面开关和 Worker 主模型仍未知。本地首批采用按变化绘制：保留既有像素缓冲，取消缓冲之外额外整页挂载；有 ResizeObserver 时，窗口、坐标和节点版本不变且文档/折叠/锚点未失效就跳过重复 PM 更新与强制测量。有 RO 且页高度/折叠缓存仍有效时，窗口变化也不重复读取该页矩形；内容、宽度与折叠失效仍重新测量，后续图片尺寸变化由 RO 更新。无 RO 时保留原测量路径。新增同高度编辑、窗口稳定和重激活回归，维护完整 state、DOM 与锚点语义。

- **2026-11-14 v7 分页导入与渲染**：新增公开 `await doc.setContentAsync(content, { format, signal })`，支持 HTML/JSON 与取消；保持同步 `setContent` 入口。内容分批校验、默认每批最多 128 个顶层块提交，初始渲染页按 32 块划分；离屏页 NodeView 不创建 `contentDOM`，视口、选区与打印按需挂载。公开 HTML/JSON/text 与快照透明去除内部 `documentSegment`，导入作为一笔撤销；失败/取消恢复提交前完整 state。协同绑定维持整笔提交，完整 ProseMirror 模型仍驻留主线程，并非无限文档或 Worker 权威存储。
- **v7 加载与定位**：投影选区 DOM 映射和缓存移到现有动态模块；覆盖首次分页后同步切回大平面正文。分页容器间距命中限制在当前页可见子块，避免向上爬到 HTML；不将空占位页视作正文。

- **历史 v5 大文档渲染窗口与导入事务**：每 16 个顶层块组成渲染组、32 组组成高度占位分区，只为视口和选区目的地附近的组分配 Shadow DOM slot；退窗的 slot 清空，测量高度按组缓存，真正改变宽度时失效。段模型和快照继续由 Worker 分批计算；大文档在独立 ProseMirror 文档上归一 blockId/缩进后再首次替换，移除了导入后空闲阶段再次更新整篇视图的事务。保留撤销边界、协同同步归一化及小文档行为。表格观察器仅覆盖挂载窗口，块句柄复用 DOM 锚点并在折叠/退窗时清理，避免隐藏句柄撑出整页空白；可见组允许图片工具条与四角溢出，图片默认 0 颗、悬浮 4 颗。仅大文档取消纸张模糊阴影。
- **历史 v5 性能数据（不作为 v7 新结果）**：本地 Vue2 预览、Chromium 145、公开 `LarkDoc.setContent`、正常产品构建，无页面样式覆盖或诊断加速开关。每档含 5 秒全文正反向扫描，以及首/中/尾交替方向的 6 轮 × 10 秒原生滚动（约 1600px/s）；小文档机器基线约 58.95/58.98 FPS。历史脚本的“30M/50M”是 HTML 字符串档位，`htmlBytes` 实际为 UTF-16 长度，不是 UTF-8 文件字节数。以下结果替代后文 11 月 13 日阶段的 3.33/6 FPS 性能结论。

  | 夹具档位 | HTML UTF-16 长度 / UTF-8 字节 | 顶层块 / Worker 段 | 同步 setContent / 稳定挂载 | 持续原生滚动 FPS | 全文正向 / 反向 FPS |
  | --- | --- | --- | --- | --- | --- |
  | 30M | 31,891,759 / 84,994,391 | 52,144 / 408 | 3.39s / 4.72s | 55.50–59.39 | 12.88 / 10.76 |
  | 50M | 53,151,765 / 141,629,485 | 86,878 / 679 | 6.00s / 8.36s | 52.81–58.95 | 13.74 / 11.03 |

  两档持续滚动的 p95 帧间隔均约 16.8ms、脚本长任务（>50ms）均为 0；实际挂载最多 96/94 个顶层块、表格观察器最多 1 个。每轮 8–9 次可见性采样无空白、无 JS 错误，Worker 模型保持最新，滚动期间文档事务和模型更新均为 0。首次输入约 253/362ms，中部/尾部编辑约 161–176/291–298ms。仍有最大 600/950ms 的冷帧间隔；导入全阶段最大脚本任务为 842/1470ms，不能据此宣称稳定 60 FPS 或完全无阻塞。原始证据保留在 `/tmp/larkdoc-windowed-30m.log`、`/tmp/larkdoc-windowed-50m.log`。
- **历史 v5 容量边界**：当前是有界渲染窗口，完整 ProseMirror 模型与原始 light DOM 仍驻留内存；结构节点与文本节点各有 100,000 的校验限制，也受浏览器物理滚动高度、内存与单个超大顶层块影响。已验证上述更大夹具，尚未实现按需分页的权威数据存储、增量导入或逻辑滚动坐标换算，不能承诺无限文档。没有通过提高限制伪装容量改善。
- **历史 v5 原生交互与增量验收**：补齐 Ctrl+Home/End、macOS Meta+↑/↓ 的目的地预挂载，保留浏览器默认按键与 Shift 选区锚点；尾部被折叠时找到最后可见块，不跳向隐藏正文。增量单测分批执行 6 个不同文件 / 255 项通过，最终键盘修复后定向重跑 `document-snapshot.test.js` 28/28；最终重建并重启 Vue2 预览，`verify-browser-perf-scheduling.js --background-only` **43/43** 通过，覆盖原生输入/IME、选区、复制全文、删除/撤销、远处导航、表格进退窗与溢出、图片默认/悬浮、折叠、打印及销毁。Node14 core/lite 构建、599 个产物语法检查、CJS API、Node22 架构与定向 ESLint、`git diff --check` 通过；编辑器 ESM/lite gzip 为 **299540/310000 B、299533/300000 B**，未提高预算或增加依赖。独立审查无剩余阻塞。上述正式压力发生在最后仅增加键盘目的地预挂载之前；导入/滚动实现未改变，复用其测量，未将其记作键盘补丁后的重测。当前为基于 `ddc18a9` 的本地未提交修改，未执行整树发布测试、Windows 复验、提交、推送、部署或 npm 发布。

- **大文档与图片交互增量**：大文档接入 128 顶层块一段的段级模型，使用 typed-array Blob Worker 计算段范围和高度，Worker 失败回退同步计算；保留完整 ProseMirror DOM 与选区映射，根节点只保留段元数据，不改写子节点。30M 本地压测在当前稳定 CSS 基线上为 31,891,759 bytes、52,144 blocks、408 段、mount 7.79s、input 1.45s、程序化滚动 6 FPS、toolbar 1.23s、pageErrors 0；仍低于飞书级 60 FPS，不能视为性能完全对齐。固定 intrinsic CSS 尝试曾回退到 4 FPS，已撤回。
- **图片/表格对齐**：图片四角缩放圆圈默认隐藏，仅图片块 hover 时显示四颗，工具条继续按 hover 挂载和离开延时卸载；块句柄使用六点 SVG，表格六点句柄与 cell-plus 并存，表格工具图标统一使用 SVG。增量单测 151/151，图片浏览器验证含默认 0 / hover 4；块句柄 37/37、表格工具 137 项通过。发布门禁 `check:gate` 为 104 个文件、2567 passed、1 skipped；25/25 产物指纹校验通过。ESM/lite gzip 预算仍分别为 362060/310000 B 与 362030/300000 B，发布脚本因此保留已知尺寸限制；npm 0.14.7 尚未发布，GitHub Pages 需以 master 推送后的 Actions 结果为准。
- **2026-11-13 大文档增量**：最新一次实际 30M 压测为 31,891,759 bytes、52,144 顶层块、408 段，mount 8.18s、input 1.95s、程序化滚动 **3.33 FPS**、toolbar 1.40s、pageErrors 0。此结果晚于上面的 6 FPS 历史样本；当前大文档仍未达到已确认的 6 FPS。后续已实现 bulk setContent 延迟补 blockId/缩进、主线程事务 rAF 合并，以及原生 content-visibility:auto；本批仅做增量验证，没有重复 30M 压测，不以小文档测试替代大文档 FPS 验收。
- **2026-11-13 按需界面**：评论/版本/分享/导出、对话框、表格工具与选择条、命令/模板菜单、演示/查找/提醒/日程/提及/颜色/高亮块/编号/修订及工作台面板按打开加载；顶部、目录、拒绝访问遮罩及错误提示保持同步。emoji schema 保留完整 1898 条同步主名/字形/旧名白名单，中文分类搜索目录另行加载。冷态关闭/销毁不会补挂界面；焦点和定位待真实 DOM 就绪，冷态 Enter 只可排队展开当前子菜单，业务命令与权限判断继续同步。未增加依赖或调高体积阈值。 Node14 core/lite 构建后的编辑器首屏 gzip 为 ESM **299791/310000 B**、lite **299786/300000 B**（改动前约 364771/364750 B），原有体积门禁通过；真实预览首次打开命令菜单才请求其区块，22 个界面/目录区块未进入初始依赖图。增量单测分批共 24 文件 / 893 项通过，16 组受影响浏览器验收通过（含图片上传/悬浮/裁剪/评论/AI及表格、命令、分享、演示、查找）。Node14 语法/CJS API 与 Node22 架构检查通过，独立审查无阻塞。本批未执行整树发布验收，未提交或推送。
- **2026-11-13 Worker 与后台让行**：快照的未知块恢复和标题父级规划改为真实 Blob Worker 计算，每批至多 128 顶层块，通过 transferable 父级索引和分批 JSON 返回，不再在完成时克隆整篇文档；主线程按批装配，Worker 失败复用已序列化块并分时回退。大文档连续输入/滚动期间，统计、快照、段模型及延后补号等待静默窗口；快照模块按需加载。保留同步 JSON 格式、未知字段与已有标题子级，恢复导入和首次编辑之间的撤销边界；协同文档继续同步补号并取消远端替换前的延后任务。归一化若打断在途用户快照，会重排最新快照以完成原有 update/change 和自动保存排队，独立元数据事务仍不额外发布。增量测试分批共 **12 文件 / 419 项通过**，真实浏览器调度 **19/19**（1025 块有限夹具、真实滚动事件下补号等待、首块序列化 0、Worker 9 包且 max128、JSON 一致、无 JS 错误）；修正了冷导入先于首条滚轮事件完成补号的测试时序。Node14 core/lite 构建、596 个入口/区块语法及 CJS API、体积、Node22 架构和定向 ESLint 通过；当前编辑器预算 ESM **299984/310000 B**、lite **299976/300000 B** gzip。独立审查无阻塞，无新增依赖，未提交或推送。本批没有重跑 30M，最新实际结果仍为上文 **3.33 FPS**；完整 ProseMirror DOM 与单个超大顶层块的同步序列化仍待优化，不能据此宣称达到 6 FPS 或飞书级性能。

- **工具栏与块菜单 SVG 对齐**：顶部格式、颜色、快捷键和文档操作入口，块菜单箭头/对齐/缩进/选中勾，以及插入菜单子菜单箭头统一使用 `src/ui/icons.js` 注册的语义 SVG；表格工具栏 12 个按钮和 15 个菜单项保持 SVG 图标，菜单图标提升到 18px。可见格式图标为 18px，工具栏文字提升到 13px，保留 30px 工具栏盒模型、块句柄 42×26 和六点 6-circle 契约；字符仅保留为 sr-only 无障碍文案。随本次 master 提交；增量单测 `dom-renderer-contract.test.js` 151/151，关联批次 4 文件 305/305；Node14 `build:vue2`、根包 `build`、定向 ESLint、`git diff --check` 和 4174 Vue2 真实预览逐项核对通过（pageErrors=0）。本次仅提交源码与开发文档，不发布 npm；GitHub Actions / Pages 结果以本次 master 推送后的运行结果为准。

- **新增配置**：`config.modes.visible`（构造参数顶层别名 `modes.visible`）默认 `true`，不传保持原有行为；设为 `false` 时仅摘除顶栏「编辑 / 修订 / 阅读」按钮及下拉，关闭已开菜单、不留占位，保留标题与宿主操作。沿模式归一化 → 顶栏 view state → 原生 topBar 接线，不改变当前模式、编辑权限、持久化、快捷键或 `toolbar.viewModes` 阅读入口；已有 `allow` / `labels` 继续裁剪下拉与覆盖文案。
- **范围与验证**：同步现有配置参考与视图模式示例；2026-11-07 使用 Node 22.22.2 定向运行 `mode-switch.test.js`、`dom-renderer-contract.test.js` 及配置回归 `workspace-view-state.test.js`、`help-config.test.js`，4 文件 / 142 项全部通过。覆盖默认可见、仅显式 `false` 隐藏、归一化、`allow` 裁剪/`labels` 文案、显隐恢复、菜单关闭，以及模式/只读权限/正文/编辑器身份保持；4 个变更源码文件 ESLint 与 `git diff --check` 通过，无需修复。测试依赖输出 `punycode` 弃用警告；未运行全量测试、构建或浏览器，视觉及文档构建尚未验证。未改图表逻辑，本次仅提交源码、测试与文档，不发布 npm、不重新打包或部署。
- **修复**：Mermaid 渲染失败后清理本次临时 SVG，覆盖视图销毁后的迟到失败，保留原错误信息和单次回调，不误删其他图表。提交 `ebce8ab31959bf19f4fc35f7264b0f6af4251977`，仅本地 master，尚未推送、发布或部署。
- **验证**：上述修复通过 Vue2.7.16 / Webpack4.47.0 / Chromium 的错误恢复、删除、六种默认图表检查；新增两个回归用例，完整 94 文件 / 2040 项测试、lint 和 Node14 产物检查通过。未新增 Windows 或其他浏览器复验。
- **文档**：根目录收敛为 README 与本手册，合并业务接入内容和有效开发约束，补齐上线记录，更新引用、分发文档清单和 CI 路径过滤。本次整理不改变编辑器运行行为，尚未推送或上线。

### 0.14.6｜2026-11-06

- **交付**：统一仓库内的 SDK 与 Windows 交付入口。公开 `lark-doc@0.14.6` 保留由宿主共享的运行依赖；独立离线包 `0.14.6-intranet.1` 带齐 107 个运行依赖包（45 个直接依赖）及协同契约依赖，并提供 Webpack4 兼容入口。原应用工具链不变，不单独交付缓存。
- **修复**：纠正 docx 的局部 nanoid 版本约束；协同子入口导出 Yjs，保留同格式、共享实例与构造器身份检查；Vue3 离线 demo 支持 pnpm 9/10，移除与其冲突的 npm 包管理器标记。
- **接入**：Windows 使用 Git Bash，Vue2 使用 npm，Vue3 使用 pnpm 9/10。服务器图片上传仍通过初始化配置设置 URL、响应映射和完整回调，包含成功、失败、取消与重试等行为。
- **发布状态**：公开 npm `0.14.6` 已发布，当次核验 `latest=0.14.6`；`v0.14.6` 指向源码提交 `ce12e60dd5f6716cbf1709b31ec562e4e3dd703f`，已推 GitHub。`0.14.6-intranet.1` 为独立离线交付，未作为公开 `latest` 发布。开发文档、六环境示例中心及可编辑 Playground 已部署。
- **验证**：当次 94 文件 / 2038 项测试、CI、性能门禁和 E2E 通过；Host 六环境 120/120 项功能检查通过；Windows 真断网的 npm8、pnpm9/10 安装、原应用构建及 60/60 项功能检查通过，VM 恢复原状态，独立审查批准。浏览器与本地模拟上传接口的结果不代替真实业务后端联调。
- **公开 SDK SHA256**：`27ecdbce55241a4d58f3ceb5c14a0b2db006e981253a757f01ff671b6ab7be00`。
- **离线 SDK SHA256**：`b48c4a5ef8eb0d015807f5b6d5f503c04d73ecdb28674ecbef580ff812e2a3ea`。两类包用途不同，禁止混发。
- [当次文档部署记录](https://github.com/cuijianjun/LarkDoc/actions/runs/42203564654) · [示例中心](https://cuijianjun.github.io/LarkDoc/examples/) · [Playground](https://cuijianjun.github.io/LarkDoc/demo/)。本版本不包含上方未发布的 Mermaid 残留修复。

### 0.14.5｜2026-11-06

- 恢复图表六类独立图标和工具栏、插入「＋」、斜杠菜单的一致交互；菜单支持悬停保活、延迟收起和视口避让。
- 补回自动保存开关/延迟、导入导出独立开关/格式/文案，以及媒体 HTML 回传和 HTML/Markdown 导出的配置接线。
- 修复应用 `uploader.onCallbackError` 被内部报告通道覆盖；高亮首次加载失败后，同一语言下次更新可恢复；图表显示具体错误原因。
- 新增初始化配置 `help.enabled/items/onAction`，默认帮助菜单和内置快捷键保持可用。
- 修复 Web Component 在异步保存未完成时因配置重建被旧草稿覆盖正文和标题的问题，保留首次和重新插入时的草稿恢复。
- 六环境接入示例集中安装、引入、配置和最小 demo；维护者资料保留在仓库。公开 npm 与文档/Demo 已发布，当次本地、六环境、线上检查及独立审查通过。
- 发布源码提交 `4266da6adf75b0260483cbcbf002e1fb853753df`，标签 `v0.14.5` 指向该提交；后续发布状态记录提交为 `552648971ef5043d9618e9d66cf52d322765b5da`。

### 0.14.4｜2026-11-05

- 库统一使用 Rollup，源码与运行时不依赖 Vue、Webpack；应用保持原有工具链，提供默认按需加载、full 与显式特性子入口。
- 图片可在初始化时配置 HTTP 上传接口、请求字段和响应映射，各框架共用上传与生命周期回调；配置 Playground 支持修改初始化代码。
- 公开 npm `0.14.4`、文档和 Demo 已发布。标签 `v0.14.4` 指向 `71cf501626acee868718ab3b6ce9e247ed50f21c`；后续 E2E 时序修复与验证记录提交为 `0bc3f23ec39a4e12a72aa8328b1cc35c0ef816be`，未重复发布该 npm 版本。

### 0.13.0 与更早阶段｜历史摘要

- 0.13.0 是框架无关迁移的过渡版本：统一 `new LarkDoc(options)`、特性子入口、资源本地化、构建插件和部分原生 DOM UI；当时仍残留 Vue 主壳。旧的 Vue 内联、Webpack alias、产物预算和未完成清单不作为当前接入要求。
- 2026-10-30 的旧工具链修复包括异步区块装载、代码语言别名、自动保存、导入导出、媒体 HTML 及 Demo 资源同步。仍有效的行为由当前源码、[配置参考](./docs/guide/configuration.md)和[回归防护](./dev/04-回归防护清单.md)维护。
- 更早版本的详细阶段记录和回归结果保留在 Git 历史；可从发布基线 `ce12e60` 的根目录文档查看，不将历史观察直接列为当前缺陷或性能承诺。

<a id="documentation"></a>

## 文档维护与历史追溯

README 提供使用入口；本文维护当前规则和上线记录；`docs/` 保存网站页面与实际最小应用；`dev/` 保存模块回归规范；`requirements/`、`specs/` 保留必要的需求和验收上下文。修改某个主题时更新其现有出处，通过链接引用，避免再创建平行方案。

根目录旧接入指南已并入[业务保存与 Provider 接入](./docs/guide/view-integration.md)；旧优化/框架迁移计划的有效约束汇入本文和[代码结构约定](./dev/03-代码结构约定.md)。过时计划、重复版本日志及旧回归报告已移出当前工作树，原文仍可在 Git 历史查看。README 的背景、免责声明与协议保持完整。
