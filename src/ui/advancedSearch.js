import { replaceChildren } from '../utils/replaceChildren'
const categories = { all: '全部', page: '文档', sheet: '表格', slide: '幻灯片', bitable: '多维表格', mindnote: '思维笔记', file: '文件' }

// Only filter the current authorized response. Visits supply dates, never document titles or access.
export function createAdvancedSearch({ make, button, id, scope, reload }) {
  const panel = make('details', 'lark-doc-advanced-filters')
  const summary = make('summary')
  summary.textContent = '筛选'
  panel.append(summary)
  const compact = panel.ownerDocument.defaultView.matchMedia?.('(max-width: 760px), (max-height: 480px)')
  const resize = () => { panel.open = !compact?.matches }
  resize()
  compact?.addEventListener('change', resize)
  const user = scope.session.user
  const self = make('input')
  self.type = 'checkbox'
  self.disabled = !user?.id
  const mine = make('label')
  mine.append(self, user?.name || '我')

  function group(label, options) {
    const el = make('div', 'lark-doc-advanced-tabs')
    el.setAttribute('role', 'group')
    el.setAttribute('aria-label', label)
    let selected = Object.keys(options)[0]
    for (const [value, text] of Object.entries(options)) {
      const item = button(text, () => {
        if (selected === value) return
        selected = value
        for (const node of el.children) node.setAttribute('aria-pressed', String(node === item))
        reload()
      })
      item.setAttribute('aria-pressed', String(value === selected))
      el.append(item)
    }
    return { el, value: () => selected }
  }
  const category = group('搜索分类', categories)
  const bar = make('div', 'lark-doc-advanced-bar')
  bar.append(category.el)
  const recent = group('最近记录', { visit: '最近浏览', edit: '最近编辑' })

  function section(title) {
    const field = make('fieldset')
    const legend = make('legend')
    legend.textContent = title
    field.append(legend)
    panel.append(field)
    return field
  }

  function picker(key, title, placeholder) {
    const field = section(title)
    if (key === 'owner') field.append(mine)
    const input = make('input'), menu = make('div', 'lark-doc-advanced-options')
    input.placeholder = placeholder
    input.autocomplete = 'off'
    input.setAttribute('role', 'combobox')
    input.setAttribute('aria-label', title)
    input.setAttribute('aria-autocomplete', 'list')
    menu.id = id + '-' + key
    menu.setAttribute('role', 'listbox')
    input.setAttribute('aria-controls', menu.id)
    const chip = button('', () => { clear(); input.focus(); reload() })
    chip.className = 'lark-doc-advanced-chip'
    field.append(chip, input, menu)
    let choices = [], selected = '', active = -1
    function close() {
      active = -1
      replaceChildren(menu)
      menu.hidden = true
      input.setAttribute('aria-expanded', 'false')
      input.removeAttribute('aria-activedescendant')
    }
    function clear() {
      close()
      selected = input.value = chip.textContent = ''
      chip.removeAttribute('aria-label')
      chip.hidden = true
      input.hidden = false
    }
    function suggest() {
      close()
      const text = input.value.trim().toLocaleLowerCase()
      if (!text || input.hidden || !scope.current()) return
      menu.hidden = false
      input.setAttribute('aria-expanded', 'true')
      for (const choice of choices) {
        if (!choice.name.toLocaleLowerCase().includes(text)) continue
        const option = button(choice.name, () => {
          if (!menu.contains(option)) return
          clear()
          selected = choice.id
          if (key === 'owner') self.checked = false
          chip.textContent = choice.name + ' ×'
          chip.setAttribute('aria-label', '移除' + choice.name)
          chip.hidden = false
          input.hidden = true
          chip.focus()
          reload()
        })
        option.id = menu.id + '-' + menu.childElementCount
        option.tabIndex = -1
        option.setAttribute('role', 'option')
        option.addEventListener('mousedown', event => event.preventDefault())
        menu.append(option)
      }
      if (!menu.childElementCount) menu.textContent = choices.length ? '没有找到搜索结果' : '未提供可选' + title
    }
    clear()
    input.addEventListener('input', event => { if (!event.isComposing) suggest() })
    input.addEventListener('compositionstart', close)
    input.addEventListener('compositionend', suggest)
    input.addEventListener('blur', close)
    input.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229 || menu.hidden) return
      const count = menu.childElementCount
      if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)) return
      event.stopPropagation()
      event.preventDefault()
      if (event.key === 'Escape') return close()
      if (!count) return
      if (event.key === 'Enter') return menu.children[Math.max(0, active)].click()
      const step = event.key === 'ArrowDown' ? 1 : -1
      active = active < 0 ? (step > 0 ? 0 : count - 1) : (active + step + count) % count
      const option = menu.children[active]
      for (const child of menu.children) child.setAttribute('aria-selected', String(child === option))
      input.setAttribute('aria-activedescendant', option.id)
      option.scrollIntoView?.({ block: 'nearest' })
    })
    return {
      clear, value: () => selected,
      update(items, supplied) {
        const byId = new Map()
        for (const item of items) {
          const value = item[key + 'Id'], name = item[key + 'Name']
          if (value && typeof name === 'string') byId.set(value, name)
        }
        for (const choice of supplied || []) {
          if (choice?.id && typeof choice.name === 'string') byId.set(choice.id, choice.name)
        }
        choices = [...byId].map(([id, name]) => ({ id, name }))
        if (!menu.hidden) suggest()
      },
    }
  }

  const owner = picker('owner', '所有者', '姓名')
  const folder = picker('folder', '文件夹', '输入文件夹名称')
  const conversation = picker('conversation', '所在会话', '输入会话名称')
  self.addEventListener('change', () => { owner.clear(); reload() })
  function radios(name, label, options) {
    const field = section(label)
    for (const [value, text] of Object.entries(options)) {
      const line = make('label'), radio = make('input')
      radio.type = 'radio'; radio.name = id + '-' + name; radio.value = value
      radio.addEventListener('change', reload)
      line.append(radio, text)
      field.append(line)
    }
    return () => field.querySelector(':checked')?.value
  }
  const days = radios('days', '最近浏览', { 1: '最近一天', 7: '最近一周', 30: '最近一个月', 90: '最近三个月' })
  const fileType = radios('type', '类型', { video: '视频', audio: '音频', image: '图片', pdf: 'PDF' })
  const reset = button('重置筛选', () => {
    owner.clear(); folder.clear(); conversation.clear()
    for (const control of panel.querySelectorAll(':checked')) control.checked = false
    reload()
  })
  panel.insertBefore(reset, summary.nextSibling)
  const filters = () => ({
    ownerId: self.checked ? user.id : owner.value(), folderId: folder.value(),
    ...(scope.provider.extendedSearchFilters === true ? {
      ...(fileType() ? { fileType: fileType() } : {}),
      ...(days() ? { days: Number(days()) } : {}),
      ...(conversation.value() ? { conversationId: conversation.value() } : {}),
      ...(category.value() !== 'all' ? { kind: category.value() } : {}),
    } : {}),
  })
  return {
    panel, categories: bar, recent: recent.el, filters,
    update({ items, filters: supplied }, visits, text) {
      owner.update(items, supplied?.owners)
      folder.update(items, supplied?.folders)
      conversation.update(items, supplied?.conversations)
      const { ownerId, folderId } = filters()
      const type = fileType(), period = days(), kind = category.value()
      const server = scope.provider.workspaceSearchFilters === true
      const matches = (wanted, actual) => !wanted || actual === wanted || (server && actual == null)
      const filtered = items.filter(item =>
        (kind === 'all' || (item.kind || 'page') === kind) &&
        (!type || item.fileType?.toLowerCase() === type) &&
        matches(ownerId, item.ownerId) && matches(folderId, item.folderId) &&
        (!conversation.value() || item.conversationId === conversation.value()))
      if (text && !period) return { rows: filtered }
      const visible = new Map(filtered.map(item => [item.docId, item]))
      const edited = !text && recent.value() === 'edit'
      const since = period ? Date.now() - Number(period) * 86400000 : 0
      const rows = []
      for (const visit of visits) {
        const item = visible.get(visit.id)
        if (!item || visit.at < since) continue
        const raw = item.modifiedAt ?? visit.modifiedAt
        const at = edited ? (typeof raw === 'number' ? raw : Date.parse(raw)) : visit.at
        if (at > 0 && at <= 8.64e15) rows.push({ ...item, at, edited })
      }
      if (edited) rows.sort((a, b) => b.at - a.at)
      const missing = edited && !rows.length && visits.some(visit => visible.has(visit.id) && visit.at >= since)
      return { rows, message: missing ? '最近浏览的文档未提供修改时间' : '' }
    },
    destroy() {
      compact?.removeEventListener('change', resize)
      panel.remove(); bar.remove(); recent.el.remove()
    },
  }
}
