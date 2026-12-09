<template>
  <section>
    <button :disabled="!ready" @click="readJSON">读取文档 JSON</button>
    <div ref="host" class="larkdoc-host"></div>
    <pre v-if="output">{{ output }}</pre>
  </section>
</template>

<script>
import { LarkDoc } from 'lark-doc'
import 'lark-doc/style.css'

export default {
  data() {
    return { ready: false, output: '' }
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
      this.output = JSON.stringify(this.doc.getJSON(), null, 2)
    },
  },
}
</script>

<style scoped>
.larkdoc-host { min-height: 420px; }
pre { max-height: 240px; overflow: auto; white-space: pre-wrap; }
</style>
