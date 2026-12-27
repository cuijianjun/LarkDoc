# LarkDoc Windows 内网安装

Vue 2 + Webpack 4 和 Vue 3 + Vite 共用 `lark-doc-{{SDK_VERSION}}.tgz`。两个 ZIP 各自带 Windows x64 的 Node、npm、依赖缓存和示例工程。

## 1. 解压并启动

选择宿主对应的 ZIP 并解压，保留 `demo`、`tools` 和 `vendor` 的相对位置。在 `demo` 目录打开 **Git Bash**，逐行执行。

两个包都自带 **npm 6.14.18**。Vue 2 用 Node 14.21.3，Vue 3 用 Node 22.23.3。请用各自包里的工具，不用更改电脑全局版本。保留随包的 v1 锁文件和离线缓存。

```bash
export PATH="$(cd ../tools/node && pwd):$PATH"
export npm_config_prefix="$(cygpath -aw ../tools/node)"
npm -v    # 应显示 6.14.18
npm i
```

如果只看到 `npm WARN optional` 跳过其他平台的依赖（如 `fsevents`），且最后显示 `added` 或 `up to date`，可以继续。出现 `npm ERR!` 请停止，先核对 npm 版本、解压目录和离线缓存。

| 宿主 | 启动命令 | 浏览器地址 |
| --- | --- | --- |
| Vue 2 | `npm run dev` | [本机 4174](http://127.0.0.1:4174) |
| Vue 3 | `npm run dev -- --host 127.0.0.1 --port 5173 --strictPort` | [本机 5173](http://127.0.0.1:5173) |

打开页面后编辑正文，再点「读取 JSON」。示例代码在 `demo/src/App.vue`。Vue 2 修改代码后重启开发服务，Vue 3 支持热更新。两套都可用 `npm run build` 生成 `dist`。

### 保存和重开图表

1. 在工具栏点「图表」，选一种图，点「编辑源码」。改完文字后可直接保存，不用先切回预览。
2. 示例默认不保存。想在本机试用，把 `demo/src/App.vue` 中的 `storage: 'none'` 改为 `storage: 'local'`，重启示例，在同一浏览器点「保存」后刷新，检查图形和源码。
3. 接入后台时保留 `storage: 'none'`，保存 `doc.getJSON()` 返回的正文对象，下次将它传给 `content`。如果使用 HTML，请勿压缩代码块的空白或重复转义换行。

图表报错时可直接修改源码。饼图至少要有一个大于 0 的数值，时序图要有参与者或消息。

**Chrome 79** 随包示例已配置。已有 Vue 3 项目请把 `demo/vite.config.js` 的 `target` 常量和 `build`、`esbuild`、`optimizeDeps` 三项合并到宿主配置，保留原插件。更新 SDK 和样式后重启开发服务，发布前重新构建。

## 2. 配置导入和导出格式

打开 `demo/src/App.vue`，Vue 2 和 Vue 3 写法相同。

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

## 3. 接入已有宿主

首次安装和旧版升级用同一条命令。先停止开发服务，保留项目的 `node_modules` 和 `package-lock.json`。将压缩包里的 `vendor/lark-doc-{{SDK_VERSION}}.tgz` 复制到项目根目录的 `vendor` 文件夹，不要解开 tgz。

在项目根目录打开 Git Bash 或 PowerShell，确认 `npm -v` 为 6.14.18，然后执行以下命令。

```bash
npm i 'lark-doc@file:./vendor/lark-doc-{{SDK_VERSION}}.tgz' --save-exact --offline --no-audit --no-fund
```

执行 `node -p "require('./node_modules/lark-doc/package.json').version"`，应显示 `{{SDK_VERSION}}`。再按项目原来的方式构建、启动。提交项目时保留新 tgz、package.json 和锁文件。

SDK 已预编译，无需单独安装编辑器依赖。宿主项目仍需备齐自己的依赖及离线缓存。如果提示 `ENOTCACHED`，先补齐报错中指定的包和版本。若出现 `EPERM` 或 `ENOENT`，保留日志和锁文件，检查旧目录是否被占用或缺失，不要清空离线缓存。

Vue 2 + Webpack 4 使用下面的 Options API 组件。Vue 3 将样式导入改为 `import 'lark-doc/style.css'`。注册组件后用宿主原有的 `npm run dev` 启动。

```vue
<template>
  <div>
    <button type="button" :disabled="!ready" @click="readJSON">读取 JSON</button>
    <div ref="editor"></div>
    <pre v-if="output">{{ output }}</pre>
  </div>
</template>

<script>
import { LarkDoc } from 'lark-doc'
import 'lark-doc/dist/lark-doc.css'

export default {
  data() { return { ready: false, output: '' } },
  mounted() {
    this.doc = new LarkDoc({
      element: this.$refs.editor,
      content: '<p>开始编辑</p>',
      storage: 'none',
      features: { mention: false, translation: false, shortcutHelp: false },
      help: { enabled: false },
      onReady: () => { this.ready = true },
    })
  },
  beforeDestroy() { this.doc.destroy() },
  beforeUnmount() { this.doc.destroy() },
  methods: {
    readJSON() { this.output = JSON.stringify(this.doc.getJSON(), null, 2) },
  },
}
</script>
```

`content` 可传 HTML 或文档 JSON。`storage: 'none'` 由宿主负责保存正文。提交宿主项目时一并保留 SDK 文件和 `package-lock.json`。
