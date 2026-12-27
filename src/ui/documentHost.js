import { replaceChildren } from '../utils/replaceChildren'
import { COMMENT_REPORT_HARASSMENT_DETAILS, COMMENT_REPORT_IMAGE_LIMIT, DOCUMENT_REPORT_FRAUD_DETAILS, DOCUMENT_REPORT_REASONS } from '../providers/document-host-http'

/** 独立举报页；只有当前身份的持久回执才显示已接收，不冒充飞书或宿主审核完成。 */
export function createDocumentReport(options) {
  const container = options.container || document.body, doc = container.ownerDocument, provider = options.provider
  const comment = options.target === 'comment'
  const root = doc.createElement('main'), style = doc.createElement('style')
  root.className = 'ld-document-report'; root.setAttribute('aria-label', comment ? '举报评论' : '举报文档')
  root.classList.toggle('is-comment-report', comment)
  style.textContent = `.ld-document-report{--ld-report-bg:#fff;--ld-report-text:#1f2329;--ld-report-border:#eff0f1;--ld-report-muted:#8f959e;--ld-report-input-border:#dee0e3;--ld-report-subtle:#f5f6f7;--ld-report-accent:#3370ff;--ld-report-secondary:#646a73;--ld-report-inverse:#fff;box-sizing:border-box;min-height:100dvh;position:relative;display:flex;flex-direction:column;background:var(--ld-report-bg);color:var(--ld-report-text);font:16px/22px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.ld-document-report *{box-sizing:border-box}.ld-document-report h1{font-size:16px;line-height:22px;margin:0 0 14px;font-weight:500}.ld-document-report .report-content{padding:16px 16px 128px;flex:1}.ld-document-report .report-reason{display:flex;align-items:center;justify-content:space-between;width:100%;height:46px;padding:0 16px;border:0;border-bottom:1px solid var(--ld-report-border);background:var(--ld-report-bg);color:inherit;font:inherit;text-align:left;cursor:pointer}.ld-document-report .report-reason::after{content:'';width:8px;height:8px;border-top:1.5px solid var(--ld-report-muted);border-right:1.5px solid var(--ld-report-muted);transform:rotate(45deg)}.ld-document-report .report-label{display:flex;justify-content:space-between;margin:0;font-size:14px;line-height:20px}.ld-document-report .report-selected-label{height:20.5px;margin-bottom:8px}.ld-document-report .report-evidence{margin-top:24px}.ld-document-report .report-image-placeholder{width:100.5234375px;height:100.5234375px;margin-top:14px;position:relative;border:1px dashed var(--ld-report-input-border);background:var(--ld-report-subtle);border-radius:4px;color:var(--ld-report-muted);font-size:32px}.ld-document-report .report-description{margin-top:30px}.ld-document-report textarea{display:block;width:100%;height:94px;margin:0;padding:4px 11px 22px;border:1px solid var(--ld-report-input-border);border-radius:4px;resize:none;background:var(--ld-report-bg);color:inherit;font:inherit}.ld-document-report .report-note{color:var(--ld-report-muted);font-size:12px;line-height:18px;margin:16px 0 0}.ld-document-report .report-footer{position:fixed;left:0;right:0;bottom:0;padding:8px 16px calc(8px + env(safe-area-inset-bottom,0px));background:var(--ld-report-bg)}.ld-document-report .report-form-note{position:absolute;left:16px;right:16px;bottom:calc(88px + env(safe-area-inset-bottom,0px));margin:0;text-align:center;font-size:14px;line-height:20px}.ld-document-report .report-input-wrap{position:relative;margin-top:8px}.ld-document-report .report-count{position:absolute;right:9px;bottom:9px;padding:0 4px;height:15px;display:inline-flex;align-items:center;color:var(--ld-report-muted);border-radius:2px}.ld-document-report .report-count-text{font-size:12px;line-height:15.6px;font-weight:500;zoom:.833333}.ld-document-report .report-primary{width:100%;min-height:48px;border:0;border-radius:4px;background:var(--ld-report-accent);color:var(--ld-report-inverse);font:inherit;font-size:17px;line-height:26px;cursor:pointer}.ld-document-report button:disabled{opacity:.45;cursor:default}.ld-document-report .report-status{white-space:pre-wrap;overflow-wrap:anywhere;color:var(--ld-report-secondary)}.ld-document-report .report-receipt{display:block;margin:16px 0;word-break:break-all;color:var(--ld-report-secondary)}.ld-document-report button:focus-visible,.ld-document-report textarea:focus-visible{outline:2px solid var(--ld-report-accent);outline-offset:2px}`
  doc.head.append(style); container.append(root)
  style.textContent += '.ld-document-report .report-evidence-files{display:flex;flex-wrap:wrap;align-items:flex-start;gap:8px;margin-top:14px}.ld-document-report .report-evidence-files .report-image-placeholder{margin:0}.ld-document-report .report-evidence-thumb{position:relative;width:100px;margin:0;color:var(--ld-report-secondary);font-size:12px}.ld-document-report .report-evidence-thumb img{display:block;width:100px;height:80px;object-fit:cover;border-radius:4px}.ld-document-report .report-evidence-thumb figcaption{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ld-document-report .report-evidence-thumb button{position:absolute;top:4px;right:4px;min-width:28px;min-height:28px;border:1px solid var(--ld-report-input-border);background:var(--ld-report-bg);color:var(--ld-report-text);border-radius:4px}'
  style.textContent += `
    .ld-document-report .report-back { min-height: 32px; padding-inline: 12px; margin: 6px 0; border: 1px solid var(--ld-report-input-border); border-radius: 4px; background: var(--ld-report-bg); color: inherit; font: inherit; font-size: 14px; cursor: pointer; }
    .ld-document-report :is(.report-reason, .report-back, .report-image-placeholder):hover:not(:disabled) { background: var(--ld-report-subtle); }
    .ld-document-report .report-primary:hover:not(:disabled) { filter: brightness(.95); }
    .ld-document-report .report-case-nav { display: flex; flex-wrap: wrap; gap: 8px; margin-block: 12px; }
    .ld-document-report .report-case-list { padding: 0; list-style: none; margin: 0; }
    .ld-document-report .report-case-list li { padding: 12px 0; border-bottom: 1px solid var(--ld-report-border); }
    .ld-document-report .report-case-list h2 { margin: 0 0 4px; font-size: 16px; }
    .ld-document-report .report-case-detail { white-space: pre-wrap; overflow-wrap: anywhere; }
    .ld-document-report .report-case-images { display: flex; flex-wrap: wrap; gap: 8px; }
    .ld-document-report .report-case-images img { max-width: 100%; max-height: 300px; object-fit: contain; }
    @media (max-width: 760px) {
      .ld-document-report.is-comment-report .report-form-note { position: static; margin: 24px 0 0; }
    }
    .ld-document-report .report-navigation { display: flex; align-items: center; gap: 4px; padding: 4px 12px; border-bottom: 1px solid var(--ld-report-border); }
    .ld-document-report .report-navigation button { width: 44px; height: 44px; background: none; border: 0; font-size: 24px; color: inherit; cursor: pointer; }
    .ld-document-report .report-navigation button:disabled { color: var(--ld-report-muted); cursor: default; }
    .ld-document-report .report-navigation button:hover:not(:disabled) { background: var(--ld-report-subtle); }
    @media (min-width: 761px) {
      .ld-document-report .report-navigation { display: none; }
      .ld-document-report .report-content, .ld-document-report .report-footer { width: min(100%, 512px); margin-inline: auto; }
      .ld-document-report .report-content { flex: initial; padding-bottom: 0; }
      .ld-document-report .report-footer { position: static; }
      .ld-document-report .report-form-note { position: static; margin: 24px 0 8px; }
      .ld-document-report .report-primary { min-height: 38px; }
    }
  `
  let choice = options.initialReason || '', description = '', busy = false, receipt = null, message = '', available = true, destroyed = false
  let historyReason
  let cases = null
  const attachments = [], maxImages = 9, fileTypes = 'image/jpeg,image/jpg,image/png'
  const acceptEvidence = provider.acceptsReportAttachments === true, urls = doc.defaultView.URL
  const releaseFiles = () => attachments.splice(0).forEach(item => { if (item.url) urls.revokeObjectURL(item.url) })
  let pending = provider.getPending()[0]?.operationId || ''
  const element = (tag, text, className) => { const node = doc.createElement(tag); if (text) node.textContent = text; if (className) node.className = className; return node }
  const noticeText = options.notice || (comment ? '证据随举报提交，仅供处理举报使用。' : '系统将收集被举报文档的信息，举报将提交至文档管理服务。')
  const note = () => element('p', noticeText, 'report-note')
  const button = (text, run, className) => {
    const node = element('button', text, className)
    node.type = 'button'
    node.addEventListener('click', event => { if (!destroyed && root.contains(node) && !node.disabled) run(event) })
    return node
  }
  const status = () => { const node = element('p', message, 'report-status'); node.setAttribute('role', 'status'); node.tabIndex = -1; return node }
  const reviewLabels = { received: '待审核', upheld: '举报成立', dismissed: '举报未成立' }
  const caseDate = value => new Date(value).toLocaleString('zh-CN', { hour12: false })
  const caseReason = item => [item.reason === 'political-rumor' ? '政治敏感' : DOCUMENT_REPORT_REASONS.find(reason => reason.value === item.reason)?.label,
    [...DOCUMENT_REPORT_FRAUD_DETAILS, ...COMMENT_REPORT_HARASSMENT_DETAILS].find(detail => detail.value === item.reasonDetail)?.label].filter(Boolean).join(' · ')
  function openCases() {
    cases = { view: 'mine', items: [], offset: 0 }
    void loadCases('mine')
  }
  async function loadCases(view, offset = 0) {
    const state = cases
    state.view = view; state.offset = offset; state.detail = null; state.choice = ''; state.items = []; state.failed = false; state.hasMore = false
    state.message = '正在读取举报记录…'; state.loading = true
    render()
    try { Object.assign(state, await provider.listReportCases(view, offset), { offset, message: '' }) }
    catch { state.message = '记录暂时无法读取，请重试。'; state.failed = true }
    finally { state.loading = false; if (cases === state) { render(); focusReason() } }
  }
  async function openReview(reportId) {
    const state = cases
    state.loading = true; state.message = '正在读取审核详情…'; state.choice = ''
    render()
    try { state.detail = await provider.readReviewCase(reportId); state.message = '' }
    catch { state.detail = null; state.message = '当前无法读取这条举报。' }
    finally { state.loading = false; if (cases === state) { render(); focusReason() } }
  }
  async function submitReview() {
    const state = cases, detail = state.detail, choice = state.choice
    state.loading = true; state.message = '正在保存审核结果…'
    render()
    try {
      state.detail = { ...detail, ...await provider.decideReviewCase(detail.reportId, choice) }
      state.message = '已保存审核结果，通知已进入举报人的站内消息。'
    } catch {
      try {
        state.detail = await provider.readReviewCase(detail.reportId)
        state.message = state.detail.reviewStatus === 'received' ? '未查到已保存的结果，可以再次确认。' : '已读取服务器保存的审核结果。'
      } catch { state.detail = null; state.message = '暂时无法确认审核结果。请重开详情查询。' }
    } finally {
      state.choice = ''; state.loading = false
      if (cases === state) { render(); focusReason() }
    }
  }
  function renderCases(content) {
    const { view, items, canReview, hasMore, loading, offset, detail, choice } = cases
    const heading = element('h1', detail ? '审核举报' : view === 'review' ? '举报审核' : '我的举报')
    heading.tabIndex = -1; content.append(heading)
    const control = (label, action) => {
      const el = button(label, action, 'report-back')
      el.disabled = loading; return el
    }
    const nav = element('div', '', 'report-case-nav')
    nav.append(control(detail ? '返回审核列表' : '返回举报页', () => {
      if (detail) void loadCases('review', offset)
      else { cases = null; render(); root.querySelector('.report-case-entry')?.focus() }
    }))
    if (!detail && canReview) {
      const otherView = view === 'mine' ? 'review' : 'mine'
      nav.append(control(otherView === 'mine' ? '我的举报' : '举报审核', () => { void loadCases(otherView) }))
    }
    content.append(nav)
    if (cases.message) {
      const feedback = element('p', cases.message, 'report-status')
      feedback.setAttribute('role', 'status'); content.append(feedback)
    }
    const summary = (parent, item) => {
      parent.append(element('h2', caseReason(item)), element('p', reviewLabels[item.reviewStatus]),
        element('p', '接收时间 ' + caseDate(item.receivedAt)))
      const id = element('code', item.reportId, 'report-receipt'); id.setAttribute('aria-label', '举报编号'); parent.append(id)
      if (item.reviewedAt) parent.append(element('p', '审核时间 ' + caseDate(item.reviewedAt)))
    }
    if (detail) {
      summary(content, detail)
      content.append(element('p', '举报时的评论'), element('p', detail.comment || '此评论没有文字', 'report-case-detail'))
      if (detail.description) content.append(element('p', '举报描述'), element('p', detail.description, 'report-case-detail'))
      if (detail.evidence.length) {
        const images = element('div', '', 'report-case-images')
        detail.evidence.forEach((image, index) => {
          const img = doc.createElement('img')
          img.src = `data:${image.mimeType};base64,${image.data}`
          img.alt = '举报证据 ' + (index + 1)
          images.append(img)
        })
        content.append(images)
      }
      if (detail.reviewStatus !== 'received') return
      const actions = element('div', '', 'report-case-nav')
      if (choice) {
        const question = element('p', '确认记录为「' + reviewLabels[choice] + '」并通知举报人？')
        question.setAttribute('role', 'alert')
        content.append(question)
        actions.append(control('取消审核提交', () => { cases.choice = ''; render(); focusReason() }), control('确认并通知', () => { void submitReview() }))
      } else for (const result of ['upheld', 'dismissed']) actions.append(control(reviewLabels[result], () => {
        cases.choice = result; render(); root.querySelector('[role="alert"]')?.setAttribute('tabindex', '-1'); root.querySelector('[role="alert"]')?.focus()
      }))
      content.append(actions)
      return
    }
    if (loading) return
    if (!items.length && !cases.message) content.append(element('p', '暂无举报记录。'))
    const list = element('ul', '', 'report-case-list')
    for (const item of items) {
      const row = element('li')
      summary(row, item)
      if (view === 'review') row.append(control('查看审核详情', () => { void openReview(item.reportId) }))
      list.append(row)
    }
    content.append(list)
    if (cases.failed) content.append(control('重新加载', () => { cases.failed = false; void loadCases(view, offset) }))
    if (offset > 0) content.append(control('上一页', () => { void loadCases(view, offset - 20) }))
    if (hasMore) content.append(control('下一页', () => { void loadCases(view, offset + 20) }))
  }
  function focusReason() { root.querySelector('h1, textarea')?.focus({ preventScroll: true }) }
  function choose(value) {
    if (busy) return
    choice = value
    options.onReason?.(choice)
    render()
    focusReason()
  }
  async function send(query = false) {
    if (busy || !available || destroyed) return
    if (!query && comment && choice === 'other' && !attachments.length) {
      message = '至少上传一张图片'; render(); root.querySelector('[role="status"].report-message')?.focus(); return
    }
    busy = true; message = query ? '正在查询原举报…' : '正在提交…'; render()
    try {
      const evidence = attachments.length ? { attachments: attachments.map(item => item.file) } : {}
      const [reason, reasonDetail] = choice.split(':')
      const result = query ? await provider.queryReport(pending) : await provider.submitReport({
        reason, description, ...(reasonDetail === undefined ? {} : { reasonDetail }), ...evidence,
      })
      if (destroyed || !available) return
      releaseFiles(); receipt = result; pending = ''; options.onReceipt?.(result); message = ''
    } catch (error) {
      if (destroyed || !available) return
      pending = provider.getPending()[0]?.operationId || (query ? pending : '')
      const targetUnavailable = error?.code === 'PG_REPORT_TARGET_UNAVAILABLE'
      const handoffExpired = comment && ['HOST_CONTEXT_CHANGED', 'HOST_HANDOFF_EXPIRED'].includes(error?.code || error?.message)
      message = pending ? '提交结果尚未确定，请查询原举报。' : targetUnavailable
        ? '该评论已更新或不可见，请返回文档重新打开举报。' : handoffExpired ? '举报页的登录状态已失效，请返回文档重新打开。'
        : error?.code === 'PG_HOST_INVALID' && comment ? '举报内容或图片无效，请检查后重试。' : '举报未提交，请重试。'
      if (!pending) options.onRejected?.()
      if (!pending && (targetUnavailable || handoffExpired)) { available = false; releaseFiles() }
    } finally {
      if (!destroyed) {
        busy = false
        const followHistory = available && !pending && !receipt && historyReason !== undefined && historyReason !== choice
        if (followHistory) choice = historyReason
        historyReason = undefined
        render()
        if (followHistory) focusReason()
        else root.querySelector('[role="status"]')?.focus({ preventScroll: true })
      }
    }
  }
  function renderEvidence() {
    const evidence = element('section', '', 'report-evidence')
    evidence.append(element('p', comment && choice === 'other' ? '图片证据（必填）' : '补充图片证据（选填）', 'report-label'))
    const files = element('div', '', 'report-evidence-files'), notice = element('p', '', 'report-status')
    notice.setAttribute('role', 'status')
    const picker = doc.createElement('input')
    picker.type = 'file'; picker.accept = fileTypes; picker.multiple = true; picker.hidden = true
    const pick = button('+', () => picker.click(), 'report-image-placeholder')
    pick.setAttribute('aria-label', acceptEvidence ? '选择图片证据' : '图片证据上传暂未接入')
    if (!acceptEvidence) pick.title = '图片证据接口暂未接入'
    const count = element('span')
    count.style.cssText = 'position:absolute;left:40px;bottom:25px;font-size:12px;line-height:18px'
    pick.append(count); evidence.append(files, picker, notice)
    function renderFiles() {
      const tiles = attachments.map((item, index) => {
        const tile = element('figure', '', 'report-evidence-thumb')
        if (item.url) {
          const thumbnail = doc.createElement('img')
          thumbnail.src = item.url; thumbnail.alt = ''
          tile.append(thumbnail)
        }
        tile.append(element('figcaption', item.file.name))
        const remove = button('×', () => {
          const [removed] = attachments.splice(index, 1)
          if (removed.url) urls.revokeObjectURL(removed.url)
          notice.textContent = ''
          renderFiles(); pick.focus({ preventScroll: true })
        })
        remove.disabled = busy
        remove.setAttribute('aria-label', '移除图片 ' + item.file.name)
        tile.append(remove)
        return tile
      })
      count.textContent = `${attachments.length}/${maxImages}`
      pick.disabled = !acceptEvidence || busy || attachments.length >= maxImages
      replaceChildren(files, ...tiles, pick)
    }
    picker.addEventListener('change', () => {
      if (!acceptEvidence || !available || busy || destroyed || !root.contains(picker)) return
      const selected = Array.from(picker.files || []), valid = selected.filter(file => file.size > 0 && fileTypes.split(',').includes(file.type) && (!comment || file.size <= COMMENT_REPORT_IMAGE_LIMIT))
      const remaining = maxImages - attachments.length
      valid.slice(0, remaining).forEach(file => attachments.push({ file, url: urls.createObjectURL?.(file) || '' }))
      notice.textContent = valid.length > remaining ? '最多添加 9 张图片。' : valid.length < selected.length
        ? (comment ? '请选择不超过 1 MB 的 JPEG 或 PNG 图片。' : '请选择有效的 JPEG 或 PNG 图片。') : ''
      picker.value = ''; renderFiles()
      if (!pick.disabled) pick.focus({ preventScroll: true })
    })
    renderFiles()
    return evidence
  }
  function render() {
    if (destroyed) return
    replaceChildren(root)
    const content = element('section', '', 'report-content'); root.append(content)
    if (!available) {
      content.append(element('h1', '当前无法举报'), status())
      if (comment) content.append(button('关闭', () => options.onCancel?.(), 'report-back'))
      return
    }
    if (cases) { renderCases(content); return }
    const appendCaseEntry = () => {
      if (typeof provider.listReportCases === 'function') content.append(button(comment ? '查看举报记录' : '查看评论举报记录', openCases, 'report-back report-case-entry'))
    }
    if (receipt) {
      const pendingText = comment && typeof provider.listReportCases === 'function'
        ? '我们会核实这条举报，审核结果会通过当前文档通知告知你。'
        : '已保存至文档管理服务，等待处理。'
      content.append(element('h1', comment ? '已收到你的评论举报' : '举报已接收'),
        element('p', receipt.reviewedAt ? '审核已完成。' : options.receiptText || pendingText))
      const code = element('code', receipt.reportId, 'report-receipt'); code.setAttribute('aria-label', '举报编号'); content.append(code)
      content.append(element('p', '接收时间：' + receipt.receivedAt))
      if (comment) content.append(element('p', reviewLabels[receipt.reviewStatus]))
      appendCaseEntry()
      const done = button(comment ? '我知道了' : '完成', () => options.onDone?.(), 'report-primary'); content.append(done); return
    }
    if (pending) {
      content.append(element('h1', '查询原举报'), status())
      const query = button('查询原举报', () => { void send(true) }, 'report-primary'); query.disabled = busy; content.append(query)
      return
    }
    const [reason, detail] = choice.split(':')
    const selected = DOCUMENT_REPORT_REASONS.find(item => item.value === reason)
    const details = reason === 'fraud' ? DOCUMENT_REPORT_FRAUD_DETAILS : comment && reason === 'harassment' ? COMMENT_REPORT_HARASSMENT_DETAILS : null
    const selectedDetail = details?.find(item => item.value === detail)
    const showForm = selected && (details ? !!selectedDetail : detail === undefined)
    if (!comment && typeof options.onCancel === 'function') {
      const nav = element('header', '', 'report-navigation')
      if (showForm) {
        const back = button('‹', () => choose(selectedDetail ? reason : ''))
        back.setAttribute('aria-label', '返回选择理由')
        back.disabled = busy
        nav.append(back)
      }
      const close = button('×', () => options.onCancel())
      close.setAttribute('aria-label', '关闭举报')
      close.disabled = busy
      nav.append(close, element('span', showForm ? '提交举报' : '举报文档'))
      root.prepend(nav)
    }
    if (!showForm) {
      const heading = element('h1', details ? (comment ? '请选择具体的举报原因' : '请选择具体欺诈理由') : (comment ? '选择具体原因' : '请选择举报该文档的理由'))
      heading.tabIndex = -1
      content.append(heading)
      if (details) content.append(button('返回举报理由', () => choose(''), 'report-back'))
      for (const item of details || DOCUMENT_REPORT_REASONS) {
        const label = comment && item.value === 'political-rumor' ? '政治敏感' : item.label
        content.append(button(label, () => choose(details ? `${reason}:${item.value}` : item.value), 'report-reason'))
      }
      if (!details) appendCaseEntry()
      if (comment) content.append(button('取消', () => options.onCancel?.(), 'report-back'))
      content.append(note()); return
    }
    content.append(element('p', comment ? '举报理由（必填）' : '举报理由', 'report-label report-selected-label'))
    content.append(button(selectedDetail?.label || (comment && reason === 'political-rumor' ? '政治敏感' : selected.label), () => choose(selectedDetail ? reason : ''), 'report-reason'))
    content.append(renderEvidence())
    const field = element('section', '', 'report-description'), label = element('label', '', 'report-label'), count = element('span'), countText = element('span', `${description.length}/200`, 'report-count-text')
    label.htmlFor = 'document-report-description'; label.append(element('span', '举报描述（选填）')); count.className = 'report-count'; count.id = 'document-report-count'; count.append(countText)
    const input = element('textarea'); input.id = label.htmlFor; input.placeholder = '请详细描述举报理由'; input.maxLength = 200; input.value = description; input.disabled = busy
    input.setAttribute('aria-describedby', count.id)
    const messageNode = status(); messageNode.classList.add('report-message')
    const wrap = element('div', '', 'report-input-wrap'); wrap.append(input, count); field.append(label, wrap, messageNode); content.append(field)
    const footer = element('footer', '', 'report-footer'), submit = button('提交举报', () => { void send() }, 'report-primary')
    submit.disabled = busy || description.length > 200
    input.addEventListener('input', () => {
      if (!root.contains(input) || destroyed || busy) return
      description = input.value; countText.textContent = `${description.length}/200`; submit.disabled = description.length > 200
    })
    if (comment) {
      const cancel = button('取消', () => options.onCancel?.(), 'report-back'); cancel.disabled = busy; footer.append(cancel)
    }
    content.append(element('p', comment ? noticeText : options.notice || '举报将收集文档信息，提交至文档管理服务。', 'report-note report-form-note')); footer.append(submit); root.append(footer)
  }
  const beforeUnload = event => { if (busy || pending) { event.preventDefault(); event.returnValue = '' } }
  doc.defaultView.addEventListener('beforeunload', beforeUnload)
  render()
  return {
    el: root,
    setReason(value) {
      if (!available || destroyed || pending || receipt) return
      if (busy) { historyReason = value; return }
      if (value !== choice) { choice = value; render(); focusReason() }
    },
    setUnavailable(text = '登录状态已失效，请返回文档重新登录。') { available = false; releaseFiles(); cases = null; choice = ''; description = ''; receipt = null; pending = ''; message = text; render() },
    destroy() { destroyed = true; cases = null; releaseFiles(); doc.defaultView.removeEventListener('beforeunload', beforeUnload); root.remove(); style.remove() },
  }
}
