import { describe, expect, it } from 'vitest'
import { DIAGRAM_SOURCES, restoreFlattenedDiagramSource } from '../../src/core/diagram-sources'

// 宿主 HTML 化 / 后端空白清洗后的形态：换行连同行首缩进一起压成单个空格。
const flatten = (source) => source.replace(/\n[ \t]*/g, ' ').trim()

describe('restoreFlattenedDiagramSource', () => {
  it('正常多行源码原样返回（用户排版优先）', () => {
    Object.values(DIAGRAM_SOURCES).forEach((source) => {
      expect(restoreFlattenedDiagramSource(source)).toBe(source)
    })
  })

  it('用户改过字的多行源码也不动', () => {
    const edited = DIAGRAM_SOURCES.state.replace('空闲', '空123闲')
    expect(restoreFlattenedDiagramSource(edited)).toBe(edited)
  })

  it('stateDiagram 塌陷成单行后能还原', () => {
    const flat = flatten(DIAGRAM_SOURCES.state)
    const out = restoreFlattenedDiagramSource(flat)
    expect(out).not.toBe(flat)
    expect(out.split('\n')[0]).toBe('stateDiagram-v2')
    expect(out).toContain('\n  空闲 --> 运行中: 启动')
    expect(out).toContain('\n  运行中 --> [*]: 停止')
  })

  it('stateDiagram 塌陷 + 改字仍能还原（内网的真实场景）', () => {
    const flat = flatten(DIAGRAM_SOURCES.state)
      .replace('空闲 --> 运行中: 启动', '空123闲 --> 运行中: 启动')
    const out = restoreFlattenedDiagramSource(flat)
    expect(out).toContain('\n  空123闲 --> 运行中: 启动')
    expect(out.split('\n').length).toBe(6)
  })

  it('classDiagram 塌陷后能还原块与成员缩进', () => {
    const flat = flatten(DIAGRAM_SOURCES.class)
    const out = restoreFlattenedDiagramSource(flat)
    expect(out.split('\n')).toEqual([
      'classDiagram',
      '  class 动物 {',
      '    +String 名称',
      '    +吃()',
      '  }',
      '  class 狗',
      '  动物 <|-- 狗',
    ])
  })

  it('类图恢复保留关系标签和多重性，未知语句原样保留', () => {
    const flat = 'classDiagram class A { +start() } class B A "1" --> "*" B : owns B --> C : uses'
    const restored = restoreFlattenedDiagramSource(flat)
    expect(restored).toContain('\n  A "1" --> "*" B : owns\n  B --> C : uses')
    expect(restored.replace(/\s+/g, '')).toBe(flat.replace(/\s+/g, ''))
    const unknown = 'classDiagram class A { +start() } click A href "/details"'
    expect(restoreFlattenedDiagramSource(unknown)).toBe(unknown)
  })

  it.each([
    'classDiagram\n  Animal --> Dog : call A --> B',
    'classDiagram\n  A --> B : [tag] Foo..Bar',
    'stateDiagram-v2\n  A --> B : A --> B label',
  ])('保留有效多行图表的关系标签 %s', (source) => {
    expect(restoreFlattenedDiagramSource(source)).toBe(source)
  })

  it('还原单行类图时保留标签里的箭头文字', () => {
    const flat = 'classDiagram Animal --> Dog : call A --> B'
    expect(restoreFlattenedDiagramSource(flat)).toBe('classDiagram\n  Animal --> Dog : call A --> B')
  })

  it('flowchart 塌陷后按分号分行', () => {
    const flat = flatten(DIAGRAM_SOURCES.flowchart)
    const out = restoreFlattenedDiagramSource(flat)
    expect(out.split('\n')[0]).toBe('graph TD;')
    expect(out.split('\n').length).toBe(6)
  })

  it('sequenceDiagram 塌陷后按参与者和消息分行', () => {
    const flat = flatten(DIAGRAM_SOURCES.sequence)
    const out = restoreFlattenedDiagramSource(flat)
    expect(out).toContain('\n  participant U as 用户')
    expect(out).toContain('\n  U->>S: 发起请求')
    expect(out).toContain('\n  S-->>U: 返回响应')
  })

  it('头部一行 + 其余塌成一行的半塌陷也能修', () => {
    const halfFlattened = 'stateDiagram-v2\n  [*] --> 空闲 空闲 --> 运行中: 启动 运行中 --> 已暂停: 暂停'
    const out = restoreFlattenedDiagramSource(halfFlattened)
    expect(out.split('\n').length).toBe(4)
  })

  it('半塌陷状态图只拆链式转移，保留标签里的箭头', () => {
    const source = 'stateDiagram-v2\n  [*] --> A A --> B : A --> B label'
    expect(restoreFlattenedDiagramSource(source)).toBe('stateDiagram-v2\n  [*] --> A\n  A --> B : A --> B label')
  })

  it('单行状态图的无标签结束边保持独立', () => {
    const source = 'stateDiagram-v2 [*] --> A A --> B: Go B --> [*]'
    expect(restoreFlattenedDiagramSource(source)).toBe('stateDiagram-v2\n  [*] --> A\n  A --> B: Go\n  B --> [*]')
  })

  it('识别不出结构时返回原文，不静默改写语义', () => {
    const weird = 'stateDiagram-v2 note right of A: 说明'
    expect(restoreFlattenedDiagramSource(weird)).toBe(weird)

    const noHeader = 'A --> B  A --> C'
    expect(restoreFlattenedDiagramSource(noHeader)).toBe(noHeader)
  })

  it('gantt / pie 塌陷且未改动时按模板还原（单行本身也能渲染）', () => {
    expect(restoreFlattenedDiagramSource(flatten(DIAGRAM_SOURCES.gantt))).toBe(DIAGRAM_SOURCES.gantt)
    expect(restoreFlattenedDiagramSource(flatten(DIAGRAM_SOURCES.pie))).toBe(DIAGRAM_SOURCES.pie)
  })

  it.each([
    ['flowchart', '开始', '流程验证'],
    ['sequence', '发起请求', '提交订单'],
    ['gantt', '项目计划', '项目 A'],
    ['gantt', '3d', '12d'],
    ['pie', '40', '40.5'],
    ['sequence', '发起请求', '提交 订单'],
    ['pie', '数据占比', '新占比'],
    ['state', '启动', '启动验证'],
    ['class', '名称', '新名称'],
  ])('恢复改过文字的 %s 模板，保留编辑结果', (kind, from, to) => {
    const edited = DIAGRAM_SOURCES[kind].replace(from, to)
    for (const compact of [flatten(edited), edited.replace(/\n/g, ''), edited.replace(/\n/g, '\\n')]) {
      expect(restoreFlattenedDiagramSource(compact)).toBe(edited)
    }
  })

  it('不猜测自定义单行标题和标签内的换行', () => {
    for (const source of ['pie title C:\\new', 'graph TD;\\n  A["C:\\new"] --> B', 'gantt title 自定义 section 注意事项', 'sequenceDiagram Alice->>Bob: hi', 'graph TD; A[hello\\nworld] --> B;']) {
      expect(restoreFlattenedDiagramSource(source)).toBe(source)
    }
  })
})
