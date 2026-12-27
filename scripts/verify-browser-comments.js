'use strict'

const assert = require('assert')
const fs = require('fs')
const path = require('path')
const { setTimeout: delay } = require('node:timers/promises')
const { chromium } = require('playwright-core')
const baseUrl = process.argv[2] || 'http://127.0.0.1:58742/lark-doc?verify=1'
const evidenceDir = process.env.LARK_DOC_EVIDENCE_DIR || '/tmp/lark-doc-v12e'
const results = []

async function waitForThreads(page, predicate, label) {
  const deadline = performance.now() + 10000
  do {
    if (predicate(await page.evaluate(() => window.__commentProvider.list()))) return
    await delay(30)
  } while (performance.now() < deadline)
  assert.fail('Comment provider did not settle: ' + label)
}

async function main() {
  const browser = await chromium.launch({ headless: true, chromiumSandbox: false, executablePath: process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined })
  const context = await browser.newContext({ viewport: { width: 1680, height: 1050 }, permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = [], remoteRequests = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => { if (/feishucdn\.com|lark-reaction/.test(request.url())) remoteRequests.push(request.url()) })
  const check = (name, passed, detail) => { results.push({ name, passed, detail }); console.log(`${passed ? 'PASS' : 'FAIL'} ${name}`); assert(passed, name) }
  const panel = () => page.getByRole('dialog', { name: '评论', exact: true })
  const picker = () => page.getByRole('menu', { name: '评论表情回复', exact: true })
  const threads = () => page.evaluate(() => window.__commentProvider.list())
  const waitReplies = count => waitForThreads(page, threads => threads[0]?.replies.length === count, count + ' replies')
  const snapshot = () => page.evaluate(() => window.__commentDoc.getJSON())
  const mount = async () => page.evaluate(() => {
    const element = document.createElement('div')
    document.body.appendChild(element)
    window.__commentElement = element
    window.__commentProvider = window.__larkDocComments.createMemoryCommentsProvider({ threads: window.__commentSeed || [] })
    const session = new window.__commentSession({ documentId: 'browser_comments', user: { id: 'browser-owner', name: '我' }, providers: { comments: window.__commentProvider } })
    window.__commentDoc = new window.__commentFacade({ element, session, storage: 'none', content: window.__commentContent || '<p data-block-id="comment_target">评论原文</p>' })
  })
  const more = async index => {
    await page.mouse.move(500, 90)
    const reply = panel().locator('.lark-doc-comment-reply').nth(index)
    await reply.hover()
    await reply.hover()
    await reply.getByRole('button', { name: '更多菜单', exact: true }).hover()
    await reply.getByRole('menu', { name: '评论更多菜单', exact: true }).waitFor()
    return reply
  }
  try {
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.__larkDoc?.getEditor?.() && window.__larkDocComments?.createMemoryCommentsProvider)
    await page.evaluate(() => {
      const doc = window.__larkDoc.document || window.__larkDoc
      window.__commentFacade = doc.constructor
      window.__commentSession = doc.getSession().constructor
      window.__larkDoc.destroy()
    })
    await mount()
    const p = page.locator('.tiptap p').first()
    await p.scrollIntoViewIfNeeded()
    const rect = await p.boundingBox()
    await page.mouse.move(rect.x + 1, rect.y + rect.height / 2)
    await page.mouse.down()
    await page.mouse.move(rect.x + 120, rect.y + rect.height / 2, { steps: 12 })
    await page.mouse.up()
    await page.keyboard.press('Meta+Alt+m')
    const composer = page.getByRole('dialog', { name: '添加评论', exact: true })
    await composer.getByRole('textbox', { name: '输入评论', exact: true }).fill('评论闭环正文')
    await composer.getByRole('button', { name: '发送', exact: true }).click()
    await panel().waitFor()
    check('Mouse selection and the source shortcut create a real anchored provider thread', (await threads()).length === 1 && (await threads())[0].quote === '评论原文')
    check('Current source header has four controls and no local-only private-comment switch', await panel().locator('.lark-doc-comment-controls button').count() === 4 && await panel().getByRole('button', { name: '更多', exact: true }).count() === 0)
    const baseline = await snapshot()
    const baselineHeight = (await panel().boundingBox()).height
    const reply = panel().locator('.lark-doc-comment-reply').first()
    await reply.hover()
    await reply.getByRole('button', { name: '添加表情回复', exact: true }).hover()
    await picker().waitFor()
    await picker().locator('.lark-doc-comment-reaction-grid button').nth(187).waitFor({ state: 'attached' })
    await picker().screenshot({ path: path.join(evidenceDir, 'master-parity-local-comment-reaction-picker.png') })
    const geometry = await picker().evaluate(e => {
      const grid = e.querySelector('.lark-doc-comment-reaction-grid')
      const isLocalImage = icon => {
        if (icon.closest('[data-comment-picker-thumb]') && icon.querySelector('svg')) return true
        const url = getComputedStyle(icon).backgroundImage
        return url.startsWith('url("data:image/png;base64,') || url.startsWith('url("blob:' + location.origin + '/')
      }
      return { rect: e.getBoundingClientRect().toJSON(), cells: grid.querySelectorAll('button').length,
        grid: getComputedStyle(grid).gridTemplateColumns, scroll: e.querySelector('.lark-doc-comment-reaction-scroll').getBoundingClientRect().height,
        localImages: [...grid.querySelectorAll('[role="img"]')].every(isLocalImage) }
    })
    check('The offline source palette has all 188 items, nine 36px columns and measured 346×342 geometry', geometry.rect.width === 346 && geometry.rect.height === 342 && geometry.cells === 188 && geometry.grid.split(' ').length === 9 && geometry.scroll === 276 && geometry.localImages, geometry)
    await picker().locator('.lark-doc-comment-reaction-scroll').hover()
    await page.mouse.wheel(0, 500)
    await page.waitForTimeout(100)
    check('Real mouse-wheel scrolling retains the palette and reaches later reactions', await picker().count() === 1 && await picker().locator('.lark-doc-comment-reaction-scroll').evaluate(e => e.scrollTop > 0))
    await picker().getByRole('menuitem', { name: '鼓掌', exact: true }).first().click()
    await panel().locator('.lark-doc-comment-reaction').waitFor()
    check('Selecting an emoji persists the actor and displays the source 18px reaction chip', (await threads())[0].replies[0].reactions[0].emoji === 'applaud_v2' && await panel().locator('.lark-doc-comment-reaction-icon').evaluate(e => e.getBoundingClientRect().height === 18))
    check('A reaction expands the card by the measured 26px without editing document content', (await panel().boundingBox()).height === baselineHeight + 26 && JSON.stringify(await snapshot()) === JSON.stringify(baseline))
    await panel().locator('.lark-doc-comment-reaction').press('Enter')
    await waitForThreads(page, threads => threads[0]?.replies[0]?.reactions.length === 0, 'reaction removal')
    check('Keyboard Enter on a persisted reaction removes it through the provider', await panel().locator('.lark-doc-comment-reaction').count() === 0)
    const reactionTrigger = reply.getByRole('button', { name: '添加表情回复', exact: true })
    await reactionTrigger.hover()
    await picker().waitFor()
    await page.mouse.down()
    await page.mouse.up()
    await waitForThreads(page, threads => threads[0]?.replies[0]?.reactions[0]?.emoji === 'thumbsup_v2', 'quick reaction')
    check('Clicking the reaction control performs source quick Like', (await threads())[0].replies[0].reactions[0].users[0] === 'browser-owner')
    await page.mouse.move(500, 90)
    await reactionTrigger.hover()
    await picker().waitFor()
    await page.keyboard.press('Escape')
    check('Escape closes the palette while preserving its persisted reaction', await picker().count() === 0 && (await threads())[0].replies[0].reactions.length === 1)
    await reply.getByRole('button', { name: '引用回复', exact: true }).press('Enter')
    const input = panel().getByRole('textbox', { name: '回复', exact: true })
    check('Keyboard reply inserts a structured noneditable author mention and focuses the input', await input.locator('[data-user-id="browser-owner"]').innerText() === '@我' && await input.evaluate(e => document.activeElement === e))
    await page.keyboard.insertText('引用回复正文')
    await page.keyboard.press('Meta+Enter')
    await waitReplies(2)
    check('Command+Enter submits the reply with content and the referenced reply identity', (await threads())[0].replies[1].replyTo.commentId === (await threads())[0].replies[0].id && (await threads())[0].replies[1].content.includes('引用回复正文'))
    await panel().getByRole('button', { name: '复制锚点', exact: true }).click()
    const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()))
    check('Copying the comment produces the source permalink query instead of quote text', copied.searchParams.get('comment_id') === (await threads())[0].id && copied.searchParams.get('comment_type') === '0' && copied.searchParams.get('comment_anchor') === 'true')
    const editing = await more(1)
    await editing.getByText('编辑', { exact: true }).click()
    await editing.getByRole('textbox', { name: '编辑评论', exact: true }).fill('修改后回复')
    await editing.getByRole('button', { name: '取消', exact: true }).click()
    check('Canceling a reply edit preserves the provider version', (await threads())[0].replies[1].content.includes('引用回复正文'))
    const editingAgain = await more(1)
    await editingAgain.getByText('编辑', { exact: true }).click()
    await editingAgain.getByRole('textbox', { name: '编辑评论', exact: true }).press('ControlOrMeta+a')
    await page.keyboard.insertText('修改后回复')
    await editingAgain.getByRole('button', { name: '确定', exact: true }).click()
    await waitForThreads(page, threads => threads[0]?.replies[1]?.content === '修改后回复', 'reply edit')
    check('Confirming a reply edit preserves identity and records the edited time', (await threads())[0].replies[1].editedAt > 0)
    await page.evaluate(async () => {
      window.__commentSeed = await window.__commentProvider.list()
      window.__commentContent = window.__commentDoc.getJSON()
      window.__commentDoc.destroy()
      window.__commentElement.remove()
    })
    await mount()
    await page.locator('.tiptap p').first().scrollIntoViewIfNeeded()
    await panel().locator('.lark-doc-comment-reaction').waitFor()
    check('Reopening with stored provider records restores reactions, replies and edits', (await threads())[0].replies.length === 2 && await panel().locator('.lark-doc-comment-body').filter({ hasText: '修改后回复' }).count() === 1 && await panel().locator('.lark-doc-comment-reaction').count() === 1)
    await page.screenshot({ path: path.join(evidenceDir, 'master-parity-local-comments-reactions.png') })
    const firstReply = await more(0)
    await firstReply.getByText('删除', { exact: true }).click()
    await waitReplies(1)
    check('Deleting the first comment preserves later replies and the same anchored thread', (await threads())[0].replies[0].content === '修改后回复' && (await threads())[0].quote === '评论原文')
    const rootReply = await more(0)
    await rootReply.getByText('删除', { exact: true }).click()
    await panel().waitFor({ state: 'detached' })
    check('Deleting the final reply clears the thread and its reaction records', (await threads()).length === 0)
    const fixture = path.join(evidenceDir, 'master-parity-upload-fixture.png')
    assert(fs.existsSync(fixture), 'Use the existing public 323×275 PNG fixture')
    await page.evaluate(() => {
      window.__commentUploads = []
      window.__commentDoc.patchProps({ uploadImage: (file, ctx) => new Promise(resolve => {
        const reader = new FileReader()
        reader.onload = () => window.__commentUploads.push({ signal: ctx.signal, resolve: () => resolve({ url: reader.result, attchId: 'comment_fixture' }) })
        reader.readAsDataURL(file)
      }) })
      window.__commentProvider.translateReply = async () => ({ content: 'Translated fixture reply' })
      window.__commentProvider.reportReply = async () => ({ url: 'https://report.example.test/form' })
    })
    const select = await p.boundingBox()
    await page.mouse.move(select.x + 1, select.y + select.height / 2)
    await page.mouse.down()
    await page.mouse.move(select.x + 120, select.y + select.height / 2, { steps: 10 })
    await page.mouse.up()
    await page.keyboard.press('Meta+Alt+m')
    await composer.waitFor()
    let chooser = page.waitForEvent('filechooser')
    await composer.getByRole('button', { name: '插入图片', exact: true }).click()
    await (await chooser).setFiles(fixture)
    await page.waitForFunction(() => window.__commentUploads.length === 1)
    const chooserInput = composer.locator('input[type=file]')
    const accepted = (await chooserInput.getAttribute('accept')).split(',').sort()
    check('Comment chooser accepts the local and private attachment image formats and permits multiple files',
      accepted.join(',') === 'image/bmp,image/gif,image/jpeg,image/jpg,image/png,image/webp' && await chooserInput.evaluate(node => node.multiple), accepted)
    check('Pending comment image shows its preview and disables empty-text sending', await composer.locator('.lark-doc-comment-attachment img').count() === 1 && await composer.getByRole('button', { name: '发送', exact: true }).isDisabled())
    await page.evaluate(() => window.__commentUploads[0].resolve())
    await page.waitForFunction(() => document.querySelector('.lark-doc-comment-composer .lark-doc-comment-edit-actions button:last-child')?.disabled === false)
    const cover = await composer.locator('.lark-doc-comment-attachment img').evaluate(node => ({ image: node.getBoundingClientRect().toJSON(), frame: node.parentElement.getBoundingClientRect().toJSON(), fit: getComputedStyle(node).objectFit, radius: getComputedStyle(node).borderRadius }))
    check('Comment thumbnail matches the source 64px frame, 62px cover and 5px corners', cover.frame.width === 64 && cover.image.width === 62 && cover.image.height === 62 && cover.fit === 'cover' && cover.radius === '5px', cover)
    await page.screenshot({ path: path.join(evidenceDir, 'master-parity-local-comment-attachment-draft.png') })
    await composer.getByRole('button', { name: '发送', exact: true }).click()
    await panel().waitFor()
    check('A pure-image comment persists outside the document body', (await threads())[0].replies[0].content === '' && (await threads())[0].replies[0].attachments[0].attchId === 'comment_fixture' && !(await snapshot()).content.some(node => node.type === 'image'))
    await panel().getByRole('button', { name: '预览评论图片1', exact: true }).click()
    const viewer = page.getByRole('dialog', { name: '图片预览', exact: true })
    await viewer.locator('.lark-doc-image-viewer-image').waitFor()
    await page.waitForFunction(() => document.querySelector('.lark-doc-image-viewer-image')?.naturalWidth === 323)
    check('Saved comment image opens at source 100% scale', await viewer.locator('.lark-doc-image-viewer-percentage').innerText() === '100%')
    await page.keyboard.press('Escape')
    await viewer.waitFor({ state: 'detached' })
    check('Escape closes the attachment viewer', await viewer.count() === 0)
    const hoverReply = await more(0)
    await page.mouse.move(500, 90)
    await hoverReply.getByRole('menu', { name: '评论更多菜单', exact: true }).waitFor({ state: 'detached' })
    check('Reply More matches hover-open and pointer-leave-close behavior', await panel().getByRole('menu', { name: '评论更多菜单', exact: true }).count() === 0)
    const pureBody = JSON.stringify(await snapshot())
    await panel().getByRole('button', { name: '解决评论', exact: true }).click()
    await waitForThreads(page, threads => threads[0]?.resolved === true, 'resolve')
    check('Resolve updates the runtime highlight without rewriting document JSON', await page.locator('.tiptap .lark-doc-comment[data-resolved="true"]').count() > 0 && JSON.stringify(await snapshot()) === pureBody)
    const history = page.getByRole('dialog', { name: '历史评论', exact: true })
    const openHistory = async () => {
      const versionMenu = page.getByRole('combobox', { name: '文档更多操作', exact: true })
      if (await versionMenu.isVisible()) {
        await versionMenu.click()
        await page.getByRole('option', { name: '历史评论', exact: true }).click()
      } else {
        const more = page.getByRole('button', { name: '更多', exact: true })
        if (await more.getAttribute('aria-expanded') !== 'true') await more.click()
        await page.getByRole('menu', { name: '更多工具' }).getByRole('button', { name: '历史评论', exact: true }).click()
      }
      await history.waitFor()
    }
    await openHistory()
    const historySize = await history.evaluate(node => ({ width: node.getBoundingClientRect().width, header: node.querySelector('header').getBoundingClientRect().height, card: node.querySelector('.lark-doc-comment-history-item').getBoundingClientRect().width, main: node.querySelector('.lark-doc-comment-reply-main').getBoundingClientRect().width }))
    check('Document More opens a bounded history panel with the resolved attachment', historySize.width <= 362 && historySize.header >= 40 && historySize.card < historySize.width && await history.locator('.lark-doc-comment-attachment img').count() === 1, historySize)
    const historyInfoSize = await history.getByRole('button', { name: '历史评论查看权限', exact: true }).boundingBox()
    check('History Info keeps a visible and focusable target', historyInfoSize.width >= 24 && historyInfoSize.height >= 24, historyInfoSize)
    await history.getByRole('button', { name: '历史评论查看权限', exact: true }).hover()
    await page.getByRole('tooltip').getByText('仅支持可编辑文档的用户查看', { exact: true }).waitFor()
    check('History Info shows the edit-permission explanation', await page.getByRole('tooltip').getByText('仅支持可编辑文档的用户查看', { exact: true }).isVisible())
    await page.screenshot({ path: path.join(evidenceDir, 'master-parity-local-comments-history-attachment.png') })
    await history.getByRole('button', { name: '重新打开', exact: true }).click()
    await waitForThreads(page, threads => threads[0]?.resolved === false, 'reopen')
    await panel().waitFor()
    check('Reopen restores the active thread and its image', await panel().locator('.lark-doc-comment-attachment img').count() === 1)
    check('Reopen retains the history popup at its empty state', await history.getByText('在这可查看所有已解决的评论', { exact: true }).isVisible())
    await page.mouse.click(500, 90)
    await history.waitFor({ state: 'detached' })
    check('A real outside click dismisses history before replying', await history.count() === 0)
    await input.click()
    await page.keyboard.insertText('翻译与举报核验')
    await panel().getByRole('button', { name: '回复', exact: true }).click()
    await waitReplies(2)
    const translating = await more(1)
    await translating.getByRole('menuitem', { name: '翻译为英语', exact: true }).click()
    await panel().getByText('Translated by AI', { exact: true }).waitFor()
    check('Translation changes presentation while preserving provider source text', (await panel().innerText()).includes('Translated fixture reply') && (await threads())[0].replies[1].content === '翻译与举报核验')
    await panel().getByRole('button', { name: '查看原文', exact: true }).hover()
    check('Translation hover exposes the original text', await panel().locator('.lark-doc-comment-original-text').isVisible())
    await panel().getByRole('button', { name: '查看原文', exact: true }).click()
    check('Original action returns to untranslated content', await panel().getByText('Translated by AI', { exact: true }).count() === 0)
    await context.route('https://report.example.test/**', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<title>本地举报表单</title><p>举报表单核验</p>' }))
    const reporting = await more(1), popupEvent = page.waitForEvent('popup')
    await reporting.getByRole('menuitem', { name: '举报', exact: true }).click()
    const popup = await popupEvent
    await popup.waitForURL('https://report.example.test/form')
    await popup.getByText('举报表单核验', { exact: true }).waitFor()
    check('Report opens the configured form in a separate page without an opener', await popup.evaluate(() => window.opener === null))
    await popup.close()
    await page.bringToFront()
    const savedUrl = (await threads())[0].replies[0].attachments[0].url
    await page.evaluate(() => window.__commentDoc.setUploader({ retry: { attempts: 1 }, upload: async () => { throw new Error('评论图片上传故障核验') } }))
    chooser = page.waitForEvent('filechooser')
    await panel().getByRole('button', { name: '插入图片', exact: true }).click()
    await (await chooser).setFiles(fixture)
    await panel().locator('.lark-doc-comment-attachment-retry').waitFor()
    check('Upload failure retains the preview, explains its error on hover and disables reply', await panel().getByRole('button', { name: '回复', exact: true }).isDisabled() && (await panel().locator('.lark-doc-comment-attachment.is-draft').getAttribute('title')).includes('评论图片上传故障核验'))
    await page.evaluate(url => window.__commentDoc.setUploader({ upload: async () => ({ url }) }), savedUrl)
    await panel().locator('.lark-doc-comment-attachment-retry').click()
    await page.waitForFunction(() => !document.querySelector('.lark-doc-comment-attachment-retry'))
    await panel().getByRole('button', { name: '回复', exact: true }).click()
    await waitReplies(3)
    check('Explicit retry saves the pure-image reply', (await threads())[0].replies[2].content === '' && (await threads())[0].replies[2].attachments.length === 1)
    await panel().getByRole('button', { name: '预览评论图片1', exact: true }).first().click()
    await viewer.waitFor()
    await page.evaluate(async () => {
      const session = window.__commentDoc.getSession()
      session.setProvider('authorization', { getCapabilities: async () => ({ canView: false, canEdit: false, canComment: false }) })
      await session.refreshCapabilities()
    })
    await viewer.waitFor({ state: 'detached' })
    check('View-permission revocation closes preview and removes image elements', await page.locator('.lark-doc-comment-attachment img').count() === 0)
    await page.evaluate(async () => {
      const session = window.__commentDoc.getSession()
      // 远端能力只认显式 true（normalizeRemoteCapabilities），恢复时要写全，
      // 否则漏写的 canResolveComment 会退回 false。
      session.setProvider('authorization', { getCapabilities: async () => ({ canView: true, canEdit: true, canComment: true,
        canResolveComment: true, canCreateVersion: true, canRestoreVersion: true, canExport: true, canCopy: true, canManagePermission: false }) })
      await session.refreshCapabilities()
      window.__historyDeletionCalls = 0
      window.__commentProvider.deleteThread = async () => { window.__historyDeletionCalls++; throw new Error('History is read-only') }
    })
    await page.locator('.tiptap .lark-doc-comment').first().click()
    await panel().waitFor()
    await panel().getByRole('button', { name: '解决评论', exact: true }).click()
    await openHistory()
    const historyDelete = history.getByRole('button', { name: '删除评论线程', exact: true })
    check('History keeps the resolved record and exposes no enabled deletion',
      await historyDelete.isDisabled() && (await threads()).length === 1)
    await historyDelete.evaluate(button => button.click())
    check('Activating the disabled history action cannot call the provider',
      await page.evaluate(() => window.__historyDeletionCalls) === 0 && (await threads()).length === 1)
    await page.keyboard.press('Escape')
    check('History remains open on Escape (FR-652)', await history.isVisible())
    await page.mouse.click(500, 90)
    await history.waitFor({ state: 'detached' })
    await page.evaluate(async () => {
      window.__commentProvider = window.__larkDocComments.createMemoryCommentsProvider()
      const doc = window.__commentDoc
      doc.getSession().setProvider('comments', window.__commentProvider)
      await doc._handle.nativeHost.host.loadComments()
    })
    await openHistory()
    await history.getByText('在这可查看所有已解决的评论', { exact: true }).waitFor()
    const emptyState = await history.locator('.lark-doc-comment-history-empty').evaluate(node => ({
      height: node.getBoundingClientRect().height,
      graphic: node.querySelector('.lark-doc-comment-history-illustration')?.getAttribute('aria-hidden'),
      centered: getComputedStyle(node).justifyContent === 'center',
    }))
    check('Empty history centers a decorative illustration within the available height', emptyState.height >= 142 && emptyState.graphic === 'true' && emptyState.centered, emptyState)
    await page.screenshot({ path: path.join(evidenceDir, 'master-parity-local-comments-history-empty.png') })
    await verifySelectionEntries(page, check)
    check('The offline reaction catalog makes no Feishu CDN requests', remoteRequests.length === 0, remoteRequests)
    check('No uncaught page errors', errors.length === 0, errors)
  } catch (error) {
    // 截图超时不该盖住真实报错：证据拿不到就只丢证据。
    await page.screenshot({ path: path.join(evidenceDir, 'master-parity-local-comments-failure.png') }).catch(() => {})
    console.error(error)
    throw error
  } finally {
    fs.writeFileSync(path.join(evidenceDir, 'master-parity-local-comments.json'), JSON.stringify(results, null, 2))
    await browser.close()
  }
}

async function verifySelectionEntries(page, check) {
  const fixture = fs.readFileSync(path.join(evidenceDir, 'master-parity-upload-fixture.png')).toString('base64')
  await page.evaluate(src => {
    window.__commentDoc.destroy()
    window.__commentElement.remove()
    const element = document.createElement('div')
    document.body.appendChild(element)
    window.__commentElement = element
    window.__commentProvider = window.__larkDocComments.createMemoryCommentsProvider()
    window.__selectionCalls = []
    window.__selectionFail = false
    window.__imageCalls = []
    window.__commentDoc = new window.__commentFacade({ element, storage: 'none',
      comments: window.__commentProvider, user: { id: 'browser-owner', name: '我' },
      mentionSource: [{ kind: 'user', id: 'local-recipient', name: '选区核验接收人' }],
      onSelectionShare: async payload => {
        window.__selectionCalls.push({ selection: payload.selection, recipients: payload.recipients, message: payload.message, url: payload.url })
        if (window.__selectionFail) throw new Error('选区分享失败核验')
        return true
      },
      onImageShare: async payload => { window.__imageCalls.push(payload.image.blockId); return true },
      content: { type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: '分享上文' }] },
        { type: 'table', attrs: { blockId: 'browser_rectangle' }, content: Array.from({ length: 3 }, (_, row) => ({ type: 'tableRow', content: Array.from({ length: 3 }, (_, col) => ({ type: 'tableCell', attrs: { colwidth: [100] }, content: [{ type: 'paragraph', content: [{ type: 'text', text: `${'ABC'[col]}${row + 1}` }] }] })) })) },
        { type: 'linkEmbed', attrs: { blockId: 'browser_link', href: 'https://www.barenkeji.com', view: 'preview' } },
        { type: 'image', attrs: { blockId: 'browser_cross_share_image', src, width: 323, naturalWidth: 323, naturalHeight: 275 } },
        { type: 'paragraph', content: [{ type: 'text', text: '分享下文' }] },
      ] },
    })
  }, `data:image/png;base64,${fixture}`)
  const composer = page.getByRole('dialog', { name: '添加评论', exact: true })
  const panel = page.getByRole('dialog', { name: '评论', exact: true })
  const share = page.getByRole('dialog', { name: '分享给', exact: true })
  const tableTools = page.getByRole('toolbar', { name: '表格工具', exact: true })
  const linkTools = page.getByRole('toolbar', { name: '链接工具', exact: true })
  const content = () => page.evaluate(() => window.__commentDoc.getJSON())
  const threads = () => page.evaluate(() => window.__commentProvider.list())
  const dragRectangle = async () => {
    await page.locator('.tiptap td').first().scrollIntoViewIfNeeded()
    const points = await page.locator('.tiptap td').evaluateAll(cells => [cells[0], cells[4]].map(cell => { const r = cell.getBoundingClientRect(); return { x: r.x + 16, y: r.y + 20 } }))
    await page.mouse.click(points[0].x, points[0].y)
    await page.mouse.move(points[0].x, points[0].y)
    await page.mouse.down()
    await page.mouse.move(points[1].x, points[0].y, { steps: 6 })
    await page.mouse.move(points[1].x, points[1].y, { steps: 6 })
    await page.mouse.up()
    await page.waitForFunction(() => document.querySelectorAll('.tiptap td.selectedCell').length === 4)
  }
  const hoverLink = async () => {
    const link = page.locator('.tiptap [data-type="link-embed"], .tiptap [data-type="bookmark"]')
    await link.scrollIntoViewIfNeeded()
    await page.mouse.move(1500, 90)
    if (await link.getAttribute('data-view') === 'preview') {
      // Stay on the preview border so the embedded frame does not capture hover.
      const box = await link.locator('.lark-doc-link-preview-body').boundingBox()
      await page.mouse.move(box.x - 8, box.y + box.height / 2, { steps: 12 })
      await page.mouse.move(box.x + 0.25, box.y + box.height / 2, { steps: 4 })
    } else await link.hover()
    await linkTools.waitFor()
  }
  const before = await content()
  await dragRectangle()
  check('Real rectangle dragging exposes configured comment and selection-share controls', await tableTools.getByRole('button', { name: '添加评论', exact: true }).isVisible() && await tableTools.getByRole('button', { name: '分享', exact: true }).isVisible())
  await tableTools.getByRole('button', { name: '添加评论', exact: true }).click()
  await composer.waitFor()
  check('Table comment draft quotes all four selected cells in document order', (await composer.innerText()).includes('A1 B1 A2 B2'))
  await composer.getByRole('textbox', { name: '输入评论', exact: true }).fill('矩形四格评论')
  await composer.getByRole('button', { name: '发送', exact: true }).click()
  await panel.waitFor({ timeout: 8000 })
  const marked = await page.locator('.tiptap td').evaluateAll(cells => cells.map((cell, index) => cell.querySelector('.lark-doc-comment') ? index : -1).filter(index => index >= 0))
  const saved = (await threads())[0]
  check('Comment persistence anchors the real table and marks exactly A1/B1/A2/B2', JSON.stringify(marked) === '[0,1,3,4]' && saved.quote === 'A1 B1 A2 B2' && saved.anchor.blockId === 'browser_rectangle', { marked, anchor: saved.anchor })
  await panel.getByRole('button', { name: '解决评论', exact: true }).click()
  await waitForThreads(page, threads => threads[0]?.resolved === true, 'resolve table comment')
  await dragRectangle()
  await tableTools.getByRole('button', { name: '分享', exact: true }).click()
  await share.waitFor()
  check('Table share previews the entire nine-cell table with only the selected four tinted', await share.locator('td').count() === 9 && await share.locator('td.selectedCell').count() === 4 && await share.locator('iframe,script,[contenteditable]').count() === 0)
  await share.getByRole('combobox').click()
  await share.getByRole('option').filter({ hasText: '选区核验接收人' }).click()
  await share.getByRole('textbox', { name: '添加留言', exact: true }).fill('矩形发送留言')
  await page.evaluate(() => { window.__selectionFail = true })
  await share.getByRole('button', { name: /^发送/ }).click()
  await share.getByRole('alert').filter({ hasText: '选区分享失败核验' }).waitFor()
  check('Selection-share rejection preserves the actual recipient and message for retry', await share.getByRole('button', { name: '移除选区核验接收人', exact: true }).count() === 1 && await share.getByRole('textbox', { name: '添加留言' }).inputValue() === '矩形发送留言')
  await page.evaluate(() => { window.__selectionFail = false })
  await share.getByRole('button', { name: /^发送/ }).click()
  await share.waitFor({ state: 'detached' })
  const payload = await page.evaluate(() => window.__selectionCalls.at(-1))
  check('The selection provider receives only the true 2×2 rectangle and its resolvable block link', payload.selection.type === 'cell' && payload.selection.blockId === 'browser_rectangle' && payload.url.endsWith('#share-browser_rectangle') && !JSON.stringify(payload.selection.content).includes('C1') && JSON.stringify(payload.selection.content).includes('B2') && payload.recipients[0].id === 'local-recipient', payload)
  await hoverLink()
  const previewSize = await linkTools.boundingBox()
  check('Configured link-preview toolbar matches the source 321×42 controls', previewSize.width === 321 && previewSize.height === 42 && await linkTools.getByRole('button', { name: '分享', exact: true }).isVisible() && await linkTools.getByRole('button', { name: '添加评论', exact: true }).isVisible(), previewSize)
  await linkTools.getByRole('button', { name: '添加评论', exact: true }).click()
  await composer.waitFor()
  check('Preview comment uses the exact source quote without inserting fake inline text', (await composer.innerText()).includes('[网页]'))
  await composer.getByRole('textbox', { name: '输入评论', exact: true }).fill('预览网页评论')
  await composer.getByRole('button', { name: '发送', exact: true }).click()
  await waitForThreads(page, threads => threads.length === 2, 'link comment')
  const linkThread = (await threads()).find(thread => thread.quote === '[网页]')
  check('Preview comment persists as an atom-block anchor', linkThread?.anchor.blockId === 'browser_link' && (await content()).content.find(node => node.type === 'linkEmbed').type === 'linkEmbed')
  await page.mouse.click(1500, 90)
  await hoverLink()
  await linkTools.getByRole('button', { name: '分享', exact: true }).click()
  await share.waitFor()
  const size = await share.evaluate(node => ({ rect: node.getBoundingClientRect().toJSON(), stage: node.querySelector('.lark-doc-selection-share-content').getBoundingClientRect().toJSON(), card: node.querySelector('.lark-doc-selection-share-unsupported').getBoundingClientRect().toJSON(), font: getComputedStyle(node.querySelector('.lark-doc-selection-share-unsupported p')).fontSize, excerpt: node.querySelector('.lark-doc-image-share-preview-frame').getBoundingClientRect().toJSON() }))
  check('Preview sharing renders a static unsupported card in the source-sized dialog', size.rect.width === 500 && size.rect.height === 518 && (await share.innerText()).includes('内嵌网页') && (await share.innerText()).includes('该内容暂不支持预览') && await share.locator('iframe').count() === 0 && Math.abs(size.excerpt.height - 228.8) < 0.2 && Math.abs(size.card.width - 275.2) < 0.2 && Math.abs(size.card.height - 158.4) < 0.2 && size.font === '14px', size)
  await share.screenshot({ path: path.join(evidenceDir, 'master-parity-local-link-selection-share.png') })
  await share.getByRole('button', { name: '取消', exact: true }).click()
  await hoverLink()
  await linkTools.locator('.lark-doc-link-view-trigger').click()
  await page.getByRole('menuitemradio', { name: '卡片视图', exact: true }).click()
  await hoverLink()
  const cardSize = await linkTools.boundingBox()
  check('Configured link-card toolbar matches the source 248×42 controls', cardSize.width === 248 && cardSize.height === 42, cardSize)
  await linkTools.getByRole('button', { name: '添加评论', exact: true }).click()
  await composer.waitFor()
  check('Card comment uses the exact source card quote', (await composer.innerText()).includes('[网页卡片]'))
  await page.mouse.click(1500, 90)
  const image = page.locator('.tiptap .lark-doc-image').first()
  await image.scrollIntoViewIfNeeded()
  await image.locator('.lark-doc-image-img').hover()
  await image.getByRole('button', { name: '分享图片', exact: true }).click()
  await share.waitFor()
  const imageGeometry = await share.locator('.lark-doc-image-share-preview-frame img').evaluate(image => ({ height: image.parentElement.style.height, rect: image.getBoundingClientRect().toJSON() }))
  check('Image sharing after a selection card clears the old fixed-height viewport', imageGeometry.height === '' && Math.abs(imageGeometry.rect.width / imageGeometry.rect.height - 323 / 275) < 0.01, imageGeometry)
  await share.getByRole('button', { name: '取消', exact: true }).click()
  check('Selection sharing never calls the image provider or mutates unrelated document blocks', await page.evaluate(() => window.__imageCalls.length === 0) && (await content()).content.filter(node => node.type === 'paragraph').map(node => node.content?.[0]?.text).join('|') === before.content.filter(node => node.type === 'paragraph').map(node => node.content?.[0]?.text).join('|'))
  await page.evaluate(() => window.__commentDoc.setReadonly(true))
  await hoverLink()
  check('Readonly links retain share and comment capability while hiding view conversion', await linkTools.getByRole('button', { name: '分享', exact: true }).isVisible() && await linkTools.getByRole('button', { name: '添加评论', exact: true }).isVisible() && await linkTools.locator('.lark-doc-link-view-trigger').isHidden())
}

main().catch(error => { console.error(error); process.exitCode = 1 })
