// @vitest-environment jsdom
import { sanitizeHTML } from '../../src/core/documentValidation'
import { getSchema } from '@tiptap/core'
import { DOMParser } from '@tiptap/pm/model'
import { createLarkDocExtensions } from '../../src/components/lark-doc/extensions'
import { describe, it, expect, vi } from 'vitest'
import JSZip from 'jszip'
import { readConfluence } from '../../src/editor/confluenceImport'

describe('063 Confluence', () => {
  const parse = async zip => readConfluence(await zip.generateAsync({ type: 'arraybuffer' }), document)
  it('保留正文、内部链接和图片，阻止脚本及外部加载', async () => {
    const zip = new JSZip()
    zip.file('index.html', '<h1>目录</h1><a href="docs/2.html#x">详情</a><a href="attachments/1.pdf">合同</a><script>alert()</script>')
    zip.file('docs/2.html', '<div id="x"><p onclick="bad()">目标</p></div><img src="../attachments/a.png"><img src="https://invalid.test/a">')
    zip.file('attachments/a.png', new Uint8Array([137,80,78,71,13,10,26,10]))
    zip.file('attachments/1.pdf', '%PDF-1.6')
    const result = await parse(zip)
    expect(result.html).toContain('目标')
    const root = document.createElement('div')
    root.innerHTML = sanitizeHTML(result.html)
    const doc = DOMParser.fromSchema(getSchema(createLarkDocExtensions())).parse(root)
    const id = root.querySelector('a').getAttribute('href').slice(7)
    expect(id).toBeTruthy()
    expect(doc.content.content.some(node => node.attrs.blockId === id && node.textContent.includes('目标'))).toBe(true)
    expect(doc.content.content.some(node => node.type.name === 'fileBlock')).toBe(true)
    expect(result.html).toContain('data:image/png')
    expect(result.html).not.toMatch(/invalid.test|alert|onclick/)
    expect(result.warnings.length).toBeGreaterThan(0)
  })
  it('拒绝越界路径、空包及超限内容', async () => {
    for (const zip of [new JSZip(), new JSZip().file('index.html', '<img src="https://invalid.test">'), new JSZip().file('index.html', '<script>only()</script>'), new JSZip().file('../index.html', '越界'), new JSZip().file('index.html', 'x'.repeat(2100000))]) {
      await expect(parse(zip)).rejects.toThrow()
    }
  })
})

import mention from '../../src/components/lark-doc/editor/mentionMixin'

it('081 群名片先处理键盘激活，输入法确认不触发，卸载后不拦截', () => {
  const root = document.createElement('section'), body = root.appendChild(document.createElement('div'))
  const card = body.appendChild(document.createElement('span'))
  card.className = 'lark-doc-mention-chat'
  card.dataset.mentionKind = 'chat'
  const edit = vi.fn(), openMentionChat = vi.fn()
  body.addEventListener('keydown', edit)
  const host = { ...mention.methods, $el: root, editor: { view: { dom: body } }, openMentionChat }
  const key = options => card.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...options }))
  mention.mounted.call(host)
  expect(key({ key: 'Enter' })).toBe(false)
  expect(key({ key: ' ' })).toBe(false)
  expect(edit).not.toHaveBeenCalled()
  expect(key({ key: 'Enter', isComposing: true })).toBe(true)
  expect(key({ key: 'Enter', keyCode: 229 })).toBe(true)
  mention.beforeDestroy.call(host)
  expect(key({ key: 'Enter' })).toBe(true)
  expect(openMentionChat).toHaveBeenCalledTimes(2)
})

it('065 只在确认后加入授权群，失权后不提交', async () => {
  const joinChat = vi.fn(async input => ({ ...input, joined: true }))
  const provider = { readChat: async () => ({ id: 'group', name: '项目组', canJoin: true }), joinChat }
  const session = { documentId: 'doc', user: { id: 'a' }, getProvider: () => provider, can: () => true }
  const target = document.createElement('span')
  target.dataset.token = 'group'
  document.body.append(target)
  const host = { ...mention.methods, session, $el: document.body, editor: { view: { dom: document.body } } }
  await host.openMentionChat(target)
  expect(joinChat).not.toHaveBeenCalled()
  const button = () => document.querySelector('[aria-label="群名片"] footer button')
  session._authorizationGeneration = 2
  button().click()
  expect(joinChat).not.toHaveBeenCalled()
  await host.openMentionChat(target)
  button().click()
  button().click()
  expect(joinChat).toHaveBeenCalledTimes(1)
  host._closeMentionChat()
  target.remove()
})

it('066 正文授权只进入可阅读确认页，不能自动发送', async () => {
  const host = { ...mention.methods, shareInvitation: { status: 'idle' }, shareCan: () => true,
    mentionAuthorization: () => ({ shareInviteOptions: { batch: true, notify: true } }),
    openCollaboratorAdd: vi.fn(), selectShareInviteCandidate: vi.fn(), submitShareInvitation: vi.fn() }
  host.prepareMentionRead({ id: 'alice', name: '小林', kind: 'user', external: true })
  expect(host.selectShareInviteCandidate).toHaveBeenCalledWith([{ principalId: 'alice', displayName: '小林', kind: 'user', isExternal: true }])
  expect(host.shareInvitation.options).toEqual({ includeSubpages: false, notify: true })
  expect(host.submitShareInvitation).not.toHaveBeenCalled()
  host.shareInvitation.status = 'unknown'
  host.prepareMentionRead({ id: 'alice', kind: 'user' })
  expect(host.selectShareInviteCandidate).toHaveBeenCalledTimes(1)
})
