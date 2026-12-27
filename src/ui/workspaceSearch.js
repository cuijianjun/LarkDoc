import { replaceChildren } from '../utils/replaceChildren'
import { createAdvancedSearch } from './advancedSearch'
import { iconNode } from './icon'
import { lockPageScroll } from './dom'
import { collectDocuments, workspaceSearchHistory } from './workspaceSearchHistory'

let searchId = 0

function visitTime(stamp, now) {
  const date = new Date(stamp)
  const clock = [date.getHours(), date.getMinutes()].map(n => String(n).padStart(2, '0')).join(':')
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  if (stamp >= today.getTime() && stamp <= now) {
    const minutes = Math.floor((now - stamp) / 60000)
    if (!minutes) return '刚刚'
    return minutes < 60 ? `${minutes} 分钟前` : clock
  }
  today.setDate(today.getDate() - 1)
  if (stamp >= today.getTime() && stamp < now) return `昨天 ${clock}`
  return `${date.getMonth() + 1}月${date.getDate()}日 ${clock}`
}

function visitDetails(item) {
  const now = Date.now()
  const when = visitTime(item.at, now)
  const opened = when === '刚刚' ? '你刚刚打开过' : `你在${when}打开过`
  const modified = typeof item.modifiedAt === 'number' ? item.modifiedAt : Date.parse(item.modifiedAt)
  if (!(modified > 0 && modified <= now)) return opened
  const name = typeof item.modifiedBy?.name === 'string' ? item.modifiedBy.name.trim() : ''
  const time = visitTime(modified, now)
  return `${opened} · ${name}${time === '刚刚' ? '' : '在'}${time}修改过`
}

export function createWorkspaceSearch({ host, trigger, directory, openDocument, onClose }) {
  const document = host.ownerDocument, owner = document.defaultView
  const make = (tag, className) => {
    const el = document.createElement(tag)
    if (className) el.className = className
    return el
  }
  function button(label, onClick, icon, size = 18) {
    const el = make('button')
    el.type = 'button'
    if (icon) el.append(iconNode(icon, size))
    el.append(document.createTextNode(label))
    el.addEventListener('click', onClick)
    return el
  }
  const dialog = make('dialog', 'lark-doc-workspace-search')
  const head = make('div', 'lark-doc-workspace-search-head')
  const input = make('input')
  const id = `lark-doc-workspace-search-${++searchId}`
  input.type = 'search'; input.maxLength = 128; input.autocomplete = 'off'
  input.setAttribute('aria-label', '搜索文档'); input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list')
  input.setAttribute('aria-controls', id); input.setAttribute('aria-expanded', 'false')
  const clear = button('清空', () => { input.value = ''; input.focus(); load() })
  const advanced = button('筛选', () => setAdvanced(!advancedMode))
  const dismiss = button('关闭', () => close())
  clear.className = 'lark-doc-workspace-search-action lark-doc-workspace-search-clear'
  clear.setAttribute('aria-label', '清空')
  clear.title = '清空'
  advanced.className = 'lark-doc-workspace-search-action lark-doc-workspace-search-advanced'
  dismiss.className = 'lark-doc-workspace-search-close'
  const dismissText = make('span'); dismissText.textContent = '关闭'; dismissText.id = `${id}-dismiss`
  dismiss.setAttribute('aria-labelledby', dismissText.id)
  const dismissIcon = iconNode('workspace-search-clear', 16)
  dismissIcon.setAttribute('aria-hidden', 'true')
  replaceChildren(dismiss, dismissIcon, dismissText)
  const clearText = make('span'); clearText.textContent = '清空'
  const advancedText = make('span')
  replaceChildren(clear, iconNode('workspace-search-clear', 18), clearText)
  replaceChildren(advanced, iconNode('workspace-search-filter', 16), advancedText)
  head.append(iconNode('workspace-search-field', 16), input, clear, advanced, dismiss)
  const filters = make('div', 'lark-doc-workspace-search-filters')
  const filterLabel = make('label'), filter = make('select')
  filterLabel.textContent = '范围 '
  for (const [value, text] of [['all', '全部可见文档'], ['recent', '最近浏览'], ['day', '最近一天浏览'], ['week', '最近一周浏览'], ['month', '最近一个月浏览']]) {
    const option = make('option'); option.value = value; option.textContent = text; filter.append(option)
  }
  filter.addEventListener('change', load)
  filterLabel.append(filter); filters.append(filterLabel)
  function facet(label, empty) {
    const wrap = make('label'), select = make('select')
    wrap.className = 'lark-doc-workspace-search-facet'
    wrap.textContent = label + ' '
    select.setAttribute('aria-label', label)
    wrap.append(select)
    filters.append(wrap)
    select.addEventListener('change', load)
    return { wrap, select, empty }
  }
  const folder = facet('文件夹', '全部文件夹')
  const ownerFilter = facet('所有者', '所有人')
  function updateFacet({ select, empty }, choices) {
    const selected = select.value
    const options = [{ id: '', name: empty }, ...choices].map(({ id, name }) => {
      const option = make('option'); option.value = id; option.textContent = name; return option
    })
    replaceChildren(select, ...options)
    select.value = options.some(option => option.value === selected) ? selected : ''
    return select.value !== selected
  }
  function resetFacets() {
    for (const field of [folder, ownerFilter]) {
      replaceChildren(field.select)
      updateFacet(field, [])
    }
  }
  const list = make('div', 'lark-doc-workspace-search-list'); list.id = id; list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', '可打开的文档')
  const quick = make('div', 'lark-doc-workspace-search-quick')
  const body = make('div', 'lark-doc-workspace-search-body')
  const status = make('p', 'lark-doc-workspace-search-status'); status.setAttribute('role', 'status')
  const retry = button('重试', () => { input.focus(); load() })
  const foot = button('', () => setAdvanced(true, 'recent'), 'menu-history')
  foot.className = 'lark-doc-workspace-search-foot'
  const keys = make('div', 'lark-doc-workspace-search-foot')
  body.append(quick, list, status, retry)
  dialog.append(head, filters, body, foot, keys)

  const date = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  let scope, history, details, release, generation = 0, timer, opener, composing = false, opening = false, advancedMode = false
  let rows = [], active = -1
  const valid = () => dialog.open && scope?.current() === true
  const query = () => input.value.trim()

  function syncAdvanced() {
    const enabled = advancedMode && !!host.closest('.lark-doc[data-theme-preset="feishu"]')
    dialog.classList.toggle('is-advanced-search', enabled)
    if (!enabled) {
      details?.destroy()
      details = null
    } else if (!details) {
      details = createAdvancedSearch({ make, button, id, scope, reload: load })
      dialog.insertBefore(details.categories, filters)
      dialog.insertBefore(details.panel, body)
      body.prepend(details.recent)
    }
  }

  function setOpening(value) {
    opening = value
    input.readOnly = value
    if (details) details.panel.inert = details.categories.inert = details.recent.inert = value
    for (const control of [clear, advanced, foot, ...filters.querySelectorAll('select'), ...quick.querySelectorAll('button')]) {
      control.disabled = value
    }
  }

  function close(restore = true, notify = true) {
    generation++; clearTimeout(timer); setOpening(false); composing = false
    markActive(-1); rows = []; replaceChildren(list); replaceChildren(quick)
    input.value = ''; input.setAttribute('aria-expanded', 'false')
    list.removeAttribute('aria-busy'); status.textContent = ''; resetFacets()
    advancedMode = false
    syncAdvanced()
    if (dialog.open) dialog.close()
    dialog.remove(); release?.(); release = null; scope = null; history = null
    if (notify) onClose()
    if (restore) (opener?.isConnected ? opener : trigger)?.focus({ preventScroll: true })
    opener = null
  }

  function markActive(index) {
    if (active >= 0) rows[active]?.setAttribute('aria-selected', 'false')
    active = index
    const row = rows[active]
    if (!row) input.removeAttribute('aria-activedescendant')
    else {
      row.setAttribute('aria-selected', 'true')
      input.setAttribute('aria-activedescendant', row.id)
      row.scrollIntoView?.({ block: 'nearest' })
    }
  }

  function citationLink(source, index, label) {
    if (typeof source.psg_id !== 'string' || !source.psg_id.trim()) return null
    // 仅由宿主为授权结果提供地址。问答数据不决定主机、路径或任意查询参数。
    const path = scope.provider.searchDocumentPath?.(source.docId)
    if (typeof path !== 'string' || !/^\/(?![\\/])/.test(path)) return null
    const url = new URL(path, owner.location.origin)
    if (url.origin !== owner.location.origin) return null
    url.searchParams.set('from', 'lark_search_qa')
    url.searchParams.set('ccm_open_type', 'lark_search_qa')
    url.searchParams.set('refer_type', 'citation')
    url.searchParams.set('refer_index', String(index + 1))
    url.searchParams.set('psg_id', source.psg_id)
    if (typeof source.comment_id === 'string' && source.comment_id) {
      url.searchParams.set('comment_anchor', 'true')
      url.searchParams.set('comment_id', source.comment_id)
    } else if (typeof source.range === 'string' && source.range && Number.isSafeInteger(source.page_number) && source.page_number > 0) {
      if (/^[A-Za-z0-9_-]{1,64}$/.test(source.blockId || '')) url.searchParams.set('pdf_block', source.blockId)
      url.hash = new URLSearchParams({ range: source.range, page_number: String(source.page_number) }).toString()
    } else if (/^[A-Za-z0-9_-]{1,64}$/.test(source.blockId || '')) url.hash = 'share-' + source.blockId
    const link = make('a')
    link.textContent = label
    link.href = url.href
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    function check(event) {
      if (!valid() || opening || !quick.contains(link)) event.preventDefault()
    }
    link.addEventListener('click', check)
    link.addEventListener('auxclick', check)
    return link
  }

  function references(items, answer) {
    const visible = new Map(items.filter(item => !item.resource && item.docId).map(item => [item.docId, item]))
    if (!visible.size) return
    const sources = Array.isArray(answer?.citations) ? answer.citations : []
    const confirmed = sources.length && sources.every(source => visible.has(source?.docId))
    const links = confirmed ? sources : [...visible.values()].slice(0, 8)
    const panel = make('section', 'lark-doc-search-citations')
    const heading = make('h3')
    heading.textContent = '知识问答'
    panel.append(heading, '为你找到 ' + new Set(links.map(item => item.docId)).size + ' 篇参考资料')
    if (confirmed && typeof answer.text === 'string') {
      const result = make('p')
      result.textContent = answer.text
      panel.append(result)
    }
    const group = make('div')
    links.forEach((source, i) => {
      const doc = visible.get(source.docId)
      const label = source.image ? '图 ' + (i + 1) : String(i + 1)
      const cite = (confirmed && citationLink(source, i, label)) || button(label, event => {
        if (!quick.contains(cite)) return
        const blockId = source.blockId || doc.blockId
        select({ ...doc, blockId }, event.metaKey || event.ctrlKey)
      })
      cite.title = doc.displayName
      cite.setAttribute('aria-label', '引用 ' + label + '：' + doc.displayName)
      group.append(cite)
    })
    panel.append(group)
    quick.append(panel)
  }

  function paint(items = [], message = '', failed = false, answer) {
    markActive(-1); rows = []; replaceChildren(list); replaceChildren(quick)
    clear.hidden = !input.value; status.textContent = message; retry.hidden = !failed
    if (details) details.recent.hidden = !!query()
    filters.hidden = !advancedMode || !!details; foot.hidden = advancedMode || !!query()
    keys.hidden = advancedMode || !query()
    const facets = scope?.provider.workspaceSearchFilters === true
    filters.classList.toggle('has-facets', facets)
    for (const { wrap } of [folder, ownerFilter]) wrap.hidden = !facets
    const text = query()
    const feishu = !!host.closest('.lark-doc[data-theme-preset="feishu"]')
    if (feishu && !advancedMode) {
      if (text) references(items, answer)
      else items = items.slice(0, 9)
    }
    dialog.classList.toggle('is-quick', !advancedMode)
    const dismissHost = advancedMode ? head : dialog
    if (dismiss.parentNode !== dismissHost) dismissHost.appendChild(dismiss)
    const modeHost = details ? details.categories : advancedMode ? filters : head
    if (advanced.parentNode !== modeHost) modeHost.appendChild(advanced)
    advancedText.textContent = advancedMode ? '快速搜索' : '筛选'
    advanced.setAttribute('aria-label', advancedText.textContent)
    advanced.title = advancedText.textContent
    advanced.setAttribute('aria-expanded', String(advancedMode))
    dialog.setAttribute('aria-label', advancedMode ? '高级搜索' : '全局搜索')
    if (!advancedMode) {
      const advancedLink = button(text ? `在高级搜索中查看“${text}”` : '高级搜索', () => setAdvanced(true), 'workspace-search-entry', 12)
      advancedLink.className = 'lark-doc-workspace-search-quick-advanced'
      quick.append(advancedLink)
      const queries = text ? [] : history?.queries() || []
      if (queries.length) {
        const title = make('h3'); title.textContent = '搜索历史'
        const remove = (event, value) => {
          if (!quick.contains(event.currentTarget) || opening) return
          if (!valid()) return close(false)
          if (!(value ? history.removeQuery(value) : history.clearQueries())) {
            status.textContent = '未能移除搜索历史，请重试。'
            return
          }
          status.textContent = ''
          input.focus()
          if (value && quick.querySelectorAll('.lark-doc-history-row').length > 1) event.currentTarget.parentNode.remove()
          else {
            for (const row of quick.querySelectorAll('.lark-doc-history-row, .lark-doc-query')) row.remove()
            title.remove()
          }
        }
        const clearHistory = button('清除', event => remove(event))
        clearHistory.setAttribute('aria-label', '清除搜索历史')
        title.append(clearHistory); quick.append(title)
        for (const value of queries) {
          const use = button(value, () => {
            if (!quick.contains(use) || opening) return
            input.value = value; input.focus(); load()
          }, 'menu-history')
          use.className = 'lark-doc-query'
          if (!host.closest('.lark-doc[data-theme-preset="feishu"]')) { quick.append(use); continue }
          const row = make('div', 'lark-doc-history-row')
          const discard = button('', event => remove(event, value), 'close', 14)
          discard.setAttribute('aria-label', '移除搜索历史：' + value)
          row.append(use, discard)
          quick.append(row)
        }
      }
      if (!text) {
        const title = make('h3'); title.textContent = '最近浏览'; quick.append(title)
      }
    }
    for (const item of items) {
      const row = button('', event => select(item, event.metaKey || event.ctrlKey))
      const detail = make('span'), title = make('strong')
      const at = feishu && text ? item.displayName.toLocaleLowerCase().indexOf(text.toLocaleLowerCase()) : -1
      if (at >= 0) {
        const match = make('mark')
        match.textContent = item.displayName.slice(at, at + text.length)
        title.append(item.displayName.slice(0, at), match, item.displayName.slice(at + text.length))
      } else title.textContent = item.displayName
      if (feishu && text) {
        if (item.isExternal) title.append(' · 外部')
        if (item.isTemplate) title.append(' · 模板')
      }
      detail.append(title)
      if (item.snippet) {
        const context = make('small'), match = make('mark')
        match.textContent = item.snippet.match
        context.append(item.snippet.before, match, item.snippet.after)
        detail.append(context)
      } else if (feishu && text && item.summary) {
        const summary = make('small')
        summary.textContent = item.summary
        detail.append(summary)
      }
      if (feishu && text) {
        const modified = new Date(item.modifiedAt)
        const meta = [item.ownerName, item.modifiedAt && Number.isFinite(+modified) && date.format(modified) + ' 修改'].filter(Boolean)
        if (meta.length) {
          const info = make('small')
          info.textContent = meta.join(' · ')
          detail.append(info)
        }
      }
      if (item.at) {
        const time = make('small')
        if (!advancedMode && !text) row.classList.add('is-recent')
        time.textContent = !advancedMode && !text && host.closest('.lark-doc[data-theme-preset="feishu"]')
          ? visitDetails(item) : `${item.edited ? '修改' : '打开'}于 ${date.format(item.at)}`
        detail.append(time)
      }
      row.append(iconNode('library-document', 18), detail)
      row.id = `${id}-${rows.length}`; row.setAttribute('role', 'option'); row.setAttribute('aria-selected', 'false')
      rows.push(row)
      if (!row.classList.contains('is-recent') || !host.closest('.lark-doc[data-theme-preset="feishu"]')) {
        list.append(row)
        continue
      }
      const wrap = make('div', 'lark-doc-history-row')
      const discard = button('', async () => {
        if (opening || !list.contains(wrap)) return
        if (!valid()) return close(false)
        if (scope.provider.removeVisit) {
          discard.disabled = true
          try { await scope.provider.removeVisit(item.docId, item.at) }
          catch {
            if (valid() && list.contains(wrap)) {
              discard.disabled = false
              status.textContent = '未能移除浏览记录，请刷新后重试。'
            }
            return
          }
          if (!valid() || !list.contains(wrap)) return
          history.removeVisit(item.docId)
        } else if (!history.removeVisit(item.docId)) {
          status.textContent = '未能移除浏览记录，请重试。'
          return
        }
        input.focus()
        load()
      }, 'close', 14)
      discard.setAttribute('aria-label', '移除浏览记录：' + item.displayName)
      wrap.append(row, discard)
      list.append(wrap)
    }
    input.setAttribute('aria-expanded', String(rows.length > 0))
  }

  async function recent(selected, text, current, listing) {
    const visits = await history.loadVisits()
    if (!current() || !visits.length) return []
    const documents = new Map()
    const supplied = listing ?? await Promise.resolve().then(directory).catch(() => null)
    if (!current()) return []
    if (supplied?.status === 'resolved') collectDocuments(supplied.items, documents)
    else collectDocuments((await scope.provider.searchDocuments({ query: '', ...(scope.provider.openSearchResource ? { recent: true } : {}) })).items, documents)
    const days = { day: 1, week: 7, month: 30 }[selected]
    const since = days ? Date.now() - days * 86400000 : 0
    const lower = text.toLocaleLowerCase()
    return visits.filter(item => item.at >= since && documents.get(item.id)?.displayName.toLocaleLowerCase().includes(lower))
      .map(item => {
        const doc = documents.get(item.id)
        return { docId: item.id, displayName: doc.displayName, at: item.at, ...(doc.resource ? { resource: doc.resource } : {}),
          modifiedAt: doc.modifiedAt ?? item.modifiedAt, modifiedBy: doc.modifiedAt == null ? undefined : doc.modifiedBy }
      })
  }

  async function load() {
    clearTimeout(timer)
    if (!dialog.open || composing || opening) return
    if (!valid()) return close(false)
    const ticket = ++generation, text = query(), mode = advancedMode, selected = filter.value
    const current = () => valid() && ticket === generation
    const browse = !details && ((!mode && !text) || (mode && selected !== 'all'))
    const facets = mode && scope.provider.workspaceSearchFilters === true
      ? details?.filters() ?? { folderId: folder.select.value, ownerId: ownerFilter.select.value } : undefined
    paint([], browse ? '正在加载最近浏览…' : '正在搜索…')
    list.setAttribute('aria-busy', 'true')
    try {
      const listing = !browse || facets ? await scope.provider.searchDocuments({
        query: browse ? '' : text, ...(!text && scope.provider.openSearchResource ? { recent: true } : {}), ...(!browse && text ? { content: true } : {}), ...(facets ? { filters: facets } : {}),
      }) : undefined
      if (!current()) return
      if (details) {
        let items = listing.items
        const visits = await history.loadVisits()
        if (!current()) return
        // 空查询可能只给前 20 项。沿用快速搜索的授权目录，搜索响应仅补充同 ID 的元数据。
        if (!text && directory && visits.length && !Object.values(facets || {}).some(Boolean)) {
          const supplied = await directory()
          if (!current()) return
          if (supplied?.status === 'resolved') {
            const documents = new Map(), metadata = new Map(items.map(item => [item.docId, item]))
            collectDocuments(supplied.items, documents)
            items = visits.filter(v => documents.has(v.id)).map(v => ({
              ...metadata.get(v.id), docId: v.id, displayName: documents.get(v.id).displayName,
            }))
          }
        }
        const { rows, message } = details.update({ items, filters: listing.filters }, visits, text)
        paint(rows, listing.partial ? '部分正文暂不可检索。' : message || (rows.length ? '' : '没有找到搜索结果'))
        return
      }
      const result = browse ? { items: await recent(selected, text, current, listing) } : listing
      if (!current()) return
      if (listing?.filters) {
        const folderChanged = updateFacet(folder, listing.filters.folders)
        const ownerChanged = updateFacet(ownerFilter, listing.filters.owners)
        if (folderChanged || ownerChanged) return load()
      }
      const { items, partial } = result
      paint(items, partial ? '部分正文暂不可检索。' : items.length ? '' : browse && !text ? '暂无最近浏览记录' : '没有找到匹配的文档', false, result.answer)
    } catch (error) {
      if (current()) {
        if ([401, 403].includes(error?.httpStatus ?? error?.status)) {
          resetFacets()
          details?.destroy()
          details = null
          syncAdvanced()
        }
        paint([], '暂时无法加载，请重试。', true)
      }
    } finally {
      if (ticket === generation) {
        list.removeAttribute('aria-busy')
        if (!valid()) close(false)
      }
    }
  }

  function setAdvanced(value, range = 'all') {
    if (!valid() || opening) return
    if (value) history.rememberQuery(query())
    advancedMode = value; filter.value = range; resetFacets(); syncAdvanced(); input.focus(); load()
  }

  async function select(item, newTab) {
    if (!valid() || opening) return
    setOpening(true)
    const ticket = ++generation
    history.rememberQuery(query())
    status.textContent = '正在打开文档…'
    try {
      const accepted = item.resource ? await scope.provider.openSearchResource?.(item.resource, ...(newTab ? [{ newTab }] : []))
        : await openDocument(item.docId, { newTab, ...(/^[A-Za-z0-9_-]{1,64}$/.test(item.blockId || '') ? { blockId: item.blockId } : {}) })
      if (!valid() || ticket !== generation) return
      if (accepted !== true) { status.textContent = '暂时无法打开该文档。'; return }
      // 同一文档只定位正文，不经过宿主的跨文档导航。
      if (!item.resource && !newTab && item.docId === scope.session.documentId && scope.provider.revealCurrentDocument) {
        await scope.provider.revealCurrentDocument()
      }
      if (ticket === generation && valid()) close()
    } catch { if (valid() && ticket === generation) status.textContent = '暂时无法打开该文档。' }
    finally {
      if (ticket === generation) {
        setOpening(false)
        if (!valid()) close(false)
      }
    }
  }

  function scheduleSearch() {
    if (opening || !dialog.open) return
    if (!valid()) return close(false)
    generation++; clearTimeout(timer)
    list.removeAttribute('aria-busy')
    if (composing) { paint(); return }
    paint([], query() ? '正在搜索…' : '')
    if (query()) list.setAttribute('aria-busy', 'true')
    timer = setTimeout(load, 180)
  }
  input.addEventListener('input', scheduleSearch)
  input.addEventListener('compositionstart', () => { composing = true; scheduleSearch() })
  // 同一轮中文提交可能紧跟一次 input，与 compositionend 共用防抖。
  input.addEventListener('compositionend', () => { composing = false; scheduleSearch() })
  input.addEventListener('focus', () => dialog.classList.remove('is-initial'))
  dialog.addEventListener('keydown', event => {
    if (event.target === dialog && event.keyCode === 229) input.focus()
    if (composing || event.isComposing || event.keyCode === 229) return
    const modified = event.metaKey !== event.ctrlKey && !event.altKey
    if (modified && event.shiftKey && event.key.toLowerCase() === 'f') {
      event.preventDefault(); event.stopPropagation(); setAdvanced(true); return
    }
    if (event.metaKey && !event.shiftKey && event.key.toLowerCase() === 'j') { event.preventDefault(); event.stopPropagation(); input.focus(); return }
    if (modified && ['f', 'h', '/'].includes(event.key.toLowerCase())) { event.preventDefault(); event.stopPropagation(); return }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return }
    if (event.target === dialog && !event.metaKey && !event.ctrlKey && !event.altKey
      && (event.key.length === 1 || event.key === 'Process' || event.key.startsWith('Arrow'))) input.focus()
    if (opening || (event.target !== input && document.activeElement !== input)) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!rows.length) return
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      markActive(active < 0 ? (step > 0 ? 0 : rows.length - 1) : (active + step + rows.length) % rows.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (active >= 0) rows[active]?.dispatchEvent(new owner.MouseEvent('click', { ctrlKey: event.ctrlKey, metaKey: event.metaKey }))
      else if (!advancedMode) setAdvanced(true)
      else { history.rememberQuery(query()); load() }
    }
  })
  dialog.addEventListener('cancel', event => { event.preventDefault(); if (!composing) close() })
  dialog.addEventListener('click', event => { if (event.target === dialog) close() })

  return {
    el: dialog,
    update(state) {
      if (!state.open || !state.scope?.current()) { if (dialog.open) close(false, false); return }
      if (dialog.open && (!valid() || scope.session !== state.scope.session || scope.provider !== state.scope.provider)) close(false, false)
      if (opening) return
      const changeMode = dialog.open && state.advanced && !advancedMode
      if (dialog.open) {
        const nextQuery = String(state.query || '')
        const queryChanged = state.query != null && nextQuery !== input.value
        if (queryChanged) input.value = nextQuery
        if (changeMode) setAdvanced(true)
        else if (queryChanged) { input.focus({ preventScroll: true }); load() }
        return
      }
      scope = state.scope; opener = state.opener; history = workspaceSearchHistory(owner, scope)
      input.value = String(state.query || ''); advancedMode = state.advanced; filter.value = 'all'
      resetFacets()
      const feishu = !!host.closest('.lark-doc[data-theme-preset="feishu"]')
      syncAdvanced()
      const initial = feishu && !advancedMode && !query() && opener === trigger
      input.placeholder = feishu ? '搜索' : '搜索文档'
      foot.lastChild.textContent = feishu ? '在高级搜索查看更多最近浏览页面 （⌘ + Shift + F）' : '在高级搜索查看最近浏览页面（⌘ / Ctrl + Shift + F）'
      keys.textContent = feishu ? '↑↓ 选择、Enter 打开、⌘+Enter 新窗口' : '↑↓ 选择、Enter 打开、⌘ / Ctrl + Enter 新窗口'
      host.append(dialog); dialog.showModal()
      release = lockPageScroll(document.body)
      const focusTarget = initial ? dialog : input
      focusTarget.focus({ preventScroll: true })
      dialog.classList.toggle('is-initial', initial && document.activeElement !== input)
      load()
    },
    destroy() { close(false, false) },
  }
}
