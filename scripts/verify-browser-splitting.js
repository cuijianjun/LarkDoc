'use strict'

/**
 * 真实浏览器验证：拆包后的按需加载确实生效（0.6.x）
 *
 * 依赖：playwright-core（NODE_PATH 指向已装 node_modules）+ 本机 chromium 缓存
 * 前置：Demo 已起（apps/vue2-webpack-node14: npm run dev）且已 npm run build:element
 * 运行：
 *   NODE_PATH=/Users/cjjxw/.workbuddy/binaries/node/workspace/node_modules \
 *   node scripts/verify-browser-splitting.js [vueUrl] [wcUrl]
 *
 * 断言清单（每个路由一组）：
 *  1. 编辑器挂载，工具栏可用
 *  2. 首屏没有下载 office / markdown / highlight / import-export 区块
 *     （math 与 mermaid vendor 会因初始内容含公式 / 图表而加载 —— 这正是按需生效的证据）
 *  3. WC 路由：element 主文件的**传输体积（gzip）**未超 size-limit 预算，且 raw
 *     未退回改造前的 2.16 MiB 单文件（raw 只当回归护栏，真预算看 gzip）
 *  4. 插入代码块 → highlight 区块按需下载 + 高亮类渲染（Vue 路由，暴露 window.__larkDoc）
 *  5. mermaid 懒 chunk 按需请求（import()，不再是 file-loader 落盘 + 插 <script>）+ 预览层渲染出 SVG
 *  6. 无 404、无页面脚本错误
 */

const path = require('path')
const fs = require('fs')
const zlib = require('zlib')
const { chromium } = require('playwright-core')

const VUE_URL = process.argv[2] || 'http://localhost:8080/lark-doc'
const WC_URL = process.argv[3] || 'http://localhost:8080/lark-doc-wc'

function findChromium() {
  if (process.env.PLAYWRIGHT_CHROMIUM_PATH) return process.env.PLAYWRIGHT_CHROMIUM_PATH
  const cache = path.join(process.env.HOME || '', 'Library', 'Caches', 'ms-playwright')
  if (!fs.existsSync(cache)) return null
  const dirs = fs.readdirSync(cache)
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
  for (const dir of dirs) {
    const candidates = [
      path.join(cache, dir, 'chrome-mac-x64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
      path.join(cache, dir, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
    ]
    for (const c of candidates) if (fs.existsSync(c)) return c
  }
  return null
}

const results = []
function record(name, ok, detail) {
  results.push({ name, ok, detail: detail || '' })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

/** 与首屏无关、必须按需下载的区块。math / mermaid 由初始内容决定，单独统计。 */
const SHOULD_BE_LAZY = /(office|markdown|highlight|import-export)[^/]*\.js(\?|$)/i
const ON_DEMAND_ALL = /(math|office|markdown|highlight|import-export|mermaid)[^/]*\.js(\?|$)/i
const kb = (v) => `${(v / 1024).toFixed(0)} KiB`
const mib = (v) => `${(v / 1024 / 1024).toFixed(2)} MiB`

/**
 * 拆包改造前的单文件基线：2.16 MiB（脚本清单注释里那条「改造前」）。
 * raw 体积只拿来当**回归护栏** —— 断言「不会再退回我们当初拆掉的那个单体」，
 * 真正的体积预算是 size-limit 的 gzip 口径（见 elementBudgetBytes）。
 */
const LEGACY_MONOLITH_BYTES = Math.round(2.16 * 1024 * 1024)

/** 把 size-limit 写的 "480 KB" 解析成字节；单位与 size-limit 一致（1 KB = 1024 B）。 */
function parseSizeLimit(value) {
  const matched = /^([\d.]+)\s*(B|KB|MB)?$/i.exec(String(value || '').trim())
  if (!matched) return 0
  const unit = (matched[2] || 'B').toUpperCase()
  const factor = unit === 'KB' ? 1024 : unit === 'MB' ? 1024 * 1024 : 1
  return Math.round(Number(matched[1]) * factor)
}

/**
 * element 产物的体积预算（字节，gzip 口径）。
 * 真相源是 package.json 的 size-limit —— 脚本不复制数字，否则预算就有两份，
 * 改一边忘另一边是迟早的事。
 */
function elementBudgetBytes() {
  const entries = require('../package.json')['size-limit'] || []
  const entry = entries.find((item) => /element/i.test(String((item && item.name) || '')))
  return entry ? parseSizeLimit(entry.limit) : 0
}

async function runRoute(page, url, label, isWc) {
  console.log(`\n—— ${label}（${url}）——`)
  const scripts = []
  const failures = []
  const pageErrors = []
  const onRequest = (request) => { if (request.resourceType() === 'script') scripts.push(request.url()) }
  const onResponse = (response) => { if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`) }
  const onError = (error) => pageErrors.push(String(error))
  page.on('request', onRequest)
  page.on('response', onResponse)
  page.on('pageerror', onError)

  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 })
  await page.waitForSelector('.ProseMirror', { timeout: 30000 })
  await page.waitForSelector('.lark-doc-toolbar', { timeout: 30000 })

  // 1. 挂载
  const buttons = await page.locator('.lark-doc-toolbar button').count()
  record(`[${label}] 编辑器挂载且工具栏可用`, buttons > 10, `按钮=${buttons}`)

  // 2. 首屏按需区块：office / markdown / highlight 必须缺席
  const firstScreen = scripts.slice()
  const leaked = firstScreen.filter((entry) => SHOULD_BE_LAZY.test(entry))
  const onDemand = firstScreen.filter((entry) => ON_DEMAND_ALL.test(entry))
  record(`[${label}] 首屏未下载 office / markdown / highlight 区块`, leaked.length === 0,
    leaked.slice(0, 3).join(' | ') || `首屏脚本 ${firstScreen.length} 个，按需区块 ${onDemand.length} 个（${onDemand.map((u) => u.split('/').pop()).join(',') || '无'}）`)

  // 3. WC：element 运行时 chunk 寻址正确（publicPath:'auto' 能解析到 /js/）
  if (isWc) {
    const chunk = firstScreen.find(entry => new URL(entry).pathname === '/js/lark-doc-element.umd.min.math.js')
    let ok = false
    let detail = '首屏未请求按需区块'
    if (chunk) {
      const response = await page.request.get(chunk)
      ok = response.status() === 200 && new URL(chunk).origin === new URL(url).origin
      detail = `${response.status()} ${chunk.split('/').pop()}`
    }
    record(`[${label}] element 按需区块按 publicPath:'auto' 正确寻址`, ok, detail)
    const mainUrl = new URL('/js/lark-doc-element.umd.min.js', url).toString()
    const mainResponse = await page.request.get(mainUrl)
    const mainBody = mainResponse.status() === 200 ? await mainResponse.body() : Buffer.alloc(0)
    // 体积按**传输口径**判（gzip）：这才是用户真正下载的量，预算读自 size-limit。
    // v0.6.1 时代写死在这里的「raw ≤ 1 MiB」是当时的产物体积，随功能增长早已失真
    // （现 1.61 MiB raw / 465 KiB gzip），留着只会制造假红。
    const budget = elementBudgetBytes()
    const gzipSize = mainBody.length ? zlib.gzipSync(mainBody, { level: 9 }).length : 0
    record(`[${label}] element 主文件 gzip 未超 size-limit 预算`, gzipSize > 0 && budget > 0 && gzipSize <= budget,
      `${mainResponse.status()} gzip=${kb(gzipSize)} / 预算 ${kb(budget)}（raw ${mib(mainBody.length)}）`)
    // raw 只做回归护栏：永远不许退回拆包前那个 2.16 MiB 单文件。
    record(`[${label}] element 主文件未退回改造前 2.16 MiB 单文件`, mainBody.length > 0 && mainBody.length <= LEGACY_MONOLITH_BYTES,
      `raw=${mib(mainBody.length)} / 护栏 ${mib(LEGACY_MONOLITH_BYTES)}`)
  }

  // 4. mermaid 懒 chunk 按需请求 + SVG（走初始内容里的图表块）
  //    ⚠️ 取证必须**先等结果**：NodeView 挂载后 300ms 才起渲染，3 MB 的 mermaid
  //    chunk 还要再等约 1.2s（实测）。直接在首屏快照上取证，拿到的是「chunk 还在路上」
  //    这个中间态 —— 那是脚本取证太早，不是产物没做到。
  //    注意：webpack JSONP 加载完会移除 <script>，只能从 request 事件里取证。
  await page.waitForSelector('.lark-doc-diagram svg', { timeout: 20000 }).catch(() => {})
  const mermaidChunk = scripts.find((entry) => /mermaid[^/]*\.js(\?|$)/i.test(entry)) || ''
  const diagram = await page.evaluate(() => ({
    injectedScript: !!document.querySelector('script[data-lark-doc-diagram="mermaid"]'),
    svg: document.querySelectorAll('.lark-doc-diagram svg').length,
  }))
  const mermaidSameOrigin = mermaidChunk ? new URL(mermaidChunk).host === new URL(url).host : false
  record(`[${label}] mermaid 懒 chunk 按需请求并渲染 SVG`,
    !!mermaidChunk && mermaidSameOrigin && diagram.svg > 0 && !diagram.injectedScript,
    `chunk=${mermaidChunk.split('/').pop() || '(未请求)'} svg=${diagram.svg} 注入script=${diagram.injectedScript}`)

  // 5. 代码块 → highlight 区块按需加载
  scripts.length = 0
  const key = isWc ? '__larkDocWc' : '__larkDoc'
  await page.waitForFunction(key => window[key]?.getEditor?.(), key)
  await page.evaluate(key => {
    window[key].getEditor().commands.setContent('<pre><code class="language-javascript">const answer = 42</code></pre>')
  }, key)
  await page.locator('.lark-doc-code [class^="hljs-"]').first().waitFor()
  const highlighted = await page.locator('.lark-doc-code [class^="hljs-"]').count()
  const pulled = scripts.filter((entry) => /highlight/i.test(entry))
  record(`[${label}] 代码块触发 highlight 区块下载并渲染高亮`, highlighted > 0 && pulled.length > 0,
    `高亮节点=${highlighted}，新增 highlight 脚本=${pulled.length}`)

  // 6. 无 404 / 无脚本错误
  record(`[${label}] 无 404 / 无页面脚本错误`, failures.length === 0 && pageErrors.length === 0,
    [...failures.slice(0, 2), ...pageErrors.slice(0, 2)].join(' | '))

  page.off('request', onRequest)
  page.off('response', onResponse)
  page.off('pageerror', onError)
}

async function main() {
  const executablePath = findChromium()
  if (!executablePath) throw new Error('未找到本机 chromium 缓存')
  const browser = await chromium.launch({ headless: true, executablePath })
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  try {
    await runRoute(page, VUE_URL, 'vue', false)
    await runRoute(page, WC_URL, 'wc', true)
  } finally {
    await browser.close()
  }
  const failed = results.filter((item) => !item.ok)
  console.log(`\n${results.length - failed.length}/${results.length} 项通过`)
  if (failed.length) process.exit(1)
}

main().catch((error) => {
  console.error('验证脚本异常:', error)
  process.exit(1)
})
