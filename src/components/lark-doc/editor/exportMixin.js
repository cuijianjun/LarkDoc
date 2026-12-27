/**
 * 导出设置弹窗（P6b-04 导出线）—— 弹窗开关、三档切换、导出派发、toast、canExport 闸门。
 *
 * 规格：requirements/04 §4.6.7②（三档同壳 720×215）/ ③（交互闭环）/ ④（提交后 toast 与下载）。
 *
 * 五条负结论（别实现）：
 *   1. **评论来自当前文档的真实 Provider**。缺失或读取失败明确拒绝该档位，
 *      不把正文文件冒称为包含评论；只读权限仍允许有 canExport 的用户导出。
 *   2. **点「取消」零请求**（§4.6.7③ 实测 `creates=0`）：`cancelExport` 只关弹窗，
 *      不碰 utils/export 里任何一个函数，不发 fetch、不生成 Blob。
 *   3. **无权限不隐藏入口**：只置灰（`canExport` 为假 → 按钮 disabled、点击直接 return），
 *      权限判断一律 `session.can('canExport')`，**不自判角色、不读 user 对象**
 *      （authorization.js 的注释：能力集合是服务端最终判断）。
 *   4. **toast 不显示进度、不变「导出成功」**（§4.6.7④）：处理中保持同一文案
 *      「正在导出文档」，落盘后**自行消失**。所以这里没有「成功/失败」两种 toast。
 *   5. **不在这里做格式实现**：markdown/docx/pdf 三个产物全部由 utils/export/index.js
 *      产出，本 mixin 只负责「取文档 → 取文件名 → 派发 → 收 toast」。
 *
 * 为什么三档共用一个 mixin 而不是三个：
 *   规格明写「三档共用同一个弹窗壳，只有标题与选项文案不同」，壳一分为三就会各自
 *   长出一套默认值与派发分支，切档时极易出现「默认项残留上一档的值」——这正是
 *   §4.6.7② 红字强调「默认不是全量」想避免的问题。所以档位定义收进 EXPORT_FORMATS
 *   一张表，打开弹窗时**按档重设默认值**，从不继承上一次的选择。
 */
import { safeFileName } from '../../../utils/export/fileName.js'
import { isExportEnabled } from '../larkDocConfig'
import { createOutputAuditEvent, evaluateOutputPolicy } from '../../../core/policy/output'
import { projectCapabilityUi } from '../../../core/policy/capability'
import { versionReadScope } from '../../../core/versioning/types'
import { createExportInteraction } from './exportInteraction'

/**
 * 三档定义。顺序 = 「更多 → 下载为」二级菜单的实测顺序（Word / PDF / Markdown，
 * §4.6.7① 的 y=418/452/486）。
 *
 * `defaultScope` 是 §4.6.7② 红字：PDF/Word 默认「仅正文」，Markdown 默认「仅文本」。
 */
export const EXPORT_FORMATS = Object.freeze([
  {
    id: 'word',
    label: 'Word',
    extension: 'docx',
    defaultScope: 'contentOnly',
    options: [
      { value: 'withComments', label: '导出正文及评论' },
      { value: 'contentOnly', label: '仅正文' },
    ],
  },
  {
    id: 'pdf',
    label: 'PDF',
    extension: 'pdf',
    defaultScope: 'contentOnly',
    options: [
      { value: 'withComments', label: '导出正文及评论' },
      { value: 'contentOnly', label: '仅正文' },
    ],
  },
  {
    id: 'markdown',
    label: 'Markdown',
    extension: 'md',
    defaultScope: 'textOnly',
    options: [
      { value: 'textOnly', label: '仅文本（不含图片和附件）' },
      { value: 'all', label: '所有内容' },
    ],
  },
])

/** 提交后的 toast 文案（§4.6.7④：处理中与成功都是这一句，且不变文案）。 */
export const EXPORT_TOAST_TEXT = '正在导出文档'

/** 拿不到标题时的文件名兜底（utils/export/index.js 的 safeFileName 也兜一层，这里再兜一次只为展示）。 */
export const EXPORT_FILE_NAME_FALLBACK = 'document'

function formatDefOf(id) {
  for (let i = 0; i < EXPORT_FORMATS.length; i += 1) {
    if (EXPORT_FORMATS[i].id === id) return EXPORT_FORMATS[i]
  }
  return null
}

// Preserve original dynamic module paths, namespace/error identity and request timing.
const loadExportModule = () => import(/* webpackChunkName: "import-export" */ '../../../utils/export/index.js')
const loadRemoteConversionModule = () => import(/* webpackChunkName: 'remote-conversion' */ '../../../utils/remoteConversion')
const exportInteraction = /*#__PURE__*/ createExportInteraction({ EXPORT_FORMATS, EXPORT_TOAST_TEXT, isExportEnabled, createOutputAuditEvent, evaluateOutputPolicy, loadExportModule, loadRemoteConversionModule })

export default {
  data() {
    return {
      /** 弹窗开关。三档共用这一个开关，档位看 `exportFormat`。 */
      exportOpen: false,
      /** 当前档位 id（'' = 未开）。 */
      exportFormat: '',
      /** 内容范围选项值。打开弹窗时按档重设为该档默认值，不继承上次选择。 */
      exportScope: '',
      /** 提交后的顶部提示条文案；空串 = 不显示。 */
      exportToast: '',
      /** 派发中：只用于挡住重复点击，不用于显示进度（见负结论 4）。 */
      exportBusy: false,
      exportRoute: '',
      exportGeneration: 0,
      exportPendingOperationId: '',
      exportPendingFormat: '',
      exportPendingFileName: '',
      outputAuditEvents: [],
    }
  },
  computed: {
    /** 与评论/版本同一套视觉投影；`exportCanExport` 仍是唯一的布尔闸门。 */
    exportCapabilityState() {
      return projectCapabilityUi(this.session, 'canExport')
    },
    /**
     * 权限闸门。与 `effectiveReadonly` 同口径：拿不到 session 时视为「无权可证」→ 放行，
     * 而不是一律置灰 —— 编辑器在纯展示 demo 里经常没有 session。
     */
    exportCanExport() {
      if (this._exportDisposed) return false
      if (!this.session || typeof this.session.can !== 'function') return true
      return !!this.session.can('canView') && !!this.session.can('canExport')
    },
    /** 当前档位定义；未开 / 未知档返回 null，模板靠它整块 v-if。 */
    exportFormatDef() {
      return formatDefOf(this.exportFormat)
    },
    /** 弹窗标题：`导出 X 设置`（§4.6.7② 三档差异表）。 */
    exportPanelTitle() {
      const def = this.exportFormatDef
      return def ? `导出 ${def.label} 设置` : (this.exportOpen ? '下载为' : '')
    },
    /** 两个 radio 的文案，顺序恒为「选项1 / 选项2」。 */
    exportScopeOptions() {
      const def = this.exportFormatDef
      if (!def) return []
      if (this.exportRoute === 'remote') return [{ value: def.id === 'markdown' ? 'all' : 'contentOnly', label: '已保存的不可变版本正文（不含评论）' }]
      return this.versionPreviewPageId ? def.options.filter(option => option.value !== 'withComments') : def.options
    },
    /** 实际生效的范围值：没选过就用该档默认值。 */
    exportScopeValue() {
      const def = this.exportFormatDef
      if (!def) return ''
      for (let i = 0; i < def.options.length; i += 1) {
        if (def.options[i].value === this.exportScope) return this.exportScope
      }
      return def.defaultScope
    },
    /** 置灰态：无权限或正在派发。渲染层只加 disabled 类，**不隐藏**（负结论 3）。 */
    exportSubmitDisabled() {
      return !this.exportCanExport || this.exportBusy
    },
    exportRouteDescription() {
      if (this.exportRoute === 'remote') return '由文档服务导出已保存的不可变版本；未确认的任务只能查询。'
      return this.versionPreviewPageId ? '使用当前选中的已存版本在浏览器导出或打印。' : '使用当前正文在浏览器导出或打印。'
    },
    exportRemoteAvailable() {
      const provider = this.remoteExportProvider()
      return !!provider && ['requestExport', 'queryConversion', 'downloadConversion'].every(name => typeof provider[name] === 'function' && typeof this.session?.[name] === 'function')
    },
    /** 导出文件名（不含扩展名）：取编辑器标题，空标题回落到常量。 */
    exportFileBaseName() {
      const title = this.versionPreviewPageId
        ? this.versionPreviewPageLabel || this.versionPreview?.document?.title
        : this.localTitle || this.title || ''
      return safeFileName(title || EXPORT_FILE_NAME_FALLBACK)
    },
  },
  watch: {
    editor() { this.checkExportContext() },
    session() { this.checkExportContext() },
    documentId() { this.checkExportContext() },
    'session.documentId'() { this.checkExportContext() },
    larkDocConfig: { deep: true, handler() { this.checkExportContext() } },
  },
  mounted() {
    // Esc 挂 window 捕获阶段：根元素那句 `@keydown.esc="closeOverlay"` 是冒泡监听，
    // 这里先手 + `stopPropagation`，弹窗开时才不会被 closeOverlay 的互斥链顺手收掉
    // 别的浮层（overlayDismissMixin 不认识导出弹窗，别去改那个共享文件）。
    window.addEventListener('keydown', this.onExportKeydown, true)
  },
  beforeDestroy() {
    this._exportDisposed = true
    this.invalidateExportContext()
    this.clearRemoteExport()
    this._exportSessionStops?.forEach(stop => stop())
    this._exportSessionStops = []
    window.removeEventListener('keydown', this.onExportKeydown, true)
  },
  methods: {
    canExportSavedVersion(format) {
      if (!this.versionPageReady || !this.exportCanExport || !isExportEnabled(this.larkDocConfig)) return false
      const remote = this.remoteExportProvider()
      if (remote && !this.exportRemoteAvailable) return false
      if (!remote) {
        const preview = this.versionPreview
        if (!this.versionPreviewPageId || preview?.id !== this.versionPreviewPageId) return false
        const current = versionReadScope(this.session)
        if (preview.readScope !== current) {
          // 企业宿主会复核同一不可变版本。已变更的权限可重验，文档、版本服务和身份仍需一致。
          if (typeof this.session?.getProvider?.('authorization')?.authorizeExport !== 'function') return false
          try {
            const scope = JSON.parse(preview.readScope)
            const expected = JSON.parse(current)
            if (!Array.isArray(scope) || scope.length !== expected.length ||
              scope.some((value, index) => index !== 2 && value !== expected[index])) return false
          } catch { return false }
        }
      }
      const formats = this.larkDocConfig?.importExport?.exportFormats
      return EXPORT_FORMATS.some(def => (!format || def.id === format) &&
        (!Array.isArray(formats) || formats.includes(def.id === 'pdf' ? 'print' : def.extension)) &&
        evaluateOutputPolicy(this.session?.getProvider?.('security')?.policy, !remote && def.id === 'pdf' ? 'print' : 'download').allowed)
    },
    // —— 开关 ——
    openExportFormatPicker() {
      if (!this.exportCanExport) return
      this.exportFormat = ''
      this.exportScope = ''
      this.exportRoute = this.remoteExportProvider() ? 'remote' : 'local'
      this.exportOpen = true
    },
    /** 打开某一档。无权限直接 return（置灰态的第二次保险）。 */
    openExportDialog(format, returnFocus = null) {
      if (!this.exportCanExport) return
      const def = formatDefOf(format)
      if (!def) return
      if (this.versionPreviewPageId && !this.canExportSavedVersion(def.id)) return
      this.exportRoute = this.versionPreviewPageId ? (this.remoteExportProvider() ? 'remote' : 'local')
        : this.exportOpen && this.exportRoute ? this.exportRoute : this.remoteExportProvider() ? 'remote' : 'local'
      this.exportFormat = def.id
      this.exportScope = this.exportRoute === 'remote' && def.id === 'markdown' ? 'all' : def.defaultScope
      if (!this.exportOpen) this._exportReturnFocus = returnFocus
      this.exportOpen = true
    },
    closeExportDialog() {
      this.exportOpen = false
      this._exportReturnFocus = null
    },
    /** 点「取消」：只关弹窗，**零请求**（负结论 2）。 */
    cancelExport() {
      this._remoteExportViewGeneration = (this._remoteExportViewGeneration || 0) + 1
      this.invalidateExportContext(!this._activeExport)
      this.exportToast = ''
      this.closeExportDialog()
    },
    /** 切 radio：纯前端状态，不发请求（§4.6.7③）。 */
    selectExportScope(value) {
      if (this.versionPreviewPageId && !this.exportScopeOptions.some(option => option.value === value)) return
      this.exportScope = value
    },
    onExportKeydown(event) {
      if (!this.exportOpen) return
      if (event.key !== 'Escape' && event.key !== 'Esc') return
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      event.stopPropagation()
      this.cancelExport()
    },
    remoteExportProvider() {
      if ((this.larkDocConfig || this.editorConfig)?.importExport?.browserOnlyExport === true) return null
      const provider = this.session?.getProvider?.('versioning')
      return provider && (provider.isRemote === true || provider.requiresDurableConfirmation === true || ['requestExport', 'queryConversion', 'downloadConversion'].some(name => typeof provider[name] === 'function')) ? provider : null
    },
    clearRemoteExport() {
      this.exportGeneration += 1
      if (this._activeExport) this.exportBusy = false
      if (!this._exportContext) this.exportToast = ''
      this._activeExport = null
      this._pendingExportOwner = null
      this.exportPendingOperationId = ''; this.exportPendingFormat = ''; this.exportPendingFileName = ''
    },
    bindRemoteExportSession() {
      const session = this.session
      if (this._exportBoundSession === session) return
      this._exportSessionStops?.forEach(stop => stop())
      if (this._exportBoundSession) this.clearRemoteExport()
      this._exportBoundSession = session
      this._exportSessionStops = ['comments-reset', 'provider-changed'].map(name => session?.on?.(name, value => {
        if (this.session === session && (name === 'comments-reset' ? value !== 'authorization-required' : value?.name === 'versioning')) this.clearRemoteExport()
      })).filter(stop => typeof stop === 'function')
    },
    checkExportContext() {
      if (this._activeExport && !this._activeExport.owner() || this._pendingExportOwner && !this._pendingExportOwner()) this.clearRemoteExport()
      if (this._exportContext && !this._exportContext.current()) this.invalidateExportContext()
    },
    invalidateExportContext(clearStatus = true) {
      const context = this._exportContext
      this._exportContext = null
      this._exportGeneration = (this._exportGeneration || 0) + 1
      context?.stop()
      context?.cleanup?.()
      if (clearStatus) { this.exportBusy = false; this.exportToast = '' }
    },
    /** 关掉 toast（宿主想手动收时用；正常路径走「落盘后自行消失」）。 */
    hideExportToast() {
      this.exportToast = ''
    },
    ...exportInteraction.methods,
  },
}
