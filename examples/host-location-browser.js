export function hostFolderTrail(folder, visible) {
  const result = [], seen = new Set()
  while (folder && !seen.has(folder.id)) {
    seen.add(folder.id); result.unshift(folder); folder = visible.get(folder.parentId)
  }
  return result
}

export function createHostLocationBrowser(doc, field, select) {
  const { visible, currentId, kind, documents = [] } = field.browser
  const moving = kind === 'move', copying = kind === 'duplicate'
  const folders = Array.from(visible.values())
  const home = folders.find(folder => folder.parentId === null && /^home-[a-f0-9]{40}$/.test(folder.id))
  const roots = folders.filter(folder => folder.id !== home?.id && !visible.has(folder.parentId))
  const categories = [
    { kind: 'personal', label: '我的文件夹' },
    { kind: 'shared', label: '共享文件夹' },
    { kind: 'wiki', label: '全部知识库' },
    { kind: undefined, label: '其他可见目录' },
  ].map(item => ({ ...item, roots: roots.filter(folder => folder.kind === item.kind) })).filter(item => item.roots.length)
  const categoryOf = folder => categories.find(item => item.roots.includes(hostFolderTrail(folder, visible)[0]))
  const make = (tag, className, text) => {
    const node = doc.createElement(tag)
    if (className) node.className = className
    if (text) node.textContent = text
    return node
  }
  const button = (text, className, action) => {
    const node = make('button', className, text)
    node.type = 'button'; node.addEventListener('click', action)
    return node
  }
  const nameOf = folder => folder.id === home?.id ? '我的文档库' : folder.name
  const namePath = folder => hostFolderTrail(folder, visible).map(nameOf).join(' / ')
  const canSelect = folder => !!folder && folder.canWrite === true
  const recent = folders.filter(folder => canSelect(folder) && folder.lastUsedAt).sort((a, b) => Date.parse(b.lastUsedAt) - Date.parse(a.lastUsedAt))
  const node = make('div', 'larkdoc-move-picker')
  const recentSection = make('section', 'larkdoc-move-recent')
  const quick = make('div', 'larkdoc-move-quick')
  const extras = make('div', 'larkdoc-move-quick'); extras.hidden = true
  if (recent.length) {
    recentSection.append(make('h4', '', '最近使用位置'), quick, extras)
    node.append(recentSection)
  }

  const grid = make('div', 'larkdoc-move-grid'), sidebar = make('aside', 'larkdoc-move-sidebar')
  const search = make('input', 'larkdoc-host-input')
  search.type = 'search'; search.placeholder = '搜索目标位置'; search.setAttribute('aria-label', search.placeholder)
  const nav = make('nav', 'larkdoc-move-nav'); nav.setAttribute('aria-label', '目录分类')
  const panel = make('section', 'larkdoc-move-panel'); panel.setAttribute('aria-label', '可浏览的目标位置')
  const crumbs = make('nav', 'larkdoc-move-path'); crumbs.setAttribute('aria-label', '当前浏览路径'); crumbs.tabIndex = -1
  const list = make('div', 'larkdoc-move-results')
  const empty = make('p', 'larkdoc-host-location-empty'); empty.setAttribute('role', 'status'); empty.hidden = true
  const target = make('p', 'larkdoc-move-target'); target.setAttribute('aria-live', 'polite')
  panel.append(crumbs, list, empty); sidebar.append(search, nav); grid.append(sidebar, panel)
  select.hidden = true; node.append(grid, target, select)

  let activeFolder = visible.get(currentId) || home || null, composing = false
  let category = categoryOf(activeFolder) || categories[0]
  const current = visible.get(currentId)
  select.value = canSelect(current) ? current.id : ''
  const homeButton = home && button('我的文档库', 'larkdoc-move-category', () => browse(home, true))
  if (homeButton) nav.append(homeButton)
  const isDriveCategory = item => item.kind === 'personal' || item.kind === 'shared'
  const drive = homeButton && categories.some(isDriveCategory) ? make('section', 'larkdoc-move-drive') : null
  if (drive) {
    drive.setAttribute('aria-label', '云盘')
    drive.append(make('h4', 'larkdoc-move-drive-label', '云盘'))
    nav.append(drive)
  }
  for (const item of categories) {
    item.button = button(item.label, 'larkdoc-move-category', () => { category = item; browse(null) })
    if (item.kind) item.button.dataset.workspaceKind = item.kind
    const group = drive && isDriveCategory(item) ? drive : nav
    group.append(item.button)
  }

  const limit = moving ? 7 : copying ? 9 : 6
  for (const [index, folder] of recent.entries()) {
    const chip = button(nameOf(folder), 'larkdoc-move-chip', () => browse(folder, true))
    chip.title = namePath(folder)
    ;(index < limit ? quick : extras).append(chip)
  }
  if (recent.length > limit) {
    const more = button(moving ? '⋯' : '更多位置', 'larkdoc-move-chip', () => {
      extras.hidden = !extras.hidden; more.setAttribute('aria-expanded', String(!extras.hidden))
    })
    if (moving) more.setAttribute('aria-label', '更多位置')
    more.setAttribute('aria-expanded', 'false'); quick.append(more)
  }

  function syncSelection() {
    const selected = visible.get(select.value)
    target.textContent = canSelect(selected) ? `目标位置　${namePath(selected)}` : '请选择可写的目标位置'
    for (const row of list.querySelectorAll('[data-folder]')) row.setAttribute('aria-pressed', String(row.dataset.folder === select.value))
  }
  function choose(folder) {
    select.value = canSelect(folder) ? folder.id : ''
    select.dispatchEvent(new doc.defaultView.Event('change', { bubbles: true }))
  }
  function browse(folder, selectDestination = false) {
    category = categoryOf(folder) || category
    activeFolder = folder; search.value = ''; choose(selectDestination ? folder : null); render(); crumbs.focus({ preventScroll: true })
  }
  function render() {
    const trail = hostFolderTrail(activeFolder, visible), term = search.value.trim().toLocaleLowerCase()
    homeButton?.setAttribute('aria-pressed', String(trail[0] === home))
    for (const item of categories) item.button.setAttribute('aria-pressed', String(item === category && (!home || trail[0] !== home)))
    crumbs.replaceChildren(); list.replaceChildren()
    if (term) crumbs.append(make('strong', '', '搜索结果'))
    else {
      if (category && (!home || trail[0] !== home)) {
        const label = category.kind ? category.label : '可见目录'
        crumbs.append(trail.length || !category.kind ? button(label, 'larkdoc-move-path-step', () => browse(null)) : make('strong', '', label))
      }
      for (const folder of trail) {
        if (crumbs.childElementCount) crumbs.append(make('span', '', '/'))
        crumbs.append(folder === activeFolder ? make('strong', '', nameOf(folder)) : button(nameOf(folder), 'larkdoc-move-path-step', () => browse(folder)))
      }
    }
    const candidates = term ? folders.filter(folder => namePath(folder).toLocaleLowerCase().includes(term) || folder.name.toLocaleLowerCase().includes(term)) :
      activeFolder ? folders.filter(folder => folder.parentId === activeFolder.id && folder.id !== activeFolder.id) : (category?.roots || [])
    if (activeFolder && !term && canSelect(activeFolder)) {
      const currentRow = button('选择当前目录', 'larkdoc-move-select-current', () => choose(activeFolder))
      currentRow.dataset.folder = activeFolder.id; list.append(currentRow)
    }
    for (const folder of candidates) {
      const row = make('div', 'larkdoc-move-row')
      const selectButton = button(nameOf(folder), 'larkdoc-move-folder', () => canSelect(folder) ? choose(folder) : browse(folder))
      if (canSelect(folder)) {
        selectButton.dataset.folder = folder.id
        selectButton.addEventListener('dblclick', () => browse(folder, true))
      }
      if (term) selectButton.append(make('small', '', namePath(folder)))
      if (!canSelect(folder)) selectButton.append(make('small', '', '仅可浏览'))
      const enter = button('›', 'larkdoc-move-enter', () => browse(folder))
      enter.setAttribute('aria-label', `打开 ${nameOf(folder)}`)
      row.append(selectButton, enter); list.append(row)
    }
    // A document identifies a location. Only a writable folder can be submitted.
    let hasDocuments = false
    for (const entry of documents) {
      const folder = visible.get(entry.folderId)
      if (!folder || !entry.id || typeof entry.title !== 'string') continue
      if (term ? !entry.title.toLocaleLowerCase().includes(term) : folder !== activeFolder) continue
      const row = make('div', 'larkdoc-location-document')
      const title = make('span', '', entry.title || '未命名文档')
      row.append(title)
      if (term) row.append(make('small', '', namePath(folder)))
      if (copying && canSelect(folder)) {
        const add = button('+', 'larkdoc-location-add', () => choose(folder))
        add.setAttribute('aria-label', '在「' + title.textContent + '」所在目录创建副本')
        add.title = namePath(folder)
        row.append(add)
      }
      list.append(row)
      hasDocuments = true
    }
    empty.hidden = candidates.length > 0 || hasDocuments
    empty.textContent = empty.hidden ? '' : term ? '未找到匹配的目标位置' : '这里没有子目录'
    syncSelection(); panel.scrollTop = 0
  }

  select.addEventListener('change', syncSelection)
  search.addEventListener('input', () => { if (!composing) render() })
  search.addEventListener('compositionstart', () => { composing = true })
  search.addEventListener('compositionend', () => { composing = false; render() })
  search.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229 || composing) return
    if (event.key === 'Enter') event.preventDefault()
    if (event.key === 'ArrowDown') { event.preventDefault(); list.querySelector('button')?.focus() }
  })
  render()
  return { node, search, select, target }
}
