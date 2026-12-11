/** Shared by the picker and compatibility recovery for previously saved templates. */
export const DIAGRAM_SOURCES = {
  flowchart: 'graph TD;\n  A[开始] --> B{条件判断};\n  B -->|是| C[流程一];\n  B -->|否| D[流程二];\n  C --> E[结束];\n  D --> E;',
  sequence: 'sequenceDiagram\n  participant U as 用户\n  participant S as 服务端\n  U->>S: 发起请求\n  S-->>U: 返回响应',
  gantt: 'gantt\n  title 项目计划\n  section 阶段一\n  需求评审 :a1, 2026-01-01, 3d\n  开发实现 :a2, after a1, 5d\n  section 阶段二\n  测试验收 :a3, after a2, 4d',
  pie: 'pie title 数据占比\n  "类别 A" : 40\n  "类别 B" : 35\n  "类别 C" : 25',
  state: 'stateDiagram-v2\n  [*] --> 空闲\n  空闲 --> 运行中: 启动\n  运行中 --> 已暂停: 暂停\n  已暂停 --> 运行中: 恢复\n  运行中 --> [*]: 停止',
  class: 'classDiagram\n  class 动物 {\n    +String 名称\n    +吃()\n  }\n  class 狗\n  动物 <|-- 狗',
}

/**
 * 图表源码「塌陷」还原：把被压成一行的 mermaid 源码按语法重新分句。
 *
 * 为什么需要：图表源码的权威副本是 codeBlock 的文本节点。宿主若让内容过一次
 * HTML（innerText / 后端空白清洗 / minify），`\n` 会被压成单个空格，源码变单行。
 * stateDiagram / classDiagram 严格依赖换行，单行必报 Parse error；flowchart /
 * sequence / gantt / pie 单行本身可解析，不做拆分。
 *
 * 原则：只按语法重新分句，不猜内容。识别不出结构就返回原文，由渲染层原样
 * 报错 —— 绝不静默改写用户图表语义。
 */

const DIAGRAM_HEADER = /^(stateDiagram-v2|stateDiagram|classDiagram-v2|classDiagram|sequenceDiagram|flowchart[ \t]+[A-Za-z]+|graph[ \t]+[A-Za-z]+)\b/i
const ARROW = /-->|---|==>|-\.->|-->>|->>|->/g

const FLATTENED_FLOWCHART_TEMPLATE = new RegExp([
  /^(graph TD)/.source,
  /(A\[[^\]\r\n;]+\] --> B\{[^}\r\n;]+\})/.source,
  /(B -->\|[^|\r\n;]+\| C\[[^\]\r\n;]+\])/.source,
  /(B -->\|[^|\r\n;]+\| D\[[^\]\r\n;]+\])/.source,
  /(C --> E\[[^\]\r\n;]+\])/.source,
  /(D --> E)$/.source,
].join('[ \\t]+'))

/** 单行 / 半塌陷判定：某一行里堆了两条以上箭头，说明换行被压没了。 */
function looksFlattened(text) {
  return text.split(/\r?\n/).some((line) => {
    const arrows = (line.match(/-->|-->>|->>/g) || []).length
    return arrows >= 2
  })
}

/** 从箭头位置回退到它前一个 token 的起点。 */
function tokenStartBefore(body, index) {
  let i = index
  while (i > 0 && /\s/.test(body[i - 1])) i -= 1
  while (i > 0 && !/\s/.test(body[i - 1])) i -= 1
  return i
}

function sliceAt(body, starts) {
  const out = []
  if (starts[0] > 0) {
    const prefix = body.slice(0, starts[0]).trim()
    if (prefix) out.push(prefix)
  }
  for (let i = 0; i < starts.length; i += 1) {
    const end = i + 1 < starts.length ? starts[i + 1] : body.length
    const piece = body.slice(starts[i], end).trim()
    if (piece) out.push(piece)
  }
  return out
}

/** 在每条箭头语句的起点切开：`A --> B  B --> C: 标签` → 两条语句。 */
function splitByArrows(body) {
  const re = new RegExp(ARROW.source, 'g')
  const starts = []
  let m
  while ((m = re.exec(body))) {
    const at = tokenStartBefore(body, m.index)
    if (at >= m.index) continue
    if (starts.length && at <= starts[starts.length - 1]) continue
    starts.push(at)
  }
  return starts.length ? sliceAt(body, starts) : null
}

function expandState(body) {
  // 复合状态 / note / direction 会打乱块结构，不自动还原。
  if (/[{}]/.test(body) || /(?:^|\s)(?:note|direction|state)[ \t]/i.test(body)) return null
  return splitByArrows(body)
}

const CLASS_PART = [
  'class[ \t]+([\\w\\u4e00-\\u9fa5]+)[ \t]*\\{',                 // class 名 {
  '\\}',                                                        // }
  '\\bclass[ \t]+([\\w\\u4e00-\\u9fa5]+)',                      // class 名（中文没有 \b 边界）
  '([+\\-#~][^\\s{}]+(?:[ \t]+(?![+\\-#~])[^\\s{}]+)*)',        // 成员：+String 名称 / +吃()
  '([\\w\\u4e00-\\u9fa5]+[ \t]*(?:<\\|--|--\\|>|<\\|\\.\\.|\\.\\.\\|>|\\*--|--\\*|o--|--o|\\.\\.>|<\\.\\.|-->|--|\\.\\.)[ \t]*[\\w\\u4e00-\\u9fa5]+)',
].join('|')

function expandClass(body) {
  const lines = []
  let m
  const re = new RegExp(CLASS_PART, 'g')
  while ((m = re.exec(body))) {
    if (m[1]) lines.push({ depth: 0, text: 'class ' + m[1] + ' {' })
    else if (m[0] === '}') lines.push({ depth: 0, text: '}' })
    else if (m[2]) lines.push({ depth: 0, text: 'class ' + m[2] })
    else if (m[3]) lines.push({ depth: 1, text: m[3] })
    else if (m[4]) lines.push({ depth: 0, text: m[4] })
  }
  if (!lines.length) return null
  return lines.map((line) => '  '.repeat(line.depth) + line.text)
}

/**
 * 把塌陷源码还原成多行；返回原文表示「无可还原」。
 * 已经是多行且不像半塌陷的内容一律原样返回 —— 用户自己的排版优先。
 */
export function restoreFlattenedDiagramSource(source) {
  const original = String(source == null ? '' : source)
  const text = original.trim()
  if (!text) return original
  if (text.split(/\r?\n/).length > 1 && !looksFlattened(text)) return original

  // 换行被整段删光（连行首缩进一起消失）时语法上已无法判界，只有与内置模板
  // 逐字相同才能确定原样 —— 这比猜可靠，也不会误伤用户改过的内容。
  const template = Object.values(DIAGRAM_SOURCES).find((item) =>
    text === item.replace(/\n/g, '') || text === item.replace(/\n[ \t]*/g, ' '))
  if (template) return template

  // 旧流程图模板的固定结构（节点文字可改，结构不变）。
  if (FLATTENED_FLOWCHART_TEMPLATE.test(text)) {
    return text.replace(FLATTENED_FLOWCHART_TEMPLATE, '$1\n  $2\n  $3\n  $4\n  $5\n  $6')
  }

  // 只有 stateDiagram / classDiagram 单行必崩，按语法重新分句；其余交给 Mermaid。
  const head = text.match(DIAGRAM_HEADER)
  if (!head) return original
  const header = head[0]
  const kind = header.split(/[ \t]+/)[0].toLowerCase()
  if (kind !== 'statediagram-v2' && kind !== 'statediagram'
    && kind !== 'classdiagram-v2' && kind !== 'classdiagram') return original

  const body = text.slice(header.length).replace(/^[;,][ \t]*/, '').trim()
  if (!body) return original
  const lines = /^state/.test(kind) ? expandState(body) : expandClass(body)
  if (!lines || lines.length < 2) return original
  return [header].concat(lines.map((line) => '  ' + line)).join('\n')
}
