import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const target = 'chrome79'

export default defineConfig({
  base: './',
  build: { target, cssTarget: target },
  // Vite 的开发客户端也是 .mjs，不走生产构建的 target。
  esbuild: { target, include: /\.(?:m?[jt]s|[jt]sx)$/, exclude: [] },
  optimizeDeps: { esbuildOptions: { target } },
  plugins: [vue()],
})
