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
    const ready = ref(false)
    const output = ref('')
    const host = ref(null)
    let doc = null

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

    onBeforeUnmount(() => {
      if (doc) doc.destroy()
    })

    const readJSON = () => {
      output.value = JSON.stringify(doc.getJSON(), null, 2)
    }

    return { ready, output, host, readJSON }
  },
}
</script>

<style scoped>
.larkdoc-host { min-height: 420px; }
pre { max-height: 240px; overflow: auto; white-space: pre-wrap; }
</style>
