/**
 * IndexedDB 分层持久化适配器（零依赖，不引入 idb / dexie）。
 *
 * 为什么分层（P7-02）：旧实现把「草稿」和「20 份快照」各存成一个 localStorage
 * 大 blob，每存一次快照都要把 20 篇正文整写一遍 —— 2,000 块文档（≈1.5 MB JSON）
 * 第 21 次快照的写入量是 O(20 × 正文)，且必然撞上 localStorage 的 5 MB 上限。
 * 这里拆成三个 store：
 *   - `meta`      草稿元信息（标题 / schemaVersion / updatedAt），几百字节；
 *   - `content`   草稿正文 JSON（+ 可选 HTML 派生副本），只在正文变更时写；
 *   - `snapshots` 一份快照一条记录，key 就是快照 id，写入量 O(1)。
 * 读标题做早期水合（P7-03）时只碰 `meta`，不必反序列化整篇正文。
 *
 * 事务语义（门禁）：写入只在 `transaction.oncomplete` 之后才算成功，`save()` /
 * `snapshot()` 的 Promise 只在那之后 resolve；`onerror` / `onabort` 一律 reject。
 * 因此「已保存」状态永远不可能先于真正落盘出现。
 *
 * 降级：本文件不做选型，工厂不可用时直接 reject；IndexedDB → localStorage →
 * 内存 的三级降级在 `src/providers/persistence.js`。
 */
import { isValidDerivedSnapshot } from '../derive/snapshot'
import { DEFAULT_MAX_SNAPSHOTS, IDB_UNAVAILABLE, INVALID_RECORD_ERROR, READ_ERROR, isIndexedDbAvailable, isValidDocumentRecord } from './idbConfig'

export { IDB_UNAVAILABLE, INVALID_RECORD_ERROR, READ_ERROR, isIndexedDbAvailable, isValidDocumentRecord } from './idbConfig'

export const DB_NAME = 'tiptap-vue2:lark-doc'
export const DB_VERSION = 1
export const META_STORE = 'meta'
export const CONTENT_STORE = 'content'
export const SNAPSHOT_STORE = 'snapshots'
export const DRAFT_KEY = 'draft'
/**
 * 计划里提到「可选的 journal store」：目前没有任何写入方（操作日志尚未立项），
 * 建一个永远为空的 store 只会白占 schema —— 真要有写入方时随 DB_VERSION 一起加。
 */
export const DATABASE_STORES = [META_STORE, CONTENT_STORE, SNAPSHOT_STORE]

export const STORAGE_ERROR = '本地保存失败，可能已禁用存储或空间不足；请导出当前文档'
export const CORRUPT_ERROR = '本地文档数据损坏，未覆盖现有文档'
export const SNAPSHOT_CORRUPT_ERROR = '本地快照数据损坏，未覆盖现有文档'
export const MISSING_SNAPSHOT_ERROR = '该快照不存在'

function failure(message, cause) {
  const error = new Error(message)
  if (cause) error.cause = cause
  return error
}

/**
 * 「IndexedDB 这条路根本走不通」（隐私模式、安全上下文限制、版本被占）时的专用错误码。
 * 只有它允许上层静默降级到 localStorage —— 读写失败、数据损坏都不许降级，
 * 否则 quota 报错会因为换了个地方存而变成一声不响的数据丢失。
 */
function unavailable(cause) {
  const error = failure(READ_ERROR, cause)
  error.code = IDB_UNAVAILABLE
  return error
}

/**
 * `open()` 的兜底超时。
 *
 * 规范里 open 请求**没有超时**：`blocked` 只在「另一个标签页还占着旧版本的连接」时出现，
 * 而它可能永不解除（用户就是不关那个标签页）。没有这道闸门，Promise 会一直 pending，
 * `IDB_UNAVAILABLE` 永远不 reject —— 三级降级（IndexedDB → localStorage → 内存）
 * 于是完全不触发，界面停在「加载中」，用户还会以为文章丢了。
 * 5 s 是「正常情况绝对够、异常情况别让用户干等」的折中；测试传 `openTimeoutMs` 收窄。
 */
const DEFAULT_OPEN_TIMEOUT_MS = 5000

/** `close()` 在连接已被自己关掉时会抛 InvalidStateError，收口在这一处就够了。 */
function closeDatabase(database) {
  try { database?.close?.() } catch (_) { /* 已经关了就不关第二次 */ }
}

/**
 * 打开（必要时建库并升级到）数据库。`onupgradeneeded` 里只做「缺哪个建哪个」，
 * 不做数据搬迁 —— 未来的迁移写成 `oldVersion` 分支，不要在这里顺手改数据。
 */
export function openIndexedDbDatabase(options = {}) {
  const factory = options.factory
  if (!isIndexedDbAvailable(factory)) return Promise.reject(unavailable(null))
  const name = options.name || DB_NAME
  const version = Number.isFinite(options.version) ? options.version : DB_VERSION
  const stores = Array.isArray(options.stores) && options.stores.length ? options.stores : DATABASE_STORES
  const openTimeoutMs = Number.isFinite(options.openTimeoutMs) ? options.openTimeoutMs : DEFAULT_OPEN_TIMEOUT_MS
  return new Promise((resolve, reject) => {
    // 三个出口（success / error / 超时）里只认第一个：`blocked` 之后仍可能 success，
    // 超时之后也可能（对方终于关了标签页），后到的一律丢弃，避免 Promise 二次结算。
    let settled = false
    let timer = null
    const settle = (fn, value) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      fn(value)
    }
    timer = setTimeout(() => {
      settle(reject, unavailable(failure('打开本地数据库超时（可能另一个标签页占着旧版本连接）')))
    }, openTimeoutMs)
    let request
    try {
      request = factory.open(name, version)
    } catch (error) {
      settle(reject, unavailable(error))
      return
    }
    request.onupgradeneeded = () => {
      const database = request.result
      for (const store of stores) {
        if (!database.objectStoreNames.contains(store)) database.createObjectStore(store)
      }
    }
    request.onsuccess = () => {
      // 闸门已经落下（超时先 reject 了）才到的连接必须自己关掉：open 请求没有 abort，
      // 这条建好的连接没人会用，留着会一直占着版本锁 —— 别的标签页要升级就被 blocked，
      // 而它本该因为那句超时文案知道自己该放手。
      if (settled) { closeDatabase(request.result); return }
      settle(resolve, request.result)
    }
    request.onerror = () => settle(reject, unavailable(request.error))
    // 不在这里 reject：对方关掉标签页后本次 open 会继续走 onsuccess。
    // 真正兜底的是上面那道超时闸门 —— 没有它这个回调就是个空壳。
    request.onblocked = () => {}
  })
}

/**
 * 包装一个 store：所有方法都是**同步发出请求**，结果通过可选回调取回。
 *
 * 必须同步发：IndexedDB 的事务在没有任何待处理请求时会自动提交，`await` 之后
 * 再发请求会抛 TransactionInactiveError。因此这里的契约是「在 work() 里同步
 * 把请求全部发完」，回调里再发的请求仍在同一事务内（规范保证）。
 */
function wrapStore(store) {
  const deliver = (request, done) => {
    if (typeof done === 'function') request.onsuccess = () => done(request.result)
    return request
  }
  return {
    get(key, done) { return deliver(store.get(key), done) },
    getAll(done) { return deliver(store.getAll(), done) },
    put(value, key, done) { return deliver(key === undefined ? store.put(value) : store.put(value, key), done) },
    delete(key) { return store.delete(key) },
    count(done) { return deliver(store.count(), done) },
  }
}

/**
 * 在一个事务里执行 `work`，只有事务提交成功才 resolve。
 *
 * `work(stores)` 必须同步发完所有请求，返回值的字段由回调在事务提交前填好
 * （规范保证 request 的 success 回调先于 transaction 的 complete 触发）。
 */
export function runTransaction(database, storeNames, mode, work, writeFailureMessage) {
  const message = writeFailureMessage || (mode === 'readwrite' ? STORAGE_ERROR : READ_ERROR)
  return new Promise((resolve, reject) => {
    let transaction
    try {
      transaction = database.transaction(storeNames, mode)
    } catch (error) {
      reject(failure(message, error))
      return
    }
    const stores = {}
    for (const name of storeNames) stores[name] = wrapStore(transaction.objectStore(name))
    let settled = false
    let outcome
    const settle = (error) => {
      if (settled) return
      settled = true
      if (error) reject(error)
      else resolve(outcome)
    }
    transaction.oncomplete = () => settle(null)
    transaction.onerror = () => settle(failure(message, transaction.error))
    transaction.onabort = () => settle(failure(message, transaction.error))
    try {
      outcome = work(stores)
    } catch (error) {
      settle(failure(message, error))
      try { transaction.abort() } catch (ignored) { /* 事务可能已经结束 */ }
    }
  })
}

/** 与 workspace.js 的 `record()` 同构：补齐 updatedAt，校验后才允许落库。 */
function normalizeRecord(value) {
  const result = { title: value && value.title, json: value && value.json, updatedAt: Date.now() }
  if (value && value.schemaVersion != null) result.schemaVersion = value.schemaVersion
  if (value && value.html != null) result.html = value.html
  if (!isValidDocumentRecord(result)) throw failure(INVALID_RECORD_ERROR)
  // 目录快照是**可选的加速件**：形状不对就丢掉这个字段，别让整篇文档存不进去。
  // 读回来还会再判伪一次（`validateDerivedSnapshot` 对不上正文就作废）。
  if (value && isValidDerivedSnapshot(value.derived)) result.derived = value.derived
  return result
}

/**
 * 拆成 meta / content 两份：`meta` 只留能快速读出来的小字段。
 * `derived` 放 meta —— 它只有几百字节到几十 KB，却正是「只读 meta 就能先挂目录」的依据。
 */
function splitDraft(record) {
  const meta = { title: record.title, updatedAt: record.updatedAt }
  if (record.schemaVersion != null) meta.schemaVersion = record.schemaVersion
  if (record.derived != null) meta.derived = record.derived
  const content = { json: record.json }
  if (record.scope) {
    meta.scope = content.scope = record.scope
    meta.revisionId = record.revisionId
  }
  if (record.html != null) content.html = record.html
  return { meta, content }
}

function mergeDraft(meta, content) {
  const record = { title: meta.title, json: content.json, updatedAt: meta.updatedAt }
  if (meta.schemaVersion != null) record.schemaVersion = meta.schemaVersion
  if (meta.derived != null) record.derived = meta.derived
  if (content.html != null) record.html = content.html
  if (meta.scope) {
    record.scope = meta.scope
    record.revisionId = meta.revisionId ?? null
  }
  return record
}

/** 快照 id：毫秒时间戳 + 定宽序号。定宽是为了让同一毫秒内的 id 仍按字典序可比 ——
 *  `sortSnapshots` 的兜底排序靠 id 比较，不定宽会出现 `-9` 排在 `-10` 前面。 */
function nextSnapshotId(sequence) {
  return `${Date.now()}-${String(sequence).padStart(6, '0')}`
}

function sortSnapshots(list) {
  return list.slice().sort((left, right) => {
    if (right.updatedAt !== left.updatedAt) return right.updatedAt - left.updatedAt
    return String(right.id) < String(left.id) ? -1 : 1
  })
}

/**
 * 快照列表的读闸门：**单条坏记录只丢这一条，其余照常恢复**（决策见交接 §6.1 #1）。
 *
 * 旧实现是「有一条形状不对就整份抛 SNAPSHOT_CORRUPT_ERROR」，代价是：一条几百字节的
 * 坏记录会让 20 份完好快照全部打不开，连**新建快照**都失败（`snapshot()` 要先读全量校验）。
 * 快照本就是冗余副本，丢一条的代价远小于丢全部，所以这里改成过滤。
 *
 * 只有「读回来的根本不是数组」才整份失败：那是存储层出了问题、不是某一条坏了，
 * 硬当空列表返回会把用户的快照悄悄变成「0 份」，比报错更糟。
 */
function pickValidSnapshots(list) {
  if (!Array.isArray(list)) throw failure(SNAPSHOT_CORRUPT_ERROR)
  const valid = []
  const corruptIds = []
  for (const item of list) {
    if (item && isValidDocumentRecord(item) && typeof item.id === 'string') valid.push(item)
    // 连 id 都没有的坏记录没法按 key 删，只能过滤掉：它读一次坏一次，但不会再挡住别人。
    else if (item && typeof item.id === 'string') corruptIds.push(item.id)
  }
  return { list: sortSnapshots(valid), corruptIds }
}

/** 读到坏记录后顺手清掉：不清的话每次读都要再过滤一遍，而它永远不会自己变好。 */
async function purgeCorruptSnapshots(db, ids) {
  if (!ids.length) return
  try {
    await runTransaction(db, [SNAPSHOT_STORE], 'readwrite', (stores) => {
      for (const id of ids) stores.snapshots.delete(id)
      return null
    })
  } catch (ignored) {
    // 清理失败不影响本次结果：坏记录仍会被过滤，功能照常。
  }
}

/**
 * IndexedDB 版工作区适配器。
 *
 * 返回的对象与 `createWorkspace()` 的方法名完全一致（load / save / snapshots /
 * snapshot / restore），区别只是全部返回 Promise —— 调用方本来就在 await，
 * 因此 `createWorkspace(storage, options)` 的老调用点和 Provider 契约都不用变。
 * 额外暴露 `kind` / `durable` 供宿主判断「这次保存是不是真的落盘了」。
 */
export function createIndexedDbWorkspace(options = {}) {
  const name = options.name || DB_NAME
  const version = Number.isFinite(options.version) ? options.version : DB_VERSION
  const configuredMax = Number(options.maxSnapshots)
  const maxSnapshots = Number.isFinite(configuredMax) ? Math.max(0, configuredMax) : DEFAULT_MAX_SNAPSHOTS
  const factory = options.factory
  const scope = options.scope
  const draftKey = scope ? `draft:${scope}` : DRAFT_KEY
  const snapshotKey = id => scope ? JSON.stringify([scope, id]) : id
  let database = null
  let opening = null
  let generation = 0
  let sequence = 0

  function open() {
    if (database) return Promise.resolve(database)
    if (!opening) {
      const current = generation
      opening = openIndexedDbDatabase({ factory, name, version }).then((db) => {
        if (current !== generation) { db.close(); throw failure(READ_ERROR) }
        database = db
        return db
      }, (error) => {
        // 允许下一轮重试：隐私模式可能在授权后才放行，卡死在第一次失败没意义。
        if (current === generation) opening = null
        throw error
      })
    }
    return opening
  }

  // 读全部快照（已校验、已按最新在前排序），不做截断 —— 保留策略要看到超额项才能删。
  async function readSnapshots(db) {
    const box = await runTransaction(db, [SNAPSHOT_STORE], 'readonly', (stores) => {
      const read = {}
      stores.snapshots.getAll((values) => { read.rows = values })
      return read
    })
    const { list, corruptIds } = pickValidSnapshots((box.rows || []).filter(item => item?.scope === scope))
    await purgeCorruptSnapshots(db, corruptIds.map(snapshotKey))
    return list
  }

  async function loadDraft(key, expectedScope) {
    const db = await open()
    const box = await runTransaction(db, [META_STORE, CONTENT_STORE], 'readonly', (stores) => {
      const read = {}
      stores.meta.get(key, (value) => { read.meta = value })
      stores.content.get(key, (value) => { read.content = value })
      return read
    })
    if (box.meta === undefined && box.content === undefined) return null
    if (!box.meta || !box.content || box.meta.scope !== expectedScope || box.content.scope !== expectedScope) throw failure(CORRUPT_ERROR)
    const record = mergeDraft(box.meta, box.content)
    if (!isValidDocumentRecord(record)) throw failure(CORRUPT_ERROR)
    return record
  }

  function scopedRecord(value) {
    const record = normalizeRecord(value)
    if (scope) Object.assign(record, { scope, schemaVersion: value.schemaVersion ?? options.schemaVersion, revisionId: value.revisionId ?? null })
    return record
  }

  return {
    kind: 'indexeddb',
    durable: true,
    degraded: false,
    maxSnapshots,
    close() {
      generation++
      if (database) database.close()
      database = null
      opening = null
    },
    load: () => loadDraft(draftKey, scope),
    loadLegacy: () => loadDraft(DRAFT_KEY, undefined),
    async save(value) {
      // 校验在开事务之前：结构不合法时不产生任何写入。
      const record = scopedRecord(value)
      const { meta, content } = splitDraft(record)
      const db = await open()
      await runTransaction(db, [META_STORE, CONTENT_STORE], 'readwrite', (stores) => {
        stores.meta.put(meta, draftKey)
        stores.content.put(content, draftKey)
        return record
      })
      // runTransaction 只在 oncomplete 之后 resolve：走到这里说明两份都已落盘。
      return record
    },
    async snapshots() {
      const db = await open()
      const full = await readSnapshots(db)
      return full.slice(0, maxSnapshots)
    },
    async snapshot(value) {
      const record = scopedRecord(value)
      const db = await open()
      // 先读全量再写：单条坏记录在 `readSnapshots` 里已被过滤并按 id 清掉，
      // 这里算出的淘汰名单是干净的，不必在事务里做校验。
      const full = await readSnapshots(db)
      const entry = { ...record, id: nextSnapshotId(sequence++) + (scope ? `-${Math.random().toString(36).slice(2)}` : '') }
      const kept = sortSnapshots([entry, ...full]).slice(0, maxSnapshots)
      const keep = new Set(kept.map((item) => item.id))
      const dropped = full.filter((item) => !keep.has(item.id))
      // 写入与淘汰在同一个事务里：要么「新材料 + 旧材料删除」一起生效，要么都不生效，
      // 不会留下「写进去了但旧的没删」的超额中间态。
      await runTransaction(db, [SNAPSHOT_STORE], 'readwrite', (stores) => {
        stores.snapshots.put(entry, snapshotKey(entry.id))
        for (const row of dropped) stores.snapshots.delete(snapshotKey(row.id))
        return entry
      })
      return entry
    },
    async restore(id) {
      const db = await open()
      const box = await runTransaction(db, [SNAPSHOT_STORE], 'readonly', (stores) => {
        const read = {}
        stores.snapshots.get(snapshotKey(id), (value) => { read.entry = value })
        return read
      })
      if (!box.entry || box.entry.scope !== scope) throw failure(MISSING_SNAPSHOT_ERROR)
      if (!isValidDocumentRecord(box.entry) || typeof box.entry.id !== 'string') throw failure(SNAPSHOT_CORRUPT_ERROR)
      return box.entry
    },
  }
}
