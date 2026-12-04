/**
 * calloutColorMixin — 高亮块（callout）工具条、表情选择器、颜色盘，以及通用区块删除辅助。
 * 通过 this.editor、this.writable()、this.run()、this.$refs.root、this.handleRange 与主组件协作；
 * selectionPacingMixin 的 onSelectionUpdate 与主组件的 onDocumentScroll 会调用 updateCalloutTools；deleteBlockRange 也被
 * tableToolsMixin（删表）与 blockMenuMixin（删除区块/剪切）复用。
 * 采用 mixin 而非子组件：工具条与颜色盘模板留在主 SFC，依赖 Vue 2 选项合并语义。
 */
import { closeHistory } from '@tiptap/pm/history'
// 色板常量表（T0-04）：字面色只允许住在 palette.js，组件内一律引用常量。
import {
  TEXT_COLOR_OPTIONS,
  TEXT_BACKGROUND_ROWS,
  DEFAULT_TEXT_COLOR,
  calloutColorOptions,
  calloutDefaults,
} from '../../../ui/palette'
// 正文轨主题广播（T3-01）：色板是整组替换的两套色，必须跟着档位重算。
import { readContentTheme, subscribeContentTheme } from '../themeSignal'
// 表情面板全量（P4-03）：字形 / 中文名 / 9 组分类 / 搜索全部来自 core 的 catalog，
// 面板不再自维护 11 条硬编码；写入侧的归一化与 schema 校验共用同一张表。
import { emojiGlyphs, findEmojiByGlyph } from '../../../core/emoji/lookup'
// 随机与「恢复默认样式」回落到与 schema 一致的 `💡`（02 §654），不再散落字面量。
import { CALLOUT_EMOJI_DEFAULT } from '../../../core/blocks/callout'

// 需求文档 13.4.4：颜色选择器有默认色、最近使用色和恢复默认色；最近使用跨会话保留。
const RECENT_COLORS_STORAGE_KEY = 'lark-doc:recent-colors'
const RECENT_TEXT_COLORS_STORAGE_KEY = 'lark-doc:recent-text-colors'

// 工具条自身宽度（3 个取色 label + 3 个动作按钮各 30px + 5×2 gap + 左右 padding 4）
// 用来把工具条夹在纸张内：夹晚了工具条会被纸张右边缘切掉一截。
const CALLOUT_TOOLS_WIDTH = 190

function readColorList(key, limit = 8) {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) || '[]')
    return Array.isArray(value) ? value.filter((color) => typeof color === 'string' && color).slice(0, limit) : []
  } catch (_) { return [] }
}

function writeColorList(key, colors) {
  try { window.localStorage.setItem(key, JSON.stringify(colors)) } catch (_) { /* 存储不可用时仅保留会话内记录 */ }
}

const readRecentColors = () => readColorList(RECENT_COLORS_STORAGE_KEY)
const writeRecentColors = (colors) => writeColorList(RECENT_COLORS_STORAGE_KEY, colors)

export default {
  data() { return {
    calloutEmojiCatalog: null,
    calloutEmojiOpen: false, calloutEmojiTarget: null, calloutEmojiQuery: '', calloutEmojiRecent: [], calloutToolsPosition: { top: 0, left: 0 },
    // 色板是两套色整组替换，所以只存档位、具体色值由 computed 现算（T3-03）。
    contentTheme: readContentTheme(),
    colorPaletteOpen: '', colorPalettePosition: { top: 0, left: 0 }, colorPaletteRecent: readRecentColors(), textColorRecent: readColorList(RECENT_TEXT_COLORS_STORAGE_KEY),
  } },
  computed: {
    // 色板随正文轨档位整组替换（06 §1.5.1：深纸上是独立一套去饱和暗色）。
    colorPaletteOptions() { return calloutColorOptions(this.contentTheme) },
    calloutDefaultColors() { return calloutDefaults(this.contentTheme) },
    calloutEmojiCategories() { return this.calloutEmojiCatalog?.EMOJI_GROUP_META || [] },
    recentCalloutEmojiItems() {
      return this.calloutEmojiRecent.map((name) => this.calloutEmojiCatalog?.findEmojiByName(name)).filter(Boolean)
    },
    filteredCalloutEmojiItems() {
      const catalog = this.calloutEmojiCatalog
      if (!catalog) return []
      const keyword = this.calloutEmojiQuery.trim()
      return keyword ? catalog.searchEmoji(keyword) : catalog.emojiItems
    },
    colorPaletteTitle() {
      return { textColor: '文字颜色', textBackground: '背景颜色', calloutColor: '高亮块文字颜色', calloutBackground: '高亮块背景颜色', calloutBorder: '高亮块边框颜色' }[this.colorPaletteOpen] || '颜色'
    },
    colorPaletteIsText() { return this.colorPaletteOpen === 'textColor' || this.colorPaletteOpen === 'textBackground' },
    textColorOptions() { return TEXT_COLOR_OPTIONS },
    textBackgroundRows() { return TEXT_BACKGROUND_ROWS },
    activeTextColor() { return this.editor?.getAttributes('textStyle')?.color || '' },
    activeTextBackground() { return this.editor?.getAttributes('textStyle')?.backgroundColor || '' },
    colorPaletteStyle() {
      const width = this.colorPaletteIsText ? 280 : 232
      return { top: `${Math.max(8, Math.min(window.innerHeight - 300, this.colorPalettePosition.top))}px`, left: `${Math.max(8, Math.min(window.innerWidth - width - 8, this.colorPalettePosition.left))}px` }
    },
    activeCalloutVisible() { return this.writable() && !!this.activeCalloutElement() },
    calloutToolsStyle() { return { top: `${this.calloutToolsPosition.top}px`, left: `${this.calloutToolsPosition.left}px` } },
  },
  // mixin 的 created/beforeDestroy 与主组件的钩子合并执行（Vue 2 选项合并），
  // 这里只负责色板的档位订阅；主题广播的观察器全库只有一个（themeSignal）。
  created() {
    this._unsubscribeTheme = subscribeContentTheme(({ theme }) => { this.contentTheme = theme })
  },
  beforeDestroy() {
    if (this._unsubscribeTheme) { this._unsubscribeTheme(); this._unsubscribeTheme = null }
  },
  methods: {
    activeCalloutPosition() {
      if (!this.editor) return null
      const { $from } = this.editor.state.selection
      for (let depth = $from.depth; depth > 0; depth -= 1) {
        if ($from.node(depth).type.name === 'callout') return $from.before(depth)
      }
      return null
    },
    activeCalloutElement() {
      const pos = this.activeCalloutPosition()
      const element = pos === null ? null : this.editor.view.nodeDOM(pos)
      return element instanceof Element ? element : null
    },
    updateCalloutTools() {
      const callout = this.activeCalloutElement()
      const paper = this.$refs.root?.querySelector('.lark-doc-paper')
      if (!callout || !paper || !this.writable()) return
      const rect = callout.getBoundingClientRect()
      const paperRect = paper.getBoundingClientRect()
      this.calloutToolsPosition = { top: Math.max(4, rect.top - paperRect.top - 44), left: Math.max(8, Math.min(paper.clientWidth - CALLOUT_TOOLS_WIDTH, rect.right - paperRect.left - CALLOUT_TOOLS_WIDTH)) }
    },
    // 未设置属性时回落到默认三色（色值集中在 palette.js，模板里不再写字面 hex）。
    calloutColor(name, fallback) { return this.editor?.getAttributes('callout')?.[name] || fallback || this.calloutDefaultColors[name] },
    setCalloutColor(name, value) { if (this.writable() && /^#[0-9a-f]{6}$/i.test(value)) this.run('updateAttributes', 'callout', { [name]: value }) },
    pickRandomCalloutEmoji() { return emojiGlyphs[Math.floor(Math.random() * emojiGlyphs.length)] || CALLOUT_EMOJI_DEFAULT },
    // P0-03：表情搜索/分类的模板级赋值收敛为方法——子组件模板经 ed. 调用，避免 vue/no-mutating-props。
    setCalloutEmojiQuery(value) { this.calloutEmojiQuery = value },
    async toggleCalloutEmoji(anchor, position) {
      if (!anchor?.isConnected || !this.writable() || !this.featureEnabled('callouts')) return
      const previous = this.calloutEmojiTarget || this._calloutEmojiOpening
      this.closeCalloutEmoji()
      if (previous?.anchor === anchor) return
      const doc = this.editor.state.doc, pos = position?.()
      const node = Number.isInteger(pos) && pos >= 0 && pos < doc.content.size ? doc.nodeAt(pos) : null
      if (node?.type.name !== 'callout') return
      const opening = { anchor, position, blockId: node.attrs.blockId, node: node.attrs.blockId ? null : node }
      this._calloutEmojiOpening = opening
      if (!this.calloutEmojiCatalog) {
        try {
          const catalog = await import('../../../core/emoji/catalog')
          if (this._isDestroyed || this._isBeingDestroyed) return
          this.calloutEmojiCatalog = catalog
        } catch (_) {
          if (this._calloutEmojiOpening === opening && !this._isDestroyed) {
            this._calloutEmojiOpening = null
            this.error = '表情暂时无法打开，请重试'
          }
          return
        }
      }
      if (this._calloutEmojiOpening !== opening) return
      this._calloutEmojiOpening = null
      if (!this.writable() || this.editor.state.doc !== doc || this.calloutEmojiPosition(opening) === null) return
      this.calloutEmojiQuery = ''
      this.calloutEmojiTarget = opening
      this.calloutEmojiOpen = true
    },
    calloutEmojiPosition(target = this.calloutEmojiTarget) {
      if (!target?.anchor.isConnected || !this.editor || this.editor.isDestroyed) return null
      const pos = target?.position?.()
      const doc = this.editor.state.doc
      if (!Number.isInteger(pos) || pos < 0 || pos >= doc.content.size) return null
      const node = doc.nodeAt(pos)
      return node?.type.name === 'callout' && (target.blockId ? node.attrs.blockId === target.blockId : node === target.node) ? pos : null
    },
    closeCalloutEmoji(restoreFocus = false) {
      const anchor = this.calloutEmojiTarget?.anchor
      this._calloutEmojiOpening = null
      this.calloutEmojiOpen = false
      this.calloutEmojiTarget = null
      this.calloutEmojiQuery = ''
      if (restoreFocus && anchor?.isConnected) anchor.focus({ preventScroll: true })
    },
    /**
     * 点图标 → 写进 callout 的 emoji 属性。**面板不关**（02 §16 ③ 实测：可以连续换几个再关），
     * Esc / 点外部由 overlayDismissMixin 收尾；图标写的是字形，最近列表记的是名字（落库形态）。
     */
    setCalloutEmoji(emoji) {
      const pos = this.calloutEmojiPosition()
      if (!this.writable() || pos === null) return
      const { state, dispatch } = this.editor.view
      const node = state.doc.nodeAt(pos)
      if (node.attrs.emoji !== emoji) {
        const tr = state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, emoji })
        if (!this.calloutEmojiTarget.blockId) this.calloutEmojiTarget.node = tr.doc.nodeAt(pos)
        dispatch(tr)
      }
      const item = findEmojiByGlyph(emoji)
      if (item) this.calloutEmojiRecent = [item.value, ...this.calloutEmojiRecent.filter(value => value !== item.value)].slice(0, 8)
    },
    toggleColorPalette(target, event) {
      if (!this.writable()) return
      // hover 已打开时点击不关闭（飞书行为：hover 弹窗靠移开鼠标关闭）。
      this.cancelPopupHoverClose('color')
      if (this.colorPaletteOpen === target) {
        if (!this._paletteHoverOpened || !this.colorPaletteIsText) this.colorPaletteOpen = ''
        return
      }
      this._paletteHoverOpened = false
      const rect = event?.currentTarget?.getBoundingClientRect?.()
      this.colorPaletteOpen = target
      this.colorPalettePosition = { top: (rect?.bottom || 80) + 6, left: rect?.left || 16 }
    },
    addRecentColor(value) {
      if (!value) return
      this.colorPaletteRecent = [value, ...this.colorPaletteRecent.filter(color => color !== value)].slice(0, 8)
      writeRecentColors(this.colorPaletteRecent)
    },
    addRecentTextColor(value) {
      if (!value) return
      this.textColorRecent = [value, ...this.textColorRecent.filter(color => color !== value)].slice(0, 8)
      writeColorList(RECENT_TEXT_COLORS_STORAGE_KEY, this.textColorRecent)
    },
    applyColorPalette(value, targetOverride) {
      if (!this.writable()) return
      const target = targetOverride || this.colorPaletteOpen
      if (target === 'textColor') {
        value ? this.run('setColor', value) : this.run('unsetColor')
        this.appliedTextStyle.textColor = value || DEFAULT_TEXT_COLOR
      } else if (target === 'textBackground') {
        this.applyTextBackground(value)
      } else if (target === 'calloutColor') this.run('updateAttributes', 'callout', { color: value || null })
      else if (target === 'calloutBackground') this.run('updateAttributes', 'callout', { backgroundColor: value || null })
      else if (target === 'calloutBorder') this.run('updateAttributes', 'callout', { borderColor: value || null })
      if (this.colorPaletteIsText) this.addRecentTextColor(value)
      else this.addRecentColor(value)
      this.colorPaletteOpen = ''
    },
    resetColorPalette() { this.applyColorPalette('') },
    // 恢复默认色：同时清掉文字颜色与背景高亮（需求 13.4.4）。
    resetTextColors() {
      if (!this.writable()) return
      this.restoreSelection()
      this.editor.chain().focus().unsetColor().unsetBackgroundColor().unsetHighlight().run()
      this.appliedTextStyle.textColor = DEFAULT_TEXT_COLOR
      this.appliedTextStyle.backgroundColor = 'transparent'
      this.colorPaletteOpen = ''
    },
    deletePreviousBlockOnBackspace() {
      if (!this.writable()) return false
      const { selection } = this.editor.state
      const { $from } = selection
      if (!selection.empty || $from.depth !== 1 || $from.parent.type.name !== 'paragraph' || $from.parentOffset !== 0) return false
      const index = $from.index(0)
      const previous = index > 0 ? $from.node(0).child(index - 1) : null
      if (!previous || !['table', 'columns'].includes(previous.type.name)) return false
      return this.deleteBlockRange({ from: $from.posAtIndex(index - 1, 0), to: $from.posAtIndex(index, 0), parentDepth: 0 })
    },
    resetCalloutStyle() { if (this.writable()) this.run('updateAttributes', 'callout', { backgroundColor: null, borderColor: null, color: null, emoji: CALLOUT_EMOJI_DEFAULT }) },
    deleteActiveCallout() {
      if (!this.writable()) return
      const { $from } = this.editor.state.selection
      for (let depth = $from.depth; depth > 0; depth -= 1) {
        if ($from.node(depth).type.name !== 'callout') continue
        const from = $from.before(depth)
        const to = $from.after(depth)
        this.deleteBlockRange({ from, to })
        this.closeCalloutEmoji()
        this.handleRange = null
        return
      }
    },
    deleteBlockRange(range) {
      if (!this.writable() || !range) return false
      const wasRootTail = (range.parentDepth || 0) === 0 && range.to >= this.editor.state.doc.content.size
      this.editor.view.dispatch(closeHistory(this.editor.state.tr))
      const tr = this.editor.state.tr.delete(range.from, range.to)
      if (!tr.doc.content.size || (wasRootTail && tr.doc.lastChild?.type.name !== 'paragraph')) {
        const paragraph = this.editor.schema.nodes.paragraph?.createAndFill()
        if (paragraph) tr.insert(tr.doc.content.size, paragraph)
      }
      this.editor.view.dispatch(tr)
      this.$nextTick(() => this.focus())
      return true
    },
  },
}
