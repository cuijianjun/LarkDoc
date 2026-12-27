/** 默认原生 DOM 渲染器；编辑器行为由无框架宿主装配现有纯 JavaScript 模块。 */
import { Editor } from '@tiptap/core'
import { createLarkDocExtensions } from '../components/lark-doc/extensions'
import { sanitizeHTML, createBlockId, collectHeadingEntries, headingOutlineText } from '../components/lark-doc/documentOperations'
import { isAbortError, normalizeUploader } from '../core/media/upload'
import { normalizeVditorHtml } from '../legacy'
import { createEditorController } from '../editor/EditorController'
import { createNativeEditorHost } from '../editor/nativeEditorHost'
import { createLarkDocConfig, resolveMediaOptions, isCommandEnabled, isBlockActionEnabled } from '../components/lark-doc/larkDocConfig'
import { applyMediaHtmlMode } from '../core/media/htmlMode'
import { createWorkspaceState, createWorkspaceController } from '../workspace/WorkspaceController'
import { createWorkspace } from '../ui/workspace'
import { iconNode } from '../ui/icon'
import { createWorkspaceShell } from '../ui/workspaceShell'
import { createEditorUiRegistry } from '../ui/editorUiRegistry'
import { createWorkspaceViewState } from '../core/workspace/workspace-view-state'
import { createNetworkPolicy } from '../networkPolicy'
import { evaluateOutputPolicy } from '../core/policy/output'
import { LARGE_DOCUMENT_SIZE } from '../editor/documentStats'
import { getTransactionMetadata, TRANSACTION_ORIGINS } from '../core/transactionMetadata'

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Runtime config patches preserve omitted sections while replacing supplied sections. */
function mergeConfigPatch(current, patch) {
  const base = isPlainObject(current) ? current : {}
  const source = isPlainObject(patch) ? patch : {}
  return { ...base, ...source }
}

function prepareHTML(content, format) {
  const legacy = normalizeVditorHtml(content, { force: format === 'vditor', skip: format === 'html' })
  return { ...legacy, html: sanitizeHTML(legacy.html) }
}

function createImageResolver(props, getHost, onCallbackError) {
  let input
  let provider
  let generation = 0
  const active = new Set()
  const resumeOwner = createBlockId()
  let owner = null, ownerStops = []
  const captureOwner = host => {
    const session = host.session, editor = host.editor, source = props.uploader || props.uploadImage
    const scope = () => JSON.stringify([host.documentId, props.documentId, session?.documentId, session?.user?.id ?? props.user?.id,
      session?._identityGeneration, session?._privateIdentityGeneration, session?._authorizationGeneration])
    const key = scope()
    return { session, documentId: session?.documentId ?? props.documentId ?? null,
      current: () => getHost() === host && !host._isDestroyed && !host._isBeingDestroyed && host.nativeScopeValid !== false
        && session === host.session && !session?._destroyed && editor === host.editor && !editor?.isDestroyed
        && source === (props.uploader || props.uploadImage) && key === scope() }
  }
  const resolve = async (file, context = {}) => {
    const host = getHost()
    if (!host.writable() || !isCommandEnabled(host.larkDocConfig, 'image', 'images')) return null
    if (owner && !owner.current()) resolve.cancelAll('context-change')
    const next = props.uploader || props.uploadImage
    if (!provider || next !== input) {
      const normalized = normalizeUploader(next, { limits: null })
      active.forEach(controller => controller.abort('uploader-change'))
      if (provider && provider !== input) provider.clearResume()
      input = next
      provider = normalized
    }
    if (!owner) {
      const scope = owner = captureOwner(host)
      const retire = () => { if (owner === scope && !scope.current()) resolve.cancelAll('identity-change') }
      ownerStops = typeof scope.session?.on === 'function'
        ? ['comments-reset', 'capabilities', 'identity'].map(name => scope.session.on(name, retire)) : []
    }
    const current = generation, operationOwner = owner, operationProvider = provider
    const controller = new AbortController()
    const isCurrent = () => {
      if (current !== generation || owner !== operationOwner) return false
      if (!operationOwner.current()) { resolve.cancelAll('context-change'); return false }
      return !controller.signal.aborted && host.writable() && isCommandEnabled(host.larkDocConfig, 'image', 'images')
    }
    const onAbort = () => controller.abort(context.signal.reason || 'placeholder-removed')
    if (context.signal?.aborted) onAbort()
    else context.signal?.addEventListener('abort', onAbort, { once: true })
    active.add(controller)
    try {
      const uploaded = await operationProvider.upload(file, {
        ...context,
        signal: controller.signal,
        source: context.source || 'select',
        documentId: operationOwner.documentId,
        // The existing provider cache key supports a scope. Never share an old
        // identity's resumable chunks, including with externally owned providers.
        resumeScope: JSON.stringify([resumeOwner, current, context.resumeScope ?? null]),
        limits: { maxSize: host.effectiveImageMaxSize },
        onCallbackError: error => { if (isCurrent()) return onCallbackError(error) },
      })
      if (!isCurrent()) return null
      return { src: uploaded.url, attchId: uploaded.attchId == null ? null : String(uploaded.attchId) }
    } catch (error) {
      if (isAbortError(error) || !isCurrent()) return null
      throw error
    } finally {
      context.signal?.removeEventListener('abort', onAbort)
      active.delete(controller)
    }
  }
  resolve.cancelAll = reason => {
    generation += 1
    owner = null
    ownerStops.splice(0).forEach(stop => stop?.())
    const host = getHost()
    host?.editor?.storage.imageUploadTasks?.cancelAll(reason)
    host?._imageUploadErrorOff?.()
    if (host) host._imageUploadErrorOff = null
    active.forEach(controller => controller.abort(reason))
    if (provider && provider !== input) provider.clearResume()
  }
  resolve.generation = () => generation
  return resolve
}

export function createDomRenderer() {
  return {
    name: 'dom-migration',
    mount({ element, props = {}, on = {} }) {
      if (!element || typeof element.appendChild !== 'function') throw new Error('dom renderer 需要普通 DOM 宿主')
      const shell = createWorkspaceShell(element.ownerDocument || document)
      const viewWindow = shell.root.ownerDocument.defaultView
      const editorUiRegistry = createEditorUiRegistry()
      let destroyed = false
      let renderScheduled = false
      let editor = null
      let editorController = null
      let workspaceController = null
      let workspaceUi = null
      let importConfirmation = null
      let instance = null
      let runtime
      let snapshotAbort = null
      let contentChangePending = false
      let largeDocumentModel = null
      let largeDocumentViewport = null
      let largeDocumentReader = null
      let largeDocumentDoc = null
      let largeDocumentFailedDoc = null
      let largeDocumentProjection = null
      let flatDocumentProjection = null
      let largeDocumentProjectionLoading = null
      let largeDocumentProjectionChecked = false
      let largeDocumentPendingDoc = null
      let largeDocumentReadTimer = null
      let largeDocumentReadAbort = null
      let readProjectionSelection = null
      const prepareProjectionSelection = ({ editor: current, nextState, transaction }) => {
        if (!current.storage.larkDoc?.pagedImport && current.storage.larkDoc?.pagedView?.isDocument(nextState.doc)) { current.storage.larkDoc.pagedView.prepareSelection(); return }
        if (destroyed || current.storage.larkDoc?.pagedImport || !largeDocumentProjection || nextState.doc.content.size <= LARGE_DOCUMENT_SIZE
          || largeDocumentProjection === current.storage.larkDoc?.pagedView
          || nextState.doc === current.state.doc && nextState.selection.eq(current.state.selection)) return
        largeDocumentProjection.prepareSelection(readProjectionSelection(nextState.selection, transaction))
      }
      let largeDocumentViewportFrame = null
      let largeDocumentRuntimeTransactionFrame = null
      let blockHandleVisibilityScheduled = false
      const refreshBlockHandleVisibility = () => {
        if (destroyed || blockHandleVisibilityScheduled) return
        blockHandleVisibilityScheduled = true
        Promise.resolve().then(() => {
          blockHandleVisibilityScheduled = false
          if (!destroyed) documentHost.syncBlockHandleVisibility()
        })
      }
      let changeAbort = null, changeGeneration = 0
      const requestRender = () => {
        if (destroyed || renderScheduled) return
        renderScheduled = true
        Promise.resolve().then(() => { renderScheduled = false; if (!destroyed && workspaceUi) render() })
      }
      const refreshLargeDocumentViewport = () => {
        if (!largeDocumentViewport) return
        if (largeDocumentViewportFrame != null) return
        const refresh = () => {
          largeDocumentViewportFrame = null
          if (!destroyed) largeDocumentViewport?.refresh()
        }
        if (typeof viewWindow.requestAnimationFrame === 'function') largeDocumentViewportFrame = viewWindow.requestAnimationFrame(refresh)
        else largeDocumentViewportFrame = setTimeout(refresh, 16)
      }
      const refreshRuntimeTransaction = () => {
        if (!documentHost?.editor) return
        const largeDocument = documentHost.editor.state.doc.content.size > LARGE_DOCUMENT_SIZE
        if (!largeDocument) {
          runtime.transaction()
          return
        }
        if (largeDocumentRuntimeTransactionFrame != null) return
        const refresh = () => {
          largeDocumentRuntimeTransactionFrame = null
          if (!destroyed && documentHost?.editor) runtime.transaction()
        }
        if (typeof viewWindow.requestAnimationFrame === 'function') largeDocumentRuntimeTransactionFrame = viewWindow.requestAnimationFrame(refresh)
        else largeDocumentRuntimeTransactionFrame = setTimeout(refresh, 16)
      }
      // 顶栏标题与正文首个 H1 是同一份数据的两个视图；写入一侧时压住另一侧回写。
      let syncingTitleHeading = false
      const firstVisibleHeading = doc => {
        if (!doc) return null
        return collectHeadingEntries(doc).find(entry => entry.level === 1 && !entry.hidden) || null
      }
      const setFirstHeadingText = text => {
        if (!editor || editor.isDestroyed || workspaceController?.isReadonly()) return false
        const entry = firstVisibleHeading(editor.state.doc)
        if (!entry || headingOutlineText(entry.node) === text) return false
        const from = entry.pos + 1, to = from + entry.node.content.size
        syncingTitleHeading = true
        try { editor.view.dispatch(editor.state.tr.insertText(text, from, to)) }
        finally { syncingTitleHeading = false }
        return true
      }
      // 只有改动完全落在首个 H1 的文字区间里才算「用户改了标题」；
      // 插模板、setContent、协同/导入会动到区间外，不能据此改标题。
      const firstHeadingTextEdited = transaction => {
        if (!transaction.docChanged) return false
        const entry = firstVisibleHeading(transaction.before)
        if (!entry) return false
        const from = entry.pos + 1, to = from + entry.node.content.size
        return transaction.steps.length > 0 && transaction.steps.every(step =>
          typeof step.from === 'number' && typeof step.to === 'number' && step.from >= from && step.to <= to)
      }
      const emit = (name, payload, entry) => {
        if (destroyed) return
        if (name === 'workspace-import') return workspaceUi?.requestImport(payload)
        if (name === 'workspace-import-format') return workspaceUi?.requestImportFormat(payload)
        if (name === 'workspace-export') return workspaceController?.exportDocument(payload)
        if (name === 'update:title') {
          if (workspaceController?.setTitle(payload) && !props.independentTitle) setFirstHeadingText(String(payload == null ? '' : payload))
        }
        if (name === 'mode-change') {
          if (payload.readonly) resolveImageFile.cancelAll('readonly')
          runtime.state.effectiveReadonly = payload.readonly
        }
        if (name === 'ai-request' && typeof on[name] !== 'function') {
          const commentLayer = documentHost._panelsUi?.comment?.el
          const drawerOpen = commentLayer?.isConnected && commentLayer.classList.contains('is-reference-drawer')
          const resumeAssistant = drawerOpen && payload === 'chat' && state.aiOpen
          if (entry === 'desktop-toolbar' && state.aiOpen) workspaceController?.closeAI()
          else if (!resumeAssistant) {
            if (payload === 'document-chat') {
              if (shell.root.dataset.themePreset === 'feishu' && documentHost.contentCopyAllowed()) workspaceController?.openSelectionAI(true)
            }
            else if (payload?.action === 'image') workspaceController?.openImageAI(payload.image)
            else if (payload?.action === 'chat') workspaceController?.openSelectionAI()
            else if (payload === 'chat') {
              workspaceController?.startAI('chat', { openOnly: true, explicitSubmit: entry === 'desktop-toolbar' })
            }
            else workspaceController?.startAI(typeof payload === 'string' ? payload : payload?.action || 'rewrite')
          }
          if (drawerOpen && state.aiOpen) documentHost.toggleCommentSidebar()
        }
        const result = typeof on[name] === 'function' ? on[name](payload) : undefined
        requestRender()
        return result
      }
      // 视频块外部工具条的「分享 / 评论」是纯 DOM NodeView，够不到 Vue $emit；
      // 冒泡的 lark-doc:file-action 在这里转成同一个 emit('file-action') 出口给宿主。
      const onFileAction = (event) => {
        event.stopPropagation()
        if (event.detail?.action === 'copyLink') {
          if (isBlockActionEnabled(state.editorConfig, 'copyLink') && documentHost.session?.can?.('canCopy') !== false && evaluateOutputPolicy(documentHost.session?.getProvider?.('security')?.policy, 'copy').allowed) {
            void documentHost.copyBlockLink({ from: event.detail.pos })
          }
          return
        }
        emit('file-action', event.detail || {})
      }
      shell.root.addEventListener('lark-doc:file-action', onFileAction)
      const resetLargeDocumentLayout = () => {
        if (largeDocumentViewportFrame != null) {
          if (typeof viewWindow.cancelAnimationFrame === 'function') viewWindow.cancelAnimationFrame(largeDocumentViewportFrame)
          else clearTimeout(largeDocumentViewportFrame)
          largeDocumentViewportFrame = null
        }
        if (largeDocumentRuntimeTransactionFrame != null) {
          if (typeof viewWindow.cancelAnimationFrame === 'function') viewWindow.cancelAnimationFrame(largeDocumentRuntimeTransactionFrame)
          else clearTimeout(largeDocumentRuntimeTransactionFrame)
          largeDocumentRuntimeTransactionFrame = null
        }
        if (largeDocumentReadTimer != null) viewWindow.clearTimeout(largeDocumentReadTimer)
        largeDocumentReadTimer = null
        largeDocumentReadAbort?.abort()
        largeDocumentReadAbort = null
        largeDocumentViewport?.destroy()
        largeDocumentViewport = null
        largeDocumentProjection?.setActive(false)
        largeDocumentModel = null
        largeDocumentDoc = null
        largeDocumentFailedDoc = null
        largeDocumentPendingDoc = null
        shell.root.removeAttribute('data-ld-segment-count')
        shell.root.removeAttribute('data-ld-segment-blocks')
        editor?.view.dom.removeAttribute('data-ld-segment-count')
        editor?.view.dom.removeAttribute('data-ld-segment-blocks')
      }
      const scheduleLargeDocumentLayout = () => {
        const doc = editor?.state?.doc
        const paged = editor?.storage.larkDoc?.pagedView
        const pagedDocument = doc && paged?.isDocument(doc)
        if (pagedDocument && largeDocumentProjection !== paged) {
          flatDocumentProjection = largeDocumentProjection
          flatDocumentProjection?.setActive(false)
          largeDocumentViewport?.destroy(); largeDocumentViewport = null
          largeDocumentProjection = paged
          paged.setWindowCallback(nodes => { refreshBlockHandleVisibility(); documentHost.syncTableClip(nodes) })
          editor.storage.larkDoc.projection = paged
        } else if (!pagedDocument && largeDocumentProjection === paged) {
          paged?.setActive(false)
          largeDocumentProjection = flatDocumentProjection
          editor.storage.larkDoc.projection = flatDocumentProjection
        }
        const large = !!doc && doc.content.size > LARGE_DOCUMENT_SIZE
        shell.root.classList.toggle('lark-doc-large-document', large)
        // Keep the existing segment model for block-heavy documents; only
        // the large-character threshold activates the DOM render window.
        if (!large && (pagedDocument || !doc || doc.childCount <= 128)) {
          resetLargeDocumentLayout()
          return
        }
        // During a locked import the DOM observer maintains the window. Avoid
        // two extra synchronous layout/selection reads for every appended page.
        if (!editor.storage.larkDoc?.pagedImport || !editor.view.dom.classList.contains('lark-doc-segment-layout')) largeDocumentProjection?.setActive(large)
        if (large && !pagedDocument && !largeDocumentProjectionChecked && !largeDocumentProjectionLoading && largeDocumentFailedDoc !== doc) {
          largeDocumentProjectionLoading = import('../editor/segmentedDocumentModel').then(tools => {
            if (destroyed || !editor || editor.storage.larkDoc?.pagedView?.isDocument(editor.state.doc)) return
            readProjectionSelection = tools.createProjectionSelectionReader(editor.view)
            largeDocumentProjection = tools.createLargeDocumentProjection({ editorDom: editor.view.dom,
              onRenderWindowChange: nodes => {
                if (destroyed) return
                // A prepared selection must finish before hover cleanup can dispatch.
                refreshBlockHandleVisibility()
                documentHost.syncTableClip(nodes)
                documentHost.updateCommentLayerBounds?.()
              },
              initialActive: editor.state.doc.content.size > LARGE_DOCUMENT_SIZE,
              getSelectionNodes: () => readProjectionSelection(editor.state.selection) })
            editor.storage.larkDoc.projection = largeDocumentProjection
            largeDocumentProjectionChecked = true
            largeDocumentProjection?.setActive(editor.state.doc.content.size > LARGE_DOCUMENT_SIZE)
          }).catch(error => {
            if (!destroyed) { largeDocumentFailedDoc = editor?.state.doc; emit('error', error) }
          }).finally(() => { largeDocumentProjectionLoading = null })
        }
        if (editor.storage.larkDoc?.pagedImport) return
        if (largeDocumentDoc === doc && largeDocumentModel) return
        if (largeDocumentFailedDoc === doc) return
        if (largeDocumentPendingDoc === doc) return
        if (largeDocumentReadTimer != null) viewWindow.clearTimeout(largeDocumentReadTimer)
        largeDocumentReadAbort?.abort()
        const abort = new AbortController()
        largeDocumentReadAbort = abort
        largeDocumentPendingDoc = doc
        largeDocumentReadTimer = viewWindow.setTimeout(async () => {
          largeDocumentReadTimer = null
          const current = () => !destroyed && !abort.signal.aborted && !!editor && editor.state.doc === doc
          try {
            if (!await documentHost._backgroundGate.wait(current)) return
            const tools = await import('../editor/segmentedDocumentModel')
            if (!current()) return
            largeDocumentReader ||= tools.createSegmentedDocumentReader()
            const model = await largeDocumentReader.create(pagedDocument ? paged.logicalDocument(doc) : doc, { signal: abort.signal, waitForBackground: () => documentHost._backgroundGate.wait(current) })
            if (!model || !current()) return
            largeDocumentModel = model
            largeDocumentDoc = doc
            largeDocumentViewport?.destroy()
            if (!pagedDocument) largeDocumentViewport = tools.createLargeDocumentViewportController({ editorDom: editor.view.dom, model, viewWindow })
            shell.root.setAttribute('data-ld-segment-count', String(model.segmentCount))
            shell.root.setAttribute('data-ld-segment-blocks', String(model.segmentBlocks))
          } catch (error) {
            if (current()) { largeDocumentFailedDoc = doc; emit('error', error) }
          } finally {
            if (largeDocumentPendingDoc === doc) largeDocumentPendingDoc = null
          }
        }, 120)
      }
      const resolveImageFile = createImageResolver(props, () => runtime.host, error => emit('error', error))
      runtime = createNativeEditorHost({
        shell, props, state: createWorkspaceState(props), emit, onChange: requestRender, resolveImageFile,
      })
      const { host: documentHost, state } = runtime
      documentHost.restoreMode()
      const host = {
        getEditor: () => editor,
        getHTML: () => editorController?.getHTML() || '',
        getJSON: () => editorController?.getJSON() || null,
        getText: () => editorController?.getText() || '',
        getDocumentAccess: () => ({
          getTitle: () => state.title,
          isReadonly: () => documentHost.effectiveReadonly,
          prepareContent: (...args) => editorController.prepareContent(...args),
          applyPreparedContent: (...args) => editorController.applyPreparedContent(...args),
        }),
        setContent: (content, options) => editorController?.setContent(content, options) || false,
        setContentAsync: (content, options) => editorController?.setContentAsync(content, options) || Promise.resolve(false),
        setReadonly: readonly => { if (readonly) resolveImageFile.cancelAll('readonly'); return editorController?.setReadonly(readonly) || false },
        focus: () => editorController?.focus(),
        focusTemplateSearch: () => workspaceUi?.focusTemplateSearch(),
        writable: () => documentHost.writable(),
        emit,
        confirm: message => typeof viewWindow.confirm === 'function' ? viewWindow.confirm(message) : true,
        confirmImport: async (message, details) => {
          const { createImportConfirmation } = await import('../ui/dialogs')
          if (destroyed) return false
          importConfirmation?.destroy()
          const dialog = importConfirmation = createImportConfirmation({ host: shell.panelHost, message, ...details })
          try { return await dialog.result }
          finally { if (importConfirmation === dialog) importConfirmation = null }
        },
        getWindow: () => viewWindow,
        getNavigator: () => viewWindow.navigator,
        getAIProvider: () => props.aiProvider,
        focusImageAI: () => { requestRender(); Promise.resolve().then(() => { if (!destroyed) workspaceUi?.focusImageAI() }) },
        getTheme: () => shell.root._larkDocTheme?.getTheme?.() || null,
        setTheme: (theme, contentTheme, preset) => shell.root._larkDocTheme?.setTheme?.(theme, contentTheme, preset) || null,
        hydrateOutline: outline => documentHost.hydrateOutline(outline),
        refreshOutline: () => documentHost.refreshDocumentState(null, false),
        bindAITransaction: handler => editor?.on('transaction', handler),
        unbindAITransaction: handler => editor?.off('transaction', handler),
        addBeforeUnload: handler => viewWindow.addEventListener('beforeunload', handler),
        removeBeforeUnload: handler => viewWindow.removeEventListener('beforeunload', handler),
        nextTick: callback => documentHost.$nextTick(callback),
        documentApi: null,
      }
      workspaceController = createWorkspaceController({ state, props, host })
      workspaceController.initializeSession()
      const renderNow = action => (...args) => { const result = action(...args); runtime.flush(); render(); return result }
      const workspaceHandlers = {
        onLoadError: () => { state.notice = '面板暂时无法打开，请关闭后重试' },
        setMaxLength: value => { state.editorConfig.limits.maxLength = value },
        save: () => workspaceController.save(true),
        applyTemplate: value => workspaceController.applyTemplate(value),
        importDocument: event => workspaceController.importDocument(event),
        exportDocument: value => workspaceController.exportDocument(value),
        toggleHistory: () => workspaceController.toggleHistory(),
        openSaveVersion: renderNow(() => { documentHost.closeMoreMenu(); documentHost.openSaveVersion(documentHost.$refs.moreButton) }),
        openVersionHistory: renderNow(() => { documentHost.closeMoreMenu(); documentHost.openVersionPanel() }),
        openCommentHistory: renderNow(() => { documentHost.closeMoreMenu(); documentHost.closeHeaderMenu(); documentHost.openCommentHistory() }),
        closeTemplate: () => workspaceController.closeTemplatePicker(),
        setTemplateQuery: value => { state.templateQuery = value },
        chooseTemplate: id => workspaceController.chooseTemplate(id),
        closeHistory: () => { state.historyOpen = false; workspaceController.focus() },
        createSnapshot: () => workspaceController.createSnapshot(),
        restoreSnapshot: id => workspaceController.restoreSnapshot(id),
        restoreLegacyDraft: () => workspaceController.restoreLocalDraft({ legacy: true }),
        exportLegacyDraft: () => workspaceController.exportLegacyDraft(),
        closeAI: () => workspaceController.closeAI(),
        removeAIImage: () => workspaceController.removeAIImage(),
        removeAIReference: () => workspaceController.removeAIReference(),
        setAIContext: value => { state.aiContextScope = value; workspaceController.resetAIPreview() },
        setAIAction: value => workspaceController.switchAIAction(value),
        setAISourceLanguage: value => { state.aiSourceLanguage = value; workspaceController.resetAIPreview() },
        setAILanguage: value => { state.aiLanguage = value; workspaceController.resetAIPreview() },
        setAIPrompt: value => { state.aiPrompt = value },
        isAIChatCurrent: epoch => {
          const scope = state.aiSelectionChat ? workspaceController._aiChatScope
            : state.aiImageChat ? workspaceController._aiImageScope : workspaceController._aiOwnerScope
          return !destroyed && state.aiOpen && state.aiChatEpoch === epoch && workspaceController.aiChatScopeValid(scope)
        },
        startAI: () => workspaceController.generateAIPreview(),
        stopAI: () => workspaceController.stopAI(),
        sendAIChat: () => workspaceController.sendAIChat(),
        copyAIPreview: () => workspaceController.copyAIPreview(),
        acceptAI: mode => workspaceController.acceptAI(mode),
        regenerateAI: () => workspaceController.regenerateAI(),
        acceptReviewIssue: issue => workspaceController.acceptReviewIssue(issue),
        ignoreReviewIssue: id => workspaceController.ignoreReviewIssue(id),
        applyAIProposal: () => workspaceController.applyAIProposal(),
        cancelAIProposal: () => { state.aiProposal = null },
        clearNotice: expected => { if (!expected || state.notice === expected) state.notice = '' },
      }
      workspaceUi = createWorkspace({ headerHost: shell.actionsHost, panelHost: shell.panelHost, noticeHost: shell.noticeHost, handlers: workspaceHandlers })
      documentHost._workspaceFileActions = workspaceUi.fileActions
      const errorText = shell.root.ownerDocument.createTextNode('')
      const closeError = shell.root.ownerDocument.createElement('button')
      closeError.type = 'button'
      closeError.setAttribute('aria-label', '关闭错误')
      closeError.textContent = '×'
      closeError.addEventListener('click', () => { state.error = '' })
      shell.error.append(errorText, closeError)
      const reopenOutline = shell.root.ownerDocument.createElement('button')
      reopenOutline.type = 'button'
      reopenOutline.className = 'lark-doc-outline-reopen'
      reopenOutline.setAttribute('aria-label', '展开目录')
      reopenOutline.setAttribute('data-tooltip', '展开目录')
      reopenOutline.appendChild(iconNode('outline-expand', 18))
      reopenOutline.addEventListener('click', () => {
        if (!documentHost.outlineAvailable) return
        state.outlineOpen = true
        documentHost.$nextTick(() => shell.outlineHost.querySelector('.lark-doc-outline-heading button')?.focus({ preventScroll: true }))
      })
      shell.outlineHost.parentNode.insertBefore(reopenOutline, shell.outlineHost)

      const render = () => {
        if (destroyed) return
        runtime.flush()
        runtime.bindSession()
        workspaceController.checkInitialization?.()
        workspaceController.syncImageAI()
        documentHost.syncTranslationPermission()
        const projected = createWorkspaceViewState(state, props)
        const persistenceTarget = workspaceController.persistenceTarget()
        if (state.historyOpen) workspaceController.checkSnapshotOwner()
        const localDraftAvailable = projected.persistenceEnabled && persistenceTarget.kind === 'local' && Boolean(persistenceTarget.key)
        const templateItems = state.templateItems || []
        const query = String(state.templateQuery || '').trim().toLocaleLowerCase()
        const moreActionsVisible = workspaceUi.update({
          ...projected,
          headerVisible: state.editorConfig.layout.headerVisible || state.editorConfig.layout.documentActions === 'separate',
          headerActionsInMore: state.editorConfig.layout.headerActionsInMore,
          fullscreen: state.fullscreen,
          versionCanCreate: documentHost.versionCanSave,
          localDraftAvailable,
          localSnapshotsAvailable: state.editorConfig.features.history !== false &&
            (localDraftAvailable || projected.persistenceEnabled && persistenceTarget.kind === 'provider'),
          compactHeader: documentHost.compactHeader,
          commentHistoryAvailable: documentHost.commentCanViewHistory?.() === true,
          maxLength: state.editorConfig.limits.maxLength,
          maxLengthOptions: state.maxLengthOptions,
          saveStatus: state.saveStatus,
          storageError: state.storageError,
          readonly: documentHost.effectiveReadonly,
          importing: state.importing,
          persistenceLabel: workspaceController.persistenceLabel(),
          persistenceCaveat: workspaceController.persistenceCaveat(),
          maxSnapshots: state.editorConfig.limits.maxSnapshots,
          templateOptions: [{ value: '', label: '模板' }].concat(templateItems.map(item => ({ value: item.id, label: item.label }))),
          templateOpen: state.templateOpen,
          templateQuery: state.templateQuery,
          filteredTemplates: query ? templateItems.filter(item => `${item.label} ${item.title} ${item.id}`.toLocaleLowerCase().includes(query)) : templateItems,
          historyOpen: state.historyOpen,
          snapshots: state.snapshots,
          aiOpen: state.aiOpen,
          aiImageChat: state.aiImageChat,
          aiDocumentChat: !!state.aiDocumentChat,
          aiCanRetry: !!workspaceController._aiLastChat,
          aiImage: state.aiImage,
          aiImageAvailable: !!workspaceController.getAIAdapter()?.supportsImages,
          aiServiceAvailable: !!workspaceController.getAIChatAdapter(),
          aiActions: state.editorConfig.features.translation === false ? state.aiActions.filter(item => item.value !== 'translate') : state.aiActions,
          aiSourceLanguage: state.aiSourceLanguage,
          aiContextOptions: state.aiContextOptions,
          aiContextScope: state.aiContextScope,
          aiContextSummary: state.aiContextSummary,
          aiRunning: state.aiRunning,
          aiAction: state.aiAction,
          aiLanguageOptions: state.aiLanguageOptions,
          aiLanguage: state.aiLanguage,
          aiPrompt: state.aiPrompt,
          aiMessages: state.aiMessages,
          aiStatus: state.aiStatus,
          aiPreview: state.aiPreview,
          aiReviewIssues: state.aiReviewIssues,
          aiProposal: state.aiProposal,
          aiError: state.aiError,
          aiReplaceDisabled: !!(state.aiBudgetExceeded && state.aiGeneratedAction !== 'title'),
        })
        const hasFileActions = workspaceUi.fileActions.el.childElementCount > 0
        if (documentHost._moreHeaderActionsVisible !== moreActionsVisible || documentHost._hasFileActions !== hasFileActions) {
          documentHost._moreHeaderActionsVisible = moreActionsVisible
          documentHost._hasFileActions = hasFileActions
          documentHost.refreshToolbar()
          documentHost.scheduleToolbarFit()
        }
        const readonly = documentHost.effectiveReadonly
        state.effectiveReadonly = readonly
        shell.paper.style.display = state.slides ? 'none' : ''
        shell.root.classList.toggle('lark-doc-slides', state.slides)
        shell.root.classList.toggle('lark-doc-fullscreen', !!state.fullscreen)
        shell.root.classList.toggle('lark-doc-reading', documentHost.isReadMode)
        shell.root.classList.toggle('lark-doc-has-image-ai', !!(state.aiOpen && (state.aiImageChat || state.aiSelectionChat)))
        shell.root.classList.toggle('lark-doc-mode-suggest', state.mode === 'suggest')
        shell.root.classList.toggle('lark-doc-titlebar-fixed', !!state.editorConfig.layout.titleBarFixed)
        shell.root.classList.toggle('lark-doc-toolbar-fixed', !!state.editorConfig.layout.toolbarFixed)
        shell.root.classList.toggle('lark-doc-dom-migration-ready', !!editor)
        ;['standard', 'wide', 'full'].forEach(mode => shell.root.classList.toggle(`lark-doc-width-${mode}`, state.widthMode === mode))
        shell.root.setAttribute('data-interaction-mode', documentHost.interactionMode)
        shell.root.setAttribute('data-interaction-reason', documentHost.interactionReason)
        shell.root.setAttribute('data-title', state.title || '')
        shell.statusSummary.textContent = `${state.wordCount}${documentHost.effectiveMaxLength > 0 ? ` / ${documentHost.effectiveMaxLength}` : ''} 字 · ${state.outline.length} 个标题`
        shell.statusHint.textContent = readonly ? '仅阅读' : '输入 / 快速插入'
        shell.modeToastText.textContent = state.modeToast
        shell.modeToast.hidden = !state.modeToast
        errorText.textContent = state.error
        shell.error.hidden = !state.error
        shell.dropLine.style.display = state.dropPosition === null ? 'none' : ''
        shell.root.classList.toggle('is-image-file-dragging', state.dropPosition !== null && !state.dragging)
        shell.dropLine.style.top = `${state.dropLineTop}px`
      }
      const refreshChange = transaction => {
        scheduleLargeDocumentLayout()
        if (editor?.state.doc.content.size > LARGE_DOCUMENT_SIZE) documentHost._backgroundGate.touch()
        documentHost.scheduleDocumentState(transaction)
        if (workspaceController.initializingContent) return
        const remote = props.collab?.isRemoteTransaction?.(transaction) || getTransactionMetadata(transaction)?.origin === TRANSACTION_ORIGINS.REMOTE
        snapshotAbort?.abort()
        const attributesOnly = transaction?.getMeta && (transaction.getMeta('larkDocBlockIds') || transaction.getMeta('larkDocIndentNormalized'))
        // Attribute normalization can invalidate an in-flight user snapshot.
        // Keep that user's publication owed, without publishing standalone metadata changes.
        if (attributesOnly && !contentChangePending) return
        if (!attributesOnly) contentChangePending = true
        clearTimeout(state.pendingChangeTimer)
        changeAbort?.abort()
        const generation = ++changeGeneration
        const delay = state.editorConfig.performance.changeDebounce
        const publish = () => {
          if (destroyed || !editorController) return
          const doc = editor.state.doc
          const deliver = snapshot => {
            if (!snapshot || destroyed || generation !== changeGeneration || editor.state.doc !== doc) return
            const payload = { ...snapshot, html: applyMediaHtmlMode(snapshot.html, resolveMediaOptions(state.editorConfig)) }
            contentChangePending = false
            state.html = snapshot.html
            if (!remote) workspaceController.queueSave()
            emit('update', payload)
            emit('change', payload)
          }
          // Explicit zero-debounce hosts retain synchronous notifications.
          // Large debounced changes use the existing cached cooperative codec.
          if (delay > 0 && (doc.content.size > LARGE_DOCUMENT_SIZE || doc.childCount > 128)) {
            const abort = changeAbort = new AbortController()
            editorController.getSnapshotAsync({ signal: abort.signal, media: resolveMediaOptions(state.editorConfig) }).then(snapshot => {
              if (!abort.signal.aborted) deliver(snapshot)
            }).catch(error => { if (!destroyed && !abort.signal.aborted) emit('error', error) })
          } else deliver({ html: editorController.getHTML(), json: editorController.getJSON(), text: editorController.getText() })
        }
        state.pendingChangeTimer = delay > 0 ? setTimeout(publish, delay) : null
        if (!delay) publish()
      }
      function mediaAction(action) {
        const session = documentHost.session, handler = documentHost.onDocumentAction
        const identity = session?._privateIdentityGeneration, auth = session?._authorizationGeneration
        const documentId = session?.documentId, actorId = session?.user?.id
        const current = () => !destroyed && !!actorId && !!documentId && session === documentHost.session &&
          !session._destroyed && session.documentId === documentId && session.user?.id === actorId &&
          session._privateIdentityGeneration === identity && session._authorizationGeneration === auth &&
          session.can('canView') && shell.root.dataset.themePreset === 'feishu' && handler === documentHost.onDocumentAction &&
          typeof handler === 'function' && Array.isArray(handler.supportedActions) && handler.supportedActions.includes(action)
        const allowed = () => current() && (action === 'convert-image'
          ? documentHost.writable() && isCommandEnabled(state.editorConfig, 'image', 'images')
          : documentHost.featureEnabled('files') && (action === 'video-comment' ? documentHost.commentAllowed('create')
            : session.can('canCopy') && evaluateOutputPolicy(session.getProvider('security')?.policy, 'copy').allowed &&
              (action !== 'video-ai' || documentHost.featureEnabled('ai'))))
        if (!allowed()) return null
        return async (pos, node) => {
          if (!allowed() || documentHost.editor?.state.doc.nodeAt(pos) !== node) return
          try {
            if (await handler({ action, pos, documentId, actorId, blockId: node.attrs.blockId }) !== false) return
          } catch { /* 只提示失败，不自动重发 */ }
          if (current()) documentHost.showDocumentToast('操作未完成', 'info')
        }
      }
      const initialContent = state.html
      element.appendChild(shell.root)
      try {
        const preparedInitial = !documentHost.collabOptions && typeof initialContent === 'string'
          ? prepareHTML(initialContent, props.contentFormat)
          : null
        const selectionScrollMargin = { top: 5, right: 5, bottom: 5, left: 5 }
        const selectionScrollThreshold = { top: 0, right: 0, bottom: 0, left: 0 }
        editor = new Editor({
          element: shell.editorEl,
          content: documentHost.collabOptions ? undefined : (preparedInitial ? preparedInitial.html : initialContent),
          editorProps: {
            scrollMargin: selectionScrollMargin, scrollThreshold: selectionScrollThreshold,
            handleScrollToSelection() {
              largeDocumentProjection?.refresh()
              const toolbar = shell.root.querySelector('.lark-doc-toolbar')
              const style = toolbar && viewWindow.getComputedStyle(toolbar)
              const height = style && style.display !== 'none' && /^(sticky|fixed)$/.test(style.position) ? toolbar.getBoundingClientRect().height : 0
              const inset = height > 0 ? Math.ceil(height + Math.max(0, parseFloat(style.top) || 0)) : 0
              selectionScrollMargin.top = inset + 5
              selectionScrollThreshold.top = inset ? inset + 5 : 0
              return false
            },
          },
          editable: !documentHost.effectiveReadonly,
          extensions: createLarkDocExtensions({
            ...props,
            getCalendarEventOptions: () => ({ onJoin: props.onCalendarEventJoin, refetch: props.calendarEventRefetch }),
            getIsvOptions: () => ({ onButtonAction: props.onIsvButtonAction, onCatalogJump: props.onIsvCatalogJump }),
            getImageOptions: () => {
              const comments = documentHost.commentProvider()
              const convert = mediaAction('convert-image')
              return { enabled: isCommandEnabled(state.editorConfig, 'image', 'images'), aiEnabled: state.editorConfig.features.ai !== false,
                commentEnabled: !!comments && !comments.isRemote && documentHost.commentAllowed('create'),
                convert,
                onAction: documentHost.runImageAction, onComment: documentHost.imageCommentsHandler(), canLoad: src => createNetworkPolicy(state.editorConfig.network).allows(src) }
            },
            getVideoActions: () => Object.fromEntries(['video-reference', 'video-comment', 'video-ai'].map(key => [key, mediaAction(key)])),
            captureFileOwner(scope) {
              const session = documentHost.session, documentId = session?.documentId
              const identity = session?._identityGeneration, actor = session?._privateIdentityGeneration, authorization = session?._authorizationGeneration
              const principal = session?.user?.id, provider = session?.getProvider?.('authorization')
              return () => !destroyed && documentHost.session === session && !session?._destroyed && session?.documentId === documentId &&
                session?._privateIdentityGeneration === actor && (scope === 'asset'
                  ? session?.user?.id === principal && session?.getProvider?.('authorization') === provider
                  : session?._identityGeneration === identity && session?._authorizationGeneration === authorization)
            },
            allowFileAction(action, url) {
              const session = documentHost.session
              if (action === 'edit' || action === 'delete') return documentHost.writable() && documentHost.featureEnabled('files') &&
                (action !== 'delete' || isBlockActionEnabled(state.editorConfig, 'delete'))
              if (action === 'copy' && !isBlockActionEnabled(state.editorConfig, 'copyLink')) return false
              if (url && !createNetworkPolicy(state.editorConfig.network).allows(url)) return false
              if (action === 'preview') return session?.can?.('canView') !== false
              const capability = action === 'copy' ? 'canCopy' : 'canExport'
              return session?.can?.(capability) !== false && evaluateOutputPolicy(session?.getProvider?.('security')?.policy, action).allowed
            },
            isMentionEnabled: () => documentHost.featureEnabled('insert') && documentHost.featureEnabled('mention'),
            isColumnsEnabled: () => state.editorConfig.features.columns,
            isAgendaEnabled: () => isCommandEnabled(state.editorConfig, 'agenda', 'insert'),
            isDividerEnabled: () => isCommandEnabled(state.editorConfig, 'divider', 'blockStyle'),
            getMathOptions: () => ({ enabled: state.editorConfig.features.math, scope: documentHost.session }),
            collab: documentHost.collabOptions || undefined,
            config: state.editorConfig,
            maxLength: documentHost.effectiveMaxLength,
            resolveImageFile,
            onSlash: documentHost.onSlash,
            onMention: documentHost.onMention,
            onCalloutEmoji: (anchor, getPos) => {
              if (!anchor.isConnected || !documentHost.writable() || !documentHost.featureEnabled('callouts')) return
              const pos = getPos()
              if (!Number.isInteger(pos) || documentHost.editor.state.doc.nodeAt(pos)?.type.name !== 'callout') return
              documentHost.editor.commands.setTextSelection(pos + 2)
              documentHost.toggleCalloutEmoji(anchor)
            },
            onHeadingNumberMenu: documentHost.openHeadingNumberMenu,
            onListNumberMenu: documentHost.openListNumberMenu,
            onImageFiles: documentHost.insertImageFiles,
            onBackspace: documentHost.deletePreviousBlockOnBackspace,
            onError: message => { state.error = message },
          }),
          // The document can cross the large-document threshold through a
          // runtime setContent/insert transaction after the initial render.
          // Re-project once after the view has applied that transaction so
          // the CSS fast path is enabled (or removed) at the same boundary.
          onUpdate: ({ transaction }) => {
            if (editor?.storage.larkDoc?.pagedImport) return
            if (transaction?.docChanged && !workspaceController.initializingContent && !transaction.getMeta('larkDocBlockIds') &&
              !transaction.getMeta('larkDocIndentNormalized')) {
              workspaceController.retireInitialization()
              if (!props.collab?.isRemoteTransaction?.(transaction) && getTransactionMetadata(transaction)?.origin !== TRANSACTION_ORIGINS.REMOTE) {
                workspaceController.markPersistenceDirty()
              }
            }
            if (!workspaceController.initializingContent && !props.independentTitle && !syncingTitleHeading && !workspaceController?.isReadonly() && firstHeadingTextEdited(transaction)) {
              const after = firstVisibleHeading(editor.state.doc)
              const afterText = after ? headingOutlineText(after.node) : null
              if (afterText !== null && afterText !== state.title) workspaceController?.setTitle(afterText)
            }
            refreshLargeDocumentViewport(); refreshChange(transaction); requestRender()
          },
          onTransaction: () => { largeDocumentProjection?.completeSelection(); if (editor?.storage.larkDoc?.pagedImport) { scheduleLargeDocumentLayout(); return } refreshLargeDocumentViewport(); refreshRuntimeTransaction(); requestRender() },
          onSelectionUpdate: () => {
            if (documentHost.editor) {
              largeDocumentViewport?.ensureForPos(documentHost.editor.state.selection.from)
              runtime.selection()
            }
            requestRender()
          },
          onFocus: () => { if (documentHost.editor) runtime.selection() },
          onBlur: () => {
            state.bubbleVisible = false
            documentHost.closeBubbleAlignMenu()
            documentHost.closeBubbleHeadingMenu()
          },
        })
        Object.defineProperty(editor, '__v_skip', { value: true, configurable: true, writable: true })
        editor.storage.larkDoc.backgroundGate = documentHost._backgroundGate
        editorController = createEditorController({
          editor, session: workspaceController.getSession(), title: state.title,
          prepareHTML: (content, format) => prepareHTML(content, format || props.contentFormat),
          onImportReport: report => workspaceController.onImportReport(report),
          getMaxLength: () => documentHost.effectiveMaxLength,
          getNetwork: () => createNetworkPolicy(state.editorConfig.network),
          onBeforeContentReplace: () => {
            snapshotAbort?.abort()
            changeAbort?.abort(); changeGeneration += 1
            viewWindow.clearTimeout(state.pendingChangeTimer)
            if (state.pendingChangeIdle && typeof viewWindow.cancelIdleCallback === 'function') viewWindow.cancelIdleCallback(state.pendingChangeIdle)
            state.pendingChangeIdle = null
            resolveImageFile.cancelAll('document-change')
            documentHost.cancelFileUploads('document-change')
            workspaceController.closeAI(false)
            documentHost.closeBlockMenu()
            documentHost.endBlockDrag()
            // A content replacement invalidates the previous block position.
            // Clear the native handle itself, otherwise its stale button can
            // sit over the first cell of the new document and intercept input.
            documentHost.handleRange = null
            state.handleRange = null
            documentHost._foldsReady = false
          },
          onAfterContentReplace: () => { scheduleLargeDocumentLayout(); documentHost.restoreFolds(); state.savedSelection = null; documentHost.refreshDocumentState() },
        })
        editor.on('beforeTransaction', prepareProjectionSelection)
        runtime.mount(editor, editorController)
        scheduleLargeDocumentLayout()
        editorController.setImportReport(preparedInitial?.converted ? preparedInitial.report : null)
      } catch (error) {
        shell.root.removeEventListener('lark-doc:file-action', onFileAction)
        resetLargeDocumentLayout()
        runtime.destroy()
        editorController?.destroy()
        if (!editorController) editor?.destroy()
        workspaceUi.destroy()
        shell.root.remove()
        destroyed = true
        throw error
      }
      host.documentApi = instance = {
        state,
        getEditor: () => editor,
        getHTML: () => editorController.getHTML(),
        getJSON: () => editorController.getJSON(),
        getText: () => editorController.getText(),
        getTitle: () => workspaceController.getTitle(),
        getBaselineRevision: () => props.baselineRevision,
        setTitle: value => { const changed = workspaceController.setTitle(value); if (changed) emit('update', { title: state.title }); return changed },
        setContent: (content, options) => workspaceController.setContent(content, options),
        setContentAsync: (content, options) => workspaceController.setContentAsync(content, options),
        setReadonly: value => { if (value) resolveImageFile.cancelAll('readonly'); return workspaceController.setReadonly(value) },
        isReadonly: () => documentHost.effectiveReadonly,
        focus: () => editorController.focus(),
        getSession: () => workspaceController.getSession(),
        getImportReport: () => workspaceController.getImportReport(),
        toggleSlides: renderNow(documentHost.toggleSlides),
        isSlides: () => !!state.slides,
      }
      ;['insertContent', 'insertText', 'undo', 'redo', 'save', 'getWorkspace', 'callWorkspace', 'record', 'onReady',
        'queueSave', 'flushOnLeave', 'saveNow', 'setAutoSave', 'getAutoSave', 'storageFailure', 'toggleHistory', 'createSnapshot', 'restoreSnapshot',
        'readLocalDraft', 'restoreLocalDraft',
        'importDocument', 'exportDocument', 'mapAI', 'currentAIContext', 'resetAIPreview', 'startAI', 'sendAIChat',
        'regenerateAI', 'stopAI', 'closeAI', 'openImageAI', 'openSelectionAI', 'removeAIImage', 'removeAIReference', 'copyAIPreview', 'acceptAI', 'insertAIResult', 'acceptReviewIssue',
        'ignoreReviewIssue', 'applyAIProposal'].forEach(method => { instance[method] = (...args) => workspaceController[method](...args) })
      ;['executeCommand', 'setMode', 'openVersionPanel', 'closeVersionPanel',
        'toggleSharePopover', 'openPermissionDialog', 'openExportDialog', 'createCommentFromSelection'].forEach(method => {
        if (typeof documentHost[method] === 'function') instance[method] = documentHost[method]
      })
      editorUiRegistry.register({ destroy: () => runtime.destroy() })
      render()
      Promise.resolve(workspaceController.onReady()).catch(error => {
        if (destroyed) return
        state.error = error.message || '工作台初始化失败'
        emit('error', error)
      })
      return {
        instance, root: shell.root, editor, state, workspaceController, editorController, workspaceUi,
        cancelPendingChange: () => { contentChangePending = false; changeAbort?.abort(); changeGeneration += 1; clearTimeout(state.pendingChangeTimer) },
        resolveImageFile, stageUi: documentHost._stageUi, topBarUi: documentHost._topBarUi, toolbarUi: documentHost._toolbarUi,
        helpFabUi: documentHost._helpFabUi, outlineUi: documentHost._panelsUi?.outline,
        editorUiRegistry, viewWindow, props, requestRender, nativeHost: runtime,
        cleanup: () => {
          shell.root.removeEventListener('lark-doc:file-action', onFileAction)
          importConfirmation?.destroy()
          editor?.off('beforeTransaction', prepareProjectionSelection)
          resolveImageFile.cancelAll('destroy')
          snapshotAbort?.abort()
          changeAbort?.abort(); changeGeneration += 1
          resetLargeDocumentLayout()
          largeDocumentProjection?.destroy()
          if (flatDocumentProjection !== largeDocumentProjection) flatDocumentProjection?.destroy()
          if (editor) editor.storage.larkDoc.projection = null
          if (state.pendingChangeIdle && typeof viewWindow.cancelIdleCallback === 'function') viewWindow.cancelIdleCallback(state.pendingChangeIdle)
          clearTimeout(state.pendingChangeTimer)
          state.pendingChangeIdle = null
          destroyed = true
          renderScheduled = false
        },
      }
    },
    update(handle, props = {}) {
      if (!handle?.instance || handle.destroyed) return
      const has = key => Object.prototype.hasOwnProperty.call(props, key)
      const ownerChanged = ['session', 'documentId', 'tenantId', 'storageNamespace'].some(key => has(key) && props[key] !== handle.props[key]) ||
        has('user') && props.user?.id !== handle.props.user?.id
      const previousOwnSession = !handle.props.session
      if (ownerChanged) {
        handle.workspaceController.contentOwnerGeneration++
        handle.cancelPendingChange()
        handle.workspaceController.cancelScheduledSave()
        handle.state.snapshots = []
        handle.state.historyOpen = false
      }
      if (['session', 'documentId', 'uploader', 'uploadFile'].some(key => Object.prototype.hasOwnProperty.call(props, key) && props[key] !== handle.props[key])) handle.nativeHost.host.cancelFileUploads('document-change')
      if (['session', 'documentId', 'uploader', 'uploadImage'].some(key => Object.prototype.hasOwnProperty.call(props, key) && props[key] !== handle.props[key])) {
        handle.resolveImageFile.cancelAll('document-change')
        handle.cancelPendingChange()
      }
      Object.assign(handle.props, props)
      if (Object.prototype.hasOwnProperty.call(props, 'templates')) handle.state.templateItems = createWorkspaceState(handle.props).templateItems
      if (Object.prototype.hasOwnProperty.call(props, 'config')) {
        handle.state.editorConfig = createLarkDocConfig(mergeConfigPatch(handle.state.editorConfig, props.config))
        if (!isCommandEnabled(handle.state.editorConfig, 'image', 'images')) handle.resolveImageFile.cancelAll('images-disabled')
      }
      if (Object.prototype.hasOwnProperty.call(props, 'readonly')) handle.instance.setReadonly(props.readonly === true)
      if (Object.prototype.hasOwnProperty.call(props, 'initialTitle')) handle.instance.setTitle(props.initialTitle)
      if (typeof props.authoritativeTitle === 'string') handle.state.title = props.authoritativeTitle
      if (has('session') || ownerChanged && !handle.props.session) {
        const previous = handle.nativeHost.host.session
        previous?.detachEditor?.(handle.editor)
        handle.workspaceController.initializeSession()
        handle.editorController.session = handle.workspaceController.getSession()
        handle.workspaceController.getSession()?.attachEditor?.(handle.editor, handle.workspaceController.host.getDocumentAccess?.())
        if (previousOwnSession && previous !== handle.workspaceController.getSession()) void previous?.dispose?.()
      }
      handle.nativeHost.updateProps()
      handle.workspaceController.checkInitialization()
      if (!handle.workspaceController._scheduledSaveScope?.current()) handle.workspaceController.cancelScheduledSave()
      handle.requestRender()
    },
    destroy(handle) {
      if (!handle?.instance || handle.destroyed) return
      handle.destroyed = true
      handle.cleanup()
      handle.editorUiRegistry.destroy()
      handle.workspaceUi.destroy()
      handle.workspaceController.dispose()
      handle.editorController.destroy()
      handle.root.remove()
      handle.instance = null
    },
    getInstance(handle) { return handle && !handle.destroyed ? handle.instance : null },
    getRoot(handle) { return handle && !handle.destroyed ? handle.root : null },
  }
}

export default createDomRenderer
