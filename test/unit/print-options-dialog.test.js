// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPrintOptionsDialog, createTemplateSaveDialog } from '../../src/ui/dialogs'
import topbarMoreMixin from '../../src/components/lark-doc/editor/topbarMoreMixin'

const cleanups = []
function hostNode() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  return host
}
afterEach(() => {
  cleanups.splice(0).reverse().forEach(cleanup => cleanup())
  document.body.textContent = ''
  vi.restoreAllMocks()
})

function openDialog() {
  const host = hostNode()
  const dialog = createPrintOptionsDialog({ host })
  cleanups.push(() => dialog.destroy())
  return { host, dialog, section: host.querySelector('.lark-doc-print-options-dialog') }
}

describe('createPrintOptionsDialog（FR-642）', () => {
  it('渲染「打印选项」模态：标题、两组单选默认「仅打印正文」、取消/确认', () => {
    const { host, section } = openDialog()
    expect(host.querySelector('.lark-doc-dialog-backdrop')).not.toBeNull()
    expect(section.getAttribute('role')).toBe('dialog')
    expect(section.getAttribute('aria-modal')).toBe('true')
    expect(section.getAttribute('aria-label')).toBe('打印选项')
    expect(section.querySelector('header strong').textContent).toBe('打印选项')
    expect(section.querySelector('button[aria-label="关闭打印选项"]')).not.toBeNull()
    const group = section.querySelector('[role="radiogroup"]')
    const radios = [...group.querySelectorAll('input[type="radio"]')]
    expect(radios.map(radio => radio.value)).toEqual(['contentOnly', 'withComments'])
    expect([...group.querySelectorAll('label')].map(label => label.textContent)).toEqual(['仅打印正文', '打印正文及评论'])
    expect(radios[0].checked).toBe(true)
    expect(radios[1].checked).toBe(false)
    const cancel = section.querySelector('.lark-doc-print-options-cancel')
    const confirm = section.querySelector('.lark-doc-print-options-confirm')
    expect(cancel.textContent).toBe('取消')
    expect(confirm.textContent).toBe('确认')
    expect(document.activeElement).toBe(radios[0])
  })

  it('确认默认项返回 contentOnly，弹窗移除并归还焦点', async () => {
    const opener = document.createElement('button')
    document.body.appendChild(opener)
    opener.focus()
    const host = hostNode()
    const dialog = createPrintOptionsDialog({ host })
    cleanups.push(() => dialog.destroy())
    host.querySelector('.lark-doc-print-options-confirm').click()
    await expect(dialog.result).resolves.toBe('contentOnly')
    expect(host.querySelector('.lark-doc-print-options-dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('选中「打印正文及评论」确认返回 withComments', async () => {
    const { dialog, section } = openDialog()
    const radios = section.querySelectorAll('input[type="radio"]')
    radios[1].checked = true
    radios[1].dispatchEvent(new Event('change', { bubbles: true }))
    section.querySelector('.lark-doc-print-options-confirm').click()
    await expect(dialog.result).resolves.toBe('withComments')
  })

  it('取消 / 关闭钮 / Escape / 点遮罩都返回 null 且不执行打印确认', async () => {
    for (const trigger of ['cancel', 'close', 'escape', 'backdrop']) {
      const host = hostNode()
      const dialog = createPrintOptionsDialog({ host })
      cleanups.push(() => dialog.destroy())
      const section = host.querySelector('.lark-doc-print-options-dialog')
      if (trigger === 'cancel') section.querySelector('.lark-doc-print-options-cancel').click()
      if (trigger === 'close') section.querySelector('.lark-doc-print-options-close').click()
      if (trigger === 'escape') section.querySelector('.lark-doc-print-options-cancel').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      if (trigger === 'backdrop') host.querySelector('.lark-doc-dialog-backdrop').click()
      await expect(dialog.result, trigger).resolves.toBeNull()
      expect(host.querySelector('.lark-doc-print-options-dialog'), trigger).toBeNull()
    }
  })

  it('destroy 解析 null 并摘除节点', async () => {
    const { host, dialog } = openDialog()
    dialog.destroy()
    await expect(dialog.result).resolves.toBeNull()
    expect(host.querySelector('.lark-doc-print-options-dialog')).toBeNull()
  })

  it('Tab 在关闭钮 / 单选 / 取消 / 确认之间循环', () => {
    const { section } = openDialog()
    const controls = [...section.querySelectorAll('button, input[type="radio"]')]
    const dismiss = section.querySelector('.lark-doc-print-options-close')
    const confirm = section.querySelector('.lark-doc-print-options-confirm')
    confirm.focus()
    confirm.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
    expect(document.activeElement).toBe(dismiss)
    dismiss.focus()
    dismiss.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }))
    expect(document.activeElement).toBe(confirm)
    expect(controls).toHaveLength(5)
  })
})

it('026 飞书模板保存显示业务说明和占位，保留预填和取消', () => {
  const host = hostNode(), onClose = vi.fn(), onSave = vi.fn()
  host.dataset.themePreset = 'feishu'
  const dialog = createTemplateSaveDialog({ host, name: '原文', handlers: { onClose, onSave } })
  cleanups.push(() => dialog.destroy())
  const input = host.querySelector('input')
  expect(input.placeholder).toBe('请输入模板名')
  expect(input.value).toBe('原文')
  expect(document.activeElement).toBe(input)
  expect(host.textContent).toContain('此模板可作为部分内容插入到文档，提升编辑效率')
  host.querySelector('footer button').click()
  expect(onClose).toHaveBeenCalledOnce()
  expect(onSave).not.toHaveBeenCalled()
})

describe('printDocument 接入打印选项（FR-642）', () => {
  function mountMixin(extra = {}) {
    const host = hostNode()
    const ctx = {
      $refs: { dialogHost: host },
      versionPreviewPageId: null,
      ...topbarMoreMixin.methods,
      ...extra,
    }
    return { host, ctx }
  }
  async function waitModal(host) {
    await vi.waitFor(() => expect(host.querySelector('.lark-doc-print-options-dialog')).not.toBeNull())
    return host.querySelector('.lark-doc-print-options-dialog')
  }

  it('026 重复打开、撤权和文档切换都不能越过确认打印', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const session = { documentId: 'old', can: () => true }
    const { host, ctx } = mountMixin({ session })
    const pending = ctx.printDocument()
    const modal = await waitModal(host)
    await ctx.printDocument()
    expect(print).not.toHaveBeenCalled()
    session.documentId = 'new'
    modal.querySelector('.lark-doc-print-options-confirm').click()
    await pending
    expect(print).not.toHaveBeenCalled()
    const current = ctx.printDocument()
    const dialog = await waitModal(host)
    session.can = () => false
    dialog.querySelector('.lark-doc-print-options-confirm').click()
    await current
    expect(print).not.toHaveBeenCalled()
  })

  it('026 正文打印不能绕过正式导出授权', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const authorization = { authorizeExport: vi.fn(async () => false) }
    const session = { can: () => true, getProvider: name => name === 'authorization' && authorization }
    const submitLocalExport = vi.fn(() => authorization.authorizeExport({}))
    const { host, ctx } = mountMixin({ session, submitLocalExport })
    const pending = ctx.printDocument()
    ;(await waitModal(host)).querySelector('.lark-doc-print-options-confirm').click()
    await pending
    expect(submitLocalExport).toHaveBeenCalledWith('pdf', 'contentOnly')
    expect(print).not.toHaveBeenCalled()
  })

  it('026 桌面飞书打印确认后显示进行中提示', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const { host, ctx } = mountMixin({ showDocumentToast: vi.fn() })
    ctx.$refs.root = host; host.dataset.themePreset = 'feishu'
    const result = ctx.printDocument()
    const dialog = await waitModal(host)
    expect(ctx.showDocumentToast).not.toHaveBeenCalled()
    dialog.querySelector('.lark-doc-print-options-confirm').click()
    await result
    expect(print).toHaveBeenCalledOnce()
    expect(ctx.showDocumentToast).toHaveBeenCalledWith('文档打印中', 'info')
  })

  it('取消不调用 window.print，确认「仅打印正文」调用一次', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const { host, ctx } = mountMixin()
    const cancelled = ctx.printDocument()
    const modal = await waitModal(host)
    expect(print).not.toHaveBeenCalled()
    modal.querySelector('.lark-doc-print-options-cancel').click()
    await cancelled
    expect(print).not.toHaveBeenCalled()

    const confirmed = ctx.printDocument()
    const second = await waitModal(host)
    second.querySelector('.lark-doc-print-options-confirm').click()
    await confirmed
    expect(print).toHaveBeenCalledTimes(1)
  })

  it('确认「打印正文及评论」走 submitLocalExport(pdf, withComments) 不直接 window.print', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const submitLocalExport = vi.fn(async () => {})
    const { host, ctx } = mountMixin({ submitLocalExport })
    const pending = ctx.printDocument()
    const modal = await waitModal(host)
    const withComments = modal.querySelector('input[value="withComments"]')
    withComments.checked = true
    withComments.dispatchEvent(new Event('change', { bubbles: true }))
    modal.querySelector('.lark-doc-print-options-confirm').click()
    await pending
    expect(submitLocalExport).toHaveBeenCalledWith('pdf', 'withComments')
    expect(print).not.toHaveBeenCalled()
  })

  it('宿主不可用时回退既有直出打印不留挂起弹窗', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const ctx = { $refs: {}, versionPreviewPageId: null, ...topbarMoreMixin.methods }
    await ctx.printDocument()
    expect(print).toHaveBeenCalledTimes(1)
  })
})
