'use strict'

/**
 * 浏览器级导入/导出闭环：文件选择、确认替换、格式下载与开关边界。
 *
 * 只通过公开 LarkDoc 门面和可访问 DOM 断言，不读取 Vue 实例或内部 renderer 状态。
 */
const assert = require('assert')
const { chromium } = require('playwright-core')

const BASE = process.argv[2] || 'http://127.0.0.1:58742/lark-doc?verify=1'
const results = []

async function main() {
  const browser = await chromium.launch({ executablePath: process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined, chromiumSandbox: false, headless: true, acceptDownloads: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(12000)
  const errors = []
  let dialogs = 0, confirmations = 0
  page.on('pageerror', error => errors.push(error.message))
  page.on('dialog', async dialog => {
    dialogs += 1
    await dialog.accept()
  })
  const check = (name, passed, detail) => {
    results.push(passed)
    console.log(`${passed ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`)
    assert(passed, name)
  }
  const waitRender = () => page.waitForTimeout(420)
  const text = () => page.evaluate(() => window.__larkDoc.getText())

  async function importFile(name, body, mimeType, expectedText) {
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: '导入', exact: true }).click()
    await (await chooser).setFiles({ name, mimeType, buffer: Buffer.from(body) })
    const confirmation = page.getByRole('dialog', { name: '导入并替换正文', exact: true })
    await confirmation.waitFor({ state: 'visible' }); confirmations += 1
    await confirmation.getByRole('button', { name: '导入并替换', exact: true }).click()
    await confirmation.waitFor({ state: 'detached' })
    await page.waitForFunction(expected => document.querySelector('.ProseMirror')?.getAttribute('contenteditable') === 'true'
      && window.__larkDoc.getText().includes(expected), expectedText)
    await waitRender()
  }

  async function exportFile(label) {
    const select = page.locator('button[role="combobox"][aria-label="导出文档格式"]')
    await select.hover()
    const option = page.locator('[role="listbox"][aria-label="导出文档格式"] [role="option"]')
      .filter({ has: page.locator('.lark-doc-select-item-label').filter({ hasText: new RegExp(`^${label}`) }) }).first()
    await option.waitFor()
    const downloadPromise = page.waitForEvent('download')
    await option.click()
    const download = await downloadPromise
    return {
      filename: download.suggestedFilename(),
      body: await download.createReadStream().then(async stream => {
        if (!stream) return ''
        const chunks = []
        for await (const chunk of stream) chunks.push(chunk)
        return Buffer.concat(chunks).toString('utf8')
      }),
    }
  }

  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => window.__larkDoc?.getEditor?.())
    await page.waitForTimeout(1800)
    await page.evaluate(() => window.__larkDoc.patchProps({
      config: { layout: { headerVisible: true }, features: { persistence: false } },
    }))
    await waitRender()

    const initial = await page.evaluate(() => ({
      importInput: !!document.querySelector('input[aria-label="导入文档"]'),
      exportSelect: !!document.querySelector('button[role="combobox"][aria-label="导出文档格式"]'),
      editable: document.querySelector('.ProseMirror')?.getAttribute('contenteditable'),
    }))
    check('导入/导出入口在宿主打开工作区头部后可见', initial.importInput && initial.exportSelect && initial.editable === 'true', initial)

    await page.evaluate(() => window.__larkDoc.setContent('<p>导入前正文</p>'))
    await page.waitForFunction(() => window.__larkDoc.getText() === '导入前正文')
    await importFile('safe-import.html', '<h1>HTML 导入标题</h1><p>安全正文<script>alert(1)</script></p>', 'text/html', 'HTML 导入标题')
    const htmlImport = await page.evaluate(() => ({
      text: window.__larkDoc.getText(),
      html: document.querySelector('.ProseMirror')?.innerHTML || '',
    }))
    check('HTML 文件选择确认后替换正文并清理脚本标签', htmlImport.text.includes('HTML 导入标题') && htmlImport.text.includes('安全正文') && !htmlImport.html.includes('<script'), htmlImport)

    const jsonPayload = await page.evaluate(() => ({
      schemaVersion: 3,
      title: 'JSON 导入标题',
      document: window.__larkDoc.getJSON(),
    }))
    await importFile('safe-import.json', JSON.stringify(jsonPayload), 'application/json', 'HTML 导入标题')
    check('JSON 文件导入保留文档结构和标题',
      (await text()).includes('HTML 导入标题') && (await page.evaluate(() => window.__larkDoc.getTitle?.() || '')) === 'JSON 导入标题',
      { text: await text(), title: await page.evaluate(() => window.__larkDoc.getTitle?.() || '') })

    await importFile('literal.txt', '# 普通文本\r\n- 保留符号', 'text/plain', '# 普通文本')
    check('纯文本导入原样保留井号及列表符号', (await text()).includes('- 保留符号'))
    await importFile('safe-import.md', '# Markdown 导入标题\n\nMarkdown 正文', 'text/markdown', 'Markdown 导入标题')
    check('Markdown 文件导入转换为可编辑正文', (await text()).includes('Markdown 导入标题') && (await text()).includes('Markdown 正文'), await text())
    check('四种导入均经过页内确认且未触发阻塞式原生确认', confirmations === 4 && dialogs === 0, { confirmations, dialogs })

    const html = await exportFile('HTML')
    check('HTML 导出产生下载且保留标题正文', /\.html$/i.test(html.filename) && html.body.includes('Markdown 导入标题') && html.body.includes('Markdown 正文'), { filename: html.filename, bytes: html.body.length })
    const json = await exportFile('JSON')
    let jsonDocument = null
    try { jsonDocument = JSON.parse(json.body) } catch (_) { /* assertion below reports malformed output */ }
    check('JSON 导出产生可回读的完整正文结构', /\.json$/i.test(json.filename) && jsonDocument?.document?.type === 'doc' && JSON.stringify(jsonDocument).includes('Markdown 正文'), { filename: json.filename, type: jsonDocument?.document?.type })
    const markdown = await exportFile('Markdown')
    check('Markdown 导出产生下载并保留正文语义', /\.md$/i.test(markdown.filename) && markdown.body.includes('Markdown 正文'), { filename: markdown.filename, bytes: markdown.body.length })
    const txt = await exportFile('纯文本')
    check('纯文本导出只下载文字内容', /\.txt$/i.test(txt.filename) && txt.body.includes('Markdown 正文') && !txt.body.includes('<h1>'), { filename: txt.filename, body: txt.body.slice(0, 120) })
    const word = await exportFile('Word')
    check('Word 导出产生 docx 下载', /\.docx$/i.test(word.filename) && word.body.length > 0, { filename: word.filename, bytes: word.body.length })

    await page.evaluate(() => window.__larkDoc.patchProps({ config: { importExport: {
      importFormats: ['docx', 'md'], exportFormats: ['pdf', 'docx', 'json'],
    } } }))
    await waitRender()
    const accept = await page.locator('input[aria-label="导入文档"]').getAttribute('accept')
    check('导入仅允许配置的文件类型', accept === '.doc,.docx,.md,.markdown,.mark,.txt', accept)
    await page.evaluate(() => {
      window.__verifyPrintCount = 0
      window.print = () => { window.__verifyPrintCount += 1 }
      const wrapper = document.querySelector('.lark-doc').parentElement
      wrapper.prepend('宿主文字')
      const style = document.createElement('style')
      style.textContent = 'body::before { content: "宿主页眉"; }'
      document.head.append(style)
    })
    await page.locator('button[role="combobox"][aria-label="导出文档格式"]').hover()
    const labels = await page.locator('[role="listbox"][aria-label="导出文档格式"] .lark-doc-select-item-label').allTextContents()
    check('按配置顺序显示导出格式', labels.join('|') === '导出|打印 / PDF|Word|JSON（完整正文）', labels)
    await page.locator('[role="listbox"][aria-label="导出文档格式"] [role="option"]')
      .filter({ has: page.locator('.lark-doc-select-item-label').filter({ hasText: /^打印 \/ PDF$/ }) }).click()
    await page.waitForFunction(() => window.__verifyPrintCount === 1)
    await page.emulateMedia({ media: 'print' })
    const printed = await page.evaluate(() => document.body.innerText.trim())
    check('打印/PDF 只包含正文', printed.replace(/\s/g, '') === 'Markdown导入标题Markdown正文', printed)
    check('打印时隐藏宿主生成的页眉', await page.evaluate(() => getComputedStyle(document.body, '::before').display === 'none'))
    await page.emulateMedia({ media: 'screen' })
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
    check('关闭打印框后还原宿主布局', await page.locator('.lark-doc-printing, .lark-doc-print-hidden, .lark-doc-print-ancestor, .lark-doc-print-root').count() === 0)
    check('关闭打印框后宿主文字和页眉可见', await page.evaluate(() =>
      document.body.innerText.includes('宿主文字') && getComputedStyle(document.body, '::before').display !== 'none'))

    await page.evaluate(() => window.__larkDoc.patchProps({ config: { features: { importExport: false } } }))
    await waitRender()
    const disabled = await page.evaluate(() => ({
      importInput: !!document.querySelector('input[aria-label="导入文档"]'),
      exportSelect: !!document.querySelector('button[role="combobox"][aria-label="导出文档格式"]'),
    }))
    check('关闭 importExport 总开关会同时移除导入/导出入口', !disabled.importInput && !disabled.exportSelect, disabled)
    check('导入导出浏览器闭环无页面脚本错误', errors.length === 0, errors)
  } finally {
    await browser.close()
  }
  console.log(`RESULT ${results.filter(Boolean).length}/${results.length}`)
}

main().catch(error => { console.error(error); process.exitCode = 1 })
