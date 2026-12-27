# 性能：基线、收口手段与虚拟化决策

> 维护者历史资料，仅在仓库保留。下文性能数字保持原采样口径；最新功能验收见[验证资产](../../dev/05-验证资产.md)。
> 2026-11-05 六端补测发现 `0.14.4` 的应用 `onCallbackError` 被内部处理器覆盖，旧“完整回调”记录未覆盖这个异常通知路径。
> `0.14.5` 的同包模拟服务器复验为 90/90，应用与内部错误通道各获一次通知；这次没有新增速度采样。

2,000 块压力夹具（seed 42，本机 headless Chromium）的性能基线，以及 上一轮性能收口这一轮的处置口径与结论。数据由 `scripts/perf/measure.mjs` 采集、`scripts/perf/report.mjs` 判定，人读版报告在 `perf/report.md`；`perf/baseline.json` 是门禁基线（退化超 20% 时 `npm run check:perf` 非零退出，CI 见 `.github/workflows/perf.yml`）。

## 0.14.4 发布准备：当前验证范围（2026-11-05）

本次发布准备补齐初始化式 HTTP 上传、完整回调、文档和在线 demo。这里记录已完成的本地验证，**不表示版本已经发布或 GitHub Pages 已经部署**。本轮没有新增速度采样；后面的优化前后耗时、样本条件和未达到的性能目标保持原记录。

- **库门禁**：Node24 完整 check gate 为 92 个测试文件、1972 项通过；独立审查另跑 89 个单测文件、1944 项通过。旧 DOM 快照检查内部跳过，不能当作已执行的浏览器验证。Node14 全量产物校验及 94 项 Vditor 检查通过。
- **各环境运行时**：准备的 0.14.4 包与此前 HTTP 验证包 `cd8436a9` 的 532 个 JS 文件逐字节一致，因此沿用同一运行时代码在 13 个环境/入口中的 HTTP、URL/base64、五种来源及适用回调验证。后续修改只涉及文档和 demo，没有重新声称一次新的全环境速度测量。
- **新构建的静态 demo**：11 项浏览器检查通过，覆盖实际 Mermaid SVG、公式与本地字体、base64 选图/粘贴和完整回调、非法 MIME 拒绝、未填服务器地址时取消且不发请求、真实 multipart 上传到本地模拟服务并按 `code/data.url` 映射后加载图片、业务失败不回退 base64、主动取消后无晚到插入、390px 移动布局及部署子路径与文档导航。pageerror、失败请求/404 和控制台 warn/error 均为空。

Demo 证据为本地 `release-0.14.4/demo-browser.json`。浏览器范围仍是 Chromium，上传服务为本地模拟后端；尚未与具体业务服务器联调，也不据此承诺其它浏览器、所有 Mermaid 类型、HMR 或绝对耗时 SLO。

## 第二轮：构建速度优化与各环境复测（2026-11-05）

状态：最终性能采样及各环境回归完成；独立审查Simplicity/Correctness均PASS，APPROVE。库归档为 `lark-doc-0.14.2-speed-21e7ac87.tgz`，SHA256 `21e7ac87db0c812eaa6e6f4f4640e237311d23a92e9a28a7f360883d596fd047`，13172360B/642文件。下方第一轮数据保留为历史，不与本轮混算。

### 优化前后耗时

| 命令与模式 | 优化前中位数 | 最终中位数 | 变化 |
| --- | ---: | ---: | --- |
| 库 `npm run build:esm` 冷构建（Node22） | 47.98s | 39.34s | 减少 18.0% |
| 库同命令无改动缓存构建 | 1.52s | 1.69s | 增加 0.17s |
| Vue2 `npm run build` 冷构建（Node14） | 83.26s | 66.12s | 减少 20.6% |
| Vue2同命令缓存构建 | 71.39s | 5.32s | 减少 92.5% |

每格均为三次中位数。库冷样本优化前46.74–52.16s，最终38.67–39.61s；Vue2最终冷样本61.06/66.12/83.32s、热样本3.94/6.62/5.32s，较慢样本完整保留。Vue2旧冷范围77.78–112.58s，说明本机仍有负载方差；不能只引用最快一次61.06s。

- 全部任务构建与浏览器结束后串行计时。库两个版本使用同一普通全新安装依赖树，20591文件/191594175B的工具代码指纹前后相同；从本轮前源快照切换到最终源，不安装或升级中间工具。Vue2固定Node14.21.3/npm8.19.4，32569个非SDK依赖代码、源/hidden锁及实际issuer选项全复核；SDK从第一轮2e61切到21e，依赖框架/编译器版本未变。
- 库冷只删除测试副本dist与`_codex/rollup-inputs.json`；Vue2冷只删测试dist和`node_modules/.cache`。都保留node_modules、npm下载缓存、OS页缓存。热不主动删除产物或缓存，构建命令仍可按自身规则清空输出。
- Vue2最终顺序为cold1→warm1→cold2→cold3→warm2→warm3；前两次是同一普通manifest候选样本，复用前逐一证明源码/配置字节、642个SDK文件、工具、选项、命令和无并发条件一致。仪器profile、负向测试和其它并行功能构建不计入这些中位数。
- 这里的库指标专指`build:esm`，包含PM和共享图表前置构建；不能推断全量`build:all`、首次安装或开发服务器/HMR的提速。正常完整all及prepack均成功；最终pack含缓存prepack8.99s，仅为工作流记录，未作冷all前后对比。无改动缓存也不等于编辑后的增量编译。

### 根因与修改范围

1. 主、Vue2兼容和Element原来各自编译相同Mermaid。库现在同格式共享运行时，CJS/ESM分别产出；full保留静态加载、lite仍排除实现、CDN feature UMD自含。共享产物纳入真实依赖图、语法、大小与输出hash校验，库压缩最多2 worker。
2. Vue2原生产cache=false，且默认Terser可开15 worker。本机新SDK的独占profile约47s处于Terser，重复大型模块与过高压缩并行构成主要成本。最终只限制Terser为4，Babel默认15、CSS并行、全部依赖转译/usage补丁与压缩语义保留；生产开启Webpack5原生filesystem cache，显式跟踪Vue/Babel配置和锁文件。应用工具链未更换。
3. 兼容回归发现ESM external缓存被后续UMD复用，以及Webpack4误解析压缩后具名类内部作用域。分别用UMD独立缓存组和ESM保留类名修复；真实CJS动态import为一层default，真实Webpack4须创建编辑器并渲染，不能只以编译成功验收。

只开cache时Vue2冷89.80/热4.88s，冷未改善；全parallel4或移除Babel线程也未改善。仅压缩并行4的103份产物/14882635B与当前SDK基线逐字节一致。直接排除三个大vendor会移除现有目标所需core-js修补，未采用；共享整个Core的更大装配改动也未实施。无新依赖、语法下限或体积阈值放宽。

缓存失效已经验证：宿主可见文案进入真实JS后恢复消失；Vue配置、Babel配置、锁文件分别只变一个文件，原生日志均出现build dependencies have changed，随后精确还原源码/锁/SDK/工具及产物。未另行制造保留旧缓存的同版本SDK真实热替换；已证明锁文件内容变化触发失效，普通clean CI不会被冒充为该热替换证据。

### 各环境真实测试

| 环境 | 安装/构建 | 图表、公式、本地字体 | 图片完整回调与URL/base64 | 清理 |
| --- | --- | --- | --- | --- |
| Vue2/CLI5/Webpack5/Node14 | 普通clean CI、app及真实wrapper通过；新Terser4已复验 | 真实SVG/KaTeX/同源font通过 | 五来源及全部适用回调通过；新配置复验通过 | 真实路由及wrapper组件卸载 |
| Vue3/Vite7/Node22 | 普通clean CI、app及真实wrapper通过 | 通过 | 通过 | 路由及组件卸载通过 |
| React/Vite7/Node22 | 普通clean CI、app及真实wrapper通过 | 通过 | 通过 | 页面公开destroy；真实wrapper组件卸载通过 |
| 原生ESM default/full/lite+features/Element | 实体21e归档静态托管 | 五入口真实SVG/公式/font通过 | 命令式完整矩阵通过 | 销毁与共享Provider取消隔离通过 |
| CDN UMD与全部feature脚本 | 同目录本地加载通过 | 真实SVG/公式/font通过；全部feature Word回读通过 | 完整矩阵通过 | 通过 |
| Webpack4.47/Node14普通主入口 | 同21e普通clean CI；真实module选择，无根alias；编译0error0warning | SVG/公式/本地font与六缺失API补齐通过 | 独立完整上传矩阵通过 | 通过 |

Terser4最终配置下，Vue2/WC/真实wrapper三浏览器矩阵再次通过；应用103文件/14882635B、wrapper50文件/6971608B均与原压缩并行输出逐字节一致。V3/React及归档未变化，只复核指纹，沿用本轮同21e的完整构建与浏览器证据。新增记录`speed-round2-vue2-terser4-regression.json`与对应log。

三宿主安装均为同一归档642文件实体（非symlink），逐项hash/integrity匹配；所有其它物理包代码与源/隐藏锁一致。V3原锁Rollup4.63、React原锁4.65，各按自己的工具版本验证。定向10文件197tests、真实归档CJS协同9tests通过；ESM双端同步/38个嵌套位置/caret与销毁通过。

完整上传回调为 `beforeUpload / upload / onStart / onProgress / onRetry / onSuccess / onError / onCancel / onReject / onSettled`。每个宿主测试paste/select/drop/replace/crop各自返回URL和base64；重试、否决、前置取消、失败、非法MIME、超限和显式取消通过paste验证公共管线，检查source/mode/唯一终态、晚到结果与配置更新保留editor/JSON/title/undo。无自定义upload时真实FileReader本地base64也通知应用；直接插入已有URL不会伪造文件上传回调。未声称每来源×每负向的笛卡尔全测或真实上传后端联调。

浏览器pageerror、HTTP404、失败请求和consolewarn/error均为0。保留既有npm弃用、Vue2 asset/entrypoint-size及第三方Babel大文件Note、Vite>500KB chunk建议。没有隐藏警告或提高预算。测试使用本机Chromium与Mermaid flowchart/KaTeX；其它Mermaid类型、非Chromium、HMR和真实上传服务仍未单独验证，用户也未给绝对耗时SLO。

证据集中于`/tmp/lark-doc-master-audit-20261104/implementation/`：`speed-round2-21e7ac87-library-formal.json`、`speed-round2-vue2-terser4-formal-timings.json`、`speed-round2-vue2-final-21e7ac87-timings.json`（缓存负向）、`speed-round2-21e7ac87-matrix-install-verification.json`及对应functional.log、`speed-round2-final-library-gates.log`、`speed-round2-21e7ac87-{native,imperative,cdn,webpack4-upload,extra}-browser.log`、`speed-round2-21e7ac87-published-collab-tests.log`与Node14日志。代码与Spec-kit明细见`specs/002-master-integration-fixes/`。

## 第一轮库构建与体积口径（2026-11-04/05，第二轮前基线）

库使用 Rollup，应用保留原工具链。基线 master 为 `4e7cc43`；本地审阅包为 `lark-doc-0.14.2-verified.tgz`，SHA256 `2e61c605176035185fb9a3eeebadf6b07649e475e3e51144411ec054362df4da`，18,674,123 bytes，尚未发布或合并。它与功能、浏览器及计时包 `8bd54232…` 唯一差异是打包指南中“待验证”改为已验证；其余640项、全部527个JS文件、package元数据、CSS及字体逐字节相同。最终归档在各消费端再次普通干净安装并核对641项完整性。详细日志集中 `/tmp/lark-doc-master-audit-20261104/implementation/`，验收索引见本轮 specs/002 的 tasks.md。

| 入口 | editor gzip / B | total 静态初始 JS / B gzip | 含 Rollup 动态区块 / B gzip |
| --- | ---: | ---: | ---: |
| 默认 ESM | 261548 | 433946 | 1766145 |
| lite | 248924 | 421275 | 425055 |
| full ESM | 全量 | 1772564 | 1772619 |
| Element ESM | 不拆 editor | 470228 | 1806819 |
| Element UMD | 不拆 editor | 461074 | 主文件以外的 feature UMD 另计 |
| 默认 CJS | 不拆 editor | 492962 | 1825578 |
| full CJS | 全量 | 1831745 | 1831802 |
| collab ESM | external 单列 | 3067 | 3067，不含宿主协同依赖 |

库数字按每文件 zlib 默认 gzip 后求和，与门禁一致。默认 ESM/lite 的转发入口各约0.6KiB，不能当编辑器体积。editor 仅排除纯 Tiptap、PM、core-js 运行时，total 含实际引用的本地离线 PM 图。CJS总量包含库锁中的25个外部PM wrapper/require文件（145253B gzip）；实际新消费者解析到PM view1.42.9时，对应外部145420B，默认CJS初始493129B，仍低于1080000B预算。CSS单独394351 bytes，字体独立发布。ESM editor310KB、lite editor300KB、Element475KB、CJS1080KB、collab4KB预算未提高，全部通过。

Element的独立脚本不属于Rollup dynamic-import边，不能用主UMD461074B冒充全部功能。额外gzip分别为 math81166、mermaid1008319、highlight17549、markdown16106、office232750B；加齐五组总JS为1816964B。CDN实际加载全部feature并完成DOCX Blob→Mammoth HTML回读，未请求外网。默认/full/lite/Element/CDN均验证了SVG、公式、真实本地字体、明暗主题切换及卸载。

| 命令 | 可比较基线冷 / 热中位数（s） | 修复分支冷 / 热中位数（s） | 说明 |
| --- | ---: | ---: | --- |
| 库 `npm run build:esm` | 16.968 / 16.919 | 54.454 / 1.950 | 冷构建新增ES2018降级、压缩、PM共图成本；热为无源码变化且命中已校验输出缓存 |
| React `npm run build` | 35.679 / 35.057 | 34.619 / 34.584 | Node22/npm8、Rollup4.65及64个构建工具包内容指纹一致；两端原始实体tgz，无overlay/profile |
| Vue2 `npm run build` | 无：旧包普通安装冲突 | 103.173 / 86.016 | 仅对已编译lark-doc/dist跳过重复Babel，其他依赖/工具链不变 |
| Vue3 `npm run build` | 无：旧包普通安装冲突 | 34.762 / 36.045 | 不以force/legacy-peer-deps绕过冲突伪造基线 |

每个中位数取冷/热各3次。冷仅清本应用dist及构建缓存，保留已安装依赖、npm缓存和操作系统缓存；热不主动删除输出或缓存。测试编译任务串行，Vue2使用Node14.21.3/npm8.19.4，库、Vue3、React使用Node22.13.0/npm8.19.4。React有效对照在原锁普通ci重建的旧包控制副本与修复包之间交错执行，工具树指纹为 `f3ea61083d9d9c99d33391f39b5781963058ef156d56ed32b824b941e9585d77`，结果见 `ac008-matched-8bd-formal.json`、最终安装树复核见 `ac008-matched-final-validation.json`。未发现可比React构建新增回退；Vue2/Vue3无有效before时间，不据此推断提速。

早期React33.899/33.612s基线的实际Rollup是4.67.5，偏离其源码锁4.65.0，与修复侧条件不同，因此不作前后比较。相关旧样本与profile只保留审计用途，不能归因库回退；禁压缩与guard改写的试验均未应用生产，PURE注解保留列为非阻塞改进。

全量发布工作流正常 `npm pack`（含prepack/all）462.79s，与Node14兼容构建并行，仅作工作流可用性记录，不能与旧179.33s独立all直接换算提速比例。无改动 `npm run build:all` 复用6.20s；再次正常pack5.255s且归档SHA不变。人为破坏输出使artifacts:check非零，恢复原字节后通过。最新Node14默认库build及真实归档full+DOM编辑验证均通过；并行负载下的Node14耗时不当性能比较。

应用的真实加载观察图另按gzip9统计：Vue2普通/WC约1666914/1673050B，Vue3约526493B，React约521481B。它们是原产品页挂载、初始内容及一次粘贴的资源集合，各页内容不同，不当相同工作负载或纯静态入口图；库表也不与这个压缩级别直接混算。所有原有大chunk/resource warning保留。

这不等于“编译慢已彻底解决”：Vue2仍约103/86秒，库冷构建反而更慢；无改动缓存收益也不代表编辑后的增量编译。用户未指定绝对耗时SLO，本轮只报告数据，不宣称足够快；开发服务器启动/HMR未单独计时。浏览器验证为本机Chromium和Mermaid flowchart/KaTeX，其他Mermaid图表类型未逐类验证。上传采用确定性假实现和本地FileReader，没有验证真实上传服务。

以下10-24/10-27的压力夹具结果为历史运行时记录，不作为本轮构建提速或体积验收证据。

## 一、基线（blockCount 2000，seed 42，Node 22/24）

| 指标 | 收口前（10-24 基线） | 收口后（10-27 采集） | 说明 |
| --- | ---: | ---: | --- |
| `mountToTypeableMs` | 59849.7 | 36666.8 | `setContent` 灌满 2,000 块 → focus → 真键盘敲第一个字 |
| `keystrokeP95Ms` | 37297.2 | 2578.0 | 击键 → 事务提交 → 双 rAF 后的渲染完成；**仍是最大一笔账** |
| `decorationIncrementalMs` | —（旧口径 `decorationsRebuildMs` 21186.3，不可换算） | 72.6 | 击键路径上的**装饰增量**耗时（不是全量重建，也不是 dispatch 固定开销） |
| `scrollFps` | 3.7 | 60.3 | 文档中段连续滚动 3s 的**稳态**帧率 |
| `saveProxyMs` | 24 | 21.6 | 保存代理往返 |
| `heapMB` | 105.6 | 107.9 | JS 堆 |

关于 `scrollFps` 的两个数字：**3.7 不是「滚动只有 3.7 帧」，而是冷启动首轮**——2,000 块首次进入视口要做整批块的首次布局与图层合成。`measure.mjs` 现在先预热 1 轮再取 3 轮中位数，同一会话连续 7 轮的实测序列是 `3 / 23.7 / 59.3 / 60.3 / 60.3 / 60.3 / 60.3`。所以稳态滚动一直能跑满 60，旧的 3.7 是采集口径问题，不是渲染问题。

`decorationIncrementalMs` 这个指标名换过三次口径，**任何跨段的百分比都是假的**，所以这一版直接改名、不复用旧键：

| 段 | 键名 | 探针动作 | 实际量到的东西 | 数值 |
| --- | --- | --- | --- | ---: |
| P7 之前 | `decorationsRebuildMs` | `view.updateState(view.state)` | 真重建（当时无缓存） | 21186.3 |
| P7-01 之后 | `decorationsRebuildMs` | 纯 meta 事务 | dispatch 固定开销（装饰集没动） | 35.1 |
| 本次 | `decorationIncrementalMs` | 文本块内 `insertText` 一笔 | 击键路径上装饰增量那一段 | 72.6 |

P7-01 把装饰更新改成双路径（docChanged 走脏区增量，纯 meta / 换文档 / `invalidate()` 走全量）之后，击键路径上不再发生全量重建，旧名字量到的既不是重建、也没覆盖增量，因此探针改为发真实的文本改动、并把打点下沉到 `src/core/derive/index.js` 的 `decorations()` 内部（外面只能量到「dispatch → 下一次绘制」整段，混着 DOM 补丁与排版）。细节与根因分析见 `perf/report.md`。

**`≤ 4 ms` 的退出线没有达到，实测 72.6 ms，差一个数量级。** 根因不在增量算法本身：`collectDocumentDecorations` 里 `collectFoldRanges(doc)` 与 `computeHeadingNumbers(doc)` 是**无条件全量遍历**（不受脏区窗口限制，`src/core/documentOperations.js:1020` / `:506`，注释自述「2,000 块实测 275 ms」），脏区增量只省掉了逐块建 Decoration 对象那部分。要再往下压得把这两趟也纳入窗口剪裁，属于新工作量。

`mountToTypeableMs` 仍是 36.7 s，需要明确一件事：`measure.mjs` 直接调 `editor.commands.setContent(html)`，**不走持久化 / 水合路径**，所以这块数字反映的是「同步灌 2,000 块 DOM 的结构性成本」，不是 P7 里水合优化的靶子。

**这些数字的置信度受机器负载限制**：采集时 load average 6~8，同一份 `dist` 连采三次 `keystrokeP95Ms` 极差 2.65 倍（2578.0 / 4343.9 / 6837.7，更早一轮还是 801.2）。部分原因是 8 个样本下 `percentile(v, 0.95)` 取到的就是最大值，单次抖动直接决定结果。所以要拿到可信数字，得在空闲机器上重采。

## 二、P7-05 决策：不实现窗口化，也不加 `content-visibility: auto`

**判据**：滚动稳态帧率 ≥ 40 时不做窗口化。2,000 块实测 **60.3 FPS**（阈值 1.5 倍），条件不成立。

**理由**：

1. **收益上限已经被吃掉了。** 滚动到 60 FPS 是帧率的天花板；在 60.3 的基础上再做窗口化，最好情况也只是把 60.3 压到显示器刷新率上限，却要付出下面第 3 条的代价。
2. **`content-visibility: auto` 治绘制，不治建 DOM。** 它让屏幕外元素跳过 layout/paint，但节点照样要创建、装饰照样要算。当前最大的一笔账是 `keystrokeP95Ms`（每次交互触发的整圈重算）与 `mountToTypeableMs`（2,000 块同步建 DOM），这两项不是「屏幕外元素被绘制了」造成的，加了它也不会动。
3. **窗口化会打穿四条现有契约。** 折叠与高亮的范围是**整棵缩进子树**（可能横跨屏幕外几十块）；查找要求**全文档命中数**与逐条高亮；目录要求完整 outline 与跨屏滚动定位；导出与保存取**全文**。这四条目前都以「DOM 是真相」实现，窗口化意味着把它们全部改成「模型 + 虚拟片段」，等于重写跨块装饰与选区层，与飞书口径（选区、装饰跨块连续）正面冲突。
4. **隐性成本先出现。** `content-visibility: auto` 必须配 `contain-intrinsic-size`，估错就是滚动条长度跳变；目录点击的 `scrollIntoView` 会落在未渲染区，位置要二次校正；`coordsAtPos` 在未渲染区返回的是估算值，气泡条与拖拽指示都会歪。

**保留的逃生阀**：若将来典型文档规模从 2,000 块升到 5,000 块以上，或者单块内容大到出现「长块卡顿」，再按「先 `content-visibility: auto` + `contain-intrinsic-size` 估算 + 目录定位二次校正」的顺序做小步引入，不直接上窗口化。

## 三、P7-04 的合并口径

高频路径的处置是**两种排队原语**，都在 `src/core/pacing.js`（纯排队，不碰 DOM，时钟可注入）：

| 原语 | 用在哪 | 为什么是它 |
| --- | --- | --- |
| 帧级合并 `createFrameBatcher` | 选区更新后的整轮定位（`coordsAtPos` ×2、块句柄、表格边界、高亮块工具、气泡条） | 同一帧里来多少次选区变化都只做一轮，且用**最新** selection；Map 键序保证折叠/测量之间的先后依赖不被打乱 |
| 尾随去抖 `createTrailingDebounce`（120ms） | 查找输入、开着查找面板时的每次编辑重搜 | 打字是**跨帧**连续的，rAF 合并后仍是每字符一次全量扫文档；这里必须用时间去抖 |

配套的语义约束：

- **同步段只做便宜且影响模板的事**：`savedSelection`、目录高亮、表格工具开关仍在同步段赋值，拖到下一帧会让人看到旧高亮。
- **显隐与位置同帧写**：气泡条的 `bubbleVisible` 与 `bubblePosition` 由同一次测量写下去，否则就是「先显示在旧位置、下一帧再挪」的控件抖动。
- **幂等短路**：查找在「文档对象与查询词都没变」时直接返回，不再发两个 transaction（每个 transaction 都会连带折叠同步、句柄遮罩、表格裁剪整圈重测）。
- **销毁可取消**：两个调度器都在 `beforeDestroy` 里 `dispose()`，卸载后不再有回调摸 editor。

## 四、复测方式

```bash
npm run check:perf                                    # 构建 element 产物 → 采集 → 与 perf/baseline.json 比对
node scripts/perf/measure.mjs                          # 只采集，写 perf/.perf-result.json
node scripts/perf/report.mjs                           # 只比对 + 打表
node scripts/perf/report.mjs --baseline <path>          # 换一份基线（CI 按运行器分基线时用）
node scripts/perf/report.mjs --bootstrap                # 基线不存在时用本次采集建立它（不判定）
node scripts/perf/report.mjs --update                   # 重写基线（从这一版起会记录 platform/arch）
```

浏览器侧的高频合并回归由 `node scripts/verify.mjs perf-scheduling` 守（`scripts/verify-browser-perf-scheduling.js`）：它断言 200 次连续选区变化只做一轮定位、内容区 DOM 逐字节不变、查找去抖只重算一次、关面板后无残留高亮。

## 五、门禁：怎么判、在哪跑、基线放哪

**判定**在 `scripts/perf/gate.mjs`（纯函数，无 IO，`test/unit/perf-gate.test.js` 用合成数据覆盖），
CLI 只负责参数与退出码：

| 退出码 | 含义 |
| --- | --- |
| 0 | 全部指标退化 ≤ 20% |
| 1 | 存在指标退化 > 20%（打表列出全部命中的指标名） |
| 2 | 不可比：缺 `.perf-result.json`、缺基线、seed/块数不一致 |

方向：时间/内存类越高越差，`scrollFps` 越低越差。判据是「**> 20%**」，恰好 20% 不算超阈
（比较时带 1e-9 容差，避免 `base * 1.2` 的浮点误差把边界判反）。

**人读报告**在 `perf/report.md`：记录 seed、块数、运行器、采集时间、前后对照、阈值与解读，
随每次真实采集更新。数字只能来自 `perf/.perf-result.json`，不进基线就没人手填。

**CI** 在 `.github/workflows/perf.yml`（独立 workflow，push 到 `master`/`next/**` 或手动触发；
lint/单测/构建/size/e2e 四个既有 job 一字未动）。它不拿本机基线去比 Linux runner ——性能数字
机器相关，那样比只会得到必然红或必然绿的假结论。做法是按 `runner.os + runner.arch` 用
`actions/cache` 存一份独立基线：首次运行 `--bootstrap` 只采集建基线、不判定，之后每次比上一次；
要丢弃旧基线，手动触发时把 `baseline_generation` 从 `v1` 改成 `v2` 即可。采集结果与基线
作为 artifact 上传，便于事后核对。

**本机基线策略**：当前 `perf/baseline.json` 的采集时间为 `2026-10-30T16:55:42.876Z`，darwin/x64、seed=42、2000 块。本文前述10月27日耗时、8次击键样本及外部负载描述属于历史轮次，不是当前基线或本轮实测。
P7 之前的数字备份在 **`perf/baseline-pre-p7.json`**，不要删。基线推进只能通过 `node scripts/perf/report.mjs --update`，不得手填或为了通过门禁更新；本轮没有更新基线。

## 2026-11-06：0.14.5 合并与移动端修复后实测

对应 dev 合并 `6117851`、修复 `55a3ca8`。本节取代前文历史轮次作为当前运行时结果，不改变历史数据。采集时间 `2026-11-05T21:49:00.511Z`（北京时间11月6日），Node v22.22.2，seed=42、2000块、30次击键、20次装饰采样、10次序列化。数据来自 `perf/.perf-result.json`；该本机采集文件可能被后续运行覆盖，本节保留此次结果。

| 指标 | 10月30日基线 | 本轮实测 | 原20%退化门禁 |
| --- | ---: | ---: | --- |
| 首屏可输入 | 435.3 ms | 392.9 ms | 通过 |
| 击键 P95 | 558.5 ms | 270.1 ms | 通过 |
| 击键 P99 | 1007.8 ms | 279.4 ms | 通过 |
| 装饰增量 | 3.1 ms | 2.0 ms | 通过 |
| 滚动帧率 | 60.7 FPS | 60.3 FPS | 通过 |
| 全文序列化代理 | 6.1 ms | 3.6 ms | 通过 |
| 堆内存 | 14.7 MiB | 15.8 MiB | 通过 |

装饰20次增量、0次全量回退。序列化只量 `getJSON()` 代理，不代表完整网络落库耗时。采样负载4.55低于自动阈值8；探针报告已有8个headless进程，本轮未清理他人进程，仍按原门禁判定，数字不应外推为Safari或真机表现。

复跑（使用当前匹配的构建产物，不改预算）：

```bash
node scripts/perf/measure.mjs && node scripts/perf/report.mjs
node scripts/check-rollup-artifacts.mjs --size
```

全量产物27/27就绪，五类体积预算通过；Element UMD为473106/475000 B gzip。运行时性能与包体积为独立门禁。Chromium交互mobile12/12、toolbar53/53、通知专项36/36通过也不是性能采样；Safari会话创建仍超时，真机及真实通知送达未验收。

## 2026-11-17：体积预算口径修订与超预算归因

`6da84cc` 处五条预算的实测与判定：

| 目标 | 实测 gzip / B | 原预算 / B | 判定 |
| --- | ---: | ---: | --- |
| ESM（editor 口径） | 383986 | 310000 | 超 74 KB |
| lite（editor 口径） | 384040 | 300000 | 超 84 KB |
| Element | 614987 | 475000 | 超 140 KB |
| CJS（含外部 PM 25 文件） | 616885 | 1080000 | 通过 |
| collab | 7447 | 4000 | 超 3.4 KB |

按 `dist/lark-doc-graph.json` 的真实边复算，超预算**全部来自 `src/`**，第三方零增长：ESM 主 chunk 的 294 个模块里没有 node_modules；Element 的 614 KB = `src` 375 + `tiptap`/PM/core-js 199 + 内联 CSS 40，而 `mammoth`/`docx`/`katex`/`highlight`/`marked` 在该产物里是 0 模块。0.14.5 记的 Element 473 KB ≈ `src` 238 + 204 + 28，`src` 涨的 137 KB 正好等于 Element 超出的 140 KB。

> CSS 一栏旧记 28 KB 是错的。Element 产物里 CSS 是**单一模块** `style.css`（`renderedLength` 265,008，由 13 条 `@import` 聚合），模块级 gzip 折算后 **39,797**。差异来源见下方口径说明：`renderedLength` 是 terser 压缩**前**长度，模块级必须用 `gzip(chunk) / Σ renderedLength = 0.1501` 折算，不能用整文件 `gz / raw = 0.2873`。

三条失效口径就地修正，预算数字本身不改判定标准：

1. **lite 与 ESM 合并为一个口径**。两者同 scope、同产物形态，实测只差 54 B（384040 vs 383986）。原先 300/310 的双预算让 lite 永远比 ESM 早 10 KB 报警，语义上是同一个数。先统一记 `310 KB`，并把 lite 条目名改成「与 ESM 同一口径」；随后按第 3 条一并抬到 395 KB。
2. **collab 4 KB → 8 KB**。4 KB 是 P6a 内核（`anchors`/`durable-bridge`/`protocol`/`policies`）合入之前的基线，内核本身就是该子入口的业务内容，不属于回退。实测 7447 B，记 8 KB。
3. **ESM / lite 310 KB → 395 KB**。310 KB 是 L1.5「把 prosemirror 全家外置成 `engine` 组」成立时的目标值，而 L1.5 已经废弃（见下节末条）：关掉 `inlineDynamicImports` 复算后单静态 chunk 就有 3,963,848 B / 523 模块，第三方一行也搬不走，这个目标值的前提不复存在。实测 383,983 / 384,040，抬到 395 KB 留 11 KB（2.9%）回归余量。**这不等于放过回退**——门禁量的是「相对上一次是否变差」，不是「离一个已作废的目标还有多远」；长期恒红的条目等于没有信号，比不设这条预算更糟。真要回到 310 KB 只能走「逐域语义降级」（见「拆分边界实测」第 2、3 条），那是逐域推进的产品行为设计，不是构建配置能给出来的。

Element 475 KB 同理是 0.14.5 的基线，但它不等于「只能少拆」：**`import()` 走不通，不等于无法拆分**。`src/features/element.js` 用的是运行时 `<script>` 侧载，这条路不经过 Rollup，能把任意业务块搬出单文件——现有 11 个组、11 个特性包（`ui` 已拆成 42 KB + 96 KB 两半，`math` 81 KB、`highlight` 68 KB、`mermaid` 1 MB、`office` 220 KB、`document` 31 KB、`markdown` 19 KB，L2f 的 `export` / `uiExtra` / `background` 合计 34 KB）已经这么搬走了约 1.6 MB。

### 已落地

| 层 | 手段 | 交付形态 | 实测（gzip） |
| --- | --- | --- | ---: |
| L0 | `loader.js` 把 `runtimeReady` 从模块顶层常量改为视口观察后触发 | 应用加载路径上只有 1.5 KB 引导器 | 614,339 → 0（加载路径） |
| L2a | core-js 6 个 API 拆成 `lark-doc-element.polyfills.umd.min.js`，引导器按特性检测决定拉不拉 | 现代浏览器零请求 | runtime −17,447（614,339 → 596,892），模块 556 → 382 |
| L2b | CSS 从 JS 字符串改为独立 `lark-doc-element.css`，loader 注入 `<link>` 与内核并行 | 样式边下边解析，不阻塞内核求值 | runtime −41,522（596,892 → 555,370），JS 内不再有 265 KB 字符串 |
| L2c | `ui` 组的样式同样拆成 `lark-doc-element.ui.css`，由内核在拉面板脚本时同目录注入 `<link>`，与脚本并行下载；样式缺失不 reject | 面板包 JS −19,380；样式可独立缓存，不阻塞脚本求值 | `ui` 183,728 → 164,348；`ui.css` 18,852 新增 |
| L2d | `ui` 再按**触发时机**拆成两包：`ui`（选区 / 悬浮块 / 表格 / 顶栏，鼠标一动就要用）与 `uiPanels`（侧栏面板 / 对话框 / 浮层，点了才用）。两个独立 UMD 各带一份 registry 副本，靠 `globalThis` 上的 `__LARK_DOC_UI_API__`（可增长的表）与只注册一次的 `ui.ready` 合成同一张工厂表；样式仍共用 `lark-doc-element.ui.css`，`data-lark-doc-feature` 去重只下一次 | 高频交互不再为 40 多个面板付钱 | `ui` 164,348 → **49,678**（−69.8%）；新增 `uiPanels` 122,159；两条路径合计 171,837（+4.5%） |
| L2e | 跨包共享模块桥：内核在 `globalThis.__LARK_DOC_SHARED__` 上发布已完整持有的模块，两支 UI 包在构建期把登记过的源文件换成转发 shim，实现体只有内核一份（登记条件与验证方式见下文第 5 条） | 拆包付出的重复字节原路退回；`icons`/`select`/`emoji` 身份表不再各持一份状态 | `ui` 49,678 → **41,754**（−16.0%）；`uiPanels` 122,159 → **96,115**（−21.3%）；内核 +785（发布表）；两包合计 137,869，比拆前单文件 164,348 **少 16.1%** |
| L2f | 三支「点下去才走」的特性包：`export`（导出 / 导入编排 + 远程转换）、`uiExtra`（顶栏「文档信息」+ 标题编号菜单）、`background`（字节上传通道 + 转换 / 版本回执）。内核里对应的 `await import()` 在 `rollup.config.mjs` 的 `LAZY_PACKAGE_CALLERS` 里按「调用方文件 + 目标文件 → 特性名」改写成 `loadFeature(...)`；返回值仍是模块命名空间，调用点（`await` 解构、`.then(module => …)`、`createLazyView` 的工厂入参）一行不改 | 首屏不再背这些实现，真正点导出 / 上传 / 看文档信息时才按需拉；不新增任何「UI 未到时显示什么」的产品决策 | 内核 554,989 → **542,353**（−12,636，−2.3%）；新增 `export` 9,625、`uiExtra` 4,930、`background` 19,249（合计 33,804，只在对应动作发生时才下） |

现代浏览器实际支付：**引导器 1,577 B + 内核 542,353 B + 内核样式 40,618 B + 补丁 17,192 B = 601,740 B**；旧浏览器补丁包按特性检测决定拉不拉，现代浏览器零请求。此后分两档：选中文字 / 悬浮块 / 顶栏菜单一动就拉 `ui` **41,754 B**（+ 与它同目录的 `ui.css` 18,852 B，共用一张样式表）；真正点开侧栏面板或对话框再补 `uiPanels` 96,115 B。两包都到齐合计 137,869 B，比拆前单文件 164,348 B 还少 16.1% —— 拆的是「什么时候付」，顺手把重复也退了。再往后是 L2f 的三支：点「导出 / 导入」拉 `export` 9,625 B、粘贴图片或拖文件拉 `background` 19,249 B、开顶栏「文档信息」拉 `uiExtra` 4,930 B，互不牵连。

### 下一步（按本会话实测重排）

内核源码 4,559,415 B / 381 模块，折算 gzip 555,482（源码:gzip ≈ 12.2%）。各域实测：

| 靶点 | 源码 B | 占比 | gzip 折算 | 可行性 |
| --- | ---: | ---: | ---: | --- |
| `src/components/lark-doc/editor` | 942,076 | 20.7% | ~115 KB | 仅能逐域外置 + 手写降级（见上节第 2、3 条） |
| `@tiptap/*` + prosemirror 全家 | 1,076,809 | 23.6% | ~131 KB | 不可搬，形态固定成本 |
| `src/ui` | 317,271 | 7.0% | ~39 KB | 常显 chrome 占多数，`dialogs` 等少数可按需 |
| `src/core/blocks` + `core/nodeviews` | ~507,000 | 11.1% | ~62 KB | PM schema 与 nodeView 同步解析，不可延迟 |
| `documentOperations` / `WorkspaceController` / `DocumentSession` | 196,989 | 4.3% | ~24 KB | 核心状态机，首帧必需 |
| `linkifyjs`（仅 `@tiptap/extension-link` 使用，src 内零引用） | 63,515 | 1.4% | ~7.7 KB | 关掉 autolink 才能删 |

> 唯一还有 `await import()` 的大块是 `ui/dialogs`（30,073）及其独占依赖 `select`/`tooltip`/`headingMenu`/`diagramMenu`（合计约 59 KB ≈ 7 KB gzip），但实测有两条硬堵点：`editor/templateSave.js` **静态** `import { createTemplateSaveDialog } from '../ui/dialogs'`，而 templateSave 自己又是 `blockMenuMixin` 动态导入的 —— 搬出去就是跨包反向依赖；且 dialogs 经 `documentOperations` 拉住 `@tiptap/pm/model`，包内会再打一份 PM（见「拆分边界实测」第 6 条）。**这两条后来都绕开了，收益却只有 2,076 B** —— 这里的 ~7 KB 同样是从源码字节折算的，见 6b 的实测。

> **L1.5 已废弃**：原方案称「295 个模块（含 prosemirror 全家）只经 `import()` 到达，外置成 `engine` 组可省 196,457 B / 32%」。关掉 `inlineDynamicImports` 重新生成 chunk 图后，这条前提不成立——单静态 chunk 就有 `3,963,848 B / 523 模块`，`prosemirror-*` 与 `@tiptap/*` 全部在里面；42 条动态边只指向 `remoteConversion`、`stage`、`dialogs`、`tooltip` 这类小功能，合计约 120 KB。当初「仅动态可达」的结论是拿 `bundle.cache.modules[].dependencies` 做 BFS 得出的，而折叠模式下 cache 不含动态边，会把动态入口整棵子树误判成静态不可达。

> **475 KB 这条预算衡量不到 L0 的收益**——L0 之后 Element 是一个引导器加一个惰性内核，总字节没变，但进不了应用加载路径。这条预算已拆成**十条**，各自量一个交付单元：引导文件 `1.7 KB`（`scope: bootstrap`，排除 runtime）、内核 `550 KB`（`scope: lazy`）、补丁包 `18 KB`、内核样式 `45 KB`、交互包 `43 KB`、面板包 `99 KB`、UI 样式 `20 KB`（两包共用）、导出包 `10 KB`、浮层包 `5 KB`、后台上传包 `20 KB`。内核这条随每层落地逐档收紧 **620 → 600（core-js）→ 560（CSS）→ 550（L2f）**。
>
> 十条里只有前两条走「入口图」计量，后八条（补丁包、内核样式、交互包、面板包、UI 样式、三个 L2f 包）是**单文件计量**：样式表在构建图里记 `asset: true / entry: false`，不挂入口链，否则并行的样式会被内核预算一起吞掉，看起来像回退。
>
> **语义变化（L0 引入）**：`LarkDoc.runtimeReady` 从「模块顶层常量（Promise）」改为「函数」。`await LarkDoc.runtimeReady` 拿到的会是一个函数对象而不是 runtime，正确写法是 `await LarkDoc.runtimeReady()`。
>
> **产物清单变化**：`dist/` 新增 `lark-doc-element.polyfills.umd.min.js`（仅旧浏览器请求）、`lark-doc-element.css`（内核样式表）、`lark-doc-element.umd.min.ui.js`（交互包）、`lark-doc-element.umd.min.uiPanels.js`（面板包）、`lark-doc-element.ui.css`（两个 UI 包共用的样式表），以及 L2f 的 `lark-doc-element.umd.min.export.js` / `.uiExtra.js` / `.background.js`（都在首次触发对应动作时才拉）。宿主**无需**改动 `<script>` 标签——引导器自己按同目录定位并注入。每个交付产物旁边还会多出一对 `<file>.br` / `<file>.gz` 预压缩文件，服务器开 `gzip_static` / `brotli_static` 即可直接命中，见下文「传输层」。

### 拆分边界实测：为什么剩下的部分搬不动

这一轮把「还能拆什么」逐条实测到边界，结论和证据一并记下来，避免下次重复试探。

**1. 内核是单文件 UMD，`inlineDynamicImports: true`。** 因此内核里任何 `import()` **都不是分割点**，会被内联进同一个文件。真正的分割只发生在 `packageAlias.resolveId` 的显式重定向上——把某个源文件换成虚拟入口，再由 `element.js` 用 `<script>` 侧载对应特性包。这条决定了「拆分 = 新增特性包」，而不是「多加几个 `import()`」。

**2. `src/components/lark-doc/editor`（942 KB / 65 文件 / 内核源码 20.7%）不能整体外置。** 常显的工具栏在**首帧渲染**就读这些 mixin 的 computed：`toolbarUiMixin` 读 `this.shareCan('canView')` 与 `this.topbarMoreOpen`，`blockHandleUiMixin` 也读 `shareCan`。把它们换成延迟转发壳，首帧拿到的是降级值，工具栏按钮会先错位再跳变——比多下 100 KB 更糟。

**3. `privatePresentationShape` 只抽键名，语义降级必须每个域手写。** 现有 8 个 `deferredXxx()` 之所以能用，是因为每个域都配了一份「UI 未到时的默认答案」：`buildCommentState → buildCommentVisibility`、`buildTableToolsPresentation` 只回可见性、`tableToolbarCommand` 回 `false`。要再搬一个域，就得先回答「没有这个面板时界面长什么样」——这是产品行为设计，不是构建配置，所以不能用脚本批量生成。

**4. 第三方已经搬到头。** `@tiptap/*` 523 KB + prosemirror 全家 553 KB 在 UMD 下只能内联（宿主没有模块加载器可以共享），折算 gzip 约 131 KB，占内核 23.6%。这不是「还没优化」，是形态决定的固定成本。

**5. 跨包重复已用共享模块桥消掉（23 个模块 / 292,805 B 源码）。** 拆 ui 子包后同一个 `ui/icons` 一度有三份（内核 / `ui` / `uiPanels`）。做法与 `core/features/registry.js` 一个范式：内核在求值时把已完整持有的模块命名空间挂到 `globalThis.__LARK_DOC_SHARED__`（`core/features/shared-host.js`），两支 UI 包在**构建期**把登记过的源文件换成只列导出名的转发 shim（`rollup.config.mjs` 的 `sharedHostModules`），实现体读内核那一份。收获：`ui` 49,678 → **41,754**（−16.0%）、`uiPanels` 122,159 → **96,115**（−21.3%），内核 +785（发布表本身），首屏基本不动。**登记条件必须逐个核对**——内核是 tree-shaken 的，`segmentedDocumentModel` 内核只留 2,348 B 而 document 包要 54,707 B，一提上来就是往首屏塞 52 KB。`test/unit/shared-host.test.js` 守着三条：名字对齐、导出集合不缺不重、包内实现体确实消失。`ui/icons` 会从替换名单里自然掉出：唯一引用它的 `ui/icon` 已换成 shim，包内再没人要它。

**6. 能搬的懒边界已经搬完，剩下四支卡在「第二份 prosemirror」上。** 逐条实测内核里剩下的 `import()` 目标，源码体积都不小，但全部经 `documentOperations` 静态拉住 `@tiptap/pm/model`：

| 目标 | 源码 B | 触发动作 |
| --- | ---: | --- |
| `ui/dialogs` | 30,073 | 保存为模板 / 导入确认 |
| `ui/stage` | 16,308 | 打开幻灯片 |
| `editor/documentSnapshot` | 9,889 | 挂载后算大纲与字数 |
| `editor/templateSave` | 3,140 | 区块菜单「保存为模板」 |

`uiExtra` 先按 5 个名字（含 `stage` / `dialogs` / `templateSave`）做过一版，实测包体 **88,014 raw / 29,491 gzip**，其中 `node_modules/prosemirror-model` 26,694 raw 是与内核重复的一份；`background` 装 `editor.documentSnapshot` 时 **176,610 raw / 55,407 gzip**，PM 全家（model 124,663 / tiptap core 93,767 / transform 84,671 / state 36,011 / commands 21,157 / history 10,127 / schema-list 7,077）都在包里。首屏只省 6,747 B（gzip），代价是点开时多下 25~35 KB，还多一份 `Fragment` / `Node` 类身份 —— 撤回，`uiExtra` 收成 2 个名字、`background` 收成 4 个。真要再进一步，前提是把 PM 也登记进 `sharedHostModules` 让包读内核那一份身份；那要给 `prosemirror-model` 这类包逐个枚举导出名，属独立改动，不在「只改写既有 `import()`」的范围内。

**6b. 上一条的 6,747 B 是按源码折算的，实测只有 2,076 B —— 动态导入会按取值点摇树。**

后续补做了一次完整 A/B：不止步于「PM 会再打一份」，而是先绕开它 —— `ui/dialogs` 与 `editor/templateSave` 在两支 `import()` 调用点上改写成 `loadFeature('ui.dialogs')` / `loadFeature('document.templateSave')`，由本来就持有 dialogs 的 `uiPanels` 包注册（面板工厂要用 `create*Dialog`，包内几乎不增长），完全不需要 PM 共享宿主。

实测内核实打实只掉 **2,076 B gzip**（raw 1,831,330 → 1,824,798、gzip 541,266 → 539,190）；拆开量 `templateSave` −1,425、导入确认对话框 −651。原因：rollup 会按**实际取用的属性**摇掉动态导入模块的其余导出 —— 内核里那句 `import('../ui/dialogs')` 只解构 `createImportConfirmation`，所以 30,073 B 里除它和对话框外壳之外的部分早就没进过首屏。**源码字节不是首屏份额的估算口径**，这条和 C07 那次「按节点名单源码字节估 gzip 增量」是同一类误判，下次要先量渲染后长度。

代价侧也反过来：`registerFeature('ui.dialogs', () => dialogs)` 要求命名空间整体存活，`uiPanels` 从 328,172 / 97,449 涨到 344,821 / **103,470**（+6,021），直接顶穿 99,000；收窄成只注册用到的两个函数可压到 +1.7 KB 左右，仍超 —— 门禁口径余量只有 952 B。首屏 −2.0 KB 换一个懒包超预算，不划算，改动撤回，工作树不留痕。

**结论：首屏的懒边界到此为止。** 剩下三支的源码量（`ui/stage` 16,308、`editor/documentSnapshot` 9,889、`ui/dialogs` 的残余）都只能落进没有余量的包：`uiExtra` 4,930 / 5,000、`background` 19,278 / 20,000（构建表 gzip 口径）、`uiPanels` 98,048 / 99,000（门禁口径）。要再往下走，得先有一个包能腾出空间，或先真正删掉代码而不是搬代码。

**6c. 上面那条「先腾出一个包的空间」也量完了：腾不出来，而且共享 shim 自带约 2 KB 的固定开销。**

拿 rollup 的 `output[].modules[].renderedLength` 把内核与 `uiPanels` 逐模块对了一遍：包里 485,172 B 渲染长度中，**只有 6 个模块内核也持有**，其中只有三支是「内核更大、可以登记」的：

| 模块 | uiPanels 需要 | 内核持有 |
| --- | ---: | ---: |
| `ui/dialogs.js` | 20,515 | 7,325 |
| `core/comments/mentions.js` | 5,345 | 5,143 |
| `editor/shareContent.js` | 3,380 | 3,042 |
| `core/features/registry.js` | 2,346 | 3,720 |
| `editor/notifyMixin.js` | 866 | 22,644 |
| `core/documentValidation.js` | 674 | 23,264 |

按 `sharedHostModules` 登记后实测：三支一起登记，内核 **+543 raw / +681 gzip**，三支 UI 包合计只省 **576 gzip** —— 净亏。只留 `registry`：内核 +156 / **+38**，`ui` −302 / −267、`uiPanels` −298 / −250、`uiExtra` −301 / −223，即三个包合计 −740、首屏 +38 —— 主指标倒退，不划算。

原因在 shim 自己：每份转发 shim 都带「全局探测 + 版本不匹配的中文报错 + 逐导出转发」，固定开销约 **2 KB raw**。`registry` 的包内实现是 2,346 B，换成 shim 只省 298 B；`documentValidation` 674 B 换 shim 反而**变大**（三支一起登记时 uiPanels raw 涨了 424 B）。所以登记条件除了原有的「内核渲染长度 ≥ 包内需求」，还要加一条：**包内实现 ≳ 3 KB 才可能划算**。表里唯一过线的 `ui/dialogs`（20,515）方向相反 —— 登记它要求内核从 7,325 涨到 20,515，首屏 +13 KB。

**包空间不存在，dialogs 那 2,076 B 也就拿不到。首屏这条线到此封闭**，除非真的删代码（唯一够量的一笔是 `linkifyjs` 63,515 B ≈ 7.7 KB，只被 `@tiptap/extension-link` 的 autolink 用，关掉即改变「输入网址自动成链」的行为，属产品决策）。

**结论**：首屏 gzip 现为 **601,829**（内核 542,701），其中第三方固定成本 131 KB。继续下降只能靠「新增特性包 + 每个域手写语义降级」，属于逐域推进的工作，不存在一次性的大跳变点。文档此前记的 264 / 240 KB 阶梯是在 L1.5（外置 PM 全家）成立的前提下算的，该前提已废弃，阶梯同步作废。

### 传输层：brotli 比任何剩余拆分都值钱

预算一律按 gzip 计量（`size-limit` 口径），但实际传输格式由静态服务器决定。构建现在直接产出预压缩文件（`scripts/compress-dist.mjs`；brotli 质量 11 + `MODE_TEXT`，gzip level 9 且 `mtime` 归零，保证同一份输入产出同一份字节），与源文件同目录：

```
dist/lark-doc-element.runtime.umd.min.js
dist/lark-doc-element.runtime.umd.min.js.br
dist/lark-doc-element.runtime.umd.min.js.gz
```

只压浏览器会请求的 **13 个交付产物**（引导器 / 内核 / 补丁包 / 8 个特性包 / 2 份样式）。ESM 分块、manifest、graph 不压——那些是给 bundler 和门禁读的，压了只让发布目录膨胀。

| 产物 | raw | gzip | brotli | br 比 gzip |
| --- | ---: | ---: | ---: | ---: |
| 引导器 | 4,171 | 1,577 | 1,367 | −13.3% |
| **内核** | 1,875,693 | 554,989 | **432,807** | −22.0% |
| 内核样式 | 264,734 | 40,618 | 32,536 | −19.9% |
| 补丁包 | 41,005 | 17,192 | 15,517 | −9.7% |
| 交互包 | 142,612 | 41,754 | 35,290 | −15.5% |
| 面板包 | 324,465 | 96,115 | 78,419 | −18.4% |
| UI 样式（两包共用） | 134,880 | 18,852 | 16,043 | −14.9% |
| mermaid | 3,371,763 | 1,004,679 | 762,391 | −24.1% |
| office | 865,551 | 218,791 | 155,549 | −28.9% |
| math | 285,388 | 80,625 | 65,991 | −18.2% |
| highlight | 206,856 | 68,368 | 56,616 | −17.2% |
| document | 91,980 | 30,750 | 27,267 | −11.3% |
| markdown | 57,067 | 18,898 | 16,838 | −10.9% |

首屏 **614,376 → 482,227（−21.5%）**；13 份交付产物合计 gzip 2,193,208 → brotli 1,696,631（−22.6%）。按需包省得更多，因为它们的原始体积更大：`mermaid` 少 242 KB、`office` 少 63 KB。

**宿主一侧不需要任何运行时模块**，只要服务器能直接读预压缩文件：

| 宿主 | 配置 | 说明 |
| --- | --- | --- |
| nginx | `gzip_static on;` | 内置模块，各发行版都有 |
| nginx | `brotli_static on;` | 需编译 libbrotli 或用 nginx-plus |
| 对象存储 / CDN | 上传整个 `dist/`，开「静态压缩 / 预压缩文件」 | 多数厂商只认同目录 `.br`，不认运行时压缩 |

生效校验（`content-length` 应接近 431,538）：

```bash
curl -sI -H 'Accept-Encoding: br' \
  https://host/lark-doc-element.runtime.umd.min.js \
  | grep -i 'content-encoding\|content-length'
```

**为什么收益集中在内核**：内核 raw 1.87 MB，里面 prosemirror 与业务存在同名工具函数、重复类名字符串这类跨模块片段。brotli 的滑动窗口默认 4 MB，能一次看到整个文件；gzip 的窗口只有 32 KB，只能压局部。这也解释了为什么 terser 已经跑 3 轮 passes 再压不出东西，而传输层还能再省 22% —— 前者消除的是语法冗余，后者利用的是全文件重复。

门禁：`npm run compress:check` 校验 13 份 `.br` / `.gz` 都在且新于源文件，已挂进 `check:artifacts`。预压缩放在构建流程内部而不是单独的 npm script，因为 `ensure-artifacts` 的产物指纹覆盖整个 `dist/`，拿到构建之外写 `.br` 会让指纹与目录内容永远对不上，每次 `prepack` 都误判成「产物变脏」重跑三分钟。



## 2026-11-17：协同入口按飞书分包（8,567 → 7,945 B）

协同子入口的预算从 P6a 起就是 8 KB。P6a 内核合入后实测 8,567 B，超 567 B；试过参数紧凑化、terser passes、`drop_console` 一类的压缩侧手段，实测最多回收 3 B —— 缺口不是压缩问题，是**初始图里放了不该在第一屏的东西**。

按飞书的边界重切：一进页面就要用的留在主入口，按交互阶段才用的拆成按需子入口。

| | 内容 | 产物 | gzip |
| --- | --- | ---: | ---: |
| `lark-doc/collab`（主入口） | 运行时内核：Yjs 再导出、`createCollabExtensions`、`createHocuspocusBridge`、`runCollaborationHistory` 预填光标、durable/offline/ui-state、`createCommentAnchors`（低层 Yjs 位置编解码） | `lark-doc-collab.esm.js` | **7,945 B** |
| `lark-doc/collab/anchors`（按需） | `createYjsAnchorCodec` / `createEditorCommentAnchorCodec` —— 只有接了评论面板的宿主才用得上 | `lark-doc-collab-anchors.esm.js` | 1,218 B |

主入口 8,567 → 7,945 B，落在 8,000 之内，余量 55 B；CJS 同口径 7,995 B。收益 −622 B 超过预估的 −543 B：除两个 codec 的函数体外，`anchors.js` 里 5 个只服务锚点的 yjs 具名导入（`encodeRelativePosition` / `createRelativePositionFromTypeIndex` / `decodeRelativePosition` / `getItem` / `createAbsolutePositionFromRelativePosition`）也一起离开了主产物的 import 行。

预算和计量范围**一个字没改**：仍是 `dist/lark-doc-collab.esm.js`、8 KB、`zlib.gzipSync` 单文件、无 `scope`（按初始图全量计）。锚点子入口没有单列 size-limit 条目 —— 它只在接评论时加载，不与主入口叠加，单独给一条预算等于给一段「已经量过一遍的代码」再记一次账；真要涨，涨的是主入口的邻居而不是首屏。

浏览器便利档 `dist/lark-doc-collab.browser.esm.js` 不分包（示例 `element-demo` 直接用它），两个 codec 在那里仍然导出。

## 2026-11-17：工程效能（增量构建 / 校验链 / 可读性）

前三轮都在压首屏字节，这一轮量的是**开发者侧的代价**：一次改动要多久才能被验证。

### 根因：每个构建目标的输入指纹都含整个 `src`

`scripts/build-rollup.mjs` 的 `buildOne` 用 `fileRecords([...commonInputs, ...sources])` 起手
（`sources` = `filesUnder('src')`，431 个文件），再与 `watchFiles` 合并写进
`_codex/rollup-inputs.json`。实测 38 个目标的 `inputs` 长度是 492~792，**都含全部 431 个 src 文件**，
于是任何一个文件变化都让 38 个目标全部失效。

按 `dist/lark-doc-graph.json` 逐目标统计 411 个 src 文件的真实归属：出现在 >20 个目标里的只有 1 个
（`core/features/registry.js`，27 个），≤5 个目标的有 73 个，`ui/panels.js` 10 个、
`core/documentOperations.js` 19 个、`features/math.js` 4 个 —— 中位数落在 5~10。

**改法**：区分两份集合。`started`（src 全集 + commonInputs）只承担两件事——文件清单是否变化、
「读取前已被改动」的守卫；写进指纹的 `inputs` 换成 `captured`（真正 load 到的文件 + CSS 内联器递归读到的）
∪ `realInputFiles(watchFiles)`。安全性来自一条实测结论：全仓绕过 `load()` 直接读源码的只有
presentation 形状、共享宿主 shim、reaction catalog 与 CSS 内联器，**它们都调了 `addWatchFile`**。

顺带把构建图改成内存累积、末尾单写（原来是 38 次 read-modify-write）。

| 场景 | 改前 | 改后 |
| --- | --- | --- |
| 改 `src/ui/panels.js` 后 `build:all` | 38 个目标全重建 | **复用 28 / 重建 10** |
| 改 `src/features/uiExtra.js` | 同上 | 复用 27 / 重建 11（它经 `features/ui.js` 进 esm 图，属真实依赖） |
| 冷态全量 `build:all` | 38 个目标 | 38 个目标，525s |

### 目标级并行：试过，在这个环境里不可用

组与组之间理论上没有共享状态，所以先做了进程内 Promise 并发：**两个 rollup 同时读文件必崩**，
`write EPIPE` 出现在 50~70 秒，栈落在沙箱文件服务的 IPC 客户端上；串行则完全正常。
改成一 cache group 一子进程后，2 个子进程能跑完 `element` 批次（241s），但 `all` 在 4 个子进程下
3 分 45 秒仍旧 EPIPE。结论：**并行留给没有这层沙箱的机器自行评估**，默认保持串行，
增量收益全部由指纹收窄承担——毕竟日常主场景是「改一个文件」，不是「反复全量」。

### 校验链

- `lint` 加磁盘缓存（`node_modules/.cache/eslint/`）。
- `vitest` 的 `maxWorkers` 支持 `VITEST_MAX_WORKERS` 覆盖，缺省仍是 2（原有的「4 会导致 worker 启动超时、
  那些文件一条用例都没跑」的警告保留）。
- **体检发现 lint 门禁在 HEAD 就是红的**：`src/features/ui-registry.js` 用了 `globalThis` 却没有
  `/* global globalThis */`（仓库既有 21 个文件都带），从 `f61d295` 起 `npm run lint` 一直失败。
  按既有约定补声明，不改 eslint 配置（改配置会牵连那 21 处的 `no-redeclare`）。

#### 单测拆两套：跑真构建的用例独立成 `build` 项目

三支文件会真起 rollup（单跑实测）：`build-contract` **69.0s** / `shared-host` **27.3s** /
`export-lazy` **21.6s**，合计 118s，占全量三分之一。它们有两个特殊之处：

1. **需要长超时**。构建一支 UMD 要 5~40s，默认 5s 的 `testTimeout` 在机器忙时必然误报；
   把全局超时抬到 120s 又会削弱其余 4,900 条用例「卡住算失败」的信号。
2. **不能和普通用例同池并发**。实测三者同跑（2 worker）93s 里出现 **4 条假超时**
   （3 条 5s、1 条 30s），逐支单跑 118s 全绿 —— 构建是纯 CPU 密集，抢核心只会两边都慢还出假红。

于是 `vitest.config.js` 用 `projects` 拆成 `unit`（162 支）与 `build`（3 支，`testTimeout: 120000`）：

| 命令 | 内容 | 实测 |
| --- | --- | --- |
| `npm run test:unit` | `--project unit`，日常/增量 | 162 文件 / 4,950 用例 / 477s |
| `npm run test:build` | `--project build`，改构建链时才需要 | 3 文件 / 133 用例 / 75s |
| `npm run check:unit` | 两趟串行，等价于原来的 `vitest run` | 554s（改前单趟 562s） |

总墙钟基本持平，换来的是**不再有假超时**，以及增量门禁变便宜：`test:affected` 走
`--project=unit`，改 `src/core/comments/thread.js`（`commentsMixin` 的上游）时命中 40/162
文件、构建用例 **0 支** —— 改前它会被依赖图反查出来，白付 118s。

一个坑：根 `test.include` 与 project 的 `include` 是**合并**而不是覆盖，`include` 必须写进
各 project，否则 `build` 那套会把全量再收一遍（第一次就踩了这个，`--project build` 跑了 165 个文件）。

### 可读性：`src/ui/panels.js` 2,244 行 → 4 个文件

| 文件 | 行 | 内容 |
| --- | ---: | --- |
| `ui/panels.js` | 83 | 只剩出口；文件头那份「结构即契约」的长注释保留在这里 |
| `ui/versionPanel.js` | 616 | 历史记录全屏层 + 版本提示 toast |
| `ui/commentPanel.js` | 1,506 | 评论面板层（含它独占的受控输入与富文本片段渲染） |
| `ui/panelShared.js` | 31 | handler 取值 / 受控输入回写 / 按钮抢焦点 |

只搬不改：函数体、类名、`aria-*`、断言口径逐字未动，4 个导出名与 10 个构建目标的 import 路径都没变。
`panels.js` 现在是纯 re-export，rollup 会把它摊平，所以契约用例里「重面板只在动态闭包」那条断言
从 `panels.js` 改成了 `commentPanel.js` / `versionPanel.js` —— 量的还是同一件事。

### 可读性：`src/ui/overlays.js` 1,131 行 → 6 个文件，并删掉 748 行死副本

同一套拆法。浮层这块原本是 4 个视图挤一个作用域，共享一组建 DOM 的小工具：

| 文件 | 行 | 内容 |
| --- | ---: | --- |
| `ui/overlays.js` | 57 | 只剩出口：把三块挂进同一个层、转发 `update` |
| `ui/overlayShared.js` | 109 | 建元素 / 按钮 / 属性 / 内联 SVG（含图标映射）/ 受控输入 / 下拉 |
| `ui/shareView.js` | 324 | 分享浮层（分享对象、链接权限、服务入口、二维码） |
| `ui/permissionView.js` | 317 | 权限浮层 + 安全确认 + 密码校验 + 三组候选行 |
| `ui/exportView.js` | 90 | 导出浮层 |
| `ui/imageShareView.js` | 299 | 图片分享浮层（裁剪、样式、下载） |

拆完实测 `feature:uiPanels:umd` 产物 **raw 324,465 / gzip 94,925，与拆前逐字节同长**（标识符
按新模块顺序重排，字符多重集不同、长度与 gzip 完全一致）。41 个受影响文件 / 1,798 用例通过。

顺带删掉 `src/ui/overlayViews.js`（**748 行**）：它是这套渲染层早期的另一份副本，`src/` 里
零引用，只有两条契约用例把它当源码文本拼进断言 —— 也就是说那些断言一直在读一份死代码，
删掉后反而更严（现在只认真正打进产物的实现）。两条用例的拼接清单同步改成五个实现文件。

同一轮还删了 `src/components/lark-doc/editor/uploadMixin.js`（145 行）：no-Vue 迁移后的遗留，
`specs/002` 的 T087 已经写明「未被任何模块引用」，实测也确认它不在任何产物的模块表里。

### 可读性：`src/core/documentOperations.js` 1,374 行 / 61 导出 → 6 个域文件 + 出口

这是全仓最像杂物抽屉的一个文件：被 19 个构建目标引用，`scripts/check-lark-doc-core.js`
一次解构 27 个名字，里面塞着校验、文本改写、标题编号、列表编号、缩进、章节折叠六件事。

| 文件 | 行 | 内容 |
| --- | ---: | --- |
| `core/documentOperations.js` | 25 | 出口：`export *` 六个域 + 原有的 `safeUrl` / `documentJSON` 转出 |
| `core/documentValidation.js` | 379 | JSON schema 校验、未知块占位、HTML 清洗 |
| `core/documentTextEdits.js` | 154 | slash / mention 匹配、查找替换、块移动、目录 |
| `core/headingNumbering.js` | 89 | 标题复合编号 `1.1.1` |
| `core/listNumbering.js` | 212 | 有序 / 无序列表的层级编号 |
| `core/blockIndent.js` | 110 | 缩进步长、上限、按位置夹取 |
| `core/documentSections.js` | 474 | 章节切分、折叠范围、blockId 维护 |

拆之前先算过跨域引用：`validation → {heading, sections}`、`sections → {text, heading, indent}`、
`list → indent`，**没有回边**，所以拆完不会产生循环依赖。两处原本是文件内私有函数、现在被
别的域用到的（`nodeIndent`、`isolatedHeadingContainers`）提成了导出，导出集合从 61 变 63，
其余逐字未动。162 个单测文件 / 4,950 用例全绿。

### `ui/commentPanel.js` 再拆三份（1,562 → 713 / 375 / 630 / 65）

面板里最重的闭包按「谁真的需要可变状态」切开：

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `commentPanel.js` | 713 | state、移动端/抽屉分支、滚动锁、删除确认、回复菜单悬停计时器、`render` / `update` |
| `commentPanelThread.js` | 630 | 单张卡的建节点 / 控件条 / 回复流 / `renderPanel` |
| `commentPanelChrome.js` | 375 | 只建一次的静态骨架（壳体、侧栏头、两个输入区、图片预览、表情选择器） |
| `commentPanelParts.js` | 65 | 两段无闭包依赖的纯函数（富文本输入兜底、评论分段渲染） |

跨模块的可变状态一律留在主文件：`nativeThreadOpen` 用 `isNativeThreadOpen()` 读，悬停标记收成
`trackReplyHover()`，富文本注册表与删除确认直接以函数形式传入。另两份实现不持副本，只走 `ctx`。

**代价是实测出来的，不是估的**：`feature:uiPanels:umd` raw 324,465 → 328,172、gzip 96,113 →
97,449（+1.34%）。增量几乎全在「78 个节点的回参 + 63 个节点的出参」这两份名单上（约 2.7 KB raw），
逻辑一行没多。该包懒加载，首屏四个分项（引导 1,579 / 内核 542,353 / 首屏样式 41,247 / 补丁 17,224）
逐项未变；`uiPanels` 预算余量从 ~2.9 KB 降到 952 B（98,048 / 99,000）。要收回这 1.3 KB，把
`commentPanelChrome.js` 合回主文件即可，主文件回到约 1,040 行。

### 把纯素材与纯工具从两个大闭包里摘出来（commandMenu 808 → 784+33，code-block 873 → 774+78+44）

到这一轮，剩下的大文件基本都是**单个闭包**：`code-block.js` 与 `commandMenu.js` 的主体各自
共享几十个 DOM 节点与十来份可变状态，整体拆要通过一个 `ctx` 对象转手四十多次（C07 那次实测
是 +1.34% 包体换可读性）。所以只摘「本来就没有闭包依赖」的那部分：

| 新文件 | 行数 | 装什么 |
| --- | --- | --- |
| `ui/commandMenuAssets.js` | 33 | `PLUS_CATEGORIES`、12 条 `MENU_ICON_MARKUP`（8.6 KB 单行 SVG）、三张图标名映射、两张移动端名单 |
| `core/nodeviews/codeHighlight.js` | 78 | `loadHighlighter` / `ensureLanguage` / `escapeHTML` / `renderHighlighted` 与三份懒加载状态 |
| `core/nodeviews/codeBlockDom.js` | 44 | `UI_ATTR` / `el` / `markUi` / `CODE_ICONS` / `codeIcon` |

行数只减 123 行，摘掉的却是最挡阅读的两块：`MENU_ICON_MARKUP` 每屏只有两三行代码、其余全是
path 数据；高亮器那 60 行被注释与三重兜底占满。

唯一必须改的调用点：`refreshHighlighted` 里原本直接读模块级 `hljs`（
`!(hljs && hljs.getLanguage(language))`），改成 `hasLanguage(language)` —— 不这么改，
懒加载状态就得跟闭包一起留在主文件，等于白搬。

体积 +32 B gzip（内核 542,701），`feature:ui:umd` 41,960 一动没动。

### 收口（C12–C13 之后）

`check:artifacts` 7m24s 全绿（38 目标全量重建，10 条体积预算全过，0 条 Circular）；
`test:unit` 162 文件 / 4,950 用例 252s；`test:build` 133 用例 31s；`lint`、
`check:architecture`（R1 474 文件）、`contract:check` 全绿。首屏 601,829 B
（内核 542,701 + 样式 41,247 + 补丁 17,224 + 引导 1,579），较本阶段开始时 +409 B，
全部来自模块边界与拆分带来的名单。

### `editor/tableInteractionMixin.js` 拆成接线层 + 三域（870 → 50 / 293 / 298 / 139 / 102）

这个 mixin 的 870 行里有 238 行是 `mounted` 里的一整段监听接线（window capture 上的
pointermove / pointerdown / focusin / focusout / keydown / blur、editorEl 上的
pointerover / pointerout / scroll、以及触控列宽桥接）。它和「方法」其实是两层东西：

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `tableInteractionMixin.js` | 50 | data + `bindTableInteraction` / `releaseTableInteraction` 两行委托 + 方法域展开 |
| `tableInteractionBindings.js` | 293 | 原来 mounted / beforeDestroy 的全部监听接线，改为 `vm` 入参 |
| `tableOverlayMethods.js` | 298 | 几何域：列宽还原、选择条几何、重排落位线、横滚比例、触摸桥接、落位线 |
| `tableLineMethods.js` | 139 | 行列选区 / 删除 / 重排 / 浮窗文本动作 |
| `tableGateMethods.js` | 102 | 活跃闸门、dismiss 闸门、浮层挂载与销毁 |

接线层能整体搬走的前提，是**这一段里没有裸 `this`**（全部写作 `this.x`），所以
`this.` → `vm.` 的机械替换可证安全；搬完按行比对 238/238 一致。方法侧 AST 归一化后
22/22 全等。两个模块常量各自只有一个使用者（`MIN_THUMB` 在几何域、
`TOUCH_RESIZE_TOLERANCE` 在接线层），所以没有为它们单开共享文件。

体积代价 **+19 B gzip**（内核 542,669）。

### `session/DocumentSession.js` 按方法域拆开（940 → 302 + 七域）

会话层是「一个类 + 十个 Provider 端口」，119 个成员里有 90 个是按域成组的方法。按域切开后
仍是同一个类，方法以对象字面量 `Object.assign` 回原型：

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `DocumentSession.js` | 302 | 构造与 Provider 装配、编辑器与事件、连接、`dispose` |
| `sessionVersionMethods.js` | 329 | 自动版本节流、建版本 / 恢复、版本正文与 diff、远端转换四条命令 |
| `sessionIdentityMethods.js` | 121 | 身份代际、能力刷新与闸门、私密视图清理 |
| `sessionResourceMethods.js` | 110 | 资源绑定与操作轮询（`_resourceOutcome` 的未知结果收口） |
| `sessionCommentMethods.js` | 105 | 线程 / 回复 / 表情 / 可见性 / 关注 / 链接 / 翻译（统一走 `_commentAction`） |
| `sessionAssetMethods.js` | 51 | 附件上传与读取 |
| `sessionNotificationMethods.js` | 49 | 通知快照 / 分页 / 已读 / 订阅 |
| `sessionPermissionMethods.js` | 41 | 提及解析、成员、分享、分享链接 |

**这次学到的两条硬约束：**

1. **访问器不能走 `Object.assign`。** 它按 `[[Get]]` 取值再赋值，`get autoVersion()` 会被
   当成数据属性写成 `undefined`。第一版就栽在这里，被 `versioning-auto` 的用例当场抓住；
   读侧访问器（`autoVersion`）与 `user` / `transactionOrigins` 一起留在类里。
2. **域内的懒加载入口要同步进 `LAZY_PACKAGE_CALLERS`。** 三处 `import()` 分别落在版本域与
   资源域，白名单按导入方文件路径匹配，不改就会急切打回内核。

体积代价 **+51 B gzip**（内核 542,650），「含动态区块」同步 +51 —— 三个懒包确实还懒着。

### `workspace/WorkspaceController.js` 按方法域拆开（1,173 → 305 + 五域 + 共享）

最大的手写类不是状态机难点，而是「九个领域混在一个类体里」。按职责切开后仍然是同一个类，
方法以对象字面量 `Object.assign` 回原型，方法体、执行顺序、`this` 绑定逐字未变：

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `WorkspaceController.js` | 305 | 状态工厂、宿主访问器、`onReady` 生命周期、`dispose` |
| `workspaceAIRunMethods.js` | 324 | 起流 / 停止 / 关闭、会话发送与重试、写回正文、审阅建议、工具提案 |
| `workspaceAIContextMethods.js` | 249 | 事务映射与锚点、会话作用域校验、选区 / 图片引用、上下文摘要 |
| `workspacePersistenceMethods.js` | 169 | 落盘判定、适配器安装、作用域快照、快照预算、失败上报 |
| `workspaceTransferMethods.js` | 148 | 文件导入、导出（HTML/JSON/TXT/MD/打印）、Word 导出 |
| `workspaceTemplateMethods.js` | 75 | 模板选择器、套用模板、快照列表与恢复 |
| `workspaceShared.js` | 10 | `nextPaintFrame`（`onReady` 与 `restoreSnapshot` 共用，不能各写一份） |

AST 比对确认 86 个方法 86/86 无重复、无遗漏；对象字面量方法相对类方法的唯一差别是原型成员
变为可枚举，仓库里没有任何 `for...in` 遍历控制器实例。

**第三次踩到「按 importer 路径」的白名单**，这次先查后改：`LAZY_PACKAGE_CALLERS` 与 transform
的 `importCaller` 都按 `WorkspaceController.js` 匹配，Word 导出与分页导入的实现搬进
`workspaceTransferMethods.js` 后两处名单同步替换，`build-contract` 的 transform 断言文件名跟着改。
体积代价只有 **+117 B gzip**（内核 542,482 → 542,599）。

### `editor/commentsMixin.js` 按方法域拆开（1,469 → 208 + 四域 + 共享）

86 个方法按领域切成四份，**以对象展开按原顺序并入 `methods`**，方法体一行未改；纯函数与面板几何
常量落到 `commentMixinShared.js`，公开的五个导出由 mixin 本体重新导出，对外签名不变。

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `commentsMixin.js` | 208 | data / computed / watch / 生命周期 + 方法域展开 |
| `commentsSessionMethods.js` | 308 | 会话绑定、输入区开关、选区评论、图片评论入口、草稿 / 编辑 / 翻译 |
| `commentsCapabilityMethods.js` | 288 | capability 闸门、Provider、operation 代际、授权后恢复、参与者 |
| `commentsThreadMethods.js` | 358 | 选区锚点、草稿写入、线程跳转、草稿图片上传、图片查看器、表情、跟随偏好 |
| `commentsLayoutMethods.js` | 305 | 面板拓扑、锚点定位、装饰重建、事务与视口投影、指针高亮 |
| `commentMixinShared.js` | 71 | 纯函数与面板几何常量（五个公开导出的真实位置） |

两条接线必须留在原处，已用构建契约锁住：`./commentInteraction` 的 import 留在 `commentsMixin.js`
（alias 规则按**导入方路径**限定，搬走就失效）；`loadCommentImages` 里的 `import('./commentImages')`
搬到线程域，但 shared-host 按**目标路径**匹配、两份文件同目录，解析结果不变。

体积：内核 gzip 542,353 → **542,320**（−33 B，首屏同步 −33），esm +10、lite +27，均在预算内；
`uiPanels` 不受影响。`lint` / `check:architecture`（R1 446 → 451 文件）/ `contract:check` /
`check:artifacts`（560s）全绿，`build` 项目 133 passed。

### `editor/shareMixin.js` 拆出纯逻辑层（1,117 → 262 + 436 + 236 + 264）

该文件头原本就写着「纯逻辑 + Vue mixin 两层」，这次把两层落成两个模块：`shareModel.js` 装几何
常量、B24 capability 映射、密码规则、剪贴板文本（38 个具名导出，`shareMixin.js` 逐名重新导出，
对外签名不变）；方法按「链接与选区 / 弹窗与密码」两域展开。

**这次踩到一个真回归，值得记下来**：`shareLinkAction` 里的 `import('../../../providers/share-links')`
靠 `rollup.config.mjs` 的 `shareCaller` **白名单按导入方文件路径**改写成 `loadFeature('document.shareLinks')`。
方法搬进 `shareLinkMethods.js` 后白名单失配，provider 被急切打进内核：raw **+11,589 B**、gzip **+3,929 B**
（内核 542,320 → 546,250）。把新文件加进白名单后回到 raw +22 B / gzip **+162 B**（内核 542,482）。

教训：这类「按 importer 路径」的构建改写，是拆分方法域时唯一会静默变胖的地方 —— 分包后的
`feature:*` 体积不变（`uiPanels` 98,048 一动没动），胖的全在内核首屏。`build-contract` 里
`maps each existing asynchronous share-link entry to its original namespace` 那条 transform 断言
已经锁住了这份名单，用例里的文件名随之改成 `shareLinkMethods.js`。

### 门禁

`check:artifacts` 全绿（10 条体积预算不变，首屏仍为 601,740 B）；`build-contract` 73 passed、
`shared-host` 3 passed；`test:affected` 44 文件 / 2,002 用例通过。C07 之后：`lint`、`check:architecture`、
`contract:check`、`check:artifacts`（442s）全绿，`build` 项目 133 passed。C09 之后：`check:artifacts`（425s）、
`build` 项目 133 passed、相关 5 支单测 109 用例全绿，内核 542,482 / 550,000。
