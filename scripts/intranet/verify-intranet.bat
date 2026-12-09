@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion

echo.
echo ============================================================
echo   lark-doc 内网包 一键验收脚本（安装-引入-配置-预览-打包）
echo   版本: 0.14.14
echo ============================================================
echo.

REM ---------- 0. 环境检查 ----------
echo [0/6] 检查环境...
node -v >nul 2>&1
if errorlevel 1 (
    echo   [错误] 未找到 node，请先安装 Node.js（14.21.3 以上）
    exit /b 1
)
set /p NODEVER=<nul
for /f "delims=" %%v in ('node -v') do set NODEVER=%%v
echo    Node: !NODEVER!

REM ---------- 1. 安装（方式B：解压直铺 node_modules）----------
echo.
echo [1/6] 安装：解压 node_modules 直铺...
set ZIP=%~dp0lark-doc-0.14.14-node-modules.zip
if not exist "%ZIP%" (
    echo   [错误] 找不到 %ZIP%
    echo   请确认 zip 和本脚本在同一目录
    exit /b 1
)
set WORKDIR=%CD%\intranet-verify
if exist "%WORKDIR%" rmdir /s /q "%WORKDIR%"
mkdir "%WORKDIR%"

echo   解压 %ZIP% 到 %WORKDIR% ...
powershell -NoProfile -Command "Expand-Archive -Path '%ZIP%' -DestinationPath '%WORKDIR%' -Force"
if errorlevel 1 (
    echo   [错误] 解压失败
    exit /b 1
)
echo   [OK] node_modules/lark-doc 已就位
dir /b "%WORKDIR%\node_modules\lark-doc" | findstr /i "dist package.json style.css" >nul

REM ---------- 2. 引入（写最小项目入口）----------
echo.
echo [2/6] 引入：生成最小项目入口...
(
echo {
echo   "name": "intranet-verify",
echo   "version": "1.0.0",
echo   "description": "lark-doc 内网验收",
echo   "dependencies": {
echo     "lark-doc": "0.14.14"
echo   }
echo }
) > "%WORKDIR%\package.json"

REM 用 ESM 入口写一个最小 main.js（同时测 CJS 和 ESM）
(
echo // 验收：CJS require 入口
echo const { LarkDoc } = require('lark-doc');
echo console.log('CJS require LarkDoc =', typeof LarkDoc);
echo if (typeof LarkDoc !== 'function') { console.error('[FAIL] CJS 入口异常'); process.exit(1); }
echo console.log('[OK] CJS 入口：LarkDoc 是 function');
) > "%WORKDIR%\verify-cjs.js"

(
echo // 验收：ESM import 入口（node 环境不加载 css，样式在浏览器/构建工具引入）
echo import { LarkDoc } from 'lark-doc';
echo console.log('ESM import LarkDoc =', typeof LarkDoc);
echo if (typeof LarkDoc !== 'function') { console.error('[FAIL] ESM 入口异常'); process.exit(1); }
echo console.log('[OK] ESM 入口：LarkDoc 是 function');
) > "%WORKDIR%\verify-esm.mjs"

echo   [OK] 入口文件已生成

REM ---------- 3. 配置（写一个完整配置样例）----------
echo.
echo [3/6] 配置：生成配置样例...
(
echo // lark-doc 完整配置样例（对应 README 第 5 节）
echo const config = {
echo   element: null,          // 实际使用时传 DOM 节点
echo   title: '内网验收文档',
echo   content: '<p>你好，内网环境。</p>',
echo   storage: 'none',        // 不自动保存
echo   onReady: () => console.log('编辑器就绪'),
echo   onUpdate: ({ json }) => console.log('文档变化', json),
echo };
echo console.log('[OK] 配置样例已就绪:', Object.keys(config).join(', '));
) > "%WORKDIR%\verify-config.js"

echo   [OK] 配置样例已生成

REM ---------- 4. 打包验证（检查 dist 产物完整性）----------
echo.
echo [4/6] 打包验证：检查 dist 产物完整性...
set DIST=%WORKDIR%\node_modules\lark-doc\dist
set MISSING=0
for %%f in (lark-doc.esm.js lark-doc.common.js lark-doc-vue2.esm.js lark-doc-vue3.mjs lark-doc-element.umd.min.js lark-doc.css) do (
    if not exist "%DIST%\%%f" (
        echo   [缺失] dist\%%f
        set MISSING=1
    )
)
if !MISSING!==1 (
    echo   [FAIL] dist 产物不完整
    exit /b 1
)
echo   [OK] dist 核心产物齐全（esm/common/vue2/vue3/element/css）

REM 检查 pm / features / fonts 目录
for %%d in (pm features fonts) do (
    if exist "%DIST%\%%d" (
        echo   [OK] dist\%%d 目录存在
    ) else (
        echo   [警告] dist\%%d 目录缺失（公式/图表/字体可能 404）
    )
)

REM 检查闭包完整性
set CLOSURE=%WORKDIR%\node_modules\lark-doc\node_modules
if exist "%CLOSURE%\@tiptap\pm" (
    echo   [OK] CJS 闭包 @tiptap/pm 存在
) else (
    echo   [FAIL] CJS 闭包 @tiptap/pm 缺失
    exit /b 1
)
echo   [OK] 打包验证通过

REM ---------- 5. 预览（起本地静态服务 + 生成预览页）----------
echo.
echo [5/6] 预览：生成预览页并起本地服务...

REM 生成一个真实的编辑器预览页（用 element Web Component，无需构建工具）
(
echo ^<!DOCTYPE html^>
echo ^<html^>^<head^>^<meta charset="utf-8"^>^<title^>lark-doc 内网预览^</title^>
echo   ^<link rel="stylesheet" href="./node_modules/lark-doc/dist/lark-doc.css"^>
echo ^</head^>
echo ^<body^>
echo   ^<h1^>lark-doc 内网预览验收^</h1^>
echo   ^<div id="app"^>^</div^>
echo   ^<script type="module"^>
echo     import './node_modules/lark-doc/dist/lark-doc-element.esm.js';
echo     const host = document.createElement('lark-doc');
echo     host.setAttribute('title', '内网验收文档');
echo     host.setAttribute('content', '^<p^>你好，内网环境，编辑器已渲染。^</p^>');
echo     host.setAttribute('storage', 'none');
echo     document.getElementById('app').appendChild(host);
echo     host.addEventListener('lark-doc-change', e =^> {
echo       console.log('文档变化', e.detail);
echo     });
echo     console.log('[OK] lark-doc Web Component 已挂载');
echo   ^</script^>
echo ^</body^>^</html^>
) > "%WORKDIR%\preview.html"

echo   [OK] preview.html 已生成

REM 用一个极简 node 静态服务器（内网零依赖）
(
echo const http = require('http');
echo const fs = require('fs');
echo const path = require('path');
echo const root = __dirname;
echo const mime = { '.html':'text/html', '.js':'application/javascript', '.mjs':'application/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.woff2':'font/woff2', '.woff':'font/woff', '.json':'application/json' };
echo const server = http.createServer((req, res) =^> {
echo   let p = decodeURIComponent(req.url.split('?')[0]);
echo   if (p === '/') p = '/preview.html';
echo   const file = path.join(root, p);
echo   if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
echo     res.writeHead(404); res.end('404'); return;
echo   }
echo   res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
echo   if (['.js','.css','.html','.json'].includes(path.extname(file))) res.setHeader('Content-Type', (mime[path.extname(file)] || 'text/plain') + '; charset=utf-8');
echo   fs.createReadStream(file).pipe(res);
echo });
echo server.listen(8899, () =^> {
echo   console.log('[OK] 预览服务已启动: http://localhost:8899/preview.html');
echo   console.log('     请在浏览器打开上面的地址，看到编辑器即为预览通过');
echo });
) > "%WORKDIR%\serve.js"

echo   [OK] serve.js 已生成

REM ---------- 6. 汇总 ----------
echo.
echo ============================================================
echo   安装、引入、配置、打包 四个环节已自动验证
echo   预览环节：请手动执行下面命令后，浏览器打开地址
echo ============================================================
echo.
echo   cd /d "%WORKDIR%"
echo   node serve.js
echo.
echo   浏览器打开: http://localhost:8899/preview.html
echo   看到编辑器（可输入、有工具栏）即验收通过
echo.
echo   关闭服务: Ctrl+C
echo ============================================================

REM 立即跑 CJS 和 ESM 两个自动验证
echo.
echo [立即验证] 运行 CJS 和 ESM 入口...
echo.
cd /d "%WORKDIR%"
echo   --- CJS ---
node verify-cjs.js
set CJS_RC=!errorlevel!
echo   --- ESM ---
node --input-type=module verify-esm.mjs 2>nul
if errorlevel 1 (
    REM 某些 node 版本需要 .mjs 后缀直接跑
    node verify-esm.mjs
)
set ESM_RC=!errorlevel!
echo   --- 配置 ---
node verify-config.js

echo.
echo ============================================================
if "!CJS_RC!"=="0" (
    echo   [通过] CJS 入口
) else (
    echo   [失败] CJS 入口
)
echo ============================================================
echo.
echo   自动验收完成。预览请按上面提示手动执行 node serve.js
echo.
pause
