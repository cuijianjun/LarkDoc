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

const FLATTENED_FLOWCHART_TEMPLATE = new RegExp([
  /^(graph TD)/.source,
  /(A\[[^\]\r\n;]+\] --> B\{[^}\r\n;]+\})/.source,
  /(B -->\|[^|\r\n;]+\| C\[[^\]\r\n;]+\])/.source,
  /(B -->\|[^|\r\n;]+\| D\[[^\]\r\n;]+\])/.source,
  /(C --> E\[[^\]\r\n;]+\])/.source,
  /(D --> E)$/.source,
].join('[ \\t]+'))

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

function expandState(body) {
  // 复合状态 / note / direction 会打乱块结构，不自动还原。
  if (/[{}]/.test(body) || /(?:^|\s)(?:note|direction|state)[ \t]/i.test(body)) return null
  const edge = /(^|\s+)(\[\*\]|[\w\u4e00-\u9fff-]+)[ \t]*-->[ \t]*(\[\*\]|[\w\u4e00-\u9fff-]+)/g
  const starts = []
  let end = 0
  let target
  let match
  while ((match = edge.exec(body))) {
    const start = match.index + match[1].length
    const suffix = body.slice(end, start).trim()
    // Split chained edges with their own label or an unlabelled terminal edge.
    if (suffix.startsWith(':')) {
      const next = body.slice(edge.lastIndex)
      const terminal = match[3] === '[*]' && !next.trim()
      if (match[2] !== target || (!terminal && !/^[ \t]*:/.test(next))) continue
    }
    if (suffix && !suffix.startsWith(':')) return null
    starts.push(start)
    target = match[3]
    end = edge.lastIndex
  }
  const tail = body.slice(end).trim()
  return starts.length && (!tail || tail.startsWith(':')) ? sliceAt(body, starts) : null
}

const CLASS_ID = '[\\w\\u4e00-\\u9fff]+'
const CARDINALITY = '"[^"\\r\\n]*"'
const CLASS_ARROW = '(?:<\\|--|--\\|>|<\\|\\.\\.|\\.\\.\\|>|\\*--|--\\*|o--|--o|\\.\\.>|<\\.\\.|-->|<--|--|\\.\\.)'
const CLASS_PART = [
  'class[ \t]+([\\w\\u4e00-\\u9fa5]+)[ \t]*\\{',                 // class 名 {
  '\\}',                                                        // }
  '\\bclass[ \t]+([\\w\\u4e00-\\u9fa5]+)',                      // class 名（中文没有 \b 边界）
  '([+\\-#~][^\\s{}]+(?:[ \t]+(?![+\\-#~])[^\\s{}]+)*)',        // 成员：+String 名称 / +吃()
  `((${CLASS_ID})[ \t]*(?:${CARDINALITY}[ \t]*)?${CLASS_ARROW}[ \t]*(?:${CARDINALITY}[ \t]*)?(${CLASS_ID}))`,
].join('|')

function expandClass(body) {
  const lines = []
  let end = 0
  let relationTarget = null
  let inClass = false
  const declared = new Set()
  function finishStatement(index) {
    const remaining = body.slice(end, index).trimEnd()
    if (!remaining.trim()) return true
    // Only a relation may have a suffix. Unknown statements must never be dropped on writeback.
    if (!relationTarget || !/^\s*:/.test(remaining) || /[\r\n;]|%%|\s(?:click|link|callback|note|namespace|style|classDef|cssClass|direction)\s/.test(remaining)) return false
    lines[lines.length - 1] += remaining
    return true
  }
  let m
  const re = new RegExp(CLASS_PART, 'g')
  while ((m = re.exec(body))) {
    if (relationTarget && /^\s*:/.test(body.slice(end, m.index))) {
      if (!m[4]) return null
      // Require a known source and a new label to split an arrow inside a label.
      if ((m[5] !== relationTarget && !declared.has(m[5])) || !/^[ \t]*:/.test(body.slice(re.lastIndex))) continue
    }
    if (!finishStatement(m.index)) return null
    const closesClass = m[0] === '}'
    if (inClass !== Boolean(m[3] || closesClass)) return null
    lines.push((m[3] ? '  ' : '') + m[0])
    if (m[1] || closesClass) inClass = !inClass
    if (m[1] || m[2]) declared.add(m[1] || m[2])
    relationTarget = m[6] || null
    end = re.lastIndex
  }
  return !inClass && finishStatement(body.length) ? lines : null
}

/**
 * 把塌陷源码还原成多行；返回原文表示「无可还原」。
 * 已经是多行且不像半塌陷的内容一律原样返回 —— 用户自己的排版优先。
 */
export function restoreFlattenedDiagramSource(source) {
  const original = String(source == null ? '' : source)
  const text = original.trim()
  if (!text) return original
  const sourceLines = text.split(/\r?\n/)
  // A labeled transition can legitimately contain more arrows. For a two-line state
  // diagram, require an unlabeled initial edge directly followed by its next edge.
  const collapsedStateBody = sourceLines.length === 2 && /^stateDiagram(?:-v2)?$/i.test(sourceLines[0].trim())
    && /^\[\*\][ \t]*-->[ \t]*([^\s:]+)[ \t]+\1[ \t]*-->/.test(sourceLines[1].trim())
  if (sourceLines.length > 1 && !collapsedStateBody) return original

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
  if (!lines?.length) return original
  return [header].concat(lines.map((line) => '  ' + line)).join('\n')
}
