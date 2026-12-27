#!/usr/bin/env node
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { rollup } from 'rollup'
import { createHash } from 'node:crypto'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { elementPackNames, elementPackStyles, FEATURE_TARGETS, featureNames, getRollupConfig, isRuntimeChunk, mermaidTarget, MERMAID_FILES, PM_NAMES } from '../rollup.config.mjs'
import { compressDelivery } from './compress-dist.mjs'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const DIST = resolve(ROOT, 'dist')
const requestedTarget = process.env.ROLLUP_TARGET || process.argv[2] || 'esm'
const target = requestedTarget === 'features' ? 'features' : requestedTarget
const CACHE_FILE = resolve(ROOT, '_codex/rollup-inputs.json')
let inputCache = {}
try {
  const cached = JSON.parse(readFileSync(CACHE_FILE, 'utf8'))
  if (cached && typeof cached === 'object' && !Array.isArray(cached)) inputCache = cached
} catch (_) { /* 首次构建或缓存损坏时重新生成。 */ }
const rollupCaches = new Map()
const verifiedBuilds = new Map()
// 构建图的单一写入者：所有目标往这份对象上记，main 末尾一次落盘。
let graphState = null
const runtimeAssets = [
  ['src/styles', 'src/styles'],
  ['src/components/lark-doc', 'src/components/lark-doc'],
  ['src/assets/fonts/katex', 'fonts'],
]

function filesUnder(root, directory) {
  const files = []
  for (const entry of readdirSync(resolve(root, directory), { withFileTypes: true })) {
    const file = `${directory}/${entry.name}`
    if (entry.isDirectory()) files.push(...filesUnder(root, file))
    else files.push(file)
  }
  return files.sort()
}

function fileHash(file) {
  const data = readFileSync(file)
  return { size: data.length, hash: createHash('sha256').update(data).digest('hex') }
}

function fileRecords(root, files) {
  return Object.fromEntries([...new Set(files)].sort().map(file => [file, fileHash(resolve(root, file))]))
}

function recordsFingerprint(records) {
  return createHash('sha256').update(process.versions.node.split('.')[0])
    .update(JSON.stringify(Object.entries(records).sort(([a], [b]) => a.localeCompare(b)))).digest('hex')
}

export function inputFingerprint(files, root = ROOT) {
  return recordsFingerprint(fileRecords(root, files))
}

function readGraph(dist = DIST) {
  try {
    const graph = JSON.parse(readFileSync(resolve(dist, 'lark-doc-graph.json'), 'utf8'))
    return graph && typeof graph === 'object' && !Array.isArray(graph) ? graph : {}
  } catch (_) { return {} }
}

function graphFingerprint(graph) {
  return createHash('sha256').update(JSON.stringify(graph)).digest('hex')
}

function assertExpectedOutputs(name, outputs, dist) {
  for (const file of expectedFiles(name)) {
    if (!outputs.includes(file) || !existsSync(resolve(dist, file)) || statSync(resolve(dist, file)).size === 0) {
      throw new Error(`Rollup 构建结束但产物缺失或为空：${file}`)
    }
  }
}

export function normalizeOutput(output, options, dist = DIST) {
  const directory = options.dir || dirname(options.file)
  const names = new Map(output.map(item => [item.fileName, relative(dist, resolve(directory, item.fileName)).replace(/\\/g, '/')]))
  return output.map(item => {
    const dependency = file => {
      if (names.has(file)) return names.get(file)
      const mapped = typeof options.paths === 'function' ? options.paths(file) : options.paths?.[file] || file
      const fromChunk = relative(dist, resolve(directory, dirname(item.fileName), mapped)).replace(/\\/g, '/')
      return mapped.startsWith('.') && ([...names.values()].includes(fromChunk) || fromChunk.startsWith('pm/') || Object.values(MERMAID_FILES).includes(fromChunk)) ? fromChunk : mapped
    }
    return {
      ...item, fileName: names.get(item.fileName),
      ...(item.type === 'chunk' ? { imports: item.imports.map(dependency), dynamicImports: item.dynamicImports.map(dependency) } : {}),
    }
  })
}

export function realInputFiles(files) {
  return files.filter(file => typeof file === 'string' && !file.includes('\0') && existsSync(file) && statSync(file).isFile())
}

export function rollupCacheGroup(name) {
  if (name === 'full' || name === 'fullCjs' || MERMAID_FILES[name]) return null
  // Browser 协同内联 peers，不能继承 ESM/CJS 外置 peers 的 resolvedIds。
  if (name === 'collabBrowser') return 'collabBrowser'
  // 独立 UMD 内联 PM；Element ESM 与协同浏览器入口必须使用同一个外置 PM。
  if (name === 'elementRuntime') return 'elementRuntime'
  // polyfill 包只装 core-js，与 featureUmd 无共享解析，单独成组避免污染缓存。
  if (name === 'elementPolyfills') return 'elementPolyfills'
  // UMD 特性包各自选择 vendor、stub 或宿主转发，不能复用其它目标的 resolvedIds。
  if (name.endsWith(':umd')) return null
  return name === 'lite' || name === 'element' || name === 'pm' ? name : name.startsWith('plugin') ? 'plugin' : name.startsWith('collab') ? 'collab' : 'default'
}

export function inputSnapshotPlugin(captureInput) {
  return {
    name: 'record-build-inputs',
    load(id) { captureInput(id); return null },
    shouldTransformCachedModule({ id }) { captureInput(id); return id.endsWith('.css') ? true : null },
  }
}

export function cleanStaleChunks(target, graphs, recorded, dist = DIST) {
  if (target !== 'all' || targetsFor('all').some(name => !graphs[name] || !Object.keys(graphs[name]).length)) return []
  const live = new Set()
  for (const graph of Object.values(graphs)) {
    if (!graph || typeof graph !== 'object' || Array.isArray(graph)) return []
    for (const [file, chunk] of Object.entries(graph)) {
      if (!chunk || typeof chunk !== 'object') return []
      live.add(file)
      for (const dependency of [...(chunk.imports || []), ...(chunk.dynamicImports || [])]) live.add(dependency)
    }
  }
  const removed = []
  for (const file of [...new Set(recorded)].sort()) {
    // 只删既有记录中的根目录哈希 chunk；公开入口、子目录和未知文件均保留。
    if (!( /^lark-doc-[\w.-]+-[a-f0-9]{8}\.(?:esm\.js|common\.js|mjs|js)$/.test(file) || /^pm\/lark-doc-pm-[\w.-]+-[a-f0-9]{8}\.js$/.test(file)) || live.has(file)) continue
    const path = resolve(dist, file)
    if (existsSync(path) && statSync(path).isFile()) {
      unlinkSync(path)
      removed.push(file)
    }
  }
  return removed
}

export function canReuseBuild(name, previous, { root = ROOT, dist = DIST } = {}) {
  try {
    if (!previous || !Array.isArray(previous.outputs) || !previous.outputs.length || !previous.outputHashes) return false
    if (JSON.stringify(filesUnder(root, 'src')) !== JSON.stringify(previous.sources)) return false
    assertExpectedOutputs(name, previous.outputs, dist)
    if (inputFingerprint(previous.inputs, root) !== previous.fingerprint) return false
    for (const file of previous.outputs) {
      if (JSON.stringify(fileHash(resolve(dist, file))) !== JSON.stringify(previous.outputHashes[file])) return false
    }
    const graph = readGraph(dist)[name]
    // 构建图只收录 chunk；样式表这类静态资源不在图里，跳过。
    return Boolean(graph && Object.keys(graph).length && graphFingerprint(graph) === previous.graphHash &&
      expectedFiles(name).filter(file => /\.m?js$/.test(file)).every(file => graph[file]?.entry))
  } catch (_) { return false }
}

export function assertStableInputs(started, inputs, root = ROOT) {
  // watchFiles 里可能有插件显式 addWatchFile 但从不 load 的文件（虚拟入口的源文件），
  // 它们在 started 里没有读数；补一次当场读数，当作基线。
  const before = Object.fromEntries(inputs.map(file => [file, started[file] || fileHash(resolve(root, file))]))
  const after = fileRecords(root, inputs)
  const moved = inputs.filter(file => before[file].hash !== after[file].hash)
  if (moved.length) throw new Error(`构建期间输入发生变化（${moved.slice(0, 3).join('、')}${moved.length > 3 ? ` 等 ${moved.length} 个` : ''}），未写入缓存；请在文件稳定后重新构建`)
  return recordsFingerprint(after)
}

function assertNodeVersion() {
  const [major] = process.versions.node.split('.').map(Number)
  if (major < 14) throw new Error(`Rollup 构建要求 Node >=14，当前为 ${process.versions.node}`)
}

export function targetsFor(name) {
  if (name.includes(',')) return [...new Set(name.split(',').map(target => target.trim()).filter(Boolean).flatMap(targetsFor))]
  let names
  if (name === 'all') names = ['esm', 'cjs', 'full', 'fullCjs', 'element', 'elementRuntime', 'elementPolyfills', 'elementEsm', 'legacy', 'legacyEsm', 'lite', 'adapters', 'collab', 'collabCjs', 'collabBrowser', 'collabAnchors', 'collabAnchorsCjs', 'plugin', 'pluginCjs', ...FEATURE_TARGETS]
  else if (name === 'element' || name === 'elementRuntime') names = [...(name === 'element' ? ['element'] : []), 'elementRuntime', 'elementPolyfills', ...elementPackNames.map(feature => `feature:${feature}:umd`)]
  else if (name === 'full') names = ['full', 'fullCjs']
  else if (name === 'core') names = ['esm', 'cjs']
  else if (name === 'features') names = FEATURE_TARGETS
  else if (name === 'plugin') names = ['plugin', 'pluginCjs']
  else if (name === 'vue2' || name === 'legacy') names = ['legacy', 'legacyEsm']
  else if (name === 'collab') names = ['collab', 'collabCjs', 'collabAnchors', 'collabAnchorsCjs']
  else names = [name]
  const needsPM = names.some(target => ['esm', 'full', 'lite', 'legacyEsm', 'elementEsm', 'adapters', 'plugin', 'collabBrowser'].includes(target) ||
    (target.startsWith('feature:') && !target.endsWith(':umd')))
  return [...new Set([...(needsPM ? ['pm'] : []), ...names.map(mermaidTarget).filter(Boolean), ...names])]
}

function expectedFiles(name) {
  const files = {
    ...Object.fromEntries(Object.entries(MERMAID_FILES).map(([name, file]) => [name, [file]])),
    esm: ['lark-doc.esm.js'],
    cjs: ['lark-doc.common.js'],
    full: ['lark-doc-full.esm.js'],
    fullCjs: ['lark-doc-full.common.js'],
    lite: ['lark-doc-lite.esm.js'],
    element: ['lark-doc-element.umd.min.js'],
    elementRuntime: ['lark-doc-element.runtime.umd.min.js', 'lark-doc-element.css'],
    elementPolyfills: ['lark-doc-element.polyfills.umd.min.js'],
    elementEsm: ['lark-doc-element.esm.js'],
    legacy: ['lark-doc-vue2.common.js'],
    legacyEsm: ['lark-doc-vue2.esm.js'],
    adapters: ['lark-doc-vue3.mjs', 'lark-doc-react.mjs', 'lark-doc-templates.mjs', 'lark-doc-comments.mjs', 'lark-doc-versioning.mjs', 'lark-doc-providers.mjs', 'lark-doc-migrations.mjs'],
    collab: ['lark-doc-collab.esm.js'],
    collabCjs: ['lark-doc-collab.common.js'],
    collabBrowser: ['lark-doc-collab.browser.esm.js'],
    collabAnchors: ['lark-doc-collab-anchors.esm.js'],
    collabAnchorsCjs: ['lark-doc-collab-anchors.common.js'],
    pm: PM_NAMES.map(name => `pm/${name}.js`),
    plugin: ['plugin.mjs'],
    pluginCjs: ['plugin.cjs'],
  }
  if (name.startsWith('feature:')) {
    const [, feature, variant] = name.split(':')
    if (variant !== 'umd') return [`features/${feature}.js`]
    // ui 组的样式独立成表，由 element 通道在拉脚本时同目录注入 <link>。
    const stylesheet = elementPackStyles[feature]
    return [`lark-doc-element.umd.min.${feature}.js`, ...(stylesheet ? [stylesheet] : [])]
  }
  return files[name] || []
}

async function buildOne(name) {
  const config = getRollupConfig(name)
  const commonInputs = ['package.json', 'package-lock.json', 'rollup.config.mjs', 'scripts/build-rollup.mjs', 'style.css']
  const previous = inputCache[name]
  if (canReuseBuild(name, previous)) {
    verifiedBuilds.set(name, previous)
    console.log(`✓ Rollup ${name} 输入未变，复用既有产物`)
    return
  }
  const sources = filesUnder(ROOT, 'src')
  const started = fileRecords(ROOT, [...commonInputs, ...sources])
  // 指纹只记真正读到的文件。`started` 仍然从 src 全集起手，那是为了在「读取前就已被
  // 改动」时留下基线；若把它整体写进指纹，任何一个 src 文件的变化都会让 38 个目标全部
  // 失效——实测每个目标的 inputs 因此都是 492~792 条，而真实依赖面中位数只有 5~10 个目标。
  const captured = new Set(commonInputs)
  const scannedCss = new Set()
  const captureInput = file => {
    if (!existsSync(file) || !statSync(file).isFile()) return
    const key = relative(ROOT, file)
    captured.add(key)
    if (!started[key]) started[key] = fileHash(file)
    // 内联器会直接读子 CSS，必须在读取前记录，不能只依赖 Rollup 的模块 load。
    if (file.endsWith('.css') && !scannedCss.has(file)) {
      scannedCss.add(file)
      for (const match of readFileSync(file, 'utf8').matchAll(/@import\s+["']([^"']+)["']\s*;?/g)) {
        if (match[1].startsWith('.') && match[1].endsWith('.css')) captureInput(resolve(dirname(file), match[1]))
      }
    }
  }
  const cacheGroup = rollupCacheGroup(name)
  // full 静态图很大；进入前释放普通图，且不把 full AST 留给下一个 target。
  if (cacheGroup === null) rollupCaches.clear()
  const bundle = await rollup({
    cache: cacheGroup === null ? false : rollupCaches.get(cacheGroup),
    input: config.input,
    external: config.external,
    plugins: [inputSnapshotPlugin(captureInput), ...config.plugins],
    treeshake: config.treeshake,
    onwarn: config.onwarn,
  })
  try {
    const result = await bundle.write(config.output)
    const output = normalizeOutput(result.output, config.output)
    const outputs = output.map(item => item.fileName)
    assertExpectedOutputs(name, outputs, DIST)
    if (JSON.stringify(filesUnder(ROOT, 'src')) !== JSON.stringify(sources)) throw new Error('构建期间源码文件清单发生变化，未写入缓存')
    // 直接读源码的插件（presentation 形状、共享宿主 shim、reaction catalog）都调了
    // addWatchFile，所以 watchFiles 就是完整闭包；captured 补充 load 之外的内联 CSS。
    const inputs = [...new Set([...captured, ...realInputFiles(bundle.watchFiles).map(file => relative(ROOT, file))])].sort()
    const fingerprint = assertStableInputs(started, inputs)
    if (cacheGroup !== null) rollupCaches.set(cacheGroup, bundle.cache)
    const chunkGraph = Object.fromEntries(output.filter(item => item.type === 'chunk' || item.type === 'asset').map(item => [item.fileName,
      item.type === 'chunk'
        ? {
            entry: item.isEntry, runtime: isRuntimeChunk(item), modules: Object.keys(item.modules).map(id => id.replace(`${ROOT}/`, '')).sort(),
            imports: item.imports, dynamicImports: item.dynamicImports,
          }
        // 样式表是真实产物但不是入口：单独记账，供体积门禁按单文件计量，
        // 不能挂到入口链上，否则内核预算会把并行下载的样式一起吞进去。
        : { entry: false, asset: true, modules: [], imports: [], dynamicImports: [] },
    ]))
    // 图上账走内存：38 个目标各自 read-modify-write 一次既慢，并行时还会互相覆盖。
    graphState[name] = chunkGraph
    verifiedBuilds.set(name, { inputs, sources, fingerprint, outputs, graphHash: graphFingerprint(chunkGraph) })
  } finally {
    await bundle.close()
  }
  console.log(`✓ Rollup ${name} 产物已生成：${expectedFiles(name).join(', ')}`)
}

function inlinePublishedCssImports() {
  const file = resolve(DIST, 'lark-doc.css')
  if (!existsSync(file)) return
  const inline = (css, directory, seen = new Set()) => css.replace(/@import\s+["']([^"']+)["']\s*;?/g, (statement, request) => {
    if (!request.startsWith('.') || !request.endsWith('.css')) return statement
    const source = resolve(directory, request)
    if (!existsSync(source) || seen.has(source)) return statement
    seen.add(source)
    return inline(readFileSync(source, 'utf8'), dirname(source), seen)
  })
  writeFileSync(file, inline(readFileSync(file, 'utf8'), DIST))
}

function copyRuntimeAssets() {
  // fs.cpSync在Node14不存在；复制范围只包含包内确定的CSS和字体目录。
  const copyDirectory = (source, target) => {
    mkdirSync(target, { recursive: true })
    for (const entry of readdirSync(source, { withFileTypes: true })) {
      const from = resolve(source, entry.name)
      const to = resolve(target, entry.name)
      if (entry.isDirectory()) copyDirectory(from, to)
      else copyFileSync(from, to)
    }
  }
  for (const [source, target] of runtimeAssets) {
    if (!existsSync(resolve(ROOT, source))) throw new Error(`静态资源源目录不存在：${source}`)
    copyDirectory(resolve(ROOT, source), resolve(DIST, target))
  }
  console.log(`✓ Rollup 静态资源已复制：${resolve(DIST, 'fonts')}`)
}

function writeManifest(names) {
  const manifest = {
    version: JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).version,
    generatedBy: 'rollup',
    core: { esm: 'lark-doc.esm.js', cjs: 'lark-doc.common.js', element: 'lark-doc-element.umd.min.js', elementRuntime: 'lark-doc-element.runtime.umd.min.js', elementPolyfills: 'lark-doc-element.polyfills.umd.min.js', elementEsm: 'lark-doc-element.esm.js' },
    vue2: { cjs: 'lark-doc-vue2.common.js', esm: 'lark-doc-vue2.esm.js' },
    adapters: { vue3: 'lark-doc-vue3.mjs', react: 'lark-doc-react.mjs' },
    // uiPanels 只有 UMD 形态：它在 Element 宿主里与 ui 分包，非 Element 宿主
    // 从 features/ui.js 取全集，所以清单里只登记 umd，不写 esm。
    features: Object.fromEntries(elementPackNames.map((name) => [name, {
      ...(featureNames.includes(name) ? { esm: `features/${name}.js` } : {}),
      umd: `lark-doc-element.umd.min.${name}.js`,
    }])),
    full: { esm: 'lark-doc-full.esm.js', cjs: 'lark-doc-full.common.js' },
    collab: { esm: 'lark-doc-collab.esm.js', cjs: 'lark-doc-collab.common.js', browser: 'lark-doc-collab.browser.esm.js', anchors: 'lark-doc-collab-anchors.esm.js', anchorsCjs: 'lark-doc-collab-anchors.common.js' },
    pm: Object.fromEntries(PM_NAMES.map(name => [name, `pm/${name}.js`])),
    mermaid: MERMAID_FILES,
    built: names,
  }
  writeFileSync(resolve(DIST, 'lark-doc-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
}

function writeGraphFile() {
  writeFileSync(resolve(DIST, 'lark-doc-graph.json'), `${JSON.stringify(graphState, null, 2)}\n`)
}

/**
 * 目标按 cacheGroup 串行执行。
 *
 * 同一 cacheGroup 的目标共用一份 rollup cache，后一个靠前一个的 AST 省掉解析与转换，
 * 组内顺序不能打乱。组与组之间理论上可以并行，但实测并发（同进程 Promise 并发、以及
 * 2~4 个子进程）都会把沙箱的文件服务 IPC 打崩：`write EPIPE`，50~100 秒内必现；
 * 串行则稳定。所以这里不并行，构建速度的收益改由「按目标收窄输入指纹」提供——
 * 改一个文件只重建真正依赖它的那几个目标，那才是日常改动的主场景。
 */
async function runBuilds(names) {
  const units = new Map()
  const heavy = []
  for (const name of names) {
    const group = rollupCacheGroup(name)
    if (group === null) heavy.push(name)
    else units.set(group, [...(units.get(group) || []), name])
  }
  for (const list of units.values()) for (const name of list) await buildOne(name)
  // 无缓存的目标会清理共享 AST，放在最后执行。
  for (const name of heavy) await buildOne(name)
}

async function main() {
  assertNodeVersion()
  mkdirSync(DIST, { recursive: true })
  graphState = readGraph()
  const recorded = [
    ...Object.values(graphState).flatMap(graph => graph && typeof graph === 'object' ? Object.keys(graph) : []),
    ...Object.values(inputCache).flatMap(entry => Array.isArray(entry?.outputs) ? entry.outputs : []),
  ]
  const names = targetsFor(target)
  await runBuilds(names)
  // 先落图：后面的复用校验要按磁盘上的图核对产物与图是否一致。
  writeGraphFile()
  copyRuntimeAssets()
  inlinePublishedCssImports()
  writeManifest(names)
  // 预压缩放在构建里、而不是单独的 npm script：ensure-artifacts 的产物指纹覆盖
  // 整个 dist 目录，拿到构建之外去写 .br 会让指纹和目录内容永远对不上，
  // 每次 prepack 都误判成「产物变脏」而重跑三分钟。
  compressDelivery({ allowMissing: true, prune: target === 'all' })
  const assets = runtimeAssets.flatMap(([source, target]) => filesUnder(ROOT, source).map(file => `${target}${file.slice(source.length)}`))
  for (const name of names) {
    const entry = verifiedBuilds.get(name) || inputCache[name]
    if (!entry || !Array.isArray(entry.outputs) || !entry.fingerprint) continue
    if (JSON.stringify(filesUnder(ROOT, 'src')) !== JSON.stringify(entry.sources) || inputFingerprint(entry.inputs) !== entry.fingerprint) {
      throw new Error(`Rollup ${name} 构建期间输入发生变化，未写入缓存`)
    }
    const outputs = [...new Set([...entry.outputs, ...assets])].sort()
    assertExpectedOutputs(name, outputs, DIST)
    inputCache[name] = { ...entry, outputs, outputHashes: fileRecords(DIST, outputs) }
    if (!canReuseBuild(name, inputCache[name])) throw new Error(`Rollup ${name} 产物或构建图验证失败，未写入缓存`)
  }
  // 所有 target、后处理、静态资源和真实输出校验成功后才提交持久缓存。
  const removed = cleanStaleChunks(target, readGraph(), recorded)
  if (removed.length) console.log(`✓ Rollup 清理旧哈希区块：${removed.length} 个`)
  mkdirSync(dirname(CACHE_FILE), { recursive: true })
  writeFileSync(CACHE_FILE, JSON.stringify(inputCache))
  console.log(`✓ Rollup ${target} 全量构建完成，manifest 已写入 dist/lark-doc-manifest.json`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`✗ Rollup ${target} 构建失败`)
    console.error(error && error.stack ? error.stack : error)
    process.exit(1)
  })
}
