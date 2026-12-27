/**
 * colorPaletteUiMixin — 颜色面板（字色 / 高亮块两态）的原生化接线层（阶段 5 批次 5G）。
 *
 * 与 `toolbarUiMixin` / `tableToolsUiMixin` 同一套范式：DOM 由 `src/ui/colorPalette.js`
 * 建，本 mixin 只做「把状态算成一份 state → 推给 UI」，业务判断全留在
 * `calloutColorMixin`（`toggleColorPalette` / `applyColorPalette` / `resetTextColors` /
 * `resetColorPalette`）与 `toolbarMenusMixin`（hover 开合的 160ms 收敛）里。
 *
 * 四条接线要点：
 *
 * 1. **`open` 就是原模板 `v-if` 的两个条件**：`colorPaletteOpen` 且非只读。
 *    `readingModeMixin` 的 `OVERLAY_FLAGS` 在只读切换时会把 `colorPaletteOpen` 清空，
 *    所以「解除只读不自动弹回来」是既有行为，别在这里补开。
 * 2. **`activeTextColor` / `activeTextBackground` 读的是编辑器实时 state**
 *    （`getAttributes('textStyle')`），computed 不会触发 watcher —— 面板开着时要靠
 *    主组件的 `onTransaction` / `onSelectionUpdate` 显式 `refreshColorPalette()`。
 * 3. **推荐色随正文轨整组替换**（`contentTheme`，T3-03），最近色两条各自整体替换
 *    （`textColorRecent` / `colorPaletteRecent` 都是赋值新数组），所以四个 watch 都够。
 * 4. **hover 只转发不决策**：`onEnter` / `onLeave` 直接转给 `cancelPopupHoverClose` /
 *    `scheduleColorPaletteClose`。定时器只许有一份（在 `toolbarMenusMixin`），这里再攒
 *    一个就会两处各管一半。
 */
import { createLazyView } from '../../../ui/lazy'
import { COMPACT_TEXT_BACKGROUND_ROWS, COMPACT_TEXT_BACKGROUND_ROWS_DARK, COMPACT_TEXT_COLOR_OPTIONS_DARK, MOBILE_TEXT_COLOR_OPTIONS } from '../../../ui/palette'

export default {
  watch: {
    colorPaletteOpen() { this.refreshColorPalette() },
    // 只读切换时色板要立刻消失（`v-if` 的第二个条件）。
    effectiveReadonly() { this.refreshColorPalette() },
    // 色板定位（top/left 整体替换），开合与重定位都从这里下来。
    colorPalettePosition: { deep: true, handler() { this.refreshColorPalette() } },
    // 推荐色随档位整组替换。
    contentTheme() { this.refreshColorPalette() },
    textColorRecent() { this.refreshColorPalette() },
    colorPaletteRecent() { this.refreshColorPalette() },
  },
  methods: {
    /** 挂载（由主组件 `mounted` 调用；面板默认关着，首次 `render` 就是空操作）。 */
    mountColorPalette() {
      if (this._colorPaletteUi) return
      const host = this.$refs.colorPaletteHost
      if (!host) return
      this._colorPaletteUi = createLazyView(() => import('../../../ui/colorPalette'), 'createColorPalette', {
        host,
        handlers: {
          // 字色 A 字传 `'textColor'`、背景格与「最近」传 `'textBackground'`、
          // 高亮块推荐色**不传**（由 `colorPaletteOpen` 决定三个 callout* 目标）。
          onApply: (value, target) => this.applyColorPalette(value, target),
          onResetText: () => this.resetTextColors(),
          onResetPalette: () => this.resetColorPalette(),
          onEnter: () => this.cancelPopupHoverClose('color'),
          onLeave: () => this.scheduleColorPaletteClose(),
          onBack: () => this.backFromMobileColors?.(),
        },
      }, { onError: () => { this.error = '界面暂时无法打开，请关闭后重试' } })
      const root = this.$refs.root
      if (root?.nodeType === 1 && typeof MutationObserver === 'function') {
        this._selectionPaletteThemeObserver = new MutationObserver(() => {
          if (this.colorPaletteOpen && this.colorPalettePosition.selection) this.refreshColorPalette()
        })
        this._selectionPaletteThemeObserver.observe(root, { attributes: true, attributeFilter: ['data-content-theme'] })
      }
      this.refreshColorPalette()
    },
    buildColorPaletteState() {
      const open = !!this.colorPaletteOpen && !this.effectiveReadonly
      if (!open) return { open: false }
      // 两态子树完全不同：字色态给 letters + rows，高亮块态给 options。
      // 不给的那几组传空数组，`src/ui/colorPalette.js` 的区块指纹会自己跳过重建。
      const isText = this.colorPaletteIsText
      const compactSelection = isText && this.compactHeader && !this.isNarrowViewport
        && this.colorPalettePosition.selection
      const selectionAnchor = this.colorPalettePosition.selection
        ? this._bubbleUi?.el?.querySelector('.lark-doc-color') : null
      const dark = this.$refs.root?.getAttribute('data-content-theme') === 'dark'
      const letters = compactSelection ? (dark ? COMPACT_TEXT_COLOR_OPTIONS_DARK : MOBILE_TEXT_COLOR_OPTIONS) : this.textColorOptions
      const rows = compactSelection ? (dark ? COMPACT_TEXT_BACKGROUND_ROWS_DARK : COMPACT_TEXT_BACKGROUND_ROWS) : this.textBackgroundRows
      return {
        open: true,
        isText,
        compactSelection,
        selectionAnchor,
        title: this.colorPaletteTitle,
        style: this.colorPaletteStyle,
        letters: isText ? letters : [],
        activeText: isText ? this.activeTextColor : '',
        rows: isText ? rows : [],
        activeBackground: isText ? this.activeTextBackground : '',
        recentText: this.textColorRecent,
        recent: this.colorPaletteRecent,
        options: isText ? [] : this.colorPaletteOptions,
      }
    },
    refreshColorPalette() {
      if (!this._colorPaletteUi) return
      this._colorPaletteUi.update(this.buildColorPaletteState())
    },
    destroyColorPalette() {
      if (!this._colorPaletteUi) return
      this._selectionPaletteThemeObserver?.disconnect()
      this._selectionPaletteThemeObserver = null
      this._colorPaletteUi.destroy()
      this._colorPaletteUi = null
    },
  },
}
