import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = fileURLToPath(new URL('../..', import.meta.url))
const { values } = parseArgs({
  options: { node14: { type: 'string' }, revision: { type: 'string', default: '1' } },
})
assert(/^[1-9]\d*$/.test(values.revision), '--revision must be a positive integer')
const [major, minor] = process.versions.node.split('.').map(Number)
assert(process.platform !== 'win32' && (major > 22 || (major === 22 && minor >= 13)),
  'Run npm run pack:intranet:windows on macOS/Linux with Node.js 22.13+')
execFileSync('python3', ['--version'])

const json = async file => JSON.parse(await fs.readFile(file, 'utf8'))
const writeJSON = (file, value) => fs.writeFile(file, JSON.stringify(value, null, 2) + '\n')
const digest = (bytes, algorithm = 'sha256', encoding = 'hex') =>
  createHash(algorithm).update(bytes).digest(encoding)
const version = (await json(path.join(root, 'package.json'))).version + '-intranet.' + values.revision
const sdkName = `lark-doc-${version}.tgz`
const outputParent = path.join(root, 'dist-intranet')
const output = path.join(outputParent, `windows-${version}`)
const sdkSpec = `file:../vendor/${sdkName}`
const access = await fs.lstat(output).catch(error => {
  if (error.code !== 'ENOENT') throw error
})
assert(!access, `Output already exists: ${output}`)

const registry = 'https://registry.npmjs.org/'
const demoConfig = `cache=../vendor/npm-cache
offline=true
registry=${registry}
audit=false
fund=false
update-notifier=false
`
const npmVersion = '6.14.18'
const variants = [
  {
    host: 'vue2-webpack4', config: 'webpack.config.cjs', node: '14.21.3',
    sha256: '47cfb919bb86ab681369636a9cb925e2bd61991aad1638b2e38e61ec956796a6',
  },
  {
    host: 'vue3-vite', config: 'vite.config.js', node: '22.23.3',
    sha256: '2b0ff57b049cda1bbcea2240eec20467018713c1efe1f7360c2681859b90ed71',
  },
]

async function download(url, timeout = 120000, retries = 2) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeout) })
    if (!response.ok) throw Error(`Download failed (${response.status}): ${url}`)
    return Buffer.from(await response.arrayBuffer())
  } catch (error) {
    if (!retries || error.cause?.code !== 'ECONNRESET') throw error
    return download(url, timeout, retries - 1)
  }
}

function registryURL(resolved) {
  const url = new URL(resolved)
  const pathname = url.pathname.replace(/^\/npm\//, '/')
  assert(/^\/(?:@[^/]+\/)?[^/]+\/-\/[^/]+\.tgz$/.test(pathname), `Unexpected lock resolution: ${resolved}`)
  return new URL(pathname, registry).href
}

// npm's pacote first looks up a locked tarball by its SRI in _cacache.
const { put, get } = createRequire(process.env.npm_execpath)('cacache')
function supports(values, target) {
  return !values || (!values.includes('!' + target) &&
    (values.every(value => value.startsWith('!')) || values.includes(target)))
}

async function fillCache(directory, packages) {
  const entries = [...new Map(packages
    .map(record => [record.resolved, record.integrity])).entries()]
  let next = 0
  const workers = Array.from({ length: 10 }, async () => {
    while (next < entries.length) {
      const [url, integrity] = entries[next++]
      assert(integrity?.startsWith('sha512-'), `Missing SHA512 in host lock: ${url}`)
      const bytes = await download(url)
      assert.equal('sha512-' + digest(bytes, 'sha512', 'base64'), integrity, url)
      await put(directory, 'pacote:tarball:' + url, bytes, { integrity })
    }
  })
  for (const result of await Promise.allSettled(workers)) {
    if (result.status === 'rejected') throw result.reason
  }
  for (const [url, integrity] of entries) {
    assert(await get.hasContent(directory, integrity), `Missing cached tarball: ${url}`)
  }
  console.log(`  Windows cache: ${entries.length} locked tarballs`)
}

async function stageNode(variant, stage, work) {
  const name = `node-v${variant.node}-win-x64`
  const archive = path.join(work, name + '.zip')
  const bytes = await download(`https://nodejs.org/dist/v${variant.node}/${name}.zip`, 600000)
  assert.equal(digest(bytes), variant.sha256, name)
  await fs.writeFile(archive, bytes)
  const tools = path.join(stage, 'tools')
  execFileSync('python3', ['-m', 'zipfile', '-e', archive, tools])
  const node = path.join(tools, 'node')
  await fs.rename(path.join(tools, name), node)
  const npm = path.join(node, 'node_modules/npm')
  if ((await json(path.join(npm, 'package.json'))).version !== npmVersion) {
    const tarball = await download(registry + 'npm/-/npm-' + npmVersion + '.tgz')
    assert.equal(digest(tarball, 'sha512', 'base64'),
      'p3SjqSchSuNQUqbJBgwdv0L3O6bKkaSfQrQzJsskNpNKLg0g37c5xTXFV0SqTlX9GWvoGxBELVJMRWq0J8oaLA==')
    await fs.rm(npm, { recursive: true })
    await fs.mkdir(npm)
    execFileSync('tar', ['-xzf', '-', '--strip-components', '1', '-C', npm], { input: tarball })
    for (const shim of ['npm', 'npm.cmd', 'npx', 'npx.cmd']) {
      await fs.copyFile(path.join(npm, 'bin', shim), path.join(node, shim))
    }
  }
  assert.equal((await json(path.join(npm, 'package.json'))).version, npmVersion)
}

async function stageDemo(variant, stage, sdk, sdkIntegrity) {
  const files = path.join(root, 'docs/examples/apps', variant.host)
  const demo = path.join(stage, 'demo')
  await fs.mkdir(demo, { recursive: true })
  for (const name of ['src', 'index.html', variant.config]) {
    await fs.cp(path.join(files, name), path.join(demo, name), { recursive: true })
  }
  const component = path.join(demo, 'src/App.vue')
  const source = await fs.readFile(component, 'utf8')
  const configAnchor = /^( +)storage: 'none',$/m
  assert(configAnchor.test(source), `Missing demo configuration in ${variant.host}`)
  await fs.writeFile(component, source.replace(configAnchor, (line, indent) => [
    line,
    indent + 'features: { translation: false, shortcutHelp: false },',
  ].join('\n')))
  const manifest = await json(path.join(files, 'package.json'))
  const lock = await json(path.join(files, 'package-lock.json'))
  const sdkKey = 'node_modules/lark-doc'
  assert.equal(lock.lockfileVersion, 2, variant.host)
  assert(!Object.keys(lock.packages).some(key => key.startsWith(sdkKey + '/')), 'Expected a flat demo SDK lock')
  assert.deepEqual(lock.packages[''].dependencies, manifest.dependencies)
  assert.deepEqual(lock.packages[''].devDependencies, manifest.devDependencies)
  // The v2 lock includes npm 6's v1 tree. Ship only Windows x64 entries and their cache.
  const hostRecords = []
  const omitted = new Set()
  for (const [key, record] of Object.entries(lock.packages)) {
    if (!key || key === sdkKey) continue
    if (!supports(record.os, 'win32') || !supports(record.cpu, 'x64')) {
      assert(record.optional, 'Cannot omit required dependency: ' + key)
      omitted.add(key.split('node_modules/').pop())
      continue
    }
    record.resolved = registryURL(record.resolved)
    hostRecords.push(record)
  }
  for (const key of Object.keys(lock.packages)) {
    if (omitted.has(key.split('node_modules/').pop())) {
      assert(!hostRecords.includes(lock.packages[key]), 'Mixed platform variants: ' + key)
    }
  }
  normalizeLegacy(lock.dependencies, omitted)
  manifest.packageManager = sdk.packageManager
  manifest.engines.npm = sdk.engines.npm
  manifest.dependencies['lark-doc'] = sdkSpec
  delete lock.packages
  lock.lockfileVersion = 1
  lock.dependencies['lark-doc'] = { version: sdkSpec, integrity: sdkIntegrity }
  await writeJSON(path.join(demo, 'package.json'), manifest)
  await writeJSON(path.join(demo, 'package-lock.json'), lock)
  await fs.writeFile(path.join(demo, '.npmrc'), demoConfig)
  await fillCache(path.join(stage, 'vendor/npm-cache/_cacache'), hostRecords)
}

function normalizeLegacy(dependencies, omitted) {
  for (const [name, record] of Object.entries(dependencies)) {
    if (omitted.has(name)) {
      delete dependencies[name]
      continue
    }
    if (record.resolved) record.resolved = registryURL(record.resolved)
    for (const dep of Object.keys(record.requires || {})) {
      if (omitted.has(dep)) delete record.requires[dep]
    }
    if (record.dependencies) normalizeLegacy(record.dependencies, omitted)
  }
}

function zipDelivery(stage, destination) {
  execFileSync('python3', ['-c', `
import hashlib, pathlib, sys, zipfile
root, destination = map(pathlib.Path, sys.argv[1:])
checksums = []
with zipfile.ZipFile(destination, 'x', zipfile.ZIP_DEFLATED, compresslevel=5) as archive:
    for file in sorted(root.rglob('*')):
        if not file.is_file():
            continue
        name = file.relative_to(root).as_posix()
        data = file.read_bytes()
        checksums.append(f'{hashlib.sha256(data).hexdigest()}  {name}\\n')
        method = zipfile.ZIP_STORED if name.endswith('.tgz') or '/content-v2/' in name else zipfile.ZIP_DEFLATED
        archive.writestr(name, data, compress_type=method)
    archive.writestr('SHA256SUMS.txt', ''.join(checksums))
`, stage, destination], { stdio: 'inherit' })
}

const work = await fs.mkdtemp(path.join(os.tmpdir(), 'larkdoc-windows-'))
let release
try {
  const sdkOut = path.join(work, 'sdk')
  console.log(`Building shared SDK ${version}`)
  const pack = spawnSync(process.execPath, [
    path.join(root, 'scripts/pack-sdk.mjs'), '--out', sdkOut, '--intranet-version', version,
    ...(values.node14 ? ['--node14', values.node14] : []),
  ], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] })
  if (pack.error) throw pack.error
  assert.equal(pack.status, 0, 'Shared SDK packaging failed')
  const sdkPath = path.join(sdkOut, sdkName)
  const sdkBytes = await fs.readFile(sdkPath)
  const sdkReport = await json(sdkPath + '.json')
  assert.equal(digest(sdkBytes), sdkReport.sha256, 'SDK checksum mismatch')
  const sdk = JSON.parse(execFileSync('tar', ['-xOzf', sdkPath, 'package/package.json'], { encoding: 'utf8' }))
  assert.equal(sdk.version, version)
  assert.equal(sdk.packageManager, 'npm@' + npmVersion)
  assert.equal(sdk.engines.npm, '>=' + npmVersion)
  for (const field of ['dependencies', 'optionalDependencies', 'bundleDependencies', 'bundledDependencies']) {
    assert(!sdk[field], 'Unexpected runtime dependency field: ' + field)
  }
  assert(!sdkReport.files.some(file => file.path.split('/').includes('node_modules')))
  const readme = (await fs.readFile(new URL('./README-Windows.md', import.meta.url), 'utf8'))
    .replaceAll('{{SDK_VERSION}}', version)
  const beginnerReadme = (await fs.readFile(new URL('./README-新手安装.md', import.meta.url), 'utf8'))
    .replaceAll('{{SDK_VERSION}}', version)
  await fs.mkdir(outputParent, { recursive: true })
  release = await fs.mkdtemp(path.join(outputParent, `.windows-${version}-`))
  await fs.copyFile(sdkPath, path.join(release, sdkName))
  await fs.writeFile(path.join(release, 'README-内网安装.md'), readme)
  await fs.writeFile(path.join(release, 'README-新手安装.md'), beginnerReadme)

  for (const variant of variants) {
    console.log(`Preparing ${variant.host} (Node ${variant.node}, npm ${npmVersion})`)
    const stage = path.join(work, variant.host)
    await fs.mkdir(path.join(stage, 'vendor'), { recursive: true })
    await fs.copyFile(sdkPath, path.join(stage, 'vendor', sdkName))
    await fs.writeFile(path.join(stage, 'README.md'), beginnerReadme)
    await stageDemo(variant, stage, sdk, sdkReport.integrity)
    await stageNode(variant, stage, work)
    zipDelivery(stage, path.join(release, `lark-doc-${variant.host}-${version}-windows-x64.zip`))
  }

  const files = (await fs.readdir(release)).sort()
  const checksums = []
  for (const name of files) checksums.push(`${digest(await fs.readFile(path.join(release, name)))}  ${name}\n`)
  await fs.writeFile(path.join(release, 'SHA256SUMS.txt'), checksums.join(''))
  // Publish only after both ZIPs and the delivery checksum list are complete.
  await fs.rename(release, output)
  console.log(`Windows offline delivery: ${output}`)
} finally {
  await fs.rm(work, { recursive: true, force: true })
  if (release) await fs.rm(release, { recursive: true, force: true })
}
