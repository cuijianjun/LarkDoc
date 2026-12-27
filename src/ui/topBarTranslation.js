import { replaceChildren } from '../utils/replaceChildren'
import { openTranslationLocations } from './translationLocations'
import { setAttr, setText } from './dom'
import { iconNode } from './icon'
import { TRANSLATION_LANGUAGES } from './translationLanguages'

const LANGUAGE_NAMES = new Map(TRANSLATION_LANGUAGES)

/**
 * 翻译态顶栏（采集第 115~117 版，FR-616/617/620/621）。
 * 四控件按「插入全部译文 → 英语▾ → 退出 → ⚙」插进 headerActions 前部；
 * 语言下拉挂浮层宿主，滚轮不滚动（只能拖滚动条），外部点击 / Escape 关闭。
 */
export function createTopBarTranslation(options) {
  const { el, overlayHost, call, headerActions } = options
  const document = el.ownerDocument
  const win = document.defaultView
  let disposed = false
  let languageMenuSignature = ''

  const insertAllButton = document.createElement('button')
  insertAllButton.type = 'button'
  insertAllButton.className = 'lark-doc-translation-insert-all'
  insertAllButton.textContent = '插入全部译文'
  insertAllButton.addEventListener('click', () => call('translationInsertAll'))

  const languageButton = document.createElement('button')
  languageButton.type = 'button'
  languageButton.className = 'lark-doc-translation-language'
  languageButton.setAttribute('aria-haspopup', 'listbox')
  languageButton.setAttribute('aria-expanded', 'false')
  const languageName = document.createElement('span')
  languageName.className = 'lark-doc-translation-language-name'
  const languageCaret = document.createElement('span')
  languageCaret.className = 'lark-doc-translation-language-caret'
  languageCaret.setAttribute('aria-hidden', 'true')
  languageCaret.appendChild(iconNode('chevronDown', 12))
  languageButton.append(languageName, languageCaret)
  languageButton.addEventListener('click', () => call('translationToggleLanguageMenu'))
  languageButton.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    if (!translationMenu.parentNode) call('translationToggleLanguageMenu')
  })

  const exitButton = document.createElement('button')
  exitButton.type = 'button'
  exitButton.className = 'lark-doc-translation-exit'
  exitButton.textContent = '退出'
  exitButton.addEventListener('click', () => call('translationExit'))

  const settingsButton = document.createElement('button')
  settingsButton.type = 'button'
  settingsButton.className = 'lark-doc-translation-settings'
  settingsButton.setAttribute('aria-label', '翻译偏好')
  settingsButton.appendChild(iconNode('settings', 16))
  settingsButton.addEventListener('click', () => call('translationOpenPreferences'))

  const controls = [insertAllButton, languageButton, exitButton, settingsButton]

  const moreButton = document.createElement('button')
  moreButton.type = 'button'
  moreButton.className = 'lark-doc-translation-more-trigger'
  moreButton.setAttribute('aria-label', '翻译更多操作')
  moreButton.setAttribute('aria-expanded', 'false')
  moreButton.setAttribute('aria-haspopup', 'menu')
  moreButton.appendChild(iconNode('menu-more', 18))
  const moreMenu = document.createElement('div')
  moreMenu.className = 'lark-doc-translation-more'
  moreMenu.setAttribute('role', 'menu')
  moreMenu.setAttribute('aria-label', '翻译操作')
  let extra = null
  let openedFor = null
  let locations = null
  function openLocations(source) {
    if (locations) return
    locations = openTranslationLocations(overlayHost, source, () => {
      locations = null
      if (extra && moreButton.isConnected) moreButton.focus({ preventScroll: true })
    })
  }
  function dismissMore() {
    moreMenu.remove()
    moreButton.setAttribute('aria-expanded', 'false')
    openedFor = null
  }
  function placeMore() {
    if (!moreMenu.isConnected) return
    const rect = moreButton.getBoundingClientRect()
    moreMenu.style.top = (rect.bottom + 5) + 'px'
    moreMenu.style.right = Math.max(8, Math.min(win.innerWidth - rect.right, win.innerWidth - 168)) + 'px'
  }
  function toggleMore() {
    if (openedFor) { dismissMore(); return }
    if (!extra || !moreButton.isConnected || extra.valid?.() === false) return
    if (translationMenu.isConnected) call('translationCloseLanguageMenu')
    const source = extra
    const entries = [
      ['查找', source.find], [source.pin || '添加到"置顶"', source.togglePin],
      [source.favorite || '添加到收藏', source.toggleFavorite],
      ['退出翻译', () => call('translationExit')],
      ['翻译为', () => call('translationToggleLanguageMenu')],
      ['翻译偏好', () => call('translationOpenPreferences')],
      ['另存为文档', () => openLocations(source)], ['举报', null],
    ]
    replaceChildren(moreMenu)
    for (const [label, action] of entries) {
      const row = document.createElement('button')
      row.type = 'button'
      row.textContent = label
      row.disabled = !action
      row.setAttribute('role', 'menuitem')
      row.addEventListener('click', event => {
        if (!row.isConnected || openedFor !== source || source.valid?.() === false || !action) return
        dismissMore()
        moreButton.focus({ preventScroll: true })
        action(event)
      })
      moreMenu.appendChild(row)
    }
    openedFor = source
    overlayHost.appendChild(moreMenu)
    moreButton.setAttribute('aria-expanded', 'true')
    placeMore()
    moreMenu.querySelector('button:enabled')?.focus()
  }
  moreButton.addEventListener('click', toggleMore)
  moreMenu.addEventListener('keydown', event => {
    if (event.key === 'Tab') { dismissMore(); moreButton.focus(); return }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const rows = [...moreMenu.querySelectorAll('button:enabled')]
    const step = event.key === 'ArrowDown' ? 1 : -1
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1
      : (rows.indexOf(event.target) + step + rows.length) % rows.length
    rows[index].focus()
  })
  const translationMenu = document.createElement('div')
  translationMenu.className = 'lark-doc-translation-menu'
  translationMenu.id = `lark-doc-translation-menu-${Math.random().toString(36).slice(2)}`
  translationMenu.tabIndex = -1
  translationMenu.setAttribute('role', 'listbox')
  translationMenu.setAttribute('aria-label', '翻译语言')
  languageButton.setAttribute('aria-controls', translationMenu.id)

  function mountControls() {
    const [insertAll, language, exit, settings] = controls
    if (headerActions.firstChild === insertAll && insertAll.nextSibling === language &&
      language.nextSibling === exit && exit.nextSibling === settings) return
    headerActions.insertBefore(insertAll, headerActions.firstChild)
    headerActions.insertBefore(language, insertAll.nextSibling)
    headerActions.insertBefore(exit, language.nextSibling)
    headerActions.insertBefore(settings, exit.nextSibling)
  }

  /** 下拉每行：语言名 + （仅当前语言才有的）蓝勾。 */
  function renderTranslationMenu(current) {
    replaceChildren(translationMenu)
    for (const [code, label] of TRANSLATION_LANGUAGES) {
      const row = document.createElement('button')
      row.type = 'button'
      row.tabIndex = -1
      row.className = 'lark-doc-translation-menu-item'
      row.dataset.languageCode = code
      row.setAttribute('role', 'option')
      row.setAttribute('aria-selected', String(code === current))
      row.classList.toggle('is-current', code === current)
      const text = document.createElement('span')
      text.className = 'lark-doc-translation-menu-text'
      text.textContent = label
      row.appendChild(text)
      if (code === current) {
        const tick = document.createElement('span')
        tick.className = 'lark-doc-translation-menu-check'
        tick.setAttribute('aria-hidden', 'true')
        tick.appendChild(iconNode('check', 16))
        row.appendChild(tick)
      }
      row.addEventListener('click', () => {
        languageButton.focus({ preventScroll: true })
        call('translationSelectLanguage', code)
      })
      translationMenu.appendChild(row)
    }
    languageMenuSignature = current
  }

  function placeTranslationMenu() {
    if (!translationMenu.parentNode) return
    const rect = languageButton.getBoundingClientRect()
    const margin = 8
    const top = rect.bottom + 4
    translationMenu.style.top = `${top}px`
    translationMenu.style.maxHeight = `${Math.max(0, Math.min(extra ? 694 : 320, win.innerHeight - top - margin))}px`
    translationMenu.style.minWidth = `${Math.min(rect.width, win.innerWidth - 2 * margin)}px`
    const rightmost = win.innerWidth - translationMenu.offsetWidth - margin
    translationMenu.style.left = `${Math.max(margin, Math.min(rect.left, rightmost))}px`
  }
  const repositionTranslationMenu = () => { placeMore(); if (translationMenu.parentNode) placeTranslationMenu() }
  win.addEventListener('scroll', repositionTranslationMenu, true)
  win.addEventListener('resize', repositionTranslationMenu)

  // 滚轮无效：下拉内 wheel 一律吞掉，只能拖滚动条（FR-617）。
  translationMenu.addEventListener('wheel', event => {
    if (!translationMenu.parentNode) return
    event.preventDefault()
  }, { passive: false })

  const topBarDocument = el.ownerDocument
  const closeTranslationMenuOutside = event => {
    if (openedFor && !event.composedPath().includes(moreMenu) && !event.composedPath().includes(moreButton)) dismissMore()
    if (!translationMenu.parentNode) return
    if (translationMenu.contains(event.target) || languageButton.contains(event.target)) return
    call('translationCloseLanguageMenu')
  }
  const closeTranslationMenuEscape = event => {
    if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return
    if (openedFor) {
      event.preventDefault()
      event.stopPropagation()
      dismissMore()
      moreButton.focus()
      return
    }
    if (!translationMenu.parentNode) return
    event.preventDefault()
    event.stopPropagation()
    if (translationMenu.contains(topBarDocument.activeElement)) languageButton.focus({ preventScroll: true })
    call('translationCloseLanguageMenu')
  }
  topBarDocument.addEventListener('pointerdown', closeTranslationMenuOutside, true)
  topBarDocument.addEventListener('keydown', closeTranslationMenuEscape, true)

  translationMenu.addEventListener('keydown', event => {
    if (event.key === 'Tab') {
      languageButton.focus({ preventScroll: true })
      call('translationCloseLanguageMenu')
      return
    }
    const rows = Array.from(translationMenu.children)
    const index = rows.indexOf(topBarDocument.activeElement)
    let next
    switch (event.key) {
      case 'ArrowDown': next = Math.min(index + 1, rows.length - 1); break
      case 'ArrowUp': next = Math.max(index - 1, 0); break
      case 'Home': next = 0; break
      case 'End': next = rows.length - 1; break
      default: return
    }
    event.preventDefault()
    rows[next]?.focus()
  })

  function closeMenu() {
    if (translationMenu.parentNode) translationMenu.remove()
  }

  function update({ open, language, menuOpen, more } = {}) {
    if (disposed) return
    const isOpen = open === true
    extra = isOpen ? more : null
    if (!extra || openedFor?.valid?.() === false || menuOpen) dismissMore()
    if (!extra || locations?.current() === false) locations?.close()
    if (!extra) moreButton.remove()
    else if (!moreButton.parentNode) headerActions.appendChild(moreButton)
    const code = language == null ? 'en' : String(language)
    if (isOpen) {
      mountControls()
      const label = LANGUAGE_NAMES.get(code) || code
      setText(languageName, label)
      setAttr(languageButton, 'aria-label', `翻译语言：${label}`)
    } else {
      for (const node of controls) node.remove()
    }
    const menuVisible = isOpen && menuOpen === true
    setAttr(languageButton, 'aria-expanded', String(menuVisible))
    if (menuVisible) {
      const opening = !translationMenu.parentNode
      const shouldRestoreFocus = languageMenuSignature !== code && translationMenu.contains(topBarDocument.activeElement)
      if (languageMenuSignature !== code || !translationMenu.children.length) renderTranslationMenu(code)
      if (translationMenu.parentNode !== overlayHost) overlayHost.appendChild(translationMenu)
      placeTranslationMenu()
      if (opening || shouldRestoreFocus) {
        const selected = translationMenu.querySelector('[aria-selected="true"]') || translationMenu.firstElementChild || translationMenu
        selected.focus()
      }
    } else closeMenu()
  }

  return {
    update,
    closeMenu,
    destroy() {
      update({ open: false, menuOpen: false })
      disposed = true
      win.removeEventListener('scroll', repositionTranslationMenu, true)
      win.removeEventListener('resize', repositionTranslationMenu)
      topBarDocument.removeEventListener('pointerdown', closeTranslationMenuOutside, true)
      topBarDocument.removeEventListener('keydown', closeTranslationMenuEscape, true)
      closeMenu()
    },
  }
}
