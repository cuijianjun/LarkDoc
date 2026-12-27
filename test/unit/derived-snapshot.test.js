/**
 * P7-03 派生快照：`outline` / `blockCount` / `fingerprint` 的序列化与校验。
 *
 * 这三条不变量是全部用例的主张：
 *   1. 快照**只由文档结构算出**，不需要编辑器 state、不需要装饰集 —— 因此可以在
 *      `setContent`（2,000 块可达数十秒）之前就把大纲挂上；
 *   2. 快照**必须能判伪**：`blockCount` / `fingerprint` 对不上就整份作废，绝不用
 *      半信半疑的旧登记去渲染目录（错的大纲比空的大纲更糟）；
 *   3. 校验**绝不抛错**：持久化层读到的任何垃圾都只能让它返回 `null`，让调用方
 *      退回实测。落库记录里多一个坏字段不该让整篇文档打不开。
 */
import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import { createLarkDocExtensions } from '../../src/components/lark-doc/extensions'
import { aggregateHeadingContainers, collectOutline, validateDocument } from '../../src/core/documentOperations'
import {
  DERIVED_SNAPSHOT_VERSION,
  createDerivedSnapshot,
  documentMetrics,
  isValidDerivedSnapshot,
  validateDerivedSnapshot,
} from '../../src/core/derive/snapshot'

const schema = getSchema(createLarkDocExtensions())
const nodeFromJSON = (content) => schema.nodeFromJSON({ type: 'doc', content })

const sampleDoc = () => nodeFromJSON([
  { type: 'heading', attrs: { level: 1, blockId: 'blk-a' }, content: [{ type: 'text', text: '总则' }] },
  { type: 'paragraph', attrs: { blockId: 'blk-b' }, content: [{ type: 'text', text: '正文一' }] },
  { type: 'heading', attrs: { level: 2, blockId: 'blk-c' }, content: [{ type: 'text', text: '细则' }] },
  { type: 'paragraph', attrs: { blockId: 'blk-d' }, content: [{ type: 'text', text: '正文二' }] },
])

// 落库往返：真正的快照一定先过一遍 JSON.stringify（localStorage / IndexedDB 都这样）。
const persisted = (value) => JSON.parse(JSON.stringify(value))
// 一个合法的空文档快照：被判伪的用例只需要改坏其中一个字段。
const baseline = () => persisted(createDerivedSnapshot(sampleDoc()))

describe('P7-03 derived snapshot: creation', () => {
  it('persists visible heading numbers and rejects stale numbering snapshots', () => {
    const doc = nodeFromJSON([
      { type: 'heading', attrs: { level: 1, numbering: true, blockId: 'first' }, content: [{ type: 'text', text: '你好' }] },
      { type: 'heading', attrs: { level: 1, numbering: true, blockId: 'second' }, content: [{ type: 'text', text: '我也好' }] },
    ])
    const snapshot = persisted(createDerivedSnapshot(doc))
    expect(snapshot.outline.map(item => item.text)).toEqual(['1. 你好', '2. 我也好'])
    const changed = doc.toJSON()
    changed.content[0].attrs.numberingStart = 5
    expect(validateDerivedSnapshot(snapshot, changed)).toBeNull()
    changed.content[0].attrs.numberingStart = null
    changed.content[0].attrs.numbering = false
    expect(validateDerivedSnapshot(snapshot, changed)).toBeNull()
    expect(validateDerivedSnapshot({ ...snapshot, v: 1 }, doc.toJSON())).toBeNull()
    expect(validateDerivedSnapshot({ ...snapshot, v: 2 }, doc.toJSON())).toBeNull()
    const newLevel = doc.toJSON()
    newLevel.content[0].attrs.numberingLevel = 1
    expect(validateDerivedSnapshot(snapshot, newLevel)).toBeNull()
    const standalone = doc.toJSON()
    standalone.content[0].attrs.numberingStandalone = true
    expect(validateDerivedSnapshot(snapshot, standalone)).toBeNull()
  })
  it.each([['mention', 'name', '小明', '小红'], ['emoji', 'name', 'smile', 'check'], ['inlineMath', 'latex', 'x', 'y']])('invalidates %s heading text when its inline attributes change', (type, key, before, after) => {
    const doc = nodeFromJSON([{ type: 'heading', attrs: { level: 1 }, content: [{ type, attrs: { [key]: before } }] }])
    const snapshot = createDerivedSnapshot(doc), changed = doc.toJSON()
    changed.content[0].content[0].attrs[key] = after
    expect(validateDerivedSnapshot(snapshot, changed)).toBeNull()
  })
  it('captures the outline from the document structure alone, without editor state or decorations', () => {
    const doc = sampleDoc()
    const snapshot = createDerivedSnapshot(doc)

    expect(snapshot.v).toBe(DERIVED_SNAPSHOT_VERSION)
    expect(snapshot.blockCount).toBe(4)
    expect(snapshot.outline).toEqual([
      { pos: 0, level: 1, text: '总则', blockId: 'blk-a' },
      { pos: collectOutline(doc)[1].pos, level: 2, text: '细则', blockId: 'blk-c' },
    ])
    // 与实时计算逐项相同：早期水合出来的目录与 setContent 之后重算的结果一致。
    expect(snapshot.outline.map((item) => item.pos)).toEqual(collectOutline(doc).map((item) => item.pos))
  })

  it('returns null for a missing document instead of an empty snapshot', () => {
    expect(createDerivedSnapshot(null)).toBeNull()
    expect(createDerivedSnapshot(undefined)).toBeNull()
  })

  it('records a null blockId when the document has not been back-filled yet', () => {
    const doc = nodeFromJSON([
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '无 id 标题' }] },
    ])
    expect(createDerivedSnapshot(doc).outline).toEqual([{ pos: 0, level: 2, text: '无 id 标题', blockId: null }])
  })

  it('counts blocks the same way the persisted JSON does', () => {
    const doc = sampleDoc()
    expect(documentMetrics(doc.toJSON()).blockCount).toBe(createDerivedSnapshot(doc).blockCount)
    // 结构不合法时没有「块数」可言，返回 null（原先由 `documentBlockCount` 包装成 -1，已删）
    expect(documentMetrics(null)).toBeNull()
    expect(documentMetrics({ type: 'doc' })).toBeNull()
  })
})

describe('P7-03 derived snapshot: fingerprint', () => {
  it('is stable for structurally identical JSON and differs once body text changes', () => {
    const before = documentMetrics(sampleDoc().toJSON()).fingerprint
    const same = documentMetrics(sampleDoc().toJSON()).fingerprint
    expect(same).toBe(before)

    const edited = nodeFromJSON([
      { type: 'heading', attrs: { level: 1, blockId: 'blk-a' }, content: [{ type: 'text', text: '总则' }] },
      { type: 'paragraph', attrs: { blockId: 'blk-b' }, content: [{ type: 'text', text: '正文一改' }] },
      { type: 'heading', attrs: { level: 2, blockId: 'blk-c' }, content: [{ type: 'text', text: '细则' }] },
      { type: 'paragraph', attrs: { blockId: 'blk-d' }, content: [{ type: 'text', text: '正文二' }] },
    ])
    expect(documentMetrics(edited.toJSON()).fingerprint).not.toBe(before)
  })

  it('agrees between the editor node and the persisted JSON when blocks are empty', () => {
    // 空段落是常态（新块、列表项首行还没填字），而 `Node.toJSON()` 在
    // `content.size === 0` 时**不写** `content` 字段。若按「有没有 content」区分
    // 叶子，保存侧（PM 节点）记 2、校验侧（JSON）记 1，指纹与尺寸必然不等，
    // 含空段落的文档会 100% 判伪 —— P7-03 的早期水合等于没做。
    const doc = nodeFromJSON([
      { type: 'heading', attrs: { level: 1, blockId: 'blk-a' }, content: [{ type: 'text', text: '总则' }] },
      { type: 'paragraph', attrs: { blockId: 'blk-empty' } },
      { type: 'paragraph', attrs: { blockId: 'blk-b' }, content: [{ type: 'text', text: '正文一' }] },
    ])
    expect(documentMetrics(doc.toJSON())).toEqual(documentMetrics(doc))
    expect(documentMetrics(doc.toJSON()).fingerprint).toBe(documentMetrics(doc).fingerprint)
  })

  it('is order sensitive: two blocks swapping places is a different document', () => {
    const swapped = nodeFromJSON([
      { type: 'paragraph', attrs: { blockId: 'blk-d' }, content: [{ type: 'text', text: '正文二' }] },
      { type: 'paragraph', attrs: { blockId: 'blk-b' }, content: [{ type: 'text', text: '正文一' }] },
    ])
    const ordered = nodeFromJSON([
      { type: 'paragraph', attrs: { blockId: 'blk-b' }, content: [{ type: 'text', text: '正文一' }] },
      { type: 'paragraph', attrs: { blockId: 'blk-d' }, content: [{ type: 'text', text: '正文二' }] },
    ])
    expect(documentMetrics(swapped.toJSON()).fingerprint).not.toBe(documentMetrics(ordered.toJSON()).fingerprint)
  })

  it('returns null rather than a made-up number for malformed input', () => {
    expect(documentMetrics(null)).toBeNull()
    expect(documentMetrics({ type: 'doc' })).toBeNull()
    expect(documentMetrics({ type: 'doc', content: [{ text: '缺 type' }] })).toBeNull()
  })
})

describe('P7-03 derived snapshot: validation', () => {
  it('accepts a snapshot that matches the document it was taken from', () => {
    const json = sampleDoc().toJSON()
    const result = validateDerivedSnapshot(persisted(createDerivedSnapshot(sampleDoc())), json)
    expect(result).not.toBeNull()
    expect(result.outline.map((item) => item.text)).toEqual(['总则', '细则'])
  })

  it('accepts a snapshot whose document contains empty blocks (storage round trip)', () => {
    // 真实草稿里几乎必然有空段落（末尾空行、列表项首行），所以「保存侧喂 PM 节点、
    // 校验侧喂 JSON」这条链必须在有空块的文档上也能对上号。
    const doc = nodeFromJSON([
      { type: 'heading', attrs: { level: 1, blockId: 'blk-a' }, content: [{ type: 'text', text: '总则' }] },
      { type: 'paragraph', attrs: { blockId: 'blk-empty' } },
      { type: 'heading', attrs: { level: 2, blockId: 'blk-c' } },
    ])
    const result = validateDerivedSnapshot(persisted(createDerivedSnapshot(doc)), doc.toJSON())
    expect(result).not.toBeNull()
    expect(result.outline.map((item) => item.text)).toEqual(['总则'])
  })

  it('rejects a stale snapshot whose block count no longer matches', () => {
    const json = sampleDoc().toJSON()
    const stale = baseline()
    stale.blockCount += 1
    // 块数变了就说明这份大纲不是当前正文的，宁可重算也不要错目录。
    expect(validateDerivedSnapshot(stale, json)).toBeNull()
  })

  it('rejects a snapshot whose fingerprint no longer matches (same block count, edited text)', () => {
    const json = sampleDoc().toJSON()
    const stale = baseline()
    stale.fingerprint = (stale.fingerprint + 1) >>> 0
    expect(validateDerivedSnapshot(stale, json)).toBeNull()
  })

  it('rejects an unknown snapshot version instead of guessing at its shape', () => {
    const json = sampleDoc().toJSON()
    const future = baseline()
    future.v = DERIVED_SNAPSHOT_VERSION + 1
    expect(validateDerivedSnapshot(future, json)).toBeNull()
  })

  it('rejects the whole snapshot when any single outline entry is malformed', () => {
    const json = sampleDoc().toJSON()
    const cases = [
      (snapshot) => { snapshot.outline[0] = null },
      (snapshot) => { snapshot.outline[0] = { pos: 0, level: 1, text: '总则', blockId: null, extra: true } },
      (snapshot) => { snapshot.outline[0].pos = -1 },
      (snapshot) => { snapshot.outline[0].pos = 1.5 },
      (snapshot) => { snapshot.outline[0].pos = 10 ** 9 },
      (snapshot) => { snapshot.outline[0].level = 0 },
      (snapshot) => { snapshot.outline[0].level = 10 },
      (snapshot) => { snapshot.outline[0].level = '1' },
      (snapshot) => { snapshot.outline[0].text = 42 },
      (snapshot) => { snapshot.outline[0].blockId = 42 },
      (snapshot) => { snapshot.outline = {} },
    ]
    for (const mutate of cases) {
      const broken = baseline()
      mutate(broken)
      expect(validateDerivedSnapshot(broken, json)).toBeNull()
    }
  })

  it('never throws, whatever the persistence layer hands back', () => {
    const json = sampleDoc().toJSON()
    for (const value of [null, undefined, 0, '', 'derived', [], {}, { outline: [] }, { v: 1 }]) {
      expect(() => validateDerivedSnapshot(value, json)).not.toThrow()
      expect(validateDerivedSnapshot(value, json)).toBeNull()
    }
    // 文档侧坏掉同样只能判伪，不能抛。
    expect(validateDerivedSnapshot(baseline(), null)).toBeNull()
    expect(validateDerivedSnapshot(baseline(), { type: 'doc' })).toBeNull()
  })

  it('treats a document without metadata as "nothing to hydrate", not as an error', () => {
    // 老草稿 / 别的客户端写进来的记录都没有 derived 字段：调用方保持现状即可。
    expect(validateDerivedSnapshot(undefined, sampleDoc().toJSON())).toBeNull()
  })
})

describe('P7-03 derived snapshot: storage form vs editor form', () => {
  // 落库正文是 `getJSON()` 的**聚合容器形态**（标题把后续块收进 children），编辑器里
  // 却是扁平文档；快照按扁平文档算。所以载入侧必须先展平再比对 —— 拿落库原样去比，
  // 带标题的文档会被全部判伪，水合静默失效（功能活着，只是永远不生效）。
  const recordJson = () => aggregateHeadingContainers(sampleDoc().toJSON())

  it('the persisted record really is a different shape (this suite premise)', () => {
    const record = recordJson()
    expect(record.content.length).toBe(1)
    expect(record.content[0].children.length).toBe(2)
  })

  it('rejects against the raw record but accepts against the flattened content', () => {
    const snapshot = persisted(createDerivedSnapshot(sampleDoc()))
    expect(validateDerivedSnapshot(snapshot, recordJson())).toBeNull()
    const content = validateDocument(recordJson(), schema)
    expect(validateDerivedSnapshot(snapshot, content).outline.map((item) => item.pos))
      .toEqual(snapshot.outline.map((item) => item.pos))
  })
})

describe('P7-03 derived snapshot: localStorage leg shape gate', () => {
  // `components/lark-doc/workspace.js` 是 CJS（门禁脚本直接 require），没法 import 这个
  // ESM 模块，只能自带一份形状检查。这条用例把两份检查钉在一起：CJS 侧接受的集合
  // 必须是 ESM 侧接受集合的超集 —— 否则一条腿会把另一条腿写进去的快照丢掉。
  it('accepts everything createDerivedSnapshot produces and rejects malformed shapes', () => {
    expect(isValidDerivedSnapshot(persisted(createDerivedSnapshot(sampleDoc())))).toBe(true)
    expect(isValidDerivedSnapshot({ v: DERIVED_SNAPSHOT_VERSION, blockCount: 1, fingerprint: 0, outline: [] })).toBe(true)

    for (const value of [null, undefined, 0, 'x', [], {}, { v: 1 }, { v: '1', blockCount: 1, fingerprint: 0, outline: [] },
      { v: 1, blockCount: -1, fingerprint: 0, outline: [] },
      { v: 1, blockCount: 1, fingerprint: '0', outline: [] },
      { v: 1, blockCount: 1, fingerprint: 0, outline: [{}] }]) {
      expect(isValidDerivedSnapshot(value)).toBe(false)
    }
  })
})
