/**
 * 文档级引用关系面板的宿主契约。
 *
 * 与 `reference.js`（跨表/图表引用）不同，这里承载的是「本文引用 / 反向引用 /
 * 文档关系图 / 引用列表可见偏好」——都是租户文档级数据与其 ACL，宿主 owns
 * credentials and transport。lark-doc 只经下面的显式方法透传，未注入时全部
 * 走空态/样例，MUST NOT 伪造服务端结果。
 */

/** 真机逐字文案（单一来源，供 UI 与测试复用）。 */
export const REFERENCE_PANEL_TEXT = Object.freeze({
  tabBacklinks: (n) => `反向引用 (${n})`,
  tabForward: (n) => `本文引用 (${n})`,
  emptyBacklinks: '本文暂未被其它文档引用',
  graphTitle: '文档关系图',
  graphSearch: '搜索',
  legendCurrent: '当前选择的文档',
  legendBy: 'A 被 B 引用',
  legendTo: 'A 引用 B',
  legendDoubleClick: '双击打开文档',
  legendMore: '了解更多',
  hideTitle: '是否隐藏引用列表？',
  hideBody: '选择隐藏后，协作者将无法查看本文的引用列表。如需重新显示，可点击文档右上角的更多按钮"..."，打开"显示引用列表"开关。',
  showTitle: '是否显示引用列表？',
  showBody: '选择显示后，协作者可再次查看本文的引用列表。',
  cancel: '取消',
  hide: '隐藏',
  show: '显示',
  noMorePrompt: '不再提示',
})

/** 无 provider 时的样例拓扑（私有业务数据不固化，仅节点形态）。 */
export const SAMPLE_GRAPH = Object.freeze({
  sample: true,
  center: { id: 'current', label: '当前文档', color: 'blue' },
  nodes: [
    { id: 'r1', label: '引用本文的文档', color: 'teal', relation: 'by' },
    { id: 'r2', label: '任务看板', color: 'yellow', relation: 'to' },
    { id: 'r3', label: '经营商品分析', color: 'blue', relation: 'to' },
  ],
})

const NOOP = () => {}

/**
 * @param {object} [options]
 * @param {() => Promise<{backlinks:Array, forward:Array}>} [options.getReferences]
 * @param {() => Promise<object>} [options.getGraph]
 * @param {(q:string) => Promise<Array>} [options.searchDocs]
 * @param {(visible:boolean) => Promise<*>} [options.setReferenceVisibility]
 * @param {(visible:boolean) => void} [options.onVisibilityChange]
 */
export function createReferencePanelProvider(options = {}) {
  const has = (name) => typeof options[name] === 'function'
  let visible = options.visible !== false
  const listeners = new Set()
  let revision = 0, pending
  function publish(value) {
    if (value === visible) return
    visible = value
    listeners.forEach(cb => cb(value))
  }

  const provider = {
    capabilities: Object.freeze({
      operations: Object.freeze(['getReferences', 'getGraph', 'searchDocs', 'setReferenceVisibility', 'onVisibilityChange']),
      requiresHostRequest: true,
      canSetVisibility: has('setReferenceVisibility'),
      available: has('getReferences') || has('getGraph') || has('setReferenceVisibility'),
    }),
    getReferences: has('getReferences')
      ? (...args) => options.getReferences(...args)
      : async () => ({ backlinks: [], forward: [] }),
    getGraph: has('getGraph')
      ? (...args) => options.getGraph(...args)
      : async () => ({ ...SAMPLE_GRAPH }),
    searchDocs: has('searchDocs')
      ? (...args) => options.searchDocs(...args)
      : async () => [],
    isVisible: () => visible,
    setReferenceVisibility(next) {
      const value = next !== false
      if (pending) return pending.value === value ? pending.request : Promise.reject(Error('REFERENCE_VISIBILITY_BUSY'))
      const start = revision
      const request = (async () => {
        const result = await options.setReferenceVisibility?.(value)
        if (result?.ok === false || (typeof result === 'boolean' && result !== value)) throw Error('REFERENCE_VISIBILITY_REJECTED')
        if (revision === start) publish(value)
        return visible
      })().finally(() => { pending = null })
      pending = { value, request }
      return request
    },
    onVisibilityChange(cb) {
      if (typeof cb !== 'function') return NOOP
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
  }
  if (has('onVisibilityChange')) options.onVisibilityChange((value) => {
    revision++
    publish(value !== false)
  })
  return provider
}

export function referenceVisibilityModel(ed) {
  const provider = ed.session?.getProvider?.('referencePanel')
  const action = ed.onDocumentAction, menu = action?.getMenuState?.('references')
  const ready = hasReferencePanelCapability(provider)
  const providerReady = ready && provider.capabilities?.canSetVisibility !== false && typeof provider.setReferenceVisibility === 'function'
  const hostReady = typeof action === 'function' && menu?.available !== false &&
    (!Array.isArray(action.supportedActions) || action.supportedActions.includes('references'))
  const useMenu = typeof menu?.checked === 'boolean' && !providerReady && (!ready || hostReady)
  const checked = useMenu ? menu.checked : typeof provider?.isVisible === 'function'
    ? provider.isVisible() !== false : ready || menu?.available === true
  return { providerReady, hostReady, usable: providerReady || hostReady, checked, title: menu?.title,
    available: ready || menu?.available === true }
}

/** 评论模块延迟加载前后共用同一引用权限与显隐判断。 */
export function referencePanelState(ed, suspended) {
  const session = ed.session, provider = session?.getProvider?.('referencePanel'), action = ed.onDocumentAction
  const actor = session?.user?.id, id = session?.documentId, auth = session?._authorizationGeneration
  const identity = session?._privateIdentityGeneration, editor = ed.editor
  const current = () => !ed._isDestroyed && !ed._isBeingDestroyed && !session?._destroyed && !ed.versionPreviewPageId &&
    ed.editor === editor && !editor?.isDestroyed && ed.nativeScopeValid !== false &&
    ed.session === session && session?.documentId === id && session?.user?.id === actor && action === ed.onDocumentAction &&
    auth === session?._authorizationGeneration && identity === session?._privateIdentityGeneration &&
    session?.can?.('canView') !== false && session?.getProvider?.('referencePanel') === provider
  if (suspended || !current()) return { available: false, current: () => false }
  const ref = referenceVisibilityModel(ed)
  return { ...ref, visible: ref.checked, provider: () => provider, current, skipPrompt: ed._referenceHidePreference?.() === true }
}

export async function saveReferenceVisibility(ed, ref, next, skipPrompt = false) {
  if (!ref.current() || ed._referenceVisibilityPending?.current()) return false
  const model = referenceVisibilityModel(ed)
  if (!model.usable || model.checked === next || model.providerReady !== ref.providerReady) return false
  const session = ed.session
  ed._referenceVisibilityPending = ref
  try {
    const result = model.providerReady ? await ref.provider().setReferenceVisibility(next)
      : await ed.onDocumentAction(Object.freeze({ action: 'references', enabled: next,
        documentId: session?.documentId ?? null, actorId: session?.user?.id ?? null }))
    if (!ref.current()) return false
    if (result?.ok === false || (model.providerReady ? typeof result === 'boolean' && result !== next : result === false)) {
      throw Error('REFERENCE_VISIBILITY_REJECTED')
    }
    if (!next && skipPrompt) ed._referenceHidePreference = ref.current
    ed.topbarMoreRevision = (ed.topbarMoreRevision ?? 0) + 1
    ed.refreshTopBar?.()
    ed.refreshPanels?.()
    return true
  } catch {
    if (ref.current()) ed.showDocumentToast?.('引用列表设置未完成，请重试。', 'info')
    return false
  } finally { if (ed._referenceVisibilityPending === ref) ed._referenceVisibilityPending = null }
}

/** 供宿主探测：一个 provider 是否具备引用面板能力。 */
export function hasReferencePanelCapability(provider) {
  return provider?.capabilities?.available ?? ['getReferences', 'getGraph', 'searchDocs', 'setReferenceVisibility']
    .some(name => typeof provider?.[name] === 'function')
}
