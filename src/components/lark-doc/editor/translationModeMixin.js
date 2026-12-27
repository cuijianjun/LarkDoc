/**
 * translationModeMixin —— 翻译态状态机（采集第 115~117 版，FR-616~628）。
 *
 * 批次二统一入口：顶栏四控件（插入全部译文 / 语言▾ / 退出 / ⚙）经
 * `translationModeTopBarState()` 推给 `topBar.js`，动作经 `actions` 回调回来。
 * 不改正文时不落盘；退出即复位（FR-621）。
 *
 * 批 B（FR-618/619/625）：翻译偏好模态 + 账户级 localStorage 偏好 +
 * display='both' 的双语并列（正文装饰 / 标题双行 / 评论挂英译）。
 *
 * 批 C（FR-622/623/624）：插入前二次确认气泡 + 真实 provider 翻译后
 * 单步事务写入段落对照/标题合并/评论并译 + 历史 undo 单步回退。
 */
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { isHistoryTransaction } from '@tiptap/pm/history'
import { aiNetworkAllows, createNetworkPolicy } from '../../../core/policy/network'
import { dispatchIsolatedHistory } from '../../../core/editorHistory'
import { normalizeAIProvider } from '../ai'
import { AUTO_TRANSLATION_LANGUAGES, TRANSLATION_LANGUAGES } from '../../../ui/translationLanguages'
import { resolveSystemPrompt } from '../ai/prompt'

/** 账户级翻译偏好键（裁定 5）；与正文/文档数据无关。 */
const PREFERENCES_KEY = 'lark-doc:translation-preferences'
function preferencesKey(vm) {
  const actor = vm.session ? vm.session.user?.id : vm.user?.id
  return actor ? PREFERENCES_KEY + ':' + JSON.stringify([vm.session?.tenantId, actor]) : PREFERENCES_KEY
}

const DEFAULT_LANGUAGE_LABELS = Object.freeze({ en: '英语' })

const TRANSLATION_ERRORS = Object.freeze({
  noProvider: '未配置翻译服务，请联系文档管理员。',
  networkBlocked: '当前网络策略禁止访问翻译服务。',
  noOutput: '翻译服务未返回译文。',
  failed: '翻译失败，请切换语种后重试。',
  cancelled: '翻译已停止。',
})

/** 插入译文段落首行灰字（FR-623）。 */
const TRANSLATION_INSERT_NOTE = 'English content translated by AI'

/**
 * 取 prosemirror-history 写入事务的 meta（undo/redo 事务才有）。
 * 不依赖 `history$` 这类 PluginKey 实例键名，直接扫描 tr.meta 中带
 * `historyState`/`redo` 的历史载荷；`isHistoryTransaction` 只判存在性。
 */
function translationHistoryMeta(transaction) {
  const meta = transaction && transaction.meta
  if (!meta || typeof meta !== 'object') return null
  for (const key of Object.keys(meta)) {
    const value = meta[key]
    if (value && typeof value === 'object' && 'redo' in value && 'historyState' in value) return value
  }
  return null
}

const defaultAutoLanguages = () => Object.fromEntries(
  AUTO_TRANSLATION_LANGUAGES.map(([code]) => [code, true]),
)

const DEFAULT_PREFERENCES = () => ({
  display: 'only',
  defaultLanguage: 'en',
  autoTranslate: false,
  autoLanguages: defaultAutoLanguages(),
})

/** 把任意来源（localStorage / 运行态对象）归一化成合法偏好结构，坏值静默回默认。 */
function normalizeTranslationPreferences(source) {
  const stored = source && typeof source === 'object' && !Array.isArray(source) ? source : {}
  const display = stored.display === 'both' ? 'both' : 'only'
  const defaultLanguage = typeof stored.defaultLanguage === 'string' && stored.defaultLanguage
    ? stored.defaultLanguage : 'en'
  const storedLanguages = stored.autoLanguages && typeof stored.autoLanguages === 'object'
    && !Array.isArray(stored.autoLanguages) ? stored.autoLanguages : {}
  const autoLanguages = {}
  AUTO_TRANSLATION_LANGUAGES.forEach(([code]) => { autoLanguages[code] = storedLanguages[code] !== false })
  return { display, defaultLanguage, autoTranslate: stored.autoTranslate === true, autoLanguages }
}

export default {
  data: () => ({
    translationModeOpen: false,
    translationLanguage: 'en',
    translationLanguageMenuOpen: false,
    translationPreferencesOpen: false,
    translationPreferencesPage: 'main',
    translationConfirmOpen: false,
    translationInserting: false,
    translationPreferences: DEFAULT_PREFERENCES(),
    translationTitleEnglish: '',
  }),
  watch: {
    translationModeOpen() { this.refreshTopBar?.() },
    translationLanguage() { this.refreshTopBar?.() },
    translationLanguageMenuOpen() { this.refreshTopBar?.() },
    translationPreferencesOpen() { this.refreshTopBar?.() },
    translationPreferences: { deep: true, handler() { this.refreshTopBar?.() } },
  },
  beforeDestroy() {
    this._translationRequestEpoch = (this._translationRequestEpoch || 0) + 1
    this.cancelTranslationStreams()
    this.removeTranslationPreferencesDialog()
    this.removeTranslationConfirm()
    this.unregisterTranslationInsert()
    if (this._translationBilingualKey) {
      try { this.editor?.unregisterPlugin?.(this._translationBilingualKey) } catch (_) { /* 编辑器销毁中，插件已无非副作用摘除路径。 */ }
      this._translationBilingualKey = null
    }
    this._translationBilingualMap = {}
    this.translationModeOpen = false
    this.translationPreferencesOpen = false
    this.translationConfirmOpen = false
    this.translationInserting = false
  },
  methods: {
    // ———————————————— 偏好读写（账户级，try/catch 静默降级） ————————————————
    loadTranslationPreferences() {
      const key = preferencesKey(this)
      if (this._translationPreferencesUnsaved && this._translationPreferencesOwner === key) return this.translationPreferences
      this._translationPreferencesOwner = key
      this._translationPreferencesUnsaved = false
      let stored = null
      try {
        const storage = typeof window !== 'undefined' ? window.localStorage : null
        const raw = storage?.getItem?.(key)
        stored = raw ? JSON.parse(raw) : null
      } catch (_) { stored = null }
      const next = normalizeTranslationPreferences(stored)
      this.translationPreferences = next
      return next
    },
    saveTranslationPreferences() {
      const key = preferencesKey(this)
      if (this._translationPreferencesOwner && this._translationPreferencesOwner !== key) {
        this.loadTranslationPreferences()
        return
      }
      this._translationPreferencesOwner = key
      try {
        const storage = typeof window !== 'undefined' ? window.localStorage : null
        storage?.setItem(
          key,
          JSON.stringify(normalizeTranslationPreferences(this.translationPreferences)),
        )
        this._translationPreferencesUnsaved = !storage
      } catch (_) { this._translationPreferencesUnsaved = true }
    },
    translationDisplay() {
      return this.translationPreferences?.display === 'both' ? 'both' : 'only'
    },
    translationPreferencesSnapshot() {
      return normalizeTranslationPreferences(this.translationPreferences)
    },

    // ———————————————— 翻译态开关（批 A 接线，批 B 补双语联动） ————————————————
    syncTranslationPermission() {
      if (!(this.translationModeOpen || this._selectionTranslation || this._versionTranslation) || this.translationAllowed()) return
      if (this.translationModeOpen) this.closeTranslationMode(false)
      this.closeSelectionTranslation()
      this._versionTranslation?.destroy?.()
      this._versionTranslation = null
    },
    openTranslationMode(language) {
      if (!this.translationAllowed()) return false
      if (typeof language === 'string' && language) this.translationLanguage = language
      this.translationLanguageMenuOpen = false
      this.translationModeOpen = true
      this.loadTranslationPreferences()
      this.registerTranslationBilingual()
      this.registerTranslationInsert()
      this.refreshTopBar?.()
      this.refreshTranslationBilingual()
      return true
    },
    closeTranslationMode(refresh = true) {
      this._translationRequestEpoch = (this._translationRequestEpoch || 0) + 1
      this.cancelTranslationStreams()
      this.translationLanguageMenuOpen = false
      this.translationPreferencesOpen = false
      this.translationConfirmOpen = false
      this.translationModeOpen = false
      this.translationInserting = false
      this.removeTranslationPreferencesDialog()
      this.removeTranslationConfirm()
      this.unregisterTranslationInsert()
      this._translationBilingualMap = {}
      this.translationTitleEnglish = ''
      this.clearTranslationComments()
      this.dispatchTranslationBilingualRefresh()
      this.unregisterTranslationBilingual()
      if (refresh) this.refreshTopBar?.()
    },
    translationPreviewEnabled() {
      return this.$refs?.root?.dataset?.themePreset === 'feishu'
    },
    translationModeTopBarState() {
      // The session can change identity in place while the preferences dialog is open.
      if (this._translationPreferencesOwner && this._translationPreferencesOwner !== preferencesKey(this)) {
        this.loadTranslationPreferences()
        if (this.translationModeOpen) this.closeTranslationMode(false)
      }
      const open = this.translationModeOpen === true
      const language = this.translationLanguage || 'en'
      const display = this.translationDisplay()
      return {
        open,
        language,
        menuOpen: open && this.translationLanguageMenuOpen === true,
        display,
        verify: open && this.translationPreviewEnabled(),
        titleEnglish: open && this._translationSourceTitle === String(this.localTitle ?? '').trim() ? (this.translationTitleEnglish || '') : '',
        actions: {
          open: code => this.openTranslationMode(code),
          close: () => this.closeTranslationMode(),
          closeLanguageMenu: () => this.closeTranslationLanguageMenu(),
          toggleLanguageMenu: () => this.toggleTranslationLanguageMenu(),
          selectLanguage: code => this.selectTranslationLanguage(code),
          openPreferences: () => this.openTranslationPreferences(),
          insertAll: () => this.insertAllTranslations(),
        },
      }
    },
    toggleTranslationLanguageMenu() {
      if (!this.translationModeOpen) return false
      this.translationLanguageMenuOpen = !this.translationLanguageMenuOpen
      this.refreshTopBar?.()
      return this.translationLanguageMenuOpen
    },
    closeTranslationLanguageMenu() {
      if (!this.translationLanguageMenuOpen) return
      this.translationLanguageMenuOpen = false
      this.refreshTopBar?.()
    },
    selectTranslationLanguage(code) {
      if (typeof code !== 'string' || !code) return false
      this.translationLanguage = code
      this.translationLanguageMenuOpen = false
      this._translationBilingualMap = {}
      this.translationTitleEnglish = ''
      this.clearTranslationComments()
      this.dispatchTranslationBilingualRefresh()
      this.refreshTopBar?.()
      this.refreshTranslationBilingual()
      return true
    },

    // ———————————————— 翻译偏好模态（FR-618/625） ————————————————
    openTranslationPreferences() {
      if (!this.translationModeOpen) return false
      this.loadTranslationPreferences()
      this.translationPreferencesOpen = true
      this.translationPreferencesPage = 'main'
      this.renderTranslationPreferencesDialog()
      this.refreshTopBar?.()
      return true
    },
    closeTranslationPreferences() {
      if (!this.translationPreferencesOpen && !this._translationPreferencesEl) return
      this.translationPreferencesOpen = false
      this.translationPreferencesPage = 'main'
      this.removeTranslationPreferencesDialog()
      this.refreshTopBar?.()
      this.focusTranslationTrigger(this.translationConfirmOpen ? 'confirm-cancel' : 'settings')
    },
    focusTranslationTrigger(name) {
      const root = this.$refs.root
      const trigger = root?.querySelector('.lark-doc-translation-' + name)
      trigger?.focus({ preventScroll: true })
      // 窄屏操作菜单可能已收起，此时将焦点还给仍可见的菜单入口。
      if (root && root.ownerDocument.activeElement !== trigger) {
        root.querySelector('.lark-doc-mobile-actions-toggle')?.focus({ preventScroll: true })
      }
    },
    setTranslationDisplay(display) {
      if (display !== 'only' && display !== 'both') return false
      const previous = this.translationDisplay()
      if (previous === display) return true
      this.translationPreferences = normalizeTranslationPreferences({ ...this.translationPreferencesSnapshot(), display })
      this.saveTranslationPreferences()
      this.syncTranslationPreferencesDialog()
      this.showDocumentToast?.('✓ 设置成功')
      this.refreshTopBar?.()
      if (this.translationPreviewEnabled()) this.dispatchTranslationBilingualRefresh()
      else this.refreshTranslationBilingual()
      return true
    },
    syncTranslationPreferencesDialog() {
      if (!this._translationPreferencesEl) return
      this.renderTranslationPreferencesDialog()
    },
    removeTranslationPreferencesDialog() {
      const cleanup = this._translationPreferencesCleanup
      this._translationPreferencesCleanup = null
      if (typeof cleanup === 'function') {
        try { cleanup() } catch (_) { /* 节点已被外部摘除时忽略重复清理。 */ }
      }
      this._translationPreferencesEl = null
    },
    renderTranslationPreferencesDialog() {
      this.removeTranslationPreferencesDialog()
      const host = this.$refs?.overlayHost || this.$refs?.dialogHost || this.$refs?.root
      const doc = host?.ownerDocument || (typeof document !== 'undefined' ? document : null)
      if (!host || !doc) return
      const preferences = this.translationPreferencesSnapshot()
      const view = (tag, className, text) => {
        const node = doc.createElement(tag)
        node.className = className
        if (text != null) node.textContent = text
        return node
      }

      const backdrop = view('div', 'lark-doc-translation-preferences-backdrop')
      const dialog = view('div', 'lark-doc-translation-preferences-dialog')
      dialog.setAttribute('role', 'dialog')
      dialog.setAttribute('aria-modal', 'true')
      dialog.setAttribute('aria-label', '翻译偏好')

      const header = view('div', 'lark-doc-translation-preferences-header')
      const close = view('button', 'lark-doc-translation-preferences-close', '✕')
      close.type = 'button'
      close.setAttribute('aria-label', '关闭')
      close.addEventListener('click', () => this.closeTranslationPreferences())
      header.append(view('h2', 'lark-doc-translation-preferences-title', '翻译偏好'), close)

      const sectionTitle = view('div', 'lark-doc-translation-preferences-section-title', '翻译显示效果')

      const displayOptions = [
        { value: 'only', label: '仅译文', sample: ['译文'] },
        { value: 'both', label: '原文和译文', sample: ['原文', 'Translation'] },
      ]
      const optionNodes = displayOptions.map(option => {
        const checked = preferences.display === option.value
        const label = view('label', 'lark-doc-translation-preferences-option')
        label.setAttribute('data-display', option.value)
        label.classList.toggle('is-checked', checked)
        const radio = view('input', 'lark-doc-translation-preferences-radio')
        radio.type = 'radio'
        radio.name = 'lark-doc-translation-display'
        radio.value = option.value
        radio.checked = checked
        radio.addEventListener('change', () => { if (radio.checked) this.setTranslationDisplay(option.value) })
        const body = view('div', 'lark-doc-translation-preferences-option-body')
        const sample = view('div', 'lark-doc-translation-preferences-sample')
        option.sample.forEach((line, index) => {
          sample.appendChild(view(
            'div',
            index === 0
              ? 'lark-doc-translation-preferences-sample-line'
              : 'lark-doc-translation-preferences-sample-line lark-doc-translation-preferences-sample-en',
            line,
          ))
        })
        body.append(view('span', 'lark-doc-translation-preferences-option-label', option.label), sample)
        label.append(radio, body)
        return label
      })

      const languageRow = view('button', 'lark-doc-translation-preferences-language-row')
      languageRow.type = 'button'
      const info = view('span', 'lark-doc-translation-preferences-info', 'ⓘ')
      info.setAttribute('aria-hidden', 'true')
      const languageValue = view(
        'span',
        'lark-doc-translation-preferences-language-value',
        DEFAULT_LANGUAGE_LABELS[preferences.defaultLanguage] || preferences.defaultLanguage,
      )
      languageRow.append(
        view('span', 'lark-doc-translation-preferences-language-label', '默认翻译成的语言'),
        info,
        languageValue,
      )

      const divider = view('div', 'lark-doc-translation-preferences-divider')

      const makeSwitch = (label, checked, onChange) => {
        const button = view('button', 'lark-doc-translation-preferences-toggle')
        button.type = 'button'
        button.setAttribute('role', 'switch')
        button.setAttribute('aria-label', label)
        button.setAttribute('aria-checked', String(checked))
        button.addEventListener('click', () => {
          const next = button.getAttribute('aria-checked') !== 'true'
          button.setAttribute('aria-checked', String(next))
          onChange(next)
          this.saveTranslationPreferences()
          this.showDocumentToast?.('✓ 设置成功')
        })
        return button
      }

      const main = view('div', 'lark-doc-translation-preferences-main')
      const autoRow = view('div', 'lark-doc-translation-preferences-auto-row')
      const entry = view('button', 'lark-doc-translation-preferences-auto-entry', '设置需要自动翻译的语言 ›')
      entry.type = 'button'
      const toggle = makeSwitch('自动翻译', preferences.autoTranslate, enabled => {
        this.translationPreferences.autoTranslate = enabled
        if (enabled) main.appendChild(entry)
        else entry.remove()
      })
      autoRow.append(view('span', 'lark-doc-translation-preferences-auto-label', '自动翻译'), toggle)
      main.append(sectionTitle, ...optionNodes, languageRow, divider, autoRow)
      if (preferences.autoTranslate) main.appendChild(entry)
      dialog.append(header, main)

      const openLanguages = event => {
        const trigger = event.currentTarget
        const title = header.firstElementChild
        const back = view('button', 'lark-doc-translation-preferences-back', '‹ 返回')
        back.type = 'button'
        const list = view('div', 'lark-doc-translation-preferences-languages')
        for (const [code, label] of AUTO_TRANSLATION_LANGUAGES) {
          const row = view('div', 'lark-doc-translation-preferences-auto-row', label)
          row.dataset.languageCode = code
          const enabled = this.translationPreferences.autoLanguages[code]
          row.classList.toggle('is-off', !enabled)
          row.appendChild(makeSwitch(label, enabled, checked => {
            this.translationPreferences.autoLanguages[code] = checked
            row.classList.toggle('is-off', !checked)
          }))
          list.appendChild(row)
        }
        back.addEventListener('click', () => {
          this.translationPreferencesPage = 'main'
          back.replaceWith(title)
          list.replaceWith(main)
          trigger.focus()
        })
        this.translationPreferencesPage = 'languages'
        title.replaceWith(back)
        main.replaceWith(list)
        back.focus()
      }
      entry.addEventListener('click', openLanguages)
      languageRow.addEventListener('click', openLanguages)
      backdrop.appendChild(dialog)
      host.appendChild(backdrop)
      dialog.querySelector('input:checked').focus({ preventScroll: true })

      const onKeydown = event => {
        if (event.key === 'Tab' && !this.translationLanguageMenuOpen) {
          const buttons = dialog.querySelectorAll('button')
          const first = buttons[0]
          const end = buttons[buttons.length - 1]
          if (doc.activeElement === (event.shiftKey ? first : end)) {
            event.preventDefault()
            const target = event.shiftKey ? end : first
            target.focus()
          }
          return
        }
        if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
        if (this.translationLanguageMenuOpen) return
        // 确认气泡打开时 Escape 归确认气泡（批 C，FR-622 分层）。
        if (this.translationConfirmOpen) return
        if (!this.translationPreferencesOpen) return
        event.preventDefault()
        event.stopPropagation()
        this.closeTranslationPreferences()
      }
      const onBackdropClick = event => { if (event.target === backdrop) this.closeTranslationPreferences() }
      doc.addEventListener('keydown', onKeydown, true)
      backdrop.addEventListener('click', onBackdropClick)
      this._translationPreferencesEl = backdrop
      this._translationPreferencesCleanup = () => {
        doc.removeEventListener('keydown', onKeydown, true)
        backdrop.removeEventListener('click', onBackdropClick)
        backdrop.remove()
        this._translationPreferencesEl = null
      }
    },

    // ———————————————— 真实 provider 翻译（裁定 6，不伪造） ————————————————
    translationAIProvider() {
      return normalizeAIProvider(this.aiProvider)
    },
    translationNetworkBlocked(provider) {
      if (!provider || provider.kind !== 'endpoint') return false
      const href = this.$refs?.root?.ownerDocument?.defaultView?.location?.href
      return !aiNetworkAllows(provider.endpoint || provider.baseURL, createNetworkPolicy(this.larkDocConfig?.network), href)
    },
    cancelTranslationStreams() {
      const streams = this._translationStreams || []
      this._translationStreams = []
      streams.forEach(stream => { try { stream?.cancel?.() } catch (_) { /* 流已结束时取消失败可忽略。 */ } })
    },
    requestTranslationText(provider, text, language) {
      return new Promise(resolve => {
        let output = ''
        let settled = false
        const finish = result => {
          if (settled) return false
          settled = true
          resolve(result)
          return true
        }
        const callbacks = {
          onStart() {},
          onChunk(chunk) { if (!settled) output += String(chunk ?? '') },
          onDone() {
            const translated = output.trim()
            finish(translated
              ? { ok: true, text: translated }
              : { ok: false, error: TRANSLATION_ERRORS.noOutput })
          },
          onCancelled() { finish({ ok: false, error: TRANSLATION_ERRORS.cancelled }) },
          onError() { finish({ ok: false, error: TRANSLATION_ERRORS.failed }) },
        }
        try {
          const handle = provider.stream({
            action: 'translate',
            text,
            language,
            system: resolveSystemPrompt('translate', language),
            prompt: '请翻译以下内容，只输出译文。',
            range: { from: 0, to: String(text).length, source: 'translation-mode' },
            context: { text, from: 0, to: String(text).length, source: 'translation-mode' },
            ...callbacks,
          })
          const stream = typeof handle === 'function' ? { cancel: handle } : handle
          stream?.done?.catch?.(() => callbacks.onError())
          ;(this._translationStreams || (this._translationStreams = [])).push(stream)
        } catch {
          callbacks.onError()
        }
      })
    },
    async translateTranslationText(text, language) {
      if (!this.translationAllowed()) return { ok: false, error: '' }
      const source = String(text ?? '')
      if (!source.trim()) return { ok: false, error: '' }
      const provider = this.translationAIProvider()
      if (!provider) return { ok: false, error: TRANSLATION_ERRORS.noProvider }
      if (this.translationNetworkBlocked(provider)) return { ok: false, error: TRANSLATION_ERRORS.networkBlocked }
      return this.requestTranslationText(provider, source, language)
    },

    // ———————————————— 双语并列（display='both'，FR-619/625） ————————————————
    registerTranslationBilingual() {
      if (!this.editor || this.editor.isDestroyed || this._translationBilingualKey) return
      const vm = this
      const key = new PluginKey('lark-doc-translation-bilingual')
      this._translationBilingualKey = key
      this.editor.registerPlugin(new Plugin({
        key,
        props: {
          decorations(state) { return vm.translationBilingualDecorations(state) },
        },
      }))
    },
    unregisterTranslationBilingual() {
      if (!this._translationBilingualKey) return
      try {
        if (this.editor && !this.editor.isDestroyed) this.editor.unregisterPlugin?.(this._translationBilingualKey)
      } catch (_) { /* 编辑器已销毁时插件随实例一起释放。 */ }
      this._translationBilingualKey = null
    },
    translationBilingualDecorations(state) {
      if (!this.translationModeOpen) return DecorationSet.empty
      const only = this.translationDisplay() === 'only'
      const map = this._translationBilingualMap || {}
      const decorations = []
      state.doc.descendants((node, pos) => {
        if (!node.isTextblock) return
        const text = node.textContent.trim()
        const translated = text && Object.hasOwn(map, text) ? map[text] : ''
        if (!translated) return
        if (only) {
          decorations.push(Decoration.inline(pos + 1, pos + node.nodeSize - 1, { class: 'lark-doc-translation-source' }))
          decorations.push(Decoration.widget(pos + 1, view => {
            const span = view.dom.ownerDocument.createElement('span')
            span.className = 'lark-doc-translation-only'
            span.textContent = translated
            span.title = text
            return span
          }, { side: -1, key: JSON.stringify([pos, text, translated]) }))
          return
        }
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'lark-doc-translation-pair-source' }))
        decorations.push(Decoration.widget(pos + node.nodeSize, view => {
          const el = view.dom.ownerDocument.createElement('div')
          el.className = 'lark-doc-translation-pair-en'
          el.setAttribute('data-translation-pair', 'en')
          el.setAttribute('contenteditable', 'false')
          el.textContent = translated
          return el
        }, { side: 1, key: `translation-pair:${pos}:${translated}` }))
      })
      return DecorationSet.create(state.doc, decorations)
    },
    dispatchTranslationBilingualRefresh() {
      if (!this.editor || this.editor.isDestroyed || !this._translationBilingualKey) return
      try {
        this.editor.view.dispatch(
          this.editor.state.tr.setMeta(this._translationBilingualKey, true).setMeta('addToHistory', false),
        )
      } catch (_) { /* 视图未就绪时装饰随下一次事务刷新。 */ }
    },
    collectTranslationBlocks() {
      const blocks = []
      const doc = this.editor?.state?.doc
      if (!doc) return blocks
      doc.descendants((node, pos) => {
        if (!node.isTextblock) return
        const text = node.textContent.trim()
        if (text) blocks.push({ pos, text })
      })
      return blocks
    },
    clearTranslationBilingual() {
      this._translationBilingualMap = {}
      this.translationTitleEnglish = ''
      this.clearTranslationComments()
      this.dispatchTranslationBilingualRefresh()
    },
    clearTranslationComments() {
      const translations = this.commentTranslations
      if (!translations) return
      const keys = Object.keys(translations)
      if (!keys.length) return
      if (typeof this.commentDropKey === 'function') keys.forEach(key => this.commentDropKey(translations, key))
      else keys.forEach(key => { delete translations[key] })
    },
    async refreshTranslationBilingual() {
      this.translationInserting = false
      const epoch = (this._translationRequestEpoch || 0) + 1
      this._translationRequestEpoch = epoch
      this.cancelTranslationStreams()
      if (!this.translationModeOpen || (!this.translationPreviewEnabled() && this.translationDisplay() !== 'both')) {
        this.clearTranslationBilingual()
        return
      }
      const language = this.translationLanguage || 'en'
      const title = String(this.localTitle ?? '').trim()
      const blocks = this.collectTranslationBlocks()
      const doc = this.editor?.state.doc, session = this.session
      const authorization = session?._authorizationGeneration, identity = session?._identityGeneration
      const current = () => this._translationRequestEpoch === epoch && this.translationAllowed()
        && this.editor?.state.doc === doc && String(this.localTitle ?? '').trim() === title
        && this.session === session && session?.can?.('canView') !== false
        && session?._authorizationGeneration === authorization && session?._identityGeneration === identity
        && this.translationModeOpen === true
        && (this.translationPreviewEnabled() || this.translationDisplay() === 'both')
        && (this.translationLanguage || 'en') === language
      if (!current()) { this.clearTranslationBilingual(); return }
      const provider = this.translationAIProvider()
      if (!provider || this.translationNetworkBlocked(provider)) {
        this.clearTranslationBilingual()
        this.refreshTopBar?.()
        this.showDocumentToast?.(provider ? TRANSLATION_ERRORS.networkBlocked : TRANSLATION_ERRORS.noProvider)
        return
      }
      if (this.translationPreviewEnabled() && (title || blocks.length)) {
        const label = TRANSLATION_LANGUAGES.find(([code]) => code === language)?.[1]
        if (label) this.showDocumentToast?.('正在翻译为' + label + '...', 'info')
      }
      const [titleResult, blockResults] = await Promise.all([
        title ? this.translateTranslationText(title, language) : Promise.resolve({ ok: false, error: '' }),
        Promise.all(blocks.map(async block => ({ block, result: await this.translateTranslationText(block.text, language) }))),
      ])
      if (!current()) return
      const map = Object.create(null)
      let firstError = ''
      blockResults.forEach(({ block, result }) => {
        if (result.ok) map[block.text] = result.text
        else if (!firstError) firstError = result.error
      })
      await this.refreshTranslationComments(language, current)
      if (!current()) return
      this._translationBilingualMap = map
      this._translationSourceTitle = title
      this.translationTitleEnglish = titleResult.ok ? titleResult.text : ''
      this.dispatchTranslationBilingualRefresh()
      this.refreshTopBar?.()
      if (firstError) this.showDocumentToast?.(firstError)
    },
    async refreshTranslationComments(language, current) {
      const targets = this.collectTranslationCommentTargets()
      if (!this.commentTranslations) this.commentTranslations = {}
      if (!targets.length) {
        this.clearTranslationComments()
        return
      }
      const results = await Promise.all(targets.map(async target => ({
        ...target,
        result: await this.translateTranslationText(target.content, language),
      })))
      if (!current()) return
      if (results.some(item => !item.result.ok)) {
        this.clearTranslationComments()
        return
      }
      const next = {}
      results.forEach(item => { next[item.key] = { source: item.content, content: item.result.text } })
      Object.keys(this.commentTranslations).forEach(key => {
        if (!(key in next)) this.commentDropKey(this.commentTranslations, key)
      })
      results.forEach(item => {
        const value = { source: item.content, content: item.result.text }
        if (typeof this.$set === 'function') this.$set(this.commentTranslations, item.key, value)
        else this.commentTranslations[item.key] = value
      })
    },
    // ———————————————— 批 C：二次确认气泡（FR-622） ————————————————
    insertAllTranslations() {
      if (!this.translationModeOpen || this.translationInserting || !this.translationAllowed()) return false
      if (this.translationConfirmOpen && this._translationConfirmEl) return true
      return this.openTranslationConfirm()
    },
    openTranslationConfirm() {
      if (!this.translationModeOpen || this.translationInserting || !this.translationAllowed()) return false
      this.translationConfirmOpen = true
      this.renderTranslationConfirm()
      this.refreshTopBar?.()
      return true
    },
    closeTranslationConfirm() {
      if (!this.translationConfirmOpen && !this._translationConfirmEl) return
      this.translationConfirmOpen = false
      this.removeTranslationConfirm()
      this.refreshTopBar?.()
    },
    removeTranslationConfirm() {
      const cleanup = this._translationConfirmCleanup
      this._translationConfirmCleanup = null
      if (typeof cleanup === 'function') {
        try { cleanup() } catch (_) { /* 节点已被外部摘除时忽略重复清理。 */ }
      }
      this._translationConfirmEl = null
    },
    renderTranslationConfirm() {
      this.removeTranslationConfirm()
      const host = this.$refs?.overlayHost || this.$refs?.dialogHost || this.$refs?.root
      const doc = host?.ownerDocument || (typeof document !== 'undefined' ? document : null)
      if (!host || !doc) return
      const view = (tag, className, text) => {
        const node = doc.createElement(tag)
        node.className = className
        if (text != null) node.textContent = text
        return node
      }

      const confirm = view('div', 'lark-doc-translation-confirm')
      confirm.setAttribute('role', 'dialog')
      confirm.setAttribute('aria-label', '确定插入全部译文吗？')

      const head = view('div', 'lark-doc-translation-confirm-head')
      const info = view('span', 'lark-doc-translation-confirm-info', 'ⓘ')
      info.setAttribute('aria-hidden', 'true')
      head.append(info, doc.createTextNode(' '), view('span', 'lark-doc-translation-confirm-title', '确定插入全部译文吗？'))

      const layout = view('button', 'lark-doc-translation-confirm-layout', '译文排版：段落对照 ▾')
      layout.type = 'button'
      // 负面要求：点击不弹任何选项/菜单，仅保持气泡不关闭。
      layout.addEventListener('click', event => {
        event.preventDefault()
        event.stopPropagation()
      })

      const actions = view('div', 'lark-doc-translation-confirm-actions')
      const cancel = view('button', 'lark-doc-translation-confirm-cancel', '取消')
      cancel.type = 'button'
      cancel.addEventListener('click', () => {
        this.closeTranslationConfirm()
        this.focusTranslationTrigger('insert-all')
      })
      const insert = view('button', 'lark-doc-translation-confirm-insert', '插入')
      insert.type = 'button'
      insert.addEventListener('click', () => this.confirmTranslationInsert())
      actions.append(cancel, insert)

      confirm.append(head, layout, actions)
      host.appendChild(confirm)
      cancel.focus({ preventScroll: true })

      const onKeydown = event => {
        if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
        // 分层：语言菜单（capture 监听先关）→ 偏好模态 → 确认气泡。
        if (this.translationLanguageMenuOpen) return
        if (this.translationPreferencesOpen) {
          event.preventDefault()
          event.stopPropagation()
          this.closeTranslationPreferences()
          return
        }
        if (!this.translationConfirmOpen) return
        event.preventDefault()
        event.stopPropagation()
        this.closeTranslationConfirm()
        this.focusTranslationTrigger('insert-all')
      }
      const isInsertTrigger = target => typeof target?.closest === 'function'
        && !!target.closest('.lark-doc-translation-insert-all')
      const onOutside = event => {
        if (!this.translationConfirmOpen) return
        if (confirm.contains(event.target)) return
        if (isInsertTrigger(event.target)) return
        this.closeTranslationConfirm()
      }
      doc.addEventListener('keydown', onKeydown, true)
      doc.addEventListener('pointerdown', onOutside, true)
      doc.addEventListener('click', onOutside, true)
      this._translationConfirmEl = confirm
      this._translationConfirmCleanup = () => {
        doc.removeEventListener('keydown', onKeydown, true)
        doc.removeEventListener('pointerdown', onOutside, true)
        doc.removeEventListener('click', onOutside, true)
        confirm.remove()
        this._translationConfirmEl = null
      }
    },

    // ———————————————— 批 C：插入全部译文（FR-623） ————————————————
    confirmTranslationInsert() {
      if (!this.translationConfirmOpen && !this._translationConfirmEl) return false
      this.closeTranslationConfirm()
      return this.performInsertAllTranslations()
    },
    collectTranslationCommentTargets() {
      const targets = []
      const threads = Array.isArray(this.commentThreads) ? this.commentThreads : []
      threads.forEach(thread => {
        if (!thread || thread.tombstone || thread.scope !== 'document') return
        const replies = Array.isArray(thread.replies) ? thread.replies : []
        replies.forEach(reply => {
          const content = typeof reply?.content === 'string' ? reply.content : ''
          if (!reply?.tombstone && content.trim()) targets.push({ key: `${thread.id}:${reply.id}`, content })
        })
      })
      return targets
    },
    async performInsertAllTranslations() {
      if (!this.translationModeOpen || this.translationInserting || !this.translationAllowed()) return false
      if (!this.writable() || this.session?.can?.('canEdit') === false) {
        this.showDocumentToast?.(TRANSLATION_ERRORS.cancelled, 'info')
        return false
      }
      const editor = this.editor
      const doc = editor.state.doc
      const blocks = this.collectTranslationBlocks()
      if (!blocks.length) {
        this.showDocumentToast?.('正文中没有可翻译的文本。', 'info')
        return false
      }
      const epoch = (this._translationRequestEpoch || 0) + 1
      this._translationRequestEpoch = epoch
      this.cancelTranslationStreams()
      this.translationInserting = true
      this.refreshTopBar?.()
      this.showDocumentToast?.('正在插入译文...', 'brand')

      const provider = this.translationAIProvider()
      if (!provider) {
        this.translationInserting = false
        this.showDocumentToast?.(TRANSLATION_ERRORS.noProvider)
        this.refreshTopBar?.()
        return false
      }
      if (this.translationNetworkBlocked(provider)) {
        this.translationInserting = false
        this.showDocumentToast?.(TRANSLATION_ERRORS.networkBlocked)
        this.refreshTopBar?.()
        return false
      }

      const language = this.translationLanguage || 'en'
      const originalTitle = String(this.localTitle ?? '')
      const titleText = originalTitle.trim()
      const commentTargets = this.collectTranslationCommentTargets()

      const [titleResult, blockResults, commentResults] = await Promise.all([
        titleText ? this.translateTranslationText(titleText, language) : Promise.resolve({ ok: false, error: '' }),
        Promise.all(blocks.map(async block => ({
          block,
          result: await this.translateTranslationText(block.text, language),
        }))),
        Promise.all(commentTargets.map(async target => ({
          target,
          result: await this.translateTranslationText(target.content, language),
        }))),
      ])

      if (this._translationRequestEpoch !== epoch || !this.translationModeOpen || !this.translationAllowed()) return false
      // 译文按原文位置插入，等待期间源内容或编辑权变动时不能沿用旧坐标。
      if (this.editor !== editor || !this.writable() || this.session?.can?.('canEdit') === false
        || editor.state.doc !== doc || String(this.localTitle ?? '') !== originalTitle
        || JSON.stringify(this.collectTranslationCommentTargets()) !== JSON.stringify(commentTargets)) {
        this.translationInserting = false
        this.showDocumentToast?.(TRANSLATION_ERRORS.cancelled, 'info')
        return false
      }

      let firstError = ''
      if (titleText && !titleResult.ok) firstError = titleResult.error || TRANSLATION_ERRORS.failed
      if (!firstError) {
        const failedBlock = blockResults.find(item => !item.result.ok)
        if (failedBlock) firstError = failedBlock.result.error || TRANSLATION_ERRORS.failed
      }
      if (!firstError) {
        const failedComment = commentResults.find(item => !item.result.ok)
        if (failedComment) firstError = failedComment.result.error || TRANSLATION_ERRORS.failed
      }
      if (firstError) {
        this.translationInserting = false
        this.showDocumentToast?.(firstError)
        this.refreshTopBar?.()
        return false
      }

      // 全部译文就绪前零写入；至此保存撤销快照，再单步写入。
      const snapshot = {
        title: originalTitle,
        commentTranslations: { ...(this.commentTranslations || {}) },
      }

      const schema = editor.state.schema
      const transaction = editor.state.tr
      const entries = []
      let shift = 0
      blockResults.forEach(({ block, result }) => {
        const node = doc.nodeAt(block.pos)
        if (!node || !node.isTextblock) return
        const originalPos = block.pos + shift
        const originalSize = node.nodeSize
        const paragraph = schema.nodes.paragraph.create(null, schema.text(result.text))
        const englishPos = originalPos + originalSize
        transaction.insert(englishPos, paragraph)
        const englishSize = paragraph.nodeSize
        entries.push({ originalPos, originalSize, englishPos, englishSize, english: result.text })
        shift += englishSize
      })

      // 字数上限等插件可以拒绝事务，正文未写入时保留原预览、标题和评论。
      dispatchIsolatedHistory(editor, transaction)
      if (editor.state.doc === doc) {
        this.translationInserting = false
        this.showDocumentToast?.('正文未能插入译文，请检查字数限制或编辑权限。', 'info')
        return false
      }
      this._translationInsertSnapshot = snapshot
      this._translationInsertEntries = entries
      this.clearTranslationBilingual()

      if (titleText && titleResult.ok) {
        this.localTitle = `${titleText} | ${titleResult.text}`
      }
      if (!this.commentTranslations) this.commentTranslations = {}
      commentResults.forEach(({ target, result }) => {
        const value = { source: target.content, content: result.text }
        if (typeof this.$set === 'function') this.$set(this.commentTranslations, target.key, value)
        else this.commentTranslations[target.key] = value
      })

      this.translationInserting = false
      this.refreshTopBar?.()
      return true
    },

    // ———————————————— 批 C：插入译文装饰插件 + 单步撤销（FR-624） ————————————————
    registerTranslationInsert() {
      if (!this.editor || this.editor.isDestroyed) return
      if (!this._translationInsertKey) {
        const vm = this
        const key = new PluginKey('lark-doc-translation-insert')
        this._translationInsertKey = key
        this.editor.registerPlugin(new Plugin({
          key,
          props: {
            decorations(state) { return vm.translationInsertDecorations(state) },
          },
        }))
      }
      if (!this._translationInsertOnTransaction) {
        const handler = ({ transaction }) => this.handleTranslationInsertTransaction(transaction)
        this._translationInsertOnTransaction = handler
        this.editor.on('transaction', handler)
      }
    },
    unregisterTranslationInsert() {
      if (this._translationInsertKey) {
        try {
          if (this.editor && !this.editor.isDestroyed) this.editor.unregisterPlugin?.(this._translationInsertKey)
        } catch (_) { /* 编辑器已销毁时插件随实例一起释放。 */ }
        this._translationInsertKey = null
      }
      if (this._translationInsertOnTransaction) {
        const handler = this._translationInsertOnTransaction
        this._translationInsertOnTransaction = null
        try { this.editor?.off?.('transaction', handler) } catch (_) { /* 编辑器已销毁时监听随实例释放。 */ }
      }
      this._translationInsertEntries = []
      this._translationInsertSnapshot = null
    },
    translationInsertDecorations(state) {
      const entries = Array.isArray(this._translationInsertEntries) ? this._translationInsertEntries : []
      if (!entries.length) return DecorationSet.empty
      const size = state.doc.content.size
      const decorations = []
      entries.forEach(entry => {
        if (entry.originalPos + entry.originalSize > size || entry.englishPos + entry.englishSize > size) return
        decorations.push(Decoration.node(
          entry.originalPos,
          entry.originalPos + entry.originalSize,
          { class: 'lark-doc-translation-original' },
        ))
        decorations.push(Decoration.node(
          entry.englishPos,
          entry.englishPos + entry.englishSize,
          { class: 'lark-doc-translation-english' },
        ))
        decorations.push(Decoration.widget(entry.englishPos + 1, view => {
          const el = view.dom.ownerDocument.createElement('span')
          el.className = 'lark-doc-translation-ai-note'
          el.setAttribute('contenteditable', 'false')
          el.textContent = TRANSLATION_INSERT_NOTE
          return el
        }, { side: -1, key: `translation-insert-note:${entry.englishPos}:${entry.englishSize}` }))
      })
      return DecorationSet.create(state.doc, decorations)
    },
    dispatchTranslationInsertRefresh() {
      if (!this.editor || this.editor.isDestroyed || !this._translationInsertKey) return
      try {
        this.editor.view.dispatch(
          this.editor.state.tr.setMeta(this._translationInsertKey, true).setMeta('addToHistory', false),
        )
      } catch (_) { /* 视图未就绪时装饰随下一次事务刷新。 */ }
    },
    translationInsertEntriesAlive(doc) {
      const entries = Array.isArray(this._translationInsertEntries) ? this._translationInsertEntries : []
      if (!entries.length || !doc) return false
      return entries.every(entry => {
        if (entry.englishPos >= doc.content.size) return false
        const node = doc.nodeAt(entry.englishPos)
        return !!node && node.isTextblock && node.textContent === entry.english
      })
    },
    handleTranslationInsertTransaction(transaction) {
      if (!transaction || !isHistoryTransaction(transaction)) return
      const meta = translationHistoryMeta(transaction)
      if (!meta || meta.redo !== false) return
      if (!transaction.docChanged) return
      const snapshot = this._translationInsertSnapshot
      if (!snapshot) return
      // 撤销的只是插入之后的后续编辑（英文段仍在）时不回退插入结果。
      if (this.translationInsertEntriesAlive(transaction.doc)) return
      this.restoreTranslationInsertSnapshot(snapshot)
    },
    restoreTranslationInsertSnapshot(snapshot) {
      this._translationInsertSnapshot = null
      this._translationInsertEntries = []
      if (snapshot.title !== undefined) this.localTitle = snapshot.title
      const translations = this.commentTranslations
      if (translations) {
        const previous = snapshot.commentTranslations || {}
        Object.keys(translations).forEach(key => {
          if (!(key in previous)) this.commentDropKey(translations, key)
        })
        Object.keys(previous).forEach(key => {
          if (typeof this.$set === 'function') this.$set(translations, key, previous[key])
          else translations[key] = previous[key]
        })
      }
      this.dispatchTranslationInsertRefresh()
      this.refreshTopBar?.()
    },
  },
}
