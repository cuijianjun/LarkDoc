/** Full-document presentation wiring. Closed presentations never scan or clone the document. */
import { createLazyView } from '../../../ui/lazy'

export default {
  watch: {
    slides() { this.refreshStage() },
    localTitle() { if (this.slides) this.refreshStage() },
    editor(value, previous) { if (value !== previous && this.slides) this.exitSlides(true, false) },
    session(value, previous) { if (value !== previous && this.slides) this.exitSlides(true, false) },
    'session.documentId'() { if (this.slides) this.exitSlides(true, false) },
    documentId() { if (this.slides) this.exitSlides(true, false) },
    larkDocConfig: { deep: true, handler() { if (this.slides) this.refreshStage() } },
  },
  methods: {
    mountStage() {
      if (this._stageUi || !this.$refs.stageHost) return
      this._stageUi = createLazyView(() => import('../../../ui/stage'), 'createSlideStage', {
        host: this.$refs.stageHost,
        handlers: {
          onExit: () => this.exitSlides(),
          onImageError: () => { this.error = '图片预览暂时无法打开，请重试' },
          onImageComment: typeof this.openImageComments === 'function' ? (...args) => { if (!this.versionPreviewPageId) this.openImageComments(...args) } : undefined,
        },
      }, { onError: () => {
        this.exitSlides()
        this.error = '演示界面暂时无法打开，请重试'
      } })
      this.refreshStage()
    },
    destroyStage() {
      this.exitSlides(true, false)
      this._stageUi?.destroy()
      this._stageUi = null
    },
    buildStageState() {
      if (!this.slides) return { open: false }
      if (!this.presentationCurrent()) { this.exitSlides(true, false); return { open: false } }
      const images = []
      const { editor } = this._presentation
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'image') images.push({ ...node.attrs, pos })
      })
      const title = this.versionPreviewPageId
        ? this.versionPreview?.document?.title || this.versionPreviewPageLabel
        : this.localTitle
      return { open: true, title: title || '文档', source: editor.view.dom, images: this.versionPreviewPageId ? [] : images,
        // Read live policy even before the framework's configuration watcher runs.
        getNetwork: () => this.larkDocConfig?.network,
        isCurrent: () => this.presentationCurrent(),
      }
    },
    refreshStage() { this._stageUi?.update(this.buildStageState()) },
  },
}
