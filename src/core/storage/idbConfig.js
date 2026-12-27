export const DEFAULT_MAX_SNAPSHOTS = 20
export const READ_ERROR = '无法读取本地存储，请导出当前文档'
export const IDB_UNAVAILABLE = 'IDB_UNAVAILABLE'
export const INVALID_RECORD_ERROR = '文档结构无效，未保存'

export function isIndexedDbAvailable(factory) {
  return Boolean(factory) && typeof factory.open === 'function'
}

/** LocalStorage and IndexedDB accept the same content shape. */
export function isValidDocumentRecord(record) {
  return Boolean(record) && typeof record.title === 'string' && Boolean(record.json) &&
    record.json.type === 'doc' && Array.isArray(record.json.content) && Number.isFinite(record.updatedAt)
}
