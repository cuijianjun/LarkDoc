const PREFIX = 'tiptap-vue2:lark-doc:'

function validRecord(record) {
  return record && typeof record.title === 'string' && record.json && record.json.type === 'doc' &&
    Array.isArray(record.json.content) && Number.isFinite(record.updatedAt)
}

/** ESM 版本地工作区；与 legacy CJS workspace.js 保持同一存储契约。 */
export function createWorkspace(storage, options = {}) {
  const configuredMaxSnapshots = Number(options.maxSnapshots)
  const maxSnapshots = Number.isFinite(configuredMaxSnapshots) ? Math.max(0, configuredMaxSnapshots) : 20
  const scope = options.scope
  const draftKey = scope ? `draft:${scope}` : 'draft'
  const snapshotsKey = scope ? `snapshots:${scope}` : 'snapshots'
  let sequence = 0

  function read(key, fallback) {
    let value
    try { value = storage.getItem(PREFIX + key) } catch (_) { throw new Error('无法读取本地存储，请导出当前文档') }
    if (!value) return fallback
    try { return JSON.parse(value) } catch (_) { throw new Error('本地文档数据损坏，请导出当前文档后重新保存') }
  }

  function write(key, value) {
    try { storage.setItem(PREFIX + key, JSON.stringify(value)) } catch (_) { throw new Error('本地保存失败，可能已禁用存储或空间不足；请导出当前文档') }
    return value
  }

  function record(value) {
    const result = { title: value.title, json: value.json, updatedAt: Date.now() }
    if (value.schemaVersion != null) result.schemaVersion = value.schemaVersion
    if (scope) {
      result.scope = scope
      result.schemaVersion = value.schemaVersion ?? options.schemaVersion
      result.revisionId = value.revisionId ?? null
    }
    if (value.html != null) result.html = value.html
    if (value.derived && typeof value.derived === 'object') result.derived = value.derived
    if (!validRecord(result)) throw new Error('文档结构无效，未保存')
    return result
  }

  function snapshots() {
    const list = read(snapshotsKey, [])
    if (!Array.isArray(list) || list.some(item => !validRecord(item) || typeof item.id !== 'string' || item.scope !== scope)) {
      throw new Error('本地快照数据损坏，未覆盖现有文档')
    }
    return list.slice(0, maxSnapshots)
  }

  function loadDraft(key, expectedScope) {
    const value = read(key, null)
    if (value !== null && (!validRecord(value) || value.scope !== expectedScope)) throw new Error('本地文档数据损坏，未覆盖现有文档')
    return value
  }

  return {
    load: () => loadDraft(draftKey, scope),
    loadLegacy: () => loadDraft('draft', undefined),
    save(value) { return write(draftKey, record(value)) },
    snapshots,
    snapshot(value) {
      const entry = { ...record(value), id: `${Date.now()}-${sequence++}` }
      write(snapshotsKey, [entry, ...snapshots()].slice(0, maxSnapshots))
      return entry
    },
    restore(id) {
      const entry = snapshots().find(item => item.id === id)
      if (!entry) throw new Error('该快照不存在')
      return entry
    },
  }
}
