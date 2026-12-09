#!/usr/bin/env bash
#
# lark-doc 宿主环境离线 ZIP 打包（对齐 codex 旧交付组织方式）
#
# 产出 dist-intranet/：
#   lark-doc-vue2-webpack4-<ver>-windows-x64.zip   Vue2+Webpack4 宿主接入包
#   lark-doc-vue3-vite-<ver>-windows-x64.zip       Vue3+Vite 宿主接入包
#
# 每个 ZIP 内：
#   README.md                       接入说明（安装/配置/引入/启动/最小组件）
#   vendor/lark-doc-<ver>.tgz       内网自包含 SDK（复用 intranet.tgz，改名为 README 约定名）
#   demo/                           最小宿主工程源码 + 配置（SDK 依赖指向 ../vendor/）
#   SHA256SUMS.txt                  文件校验清单
#
# 用法：
#   bash scripts/pack-host-zips.sh
#   bash scripts/pack-host-zips.sh --skip-sdk   # 假设 intranet.tgz 已生成
#
set -euo pipefail
export LC_ALL=C

PKG_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PKG_DIR"

OUT_DIR="$PKG_DIR/dist-intranet"
TPL_DIR="$PKG_DIR/scripts/intranet"

VER="$(node -p "require('./package.json').version")"

INTRA_TGZ="$OUT_DIR/lark-doc-$VER-intranet.tgz"
VENDOR_TGZ_NAME="lark-doc-$VER.tgz"   # README 里约定的 vendor 文件名（无 -intranet 后缀）

# 前置：需要 intranet.tgz 已生成
if [ ! -f "$INTRA_TGZ" ]; then
  echo "✗ 缺 $INTRA_TGZ，请先运行 bash scripts/pack-intranet-v2.sh" >&2
  exit 1
fi

SDK_SHA256="$(shasum -a 256 "$INTRA_TGZ" | awk '{print $1}')"

# 打包单个宿主 ZIP
# $1 = vue2|vue3，$2 = zip 文件名主体，$3 = README 模板，$4 = demo 目录
build_host_zip() {
  local kind="$1" zip_base="$2" readme_tpl="$3" demo_dir="$4"
  local stage zip_path
  stage="$(mktemp -d "${TMPDIR:-/tmp}/larkdoc-host-$kind.XXXXXX")"

  echo "—— $kind ——"

  # README：替换占位符
  sed "s/{{SDK_VERSION}}/$VER/g; s/{{PUBLIC_VERSION}}/$VER/g; s/{{SDK_SHA256}}/$SDK_SHA256/g" \
    "$readme_tpl" > "$stage/README.md"

  # vendor：拷贝 intranet.tgz 并改名为 README 约定名
  mkdir -p "$stage/vendor"
  cp "$INTRA_TGZ" "$stage/vendor/$VENDOR_TGZ_NAME"

  # demo：复制模板并替换 VERSION 占位符
  mkdir -p "$stage/demo"
  cp -R "$demo_dir/." "$stage/demo/"
  find "$stage/demo" -type f \( -name '*.json' -o -name '*.js' -o -name '*.vue' -o -name '*.md' \) -exec \
    sed -i '' "s/{{VERSION}}/$VER/g" {} + 2>/dev/null || \
    find "$stage/demo" -type f \( -name '*.json' -o -name '*.js' -o -name '*.vue' -o -name '*.md' \) -exec \
    sed -i "s/{{VERSION}}/$VER/g" {} +
  # 清理可能混入的 macOS 元数据
  find "$stage" -name '.DS_Store' -delete 2>/dev/null || true

  # SHA256SUMS：对 ZIP 内所有交付文件生成校验（vendor tgz + README + demo 文件）
  (
    cd "$stage"
    find . -type f ! -name 'SHA256SUMS.txt' -print0 | sort -z | while IFS= read -r -d '' f; do
      shasum -a 256 "$f" | sed "s|  ./|  |" >> SHA256SUMS.txt
    done
  )

  # 打 zip
  zip_path="$OUT_DIR/$zip_base-$VER-windows-x64.zip"
  rm -f "$zip_path"
  (
    cd "$stage"
    zip -qr "$zip_path" README.md vendor demo SHA256SUMS.txt
  )
  echo "    ✓ $zip_path"
  ls -lh "$zip_path" | awk '{print "      "$5}'

  rm -rf "$stage"
}

build_host_zip "vue2-webpack4" "lark-doc-vue2-webpack4" \
  "$TPL_DIR/README-vue2-webpack4.md" "$TPL_DIR/demo-vue2-webpack4"

build_host_zip "vue3-vite" "lark-doc-vue3-vite" \
  "$TPL_DIR/README-vue3-vite.md" "$TPL_DIR/demo-vue3-vite"

echo ""
echo "✓ 完成：$OUT_DIR"
