const documentId = /^[A-Za-z0-9._-]{1,128}$/

export function collectDocuments(items, documents, depth = 0) {
  if (!Array.isArray(items) || depth > 8) return
  for (const item of items) {
    if (typeof item?.docId === 'string' && typeof item.displayName === 'string' && item.displayName) documents.set(item.docId, item)
    collectDocuments(item?.children, documents, depth + 1)
  }
}

export function workspaceSearchHistory(owner, scope) {
  const tenant = scope.session.tenantId, principal = scope.session.user?.id
  const prefix = tenant && principal && `larkdoc.workspace-search.v1.${encodeURIComponent(JSON.stringify([tenant, principal]))}`
  const key = type => `${prefix}.${type}`
  function read(type, valid, limit) {
    if (!prefix || !scope.current()) return null
    try {
      const value = JSON.parse(owner.localStorage.getItem(key(type)))
      return Array.isArray(value) ? value.slice(0, limit).filter(valid) : []
    } catch { return null }
  }
  function write(type, items) {
    if (!prefix || !scope.current()) return
    try { owner.localStorage.setItem(key(type), JSON.stringify(items)); return true } catch { return false }
  }
  const validQuery = value => typeof value === 'string' && !!value.trim() && value.length <= 128 && !value.includes('\0')
  const queries = () => read('queries', validQuery, 8)
  const visits = () => read('visits', item => typeof item?.id === 'string' && documentId.test(item.id) && item.at > 0 && item.at <= 8.64e15 && typeof item.at === 'number', 20)
  return {
    queries: () => queries() || [],
    visits: () => visits() || [],
    async loadVisits() {
      if (!scope.provider?.loadVisits) return visits() || []
      const items = await scope.provider.loadVisits()
      if (!scope.current() || !Array.isArray(items)) return []
      return items.filter(v => typeof v?.id === 'string' && documentId.test(v.id) &&
        Number.isSafeInteger(v.at) && v.at > 0 && v.at <= 8.64e15).slice(0, 20)
    },
    rememberQuery(query) {
      const prior = queries()
      if (prior && validQuery(query)) write('queries', [query, ...prior.filter(item => item !== query)].slice(0, 8))
    },
    clearQueries() { return write('queries', []) },
    removeQuery(value) {
      const prior = queries()
      return prior && write('queries', prior.filter(item => item !== value))
    },
    removeVisit(id) {
      const prior = visits()
      return prior && write('visits', prior.filter(item => item.id !== id))
    },
    recordVisit(id, modifiedAt) {
      if (typeof id !== 'string' || !documentId.test(id)) return
      const time = typeof modifiedAt === 'number' ? modifiedAt : Date.parse(modifiedAt)
      const visit = { id, at: Date.now() }
      if (time > 0 && time <= 8.64e15) visit.modifiedAt = time
      const prior = visits()
      if (prior) write('visits', [visit, ...prior.filter(item => item.id !== id)].slice(0, 20))
    },
  }
}
