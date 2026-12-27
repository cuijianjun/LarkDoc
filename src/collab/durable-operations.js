/** Async server-frame processing; the synchronous bridge owns admission and pending bytes. */
/* global globalThis */
import * as Y from 'yjs'
import { TextSelection } from '@tiptap/pm/state'
import { relativePositionToAbsolutePosition, ySyncPluginKey } from '@tiptap/y-tiptap'
import { createDurablePresence, projectCarets, validRevision as integer } from './presence'
import { laterRevision, validResourceId as identifier, own, matches, project, payloadHash, sendFrame } from './protocol'

const hashPattern = /^sha256:[0-9a-f]{64}(?![\s\S])/
const principal = value => typeof value === 'string' && value.length > 0 && !value.includes('\0')
const latest = (left, right) => laterRevision(left, right) ? left : right
function fromBase64(text) {
  if (typeof text !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(text)) {
    throw new Error('INVALID_BASE64')
  }
  return Uint8Array.from(globalThis.atob(text), char => char.charCodeAt(0))
}

const queryFields = ['operationId', 'updateId', 'payloadHash', 'epoch', 'expectedRevision']

export function createDurableOperations(context) {
  const { data, options, pending, scope, active, changed, ydoc, provider, awareness, state, resolveReady, renewAuthorization, authorized,
    authority, startup, fail, offlineEnabled, snapshotOf } = context
  const receipts = new Map(), recovered = new Set(), queried = new Set()
  const closeWaiters = new Set()
  const offlineEntries = new Set()
  let offlineDraftFailed = false
  const canEditOffline = () => offlineEnabled() && !offlineDraftFailed && data.status === 'disconnected' &&
    data.offlineEligible === true && !authority.notified && [...pending.values()].every(item => item.status === 'queued')
  function persistOffline() {
    const records = [...offlineEntries].map(id => pending.get(id)).filter(Boolean)
    try { options.saveOfflineDraft(records.length ? snapshotOf(records) : null); offlineDraftFailed = false }
    catch { offlineDraftFailed = true }
    return !offlineDraftFailed
  }
  function offlineState() {
    return { ...(canEditOffline() ? { canEditOffline: true } : {}), ...(offlineDraftFailed ? { offlineDraftFailed: true } : {}),
      ...(offlineEntries.size ? { offlinePending: true } : {}), ...(data.offlineRecoveryRequired ? { offlineRecoveryRequired: true } : {}) }
  }
  let recoveringLiveUpdates = false, recoveringOffline = false
  const requiresQueryReceipt = item => recoveringLiveUpdates || recovered.has(item.updateId)
  const send = message => sendFrame(provider, scope, message)
  let notificationSubscription, subscriptionSequence = 0, eventsSupported = false
  const sendNotificationCursor = (cursor, subscriptionId) => {
    if (eventsSupported && active()) send({ type: 'SUBSCRIBE_NOTIFICATIONS', epoch: data.epoch, cursor, subscriptionId })
  }
  function readyDocumentEvents(enabled) {
    const previous = eventsSupported
    eventsSupported = enabled
    if (enabled && notificationSubscription) sendNotificationCursor(notificationSubscription.cursor(), notificationSubscription.id)
    else if (previous && notificationSubscription) notificationSubscription.listener({ type: 'NOTIFICATION_RESET', code: 'RETRY' })
    if (enabled || previous) options.onDocumentChanged?.()
  }

  let composition = []
  const durable = provider.configuration.durable
  durable.projectCarets = projectCarets
  const inputOwner = () => data.status !== 'destroyed' && data.status !== 'quarantined'
  const activeComposition = view => view?.composing && view.hasFocus()
  const getView = () => {
    const editor = durable.editor
    return editor && !editor.isDestroyed ? editor.view : null
  }
  const presence = awareness ? createDurablePresence(ydoc, send, state, awareness, () => composition.length > 0) : null

  async function settleLocalInput(current) {
    while (current()) {
      const view = getView()
      if (!activeComposition(view)) {
        // Save the native selection and final IME mutation before Yjs captures its relative position.
        view?.domObserver.forceFlush()
        view?.domObserver.flush()
        return current()
      }
      await new Promise(resolve => setTimeout(resolve, 24))
    }
    return false
  }
  function applyRemote(bytes) {
    const view = getView()
    const binding = view && ySyncPluginKey.getState(view.state)?.binding
    const selection = view?.state?.selection
    if (!binding || !(selection instanceof TextSelection)) return Y.applyUpdate(ydoc, bytes, provider)

    function resolve(tr, endpoint, previous) {
      const position = relativePositionToAbsolutePosition(ydoc, binding.type, endpoint, binding.mapping)
      if (position === null || position < 0 || position > tr.doc.content.size) return null
      const resolved = tr.doc.resolve(position)
      const id = previous.parent.attrs.blockId
      return id && resolved.parent.type === previous.parent.type && resolved.parent.attrs.blockId === id ? resolved : null
    }

    const dispatch = view.dispatch
    view.dispatch = tr => {
      // The stock structural fallback can keep the old offset after a text edit in the same block.
      const bookmark = binding.beforeTransactionSelection
      if (tr.docChanged && tr.getMeta(ySyncPluginKey)?.isChangeOrigin && bookmark?.type === 'text' && bookmark.anchor && bookmark.head) {
        const anchor = resolve(tr, bookmark.anchor, selection.$anchor)
        const head = resolve(tr, bookmark.head, selection.$head)
        if (anchor && head && (tr.selection.anchor !== anchor.pos || tr.selection.head !== head.pos)) {
          tr.setSelection(TextSelection.between(anchor, head))
        }
      }
      dispatch(tr)
    }
    try { return Y.applyUpdate(ydoc, bytes, provider) }
    finally { view.dispatch = dispatch }
  }

  function commitComposition() {
    const updates = composition
    composition = []
    durable.local(Y.mergeUpdates(updates))
  }
  function queueComposition(update) {
    const composing = activeComposition(getView())
    if (!composition.length && !composing) return false
    const batch = composition
    batch.push(update)
    if (!composing) commitComposition()
    else if (batch.length === 1) void finishComposition().catch(error => fail(error.message))
    return true
  }
  async function finishComposition() {
    const batch = composition
    if (!batch.length && (!inputOwner() || !getView())) return
    if (!await settleLocalInput(inputOwner) || !inputOwner()) throw new Error('COMPOSITION_RETIRED')
    if (batch === composition && batch.length) commitComposition()
  }
  const pendingOperation = operationId => {
    for (const item of pending.values()) if (item.operationId === operationId) return item
  }
  function validateReceipt(receipt) {
    if (!receipt || !matches(receipt, { ...scope, status: 'durable', epoch: data.epoch }) ||
      typeof receipt.updateId !== 'string' || !hashPattern.test(receipt.payloadHash) ||
      !integer(receipt.seq) || !integer(receipt.contentRevision) ||
      typeof receipt.committedAt !== 'string' || !Number.isFinite(Date.parse(receipt.committedAt))) throw new Error('INVALID_RECEIPT')
    const item = pending.get(receipt.updateId)
    if (item && ((item.payloadHash !== receipt.payloadHash && !(recovered.has(item.updateId) && item.payloadHash == null)) ||
      item.epoch !== receipt.epoch)) throw new Error('RECEIPT_MISMATCH')
    const prior = receipts.get(receipt.updateId)
    if (prior && !matches(receipt, prior)) throw new Error('RECEIPT_MISMATCH')
    return item
  }
  function acknowledge(receipt, fromQuery = false) {
    const item = validateReceipt(receipt)
    data.revision = latest(data.revision, receipt.contentRevision); data.lastSeq = latest(data.lastSeq, receipt.seq)
    receipts.set(receipt.updateId, Object.freeze({ ...receipt }))
    if (item && (!recovered.has(item.updateId) || (fromQuery && queried.has(item.updateId)))) {
      pending.delete(item.updateId)
      if (offlineEntries.delete(item.updateId)) persistOffline()
      recovered.delete(item.updateId); queried.delete(item.updateId)
      if (!pending.size) presence?.resume()
      if (options.onReceipt) options.onReceipt(receipt)
      if (item.mountRepair !== true) options.onBodyEditReceipt?.(receipt)
      if (recoveringLiveUpdates && !pending.size) {
        recoveringLiveUpdates = false
        provider.forceSync()
      } else if (recoveringOffline) {
        if (!pending.size) { recoveringOffline = false; provider.forceSync() }
        else flushOffline()
      }
    }
  }
  async function receive(text, current) {
    if (!current()) return
    const message = JSON.parse(text)
    if (!matches(message, scope)) throw new Error('PROTOCOL_MISMATCH')
    if (message.type === 'READY') {
      if (!integer(message.epoch) || !integer(message.revision) || !integer(message.lastSeq) ||
        message.field !== 'default' || typeof message.canWrite !== 'boolean' || !principal(message.principalId)) throw new Error('INVALID_READY')
      if (data.epoch !== null && message.epoch !== data.epoch) throw new Error('EPOCH_MISMATCH')
      if (data.principalId !== null && message.principalId !== data.principalId) throw new Error('PRINCIPAL_MISMATCH')
      if (data.epoch === null && (pending.size || composition.length)) throw new Error('PRE_READY_PENDING')
      let bytes
      if (message.startupDelta !== undefined) {
        const base = startup.base
        const delta = message.startupDelta
        if (!base || delta?.baseSeq !== base.lastSeq || !hashPattern.test(delta?.stateHash || '') ||
          base.epoch !== message.epoch || base.principalId !== message.principalId || laterRevision(base.lastSeq, message.lastSeq)) {
          throw new Error('STARTUP_SNAPSHOT_MISMATCH')
        }
        const candidate = new Y.Doc({ gc: false })
        try {
          Y.applyUpdate(candidate, base.bytes)
          Y.applyUpdate(candidate, fromBase64(message.payloadBase64))
          if (candidate.store.pendingStructs || candidate.store.pendingDs) throw new Error('STARTUP_SNAPSHOT_MISMATCH')
          bytes = Y.encodeStateAsUpdate(candidate)
          if (await payloadHash(bytes) !== delta.stateHash) throw new Error('STARTUP_SNAPSHOT_MISMATCH')
          if (!current()) return
        } catch { throw new Error('STARTUP_SNAPSHOT_MISMATCH') }
        finally { candidate.destroy() }
      } else bytes = fromBase64(message.payloadBase64)
      startup.base = null
      if (!await settleLocalInput(current) || !current()) return
      if (data.epoch === null && (pending.size || composition.length)) throw new Error('PRE_READY_PENDING')
      const hasOffline = offlineEntries.size > 0
      data.offlineRecoveryRequired = hasOffline && (!message.canWrite || [...pending.values()].some(item =>
        item.status !== 'queued' && item.expectedRevision === undefined))
      recoveringOffline = hasOffline && message.canWrite && !data.offlineRecoveryRequired
      recoveringLiveUpdates = !hasOffline && options.recoverLiveUpdates === true && data.status === 'disconnected' && pending.size > 0 && !recovered.size
      data.epoch = message.epoch; data.principalId = message.principalId
      data.offlineEligible = message.canWrite
      applyRemote(bytes)
      if (recoveringOffline) for (const item of pending.values()) {
        if (item.status === 'queued') applyRemote(fromBase64(item.payloadBase64))
      }
      data.revision = latest(data.revision, message.revision); data.lastSeq = latest(data.lastSeq, message.lastSeq); data.canWrite = message.canWrite
      data.status = pending.size ? 'blocked' : 'ready'
      authorized()
      if (pending.size) data.canWrite = false
      if (presence) presence.ready(message.presenceProtocol)
      data.commentsEnabled = message.commentsProtocol === 'comments-v1' && typeof options.onCommentsChanged === 'function'
      readyDocumentEvents(message.eventsProtocol === 'document-events-v1' && options.documentEvents === true)
      resolveReady(state())
      // 断线不证明未提交，不能自动重发。只有知道原 expectedRevision 才能 QUERY。
      if (recoveringLiveUpdates || hasOffline) queryPending()
      if (recoveringOffline) flushOffline()
      changed()
    } else if (message.type === 'COMMENTS_CHANGED') {
      if (!data.commentsEnabled || !active() || message.epoch !== data.epoch) throw new Error('INVALID_COMMENT_SIGNAL')
      options.onCommentsChanged()
    } else if (['BUSINESS_CHANGED', 'NOTIFICATION_FRAME', 'NOTIFICATION_RESET'].includes(message.type)) {
      if (!eventsSupported || !active() || message.epoch !== data.epoch) return
      if (message.type === 'BUSINESS_CHANGED') options.onDocumentChanged?.()
      else if (notificationSubscription?.id === message.subscriptionId) notificationSubscription?.listener(message)
    } else if (message.type === 'PRESENCE') {
      if (!presence || !active()) throw new Error('INVALID_PRESENCE')
      presence.receive(message)
    } else if (message.type === 'ACCEPTED') {
      const item = pendingOperation(message.operationId)
      if (!item || message.updateId !== item.updateId || !integer(message.expectedRevision) ||
        recovered.has(item.updateId) || (item.expectedRevision !== undefined && item.expectedRevision !== message.expectedRevision)) throw new Error('INVALID_ACCEPTED')
      item.expectedRevision = message.expectedRevision; item.status = 'accepted'
      if (recoveringOffline) persistOffline()
      changed()
    } else if (message.type === 'COMMITTED') {
      if (!active()) throw new Error('NOT_READY')
      const bytes = fromBase64(message.payloadBase64)
      if (!message.receipt || await payloadHash(bytes) !== message.receipt.payloadHash) throw new Error('PAYLOAD_HASH_MISMATCH')
      if (!current()) return
      // 无效元数据不能修改正文，应用失败也不能清除本地 pending。
      if (!validateReceipt(message.receipt) && (!await settleLocalInput(current) || !current())) return
      applyRemote(bytes)
      presence?.committed()
      acknowledge(message.receipt)
      if (identifier(message.editorId)) options.onBodyEditor?.({ editorId: message.editorId,
        committedAt: message.receipt.committedAt, epoch: data.epoch, lastSeq: data.lastSeq })
      changed()
    } else if (message.type === 'RECEIPT') {
      if (!active()) throw new Error('NOT_READY')
      const item = message.receipt && pending.get(message.receipt.updateId)
      if (item && requiresQueryReceipt(item)) {
        if (!queried.has(item.updateId)) return
        if (message.operationId !== item.operationId || item.expectedRevision === undefined ||
          message.expectedRevision !== item.expectedRevision || !hashPattern.test(item.payloadHash)) throw new Error('RECEIPT_MISMATCH')
      }
      if (item && message.expectedRevision !== undefined && message.expectedRevision !== item.expectedRevision) throw new Error('RECEIPT_MISMATCH')
      acknowledge(message.receipt, true); changed()
    } else if (message.type === 'ERROR') {
      if (message.code === 'AUTHENTICATION_REQUIRED') return renewAuthorization()
      const item = pendingOperation(message.operationId)
      if (!item) throw new Error(typeof message.code === 'string' ? message.code : 'SERVER_ERROR')
      queried.delete(item.updateId)
      item.status = message.status === 'unknown' ? 'unknown' : 'failed'
      if (offlineEntries.size) data.offlineRecoveryRequired = true
      data.status = 'blocked'; data.canWrite = false
      changed()
      if (options.onError) options.onError(Object.assign(new Error(message.code || 'SERVER_ERROR'), { code: message.code || 'SERVER_ERROR' }))
    } else throw new Error('UNKNOWN_MESSAGE')
  }
  function queryPending() {
      let sent = 0
      for (const item of pending.values()) if (typeof item.payloadHash === 'string' && hashPattern.test(item.payloadHash) && item.expectedRevision !== undefined && item.epoch === data.epoch) {
        send({ type: 'QUERY', ...project(item, queryFields) })
        if (requiresQueryReceipt(item)) queried.add(item.updateId)
        sent++
      }
      return sent
  }
  async function connect(current) {
    const transport = provider.configuration.websocketProvider
    const socket = transport.webSocket
    if (socket && socket.readyState === 2) await new Promise((resolve, reject) => {
      let timer
      const finish = error => { clearTimeout(timer); socket.removeEventListener('close', closed); closeWaiters.delete(cancel); error ? reject(error) : resolve() }
      const closed = () => finish(), cancel = () => finish(new Error('DESTROYED'))
      closeWaiters.add(cancel); socket.addEventListener('close', closed, { once: true })
      timer = setTimeout(() => finish(new Error('SOCKET_CLOSE_TIMEOUT')), 5000)
      if (socket.readyState === 3) closed()
    })
    if (!current()) throw new Error('COLLABORATION_ISOLATED')
    authority.notified = false
    return transport.connect()
  }
  function sendLocal(item) {
    if (data.status === 'ready' && data.canWrite && item.epoch === data.epoch && item.status === 'pending') send({ type: 'UPDATE', ...item, status: undefined, mountRepair: undefined })
    else if (data.status === 'ready' && !data.canWrite) fail('WRITE_FORBIDDEN')
  }
  function flushOffline() {
    if (!recoveringOffline || data.offlineRecoveryRequired || data.status !== 'blocked' ||
      provider.configuration.websocketProvider.webSocket?.readyState !== 1) return
    for (const item of pending.values()) if (item.status !== 'queued') return
    const item = pending.values().next().value
    if (!item?.payloadHash) return
    // Persist the uncertain state before sending so a reload cannot replay a possibly committed update.
    item.status = 'unknown'
    if (!persistOffline()) { item.status = 'queued'; changed(); return }
    send({ type: 'UPDATE', ...item, status: undefined, mountRepair: undefined })
  }
  return {
    async receive(text, current) {
      try { await receive(text, current) }
      catch (error) {
        if (!current()) return
        if (startup.base && !startup.rejected && error.message === 'STARTUP_SNAPSHOT_MISMATCH' && options.onAuthorizationRequired) {
          startup.rejected = true
          startup.base = null
          return renewAuthorization()
        }
        throw error
      }
    },
    queryPending, presence, connect, sendLocal, flushOffline, queueComposition, finishComposition,
    cancelConnect() { closeWaiters.forEach(cancel => cancel()) },
    canEditOffline, offlineState, hasOfflineEntries: () => offlineEntries.size > 0,
    rememberOffline(id) { offlineEntries.add(id); persistOffline() },
    hasLocalInput: () => composition.length > 0 || getView()?.composing === true,
    supportsDocumentEvents: () => eventsSupported,
    subscribeNotifications(cursor, listener) {
      if (!eventsSupported) return null
      const entry = { id: ++subscriptionSequence, cursor, listener }
      notificationSubscription = entry; sendNotificationCursor(cursor(), entry.id)
      return () => {
        if (notificationSubscription !== entry) return
        notificationSubscription = null; sendNotificationCursor(null, entry.id)
      }
    },
    lastReceipt: () => Array.from(receipts.values()).slice(-1)[0] || null,
    retireQueries() { recoveringLiveUpdates = recoveringOffline = false; queried.clear() },
    recover(snapshot, records, offlineDraft, helloStarted) {
      if (helloStarted || pending.size || data.status !== 'connecting') throw new Error('PENDING_RECOVERY_INTERRUPTED')
      data.epoch = snapshot.epoch
      data.principalId = snapshot.principalId
      for (const copy of records) {
        if (offlineDraft) offlineEntries.add(copy.updateId)
        pending.set(copy.updateId, copy)
        if (copy.status !== 'queued') recovered.add(copy.updateId)
      }
    },
  }
}

export async function preparePendingSnapshot(snapshot, scope, toBase64, offlineDraft) {
  if ((snapshot.epoch !== null && !integer(snapshot.epoch)) || (snapshot.principalId !== null && !principal(snapshot.principalId))) throw new Error('INVALID_PENDING_SNAPSHOT')
  const ids = new Set(), operations = new Set()
  const records = snapshot.pending.map(copy => {
    if (!identifier(copy.operationId) || !identifier(copy.updateId) || ids.has(copy.updateId) || operations.has(copy.operationId) ||
      (copy.epoch !== null && (!integer(copy.epoch) || copy.epoch !== snapshot.epoch)) ||
      (own(copy, 'payloadHash') && copy.payloadHash !== null && (typeof copy.payloadHash !== 'string' || !hashPattern.test(copy.payloadHash))) ||
      (own(copy, 'expectedRevision') && !integer(copy.expectedRevision))) throw new Error('INVALID_PENDING_SNAPSHOT')
    copy.status = offlineDraft && copy.status === 'queued' && !own(copy, 'expectedRevision') ? 'queued' : 'unknown'
    const bytes = fromBase64(copy.payloadBase64)
    if (!bytes.length || bytes.length > 256 * 1024 || toBase64(bytes) !== copy.payloadBase64 ||
      new TextEncoder().encode(JSON.stringify({ ...scope, type: 'UPDATE', ...copy })).length > 390 * 1024) throw new Error('INVALID_PENDING_SNAPSHOT')
    ids.add(copy.updateId); operations.add(copy.operationId)
    return { copy, bytes }
  })
  for (const { copy, bytes } of records) {
    if (copy.payloadHash == null && copy.status !== 'queued') continue
    const hash = await payloadHash(bytes)
    if (copy.payloadHash != null && hash !== copy.payloadHash) throw new Error('PENDING_PAYLOAD_HASH_MISMATCH')
    if (copy.status === 'queued') copy.payloadHash = hash
  }
  return records.map(record => record.copy)
}
