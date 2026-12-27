#!/usr/bin/env node
// Prepare a staged, self-contained LarkDoc SDK for Webpack4 without changing source artifacts.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
if (process.argv.length !== 5) throw Error('Usage: prepare-larkdoc-sdk.mjs STAGED_PACKAGE TOOL_NODE_MODULES VERSION')
const sdk = fs.realpathSync(process.argv[2])
const tools = fs.realpathSync(process.argv[3])
const source = path.dirname(tools)
if (sdk === source || sdk.startsWith(source + path.sep)) throw Error('Compatibility preparation requires a staged SDK outside the tool installation tree')
const version = process.argv[4]
const acorn = require(path.join(tools, 'acorn'))
const babel = require(path.join(tools, '@babel/core'))
const auditFile = path.join(path.dirname(sdk), 'compatibility-changes.json')
if (fs.existsSync(auditFile)) throw Error('Use a fresh staged SDK; compatibility output already exists')
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const changed = []
function write(file, contents, reason) {
  const before = fs.existsSync(file) ? fs.readFileSync(file) : null
  const after = Buffer.from(contents)
  if (before && before.equals(after)) return
  fs.writeFileSync(file, after)
  changed.push({ file: path.relative(sdk, file), reason, originalSHA256: before && hash(before), sha256: hash(after) })
}
const sdkManifest = json(sdk + '/package.json')
if (sdkManifest.name !== 'lark-doc' || !Array.isArray(sdkManifest.bundleDependencies)) throw Error('Expected a self-contained LarkDoc staging package')
if (!/^\d+\.\d+\.\d+-intranet\.(0|[1-9]\d*)$/.test(version) || !version.startsWith(sdkManifest.version + '-intranet.')) throw Error('Use a private intranet revision of the source public version')
sdkManifest.version = version
sdkManifest.packageManager = 'npm@6.14.18'
sdkManifest.engines.npm = '>=6.14.18'
sdkManifest.publishConfig = { ...sdkManifest.publishConfig, tag: 'intranet' }
if (sdkManifest.exports?.['./collab']) {
  if (!sdkManifest.collabDependencies) throw Error('Expected the collaboration runtime contract')
  for (const name of Object.keys(sdkManifest.collabDependencies)) {
    if (!sdkManifest.dependencies[name]) throw Error('Contract runtime was not included: ' + name)
    if (sdkManifest.devDependencies) delete sdkManifest.devDependencies[name]
  }
  sdkManifest.files = [...new Set([...(sdkManifest.files || []), 'collab.js'])]
}
// The ESM build already ships a shared ProseMirror graph. Give CommonJS the
// same graph and resolve collaboration against it, never a second PM runtime.
const dist = path.join(sdk, 'dist')
const pm = new Map(Object.entries(sdkManifest.browser).map(([file, name]) => [name, path.resolve(sdk, file)]))
const pmName = id => id.replace(/^@tiptap\/pm\//, 'prosemirror-')
const commonPath = name => './pm/' + path.basename(pm.get(name), '.js') + '.common.js'
const { rollup } = require(path.join(tools, 'rollup'))
const { nodeResolve } = require(path.join(tools, '@rollup/plugin-node-resolve'))
const commonjs = require(path.join(tools, '@rollup/plugin-commonjs'))
const modulesRoot = path.join(sdk, 'node_modules')
const collab = 'lark-doc-collab'
const input = Object.fromEntries([...pm.values()].map(file => ['pm/' + path.basename(file, '.js'), file]))
for (const name of [collab, collab + '-anchors']) {
  const key = name === collab ? './collab' : './collab/anchors'
  if (sdkManifest.exports?.[key]) input[name] = path.join(dist, name + '.esm.js')
}
const build = await rollup({
  input,
  external: id => pm.has(pmName(id)),
  plugins: [nodeResolve({ rootDir: sdk, preferBuiltins: false }), commonjs()],
  onwarn(warning, warn) {
    if (warning.code === 'UNRESOLVED_IMPORT') throw Error(warning.message)
    if (warning.code !== 'CIRCULAR_DEPENDENCY') warn(warning)
  },
})
for (const format of input[collab] ? ['es', 'cjs'] : ['cjs']) {
  const { output } = await build.generate({
    format, exports: 'named',
    // lib0's browser build uses Web Crypto. Node 14 has randomFillSync but no
    // global crypto. Keep this binding local and avoid a browser crypto shim.
    intro: chunk => format === 'cjs' && chunk.moduleIds.some(id => id.endsWith('/lib0/webcrypto.js'))
      ? "const crypto = globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function' ? globalThis.crypto : { getRandomValues: bytes => module.require.bind(module)('crypto').randomFillSync(bytes) };"
      : '',
    entryFileNames: format === 'es' ? '[name].esm.js' : '[name].common.js',
    chunkFileNames: 'lark-doc-collab-private-[hash].' + (format === 'es' ? 'esm' : 'common') + '.js',
    paths: id => format === 'es' ? './pm/' + path.basename(pm.get(pmName(id))) : commonPath(pmName(id)),
  })
  // Preserve lazy protocol loading. The main and anchor entries must share Yjs.
  const emitted = new Set(output.map(chunk => chunk.fileName))
  for (const chunk of output) {
    if (chunk.type !== 'chunk' || chunk.dynamicImports.some(file => !emitted.has(file))) {
      throw Error('Unexpected runtime chunk: ' + chunk.fileName)
    }
    if (format === 'es' && chunk.fileName.startsWith('pm/')) continue
    write(path.join(dist, chunk.fileName), chunk.code, 'Precompile private runtime')
  }
}
await build.close()
for (const name of fs.readdirSync(dist).filter(name => name.endsWith('.common.js'))) {
  const file = path.join(dist, name)
  const code = fs.readFileSync(file, 'utf8')
  write(file, code.replace(/require\(["'](prosemirror-[\w-]+)["']\)/g,
    (_, id) => 'require("' + commonPath(id) + '")'), 'Use private ProseMirror runtime')
}

// Retain third-party notices when removing the staging-only dependency tree.
const notices = []
for (const file of fs.readdirSync(modulesRoot, { recursive: true }).sort()) {
  if (file.endsWith('.node')) throw Error('Unsupported native dependency: ' + file)
  if (!/^(license|licence|notice|copyright)(\..*)?$/i.test(path.basename(file))) continue
  const full = path.join(modulesRoot, file)
  if (fs.statSync(full).isFile()) notices.push(file + '\n' + fs.readFileSync(full, 'utf8'))
}
write(path.join(dist, 'THIRD-PARTY-NOTICES.txt'), notices.join('\n\n'), 'Retain dependency notices')
fs.rmSync(modulesRoot, { recursive: true })
delete sdkManifest.browser
delete sdkManifest.bundleDependencies
delete sdkManifest.dependencies
write(sdk + '/package.json', JSON.stringify(sdkManifest, null, 2) + '\n', 'Use precompiled private runtime')
function syntaxCompatible(code) {
  acorn.parse(code.replace(/\bimport\s*\(/g, '__dynamicImport('), { ecmaVersion: 2018, sourceType: 'module', allowReturnOutsideFunction: true, allowHashBang: true })
}
const syntaxErrors = []
function transpile(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name)
    if (entry.isSymbolicLink()) throw Error('Do not transform symlinked dependencies')
    if (entry.isDirectory()) { transpile(file); continue }
    if (!entry.name.endsWith('.common.js') && !/^lark-doc-collab(?:-anchors|-private-[\w-]+)?\.esm\.js$/.test(entry.name)) continue
    const code = fs.readFileSync(file, 'utf8')
    try { syntaxCompatible(code); continue } catch (_) { /* 旧版 Webpack 不支持的语法由下方 Babel 转换。 */ }
    const transformed = babel.transformSync(code, {
      filename: file,
      babelrc: false,
      configFile: false,
      sourceType: 'unambiguous',
      sourceMaps: false,
      inputSourceMap: false,
      comments: true,
      shouldPrintComment: comment => !/^[@#]\s*sourceMappingURL\s*=/.test(comment.trim()),
      presets: [[path.join(tools, '@babel/preset-env'), { targets: { chrome: '64', node: '14.21' }, modules: false, useBuiltIns: false, bugfixes: true }]],
    }).code
    // Babel filters only true source-map comments; string contents and license comments stay intact.
    const output = transformed + '\n'
    try { syntaxCompatible(output) } catch (error) { syntaxErrors.push({ file: path.relative(sdk, file), error: error.message }); continue }
    write(file, output, 'Syntax-only ES2018 compatibility; no polyfill or module rewriting')
  }
}
transpile(dist)
if (syntaxErrors.length) throw Error(JSON.stringify(syntaxErrors))
fs.writeFileSync(auditFile, JSON.stringify({ sdk, changed, total: changed.length }, null, 2))
console.log(JSON.stringify({ changed: changed.length, syntaxTransforms: changed.filter(c => c.reason.startsWith('Syntax')).length }))
