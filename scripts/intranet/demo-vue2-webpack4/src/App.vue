<template>
  <div id="app">
    <h1>lark-doc Vue2 + Webpack4 Demo</h1>
    <LarkDocDemo />
  </div>
</template>

<script>
import LarkDocDemo from './components/LarkDocDemo.vue'

export default {
  name: 'App',
  components: { LarkDocDemo },
}
</script>

<style>
body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
#app { padding: 16px; }
</style>
