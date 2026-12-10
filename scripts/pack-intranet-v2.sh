#!/usr/bin/env bash
#
# lark-doc 内网自包含包（v2，简化版）
#
# 目标：Windows / npm 6 环境下，内网一条 `npm i` 直接装成功，零 registry 请求。
#
# 核心思路（与旧 pack-intranet.sh 一致，但针对当前 0.14.x 产物结构简化）：
#   - ESM 入口（module 字段）自包含：dist/lark-doc.esm.js 只 import 相对路径的 ./pm/*.js，
#     已经把 tiptap / katex / docx / mammoth / highlight.js 全部内联，外部 0 依赖。
#     → vue3/vite、vue2/webpack5 默认走 module 字段，装完即用，只靠宿主提供 vue。
#   - CJS 入口（main 字段）require @tiptap/pm/*（11 个 subpath），需要外部闭包。
#     闭包 = @tiptap/pm + 12 个 prosemirror-* + 3 个传递依赖（rope-sequence /
#     w3c-keyname / orderedmap），共 16 个纯 JS 包，打进包内 node_modules，
#     用 bundleDependencies 让 npm 6 走 bundled 路径、不删、不发 registry 请求。
#     → vue2/webpack4 强制 mainFields:['main'] 时也能用。
#
# 用法：
#   bash scripts/pack-intranet-v2.sh                  # 用 package.json 版本
#   bash scripts/pack-intranet-v2.sh --skip-build     # dist 已最新，跳过构建
#
# 产出 dist-intranet/：
#   lark-doc-<ver>-intranet.tgz       自包含主包（方案 1：vendor + npm i）
#   lark-doc-<ver>-node-modules.zip   解压即得 node_modules（方案 2：不走 npm）
#   lark-doc-<ver>-thin.tgz           无依赖薄包（方案 3：依赖走内网私服）
#   deps-tgz/                          方案 3 的 16 个单包 tgz
#   deps-manifest.txt                  方案 3 依赖清单
#   check-deps.js                      方案 3 私服自检
#   INSTALL-内网.md                    三方案安装说明
#   sha256.txt                         校验清单
#
set -euo pipefail
unset NODE_OPTIONS
# 避免 zh_CN.UTF-8 locale 下 bash 把紧跟变量的中文全角字符误判为变量名一部分
export LC_ALL=C

PKG_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PKG_DIR"

NODE_BIN="$(command -v node)"
OUT_DIR="$PKG_DIR/dist-intranet"

SKIP_BUILD=0
while [ $# -gt 0 ]; do
  case "$1" in
    --skip-build) SKIP_BUILD=1; shift ;;
    -h|--help) awk 'NR>1 && /^#/ { sub(/^# ?/,""); print; next } NR>1 { exit }' "$0"; exit 0 ;;
    *) echo "未知参数: $1" >&2; exit 2 ;;
  esac
done

NAME="$(node -p "require('./package.json').name")"
VER="$(node -p "require('./package.json').version")"

echo "lark-doc 内网包 · $NAME@$VER"

# ---------- 1. 构建 ----------
# 方案 A（瘦身）：内网包只构建 vue2/vue3 两个宿主真正用到的 target：
#   esm（vue3-vite 主入口）+ cjs（vue2-webpack4 主入口）+ adapters（vue3.mjs）+ vue2（legacy）
# element/full/fullCjs/lite/features(umd 双份)/plugin 是可选交付或 element 专属，宿主不依赖，不再打包。
if [ "$SKIP_BUILD" = 0 ]; then
  echo ""
  echo "[1/3] 构建产物（仅宿主必需 target）"
  export NODE_OPTIONS="--max-old-space-size=12288"
  npm run build:esm 2>&1 | tail -1 | sed 's/^/    /'
  npm run build:cjs 2>&1 | tail -1 | sed 's/^/    /'
  npm run build:adapters 2>&1 | tail -1 | sed 's/^/    /'
  npm run build:vue2 2>&1 | tail -1 | sed 's/^/    /'
  unset NODE_OPTIONS
else
  echo "[1/3] 跳过构建，使用现有 dist"
fi

# 断言必需产物（仅宿主必需，element/full/lite 不再要求）
for f in dist/lark-doc.esm.js dist/lark-doc.common.js dist/lark-doc-vue2.esm.js \
         dist/lark-doc-vue2.common.js dist/lark-doc-vue3.mjs dist/lark-doc.css; do
  [ -f "$f" ] || { echo "    ✗ 缺少 $f"; exit 1; }
done
echo "    ✓ 必需产物齐备"

# ---------- 2. CJS 外部闭包 ----------
echo ""
echo "[2/3] 计算 CJS 外部闭包"
# 从 dist 里实际 require 的裸包出发，递归遍历真实依赖树，算出完整闭包。
# 不再手写包名：手写会漏（例：@tiptap/pm 的 exports 有 13 个子路径对应 13 个 prosemirror，
# 之前只列了 12 个，漏了 prosemirror-inputrules，导致内网 npm i 报「tiptap 依赖找不到」）。
# 闭包结果写入 $STAGE 之外的临时文件，供后续组装/打包阶段复用。
CLOSURE_FILE="$(mktemp "${TMPDIR:-/tmp}/larkdoc-closure.XXXXXX")"
node - "$CLOSURE_FILE" <<'CLOSURE_NODE'
const fs = require('fs')
const path = require('path')
const out = process.argv[2]
// Node 内置模块（buffer/util/stream 等）不需要打进闭包，webpack 会自带 polyfill/fallback；
// 它们来自 docx/mammoth 等库在 Node 端的 polyfill require，浏览器构建不会真正加载。
const builtins = new Set(require('module').builtinModules)
// 1) 提取 dist 所有 *.common.js 里 require 的裸包名（含子路径），映射到顶层包。
// 跳过 lark-doc-collab.*.js：内网包不含协同（组装阶段已删 collab 产物），
// 否则会把 yjs/@hocuspocus/@tiptap/extension-collaboration 等重闭包误算进来。
const files = fs.readdirSync('dist').filter(f => f.endsWith('.common.js') && !f.includes('collab'))
const roots = new Set()
const RE = /require\(\s*["']([^"']+)["']\s*\)/g
for (const f of files) {
  const s = fs.readFileSync(path.join('dist', f), 'utf8')
  let m
  while ((m = RE.exec(s))) {
    const n = m[1]
    if (n.startsWith('.') || n.startsWith('/') || n.startsWith('node:')) continue
    const top = n.startsWith('@') ? n.split('/').slice(0, 2).join('/') : n.split('/')[0]
    if (builtins.has(top)) continue
    roots.add(top)
  }
}
// 2) 递归遍历依赖树（dependencies + peerDependencies + optionalDependencies），收集闭包
const closure = new Set()
function visit(name, depth) {
  if (closure.has(name)) return
  const pkgPath = path.join('node_modules', name, 'package.json')
  if (!fs.existsSync(pkgPath)) throw new Error('缺依赖 ' + name + '，先 npm ci')
  closure.add(name)
  const p = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  const deps = { ...(p.dependencies || {}), ...(p.peerDependencies || {}) }
  for (const d of Object.keys(deps)) {
    // 可选依赖缺了不阻断（如 fsevents），跳过
    if (fs.existsSync(path.join('node_modules', d, 'package.json'))) visit(d, depth + 1)
    else if (!(p.optionalDependencies || {})[d] && !(p.peerDependenciesMeta || {})[d]) {
      throw new Error('缺依赖 ' + d + '（' + name + ' 依赖），先 npm ci')
    }
  }
}
for (const r of [...roots].sort()) visit(r, 0)
fs.writeFileSync(out, [...closure].sort().join(' ') + '\n')
console.log('    ✓ 递归闭包 ' + closure.size + ' 个包（含 @tiptap/pm + prosemirror + 传递依赖）')
CLOSURE_NODE
CLOSURE="$(cat "$CLOSURE_FILE")"
NCLOSURE="$(echo $CLOSURE | wc -w | tr -d ' ')"
echo "    ✓ CJS 外置闭包 $NCLOSURE 个包（纯 JS）"

# 剪掉类型声明和 sourcemap
for p in $CLOSURE; do
  find "node_modules/$p" \( -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' -o -name '*.map' \) -delete >/dev/null 2>&1 || true
done

# native 检查
NATIVE="$(find node_modules/@tiptap/pm $(echo $CLOSURE | tr ' ' '\n' | sed 's/^/node_modules\//' | tr '\n' ' ') -name '*.node' 2>/dev/null | wc -l | tr -d ' ')"
[ "$NATIVE" = "0" ] || { echo "    ✗ 有 $NATIVE 个 native 模块，不能跨机器直铺"; exit 1; }

# ---------- 3. 组装 ----------
echo ""
echo "[3/3] 组装精简包"
rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR"

STAGE="$(mktemp -d "${TMPDIR:-/tmp}/larkdoc-intranet-v2.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT

# 3a. 主包结构：dist + 包内 node_modules 闭包
PKG="$STAGE/pkg/package"
mkdir -p "$PKG/node_modules"
cp -R dist "$PKG/dist"
# collab（协作）是可选中级功能，依赖 yjs / @hocuspocus / @tiptap/core 等重闭包，
# 需要宿主自备服务端，内网包不随带其产物，避免闭包臃肿。
rm -f "$PKG/dist/lark-doc-collab.common.js" "$PKG/dist/lark-doc-collab.esm.js"

# 方案 A（瘦身）：剔除宿主不用的整套 chunk 树，消除重复副本（同一模块被 esm/cjs/full/
# lite/element 各自完整复制一份）。esm 主入口只用 lark-doc-*.esm.js 前缀的 chunk，
# cjs 只用 lark-doc-*.common.js；full/lite/element 前缀的是可选交付的独立 chunk 树。
#   - lark-doc-full-* / lark-doc-lite-* / lark-doc-element-*  → 删除（可选入口 chunk 树）
#   - lark-doc-element.umd.min*.js / lark-doc-element.*.js     → 删除（element 专属 UMD + 全量）
#   - lark-doc-full.*.js / lark-doc-lite.*.js                  → 删除（可选入口文件）
#   - features/ 目录与 lark-doc-element.umd.min.<feature>.js   → 删除（UMD 双份 + 独立 feature）
# 注意：lark-doc-mermaid-runtime.{esm,common}.js 是主入口动态 import 的运行时，必须保留；
#      只删 element 的 UMD mermaid feature（lark-doc-element.umd.min.mermaid.js）。
rm -f "$PKG"/dist/lark-doc-full-* "$PKG"/dist/lark-doc-lite-* "$PKG"/dist/lark-doc-element-* \
      "$PKG"/dist/lark-doc-element.umd.min*.js "$PKG"/dist/lark-doc-element.*.js \
      "$PKG"/dist/lark-doc-full.*.js "$PKG"/dist/lark-doc-lite.*.js \
      "$PKG"/dist/lark-doc-full.esm.js "$PKG"/dist/lark-doc-full.common.js \
      "$PKG"/dist/lark-doc-lite.esm.js
rm -rf "$PKG/dist/features"

# 清理 macOS 构建时混入的 Finder 元数据
find "$PKG/dist" -name '.DS_Store' -delete 2>/dev/null || true
# style.css 的 @import 引用 ./src/styles/*.css 与 ./src/components/lark-doc/*.css，
# 这些 css 构建时落在 dist/src 下；提升到包根 src 让 style.css（webpack4 走 style 字段，
# 不支持 exports 子路径）能正确解析，与官方 npm 包 files 声明 src 的行为一致。
if [ -d "dist/src" ]; then
  cp -R dist/src "$PKG/src"
  find "$PKG/src" -name '.DS_Store' -delete 2>/dev/null || true
fi
for f in style.css README.md DEVELOPMENT.md LICENSE; do
  [ -f "$f" ] && cp "$f" "$PKG/"
done
cp package.json "$PKG/package.json"

for p in $CLOSURE; do
  mkdir -p "$PKG/node_modules/$(dirname "$p")"
  cp -R "node_modules/$p" "$PKG/node_modules/$p"
done

# 写 package.json：清空 dependencies → 回填精确版本 + bundleDependencies
node - "$PKG/package.json" "$NCLOSURE" <<'NODE'
const fs = require('fs')
const path = require('path')
const pkgFile = process.argv[2]
const root = path.dirname(pkgFile)
const p = JSON.parse(fs.readFileSync(pkgFile, 'utf8'))
// 枚举包内 node_modules 的所有包，含 scoped 包（@scope/pkg）
const names = []
for (const entry of fs.readdirSync(path.join(root, 'node_modules'))) {
  const direct = path.join(root, 'node_modules', entry)
  if (fs.existsSync(path.join(direct, 'package.json'))) { names.push(entry); continue }
  if (entry.startsWith('@') && fs.statSync(direct).isDirectory()) {
    for (const sub of fs.readdirSync(direct)) {
      if (fs.existsSync(path.join(direct, sub, 'package.json'))) names.push(entry + '/' + sub)
    }
  }
}
names.sort()
const deps = {}
for (const n of names) {
  deps[n] = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', n, 'package.json'), 'utf8')).version
}
p.dependencies = deps
p.bundleDependencies = names
delete p.bundledDependencies
delete p.devDependencies
delete p.scripts
delete p.peerDependencies
delete p.peerDependenciesMeta
delete p.overrides
delete p.packageManager
delete p.sizeLimit
delete p['size-limit']
// 剔除 browser 字段：内网自包含场景下 pm 分片已内联为 dist/pm/*.js，
// 若保留 browser 映射（./dist/pm/*.js -> prosemirror-*），webpack4 会把自包含分片
// 重定向到项目根 node_modules 里不存在的裸包，导致解析失败。
delete p.browser
// 剔除 collab 出口（协作产物已从 dist 移除，需要服务端，内网不随带）
if (p.exports) {
  delete p.exports['./collab']
  // 方案 A（瘦身）：删除指向已剔除产物的可选出口，避免用户 import 404
  delete p.exports['./element']    // element 专属 UMD/ESM（Web Component，宿主用 vue 适配器）
  delete p.exports['./full']       // full 全量入口
  delete p.exports['./lite']       // lite 精简入口
  delete p.exports['./features']   // 独立 feature 出口（features/* 目录已删）
}
p.engines = { node: '>=14.21.3' }
p.files = ['dist', 'style.css', 'README.md', 'DEVELOPMENT.md', 'node_modules']
p.larkDocIntranet = {
  note: '内网自包含包：ESM 入口零依赖，CJS 入口的 @tiptap/pm 闭包随包分发',
  fixedFrom: p.version,
  cjsExternalsBundled: names.length,
}
fs.writeFileSync(pkgFile, JSON.stringify(p, null, 2) + '\n')
console.log('    ✓ dependencies/bundleDependencies 同集 ' + names.length + ' 个')
NODE

# 3b. 打 tgz（去掉 macOS 扩展头）
TGZ_NAME="$NAME-$VER-intranet.tgz"
( cd "$STAGE/pkg" && COPYFILE_DISABLE=1 tar czf "$OUT_DIR/$TGZ_NAME" --no-xattrs package )
echo "    ✓ $TGZ_NAME ($(du -h "$OUT_DIR/$TGZ_NAME" | cut -f1))"

# 3c. node_modules 直铺 zip
NM="$STAGE/nm"
mkdir -p "$NM/node_modules"
cp -R "$PKG" "$NM/node_modules/lark-doc"
ZIP_NAME="$NAME-$VER-node-modules.zip"
( cd "$NM" && zip -qr "$OUT_DIR/$ZIP_NAME" node_modules -x '*.DS_Store' -x '*__MACOSX*' )
echo "    ✓ $ZIP_NAME ($(du -h "$OUT_DIR/$ZIP_NAME" | cut -f1))"

# 3d. thin 包（无依赖，走私服）
THIN_NAME="$NAME-$VER-thin.tgz"
THIN="$STAGE/thin/package"
mkdir -p "$THIN"
cp -R "$PKG/dist" "$THIN/dist"
cp "$PKG/package.json" "$THIN/package.json"
for f in style.css README.md DEVELOPMENT.md LICENSE; do
  [ -f "$PKG/$f" ] && cp "$PKG/$f" "$THIN/"
done
node -e '
const fs = require("fs"), path = require("path")
const root = process.argv[1], f = path.join(root, "package.json")
const p = JSON.parse(fs.readFileSync(f, "utf8"))
delete p.bundleDependencies
delete p.bundledDependencies
const names = Object.keys(p.dependencies || {})
p.files = ["dist", "style.css", "README.md", "DEVELOPMENT.md"]
p.larkDocIntranet = { note: "thin 包：不含依赖，安装时由 registry 提供 " + names.length + " 个包", fixedFrom: p.version }
fs.writeFileSync(f, JSON.stringify(p, null, 2) + "\n")
console.log("    \u2713 thin: dependencies " + names.length + " 个")
' "$THIN"
( cd "$STAGE/thin" && COPYFILE_DISABLE=1 tar czf "$OUT_DIR/$THIN_NAME" --no-xattrs package )
echo "    ✓ $THIN_NAME ($(du -h "$OUT_DIR/$THIN_NAME" | cut -f1))"

# 3e. deps-tgz 单包 + manifest + check-deps
DEPS_TGZ_DIR="$OUT_DIR/deps-tgz"
mkdir -p "$DEPS_TGZ_DIR"
DTMP="$STAGE/dtmp"
for p in $CLOSURE; do
  CD_VER="$(node -p "require('./node_modules/$p/package.json').version")"
  CD_FILE="$(printf '%s' "$p" | tr '/@' '--')-$CD_VER.tgz"
  rm -rf "$DTMP"; mkdir -p "$DTMP"
  cp -R "node_modules/$p" "$DTMP/package"
  ( cd "$DTMP" && COPYFILE_DISABLE=1 tar czf "$DEPS_TGZ_DIR/$CD_FILE" --no-xattrs package )
done
echo "    ✓ deps-tgz/ $(ls "$DEPS_TGZ_DIR" | wc -l | tr -d ' ') 个单包"

# manifest
node -e '
const fs = require("fs"), path = require("path")
const closure = process.argv[1].trim().split(/\s+/)
const rows = []
for (const n of closure) {
  const pj = JSON.parse(fs.readFileSync(path.join("node_modules", n, "package.json"), "utf8"))
  rows.push(n + "@" + pj.version)
}
const w = Math.max(...rows.map(r => r.length)) + 2
const lines = ["# lark-doc 方案3（thin 包）运行期依赖清单", "#", "# 私服备齐以下 " + rows.length + " 个包即可（版本精确）", "#"]
for (const r of rows) lines.push(r.padEnd(w))
fs.writeFileSync(process.argv[2], lines.join("\n") + "\n")
console.log("    \u2713 deps-manifest.txt (" + rows.length + " 条)")
' "$CLOSURE" "$OUT_DIR/deps-manifest.txt"

cat >"$OUT_DIR/check-deps.js" <<'CHECKDEP'
// 内网自检：deps-manifest.txt 里的包，私服到底有没有
// 用法：node check-deps.js
const { execSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const manifest = path.join(__dirname, 'deps-manifest.txt')
if (!fs.existsSync(manifest)) { console.error('找不到 ' + manifest); process.exit(2) }
const specs = fs.readFileSync(manifest, 'utf8').split(/\r?\n/).filter(l => l && !l.startsWith('#') && l.includes('@')).map(l => l.trim())
console.log('检查 ' + specs.length + ' 个包（registry: ' + (function(){try{return execSync('npm config get registry',{stdio:'pipe'}).toString().trim()}catch(e){return '?'}})() + '）')
const missing = []
for (const s of specs) {
  try { execSync('npm view ' + s + ' version', { stdio: 'pipe' }); console.log('  ok    ' + s) }
  catch (e) { console.log('  MISS  ' + s); missing.push(s) }
}
console.log('')
if (!missing.length) { console.log('全部 ' + specs.length + ' 个包私服都有，可走方案 3'); process.exit(0) }
console.log('私服缺 ' + missing.length + ' 个：')
missing.forEach(m => console.log('  ' + m))
console.log('补法：把 deps-tgz/ 里对应的 tgz 交运维 npm publish 到私服；或退回方案 1')
process.exit(1)
CHECKDEP
echo "    ✓ check-deps.js"

# ---------- 4. 校验 ----------
echo ""
echo "[校验]"
ENTRIES="$(tar tzf "$OUT_DIR/$TGZ_NAME" 2>/dev/null || true)"
BADJUNK="$(printf '%s\n' "$ENTRIES" | grep -cE '(^|/)\._|PaxHeader' || true)"
[ "$BADJUNK" = "0" ] || { echo "    ✗ 仍有 $BADJUNK 个 macOS 元数据条目"; exit 1; }
echo "    ✓ 无 ._* / PaxHeader"

# dist 里每个 require 的裸名，包里必须能解析到
node -e '
const fs = require("fs"), path = require("path")
const root = process.argv[1], dist = path.join(root, "dist")
const builtins = new Set(require("module").builtinModules)
const bad = new Map()
const RE = /require\(\s*["\x27]([^"\x27]+)["\x27]\s*\)/g
for (const f of fs.readdirSync(dist)) {
  if (!f.endsWith(".js")) continue
  const s = fs.readFileSync(path.join(dist, f), "utf8")
  let m
  while ((m = RE.exec(s))) {
    const n = m[1].replace(/^node:/, "")
    if (n.startsWith(".") || n.startsWith("/")) continue
    const top = n.startsWith("@") ? n.split("/").slice(0,2).join("/") : n.split("/")[0]
    if (builtins.has(top)) continue
    if (fs.existsSync(path.join(root, "node_modules", top, "package.json"))) continue
    if (!bad.has(top)) bad.set(top, [])
    bad.get(top).push(f)
  }
}
if (bad.size) {
  console.error("    ✗ dist 引用了包里没有的包：")
  for (const [k,v] of bad) console.error("        " + k + "  ← " + v.slice(0,3).join(", "))
  process.exit(1)
}
console.log("    \u2713 dist 全部 require 均在包内可解析")
' "$PKG"

LONGEST="$(tar tzf "$OUT_DIR/$TGZ_NAME" 2>/dev/null | awk '{print length" "$0}' | sort -rn 2>/dev/null | head -1 || true)"
LONGLEN="${LONGEST%% *}"
echo "    ✓ 包内最长路径 $LONGLEN 字符（Windows MAX_PATH 260，项目路径可用 $((260 - LONGLEN)) 字符）"

( cd "$OUT_DIR" && shasum -a 256 *.tgz *.zip > sha256.txt )
SHA="$(awk -v f="$TGZ_NAME" '$2==f {print substr($1,1,12)}' "$OUT_DIR/sha256.txt")"

# ---------- 5. 安装说明 ----------
TGZ_SIZE="$(du -h "$OUT_DIR/$TGZ_NAME" 2>/dev/null | awk '{print $1}')"
THIN_SIZE="$(du -h "$OUT_DIR/$THIN_NAME" 2>/dev/null | awk '{print $1}')"

cat >"$OUT_DIR/INSTALL-内网.md" <<EOF
# lark-doc 内网安装（Windows · npm 6 / Node 14+）

版本 **$NAME@$VER** · sha256 前缀 \`$SHA\`

本包已处理内网安装的两类坑，内网一条 \`npm i\` 直接装成功、零 registry 请求：

| 入口 | 依赖 | 说明 |
|---|---|---|
| ESM（\`module\` 字段，vue3/vite、vue2/webpack5 默认） | **0 个** | tiptap/katex/docx/mammoth 已全部内联进 \`dist\` |
| CJS（\`main\` 字段，webpack4 强制 mainFields 时） | $NCLOSURE 个 | \`@tiptap/pm\` + 12 个 \`prosemirror-*\` + 3 个传递依赖，随包分发 |

---

## 方案 1（推荐）：vendor + npm i

1. 把 \`$TGZ_NAME\` 拷进内网项目 \`vendor/\` 目录。
2. \`package.json\` 的 \`dependencies\` 里加：

\`\`\`json
"dependencies": {
  "lark-doc": "file:./vendor/$TGZ_NAME"
}
\`\`\`

3. 项目根目录执行：

\`\`\`
npm install --no-audit --no-fund
\`\`\`

> 不要加 \`--legacy-peer-deps\`（npm 7+ 才有，npm 6 会报 unknown option）。

4. 自检：

\`\`\`
node -e "console.log(require('lark-doc/package.json').version)"
node -e "console.log(typeof require('lark-doc').LarkDoc)"
\`\`\`

---

## 方案 2（兜底）：解压直铺，不走 npm

用资源管理器把 \`$ZIP_NAME\` 解压到项目根目录，得到 \`node_modules/lark-doc/\`。
\`package.json\` 写精确版本 \`"lark-doc": "$VER"\`。

> 之后别跑 \`npm ci\`（会先删 node_modules）。

---

## 方案 3：thin 包 + 内网私服

私服已备齐 \`deps-manifest.txt\` 里 ${NCLOSURE} 个包时用 \`${THIN_NAME}\`（${THIN_SIZE}），
安装时依赖从私服解析。先用 \`node check-deps.js\` 自检私服齐不齐，缺包用
\`deps-tgz/\` 里的单包 tgz 交运维 \`npm publish\`。

---

## 注意事项

1. **样式单独引**：\`import 'lark-doc/style.css'\`。
2. **\`dist\` 整个目录都拷**：\`pm/\` \`features/\` \`fonts/\` 是动态 import 目标，部署时别丢。
3. **不要装 \`@tiptap/vue-2\`**：dist 已内联 tiptap，再装会双实例。
4. **覆盖升级必须换版本号**，同版本号重打会让 \`npm ci\` 报 \`EINTEGRITY\`。
5. 本包不能 \`npm publish\` 到公共 registry（dependencies 是内网闭包）。
EOF

# 新手版 README：从入库模板复制，替换版本号
README_TPL="$PKG_DIR/scripts/intranet/README-新手版.md"
if [ -f "$README_TPL" ]; then
  sed "s/{{VERSION}}/$VER/g; s/{{TGZ_NAME}}/$TGZ_NAME/g; s/{{ZIP_NAME}}/$ZIP_NAME/g; s/{{THIN_NAME}}/$THIN_NAME/g; s/{{NCLOSURE}}/$NCLOSURE/g" "$README_TPL" > "$OUT_DIR/README.md"
  echo "    ✓ README.md（新手版，版本已替换）"
fi

# 一键验收脚本：Windows 用，覆盖安装-引入-配置-预览-打包全流程
VERIFY_TPL="$PKG_DIR/scripts/intranet/verify-intranet.bat"
if [ -f "$VERIFY_TPL" ]; then
  sed "s/0\\.14\\.14/$VER/g" "$VERIFY_TPL" > "$OUT_DIR/verify-intranet.bat"
  echo "    ✓ verify-intranet.bat（Windows 一键验收，版本已替换）"
fi

echo ""
echo "✓ 完成：$OUT_DIR"
ls -lh "$OUT_DIR" | tail -n +2 | sed 's/^/    /'
