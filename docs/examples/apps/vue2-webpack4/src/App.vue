<template>
  <main>
    <div class="status">
      <strong>Vue {{ vueVersion }} + Webpack4</strong>
      <span>正文更新：{{ updates }}</span>
      <span role="status">图片：{{ uploadStatus }}</span>
      <button :disabled="!ready" @click="readJSON">读取 JSON</button>
    </div>
    <div ref="host" />
    <pre v-if="output">{{ output }}</pre>
  </main>
</template>

<script>
import Vue from 'vue'
import { LarkDoc } from 'lark-doc'
import 'lark-doc/dist/lark-doc.css'

export default {
  data: () => ({ vueVersion: Vue.version, ready: false, updates: 0, uploadStatus: '等待选图（本地 base64）', output: '' }),
  mounted() {
    // 编辑器使用普通实例字段，避免进入 Vue2 的响应式系统。
    this.doc = new LarkDoc({
      element: this.$refs.host,
      title: 'Vue2 + Webpack4',
      content: [
        '<h1>第一章 项目概述</h1>',
        '<p>这是一段正文，用于验证编辑器的基础文本渲染。</p>',
        '<h2>1.1 背景与目标</h2>',
        '<p>二级标题下的正文段落。</p>',
        '<h3>1.1.1 核心指标</h3>',
        '<p>三级标题下的正文段落。</p>',
        '<h2>1.2 数据对比</h2>',
        '<table><thead><tr><th>项目</th><th>第一季度</th><th>第二季度</th></tr></thead>',
        '<tbody><tr><td>营收</td><td>120 万</td><td>180 万</td></tr>',
        '<tr><td>成本</td><td>80 万</td><td>95 万</td></tr>',
        '<tr><td>利润</td><td>40 万</td><td>85 万</td></tr></tbody></table>',
        '<h3>1.2.1 小结</h3>',
        '<p>表格下方的三级标题，用于验证目录多级高亮。</p>',
        '<h2>1.3 后续计划</h2>',
        '<p>继续向下滚动即可触发工具栏固定效果。</p>',
        '<h1>第二章 实施路径</h1>',
        '<p>第二章的正文内容，用于验证长文档下的目录跳转吸顶效果。</p>',
        '<h2>2.1 阶段一</h2>',
        '<p>阶段一的详细说明段落，用于撑开文档高度。</p>',
        '<h2>2.2 阶段二</h2>',
        '<p>阶段二的详细说明段落，继续向下滚动验证吸顶。</p>',
        '<h3>2.2.1 里程碑</h3>',
        '<p>里程碑的说明文字，验证多级标题在长文档中的跳转。</p>',
        '<h2>2.3 阶段三</h2>',
        '<p>阶段三的说明文字，让文档有足够的滚动空间。</p>',
        '<h1>第三章 风险与对策</h1>',
        '<p>第三章正文，用于进一步撑开文档长度。</p>',
        '<h2>3.1 主要风险</h2>',
        '<p>主要风险的描述段落。</p>',
        '<h2>3.2 应对措施</h2>',
        '<p>应对措施的详细说明。</p>',
        '<h3>3.2.1 短期措施</h3>',
        '<p>短期措施的说明文字。</p>',
        '<h2>3.3 应急预案</h2>',
        '<p>应急预案的内容描述。</p>',
      ].join(''),
      storage: 'none',
      layout: { headerVisible: true, titleBarFixed: true, toolbarFixed: true },
      uploader: {
        onStart: event => { this.uploadStatus = `上传中（${event.mode}）` },
        onSuccess: () => { this.uploadStatus = '取得图片结果' },
        onError: event => { this.uploadStatus = event.error.message },
        onSettled: event => { this.uploadStatus = `${event.status}（${event.mode}）` },
      },
      onReady: () => { this.ready = true },
      onUpdate: () => { this.updates += 1 },
    })
  },
  beforeDestroy() {
    this.doc.destroy()
    this.doc = null
  },
  methods: {
    readJSON() { this.output = JSON.stringify({ title: this.doc.getTitle(), content: this.doc.getJSON() }, null, 2) },
  },
}
</script>

<style>
body { margin: 0; font: 14px system-ui, sans-serif; color: #243042; background: #f6f8fc; } main { padding: 16px; } button { padding: 7px 12px; cursor: pointer; } pre { max-height: 220px; overflow: auto; white-space: pre-wrap; } .status { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 12px; }
</style>
