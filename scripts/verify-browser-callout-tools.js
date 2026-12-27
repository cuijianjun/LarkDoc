'use strict'
/**
 * 浏览器契约：高亮块工具条与表情选择器。
 * 先在现有 Vue 实现上建立基线，原生化后必须逐条复跑，不得放宽。
 * 用法：node scripts/verify-browser-callout-tools.js [url]
 */
const fs = require('fs')
const path = require('path')
const { chromium } = require('playwright-core')

const BASE = process.argv[2] || 'http://localhost:8080/lark-doc'
const results = []

function findChromium() {
  if (process.env.PLAYWRIGHT_CHROMIUM_PATH) return process.env.PLAYWRIGHT_CHROMIUM_PATH
  const installed = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  if (process.platform === 'darwin' && fs.existsSync(installed)) return installed
  const cache = path.join(process.env.HOME, 'Library', 'Caches', 'ms-playwright')
  if (!fs.existsSync(cache)) return null
  const dirs = fs.readdirSync(cache).filter((name) => /^chromium-\d+$/.test(name)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
  for (const dir of dirs) {
    for (const candidate of [
      path.join(cache, dir, 'chrome-mac-x64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
      path.join(cache, dir, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
    ]) if (fs.existsSync(candidate)) return candidate
  }
  return null
}

function record(name, ok, detail = '') {
  results.push(!!ok)
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}

async function main() {
  const executablePath = findChromium()
  if (!executablePath) throw new Error('未找到本机 chromium 缓存')
  const browser = await chromium.launch({ headless: true, chromiumSandbox: false, executablePath })
  const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } })
  const pageErrors = []
  page.on('pageerror', (error) => pageErrors.push(String(error)))
  try {
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 60000 })
    await page.waitForFunction(() => window.__larkDoc && window.__larkDoc.getEditor && window.__larkDoc.getEditor(), { timeout: 30000 })
    await page.evaluate(() => window.__larkDoc.getEditor().commands.setContent('<p>前置段落</p><div data-type="callout" data-emoji="💡"><p>高亮块正文</p></div><p>后置段落</p>'))
    await page.waitForTimeout(160)
    await page.locator('[data-type="callout"] p').click()
    await page.waitForTimeout(180)

    const root = page.locator('.lark-doc-callout-tools')
    record('工具条进入 DOM 且声明 toolbar/aria-label', await root.count() === 1 && await root.getAttribute('role') === 'toolbar' && await root.getAttribute('aria-label') === '高亮块工具')
    record('工具条含 3 个颜色输入和 3 个操作按钮', await root.locator('input[type="color"]').count() === 3 && await root.locator(':scope > button').count() === 3)
    record('三个颜色触发器标题与输入 aria-label 一一对应', await page.evaluate(() => {
      const labels = [...document.querySelectorAll('.lark-doc-callout-tools > label')]
      return labels.length === 3 && labels.every((label) => label.getAttribute('aria-haspopup') === 'menu' && label.title === label.querySelector('input')?.getAttribute('aria-label'))
    }))
    record('操作按钮 aria-label 顺序稳定', await root.locator(':scope > button').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')).join('|') === '更换高亮块图标|恢复高亮块默认样式|删除高亮块'))
    record('工具条 mousedown 阻止默认行为', await page.evaluate(() => {
      const node = document.querySelector('.lark-doc-callout-tools')
      const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      const returned = node.dispatchEvent(event)
      return event.defaultPrevented && returned === false
    }))

    const inlineIcon = page.getByRole('button', { name: '更换块内表情', exact: true })
    await inlineIcon.click()
    const picker = page.locator('.lark-doc-callout-emoji-picker')
    await picker.waitFor()
    record('点击图标按钮打开表情面板', await picker.count() === 1 && await picker.getAttribute('role') === 'menu' && await picker.getAttribute('aria-label') === '高亮块图标')
    record('表情面板包含搜索、随机、tablist、表情分组', await picker.locator('input[type="search"]').count() === 1 && await picker.locator('button[aria-label="随机高亮块图标"]').count() === 1 && await picker.locator('[role="tablist"]').count() === 1 && await picker.locator('[role="group"]').count() === 1)
    const tabs = picker.locator('[role="tab"]')
    record('选择器开在块内图标旁且焦点落在面板', await picker.evaluate(el => el.ownerDocument.activeElement === el) && await inlineIcon.getAttribute('aria-expanded') === 'true')
    record('表情分类包含最近和正文分组且只有一个选中项', await tabs.count() === 10 && await picker.getByRole('tab', { name: '最近使用' }).count() === 1 && await picker.getByRole('tab', { name: '笑脸', exact: true }).count() === 1 && await picker.locator('[role="tab"][aria-selected="true"]').count() === 1)
    const scrollLayout = await picker.evaluate(el => {
      const grid = el.querySelector('.lark-doc-callout-emoji-grid')
      const tabs = el.querySelector('[role="tablist"]')
      const tabTop = tabs.getBoundingClientRect().top
      grid.scrollTop = 100
      return grid.scrollTop > 0 && tabs.getBoundingClientRect().top === tabTop && tabTop >= grid.getBoundingClientRect().bottom
    })
    record('表情独立滚动，底部分类保持固定', scrollLayout)
    const animals = picker.getByRole('tab', { name: '野生动物' })
    await animals.click()
    record('分类跳转到连续列表内对应分组', await animals.getAttribute('aria-selected') === 'true' && await picker.locator('.lark-doc-callout-emoji-grid').evaluate(el => Math.abs(el.scrollTop - el.querySelector('[data-category="nature"]').offsetTop) <= 1))
    await picker.locator('input[type="search"]').fill('不存在的表情')
    await page.waitForTimeout(80)
    record('搜索无结果显示空态文案', (await picker.locator('.lark-doc-callout-emoji-empty').textContent()).trim() === '没有匹配的表情')
    await picker.locator('input[type="search"]').fill('camping')
    const firstItem = picker.locator('[role="menuitem"]').first()
    await firstItem.focus()
    await firstItem.press('Enter')
    await page.waitForTimeout(120)
    record('跨分类搜索并选择表情后写入 callout，面板保持打开', await page.evaluate(() => !!document.querySelector('[data-type="callout"][data-emoji="🏕️"]') && !!document.querySelector('.lark-doc-callout-emoji-picker')))
    record('键盘选择表情后焦点留在表情项', await firstItem.evaluate(el => el.ownerDocument.activeElement === el))

    await page.keyboard.press('Escape')
    record('搜索后第一次 Escape 清空搜索并保留表情窗', await picker.locator('input').evaluate(input => input.value === ''))
    await page.keyboard.press('Escape')
    await picker.waitFor({state:'detached'})
    record('第二次 Escape 关闭并回焦块内图标', await inlineIcon.evaluate(el => el.ownerDocument.activeElement === el && el.getAttribute('aria-expanded') === 'false'))
    await root.locator('button[aria-label="恢复高亮块默认样式"]').click()
    await page.waitForTimeout(100)
    const defaults = await page.evaluate(() => {
      const node = document.querySelector('[data-type="callout"]')
      return { emoji: node?.getAttribute('data-emoji'), color: node?.getAttribute('data-color'), bg: node?.getAttribute('data-background-color'), border: node?.getAttribute('data-border-color') }
    })
    record('恢复默认样式保留 callout 且 emoji 回到默认值', defaults.emoji === '💡' && await page.locator('[data-type="callout"]').count() === 1, JSON.stringify(defaults))

    await inlineIcon.click()
    await picker.waitFor()
    await page.evaluate(() => {
      const { state, view } = window.__larkDoc.getEditor()
      state.doc.forEach((node, pos) => {
        if (node.type.name !== 'callout') return
        const replacement = node.type.create({ ...node.attrs, blockId: 'callout-replacement', emoji: '😃' }, node.content)
        view.dispatch(state.tr.replaceWith(pos, pos + node.nodeSize, replacement))
      })
    })
    await picker.waitFor({ state: 'detached' })
    record('同位置的高亮块被替换后旧弹窗关闭', await inlineIcon.getAttribute('aria-expanded') === 'false' && await inlineIcon.textContent() === '😃')

    await page.evaluate(() => { window.__larkDoc.setReadonly(true) })
    await page.waitForTimeout(100)
    record('只读时工具条真出 DOM', await page.locator('.lark-doc-callout-tools').count() === 0)
    await page.evaluate(() => { window.__larkDoc.setReadonly(false) })
    await page.waitForTimeout(100)
    const restoredCount = await page.locator('.lark-doc-callout-tools').count()
    await page.locator('[data-type="callout"] p').click()
    await page.waitForTimeout(160)
    const reopenedCount = await page.locator('.lark-doc-callout-tools').count()
    record('解除只读不残留旧工具条且重新选中 Callout 后可出现', restoredCount === 0 && reopenedCount === 1, `解除=${restoredCount} 重选=${reopenedCount}`)

    record('无页面脚本错误', pageErrors.length === 0, pageErrors.join(' | '))
  } finally {
    await browser.close()
  }
  if (results.some((ok) => !ok)) process.exitCode = 1
  console.log(`\n${results.filter(Boolean).length}/${results.length} 项通过`)
}

main().catch((error) => { console.error('验证脚本异常:', error); process.exitCode = 1 })
