# lark-doc 内网安装与接入指南（新手版）

> 飞书风格的富文本编辑器，一个包同时支持 **Vue 2 + Webpack 4** 和 **Vue 3 + Vite**。
> 本指南带你从零开始，在**内网 Windows 机器**上装好、跑起来、写进自己的项目。
>
> 版本：`lark-doc@{{SDK_VERSION}}`

---

## 0. 你需要准备什么

| 项目 | 要求 |
|---|---|
| 操作系统 | Windows x64 |
| 解压工具 | 能解压 zip（系统自带即可） |
| Git Bash | 安装 Git for Windows 后自带（命令都在这里敲） |
| 一个已有的 Vue 项目 | Vue2（webpack4）或 Vue3（vite）都可以 |

> **全程不用联网**：压缩包里已经带了 Node 运行时、npm 和全部依赖，内网 `npm i` 直接装成功。

---

## 1. 压缩包里有什么

两个 zip 对应两个环境，按你的项目二选一：

```
lark-doc-vue2-webpack4-{{SDK_VERSION}}-windows-x64.zip   ← Vue2 + Webpack4 用这个
lark-doc-vue3-vite-{{SDK_VERSION}}-windows-x64.zip       ← Vue3 + Vite 用这个
```

解压任意一个，得到：

```
demo/                    示例工程（可先跑通看效果，也是接入参考）
tools/node/              打包好的 Node + npm（内网机器不用自己装）
vendor/lark-doc-{{SDK_VERSION}}.tgz   内网自包含安装包（核心）
vendor/npm-cache/        离线依赖缓存（npm i 从这里取，不联网）
README.md                本说明
SHA256SUMS.txt           文件校验清单
```

> `demo`、`tools`、`vendor` 三个目录的**相对位置不要动**。

---

## 2. 先跑通 demo（验证环境，10 分钟）

这一步不是必须，但强烈建议先做，能立刻确认「装得起来」。

1. 解压 zip，进入 `demo` 目录。
2. 在 `demo` 目录打开 **Git Bash**，逐行执行：

```bash
export PATH="$(cd ../tools/node && pwd):$PATH"
export npm_config_prefix="$(cygpath -aw ../tools/node)"
npm i
```

3. 启动：

| 环境 | 启动命令 | 浏览器打开 |
|---|---|---|
| Vue 2 | `npm run dev` | http://127.0.0.1:4174 |
| Vue 3 | `npm run dev -- --host 127.0.0.1 --port 5173 --strictPort` | http://127.0.0.1:5173 |

看到编辑器、能输入文字、点「读取 JSON」能出内容，就说明环境通了。

---

## 3. 接入你自己的项目

### 3.1 安装 SDK

1. 在你的**项目根目录**新建 `vendor/` 目录，把 `vendor/lark-doc-{{SDK_VERSION}}.tgz` 拷进去。
2. 改项目 `package.json`，在 `dependencies` 里加：

```json
{
  "dependencies": {
    "lark-doc": "file:./vendor/lark-doc-{{SDK_VERSION}}.tgz"
  }
}
```

3. 项目根目录执行：

```bash
npm install --no-audit --no-fund
```

4. 验证装上了：

```bash
node -e "console.log(typeof require('lark-doc').LarkDoc)"   # 输出 function 就对了
```

> 注意：SDK 已内置全部运行依赖，**不要**加 `--legacy-peer-deps`（npm 6 会报错），也**不要**再装 `@tiptap/vue-2`（会双实例）。

#### 已经装过旧版本（intranet.1），怎么换成本版

旧包在 webpack 4 项目里会报 11 条 `Can't resolve '@tiptap/pm/xxx'`，本版已修复，按下面顺序换：

```bash
# 1. 停掉 dev server，删干净旧包与锁文件
rm -rf node_modules package-lock.json

# 2. 把 vendor/ 里的 tgz 换成新版（文件名带 intranet.2）
#    同时改 package.json 的依赖指向新文件名

# 3. 重新装
npm install --no-audit --no-fund
```

> 只删 `node_modules/lark-doc` 不够：旧版把 `@tiptap/pm` 提到了项目顶层，残留的旧拷贝还会被 webpack 4 解析到。整包删干净最省事。

---

### 3.2 Vue 2 接入

新建 `src/components/LarkDocDemo.vue`：

```vue
<template>
  <section>
    <button :disabled="!ready" @click="readJSON">读取文档 JSON</button>
    <div ref="host" class="larkdoc-host"></div>
  </section>
</template>

<script>
import { LarkDoc } from 'lark-doc'
import 'lark-doc/style.css'

export default {
  data() {
    return { ready: false }
  },
  mounted() {
    this.doc = new LarkDoc({
      element: this.$refs.host,
      title: '我的文档',
      content: '<p>你好，现在可以开始编辑。</p>',
      storage: 'none',
      onReady: () => { this.ready = true },
      onUpdate: ({ json }) => { console.log('文档已更新', json) },
    })
  },
  beforeDestroy() {
    if (this.doc) this.doc.destroy()
  },
  methods: {
    readJSON() {
      console.log(JSON.stringify(this.doc.getJSON(), null, 2))
    },
  },
}
</script>

<style scoped>
.larkdoc-host { min-height: 420px; }
</style>
```

在页面里引用：

```vue
<template>
  <LarkDocDemo />
</template>

<script>
import LarkDocDemo from './components/LarkDocDemo.vue'
export default { components: { LarkDocDemo } }
</script>
```

---

### 3.3 Vue 3 接入

新建 `src/components/LarkDocDemo.vue`：

```vue
<template>
  <section>
    <button :disabled="!ready" @click="readJSON">读取文档 JSON</button>
    <div ref="host" class="larkdoc-host"></div>
    <pre v-if="output">{{ output }}</pre>
  </section>
</template>

<script>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { LarkDoc } from 'lark-doc'
import 'lark-doc/style.css'

export default {
  setup() {
    const host = ref(null)
    const ready = ref(false)
    const output = ref('')
    let doc

    onMounted(() => {
      doc = new LarkDoc({
        element: host.value,
        title: '我的文档',
        content: '<p>你好，现在可以开始编辑。</p>',
        storage: 'none',
        onReady: () => { ready.value = true },
        onUpdate: ({ json }) => { console.log('文档已更新', json) },
      })
    })

    onBeforeUnmount(() => { if (doc) doc.destroy() })

    function readJSON() {
      output.value = JSON.stringify(doc.getJSON(), null, 2)
    }

    return { host, ready, output, readJSON }
  },
}
</script>

<style scoped>
.larkdoc-host { min-height: 420px; }
</style>
```

在页面里引用：

```vue
<template>
  <LarkDocDemo />
</template>

<script>
import LarkDocDemo from './components/LarkDocDemo.vue'
export default { components: { LarkDocDemo } }
</script>
```

---

## 4. 常用配置

所有配置都在 `new LarkDoc({ ... })` 里改：

| 参数 | 用途 |
|---|---|
| `element` | 编辑器挂载的 DOM 节点（必填） |
| `title` | 初始文档标题 |
| `content` | 初始正文，传 HTML 或已保存的文档 JSON |
| `storage: 'none'` | 不自动保存，由你的业务自己存 |
| `onReady` | 编辑器就绪回调 |
| `onUpdate` | 内容变化回调，`{ json }` 是文档 JSON |

### 保存 / 恢复文档

```js
// 保存：onUpdate 里把 json 存到你自己的接口
onUpdate: ({ json }) => saveToServer(json)

// 恢复：初始化时把之前存的 json 传进 content
content: savedJson,   // 传对象就是 JSON 格式
```

### 图片上传到自己的服务器

```js
new LarkDoc({
  element: host,
  uploader: {
    action: 'http://你的内网地址/api/upload',
    fieldName: 'file',
    response: {
      success: { path: 'code', equals: 0 },
      url: 'data.url',
    },
    onSuccess: (event) => console.log('上传成功', event.result.url),
  },
})
```

不配 `uploader` 时，选图默认转成 Base64 存本地。

---

## 5. 常见问题

| 现象 | 解决 |
|---|---|
| `npm i` 报 401 / 找不到包 | 确认用的是 `vendor/` 里的 tgz，不是 `npm install lark-doc`（那会去公网） |
| 界面样式乱 | 检查有没有 `import 'lark-doc/style.css'` |
| 报 `Module not found: Can't resolve '@tiptap/pm/xxx'`（一串 11 条） | 这是 `intranet.1` 的已知缺陷：CJS 产物把 ProseMirror 当外部依赖，而 **webpack 4 不认 `package.json` 的 `exports` 字段**，`@tiptap/pm/commands` 这类子路径解析不到。`intranet.2` 起已把 ProseMirror 全量内联进产物，**换成新版并删 `node_modules` 重装即可**。不要去手改 `node_modules/@tiptap/pm/*` 里的文件绕过，那只是掩盖问题。 |
| 升级版本报 `EINTEGRITY` | 必须换版本号（同版本号重打会冲突），升级时先删 `node_modules` 和锁文件重装 |

---

## 6. 注意事项

1. **部署时 `dist` 整个目录都拷**：`pm/`、`features/`、`fonts/` 是动态加载目标，缺了公式/图表/导入导出会 404。
2. **协作（collab）功能本内网包不含**：需要自建服务端，属可选高级功能。
3. 本包**不能** `npm publish` 到公共 registry（依赖是内网闭包）。
