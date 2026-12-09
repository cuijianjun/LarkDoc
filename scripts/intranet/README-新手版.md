# lark-doc 内网安装与使用指南（新手版）

> 一个飞书风格的富文本编辑器，支持 Vue2 和 Vue3。本指南带你从零开始，在**内网 Windows 环境**装好并跑起来。
>
> 版本：`lark-doc@{{VERSION}}`

---

## 0. 你需要先有的东西

| 需要 | 说明 |
|---|---|
| Node.js | 14.21.3 以上（建议 18+） |
| npm | 6.x（Node 14 自带）或更高 |
| 一个 Vue2 或 Vue3 项目 | 已经 `npm install` 能跑起来的那种 |

> 全程**不需要联网**，不需要访问公网 npm。

---

## 1. 压缩包里有什么

```
{{TGZ_NAME}}         内网自包含安装包（推荐用这个）
{{ZIP_NAME}}     解压即得 node_modules（兜底方案）
{{THIN_NAME}}             依赖走私服的薄包（私服齐全才用）
deps-tgz/                             私服缺包时补的单个包
deps-manifest.txt                     依赖清单
check-deps.js                         私服自检脚本
INSTALL-内网.md                       三方案安装说明
sha256.txt                            文件校验清单
```

---

## 2. 安装（二选一）

### 方式 A：vendor + npm（推荐）

把 `{{TGZ_NAME}}` 拷到你的项目 `vendor/` 目录，然后改 `package.json`：

```json
{
  "dependencies": {
    "lark-doc": "file:./vendor/{{TGZ_NAME}}"
  }
}
```

在项目根目录执行：

```bash
npm install --no-audit --no-fund
```

装完验证：

```bash
node -e "console.log(typeof require('lark-doc').LarkDoc)"   # 输出 function 就对了
```

### 方式 B：解压直铺（不用 npm）

把 `{{ZIP_NAME}}` 解压到项目根目录，得到 `node_modules/lark-doc/`。
`package.json` 写 `"lark-doc": "{{VERSION}}"`（精确版本，不带 `^`）。

> 注意：之后别跑 `npm ci`，它会先删掉 node_modules。

---

## 3. Vue2 项目接入

### 3.1 新建组件 `LarkDocDemo.vue`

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

### 3.2 在页面里用

```vue
<template>
  <LarkDocDemo />
</template>

<script>
import LarkDocDemo from './components/LarkDocDemo.vue'
export default {
  components: { LarkDocDemo },
}
</script>
```

> 关键点：
> - `import { LarkDoc } from 'lark-doc'` —— 主入口，Vue2 直接用。
> - **必须单独引样式** `import 'lark-doc/style.css'`，否则界面会乱。
> - 编辑器实例放在 `this.doc`，**不要放进 `data()`**。
> - 组件销毁时调 `this.doc.destroy()`。

---

## 4. Vue3 项目接入

Vue3 推荐用 Web Component 方式（`<lark-doc>` 标签），不依赖 Vue2 渲染层。

### 4.1 注册组件

在 `main.js` 里加一行：

```js
import { createApp } from 'vue'
import App from './App.vue'
import 'lark-doc/element'          // 注册 <lark-doc> 标签
import 'lark-doc/style.css'

createApp(App).mount('#app')
```

### 4.2 在页面里用

```vue
<template>
  <lark-doc
    :content="content"
    content-format="html"
    title="我的文档"
    storage="none"
    @lark-doc-change="onChange"
  />
</template>

<script setup>
import { ref } from 'vue'
import { resolveVue3Attrs, VUE3_EVENTS } from 'lark-doc/vue3'

const content = ref('<p>你好，Vue3 环境。</p>')
const onChange = (event) => {
  console.log('文档变化', event.detail)
}
</script>
```

> 关键点：
> - `import 'lark-doc/element'` 注册 `<lark-doc>` 自定义元素。
> - 事件是 CustomEvent，用 `@lark-doc-change` 监听，数据在 `event.detail`。
> - 也可以用 `resolveVue3Attrs()` 帮你序列化属性。

---

## 5. 常用配置

在 `new LarkDoc({ ... })` 里改参数：

| 参数 | 用途 |
|---|---|
| `element` | 编辑器挂载的 DOM 节点 |
| `title` | 初始文档标题 |
| `content` | 初始正文，传 HTML 或已保存的文档 JSON |
| `storage: 'none'` | 不自动保存，由你的业务自己存 |
| `onReady` | 编辑器就绪回调 |
| `onUpdate` | 内容变化回调，`{ json }` 是文档 JSON |

### 保存和恢复文档

```js
// 保存（onUpdate 里拿到 json 存到你自己的接口）
onUpdate: ({ json }) => {
  saveToServer(json)
}

// 恢复（初始化时把之前存的 json 传进 content）
content: savedJson,   // 传对象就是 JSON 格式
```

### 图片上传

默认选图会转成 Base64 存在本地。要上传到你自己的服务器，传 `uploader`：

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

---

## 6. 常见问题

### 装不上 / 报 401

- 确认用的是**内网包** `{{TGZ_NAME}}`，不是 `npm install lark-doc`（那会去公网找）。
- 别加 `--legacy-peer-deps`（npm 6 没有这个参数，会报 unknown option）。

### 界面样式乱

- 检查有没有 `import 'lark-doc/style.css'`。

### 报 `Cannot find module '@tiptap/pm/xxx'`

- 说明走了 CJS 入口但包内依赖被删了。用方式 A 重装，别手动删 `node_modules/lark-doc/node_modules`。

### 升级版本

- 必须换版本号（如 {{VERSION}} → 0.14.15），同版本号重打会报 `EINTEGRITY`。

---

## 7. 注意事项

1. **部署时 `dist` 整个目录都拷**：`pm/`、`features/`、`fonts/` 是动态加载目标，缺了公式/图表/导入导出会 404。
2. **不要装 `@tiptap/vue-2`**：dist 已内联 tiptap，再装会双实例。
3. **协作（collab）功能本内网包不含**：需要自建 yjs/hocuspocus 服务端，属可选高级功能。
4. 本包**不能** `npm publish` 到公共 registry（dependencies 是内网闭包）。
