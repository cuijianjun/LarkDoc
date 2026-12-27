'use strict'
/**
 * 浏览器级验证：块句柄 + 块菜单（`editor/BlockHandleMenu.vue`、`blockHandleMixin.js`、
 * `blockMenuMixin.js`）。
 *
 * 阶段 5 批次 3 要把这块从 Vue SFC 换成原生 DOM 片段，本套断言是那批改动的
 * **回归闸门**：改前先跑绿，改完必须仍然全绿，一条都不许「调松」。
 *
 * 为什么这块最难：它同时是「跟随光标的浮层」和「Vue 响应式驱动的一大棵条件树」——
 * 句柄位置在每次 pointermove 重算，菜单分支由 10 个以上 computed 决定。原生化之后
 * 位置来自同步 DOM 读取（比 `$nextTick` 更稳），但**条件分支的段序必须逐条复刻**：
 * 飞书的块菜单是一个固定序列的分段网格，少一段、错一位都算漂移。
 *
 * 量法说明（以实测 + CSS 为准）：
 * - 句柄药丸 `.lark-doc-block-handle-main` 是 **42×26**（`lark-doc.css` 第 643 行），
 *   不是 40×30；左边缘落在「首行文字左边缘 − 42 − 12」处，垂直中心对齐**首行文字行盒中心**。
 * - 菜单宽 **230px**、`position: absolute`（挂在句柄里），子菜单 `position: fixed`
 *   （挂根节点，避免被菜单的 `overflow-y: auto` 裁掉）。
 * - 块菜单**不是** `v-for` 平铺，是「AI / 类型网格 / 副本 / 子菜单触发项 / 表格开关 /
 *   操作列表 / 加正文」的分段结构，段间才插分隔线。断言按段对齐而不是按扁平按钮数。
 *
 * 本脚本只经由 DOM 与公开门面断言，不碰 Vue 实例内部字段，原生化之后同一份断言仍然有效。
 *
 * 依赖：demo dev server（`window.__larkDoc`）。用法：
 *   node scripts/verify-browser-block-menu.js [url]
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
  results.push({ ok: !!ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}

const CONTENT = `
<h1>一级标题样张</h1>
<p>正文段落一，用来量句柄与首行的对齐</p>
<h2>二级标题</h2>
<ul><li><p>无序列表项</p></li></ul>
<ol><li><p>有序列表项</p></li></ol>
<blockquote><p>引用段落</p></blockquote>
<pre><code class="language-js">const answer = 42</code></pre>
<p></p>
<table><tbody><tr><th><p>表头</p></th><th><p>第二列</p></th></tr><tr><td><p>单元格</p></td><td><p>右格</p></td></tr></tbody></table>
`.trim()

// —— 页面内工具函数（必须自包含：会被 page.evaluate 序列化执行） ——

/** 句柄几何 + 内容快照。 */
const measureHandle = () => {
  const handle = document.querySelector('.lark-doc-block-handle:not(.lark-doc-block-handle-secondary)')
  if (!handle) return null
  const main = handle.querySelector('.lark-doc-block-handle-main')
  const insert = handle.querySelector('.lark-doc-empty-block-insert')
  const button = main || insert
  const handleRect = handle.getBoundingClientRect()
  const buttonRect = button ? button.getBoundingClientRect() : null
  const type = handle.querySelector('.lark-doc-block-handle-type')
  const dots = handle.querySelector('.lark-doc-block-handle-dots')
  const dotsSvg = dots?.querySelector('svg')
  const cs = main ? getComputedStyle(main) : null
  return {
    classes: String(handle.className),
    hasMain: !!main,
    hasInsert: !!insert,
    // 句柄根元素自身的盒（绝对定位，left/top 来自内联样式）
    x: Math.round(handleRect.left),
    y: Math.round(handleRect.top),
    w: Math.round(handleRect.width),
    h: Math.round(handleRect.height),
    button: buttonRect ? { w: Math.round(buttonRect.width), h: Math.round(buttonRect.height), left: Math.round(buttonRect.left), right: Math.round(buttonRect.right), top: Math.round(buttonRect.top), bottom: Math.round(buttonRect.bottom) } : null,
    glyph: type ? (type.querySelector('.sr-only')?.textContent || '').trim() : null,
    icon: type ? {
      name: type.querySelector('[data-icon]')?.dataset.icon,
      svg: !!type.querySelector('svg'),
      size: Math.round(type.querySelector('[data-icon]')?.getBoundingClientRect().width || 0),
    } : null,
    dots: dotsSvg ? { viewBox: dotsSvg.getAttribute('viewBox'), size: dotsSvg.getBoundingClientRect().width, path: !!dotsSvg.querySelector('path') } : null,
    insertLabel: insert ? insert.getAttribute('aria-label') : null,
    insertTitle: insert ? insert.getAttribute('title') : null,
    mainLabel: main ? main.getAttribute('aria-label') : null,
    mainTitle: main ? main.getAttribute('title') : null,
    mainTooltipOmitted: main?.hasAttribute('data-tooltip-none') === true,
    draggable: main ? main.getAttribute('draggable') : null,
    position: getComputedStyle(handle).position,
    zIndex: getComputedStyle(handle).zIndex,
    buttonRadius: cs ? cs.borderTopLeftRadius : null,
    buttonBorder: cs ? cs.borderTopWidth : null,
  }
}

/** 第 index 个顶层块首个可见文字行盒的几何（句柄要对齐它的垂直中心）。 */
const firstLineBox = (index) => {
  const el = document.querySelectorAll('.ProseMirror > *')[index]
  if (!el) return null
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  while (node) {
    const value = node.textContent || ''
    const start = value.search(/\S/)
    const end = value.search(/\s*$/)
    if (start >= 0 && end > start) {
      const range = document.createRange()
      range.setStart(node, start)
      range.setEnd(node, end)
      const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0)
      if (rects.length) {
        rects.sort((a, b) => a.top - b.top || a.left - b.left)
        const firstTop = rects[0].top
        const lineRects = rects.filter((rect) => Math.abs(rect.top - firstTop) <= 1)
        return {
          left: Math.min(...lineRects.map((rect) => rect.left)),
          top: Math.min(...lineRects.map((rect) => rect.top)),
          right: Math.max(...lineRects.map((rect) => rect.right)),
          bottom: Math.max(...lineRects.map((rect) => rect.bottom)),
        }
      }
    }
    node = walker.nextNode()
  }
  return null
}

/** 块菜单结构快照：顶层段序 + 分隔线 + 各段按钮清单。 */
const measureBlockMenu = () => {
  const menu = document.querySelector('.lark-doc-block-menu')
  if (!menu) return null
  const rect = menu.getBoundingClientRect()
  const cs = getComputedStyle(menu)
  const segments = [...menu.children].map((node) => {
    if (node.getAttribute('role') === 'separator') return { kind: 'divider' }
    if (node.classList.contains('lark-doc-block-type-actions')) {
      return {
        kind: 'typeGrid',
        role: node.getAttribute('role'),
        label: node.getAttribute('aria-label'),
        columns: getComputedStyle(node).gridTemplateColumns.split(' ').length,
        items: [...node.querySelectorAll('button')].map((button) => ({
          label: button.getAttribute('aria-label'),
          title: button.getAttribute('title'),
          active: button.classList.contains('active'),
          icon: !!button.querySelector('.lark-doc-block-type-icon, svg'),
        })),
      }
    }
    if (node.classList.contains('lark-doc-block-menu-table')) {
      return {
        kind: 'table',
        role: node.getAttribute('role'),
        label: node.getAttribute('aria-label'),
        items: [...node.querySelectorAll('button')].map((button) => ({
          label: button.textContent.trim(),
          role: button.getAttribute('role'),
          checked: button.getAttribute('aria-checked'),
          switchOn: !!button.querySelector('.lark-doc-menu-switch.on'),
          icon: !!button.querySelector('.lark-doc-block-menu-icon, svg'),
        })),
      }
    }
    return {
      kind: 'button',
      cls: String(node.className),
      role: node.getAttribute('role'),
      label: node.getAttribute('aria-label') || node.textContent.trim(),
      title: node.getAttribute('title'),
      active: node.classList.contains('active'),
      expanded: node.getAttribute('aria-expanded'),
      haspopup: node.getAttribute('aria-haspopup'),
      icon: !!node.querySelector('.lark-doc-block-menu-icon, svg'),
      arrow: !!node.querySelector('.lark-doc-block-menu-arrow'),
      switchOn: !!node.querySelector('.lark-doc-menu-switch.on'),
    }
  })
  const aiButton = menu.querySelector('.lark-doc-block-menu-ai')
  const compactHandle = innerWidth > 760 && menu.closest('.lark-doc')?.querySelector('.lark-doc-topbar.is-compact-header')
    && menu.previousElementSibling?.matches('.lark-doc-block-handle-main:not([data-block-scope])')
    ? menu.previousElementSibling.getBoundingClientRect() : null
  return {
    role: menu.getAttribute('role'),
    label: menu.getAttribute('aria-label'),
    position: cs.position,
    overflowY: cs.overflowY,
    w: Math.round(rect.width),
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    right: Math.round(rect.right),
    bottom: rect.bottom,
    viewport: [innerWidth, innerHeight],
    compactHandle: compactHandle ? { left: compactHandle.left, top: compactHandle.top, bottom: compactHandle.bottom } : null,
    zIndex: cs.zIndex,
    segments,
    ai: aiButton
      ? {
        label: aiButton.textContent.trim(),
        title: aiButton.getAttribute('title'),
        icon: !!aiButton.querySelector('.lark-doc-block-menu-icon, svg'),
        iconSize: aiButton.querySelector('svg') ? Math.round(aiButton.querySelector('svg').getBoundingClientRect().height) : null,
      }
      : null,
  }
}

/** 子菜单快照（对齐 / 颜色两支），含定位方式与触发项间距。 */
const measureSubmenu = () => {
  const align = document.querySelector('.lark-doc-block-submenu:not(.lark-doc-block-color-submenu)')
  const color = document.querySelector('.lark-doc-block-color-submenu')
  const read = (node) => {
    if (!node) return null
    const rect = node.getBoundingClientRect()
    const cs = getComputedStyle(node)
    return {
      role: node.getAttribute('role'),
      label: node.getAttribute('aria-label'),
      position: cs.position,
      w: Math.round(rect.width),
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      zIndex: cs.zIndex,
      items: [...(node === color ? node.querySelectorAll('button[role="menuitem"]') : node.children)].map((child) => {
        if (child.getAttribute('role') === 'separator' || child.classList.contains('lark-doc-block-submenu-divider')) return { divider: true }
        return {
          role: child.getAttribute('role'),
          label: child.getAttribute('aria-label') || child.textContent.trim(),
          pressed: child.getAttribute('aria-pressed'),
          disabled: child.disabled,
          active: child.classList.contains('active'),
          check: !!child.querySelector('.lark-doc-block-align-check'),
          help: child.querySelector('.lark-doc-block-align-help')?.textContent.trim() || null,
          swatch: child.querySelector('.lark-doc-block-color-swatch')
            ? getComputedStyle(child.querySelector('.lark-doc-block-color-swatch')).backgroundColor
            : null,
        }
      }),
    }
  }
  return { align: read(align), color: read(color) }
}

/** 悬停高亮遮罩（ProseMirror 节点的兄弟 overlay）。 */
const measureOverlay = () => {
  const overlay = document.querySelector('.lark-doc-heading-hover-overlay')
  if (!overlay) return { exists: false, segments: [], hovered: [] }
  const segments = [...overlay.children].map((node) => {
    const rect = node.getBoundingClientRect()
    const cs = getComputedStyle(node)
    return {
      cls: String(node.className),
      w: Math.round(rect.width),
      h: Math.round(rect.height),
      painted: cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent',
    }
  })
  return {
    exists: true,
    // 必须是 ProseMirror 的兄弟节点（挂在编辑器外层），不能挂在块内部 —— 块内 DOM
    // 会被装饰重建擦掉（见 syncHandleHighlightBackdrop 的注释）。
    sibling: overlay.parentElement === document.querySelector('.ProseMirror')?.parentElement,
    segments,
    hovered: [...document.querySelectorAll('.lark-doc-block-handle-hovered')].map((node) => node.tagName + ':' + (node.textContent || '').slice(0, 10)),
  }
}

// —— 页面操作 ——

/** 把鼠标移到第 index 个顶层块的首行文字上，等句柄出现。 */
async function hoverBlock(page, index) {
  const box = await page.evaluate((i) => {
    const block = document.querySelectorAll('.ProseMirror > *')[i]
    if (!block) return null
    const rect = block.getBoundingClientRect()
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
  }, index)
  if (!box) throw new Error(`第 ${index} 个顶层块不存在`)
  await page.mouse.move(box.left + Math.min(6, box.width / 2), box.top + box.height / 2)
  await page.waitForTimeout(260)
  return box
}

/** 移到句柄上触发 hover 打开块菜单。 */
async function hoverHandle(page, selector = '.lark-doc-block-handle:not(.lark-doc-block-handle-secondary) .lark-doc-block-handle-main') {
  const handle = page.locator(selector).first()
  const handleBox = await handle.boundingBox()
  if (!handleBox) throw new Error('句柄不可见')
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2)
  await page.waitForTimeout(300)
  return handleBox
}

/** 打开块菜单：悬停目标块 → 悬停句柄。 */
async function openBlockMenu(page, index) {
  await hoverBlock(page, index)
  const table = await page.locator('.ProseMirror > *').nth(index).evaluate(node => node.matches('table,.tableWrapper'))
  return hoverHandle(page, table ? '[data-block-scope="table"]' : undefined)
}

const menuOpen = (page) => page.evaluate(() => !!document.querySelector('.lark-doc-block-menu'))


async function verifyTableScopes(page) {
  const fixture = '<p>before table</p><table><tbody><tr><td><p>A1</p><p>A-next</p></td><td><p>B1</p></td></tr><tr><td><p>A2</p></td><td><p>B2</p></td></tr></tbody></table><p>after table</p>'
  const menu = () => page.locator('.lark-doc-block-menu')
  const cells = () => page.locator('.ProseMirror td,.ProseMirror th')
  const reset = async () => {
    const viewport = page.viewportSize()
    await page.mouse.move(viewport.width - 20, viewport.height - 20)
    await page.evaluate(html => { window.__larkDoc.setContent(html); scrollTo(0, 0) }, fixture)
  }
  const open = async (scope, value = 'A1') => {
    const target = cells().locator('p').filter({ hasText: new RegExp('^' + value + '$') }).first()
    await target.click({ position: { x: 5, y: 9 } })
    await target.hover({ position: { x: 6, y: 10 } })
    await page.locator('[data-block-scope="' + scope + '"]').waitFor()
    await hoverHandle(page, '[data-block-scope="' + scope + '"]')
    await menu().waitFor()
  }
  const action = label => menu().getByRole('menuitem', { name: label, exact: true }).click()
  const text = () => page.evaluate(() => window.__larkDoc.getText())
  await reset()
  await open('cell')
  record('[双句柄] 当前内容块与整表句柄各一个', await page.locator('[data-block-scope="cell"]').count() === 1 && await page.locator('[data-block-scope="table"]').count() === 1)
  const geometry = await page.evaluate(() => {
    const table = document.querySelector('.ProseMirror table').getBoundingClientRect()
    const whole = document.querySelector('[data-block-scope="table"]').getBoundingClientRect()
    const cell = document.querySelector('[data-block-scope="cell"]').getBoundingClientRect()
    const p = document.querySelector('.ProseMirror td p'), range = document.createRange()
    range.selectNodeContents(p)
    const ink = range.getBoundingClientRect()
    return { table: table.toJSON(), whole: whole.toJSON(), cell: cell.toJSON(), ink: ink.toJSON() }
  })
  record('[双句柄] 整表位于左上外侧，内容句柄对齐首行', geometry.whole.right <= geometry.table.left && geometry.whole.bottom <= geometry.table.top + 1 && Math.abs((geometry.cell.top + geometry.cell.bottom - geometry.ink.top - geometry.ink.bottom) / 2) <= 2, JSON.stringify(geometry))
  record('[单元格菜单] 类型转换可见，整表设置不混入', await menu().locator('.lark-doc-block-type-actions button').count() === 10 && await menu().getByRole('group', { name: '表格设置' }).count() === 0)
  record('[单元格高亮] 仅高亮内容块，不高亮整表', await cells().first().locator('p').first().evaluate(n => n.classList.contains('lark-doc-block-handle-hovered')) && !await page.locator('.ProseMirror table').evaluate(n => n.classList.contains('lark-doc-block-handle-hovered')))
  for (const scope of ['table', 'cell']) {
    const button = await page.locator('[data-block-scope="' + scope + '"]').boundingBox()
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2)
    const tableMenu = await menu().getByRole('group', { name: '表格设置' }).count() === 1
    record('[双句柄点击] 已展开菜单时仍可直接点' + scope + '句柄切换', scope === 'table' ? tableMenu : !tableMenu && await menu().locator('.lark-doc-block-type-actions button').count() === 10)
  }
  // Tab from the menu footer reaches the other handle without invoking the
  // editor's table-cell Tab navigation. Focus the stable footer, then use native Tab.
  if (process.argv.includes('--keyboard-only')) await page.evaluate(() => {
    window.__handleKeyEvents = []
    for (const type of ['focus', 'mouseenter', 'pointermove', 'keydown']) document.addEventListener(type, e => {
      if (e.target.matches?.('.lark-doc-block-handle-main') || type === 'keydown') window.__handleKeyEvents.push({ type, scope: e.target.dataset?.blockScope, key: e.key, movementX: e.movementX, movementY: e.movementY, active: document.activeElement.dataset?.blockScope })
    }, true)
  })
  await menu().getByRole('menuitem', { name: '在下方添加', exact: true }).focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Enter')
  const keyboardTable = await page.evaluate(() => ({ scope: document.activeElement.dataset.blockScope, active: document.activeElement.outerHTML.slice(0, 180), table: !!document.querySelector('.lark-doc-block-menu [aria-label="表格设置"]'), events: window.__handleKeyEvents }))
  record('[双句柄键盘] 聚焦整表后Enter仍打开整表菜单', keyboardTable.table && keyboardTable.scope === 'table', JSON.stringify(keyboardTable))
  await menu().getByRole('menuitem', { name: '在下方添加', exact: true }).focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Enter')
  record('[双句柄键盘] 聚焦内容后Enter仍打开内容菜单', await menu().locator('.lark-doc-block-type-actions button').count() === 10 && await page.evaluate(() => document.activeElement.dataset.blockScope === 'cell'))
  await hoverHandle(page, '[data-block-scope="table"]')
  record('[双句柄键鼠切换] 键盘持焦后真实移动鼠标可切整表', await menu().getByRole('group', { name: '表格设置' }).count() === 1)
  await hoverHandle(page, '[data-block-scope="cell"]')
  record('[双句柄键鼠切换] 真实移动鼠标可再切回内容块', await menu().locator('.lark-doc-block-type-actions button').count() === 10)
  if (process.argv.includes('--keyboard-only')) return
  await action('复制')
  await page.waitForFunction(async () => (await navigator.clipboard.readText()).trim() === 'A1')
  record('[单元格复制] 剪贴板仅包含当前块', (await page.evaluate(() => navigator.clipboard.readText())).trim() === 'A1')

  for (const label of ['创建副本', '上移区块', '下移区块', '剪切', '删除', '在下方添加']) {
    await reset(); await open('cell', label === '上移区块' ? 'A-next' : 'A1'); await action(label)
    if (label === '剪切') await page.waitForFunction(() => !window.__larkDoc.getText().includes('A1'))
    const values = await cells().first().locator('p').allTextContents()
    const ok = label === '创建副本' ? values.join('/') === 'A1/A1/A-next'
      : label === '下移区块' || label === '上移区块' ? values.join('/') === 'A-next/A1'
        : label === '在下方添加' ? values.length === 3 && values[1] === ''
          : values.join('/') === 'A-next'
    record('[单元格操作] ' + label + '保持整表及相邻格', ok && await page.locator('.ProseMirror table').count() === 1 && await cells().nth(1).innerText() === 'B1', values.join('/'))
    await page.keyboard.press('ControlOrMeta+z')
    record('[单元格撤销] ' + label + '恢复块且表结构有效', await cells().first().locator('p').allTextContents().then(rows => rows.join('/') === 'A1/A-next') && await page.evaluate(() => { window.__larkDoc.getEditor().state.doc.check(); return true }))
  }
  await reset(); await open('cell')
  await menu().getByRole('menuitem', { name: '二级标题', exact: true }).click()
  record('[单元格转换] 二级标题只改变当前内容块', await cells().first().locator('h2').innerText() === 'A1' && await cells().nth(1).innerText() === 'B1')
  await reset(); await open('table')
  record('[整表菜单] 只展示表格设置，不展示正文转换', await menu().getByRole('group', { name: '表格设置' }).count() === 1 && await menu().locator('.lark-doc-block-type-actions').count() === 0)
  await menu().getByRole('menuitemcheckbox', { name: '标题行', exact: true }).click()
  record('[整表设置] 标题行开关保持菜单与双句柄', await page.locator('.ProseMirror th').count() === 2 && await menu().isVisible() && await page.locator('[data-block-scope="cell"]').count() === 1)
  await menu().getByRole('menuitemcheckbox', { name: '标题列', exact: true }).click()
  record('[整表设置] 标题列开关保持内容', await page.locator('.ProseMirror th').count() === 3 && (await text()).includes('B2'))

  await reset()
  await page.evaluate(() => {
    const editor = window.__larkDoc.getEditor(), tr = editor.state.tr
    let index = 0
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'tableCell') tr.setNodeMarkup(pos, null, { ...node.attrs, colwidth: [index++ % 2 ? 180 : 80] }) })
    editor.view.dispatch(tr)
  })
  await open('table'); await action('均分列宽')
  const widths = await page.locator('.ProseMirror col').evaluateAll(nodes => nodes.map(n => parseFloat(n.style.width)))
  record('[整表设置] 均分作用于整表所有列', widths.length === 2 && Math.abs(widths[0] - widths[1]) < 1, widths.join('/'))
  await reset(); await open('table'); await action('创建副本')
  record('[整表副本] 复制整表并保留前后文', await page.locator('.ProseMirror table').count() === 2 && (await text()).startsWith('before table') && (await text()).endsWith('after table'))
  await page.keyboard.press('ControlOrMeta+z')
  record('[整表副本] 一次撤销恢复为一个表格', await page.locator('.ProseMirror table').count() === 1)
  await open('table'); await action('删除')
  record('[整表删除] 仅移除整表，前后文保留', await page.locator('.ProseMirror table').count() === 0 && (await text()).includes('before table') && (await text()).includes('after table'))
  await page.keyboard.press('ControlOrMeta+z')
  record('[整表删除] 一次撤销恢复完整表格', await page.locator('.ProseMirror table').count() === 1 && (await text()).includes('A-next'))
  await reset(); await open('cell'); await page.keyboard.press('Escape')
  const beforeReadonly = await page.evaluate(() => JSON.stringify(window.__larkDoc.getJSON()))
  await page.evaluate(() => window.__larkDoc.setReadonly(true))
  record('[双句柄只读] 两种句柄全部消失，正文不变', await page.locator('[data-block-scope]').count() === 0 && await page.evaluate(before => JSON.stringify(window.__larkDoc.getJSON()) === before, beforeReadonly))
}

(async () => {
  const browser = await chromium.launch({ headless: true, chromiumSandbox: false, executablePath: findChromium() || undefined })
  const context = await browser.newContext({ viewport: process.argv.includes('--narrow') ? { width: 1000, height: 723 } : { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window.__larkDoc && window.__larkDoc.getEditor && window.__larkDoc.getEditor(), { timeout: 60000 })
  // The demo disables translation and mentions. Exercise the complete menu explicitly.
  await page.evaluate(() => window.__larkDoc.patchProps({ config: { features: { translation: true, mention: true } } }))
  if (process.argv.includes('--table-scopes-only')) {
    try { await verifyTableScopes(page); record('表格双句柄无浏览器脚本错误', errors.length === 0, errors.join(' | ')) }
    finally { await browser.close() }
    console.log(`RESULT ${results.filter(item => item.ok).length}/${results.length}`)
    process.exitCode = results.every(item => item.ok) ? 0 : 1
    return
  }
  await page.evaluate((html) => {
    window.__larkDoc.setContent(html)
    window.__larkDoc.getEditor().commands.focus('start')
    window.localStorage.removeItem('lark-doc:folds:local')
  }, CONTENT)
  await page.waitForTimeout(500)

  // ——————————————————— ① 句柄 ———————————————————
  await hoverBlock(page, 1)
  const handle = await page.evaluate(measureHandle)
  const line = await page.evaluate(firstLineBox, 1)

  record('[句柄] 悬停正文块出现句柄，绝对定位在纸张内',
    !!handle && handle.position === 'absolute', handle ? `${handle.position} z=${handle.zIndex} @${handle.x},${handle.y}` : '未出现')

  record('[句柄] 药丸按钮 42×26、圆角 6、1px 边框',
    !!handle && !!handle.button && handle.button.w === 42 && handle.button.h === 26 && handle.buttonRadius === '6px' && handle.buttonBorder === '1px',
    handle?.button ? `${handle.button.w}×${handle.button.h} r=${handle.buttonRadius} b=${handle.buttonBorder}` : '无按钮')

  record('[句柄] 紧贴首行文字左侧 12px（句柄右边缘 = 文字左边缘 − 12）',
    !!handle && !!handle.button && !!line && Math.abs(handle.button.right - (line.left - 12)) <= 1,
    handle?.button && line ? `句柄右 ${handle.button.right} / 文字左 ${Math.round(line.left)}` : '')

  record('[句柄] 垂直中心对齐首行文字行盒中心（偏差 ≤1px）',
    !!handle && !!handle.button && !!line && Math.abs((handle.button.top + handle.button.bottom) / 2 - (line.top + line.bottom) / 2) <= 1,
    handle?.button && line
      ? `句柄中心 ${((handle.button.top + handle.button.bottom) / 2).toFixed(1)} / 行盒中心 ${((line.top + line.bottom) / 2).toFixed(1)}`
      : '')

  record('[句柄] 主按钮可拖动，读屏名称为块操作，悬停只打开菜单',
    !!handle && handle.hasMain && handle.mainLabel === '块操作' && handle.mainTitle === null && handle.mainTooltipOmitted && handle.draggable === 'true',
    handle ? `${handle.mainLabel} / ${handle.mainTitle} / draggable=${handle.draggable}` : '')

  record('[句柄] 主按钮由「18px 类型 SVG + 飞书六点 SVG」两段组成',
    !!handle && handle.glyph === 'T' && handle.icon?.name === 'block-text' && handle.icon.svg && handle.icon.size === 18
      && handle.dots?.viewBox === '0 0 24 24' && handle.dots.size === 14 && handle.dots.path,
    handle ? `${JSON.stringify(handle.icon)} + ${JSON.stringify(handle.dots)}` : '')

  record('[句柄] 空段落换成「＋」插入按钮（aria-label=插入内容），不给块操作',
    await (async () => {
      await hoverBlock(page, 7)
      const snap = await page.evaluate(measureHandle)
      return !!snap && snap.hasInsert && !snap.hasMain && snap.insertLabel === '插入内容'
    })(),
    await (async () => {
      const snap = await page.evaluate(measureHandle)
      return snap ? `insert=${snap.hasInsert} main=${snap.hasMain} label=${snap.insertLabel}` : '未出现'
    })())

  // 可见图形必须是语义 SVG，兼容字形只留在 sr-only 无障碍文案。
  const glyphCases = [
    { index: 0, glyph: 'H1', icon: 'block-h1', name: '一级标题' },
    { index: 2, glyph: 'H2', icon: 'block-h2', name: '二级标题' },
    { index: 3, glyph: '•', icon: 'block-bullet', name: '无序列表' },
    { index: 4, glyph: '1≡', icon: 'block-ordered', name: '有序列表' },
    { index: 5, glyph: '❝', icon: 'block-quote', name: '引用' },
    { index: 6, glyph: '{}', icon: 'block-code', name: '代码块' },
    { index: 8, glyph: '▦', icon: 'block-table', name: '表格' },
  ]
  const glyphSeen = []
  let glyphOk = true
  for (const item of glyphCases) {
    await hoverBlock(page, item.index)
    if (item.icon === 'block-table') await hoverHandle(page, '[data-block-scope="table"]')
    const snap = await page.evaluate(measureHandle)
    const glyph = snap ? snap.glyph : null
    glyphSeen.push(`${item.name}=${snap?.icon?.name}`)
    if (glyph !== item.glyph || snap?.icon?.name !== item.icon || !snap?.icon?.svg || snap?.icon?.size !== 18) glyphOk = false
  }
  record('[句柄] 标题、列表、引用、代码及表格均使用对应18px语义SVG', glyphOk, glyphSeen.join(' '))

  // 悬停高亮遮罩：句柄 hover（或菜单展开）时出现，鼠标移开后连句柄一起消失。
  // 飞书的遮罩就是「句柄可用 = 块被点选目标」的可视提示，跟着句柄走而不是跟着指针走。
  await hoverBlock(page, 1)
  await hoverHandle(page)
  const overlayOn = await page.evaluate(measureOverlay)
  record('[高亮] 句柄悬停出现独立 overlay 遮罩（ProseMirror 的兄弟节点），单段且已上色',
    overlayOn.exists && overlayOn.sibling === true && overlayOn.segments.length === 1 && overlayOn.segments[0].painted && overlayOn.segments[0].h > 10,
    overlayOn.exists
      ? `${overlayOn.segments.length} 段 ${overlayOn.segments[0].w}×${overlayOn.segments[0].h} painted=${overlayOn.segments[0].painted} sibling=${overlayOn.sibling}`
      : '无 overlay')

  // 指针离开句柄：遮罩必须立刻撤掉（否则整块常亮）。句柄本身按 blockHandleMixin 的
  // 口径保留到「指针离开编辑器根节点」（`onDocumentPointerMove`）或下一次落点解析失败
  // （`onEditorPointerMove` → scheduleHandleHide）——demo 页的 `.lark-doc` 铺满视口，
  // 造不出「根节点之外」的指针事件，所以这里只对遮罩下断言，句柄在详情里留痕。
  await page.mouse.move(1430, 880)
  await page.waitForTimeout(900)
  const overlayOff = await page.evaluate(measureOverlay)
  const handleGone = await page.evaluate(() => !document.querySelector('.lark-doc-block-handle'))
  record('[高亮] 指针离开句柄后遮罩撤掉（不留常亮块）',
    !overlayOff.exists, `overlay=${overlayOff.exists} 句柄已撤=${handleGone}`)

  // ——————————————————— ② 块菜单结构 ———————————————————
  await openBlockMenu(page, 1)
  const menu = await page.evaluate(measureBlockMenu)

  record('[菜单] 悬停打开具备可访问名称和宿主宽度的块菜单',
    !!menu && menu.role === 'menu' && menu.label === '块操作' && menu.w === (menu.compactHandle ? 232 : 230) && menu.position === 'absolute',
    menu ? `${menu.role}/${menu.label} w=${menu.w} ${menu.position} z=${menu.zIndex}` : '未打开')

  record('[菜单] 类型网格 6 列、10 项、role=group/aria-label=类型转换',
    !!menu && menu.segments.some((segment) => segment.kind === 'typeGrid' && segment.columns === 6 && segment.items.length === 10 && segment.role === 'group' && segment.label === '类型转换'),
    menu ? JSON.stringify(menu.segments.filter((segment) => segment.kind === 'typeGrid').map((segment) => ({ c: segment.columns, n: segment.items.length, role: segment.role, label: segment.label }))) : '')

  const typeGrid = menu ? menu.segments.find((segment) => segment.kind === 'typeGrid') : null
  const expectedTypes = ['正文', '一级标题', '二级标题', '三级标题', '有序列表', '无序列表', '任务列表', '代码块', '引用', '高亮块']
  record('[菜单] 类型项顺序与 blockTypeActions 一致，每项有 aria-label/title/图标',
    !!typeGrid && JSON.stringify(typeGrid.items.map((item) => item.label)) === JSON.stringify(expectedTypes)
    && typeGrid.items.every((item) => item.title === item.label && item.icon),
    typeGrid ? typeGrid.items.map((item) => item.label).join('/') : '')

  record('[菜单] 当前块类型项带 active（正文段落 → 正文高亮）',
    !!typeGrid && typeGrid.items.filter((item) => item.active).map((item) => item.label).join(',') === '正文',
    typeGrid ? `active=${typeGrid.items.filter((item) => item.active).map((item) => item.label).join(',') || '无'}` : '')

  record('[菜单] 首段是「问问AI」按钮（带 16px 图标）',
    !!menu && !!menu.ai && menu.ai.label.includes('问问AI') && menu.ai.icon && menu.ai.iconSize === 16,
    menu?.ai ? `${menu.ai.label} icon=${menu.ai.iconSize}px title=${menu.ai.title}` : '无 AI 段')

  // 段序（飞书块菜单的固定分段，见 BlockHandleMenu.vue 的模板顺序）：
  //   AI | — | 类型网格 | — | 缩进和对齐 颜色 | — | 操作列表（含有文案的副本） | — | 在下方添加
  // 「—」只在两侧至少有一段内容时出现：类型网格/缩进/颜色在表格分支被摘掉，分隔线跟着走。
  const segmentKinds = menu ? menu.segments.map((segment) => segment.kind === 'divider' ? '|' : segment.kind) : []
  const expectedKinds = ['button', '|', 'typeGrid', '|', 'button', 'button', '|', ...Array(11).fill('button'), '|', 'button']
  record('[菜单] 段序 = 问问AI | 类型网格 | 缩进和对齐 颜色 | 操作列表 | 在下方添加',
    JSON.stringify(segmentKinds) === JSON.stringify(expectedKinds),
    `${segmentKinds.join(' ')}${JSON.stringify(segmentKinds) === JSON.stringify(expectedKinds) ? '' : `（期望 ${expectedKinds.join(' ')}）`}`)

  const buttonSegments = menu ? menu.segments.filter((segment) => segment.kind === 'button') : []
  record('[菜单] 子菜单触发项声明 aria-haspopup=menu 且初始 aria-expanded=false',
    buttonSegments.filter((segment) => segment.haspopup === 'menu').length === 3
    && buttonSegments.filter((segment) => segment.haspopup === 'menu').every((segment) => segment.expanded === 'false' && segment.arrow),
    buttonSegments.filter((segment) => segment.haspopup === 'menu').map((segment) => `${segment.title}:${segment.expanded}`).join(' '))

  // 副本保留真实动作并放入操作列表，避免网格下方出现无文案的孤立图标。
  const actionRows = buttonSegments.filter((segment) => segment.cls.includes('lark-doc-block-menu-row'))
  record('[菜单] 评论/编辑/分享/复制链接/副本和下方添加都有明确入口',
    JSON.stringify(actionRows.map((segment) => segment.label)) === JSON.stringify(['评论', '剪切', '复制', '翻译', '上移区块', '下移区块', '删除', '分享', '保存为模板', '复制链接', '创建副本', '在下方添加']),
    actionRows.map((segment) => segment.title).join('/'))

  record('[菜单] 按宿主规则选择锚点且留在视口内',
    !!menu && menu.x >= 8 && menu.right <= menu.viewport[0] - 8 && (menu.compactHandle
      ? menu.y >= 8 && menu.bottom <= menu.viewport[1] - 8
        && Math.abs(menu.x - Math.min(Math.max(8, menu.compactHandle.left), menu.viewport[0] - menu.w - 8)) <= 1
        && (Math.abs(menu.y - menu.compactHandle.bottom - 4) <= 1 || Math.abs(menu.compactHandle.top - menu.bottom - 4) <= 1)
      : menu.right <= 640),
    menu ? `x=${menu.x} right=${menu.right} w=${menu.w}` : '')

  // ——————————————————— ③ 子菜单 ———————————————————
  const alignTrigger = await page.evaluate(() => {
    const trigger = [...document.querySelectorAll('.lark-doc-block-submenu-trigger')].find((node) => node.getAttribute('title') === '缩进和对齐')
    if (!trigger) return null
    const rect = trigger.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, right: rect.right, top: rect.top }
  })
  await page.mouse.move(alignTrigger.x, alignTrigger.y)
  await page.waitForTimeout(260)
  const sub = await page.evaluate(measureSubmenu)

  record('[子菜单] 悬停「缩进和对齐」展开 role=menu/aria-label=缩进和对齐 的 fixed 浮层',
    !!sub.align && sub.align.role === 'menu' && sub.align.label === '缩进和对齐' && sub.align.position === 'fixed' && sub.align.w === 230,
    sub.align ? `${sub.align.role}/${sub.align.label} ${sub.align.position} w=${sub.align.w}` : '未展开')

  record('[子菜单] 出现在触发项右侧 5px 处',
    !!sub.align && Math.abs(sub.align.x - (alignTrigger.right + 5)) <= 1,
    sub.align ? `子菜单左 ${sub.align.x} / 期望 ${Math.round(alignTrigger.right + 5)}` : '')

  const alignItems = sub.align ? sub.align.items : []
  record('[子菜单] 结构 = 4 个对齐项 + 分隔线 + 增加缩进 + 减少缩进',
    alignItems.length === 7 && alignItems[4].divider === true
    && alignItems.slice(0, 4).every((item) => item.role === 'menuitem')
    && alignItems[5].label.includes('增加缩进') && alignItems[6].label.includes('减少缩进'),
    alignItems.map((item) => item.divider ? '|' : item.label).join(' '))

  record('[子菜单] 对齐项 aria-pressed 反映当前对齐，且只有选中项带 ✓',
    alignItems.slice(0, 4).map((item) => item.pressed).join(',') === 'true,false,false,false'
    && alignItems.slice(0, 4).filter((item) => item.check).length === 1 && alignItems[0].check === true,
    alignItems.slice(0, 4).map((item) => `${item.label}:${item.pressed}${item.check ? '✓' : ''}`).join(' '))

  // 首块（一级标题）前块不存在 → 缩进上限 0：两个缩进按钮都置灰，增加缩进带 ? 提示。
  // 换个块重开菜单，因为「能否增加缩进」取决于**前一个块**的缩进，不是当前菜单状态。
  await page.keyboard.press('Escape')
  await page.mouse.move(1430, 880)
  await page.locator('.lark-doc-block-menu').waitFor({ state: 'detached' })
  await page.locator('.ProseMirror > h1').first().evaluate(node => node.scrollIntoView({ block: 'center' }))
  await openBlockMenu(page, 0)
  const firstAlignTrigger = await page.evaluate(() => {
    const trigger = [...document.querySelectorAll('.lark-doc-block-submenu-trigger')].find((node) => node.getAttribute('title') === '缩进和对齐')
    if (!trigger) return null
    const rect = trigger.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  })
  await page.mouse.move(firstAlignTrigger.x, firstAlignTrigger.y)
  await page.waitForTimeout(260)
  const firstSub = await page.evaluate(measureSubmenu)
  const firstItems = firstSub.align ? firstSub.align.items : []

  record('[子菜单] 首块「增加缩进」置灰并给出 ? 提示（前块不存在 → 上限 0）',
    !!firstItems[5] && firstItems[5].disabled === true && firstItems[5].help === '?',
    firstItems[5] ? `disabled=${firstItems[5].disabled} help=${firstItems[5].help}` : '无该项')

  record('[子菜单] 「减少缩进」在缩进为 0 时也置灰',
    !!firstItems[6] && firstItems[6].disabled === true, firstItems[6] ? `disabled=${firstItems[6].disabled}` : '无该项')

  // 颜色子菜单：开它会关掉对齐子菜单（互斥）
  const colorTrigger = await page.evaluate(() => {
    const trigger = [...document.querySelectorAll('.lark-doc-block-submenu-trigger')].find((node) => node.getAttribute('title') === '颜色')
    if (!trigger) return null
    const rect = trigger.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  })
  await page.mouse.move(colorTrigger.x, colorTrigger.y)
  await page.waitForTimeout(260)
  const sub2 = await page.evaluate(measureSubmenu)

  const textSwatches = sub2.color?.items.filter(item => item.label.startsWith('字体颜色 ')) || []
  const backgroundSwatches = sub2.color?.items.filter(item => item.label.startsWith('背景颜色 ')) || []
  record('[子菜单] 悬停「颜色」展开字体色与背景色两组，且关掉对齐子菜单',
    sub2.color?.role === 'menu' && sub2.color.label === '颜色' &&
      textSwatches.length === 9 && backgroundSwatches.length === 17 && sub2.align === null,
    `字体=${textSwatches.length} 背景=${backgroundSwatches.length} align=${sub2.align ? '还在' : '已关'}`)

  const reset = sub2.color?.items.at(-1)
  record('[子菜单] 恢复默认项用透明色块，其余色项渲染各自色块',
    reset?.label === '恢复默认颜色' && reset.swatch === 'rgba(0, 0, 0, 0)' &&
      [...textSwatches, ...backgroundSwatches].every(item => !!item.swatch && item.swatch !== 'rgba(0, 0, 0, 0)'),
    sub2.color ? `${sub2.color.items.length} 项` : '未展开')

  // ——————————————————— ④ 开合与动作 ———————————————————
  // 两条独立关闭路径：Esc（键盘）与点菜单外部（指针）。飞书两者都关。
  await page.keyboard.press('Escape')
  await page.waitForTimeout(220)
  const afterEsc = await menuOpen(page)
  record('[开合] Esc 关闭块菜单', afterEsc === false, `Esc 后=${afterEsc ? '还在' : '已关'}`)

  await openBlockMenu(page, 1)
  await page.mouse.click(200, 860)
  await page.waitForTimeout(300)
  const afterOutside = await menuOpen(page)
  record('[开合] 点菜单外部关闭块菜单', afterOutside === false, `点外部后=${afterOutside ? '还在' : '已关'}`)

  // 点「创建副本」：菜单关闭 + 文档多一块
  const before = await page.evaluate(() => document.querySelectorAll('.ProseMirror > *').length)
  await openBlockMenu(page, 1)
  await page.locator('.lark-doc-block-menu-duplicate').first().click()
  await page.waitForTimeout(320)
  const after = await page.evaluate(() => document.querySelectorAll('.ProseMirror > *').length)
  record('[动作] 点「创建副本」插一块并关闭菜单',
    after === before + 1 && (await menuOpen(page)) === false,
    `${before} → ${after} 菜单=${await menuOpen(page)}`)

  // 空段落句柄不给块菜单（＋ 走「插入内容」命令菜单）。索引动态取：上面「创建副本」
  // 已经插了一块，写死下标会指到别的块上。
  const emptyIndex = await page.evaluate(() => [...document.querySelectorAll('.ProseMirror > *')]
    .findIndex((block) => block.tagName === 'P' && !(block.textContent || '').trim()))
  await hoverBlock(page, emptyIndex)
  const emptySnap = await page.evaluate(measureHandle)
  await page.mouse.move(emptySnap.button.left + 4, emptySnap.button.top + 8)
  await page.waitForTimeout(320)
  const emptyState = await page.evaluate(() => ({
    blockMenu: !!document.querySelector('.lark-doc-block-menu'),
    plusMenu: !!document.querySelector('.lark-doc-command-menu.is-plus'),
  }))
  record('[分支] 空段落句柄只开「插入内容」命令菜单，不给块操作菜单',
    emptyState.blockMenu === false && emptyState.plusMenu === true,
    `块菜单=${emptyState.blockMenu} 插入菜单=${emptyState.plusMenu}`)

  await page.mouse.move(20, 20)
  await page.waitForTimeout(320)

  // ——————————————————— ⑤ 表格分支 ———————————————————
  const tableIndex = await page.evaluate(() => {
    const blocks = [...document.querySelectorAll('.ProseMirror > *')]
    return blocks.findIndex((block) => block.matches('table, .tableWrapper'))
  })
  await openBlockMenu(page, tableIndex)
  const tableMenu = await page.evaluate(measureBlockMenu)
  const tableSegment = tableMenu ? tableMenu.segments.find((segment) => segment.kind === 'table') : null

  record('[表格] 表格块菜单只出表格设置分支（无类型网格 / 无独立副本按钮）',
    !!tableMenu && !tableMenu.segments.some((segment) => segment.kind === 'typeGrid')
    && !tableMenu.segments.some((segment) => segment.kind === 'button' && segment.cls.includes('lark-doc-block-menu-duplicate')),
    tableMenu ? tableMenu.segments.map((segment) => segment.kind).join(' ') : '未打开')

  record('[表格] 表格设置组 role=group/aria-label=表格设置，含 标题行 / 标题列 / 均分列宽',
    !!tableSegment && tableSegment.role === 'group' && tableSegment.label === '表格设置'
    && JSON.stringify(tableSegment.items.map((item) => item.label)) === JSON.stringify(['标题行', '标题列', '均分列宽']),
    tableSegment ? tableSegment.items.map((item) => item.label).join('/') : '')

  record('[表格] 两个开关是 menuitemcheckbox，aria-checked 与开关状态一致',
    !!tableSegment && tableSegment.items[0].role === 'menuitemcheckbox' && tableSegment.items[1].role === 'menuitemcheckbox'
    && tableSegment.items[0].checked === 'true' && tableSegment.items[0].switchOn === true,
    tableSegment ? tableSegment.items.slice(0, 2).map((item) => `${item.label}:${item.checked}/${item.switchOn}`).join(' ') : '')

  // 点「标题行」→ 关掉表头行，菜单保持展开（飞书同款）
  await page.locator('.lark-doc-block-menu-row').first().click()
  await page.waitForTimeout(420)
  const flipped = await page.evaluate(measureBlockMenu)
  const flippedSegment = flipped ? flipped.segments.find((segment) => segment.kind === 'table') : null
  record('[表格] 点「标题行」翻转 aria-checked，且菜单保持展开',
    !!flipped && !!flippedSegment && flippedSegment.items[0].checked === 'false' && flippedSegment.items[0].switchOn === false,
    flippedSegment ? `checked=${flippedSegment.items[0].checked} switch=${flippedSegment.items[0].switchOn} 菜单=${flipped ? '在' : '关了'}` : '菜单被关掉了')

  await page.evaluate(() => window.__larkDoc.setContent('<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>任务悬浮核验</p></li></ul><p></p>'))
  const task = page.locator('ul[data-type="taskList"] li').first()
  await task.locator('p').hover()
  await page.locator('.lark-doc-block-handle-main').waitFor()
  record('[任务] 悬浮显示六点句柄且不改变勾选', await page.locator('.lark-doc-block-handle:not(.lark-doc-block-handle-secondary) .lark-doc-block-handle-dots svg[viewBox="0 0 24 24"] path').count() === 1 && await task.getAttribute('data-checked') === 'false')
  await page.locator('.lark-doc-block-handle-main').hover()
  await page.locator('.lark-doc-block-menu').waitFor()
  record('[任务] 句柄悬浮高亮当前任务并打开操作菜单', await task.evaluate(node => node.classList.contains('lark-doc-block-handle-hovered')))
  const duplicate = page.locator('.lark-doc-block-menu').getByRole('menuitem', { name: '创建副本', exact: true })
  await duplicate.click()
  await page.waitForFunction(() => document.querySelectorAll('ul[data-type="taskList"] li').length === 2)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
  await page.waitForFunction(() => document.querySelectorAll('ul[data-type="taskList"] li').length === 1)
  await task.locator('input[type="checkbox"]').check()
  record('[任务] 副本可撤销且复选框仍可切换', await task.getAttribute('data-checked') === 'true')
  await page.evaluate(html => { window.__larkDoc.setContent(html); window.__larkDoc.getEditor().commands.focus('start') }, CONTENT)

  // ——————————————————— ⑥ 只读 ———————————————————
  await page.evaluate(() => { window.__larkDoc.setReadonly(true) })
  await page.waitForTimeout(400)
  await hoverBlock(page, 1)
  const readonlyHandle = await page.evaluate(() => !!document.querySelector('.lark-doc-block-handle'))
  const readonlyMenu = await page.evaluate(() => !!document.querySelector('.lark-doc-block-menu'))
  record('[只读] 只读态不渲染块句柄、也不开块菜单', readonlyHandle === false && readonlyMenu === false, `句柄=${readonlyHandle} 菜单=${readonlyMenu}`)

  record('无脚本错误', errors.length === 0, errors.slice(0, 3).join(' | '))

  await browser.close()
  const failed = results.filter((result) => !result.ok).length
  console.log(`\n${results.length - failed}/${results.length} 项通过`)
  process.exit(failed ? 1 : 0)
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
