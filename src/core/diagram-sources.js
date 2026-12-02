/** Shared by the picker and compatibility recovery for previously saved templates. */
export const DIAGRAM_SOURCES = {
  flowchart: 'graph TD;\n  A[开始] --> B{条件判断};\n  B -->|是| C[流程一];\n  B -->|否| D[流程二];\n  C --> E[结束];\n  D --> E;',
  sequence: 'sequenceDiagram\n  participant U as 用户\n  participant S as 服务端\n  U->>S: 发起请求\n  S-->>U: 返回响应',
  gantt: 'gantt\n  title 项目计划\n  section 阶段一\n  需求评审 :a1, 2026-01-01, 3d\n  开发实现 :a2, after a1, 5d\n  section 阶段二\n  测试验收 :a3, after a2, 4d',
  pie: 'pie title 数据占比\n  "类别 A" : 40\n  "类别 B" : 35\n  "类别 C" : 25',
  state: 'stateDiagram-v2\n  [*] --> 空闲\n  空闲 --> 运行中: 启动\n  运行中 --> 已暂停: 暂停\n  已暂停 --> 运行中: 恢复\n  运行中 --> [*]: 停止',
  class: 'classDiagram\n  class 动物 {\n    +String 名称\n    +吃()\n  }\n  class 狗\n  动物 <|-- 狗',
}

const FLATTENED_FLOWCHART_TEMPLATE = new RegExp([
  /^(graph TD)/.source,
  /(A\[[^\]\r\n;]+\] --> B\{[^}\r\n;]+\})/.source,
  /(B -->\|[^|\r\n;]+\| C\[[^\]\r\n;]+\])/.source,
  /(B -->\|[^|\r\n;]+\| D\[[^\]\r\n;]+\])/.source,
  /(C --> E\[[^\]\r\n;]+\])/.source,
  /(D --> E)$/.source,
].join('[ \\t]+'))

export function restoreFlattenedDiagramSource(source) {
  const text = source.trim()
  if (FLATTENED_FLOWCHART_TEMPLATE.test(text)) {
    return text.replace(FLATTENED_FLOWCHART_TEMPLATE, '$1\n  $2\n  $3\n  $4\n  $5\n  $6')
  }
  // Guessing line breaks in arbitrary Mermaid can silently change the diagram.
  return Object.values(DIAGRAM_SOURCES).find(template =>
    text === template.replace(/\n/g, '') || text === template.replace(/\n[ \t]*/g, ' ')) || source
}
