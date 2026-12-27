'use strict'

// Real Vue2 host: file chooser -> upload adapter -> native image controls -> document serialization.
const assert = require('assert')
const fs = require('fs')
const path = require('path')
const { chromium } = require('playwright-core')
const baseUrl = process.argv[2] || 'http://127.0.0.1:58742/lark-doc?verify=1'
const evidenceDir = process.env.LARK_DOC_EVIDENCE_DIR || '/tmp/lark-doc-v12e'
const fixture = path.join(evidenceDir, 'master-parity-upload-fixture.png')
const results = []

async function main() {
  assert(fs.existsSync(fixture), 'Provide the valid 323×275 PNG test fixture in the evidence directory')
  const browser = await chromium.launch({ executablePath: process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined, chromiumSandbox: false, headless: true })
  const context = await browser.newContext({ viewport: { width: 1680, height: 1050 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  const viewerRequests = []
  let diagnostic = null
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    if (new URL(request.url()).pathname.endsWith('/lark-doc-element.umd.min.mediaViewer.js')) viewerRequests.push(request.url())
  })
  const check = (name, passed, detail) => { results.push({ name, passed, detail }); console.log(`${passed ? 'PASS' : 'FAIL'} ${name}`); assert(passed, name) }
  const image = () => page.locator('.lark-doc-image').first()
  const attrs = () => page.evaluate(() => window.__imageDoc.getJSON().content.find(node => node.type === 'image').attrs)
  const click = async locator => {
    await locator.scrollIntoViewIfNeeded()
    const r = await locator.boundingBox(), viewport = page.viewportSize()
    assert(r)
    assert(r.y + r.height / 2 >= 0 && r.y + r.height / 2 <= viewport.height && r.x + r.width / 2 >= 0 && r.x + r.width / 2 <= viewport.width, 'Mouse target must remain inside the viewport')
    // Wait for the current control to settle and pass hit testing after a lazy panel or toolbar moves.
    await locator.click()
  }
  const tool = async label => { await page.mouse.move(1550, 950); await image().locator('.lark-doc-image-img').hover(); await click(image().getByRole('button', { name: label, exact: true })) }
  const drag = async (locator, dx, dy = 0) => { const r = await locator.boundingBox(); assert(r); await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await page.mouse.down(); await page.mouse.move(r.x + r.width / 2 + dx, r.y + r.height / 2 + dy, { steps: 12 }); await page.mouse.up() }
  try {
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.__larkDoc?.getEditor?.())
    const classic = await page.evaluate(() => Array.from(document.scripts).some(script => script.src.endsWith('/lark-doc-element.umd.min.js')))
    await page.evaluate(() => {
      const Facade = window.__larkDoc.document?.constructor || window.__larkDoc.constructor
      window.__larkDoc.destroy()
      const element = document.createElement('div')
      document.body.appendChild(element)
      window.__imageUploads = []
      window.__imageReplaceFail = false
      window.__imageComments = window.__larkDocComments.createMemoryCommentsProvider()
      window.__imageShareCalls = []
      window.__imageShareFail = false
      window.__imageDoc = new Facade({ element, storage: 'none', content: '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>reefed</p></li></ul><p></p>',
        comments: window.__imageComments, user: { id: 'fixture-author', name: '本地核验用户' },
        mentionSource: [{ kind: 'user', id: 'fixture-recipient', name: '本地核验接收人' }, { kind: 'chat', id: 'fixture-chat', name: '本地核验会话' }],
        onImageShare: async payload => {
          window.__imageShareCalls.push({ recipients: payload.recipients, message: payload.message, blockId: payload.image.blockId, url: payload.url })
          if (window.__imageShareFail) throw new Error('宿主分享失败核验')
          return true
        },
        uploadImage: (file, context = {}) => new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          if (context.source === 'replace' && window.__imageReplaceFail) { reject(new Error('图片替换失败核验')); return }
          window.__imageUploads.push({ name: file.name, type: file.type, source: context.source || '' })
          resolve({ url: reader.result, attchId: 'fixture-attachment' })
        }
        reader.onerror = reject
        reader.readAsDataURL(file)
      }) })
    })
    await click(page.locator('.tiptap p').last())
    await page.keyboard.type('/')
    const chooser = page.waitForEvent('filechooser')
    await click(page.locator('[data-command-id="image"]'))
    await (await chooser).setFiles(fixture)
    await image().locator('img').waitFor()
    await page.waitForFunction(() => document.querySelector('.lark-doc-image-img')?.naturalWidth === 323)
    check('File chooser uploads the PNG once and retains its attachment', (await attrs()).attchId === 'fixture-attachment' && await page.evaluate(() => window.__imageUploads.length) === 1)
    let r = await image().locator('.lark-doc-image-img').boundingBox()
    check('Natural image renders at 323×275', Math.abs(r.width - 323) < 1 && Math.abs(r.height - 275) < 1, r)
    const checkImageHandle = async label => {
      const current = await image().boundingBox()
      if (current.height > page.viewportSize().height - 150) {
        if (current.y < 80 || current.y > page.viewportSize().height - 160) await page.evaluate(top => scrollBy(0, top - 200), current.y)
      } else await image().scrollIntoViewIfNeeded()
      const frame = await image().boundingBox()
      await page.mouse.move(20, 20)
      await page.mouse.move(frame.x + 3, frame.y + Math.min(80, frame.height / 2))
      await image().locator('.lark-doc-image-toolbar').waitFor()
      await page.locator('.lark-doc-block-handle-main').waitFor()
      const geometry = await page.evaluate(() => {
        const frame = document.querySelector('.lark-doc-image-frame').getBoundingClientRect(), handle = document.querySelector('.lark-doc-block-handle-main').getBoundingClientRect()
        return { imageTop: frame.top, handleTop: handle.top, imageHeight: frame.height, scroll: scrollY }
      })
      check(`Image block handle aligns with the image top ${label}`, Math.abs(geometry.imageTop - geometry.handleTop) <= 1, geometry)
    }
    await checkImageHandle('with task above and floating toolbar mounted')
    const imageScroll = await page.evaluate(() => scrollY)
    await page.evaluate(() => { document.body.style.minHeight = '3000px' })
    await page.mouse.wheel(0, 80)
    await page.waitForFunction(before => scrollY > before, imageScroll)
    await checkImageHandle('after scrolling')
    await page.mouse.wheel(0, -80)
    await page.waitForFunction(before => Math.abs(scrollY - before) <= 1, imageScroll)
    await page.evaluate(() => { document.body.style.minHeight = '' })
    if (process.argv.includes('--handle-anchor-only')) {
      await page.evaluate(() => {
        const canvas = document.createElement('canvas'); canvas.width = 323; canvas.height = 1600
        canvas.getContext('2d').fillRect(0, 0, 323, 1600)
        window.__imageDoc.setContent({ type: 'doc', content: [{ type: 'image', attrs: { src: canvas.toDataURL(), width: 323, naturalWidth: 323, naturalHeight: 1600, caption: '高图片说明' } }, { type: 'paragraph' }] })
      })
      await page.waitForFunction(() => document.querySelector('.lark-doc-image-img')?.naturalHeight === 1600)
      await checkImageHandle('for a 1600px tall image with caption')
      await page.mouse.wheel(0, 80)
      await checkImageHandle('for the tall image after scrolling')
      return
    }
    // Exercise the user's plus path with a real click, cancellation and the same file again.
    const openImagePicker = async () => {
      const empty = page.locator('.tiptap > p').last()
      await empty.hover()
      await page.locator('.lark-doc-empty-block-insert').hover()
      await page.locator('.lark-doc-command-menu.is-plus').waitFor()
      const pending = page.waitForEvent('filechooser')
      await click(page.locator('.lark-doc-command-menu [data-command-id="image"]'))
      return pending
    }
    const firstImageId = (await attrs()).blockId
    await (await openImagePicker()).setFiles([])
    check('Cancelling the plus image chooser keeps the document and upload count', await page.locator('.lark-doc-image').count() === 1 && await page.evaluate(() => window.__imageUploads.length) === 1)
    await (await openImagePicker()).setFiles(fixture)
    await page.waitForFunction(() => document.querySelectorAll('.lark-doc-image').length === 2)
    check('The same PNG can be selected again through plus', await page.evaluate(() => window.__imageUploads.length) === 2)
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
    await page.waitForFunction(() => document.querySelectorAll('.lark-doc-image').length === 1)
    check('Undo removes the second image and preserves the first attachment', (await attrs()).blockId === firstImageId && (await attrs()).attchId === 'fixture-attachment')
    await image().locator('.lark-doc-image-img').hover()
    check('Resize circles stay hidden until image hover, then show all four', await image().locator('.lark-doc-image-resize:not(.is-hidden)').count() === 4)
    await drag(image().locator('[data-corner="bottom-right"]'), 70)
    check('Centered corner follows a 70px drag and resizes 323→463', (await attrs()).width === 463, await attrs())
    await tool('编辑图片说明')
    await page.keyboard.insertText('公开品牌图核验说明')
    await page.keyboard.press('Enter')
    check('Caption input commits into document and visible text', (await attrs()).caption === '公开品牌图核验说明' && await image().locator('figcaption').innerText() === '公开品牌图核验说明')
    await checkImageHandle('with a saved caption')
    const original = await attrs()
    await tool('裁剪')
    check('Crop is inline, with eight 24px handles and no modal', await image().locator('[data-crop-handle]').count() === 8 && await page.locator('.lark-doc-media-backdrop').count() === 0 && (await image().locator('[data-crop-handle]').first().boundingBox()).width === 24)
    await drag(image().locator('[data-crop-handle="e"]'), -60)
    await page.keyboard.press('Enter')
    const clipped = await attrs()
    r = await image().locator('.lark-doc-image-viewport').boundingBox()
    check('Crop preserves source/attachment/resize and records four-decimal bounds', clipped.src === original.src && clipped.attchId === original.attchId && clipped.width === 463 && Math.abs(clipped.crop[2] - 0.8704) < 0.0001 && Math.abs(r.width - 403) < 1 && Math.abs(r.height - 394.2) < 1, { attrs: { ...clipped, src: '[PNG]' }, rect: r })
    check('Crop does not upload another file', await page.evaluate(() => window.__imageUploads.length) === 2)
    await image().screenshot({ path: path.join(evidenceDir, 'master-parity-local-image-cropped.png') })
    await tool('重置图片')
    check('Conditional Reset restores the original crop while keeping resized dimensions', (await attrs()).crop === null && (await attrs()).width === 463)
    await tool('裁剪')
    await drag(image().locator('[data-crop-handle="e"]'), -60)
    await page.keyboard.press('Enter')
    await tool('裁剪')
    const region = await image().locator('.lark-doc-crop-region').boundingBox()
    check('Reentering exposes the saved crop and original image', Math.abs(region.width - 403) < 1 && Math.abs((await image().locator('.lark-doc-image-viewport').boundingBox()).width - 463) < 1)
    await drag(image().locator('[data-crop-handle="w"]'), 40)
    await page.keyboard.press('Escape')
    check('Escape discards the draft', JSON.stringify((await attrs()).crop) === JSON.stringify(clipped.crop))
    await tool('裁剪')
    await drag(image().locator('[data-crop-handle="e"]'), 80)
    await page.keyboard.press('Enter')
    check('Expanding bounds restores full image and retains resized width', (await attrs()).crop === null && (await attrs()).width === 463)
    await tool('裁剪')
    await drag(image().locator('[data-crop-handle="w"]'), 40)
    await page.mouse.click(1550, 950)
    check('Clicking outside commits the draft', Math.abs((await attrs()).crop[0] - 0.0864) < 0.0001 && await image().locator('[data-crop-handle]').count() === 0)
    const saved = await page.evaluate(() => window.__imageDoc.getJSON())
    await page.evaluate(doc => window.__imageDoc.setContent(doc), saved)
    check('JSON replacement restores the exact crop and caption', JSON.stringify((await attrs()).crop) === JSON.stringify(saved.content.find(node => node.type === 'image').attrs.crop) && (await attrs()).caption === original.caption)
    await tool('复制图片链接')
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    check('Copy action writes a genuine share anchor for this image', new URL(copied).hash === `#share-${(await attrs()).blockId}`)
    await tool('分享图片')
    const share = page.getByRole('dialog', { name: '分享给', exact: true })
    await share.waitFor()
    const shareRect = await share.boundingBox()
    const send = share.getByRole('button', { name: /^发送/ })
    check('Image share uses source 500×518 modal and disables send without recipients', shareRect.width === 500 && shareRect.height === 518 && await send.isDisabled(), shareRect)
    await share.getByRole('option').filter({ hasText: '本地核验接收人' }).click()
    await share.locator('.lark-doc-image-share-results').waitFor({ state: 'hidden' })
    check('Single select closes the dropdown while preserving input focus', await share.getByRole('combobox').evaluate(node => document.activeElement === node))
    await share.getByRole('combobox').click()
    await share.getByRole('option').filter({ hasText: '本地核验会话' }).click()
    await share.locator('.lark-doc-image-share-results').waitFor({ state: 'hidden' })
    check('Clicking the already focused input reopens and appends a second single selection', await share.getByRole('button', { name: /^移除本地核验/ }).count() === 2)
    await share.getByRole('button', { name: '移除本地核验会话' }).click()
    await click(share.locator('strong'))
    await share.getByRole('textbox', { name: '添加留言' }).fill('图片分享闭环留言')
    await page.evaluate(() => { window.__imageShareFail = true })
    await click(send)
    await share.getByRole('alert').filter({ hasText: '宿主分享失败核验' }).waitFor()
    check('Share rejection retains recipient, message and retryable dialog', await share.getByRole('textbox', { name: '添加留言' }).inputValue() === '图片分享闭环留言' && await share.getByRole('button', { name: '移除本地核验接收人' }).count() === 1)
    await page.evaluate(() => { window.__imageShareFail = false })
    await click(send)
    await share.waitFor({ state: 'detached' })
    const shared = await page.evaluate(() => window.__imageShareCalls)
    check('Successful share awaits the real host callback with recipients and image anchor', shared.length === 2 && shared[1].recipients[0].id === 'fixture-recipient' && shared[1].message === '图片分享闭环留言' && shared[1].blockId === (await attrs()).blockId)
    await tool('分享图片')
    check('Reopening clears prior share recipients and message', await share.getByRole('button', { name: /^发送/ }).isDisabled() && await share.getByRole('textbox', { name: '添加留言' }).inputValue() === '')
    await click(share.getByRole('button', { name: '取消', exact: true }))
    await tool('添加评论')
    const composer = page.getByRole('dialog', { name: '添加评论', exact: true })
    await composer.getByRole('textbox', { name: '输入评论' }).fill('图片评论闭环核验')
    await click(composer.getByRole('button', { name: '发送', exact: true }))
    await composer.waitFor({ state: 'detached' })
    const panel = page.locator('.lark-doc-comment-panel:not(.lark-doc-comment-composer)').first()
    await panel.locator('.lark-doc-comment-body').filter({ hasText: '图片评论闭环核验' }).waitFor()
    let threads = await page.evaluate(() => window.__imageComments.list())
    check('Image comment persists through the public provider with block identity and no document mutation', threads.length === 1 && threads[0].blockId === (await attrs()).blockId && JSON.stringify(await page.evaluate(() => window.__imageDoc.getJSON())) === JSON.stringify(saved))
    await panel.locator('.lark-doc-comment-reply').first().hover()
    await click(panel.getByRole('button', { name: '更多菜单' }).first())
    await click(panel.getByText('编辑', { exact: true }))
    await panel.getByRole('textbox', { name: '编辑评论' }).press('ControlOrMeta+a')
    await page.keyboard.insertText('图片评论已编辑')
    await click(panel.getByRole('button', { name: '确定', exact: true }))
    await panel.locator('.lark-doc-comment-edited').waitFor()
    threads = await page.evaluate(() => window.__imageComments.list())
    check('Editing confirms and persists content plus edited time', threads[0].replies[0].content === '图片评论已编辑' && threads[0].replies[0].editedAt > 0)
    await panel.getByRole('textbox', { name: '回复', exact: true }).fill('图片回复闭环核验')
    await click(panel.getByRole('button', { name: '回复', exact: true }))
    await panel.locator('.lark-doc-comment-body').filter({ hasText: '图片回复闭环核验' }).waitFor()
    check('Reply persists as a distinct provider reply', (await page.evaluate(() => window.__imageComments.list()))[0].replies.length === 2)
    await panel.locator('.lark-doc-comment-reply').first().hover()
    await click(panel.getByRole('button', { name: '更多菜单' }).first())
    await click(panel.getByText('删除', { exact: true }))
    await panel.locator('.lark-doc-comment-body').filter({ hasText: '图片评论已编辑' }).waitFor({ state: 'detached' })
    const remaining = (await page.evaluate(() => window.__imageComments.list()))[0].replies
    check('Deleting the first image comment preserves the later reply', remaining.length === 1 && remaining[0].content === '图片回复闭环核验')
    await panel.locator('.lark-doc-comment-reply').first().hover()
    await click(panel.getByRole('button', { name: '更多菜单' }).first())
    await click(panel.getByText('删除', { exact: true }))
    await panel.waitFor({ state: 'detached' })
    check('Deleting the final image reply removes the thread from provider storage', (await page.evaluate(() => window.__imageComments.list())).length === 0)
    await page.evaluate(() => window.__imageDoc.setReadonly(true))
    if (classic) check('Classic Element does not fetch the viewer during inline image and comment work', viewerRequests.length === 0, viewerRequests.slice())
    await click(image().locator('.lark-doc-image-img'))
    const viewer = page.locator('.lark-doc-image-viewer-shell')
    await viewer.waitFor()
    if (classic) check('First preview loads exactly one viewer script from the current origin', viewerRequests.length === 1 &&
      new URL(viewerRequests[0]).origin === new URL(baseUrl).origin, viewerRequests.slice())
    check('Read mode image click opens viewer without mutation controls', await image().locator('.lark-doc-image-toolbar').count() === 0 && await viewer.getAttribute('role') === 'dialog')
    const projection = await viewer.locator('.lark-doc-image-viewer-projection').boundingBox()
    check('Viewer projects the saved cropped region rather than exposing full image', Math.abs(projection.width - (323 * (1 - saved.content.find(node => node.type === 'image').attrs.crop[0]) * 2.55)) < 1)
    await click(viewer.locator('[data-viewer-action="comment"]'))
    check('Viewer comment button opens the measured 295px sidebar', (await viewer.locator('.lark-doc-image-viewer-comments').boundingBox()).width === 295)
    await viewer.getByRole('textbox', { name: '输入评论' }).fill('阅读模式图片评论核验')
    await click(viewer.getByRole('button', { name: '发送', exact: true }))
    await viewer.locator('.lark-doc-comment-body').filter({ hasText: '阅读模式图片评论核验' }).waitFor()
    check('Viewer comments persist in read mode without changing document content', (await page.evaluate(() => window.__imageComments.list())).length === 1 && JSON.stringify(await page.evaluate(() => window.__imageDoc.getJSON())) === JSON.stringify(saved))
    await click(viewer.locator('[data-viewer-action="comment"]'))
    await click(viewer.locator('[data-viewer-action="original"]'))
    check('Original size is 100 percent', await viewer.locator('.lark-doc-image-viewer-percentage').innerText() === '100%')
    await click(viewer.locator('[data-viewer-action="in"]'))
    check('Zoom step matches source 1.15 ratio', await viewer.locator('.lark-doc-image-viewer-percentage').innerText() === '115%')
    for (let step = 0; step < 20 && await viewer.locator('[data-viewer-action="in"]').isEnabled(); step += 1) await click(viewer.locator('[data-viewer-action="in"]'))
    check('Zoom stops at the source 500 percent ceiling', await viewer.locator('.lark-doc-image-viewer-percentage').innerText() === '500%' && await viewer.locator('[data-viewer-action="in"]').isDisabled())
    for (let step = 0; step < 60 && await viewer.locator('[data-viewer-action="out"]').isEnabled(); step += 1) await click(viewer.locator('[data-viewer-action="out"]'))
    check('Zoom reaches the source 10 percent minimum', await viewer.locator('.lark-doc-image-viewer-percentage').innerText() === '10%' && await viewer.locator('[data-viewer-action="out"]').isDisabled())
    await click(viewer.locator('[data-viewer-action="original"]'))
    await click(viewer.locator('[data-viewer-action="rotate"]'))
    check('Rotation affects viewer only', await viewer.locator('.lark-doc-image-viewer-projection').evaluate(node => node.style.transform.includes('90deg')) && JSON.stringify(await page.evaluate(() => window.__imageDoc.getJSON())) === JSON.stringify(saved))
    const download = page.waitForEvent('download')
    await click(viewer.locator('[data-viewer-action="download"]'))
    const downloaded = await download
    check('Download produces an actual image file', fs.statSync(await downloaded.path()).size > 0)
    const bytes = fs.readFileSync(await downloaded.path())
    check('Downloaded PNG contains only the visible crop in natural pixels', bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' && bytes.readUInt32BE(16) === Math.floor(323 * (1 - saved.content.find(node => node.type === 'image').attrs.crop[0])) && bytes.readUInt32BE(20) === 275)
    await viewer.screenshot({ path: path.join(evidenceDir, 'master-parity-local-image-viewer.png') })
    await page.keyboard.press('Escape')
    check('Escape closes viewer', await viewer.count() === 0)
    let blockedRequests = 0
    await page.route('https://blocked.example/**', route => { blockedRequests += 1; return route.abort() })
    for (const mode of ['offline', 'allowlist']) {
      await page.evaluate(mode => {
        window.__imageDoc.setReadonly(false)
        window.__imageDoc.patchProps({ config: { network: { mode, allowlist: ['allowed.example'] } } })
        window.__imageDoc.setContent({ type: 'doc', content: [{ type: 'image', attrs: { src: 'https://blocked.example/original.png', width: 323 } }] })
      }, mode)
      await page.waitForTimeout(100)
      check(`${mode} mode does not expose a Reset or load a blocked original`, await image().locator('img[src]').count() === 0 && await image().locator('[data-action="reset"]').count() === 0 && blockedRequests === 0)
    }
    const blockedReplace = image().getByRole('button', { name: '替换图片', exact: true })
    check('Blocked image exposes a visible replace action when an uploader is configured', await blockedReplace.isVisible() && await blockedReplace.isEnabled())
    const replaceChooser = page.waitForEvent('filechooser')
    await click(blockedReplace)
    await (await replaceChooser).setFiles(fixture)
    await page.waitForFunction(() => document.querySelector('.lark-doc-image-img')?.getAttribute('src')?.startsWith('data:image/'))
    check('Blocked image replacement opens the chooser and writes a new local image', (await attrs()).src.startsWith('data:image/') && (await page.evaluate(() => window.__imageUploads.at(-1)?.source)) === 'replace' && await image().locator('.lark-doc-image-blocked').evaluate(node => node.classList.contains('is-hidden')))

    await page.evaluate(() => {
      window.__imageReplaceFail = true
      window.__imageDoc.setContent({ type: 'doc', content: [{ type: 'image', attrs: { src: 'https://blocked.example/rejected.png', width: 323 } }] })
    })
    await page.waitForTimeout(120)
    await page.evaluate(() => window.__imageDoc.setReadonly(true))
    await page.waitForTimeout(120)
    check('Blocked image replacement is disabled in readonly mode', await image().getByRole('button', { name: '替换图片', exact: true }).isDisabled())
    await page.evaluate(() => window.__imageDoc.setReadonly(false))
    await page.waitForTimeout(120)
    const rejectedBefore = await attrs()
    const rejectedChooser = page.waitForEvent('filechooser')
    await click(image().getByRole('button', { name: '替换图片', exact: true }))
    await (await rejectedChooser).setFiles(fixture)
    await image().locator('[role="alert"]').filter({ hasText: '图片替换失败核验' }).waitFor()
    const rejectedAfter = await attrs()
    const rejectedError = await image().locator('[role="alert"]').innerText()
    check('Replacement failure keeps the blocked source and exposes a retryable error', rejectedAfter.src === rejectedBefore.src && rejectedError.includes('图片替换失败核验'), { before: rejectedBefore.src, after: rejectedAfter.src, error: rejectedError })
    await page.evaluate(() => { window.__imageReplaceFail = false })
    await page.evaluate(src => {
      window.__imageDoc.setContent({ type: 'doc', content: [{ type: 'image', attrs: { src, originalSrc: 'https://blocked.example/original.png', width: 323, naturalWidth: 323, naturalHeight: 275, crop: [0, 0, 0.5, 1] } }] })
    }, original.src)
    await tool('重置图片')
    check('Offline Reset clears a local crop without restoring or requesting its blocked original', (await attrs()).src === original.src && (await attrs()).crop === null && blockedRequests === 0)
    await page.evaluate(src => {
      window.__imageDoc.setContent({ type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: '01 段落标题核验' }] },
        { type: 'image', attrs: { src, width: 323, naturalWidth: 323, naturalHeight: 275 } },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'H2 子标题核验' }] },
      ] })
    }, original.src)
    await tool('分享图片')
    await click(share.locator('strong'))
    const excerpt = share.locator('.lark-doc-image-share-excerpt')
    const excerptRect = await share.locator('.lark-doc-image-share-preview-frame').boundingBox()
    check('Share excerpt preserves adjacent content and the measured 400×397 composition', await excerpt.evaluate(node => node.style.height === '397px' && !!node.querySelector('.is-after h2')) && (await excerpt.locator('.is-before').innerText()).includes('01 段落标题核验') && Math.abs(excerptRect.width - 257.90625) < 1 && excerptRect.height === 254)
    await share.screenshot({ path: path.join(evidenceDir, 'master-parity-local-image-share-context.png') })
    const recipientInput = share.getByRole('combobox', { name: '搜索接收人或会话' })
    await recipientInput.click()
    await click(share.getByRole('button', { name: '切换多选', exact: true }))
    check('Recipient mode reveals checkboxes and keeps the dropdown open', await share.locator('.lark-doc-image-share-check').count() === 2 && await share.getByRole('listbox', { name: '接收人或会话' }).isVisible())
    await recipientInput.press('ArrowDown')
    await recipientInput.press('Enter')
    await share.getByRole('button', { name: '移除本地核验会话' }).waitFor()
    check('Arrow and Enter select a recipient without sending', await share.getByRole('button', { name: '移除本地核验会话' }).count() === 1 && !await send.isDisabled())
    await recipientInput.press('Backspace')
    await share.getByRole('button', { name: '移除本地核验会话' }).waitFor({ state: 'detached' })
    await recipientInput.fill('v12e没有此接收人20261110')
    await share.getByText('没有匹配结果，换个关键词试试吧', { exact: true }).waitFor()
    check('Empty search uses source wording and cannot send', await send.isDisabled() && !await share.locator('.lark-doc-image-share-results-head').isVisible())
    await recipientInput.press('Escape')
    await share.waitFor({ state: 'detached' })
    await tool('分享图片')
    check('Reopen clears recipients and query while preserving source multiselect preference', await send.isDisabled() && await share.getByRole('button', { name: '切换单选', exact: true }).isVisible() && await share.locator('.lark-doc-image-share-check').count() === 2 && await recipientInput.inputValue() === '')
    await click(share.locator('strong'))
    await page.mouse.click(20, 20)
    await share.waitFor({ state: 'detached' })
    check('Backdrop click dismisses the share dialog like source', await share.count() === 0)
    await tool('分享图片')
    await click(share.locator('strong'))
    await click(share.getByRole('button', { name: '取消', exact: true }))
    await page.evaluate(src => window.__imageDoc.setContent({ type: 'doc', content: [
      { type: 'image', attrs: { src, width: 323, naturalWidth: 323, naturalHeight: 275 } },
      { type: 'paragraph', content: [{ type: 'text', text: 'gallery selection anchor' }] },
      { type: 'image', attrs: { src, width: 323, naturalWidth: 323, naturalHeight: 275 } },
    ] }), original.src)
    const gallery = page.getByRole('dialog', { name: '图片预览', exact: true })
    await click(page.getByText('gallery selection anchor', { exact: true }))
    await click(image().locator('.lark-doc-image-img'))
    await page.waitForFunction(() => document.querySelector('.lark-doc-image').classList.contains('is-selected'))
    check('First image click selects without opening its viewer', await gallery.count() === 0)
    await click(image().locator('.lark-doc-image-img'))
    await gallery.waitFor()
    check('Gallery starts at the selected image and disables the first boundary', await gallery.locator('.lark-doc-image-viewer-position').innerText() === '1/2' && await gallery.getByRole('button', { name: '上一张', exact: true }).isDisabled())
    await page.keyboard.press('ArrowRight')
    check('ArrowRight navigates to the next image and disables the final boundary', await gallery.locator('.lark-doc-image-viewer-position').innerText() === '2/2' && await gallery.getByRole('button', { name: '下一张', exact: true }).isDisabled())
    await click(gallery.getByRole('button', { name: '上一张', exact: true }))
    check('Gallery button returns to the previous image', await gallery.locator('.lark-doc-image-viewer-position').innerText() === '1/2')
    await page.keyboard.press('Escape')
    await gallery.waitFor({ state: 'detached' })
    await page.evaluate(() => {
      window.__imageDoc.setContent('<p></p><p>other caret</p>')
      window.__pendingImageUploads = []
      window.__imageDoc.setUploader({ retry: { attempts: 1 }, upload: (file, ctx) => new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          ctx.onProgress({ loaded: file.size * .4 })
          window.__pendingImageUploads.push({ name: file.name, signal: ctx.signal, resolve: () => resolve({ url: reader.result }), reject })
        }
        reader.onerror = reject
        reader.readAsDataURL(file)
      }) })
    })
    await click(page.locator('.tiptap p').first())
    await page.keyboard.type('/')
    const multiChooserEvent = page.waitForEvent('filechooser')
    await click(page.locator('[data-command-id="image"]'))
    const multiChooser = await multiChooserEvent
    const accepted = await multiChooser.element().getAttribute('accept')
    check('Native chooser accepts the eight source MIME variants and multiple files', multiChooser.isMultiple() && accepted === 'image/jpeg,image/jpg,image/png,image/gif,image/webp,image/bmp,image/x-bmp,image/x-ms-bmp')
    const fixtureBytes = fs.readFileSync(fixture)
    await multiChooser.setFiles([{ name: 'first.png', mimeType: 'image/png', buffer: fixtureBytes }, { name: 'second.png', mimeType: 'image/png', buffer: fixtureBytes }])
    await page.waitForFunction(() => document.querySelectorAll('.lark-doc-image-upload').length === 2 && document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow') === '40')
    const preview = page.locator('.lark-doc-image-upload-frame').first(), badge = page.locator('.lark-doc-image-upload-progress').first()
    const previewRect = await preview.boundingBox(), badgeRect = await badge.boundingBox()
    const editorRect = await page.locator('.tiptap').boundingBox()
    check('Two previews appear immediately; first progress badge is 65×28 at top-right 8px', Math.abs(previewRect.width - 323) < 1 && Math.abs(previewRect.height - 275) < 1 && badgeRect.width === 65 && badgeRect.height === 28 && Math.abs(badgeRect.y - previewRect.y - 8) < 1 && Math.abs(previewRect.x + previewRect.width - badgeRect.x - badgeRect.width - 8) < 1)
    check('Upload preview is centered in the document content like the completed image', Math.abs(previewRect.x + previewRect.width / 2 - editorRect.x - editorRect.width / 2) < 1)
    check('Preview URLs and pending file data stay outside serialized document', !JSON.stringify(await page.evaluate(() => window.__imageDoc.getJSON())).includes('blob:') && await page.locator('.lark-doc-image').count() === 0)
    await page.screenshot({ path: path.join(evidenceDir, 'master-parity-local-image-upload-progress.png') })
    await click(page.locator('.tiptap p').last())
    await page.keyboard.press('End')
    await page.keyboard.type(' edited')
    await page.evaluate(() => window.__pendingImageUploads[0].resolve())
    await page.waitForFunction(() => window.__pendingImageUploads.length === 2)
    await page.evaluate(() => window.__pendingImageUploads[1].resolve())
    await page.waitForFunction(() => document.querySelectorAll('.lark-doc-image').length === 2 && !document.querySelector('.lark-doc-image-upload'))
    const completed = await page.evaluate(() => ({ nodes: window.__imageDoc.getJSON().content.map(node => ({ type: node.type, alt: node.attrs?.alt })), caret: window.__imageDoc.getEditor().state.selection.$from.parent.textContent }))
    check('Completion keeps file order, original insertion point, and the user’s new caret', completed.nodes[0].alt === 'first.png' && completed.nodes[1].alt === 'second.png' && completed.caret === 'other caret edited', completed)
    await page.evaluate(() => { window.__imageDoc.setContent('<p>keep text</p>'); window.__pendingImageUploads = [] })
    await click(page.locator('.tiptap p').first())
    await page.keyboard.press('End')
    await page.evaluate(async src => {
      const blob = await (await fetch(src)).blob()
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    }, original.src)
    await page.keyboard.press('Meta+V')
    await page.locator('.lark-doc-image-upload').waitFor()
    await page.waitForFunction(() => window.__pendingImageUploads.length === 1)
    await page.keyboard.type('continued')
    check('Typing after paste enters the following paragraph below the pending image', await page.evaluate(() => {
      const editor = window.__imageDoc.getEditor()
      return editor.state.doc.childCount === 2 && editor.state.doc.firstChild.textContent === 'keep text' && editor.state.doc.lastChild.textContent === 'continued' && editor.state.selection.$from.parent === editor.state.doc.lastChild
    }))
    await click(page.locator('.lark-doc-image-upload-frame'))
    check('Selected upload preview uses the existing theme outline', await page.locator('.lark-doc-image-upload-frame').evaluate(node => {
      const style = getComputedStyle(node)
      const sample = document.createElement('span')
      sample.style.color = 'var(--ld-brand-chrome)'
      node.appendChild(sample)
      const matches = style.outlineStyle === 'solid' && style.outlineWidth === '2px' && !!style.getPropertyValue('--ld-brand-chrome').trim() && style.outlineColor === getComputedStyle(sample).color
      sample.remove()
      return matches
    }))
    await page.keyboard.press('Backspace')
    check('Real clipboard paste shows a preview; selecting and deleting it cancels upload', await page.locator('.lark-doc-image-upload').count() === 0 && await page.evaluate(() => window.__pendingImageUploads[0].signal.aborted))
    await page.evaluate(() => window.__pendingImageUploads[0].resolve())
    check('Late result after deleting the preview cannot restore the image', await page.locator('.lark-doc-image').count() === 0)
    await page.evaluate(() => window.__imageDoc.setContent('<p>keep text</p>'))
    await click(page.locator('.tiptap p').first())
    await page.keyboard.press('End')
    await page.keyboard.press('Meta+V')
    await page.locator('.lark-doc-image-upload').waitFor()
    await page.keyboard.press('Meta+z')
    check('Undo removes a pending paste without removing existing text', await page.locator('.lark-doc-image-upload').count() === 0 && await page.evaluate(() => window.__imageDoc.getText()) === 'keep text')
    await page.keyboard.press('Meta+Shift+z')
    await page.locator('.lark-doc-image-upload').waitFor()
    check('Redo restores the pending preview at its original insertion position', await page.locator('.lark-doc-image-upload').count() === 1 && await page.evaluate(() => window.__imageDoc.getEditor().state.doc.textContent) === 'keep text')
    await click(page.locator('.lark-doc-image-upload-frame'))
    await page.keyboard.press('Backspace')
    await page.evaluate(() => window.__imageDoc.setUploader({ retry: { attempts: 1 }, upload: async () => { throw new TypeError('Failed to fetch') } }))
    await page.locator('input[aria-label="选择本地图片"]').setInputFiles(fixture)
    const uploadErrors = page.locator('.lark-doc-image-upload-error')
    await uploadErrors.first().waitFor()
    const toastRects = await uploadErrors.evaluateAll(elements => elements.map(el => ({ text: el.innerText, top: el.getBoundingClientRect().top, height: el.getBoundingClientRect().height })))
    check('Failure removes the preview and shows the source’s two stacked error messages', await page.locator('.lark-doc-image-upload').count() === 0 && toastRects.length === 2 && toastRects[0].text.includes('上传失败，请检查网络连接后重试。') && toastRects[1].text.includes('上传图片失败') && toastRects[0].top === 40 && toastRects[1].top === 118 && toastRects.every(rect => rect.height === 54), toastRects)
    await page.screenshot({ path: path.join(evidenceDir, 'master-parity-local-image-upload-errors.png') })
    const dragSession = await context.newCDPSession(page)
    try {
      for (const below of [false, true]) {
        await page.evaluate(() => {
          window.__imageDoc.setContent('<p>drag target text</p><p>caret unchanged</p>')
          window.__pendingImageUploads = []
          window.__imageDoc.setUploader({ upload: (file, ctx) => new Promise(resolve => {
            const reader = new FileReader()
            reader.onload = () => window.__pendingImageUploads.push({ signal: ctx.signal, resolve: () => resolve({ url: reader.result }) })
            reader.readAsDataURL(file)
          }) })
        })
        await click(page.locator('.tiptap p').last())
        await page.keyboard.press('End')
        const target = await page.locator('.tiptap p').first().boundingBox()
        const x = target.x + 70, y = target.y + target.height * (below ? .8 : .25)
        const data = { items: [], files: [fixture], dragOperationsMask: 1 }
        await page.mouse.move(x, y)
        await dragSession.send('Input.dispatchDragEvent', { type: 'dragEnter', x, y, data })
        await dragSession.send('Input.dispatchDragEvent', { type: 'dragOver', x, y, data })
        await page.waitForFunction(() => document.querySelector('.lark-doc-drop-line')?.style.display !== 'none')
        const line = await page.locator('.lark-doc-drop-line').boundingBox()
        check(`Native file drag shows the ${below ? 'lower' : 'upper'} block insertion line`, Math.abs(line.y - target.y - (below ? target.height : 0)) <= 2, { line, target })
        check('External image dragging has one insertion indicator and hides the vendor text cursor', await page.locator('.prosemirror-dropcursor-inline:visible,.prosemirror-dropcursor-block:visible').count() === 0)
        await dragSession.send('Input.dispatchDragEvent', { type: 'drop', x, y, data })
        await page.locator('.lark-doc-image-upload').waitFor()
        await page.waitForFunction(() => window.__pendingImageUploads.length === 1)
        check('Drop previews a block and clears its insertion line without moving the caret', await page.locator('.lark-doc-drop-line').evaluate(el => el.style.display === 'none') && await page.evaluate(() => window.__imageDoc.getEditor().state.selection.$from.parent.textContent) === 'caret unchanged')
        await page.evaluate(() => window.__pendingImageUploads[0].resolve())
        await page.waitForFunction(() => document.querySelector('.lark-doc-image') && !document.querySelector('.lark-doc-image-upload'))
        const order = await page.evaluate(() => window.__imageDoc.getJSON().content.map(node => node.type))
        check(`Drop completes ${below ? 'after' : 'before'} the target paragraph without splitting its text`, JSON.stringify(order) === JSON.stringify(below ? ['paragraph', 'image', 'paragraph'] : ['image', 'paragraph', 'paragraph']) && await page.evaluate(() => window.__imageDoc.getEditor().state.doc.textContent) === 'drag target textcaret unchanged', order)
      }
    } finally { await dragSession.detach() }
    // Image AI uses an explicitly configured deterministic host, through the real toolbar/composer.
    await page.evaluate(original => {
      window.__imageAiRequests = []
      window.__imageDoc.patchProps({ config: { features: { ai: true, images: true }, network: { mode: 'open' } }, aiProvider: {
        supportsImages: true,
        stream(args) {
          const request = { args, cancelled: false }
          window.__imageAiRequests.push(request)
          args.onStart()
          return { cancel() { request.cancelled = true; args.onCancelled() } }
        },
      } })
      window.__imageDoc.setContent({ type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'image AI selection anchor' }] },
        { type: 'image', attrs: { ...original, naturalWidth: 323, naturalHeight: 275, crop: [.25, .25, .75, .75], originalSrc: 'https://blocked.example/never-send.png' } },
      ] })
      window.__imageAiBody = JSON.stringify(window.__imageDoc.getJSON())
    }, original)
    await page.waitForFunction(() => document.querySelector('.lark-doc-image-img')?.naturalWidth === 323)
    await click(page.locator('.tiptap p').first())
    await tool('问问AI')
    const ai = page.getByRole('region', { name: '图片问答', exact: true })
    await ai.waitFor()
    const aiPrompt = ai.locator('#lark-doc-ai-prompt')
    const aiSend = () => ai.getByRole('button', { name: '发送图片问答', exact: true })
    check('Image AI opens with a reference and focused composer, without any provider call', await ai.locator('.lark-doc-ai-reference').isVisible() && await aiPrompt.evaluate(node => document.activeElement === node) && await aiSend().isDisabled() && await page.evaluate(() => window.__imageAiRequests.length) === 0)
    const aiLayout = await ai.evaluate(node => ({ panel: node.closest('.lark-doc-external-panel').getBoundingClientRect().toJSON(), reference: node.querySelector('.lark-doc-ai-reference').getBoundingClientRect().toJSON() }))
    check('Image chat uses the master 270px side panel and preserves the 32px reference row', aiLayout.panel.width === 270 && aiLayout.reference.height === 32, aiLayout)
    await page.screenshot({ path: path.join(evidenceDir, 'master-parity-local-image-ai-entry.png') })
    await page.keyboard.type('描述图片')
    await page.keyboard.press('Shift+Enter')
    check('Shift+Enter adds a new line without sending', (await aiPrompt.inputValue()).includes('\n') && await page.evaluate(() => window.__imageAiRequests.length) === 0)
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => window.__imageAiRequests.length === 1)
    const sentCrop = await page.evaluate(async () => {
      const request = window.__imageAiRequests[0].args
      const picture = new Image()
      picture.src = request.images[0].url
      await picture.decode()
      const source = document.querySelector('.lark-doc-image-img')
      const expected = document.createElement('canvas'), actual = document.createElement('canvas')
      expected.width = actual.width = 161
      expected.height = actual.height = 137
      expected.getContext('2d').drawImage(source, 323 * .25, 275 * .25, 323 * .5, 275 * .5, 0, 0, 161, 137)
      actual.getContext('2d').drawImage(picture, 0, 0)
      const a = actual.getContext('2d').getImageData(0, 0, 161, 137).data, b = expected.getContext('2d').getImageData(0, 0, 161, 137).data
      return { width: picture.naturalWidth, height: picture.naturalHeight, matchingPixels: a.every((v, i) => v === b[i]), prompt: request.prompt, text: request.text, noOriginal: !JSON.stringify(request.images).includes('blocked.example') }
    })
    check('Enter sends the question plus only the actual visible cropped pixels', sentCrop.width === 161 && sentCrop.height === 137 && sentCrop.matchingPixels && sentCrop.prompt === '描述图片' && sentCrop.text === '' && sentCrop.noOriginal, sentCrop)
    await page.evaluate(() => window.__imageAiRequests[0].args.onChunk('裁剪区域回复核验'))
    check('Configured image response streams into the side panel', await ai.locator('.lark-doc-ai-result').first().innerText() === '裁剪区域回复核验')
    await click(ai.getByRole('button', { name: '停止生成', exact: true }))
    await page.evaluate(() => { window.__imageAiRequests[0].args.onChunk('不应出现'); window.__imageAiRequests[0].args.onDone() })
    check('Stop cancels the provider and rejects late chunks/completion', await page.evaluate(() => window.__imageAiRequests[0].cancelled) && !(await ai.innerText()).includes('不应出现'))
    await aiPrompt.fill('再次问答')
    await click(aiSend())
    await page.waitForFunction(() => window.__imageAiRequests.length === 2)
    await page.evaluate(() => { window.__imageAiRequests[1].args.onChunk('完整图片回复'); window.__imageAiRequests[1].args.onDone() })
    await ai.getByRole('button', { name: '复制 AI 回复', exact: true }).waitFor()
    await click(ai.getByRole('button', { name: '复制 AI 回复', exact: true }))
    check('Completed image answer can be copied without writing to the document', await page.evaluate(async () => await navigator.clipboard.readText()) === '完整图片回复' && await page.evaluate(() => JSON.stringify(window.__imageDoc.getJSON()) === window.__imageAiBody))
    await aiPrompt.fill('失败重试核验')
    await click(aiSend())
    await page.waitForFunction(() => window.__imageAiRequests.length === 3)
    await page.evaluate(() => window.__imageAiRequests[2].args.onError(new Error('服务失败核验')))
    check('Provider failure is visible and allows another question', (await ai.getByRole('alert').innerText()).includes('服务失败核验') && !(await aiPrompt.isDisabled()))
    await aiPrompt.fill('关闭核验')
    await click(aiSend())
    await page.waitForFunction(() => window.__imageAiRequests.length === 4)
    await click(ai.getByRole('button', { name: '关闭图片问答', exact: true }))
    await page.evaluate(() => { window.__imageAiRequests[3].args.onChunk('关闭后的旧回复'); window.__imageAiRequests[3].args.onDone() })
    check('Close cancels the active request and leaves document JSON unchanged', await ai.count() === 0 && await page.evaluate(() => window.__imageAiRequests[3].cancelled && JSON.stringify(window.__imageDoc.getJSON()) === window.__imageAiBody))
    await tool('问问AI')
    await click(ai.getByRole('button', { name: '移除图片引用', exact: true }))
    check('Removing the reference retains the editable composer without changing the image', !await ai.locator('.lark-doc-ai-reference').isVisible() && await aiPrompt.evaluate(node => document.activeElement === node) && await page.evaluate(() => JSON.stringify(window.__imageDoc.getJSON()) === window.__imageAiBody))
    await page.keyboard.press('Escape')
    check('Escape closes the image chat', await ai.count() === 0)
    await page.evaluate(() => window.__imageDoc.patchProps({ aiProvider: null }))
    await tool('问问AI')
    await aiPrompt.fill('不允许假识图')
    check('Without a vision provider the question stays editable and Send is disabled', await aiSend().isDisabled() && !(await aiPrompt.isDisabled()) && (await ai.innerText()).includes('尚未配置 AI 服务') && await page.evaluate(() => window.__imageAiRequests.length) === 4)
    await page.evaluate(() => window.__imageDoc.setReadonly(true))
    await ai.waitFor({ state: 'detached' })
    check('Switching to read mode clears the image AI side panel', await ai.count() === 0)
    await page.evaluate(() => { window.__imageDoc.setReadonly(false); window.__imageDoc.patchProps({ config: { features: { ai: false } } }) })
    await image().locator('.lark-doc-image-img').hover()
    check('Feature-disabled image toolbar has no AI entry', await image().locator('[data-action="ai"]').count() === 0)
    // 文字气泡直接改写，表格工具条先开问答。两条都用同一个受控宿主验证实际请求。
    await page.evaluate(() => {
      window.__imageAiRequests = []
      window.__imageDoc.patchProps({ config: { features: { ai: true, tables: true } }, aiProvider: {
        stream(args) {
          const request = { args, cancelled: false }
          window.__imageAiRequests.push(request)
          args.onStart()
          return { cancel() { request.cancelled = true; args.onCancelled() } }
        },
      } })
      window.__imageDoc.setContent('<p>AI前文</p><p>需要改写的文字</p><p>AI后文</p>')
    })
    const selectText = async locator => {
      await locator.scrollIntoViewIfNeeded()
      const points = await locator.evaluate(node => {
        const text = node.firstChild, range = document.createRange()
        range.setStart(text, 0); range.setEnd(text, 1)
        const a = range.getBoundingClientRect()
        range.setStart(text, text.length - 1); range.setEnd(text, text.length)
        const b = range.getBoundingClientRect()
        return { x: a.left + 1, y: a.top + a.height / 2, to: b.right - 1 }
      })
      await page.mouse.move(points.x, points.y); await page.mouse.down()
      await page.mouse.move(points.to, points.y, { steps: 12 }); await page.mouse.up()
    }
    await selectText(page.locator('.tiptap p').filter({ hasText: '需要改写的文字' }))
    await click(page.locator('.lark-doc-bubble').getByRole('button', { name: '问问豆包', exact: true }))
    const rewriteAI = page.getByRole('region', { name: 'AI 助手', exact: true })
    await rewriteAI.waitFor()
    await page.waitForFunction(() => window.__imageAiRequests.length === 1)
    check('The text bubble requests a rewrite of only the selected content', await page.evaluate(() => {
      const { action, text } = window.__imageAiRequests[0].args
      return action === 'rewrite' && text === '需要改写的文字'
    }))
    await page.evaluate(() => { const args = window.__imageAiRequests[0].args; args.onChunk('改写完成'); args.onDone() })
    await click(rewriteAI.getByRole('button', { name: '替换范围', exact: true }))
    check('Text answer replaces only the selected text and keeps neighboring paragraphs', await page.evaluate(() => window.__imageDoc.getText().includes('AI前文') && window.__imageDoc.getText().includes('改写完成') && window.__imageDoc.getText().includes('AI后文')))
    await page.locator('.tiptap').click(); await page.keyboard.press('ControlOrMeta+z')
    check('Text answer replacement can be undone', await page.evaluate(() => window.__imageDoc.getText().includes('需要改写的文字') && !window.__imageDoc.getText().includes('改写完成')))
    await page.evaluate(() => {
      const rows = Array.from({ length: 3 }, (_, r) => '<tr>' + Array.from({ length: 3 }, (_, c) => `<td><p>R${r}C${c}</p></td>`).join('') + '</tr>').join('')
      window.__imageDoc.setContent('<table>' + rows + '</table><p>保留表后文</p>')
      window.__aiTableBefore = JSON.stringify(window.__imageDoc.getJSON().content.find(node => node.type === 'table'))
    })
    const first = await page.locator('.tiptap td').nth(0).boundingBox(), fourth = await page.locator('.tiptap td').nth(4).boundingBox()
    await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2)
    await page.mouse.down(); await page.mouse.move(fourth.x + fourth.width / 2, fourth.y + fourth.height / 2, { steps: 18 }); await page.mouse.up()
    await click(page.locator('.lark-doc-table-tools [data-cmd="ask-ai"]'))
    const selectionAI = page.getByRole('region', { name: 'AI 问答', exact: true })
    await selectionAI.waitFor()
    const chatPrompt = selectionAI.locator('#lark-doc-ai-prompt')
    check('Table toolbar opens the reference chat without automatic generation', await page.evaluate(() => window.__imageAiRequests.length === 1) && (await selectionAI.locator('.lark-doc-ai-reference').innerText()).includes('[表格选区]'))
    await chatPrompt.fill('分析表格'); await page.keyboard.press('Enter')
    await page.waitForFunction(() => window.__imageAiRequests.length === 2)
    check('Table chat sends precisely the four selected cells', await page.evaluate(() => { const args = window.__imageAiRequests[1].args; return args.text === 'R0C0\nR0C1\nR1C0\nR1C1' && args.context.ranges.length === 4 && !JSON.stringify(args.context.content).includes('R0C2') }))
    await page.evaluate(() => { const args = window.__imageAiRequests[1].args; args.onChunk('所选表格分析结果'); args.onDone() })
    check('Table answer offers insertion and hides unsafe cross-cell replacement', await selectionAI.getByRole('button', { name: '替换范围', exact: true }).count() === 0 && await selectionAI.getByRole('button', { name: '插入到光标', exact: true }).isVisible())
    await click(selectionAI.getByRole('button', { name: '插入到光标', exact: true }))
    check('Table insertion preserves every cell and the following paragraph', await page.evaluate(() => JSON.stringify(window.__imageDoc.getJSON().content.find(node => node.type === 'table')) === window.__aiTableBefore && window.__imageDoc.getText().includes('保留表后文') && window.__imageDoc.getText().includes('所选表格分析结果')))
    check('No uncaught page errors', errors.length === 0, errors)
  } catch (error) {
    diagnostic = await page.evaluate(async () => ({ threads: await window.__imageComments?.list(), panels: [...document.querySelectorAll('.lark-doc-comment-panel')].map(node => ({ text: node.innerText, rect: node.getBoundingClientRect().toJSON(), inputs: [...node.querySelectorAll('textarea')].map(input => ({ label: input.getAttribute('aria-label'), value: input.value })), buttons: [...node.querySelectorAll('button')].map(button => ({ text: button.innerText, label: button.getAttribute('aria-label'), rect: button.getBoundingClientRect().toJSON() })) })) })).catch(() => null)
    console.error('DIAGNOSTIC', JSON.stringify(diagnostic))
    await page.screenshot({ path: path.join(evidenceDir, 'master-parity-local-image-failure.png') })
    throw error
  }
  finally {
    fs.writeFileSync(path.join(evidenceDir, 'master-parity-local-image.json'), JSON.stringify({ url: baseUrl, results, errors, diagnostic }, null, 2))
    await browser.close()
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
