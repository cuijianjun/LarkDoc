# Windows 离线使用 LarkDoc {{SDK_VERSION}}

## 1. 安装并打开示例

准备 Windows x64 和 Git Bash（安装 Git for Windows 时自带）。ZIP 里已有 Node、npm 和示例依赖，无需联网或另装 Vue。

1. 选一个 ZIP，完整解压到短路径，例如 `C:\ld2` 或 `C:\ld3`。保留 `demo`、`tools`、`vendor` 和 `demo/.npmrc`。
2. 进入解压后的 **demo 文件夹**，在空白处右键选 **Open Git Bash here**。逐行运行下面的命令。每次新开终端都要先执行前两行。

两个包都自带 **npm 6.14.18**。Vue 2 用 Node 14.21.3，Vue 3 用 Node 22.23.3。请用各自包里的工具，不用更改电脑全局版本。保留随包的 v1 锁文件和离线缓存。

```bash
export PATH="$(cd ../tools/node && pwd):$PATH"
export npm_config_prefix="$(cygpath -aw ../tools/node)"
npm -v    # 应显示 6.14.18
npm i
```

如果只看到 `npm WARN optional` 跳过其他平台的依赖（如 `fsevents`），且最后显示 `added` 或 `up to date`，可以继续。出现 `npm ERR!` 请停止，先核对 npm 版本、解压目录和离线缓存。

3. 安装完成后，在同一窗口运行对应命令。保持窗口打开。

| ZIP 文件名包含 | 启动命令 | 浏览器打开 |
| --- | --- | --- |
| vue2-webpack4 | `npm run dev` | [http://127.0.0.1:4174](http://127.0.0.1:4174) |
| vue3-vite | `npm run dev -- --host 127.0.0.1 --port 5173 --strictPort` | [http://127.0.0.1:5173](http://127.0.0.1:5173) |

在正文输入几个字，点「读取 JSON」。下方出现刚输入的文字就成功了。

**Chrome 79** 随包示例已配置。已有 Vue 3 项目请把 `demo/vite.config.js` 的 `target` 常量和 `build`、`esbuild`、`optimizeDeps` 三项合并到宿主配置，保留原插件。更新 SDK 和样式后重启开发服务，发布前重新构建。

## 2. 修改配置，开始开发

打开 `demo/src/App.vue`，找到 `new LarkDoc({ ... })`，修改已有配置，不要重复添加同名字段。

- **初始内容**可将 `content` 的值改为 `'<p>我的第一篇文档</p>'`，也可以传入保存过的正文 JSON 对象。
- **隐藏第一行**可将 `layout` 中的 `headerVisible` 改为 `false`。导入、导出等操作会移入工具栏的「更多」。
- **保存文档**时参考示例的 `readJSON()`。把返回的 `title` 和 `content` 存到自己的后台，下次初始化时分别传回。示例用 `storage: 'none'`，刷新会丢失修改。

### 保存和重开图表

1. 在工具栏点「图表」，选一种图，点「编辑源码」。改完文字后可直接保存，不用先切回预览。
2. 示例默认不保存。想在本机试用，把 `demo/src/App.vue` 中的 `storage: 'none'` 改为 `storage: 'local'`，重启示例，在同一浏览器点「保存」后刷新，检查图形和源码。
3. 接入后台时保留 `storage: 'none'`，保存 `doc.getJSON()` 返回的正文对象，下次将它传给 `content`。如果使用 HTML，请勿压缩代码块的空白或重复转义换行。

图表报错时可直接修改源码。饼图至少要有一个大于 0 的数值，时序图要有参与者或消息。

### 限制导入和导出格式

在 `new LarkDoc({ ... })` 里，把下面这段放在 `storage: 'none',` 下一行。已有 `importExport` 时直接修改它。

```js
importExport: {
  importFormats: ['docx', 'md'],
  exportFormats: ['pdf', 'docx', 'json'],
},
```

这样只能导入 Word 和 Markdown，导出菜单依次显示「打印 / PDF」「Word」「JSON」。选择「打印 / PDF」可另存为 PDF，只输出正文。要去掉日期和网址，请在打印窗口取消勾选「页眉和页脚」。

| 文件格式 | 配置值 | 支持操作 |
| --- | --- | --- |
| Word、Markdown、HTML、JSON | `docx`、`md`、`html`、`json` | 导入和导出 |
| 纯文本、PDF | `txt`、`pdf`（兼容 `print`） | 仅导出 |

省略某个列表、传空数组或全部填错时，该列表恢复默认全部格式。要隐藏入口，在 `importExport` 里加 `importEnabled: false` 或 `exportEnabled: false`。

Vue 2 修改后按 `Ctrl+C` 停止，再执行 `npm run dev` 并刷新。Vue 3 保存代码后会自动更新。要生成生产文件，先停止服务再执行 `npm run build`，结果在 `demo/dist`。

## 3. 接到已有项目（可选）

首次安装和旧版升级用同一条命令。先停止开发服务，保留项目的 `node_modules` 和 `package-lock.json`。将压缩包里的 `vendor/lark-doc-{{SDK_VERSION}}.tgz` 复制到项目根目录的 `vendor` 文件夹，不要解开 tgz。

在项目根目录打开 Git Bash 或 PowerShell，确认 `npm -v` 为 6.14.18，然后执行以下命令。

```bash
npm i 'lark-doc@file:./vendor/lark-doc-{{SDK_VERSION}}.tgz' --save-exact --offline --no-audit --no-fund
```

执行 `node -p "require('./node_modules/lark-doc/package.json').version"`，应显示 `{{SDK_VERSION}}`。再按项目原来的方式构建、启动。提交项目时保留新 tgz、package.json 和锁文件。

SDK 已预编译，无需单独安装编辑器依赖。宿主项目仍需备齐自己的依赖及离线缓存。如果提示 `ENOTCACHED`，先补齐报错中指定的包和版本。若出现 `EPERM` 或 `ENOENT`，保留日志和锁文件，检查旧目录是否被占用或缺失，不要清空离线缓存。

将同版本示例的 `demo/src/App.vue` 复制为项目的 `src/components/LarkDocDemo.vue`。去掉示例页底部的全局样式，保留编辑器 CSS 导入和销毁代码。在目标页面导入该组件，Vue 2 还需在 `components` 中注册，然后在模板里放入 `<LarkDocDemo />`。按原项目方式启动。

如果示例安装提示 `ENOTCACHED`，请检查是否在 `demo` 目录、是否完整解压了 `vendor/npm-cache`，并重新执行第 1 步的命令。保留随包的 `package-lock.json`。
