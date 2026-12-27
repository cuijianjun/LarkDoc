'use strict'

const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')
const baseUrl = process.argv[2] || 'http://127.0.0.1:5173/lark-doc'

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1536, height: 782 }, deviceScaleFactor: 2 })
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.__larkDoc?.getEditor?.())
    await page.evaluate(() => {
      const original = window.__larkDoc.document || window.__larkDoc
      const Doc = original.constructor
      const Session = original.getSession().constructor
      original.destroy()
      const author = { id: 'qa-author', name: 'QA Author' }
      const anchor = { blockId: 'fixture_quote', offset: 0, length: 4 }
      const thread = {
        id: 'fixture-thread', docId: 'comment_lifecycle_fixture', scope: 'selection', visibility: 'document',
        anchorStatus: 'bound', anchor, blockId: anchor.blockId, quote: '选区验收', author, creator: author.id,
        threadRevision: '1', createdAt: Date.now(), resolved: false, tombstone: false,
        capabilities: { canReply: true, canResolve: true },
        replies: [{ id: 'fixture-reply', author, content: 'QA comment', createdAt: Date.now(), replyRevision: '1',
          capabilities: { canEdit: true, canDelete: true, canReact: true } }],
      }
      window.commentLifecycleWrites = 0
      const unexpectedWrite = async () => { window.commentLifecycleWrites++; throw new Error('Unexpected fixture mutation') }
      const comments = { isRemote: true, list: async () => [structuredClone(thread)], createThread: unexpectedWrite,
        reply: unexpectedWrite, resolve: unexpectedWrite, reopen: unexpectedWrite }
      const element = document.createElement('div')
      element.id = 'comment-lifecycle-fixture'
      element.style.cssText = 'position: fixed; inset: 0; z-index: 10000; background: white;'
      document.body.appendChild(element)
      new Doc({ element, session: new Session({ documentId: thread.docId, user: author, providers: { comments } }),
        storage: 'none', content: '<p data-block-id="fixture_quote">选区验收专用段落</p>',
        config: { layout: { compactHeader: true } } })
    })

    const fixture = page.locator('#comment-lifecycle-fixture')
    const opener = fixture.getByRole('button', { name: '展开评论', exact: true })
    const rail = fixture.locator('.is-desktop-sidebar')
    const card = rail.locator('[data-comment-thread="fixture-thread"]')
    const body = card.locator('.lark-doc-comment-body')
    const prompt = card.locator('.lark-doc-comment-reply-placeholder')
    const rowOps = card.locator('.lark-doc-comment-reply-controls')
    const topOps = card.locator('.lark-doc-comment-controls')
    const input = card.locator('[aria-label="回复"][contenteditable]')
    const outside = () => page.mouse.click(700, 350)
    const leave = () => page.mouse.move(700, 350)
    const opacity = locator => locator.evaluate(node => getComputedStyle(node).opacity)
    const dimensions = async locator => {
      const box = await locator.boundingBox()
      assert.ok(box)
      return [box.width, box.height]
    }
    const settle = locator => locator.evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished.catch(() => {}))))
    const focused = () => page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '回复')
    await opener.click()
    await card.waitFor()
    await leave()
    assert.deepEqual(await dimensions(card), [270, 118])
    assert.equal(await opacity(prompt), '0')
    assert.equal(await opacity(rowOps), '0')
    assert.equal(await topOps.isVisible(), false)
    console.log('PASS 默认 270×118，回复和两组操作隐藏')

    await card.locator('.lark-doc-comment-quote').hover()
    await settle(rowOps)
    assert.equal(await opacity(rowOps), '0')
    assert.equal(await topOps.isVisible(), true)
    await body.hover()
    await settle(rowOps)
    assert.equal(await opacity(rowOps), '1')
    assert.equal(await opacity(prompt), '1')
    assert.deepEqual(await dimensions(topOps), [97, 26])
    assert.deepEqual(await dimensions(card.locator('.lark-doc-comment-quote')), [147, 20])
    for (const control of await topOps.locator('button').all()) {
      assert.deepEqual(await dimensions(control), [16, 16])
      const size = control.locator('svg')
      const side = await control.getAttribute('data-comment-navigation') === null ? 14 : 12
      assert.deepEqual(await dimensions(size), [side, side])
    }
    for (const control of await rowOps.locator('button').all()) {
      assert.deepEqual(await dimensions(control), [14, 14])
      assert.deepEqual(await dimensions(control.locator('svg')), [14, 14])
    }
    assert.equal(await rowOps.evaluate(node => getComputedStyle(node).pointerEvents), 'none')
    const cardBox = await card.boundingBox()
    const expectedIcons = [[168, 17], [188, 17], [214, 16], [236, 16], [193, 43.5], [218, 43.5], [243, 43.5]]
    const pathStarts = ['M2.293 7.707', 'M21.707 16.293', 'M18.849 2.699', 'M12 21', 'M1.75 12.833', 'M16.25 19.511', 'M5.5 11.75']
    const icons = await card.locator('.lark-doc-comment-controls button svg, .lark-doc-comment-reply-controls button svg').all()
    assert.equal(icons.length, expectedIcons.length)
    for (const [index, icon] of icons.entries()) {
      const box = await icon.boundingBox()
      const [x, y] = expectedIcons[index]
      const offset = [box.x - cardBox.x, box.y - cardBox.y]
      assert.ok(Math.abs(offset[0] - x) <= 1 && Math.abs(offset[1] - y) <= 1,
        `图标 ${index + 1} 实际 (${offset.join(', ')})，参考 (${x}, ${y})，允许差 1 CSS px`)
      assert.ok((await icon.locator('path').first().getAttribute('d')).startsWith(pathStarts[index]), `图标 ${index + 1} 应使用已核对的轮廓`)
    }
    const hit = await prompt.boundingBox()
    const text = await body.evaluate(node => {
      const range = document.createRange()
      range.selectNodeContents(node)
      const box = range.getBoundingClientRect()
      return { x: box.x, bottom: box.bottom }
    })
    assert.deepEqual([hit.width, hit.height, hit.x - text.x], [212, 20, 0])
    assert.ok(Math.abs(hit.y - text.bottom - 12) <= 1, '回复入口与文本垂直间距')
    console.log('PASS 悬浮显隐、图标和命中区尺寸，回复入口与正文对齐')

    await page.mouse.click(hit.x + hit.width - 2, hit.y + hit.height - 2)
    await focused()
    assert.deepEqual(await dimensions(card), [270, 156])
    const firstInput = await input.elementHandle()
    await page.keyboard.insertText('草')
    await focused()
    assert.equal(await input.textContent(), '草')
    await page.keyboard.insertText('稿')
    await outside()
    assert.equal(await firstInput.evaluate(node => node.isConnected && node.getRootNode().activeElement !== node), true)
    assert.equal(await input.textContent(), '草稿')
    assert.deepEqual(await dimensions(card), [270, 196])
    await card.getByRole('button', { name: '取消', exact: true }).click()
    await input.waitFor({ state: 'detached' })
    await leave()
    assert.deepEqual(await dimensions(card), [270, 118])
    console.log('PASS 回复右缘、首字、草稿失焦留在原输入区，取消恢复默认')

    await rail.locator('.lark-doc-comment-sidebar-collapse').click()
    await rail.waitFor({ state: 'detached' })
    await opener.click()
    await card.waitFor()
    const badge = fixture.locator('.lark-doc-comment[data-thread-id="fixture-thread"]').first()
    await badge.click()
    await leave()
    const field = card.locator('.lark-doc-comment-reply-field')
    await field.waitFor()
    assert.deepEqual(await dimensions(card), [270, 156])
    assert.deepEqual(await dimensions(field), [244, 32])
    assert.equal(await input.evaluate(node => node.getRootNode().activeElement === node), false)
    await card.getByRole('button', { name: '插入图片', exact: true }).waitFor()
    const inputHit = await input.boundingBox()
    await page.mouse.click(inputHit.x + inputHit.width - 2, inputHit.y + inputHit.height - 2)
    await focused()
    assert.equal(await input.textContent(), '')
    await outside()
    await input.waitFor({ state: 'detached' })
    await card.locator('.lark-doc-comment-quote').focus()
    for (let step = 0; step < 12 && !(await prompt.evaluate(node => node === document.activeElement)); step++) {
      await page.keyboard.press('Tab')
    }
    assert.equal(await prompt.evaluate(node => node.matches(':focus-visible')), true)
    assert.equal(await opacity(prompt), '1')
    await page.keyboard.press('Enter')
    await focused()
    await outside()
    await input.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => window.commentLifecycleWrites), 0)
    console.log('PASS 选中空态 270×156、未聚焦、图片按钮可见、点击输入区和键盘打开，不发送草稿')
  } finally { await browser.close() }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
