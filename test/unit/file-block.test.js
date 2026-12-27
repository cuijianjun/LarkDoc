/**
 * P2-04 文件 / 视频块：形态分流 / 大小口径 / 失败文案 / 落块属性 / NodeView 三形态。
 *
 * 三层用例：
 * 1. 纯判定层（core/media/file-block.js）——0 DOM，Node 14 可直接跑；
 * 2. 属性拼装（fileBlockAttrs）——token 兜底、viewType 推导；
 * 3. NodeView（core/nodeviews/file-block.js）——起真编辑器，验证
 *    「一个块壳三形态」「失败态照常落块且换文案」这两条 02 §19.5 的硬要求。
 */
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Editor, getSchema } from '@tiptap/core'
import { createLarkDocExtensions } from '../../src/components/lark-doc/extensions'
import { BLOCKED_IMAGE_PLACEHOLDER, createNetworkPolicy } from '../../src/core/policy/network'
import {
  DEFAULT_FILE_MAX_SIZE, FILE_KIND, FILE_REJECT, FILE_VIEW_TYPES, fileBlockAttrs,
  fileFallbackText, fileFooterText, fileKindOf, fileRejectMessage, formatFileSize,
  isPreviewableKind, sortFileFiles,
} from '../../src/core/media/file-block'

const makeFile = (type, size = 1024, name = 'f.bin') => ({ name, type, size })

/** 造一台只放一个文件块的最小编辑器；`options` 透传给 extensions（注入换票器用）。 */
function mountFileBlock(attrs, options) {
  const editor = new Editor({
    extensions: createLarkDocExtensions(options),
    content: { type: 'doc', content: [{ type: 'fileBlock', attrs }] },
  })
  return editor
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('059 视频解析反馈', () => {
  it.each(['loadedmetadata', 'loadeddata', 'error'])('仅等待当前视频就绪，%s 后退出解析', async event => {
    const editor = mountFileBlock({ src: 'https://cdn.example.com/movie.mp4', mimeType: 'video/mp4', viewType: 'Preview' })
    try {
      await vi.dynamicImportSettled()
      const root = editor.view.dom
      const parsing = root.querySelector('.lark-doc-video-parsing')
      expect(parsing?.getAttribute('role')).toBe('status')
      expect(parsing.getAttribute('aria-label')).toBe('视频解析中')
      root.querySelector('video').dispatchEvent(new Event(event))
      expect(root.contains(parsing)).toBe(false)
      expect(!!root.querySelector('.lark-doc-video-center-play')).toBe(event !== 'error')
      expect(!!root.querySelector('.lark-doc-file-fallback')).toBe(event === 'error')
    } finally { editor.destroy() }
  })
})

describe('030 飞书桌面视频卡片', () => {
  function card(options = {}) {
    const editor = mountFileBlock({ src: 'https://cdn.example.com/movie.mp4', name: '课堂.mp4',
      mimeType: 'video/mp4', viewType: 'Card', size: 3103785 }, options)
    const root = document.createElement('div')
    root.className = 'lark-doc'; root.dataset.themePreset = 'feishu'; document.body.append(root); root.append(editor.view.dom)
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    return { root, editor, play, destroy() { play.mockRestore(); editor.destroy(); root.remove() } }
  }

  it('卡片直接播放，剧场加载和退出不改正文，退出还焦', async () => {
    const { editor, root, play, destroy } = card()
    try {
      await vi.waitFor(() => expect(root.querySelector('.lark-doc-file-card')).toBeTruthy())
      const button = root.querySelector('.lark-doc-file-card button[aria-label="播放视频"]')
      expect(button).toBeTruthy()
      expect(root.querySelector('.lark-doc-file-card-sub').textContent).toBe('2.96MB')
      const before = editor.getJSON()
      button.click()
      const dialog = root.querySelector('dialog')
      expect(dialog.querySelector('header').textContent).toContain('2.96 MB')
      expect(dialog.querySelector('header').textContent).toContain('课堂.mp4')
      expect(play).toHaveBeenCalledOnce()
      dialog.querySelector('video').dispatchEvent(new Event('loadedmetadata'))
      expect(dialog.isConnected).toBe(true)
      const rootKey = vi.fn()
      root.addEventListener('keydown', rootKey)
      dialog.querySelector('button').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      expect(rootKey).not.toHaveBeenCalled()
      dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
      expect(root.querySelector('dialog')).toBeNull()
      expect(document.activeElement).toBe(button)
      expect(editor.getJSON()).toEqual(before)
    } finally { destroy() }
  })

  it('剧场内撤回预览权限后不可继续播放，卸载媒体并拒绝旧控件', async () => {
    let allowed = true
    const { root, play, destroy } = card({ allowFileAction: action => action !== 'preview' || allowed })
    try {
      await vi.waitFor(() => expect(root.querySelector('.lark-doc-video-card-play')).toBeTruthy())
      root.querySelector('.lark-doc-video-card-play').click()
      const video = root.querySelector('dialog video')
      video.dispatchEvent(new Event('loadedmetadata'))
      allowed = false
      video.click()
      expect(play).toHaveBeenCalledOnce()
      expect(root.querySelector('dialog')).toBeNull()
      expect(video.hasAttribute('src')).toBe(false)
      allowed = true
      video.click()
      expect(play).toHaveBeenCalledOnce()
    } finally { destroy() }
  })

  it('权限复核，媒体失败可退出重试，切换视图清理剧场', async () => {
    let allowed = true
    const { editor, root, play, destroy } = card({ allowFileAction: action => action !== 'download' && allowed })
    try {
      await vi.waitFor(() => expect(root.querySelector('.lark-doc-file-card')).toBeTruthy())
      const button = root.querySelector('.lark-doc-file-card button')
      allowed = false; button.click()
      expect(root.querySelector('dialog')).toBeNull()
      expect(play).not.toHaveBeenCalled()
      allowed = true; button.click()
      expect(root.querySelector('dialog header button:last-child').disabled).toBe(true)
      root.querySelector('dialog video').dispatchEvent(new Event('error'))
      expect(root.querySelector('dialog [role=alert]').textContent).toContain('加载失败')
      root.querySelector('dialog [aria-label="退出剧场"]').click()
      button.click()
      expect(root.querySelector('dialog video')).toBeTruthy()
      editor.view.dispatch(editor.state.tr.setNodeMarkup(0, undefined, { ...editor.state.doc.firstChild.attrs, viewType: 'Inline' }))
      expect(root.querySelector('dialog')).toBeNull()
      expect(root.querySelector('.lark-doc-file-inline-link')).toBeTruthy()
    } finally { destroy() }
  })
})

it('025 行内视频双击进入剧场，退出和销毁卸载播放器，不改文档', async () => {
  const editor = mountFileBlock({ src: 'https://cdn.example.com/a.mp4', name: '课堂.mp4', mimeType: 'video/mp4', viewType: 'Inline' })
  const root = document.createElement('div')
  root.className = 'lark-doc'; root.dataset.themePreset = 'feishu'
  document.body.append(root); root.append(editor.view.dom)
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  const before = editor.getJSON()
  try {
    const link = await vi.waitFor(() => { const node = root.querySelector('.lark-doc-file-inline-link'); expect(node).toBeTruthy(); return node })
    link.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    const dialog = root.querySelector('dialog')
    expect(dialog.querySelector('video').getAttribute('src')).toBe('https://cdn.example.com/a.mp4')
    expect(dialog.textContent).toContain('课堂.mp4')
    dialog.querySelector('[aria-label="退出剧场"]').click()
    expect(root.querySelector('dialog')).toBeNull()
    expect(document.activeElement).toBe(link)
    expect(editor.getJSON()).toEqual(before)
    link.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect(root.querySelector('dialog video')).not.toBeNull()
    editor.view.dispatch(editor.state.tr.setNodeMarkup(0, undefined, { ...editor.state.doc.firstChild.attrs, viewType: 'Preview' }))
    expect(root.querySelector('dialog')).toBeNull()
    expect(root.querySelector('.lark-doc-file-preview video')).toBeTruthy()
  } finally { play.mockRestore(); if (!editor.isDestroyed) editor.destroy(); root.remove() }
})

it('028 飞书桌面工具顺序、缩放、收起、撤销及默认工具恢复', async () => {
  const editor = mountFileBlock({ src: 'https://cdn.example.com/a.mp4', name: '课堂.mp4', mimeType: 'video/mp4', viewType: 'Preview' })
  const root = document.createElement('div')
  root.dataset.themePreset = 'feishu'; document.body.append(root); root.append(editor.view.dom)
  try {
    await vi.waitFor(() => expect(root.querySelector('video')).toBeTruthy())
    const figure = root.querySelector('.lark-doc-file')
    const bar = figure.querySelector('.lark-doc-file-block-toolbar')
    const hover = () => figure.dispatchEvent(new Event('pointerenter'))
    hover()
    const names = () => [...bar.querySelectorAll('button')].map(button => button.getAttribute('aria-label'))
    expect(names().slice(0, 9)).toEqual(['问问豆包', '缩小', '下载', '收起为行内链接', '适应宽度', '全屏', '复制链接', '引用', '评论'])
    expect(bar.querySelector('button:not([data-tooltip-none])')).toBeNull()
    const click = label => bar.querySelector('[aria-label="' + label + '"]').click()
    click('缩小')
    expect(figure.classList.contains('is-small-video')).toBe(true)
    click('放大')
    expect(figure.classList.contains('is-small-video')).toBe(false)
    click('收起为行内链接')
    expect(editor.state.doc.firstChild.attrs.viewType).toBe('Inline')
    expect(bar.querySelector('[data-name="text view"]').disabled).toBe(true)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.state.doc.firstChild.attrs.viewType).toBe('Preview')
    click('收起为行内链接')
    delete root.dataset.themePreset
    hover()
    click('预览视图')
    const player = root.querySelector('.lark-doc-video-player')
    player.requestFullscreen = vi.fn(async () => {})
    click('全屏')
    expect(player.requestFullscreen).toHaveBeenCalledOnce()
    expect(names()).toEqual(['全屏', '下载', '文本视图', '卡片视图', '预览视图', '复制链接', '删除'])
    expect(bar.querySelector('[data-tooltip-none]')).toBeNull()
  } finally { editor.destroy(); root.remove() }
})

it('025 视频章节按真实时间跳转，字幕可切换，扩展操作仅传当前节点', async () => {
  const run = vi.fn(), track = { mode: 'disabled', addCue: vi.fn() }
  vi.stubGlobal('VTTCue', class { constructor(start, end, text) { this.text = text } })
  const spy = vi.spyOn(HTMLMediaElement.prototype, 'addTextTrack').mockReturnValue(track)
  const editor = mountFileBlock({ token: 'course', mimeType: 'video/mp4', viewType: 'Preview' }, {
    getVideoActions: () => ({ 'video-comment': run }),
    resolveFileUrl: async () => ({ url: 'https://cdn.example.com/a.mp4', chapters: [{ title: '第二章', startTime: 30 }],
      subtitles: [{ startTime: 1, endTime: 3, text: '内容' }] }),
  })
  const root = document.createElement('div')
  root.dataset.themePreset = 'feishu'; document.body.append(root); root.append(editor.view.dom)
  try {
    await vi.waitFor(() => expect(root.querySelector('video')).toBeTruthy())
    const query = label => root.querySelector('[aria-label="' + label + '"]')
    query('章节').value = '30'; query('章节').dispatchEvent(new Event('change'))
    expect(root.querySelector('video').currentTime).toBe(30)
    query('字幕').click()
    expect(track.mode).toBe('showing')
    expect(track.addCue).toHaveBeenCalledOnce()
    root.querySelector('.lark-doc-file').dispatchEvent(new Event('pointerenter'))
    query('适应宽度').click()
    expect(root.querySelector('.lark-doc-file.is-small-video')).toBeTruthy()
    query('适应宽度').click()
    expect(query('适应宽度').getAttribute('aria-pressed')).toBe('true')
    query('评论').click()
    expect(run).toHaveBeenCalledWith(0, editor.state.doc.firstChild)
    expect(query('引用').disabled).toBe(true)
  } finally { editor.destroy(); spy.mockRestore(); vi.unstubAllGlobals(); root.remove() }
})

describe('fileKindOf：三种呈现形态由 mimeType 分流', () => {
  it('video/* 走播放器，大小写与空白不敏感', () => {
    for (const type of ['video/mp4', 'video/quicktime', 'VIDEO/MP4', ' video/webm ']) {
      expect(fileKindOf(type)).toBe(FILE_KIND.VIDEO)
    }
  })

  it('application/pdf 走 iframe viewer（唯一一个非视频却内嵌预览的形态）', () => {
    for (const type of ['application/pdf', 'APPLICATION/PDF']) {
      expect(fileKindOf(type)).toBe(FILE_KIND.PDF)
    }
  })

  it('其余一律卡片兜底：图片 / 压缩包 / 空值都不例外', () => {
    for (const type of ['image/png', 'application/zip', 'text/plain', '', null, undefined]) {
      expect(fileKindOf(type)).toBe(FILE_KIND.CARD)
    }
  })

  it('只有 video / pdf 需要挂预览元素', () => {
    expect(isPreviewableKind(FILE_KIND.VIDEO)).toBe(true)
    expect(isPreviewableKind(FILE_KIND.PDF)).toBe(true)
    expect(isPreviewableKind(FILE_KIND.CARD)).toBe(false)
  })
})

describe('formatFileSize：KB 起固定两位小数、无空格、1024 进制', () => {
  it('对齐 02 实测样本：recon-doc.pdf 40016 B → 39.08KB', () => {
    expect(formatFileSize(40016)).toBe('39.08KB')
  })

  it('45 MB 的视频显示 45.00MB（两位小数补齐，不写成 45MB）', () => {
    expect(formatFileSize(45 * 1024 * 1024)).toBe('45.00MB')
  })

  it('KB / MB / GB 逐级递进', () => {
    expect(formatFileSize(1024)).toBe('1.00KB')
    expect(formatFileSize(1024 * 1024)).toBe('1.00MB')
    expect(formatFileSize(DEFAULT_FILE_MAX_SIZE)).toBe('10.00GB')
  })

  it('B 档取整数（实测无样本，不造「512.00B」这种形状）', () => {
    expect(formatFileSize(512)).toBe('512B')
    expect(formatFileSize(1023)).toBe('1023B')
  })

  it('0 / 负数 / 非法值统一退成 0B，不抛错', () => {
    for (const value of [0, -1, null, undefined, NaN, 'abc']) {
      expect(formatFileSize(value)).toBe('0B')
    }
  })
})

describe('fileFooterText：文件名缺失时不留孤零零的间隔点', () => {
  it('有名字：`名字 · 大小`', () => {
    expect(fileFooterText('recon-doc.pdf', 40016)).toBe('recon-doc.pdf · 39.08KB')
  })

  it('无名字：只剩大小', () => {
    expect(fileFooterText('', 40016)).toBe('39.08KB')
    expect(fileFooterText('   ', 40016)).toBe('39.08KB')
    expect(fileFooterText(null, 0)).toBe('0B')
  })
})

describe('fileFallbackText：失败文案分两套（视频那套字不一样）', () => {
  it('视频解码失败', () => {
    expect(fileFallbackText(FILE_KIND.VIDEO)).toBe('不支持的音频/视频格式 请下载文件后用其他软件打开')
  })

  it('PDF / 卡片：损坏或加密', () => {
    const text = '文件因损坏或加密等原因无法预览，请下载到本地打开'
    expect(fileFallbackText(FILE_KIND.PDF)).toBe(text)
    expect(fileFallbackText(FILE_KIND.CARD)).toBe(text)
  })

  it('两套文案不许合并成一条', () => {
    expect(fileFallbackText(FILE_KIND.VIDEO)).not.toBe(fileFallbackText(FILE_KIND.PDF))
  })
})

describe('fileRejectMessage：带文件名、上下限同句', () => {
  it('空文件与超限同一句话（02 L4188 原文口径）', () => {
    const text = '「a.mp4」上传失败，文件大小为 0 MB 或者大于 10.00GB'
    expect(fileRejectMessage(FILE_REJECT.EMPTY, { name: 'a.mp4' })).toBe(text)
    expect(fileRejectMessage(FILE_REJECT.SIZE, { name: 'a.mp4' })).toBe(text)
  })

  it('上限跟着 maxSize 走', () => {
    expect(fileRejectMessage(FILE_REJECT.SIZE, { name: 'b.zip', maxSize: 2048 }))
      .toBe('「b.zip」上传失败，文件大小为 0 MB 或者大于 2.00KB')
  })

  it('没有文件名时不硬塞空书名号', () => {
    expect(fileRejectMessage(FILE_REJECT.SIZE, { maxSize: DEFAULT_FILE_MAX_SIZE }))
      .toBe('上传失败，文件大小为 0 MB 或者大于 10.00GB')
  })

  it('未知原因有兜底文案', () => {
    expect(fileRejectMessage('WHATEVER')).toBe('文件上传失败')
  })
})

describe('sortFileFiles：不限 MIME，只查区间 (0, maxSize]', () => {
  it('任意类型都收（斜杠 file 的 accept 是 null）', () => {
    const files = [
      makeFile('video/mp4'),
      makeFile('application/pdf'),
      makeFile('application/zip'),
      makeFile('application/x-msdownload'),
      makeFile(''),
    ]
    const { accepted, rejected } = sortFileFiles(files, { maxSize: DEFAULT_FILE_MAX_SIZE })
    expect(accepted).toHaveLength(files.length)
    expect(rejected).toHaveLength(0)
  })

  it('0 字节按空文件拒，文案带名字', () => {
    const { accepted, rejected } = sortFileFiles([makeFile('video/mp4', 0, 'empty.mp4')])
    expect(accepted).toHaveLength(0)
    expect(rejected[0].code).toBe(FILE_REJECT.EMPTY)
    expect(rejected[0].message).toContain('「empty.mp4」')
  })

  it('超过上限拒，恰好等于上限放行（上限是闭区间）', () => {
    const max = 2048
    const { accepted, rejected } = sortFileFiles(
      [makeFile('application/pdf', max, 'edge.pdf'), makeFile('application/pdf', max + 1, 'big.pdf')],
      { maxSize: max },
    )
    expect(accepted.map((f) => f.name)).toEqual(['edge.pdf'])
    expect(rejected.map((r) => r.file.name)).toEqual(['big.pdf'])
    expect(rejected[0].code).toBe(FILE_REJECT.SIZE)
  })

  it('maxSize 传 null / 0 表示不限（只挡 0 字节）', () => {
    const files = [makeFile('video/mp4', 5 * 1024 * 1024 * 1024), makeFile('video/mp4', 0)]
    for (const maxSize of [null, undefined, 0]) {
      const { accepted, rejected } = sortFileFiles(files, { maxSize })
      expect(accepted).toHaveLength(1)
      expect(rejected).toHaveLength(1)
    }
  })

  it('顺序保持原样，空值跳过，非数组不炸', () => {
    const files = [makeFile('application/zip', 2, 'b.zip'), null, makeFile('application/zip', 1, 'a.zip')]
    expect(sortFileFiles(files).accepted.map((f) => f.name)).toEqual(['b.zip', 'a.zip'])
    expect(sortFileFiles(null).accepted).toEqual([])
    expect(sortFileFiles(undefined).rejected).toEqual([])
  })
})

describe('fileBlockAttrs：上传结果 → schema 属性', () => {
  it('宿主只给 url 时，url 兼任 token（块永远有稳定键）', () => {
    const attrs = fileBlockAttrs(makeFile('video/mp4', 40016, 'a.mp4'), { url: 'https://cdn.example.com/a.mp4' })
    expect(attrs).toMatchObject({
      token: 'https://cdn.example.com/a.mp4',
      src: 'https://cdn.example.com/a.mp4',
      name: 'a.mp4',
      size: 40016,
      mimeType: 'video/mp4',
      viewType: 'Preview',
      coverUrl: null,
    })
  })

  it('attchId 优先于 token、token 优先于 url', () => {
    const byAttch = fileBlockAttrs(makeFile('application/pdf'), { attchId: 'boxcn1', token: 't2', url: 'https://x/y.pdf' })
    expect(byAttch.token).toBe('boxcn1')
    const byToken = fileBlockAttrs(makeFile('application/pdf'), { token: 't2', url: 'https://x/y.pdf' })
    expect(byToken.token).toBe('t2')
  })

  it('viewType 按形态推导：能内嵌的 Preview，其余 Card', () => {
    expect(fileBlockAttrs(makeFile('application/pdf')).viewType).toBe('Preview')
    expect(fileBlockAttrs(makeFile('application/zip')).viewType).toBe('Card')
  })

  it('宿主显式指定 viewType 时以宿主为准，非法值回落推导', () => {
    expect(fileBlockAttrs(makeFile('video/mp4'), { viewType: 'Card' }).viewType).toBe('Card')
    expect(fileBlockAttrs(makeFile('video/mp4'), { viewType: 'bogus' }).viewType).toBe('Preview')
    expect(FILE_VIEW_TYPES).toContain(fileBlockAttrs(makeFile('video/mp4')).viewType)
  })

  it('上传结果里的 mimeType / size / name 覆盖源文件（服务端可能改写）', () => {
    const attrs = fileBlockAttrs(makeFile('application/octet-stream', 1, 'raw.bin'), { mimeType: 'application/pdf', size: 2048, name: 'report.pdf' })
    expect(attrs).toMatchObject({ mimeType: 'application/pdf', size: 2048, name: 'report.pdf', viewType: 'Preview' })
  })

  it('coverUrl 只收非空字符串', () => {
    expect(fileBlockAttrs(makeFile('video/mp4'), { coverUrl: 'https://x/c.png' }).coverUrl).toBe('https://x/c.png')
    expect(fileBlockAttrs(makeFile('video/mp4'), { coverUrl: '' }).coverUrl).toBeNull()
  })
})

describe('schema：fileBlock 是原子块，blockId 可写', () => {
  const schema = getSchema(createLarkDocExtensions())

  it('节点存在且是 atom（一次 Backspace 整块删掉的前提）', () => {
    const spec = schema.nodes.fileBlock
    expect(spec).toBeTruthy()
    expect(spec.isAtom).toBe(true)
    expect(spec.spec.selectable).toBe(true)
  })

  it('data-block-type 恒为 file —— 没有 video 节点类型', () => {
    expect(schema.nodes.video).toBeUndefined()
    const json = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'fileBlock', attrs: { mimeType: 'video/mp4' } }] }).toJSON()
    expect(json.content[0].type).toBe('fileBlock')
  })

  it('setFileBlock：有 token 或 src 才落块，两个都没有直接拒', () => {
    const editor = new Editor({ extensions: createLarkDocExtensions(), content: { type: 'doc', content: [{ type: 'paragraph' }] } })
    try {
      const ok = editor.chain().setFileBlock({ token: 'boxcn1', name: 'a.mp4', size: 40016, mimeType: 'video/mp4', viewType: 'Preview' }).run()
      expect(ok).toBe(true)
      expect(editor.getJSON().content[0]).toMatchObject({
        type: 'fileBlock',
        attrs: { token: 'boxcn1', name: 'a.mp4', size: 40016, mimeType: 'video/mp4', viewType: 'Preview' },
      })
      const before = editor.getJSON().content.length
      expect(editor.chain().setFileBlock({ name: 'orphan.bin' }).run()).toBe(false)
      expect(editor.getJSON().content.length).toBe(before)
    } finally { editor.destroy() }
  })
})

describe('NodeView：一个块壳三形态', () => {
  it('video/mp4 落播放器 + footer（名字 · 大小）', async () => {
    const editor = mountFileBlock({ token: 'tk', src: 'https://cdn.example.com/a.mp4', name: 'a.mp4', size: 40016, mimeType: 'video/mp4', viewType: 'Preview' })
    try {
      await vi.dynamicImportSettled()
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      expect(figure).toBeTruthy()
      expect(figure.getAttribute('data-block-type')).toBe('file')
      const video = figure.querySelector('video.lark-doc-file-video')
      expect(video).toBeTruthy()
      expect(video.getAttribute('src')).toBe('https://cdn.example.com/a.mp4')
      expect(video.hasAttribute('controls')).toBe(true)
      expect(figure.querySelector('.lark-doc-file-name').textContent).toBe('a.mp4')
      expect(figure.querySelector('.lark-doc-file-size').textContent).toBe('39.08KB')
      expect(figure.querySelector('.lark-doc-file-download').getAttribute('href')).toBe('https://cdn.example.com/a.mp4')
      // 失败态元素不该预先出现在成功态里。
      expect(figure.querySelector('.lark-doc-file-fallback')).toBeNull()
    } finally { editor.destroy() }
  })

  it('022 画中画只响应真实进入退出事件，拒绝时不切换，文档内容不变', async () => {
    const editor = mountFileBlock({ src: 'https://cdn.example.com/a.mp4', name: '课堂.mp4', mimeType: 'video/mp4', viewType: 'Preview' })
    try {
      await vi.dynamicImportSettled()
      const shell = editor.view.dom.querySelector('.lark-doc-video-player')
      const video = shell.querySelector('video'), button = shell.querySelector('[aria-label="画中画"]')
      const original = editor.getJSON()
      video.requestPictureInPicture = vi.fn().mockRejectedValue(new Error('unavailable'))
      button.click()
      await Promise.resolve()
      expect(shell.classList.contains('is-pip')).toBe(false)
      const notice = shell.querySelector('.lark-doc-video-pip-status')
      expect(notice.textContent).toContain('正在以画中画形式播放')
      video.dispatchEvent(new Event('enterpictureinpicture'))
      expect(shell.classList.contains('is-pip')).toBe(true)
      expect(button.getAttribute('aria-label')).toBe('退出画中画')
      expect(notice.textContent).toContain('课堂.mp4')
      video.dispatchEvent(new Event('leavepictureinpicture'))
      expect(shell.classList.contains('is-pip')).toBe(false)
      expect(button.getAttribute('aria-label')).toBe('画中画')
      expect(editor.getJSON()).toEqual(original)
    } finally { editor.destroy() }
  })

  it('视频落飞书式播放器：静态键/时长徽标 + 悬浮文件名/控制条齐全，且默认 aspect-ratio 兜底', async () => {
    const editor = mountFileBlock({ src: 'https://cdn.example.com/a.mp4', name: 'a.mp4', mimeType: 'video/mp4', viewType: 'Preview' })
    try {
      await vi.dynamicImportSettled()
      const shell = editor.view.dom.querySelector('.lark-doc-video-player')
      expect(shell).toBeTruthy()
      // 中央播放键 + 右下角时长（静态态）都走 markUi，事件不进 ProseMirror。
      const centerPlay = shell.querySelector('.lark-doc-video-center-play')
      expect(centerPlay).toBeTruthy()
      expect(centerPlay.getAttribute('data-lark-doc-file-ui')).toBe('')
      expect(shell.querySelector('.lark-doc-video-duration')).toBeTruthy()
      // 悬浮文件名来自 attrs.name。
      expect(shell.querySelector('.lark-doc-video-name').textContent).toBe('a.mp4')
      // 控制条（飞书图1）：播放/时间(mm:ss/mm:ss)/倍速/清晰度/画中画/音量/全屏 + 顶部通栏进度条，下载已移到顶部功能栏。
      const controls = shell.querySelector('.lark-doc-video-controls')
      expect(controls).toBeTruthy()
      expect(controls.querySelector('.lark-doc-video-toggle')).toBeTruthy()
      expect(controls.querySelector('.lark-doc-video-time').textContent).toMatch(/^\d{2}:\d{2}\/\d{2}:\d{2}$/)
      const seek = controls.querySelector('.lark-doc-video-seek')
      expect(seek.getAttribute('role')).toBe('slider')
      // 进度条是控制栏第一子节点（绝对定位到顶部通栏），不是嵌在按钮行里的 flex 项。
      expect(controls.firstElementChild).toBe(seek)
      expect(controls.querySelector('.lark-doc-video-download')).toBeNull()
      // 控制栏按钮顺序按飞书：播放 → 时间 → 留白 → 1x → 480p → 画中画 → 音量 → 全屏。
      const order = [...controls.children].filter(node => node !== seek).map(node => node.className)
      expect(order.some(name => name.includes('lark-doc-video-toggle'))).toBe(true)
      expect(order.some(name => name.includes('lark-doc-video-fullscreen'))).toBe(true)

      // 飞书文档里的视频块**没有**框内功能栏：画面上只有底部控制条，
      // 下载/全屏/三态等动作都挂在块外那条工具条上。
      expect(shell.querySelector('.lark-doc-video-topbar')).toBeNull()
      expect(shell.querySelectorAll('[role="toolbar"]').length).toBe(0)
      // 默认 aspect-ratio 交给 CSS 兜底，JS 只在读到真实尺寸后才写内联。
      expect(shell.style.aspectRatio || '').toBe('')
    } finally { editor.destroy() }
  })

  it('视频控制延迟加载仍保留首个动作，支持悬停切换倍速与音量', async () => {
    const editor = mountFileBlock({ src: 'https://cdn.example.com/a.mp4', mimeType: 'video/mp4', viewType: 'Preview' })
    vi.useFakeTimers()
    try {
      await vi.dynamicImportSettled()
      const shell = editor.view.dom.querySelector('.lark-doc-video-player')
      const rate = shell.querySelector('[aria-label="播放速度"]')
      const quality = shell.querySelector('[aria-label="清晰度"]')
      rate.dispatchEvent(new Event('pointerenter'))
      await vi.dynamicImportSettled()
      const rateMenu = shell.querySelector('[role="menu"]')
      expect(rateMenu?.getAttribute('aria-label')).toBe('播放速度')
      rate.dispatchEvent(new Event('pointerleave'))
      rateMenu.dispatchEvent(new Event('pointerenter'))
      vi.advanceTimersByTime(300)
      expect(rateMenu.parentElement).toBe(shell)
      Array.from(rateMenu.children).find(item => item.textContent.includes('1.5x')).click()
      expect(shell.querySelector('video').playbackRate).toBe(1.5)
      expect(rate.getAttribute('aria-expanded')).toBe('false')
      rate.dispatchEvent(new Event('pointerenter'))
      quality.dispatchEvent(new Event('pointerenter'))
      expect(shell.querySelectorAll('[role="menu"]')).toHaveLength(1)
      expect(shell.querySelector('[role="menu"]').getAttribute('aria-label')).toBe('清晰度')
      quality.dispatchEvent(new Event('pointerleave'))
      vi.advanceTimersByTime(300)
      expect(shell.querySelector('[role="menu"]')).toBeNull()
      const volume = shell.querySelector('[aria-label="静音"]')
      const touch = Object.assign(new MouseEvent('click'), { pointerType: 'touch' })
      volume.dispatchEvent(touch)
      expect(shell.querySelector('[aria-label="音量"][role="slider"]')).toBeTruthy()
      expect(shell.querySelector('video').volume).toBe(1)
    } finally { editor.destroy(); vi.useRealTimers() }
  })

  it('按 token 切换实际视频源，确认加载后更新档位，失败时恢复上一个源', async () => {
    const original = 'https://cdn.example.com/original.mp4'
    const low = 'https://cdn.example.com/360.mp4'
    const medium = 'https://cdn.example.com/480.mp4'
    const editor = mountFileBlock({ token: 'video-token', mimeType: 'video/mp4', viewType: 'Preview' }, {
      resolveFileUrl: () => ({ url: original, videoSources: { '360p': low, '480p': medium } }),
    })
    try {
      await tick()
      await vi.dynamicImportSettled()
      const shell = editor.view.dom.querySelector('.lark-doc-video-player')
      const video = shell.querySelector('video')
      const quality = shell.querySelector('[aria-label="清晰度"]')
      const pick = label => {
        quality.click()
        Array.from(shell.querySelectorAll('[role="menuitemradio"]')).find(row => row.textContent.endsWith(label)).click()
      }
      video.currentTime = 3.5
      video.playbackRate = 1.5
      expect(video.src).toBe(medium)
      pick('360p')
      expect(video.src).toBe(low)
      expect(quality.textContent).toBe('480p')
      video.dispatchEvent(new Event('loadedmetadata'))
      expect(quality.textContent).toBe('480p')
      video.dispatchEvent(new Event('loadeddata'))
      expect(quality.textContent).toBe('360p')
      expect(video.currentTime).toBe(3.5)
      expect(video.paused).toBe(true)
      expect(video.playbackRate).toBe(1.5)
      pick('原画')
      expect(video.src).toBe(original)
      video.dispatchEvent(new Event('loadedmetadata'))
      video.dispatchEvent(new Event('error'))
      expect(video.src).toBe(low)
      video.dispatchEvent(new Event('loadedmetadata'))
      video.dispatchEvent(new Event('loadeddata'))
      expect(quality.textContent).toBe('360p')
      expect(video.currentTime).toBe(3.5)
      expect(editor.view.dom.querySelector('.lark-doc-file-download').href).toBe(original)
      expect(editor.getJSON().content[0].attrs.src).toBeNull()
    } finally { editor.destroy() }
  })

  it('首选 480p 解码失败后使用原画，同身份续期仍能切换并保留进度', async () => {
    let authorization = 0
    const resolveFileUrl = vi.fn(() => ({
      url: `https://cdn.example.com/original.mp4?authorization=${authorization}`,
      videoSources: { '480p': `https://cdn.example.com/480.mp4?authorization=${authorization}`, '360p': 'https://cdn.example.com/360.mp4' },
    }))
    const editor = mountFileBlock({ token: 'video-token', mimeType: 'video/mp4', viewType: 'Preview' }, {
      resolveFileUrl,
      captureFileOwner: scope => { const captured = authorization; return () => scope === 'asset' || captured === authorization },
    })
    try {
      await tick()
      await vi.dynamicImportSettled()
      const shell = editor.view.dom.querySelector('.lark-doc-video-player')
      const video = shell.querySelector('video')
      const quality = shell.querySelector('[aria-label="清晰度"]')
      video.dispatchEvent(new Event('loadedmetadata'))
      video.dispatchEvent(new Event('error'))
      expect(video.src).toContain('/original.mp4?authorization=0')
      video.dispatchEvent(new Event('loadedmetadata'))
      video.dispatchEvent(new Event('loadeddata'))
      expect(quality.textContent).toBe('原画')
      video.currentTime = 4
      video.playbackRate = 1.5
      authorization++
      quality.click()
      const low = Array.from(shell.querySelectorAll('[role="menuitemradio"]')).find(row => row.textContent.endsWith('360p'))
      low.click()
      video.dispatchEvent(new Event('loadedmetadata'))
      video.dispatchEvent(new Event('loadeddata'))
      expect(resolveFileUrl).toHaveBeenCalledTimes(1)
      expect(video.src).toBe('https://cdn.example.com/360.mp4')
      expect(video.currentTime).toBe(4)
      expect(video.playbackRate).toBe(1.5)
    } finally { editor.destroy() }
  })

  it('不提供不可用、出网受限或重复的转码档位', async () => {
    const original = 'https://cdn.example.com/original.mp4'
    const editor = mountFileBlock({ token: 'video-token', mimeType: 'video/mp4', viewType: 'Preview' }, {
      resolveFileUrl: () => ({ url: original, videoSources: { '360p': '/\\other.example.com/360.mp4', '480p': original } }),
      allowFileAction: (action, url) => action !== 'preview' || !url || url === original || url.startsWith('/'),
    })
    try {
      await tick()
      await vi.dynamicImportSettled()
      const shell = editor.view.dom.querySelector('.lark-doc-video-player')
      shell.querySelector('[aria-label="清晰度"]').click()
      const rows = Array.from(shell.querySelectorAll('[role="menuitemradio"]'))
      expect(rows.map(row => row.disabled)).toEqual([true, true, false])
      expect(rows.map(row => row.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true'])
    } finally { editor.destroy() }
  })

  it('已插入附件等待转码时跨越同身份续期，重新读取受权档位', async () => {
    let lease = 0
    let canView = true
    let finish
    const resolveFileUrl = vi.fn()
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      .mockResolvedValueOnce({ url: 'https://cdn.example.com/original.mp4', videoSources: { '480p': 'https://cdn.example.com/480.mp4' } })
    const editor = mountFileBlock({ token: 'video-token', mimeType: 'video/mp4', viewType: 'Preview' }, {
      resolveFileUrl, captureFileOwner: scope => { const captured = lease; return () => scope === 'asset' || captured === lease },
      allowFileAction: action => action !== 'preview' || canView,
    })
    try {
      await tick()
      lease++
      canView = false
      finish('https://cdn.example.com/stale.mp4')
      await tick()
      expect(resolveFileUrl).toHaveBeenCalledTimes(1)
      expect(editor.view.dom.querySelector('video')).toBeNull()
      canView = true
      await vi.waitFor(() => expect(editor.view.dom.querySelector('video')?.getAttribute('src')).toBe('https://cdn.example.com/480.mp4'))
      expect(resolveFileUrl).toHaveBeenCalledTimes(2)
    } finally { editor.destroy() }
  })

  it('下载真落盘：fetch 取字节 → a[download=文件名] 点击，仍不开新页', async () => {
    const source = readFileSync(resolve(process.cwd(), 'src/core/nodeviews/file-block.js'), 'utf8')
    expect(source).not.toMatch(/window\.open\s*\(/)
    expect(source).not.toMatch(/_blank/)

    const editor = mountFileBlock({ src: 'https://cdn.example.com/a.mp4', name: 'a.mp4', mimeType: 'video/mp4', viewType: 'Preview' })
    const win = editor.view.dom.ownerDocument.defaultView
    const fetchStub = vi.fn(async () => ({ ok: true, blob: async () => new Blob(['mp4'], { type: 'video/mp4' }) }))
    const createObjectURL = vi.fn(() => 'blob:mock-url')
    const revokeObjectURL = vi.fn()
    const created = []
    const clickSpy = vi.spyOn(win.HTMLAnchorElement.prototype, 'click').mockImplementation(function () { created.push(this) })
    win.fetch = fetchStub
    win.URL.createObjectURL = createObjectURL
    win.URL.revokeObjectURL = revokeObjectURL
    try {
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      figure.querySelector('.lark-doc-file-block-toolbar [data-name="download"]').click()
      await vi.dynamicImportSettled()
      await tick()
      expect(fetchStub).toHaveBeenCalledWith('https://cdn.example.com/a.mp4', { credentials: 'same-origin' })
      expect(createObjectURL).toHaveBeenCalledTimes(1)
      expect(created).toHaveLength(1)
      expect(created[0].getAttribute('download')).toBe('a.mp4')
      expect(created[0].getAttribute('href')).toBe('blob:mock-url')
      // 交完给浏览器就摘掉，不留隐形节点
      expect(editor.view.dom.ownerDocument.body.contains(created[0])).toBe(false)
      expect(editor.view.dom.ownerDocument.body.querySelectorAll('iframe')).toHaveLength(0)
    } finally {
      clickSpy.mockRestore()
      delete win.fetch
      delete win.URL.createObjectURL
      delete win.URL.revokeObjectURL
      editor.destroy()
    }
  })

  it('取不到字节（跨域无 CORS）时退回隐藏 iframe，不导航当前页', async () => {
    const editor = mountFileBlock({ src: 'https://cdn.example.com/a.mp4', name: 'a.mp4', mimeType: 'video/mp4', viewType: 'Preview' })
    const win = editor.view.dom.ownerDocument.defaultView
    const fetchStub = vi.fn(async () => { throw new Error('cors') })
    win.fetch = fetchStub
    try {
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      figure.querySelector('.lark-doc-file-block-toolbar [data-name="download"]').click()
      await vi.dynamicImportSettled()
      await tick()
      const frames = [...editor.view.dom.ownerDocument.body.querySelectorAll('iframe')]
      expect(frames.some(f => f.src === 'https://cdn.example.com/a.mp4' && f.style.display === 'none')).toBe(true)
      frames.forEach(f => f.remove())
    } finally {
      delete win.fetch
      editor.destroy()
    }
  })

  it('下载文件名：attrs.name 优先，缺扩展名按 mimeType 补', async () => {
    const editor = mountFileBlock({ src: 'https://cdn.example.com/download?id=9', name: '未命名', mimeType: 'video/mp4', viewType: 'Preview' })
    try {
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      // footer 的 <a download> 带完整文件名（右键/中键另存时不至于落成 "download"）
      expect(figure.querySelector('.lark-doc-file-download').getAttribute('download')).toBe('未命名.mp4')
    } finally { editor.destroy() }
  })

  it('选中块外部浮动工具条：块外浮出、顺序按飞书、三态 aria-pressed、delete 齐全', () => {
    const editor = mountFileBlock({ src: 'https://cdn.example.com/a.mp4', name: 'a.mp4', mimeType: 'video/mp4', viewType: 'Preview' })
    try {
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      expect(figure.classList.contains('has-block-toolbar')).toBe(true)
      const bar = figure.querySelector('.lark-doc-file-block-toolbar')
      expect(bar).toBeTruthy()
      expect(bar.getAttribute('role')).toBe('toolbar')
      expect(bar.getAttribute('data-lark-doc-file-ui')).toBe('')
      const names = [...bar.querySelectorAll('.lark-doc-block-tool-btn')].map(b => b.getAttribute('data-name'))
      // 分享 / 评论宿主未接面板，暂时隐藏 UI（功能仍保留在代码里）。
      expect(names).toEqual([
        'fullscreen', 'download',
        'text view', 'card view', 'preview view',
        'copyAnchorLink', 'delete',
      ])
      expect(bar.querySelector('[data-name="shareTextLink"]')).toBeNull()
      expect(bar.querySelector('[data-name="comment"]')).toBeNull()
      expect(bar.querySelectorAll('.lark-doc-block-tool-divider').length).toBe(3) // 下载组 / 三态组（贴满） / 删除前
      // 飞书 `override-full-height`：三态视图后那条贴满 40 高。
      expect(bar.querySelectorAll('.lark-doc-block-tool-divider.is-full').length).toBe(1)
      // 图标对齐飞书 universe-icon：24 viewBox（渲染 18px 由 CSS 定）。
      for (const svg of bar.querySelectorAll('.lark-doc-block-tool-btn svg')) {
        expect(svg.getAttribute('viewBox')).toBe('0 0 24 24')
      }
      // 功能留着：按钮构建与事件出口还在，只是没挂进 DOM。
      const source = readFileSync(resolve(process.cwd(), 'src/core/nodeviews/file-block.js'), 'utf8')
      expect(source).toMatch(/fireFileAction\('share'\)/)
      expect(source).toMatch(/fireFileAction\('comment'\)/)
      expect(source).toMatch(/const SHOW_SHARE = false/)
      expect(source).toMatch(/const SHOW_COMMENT = false/)
      // 三态：默认 Preview 激活（宿主传 viewType='Preview'）。
      expect(bar.querySelector('[data-name="preview view"]').getAttribute('aria-pressed')).toBe('true')
      expect(bar.querySelector('[data-name="card view"]').getAttribute('aria-pressed')).toBe('false')
      // CSS 闸门：浮在块外 8px、与飞书同尺寸（24×24 按钮 / 18px 图标 / 8px 间距 / 8px 内边距）。
      const css = readFileSync(resolve(process.cwd(), 'src/components/lark-doc/lark-doc.css'), 'utf8')
      const rule = css.match(/\.lark-doc \.lark-doc-file-block-toolbar\s*\{[^}]*\}/)
      expect(rule).not.toBeNull()
      expect(rule[0]).toMatch(/bottom:\s*calc\(100% \+ 8px\)/)
      expect(rule[0]).toMatch(/gap:\s*8px/)
      expect(rule[0]).toMatch(/height:\s*42px/)
      const btnRule = css.match(/\.lark-doc \.lark-doc-block-tool-btn\s*\{[^}]*\}/)
      expect(btnRule[0]).toMatch(/width:\s*24px/)
      expect(btnRule[0]).toMatch(/height:\s*24px/)
      expect(css).toMatch(/\.lark-doc \.lark-doc-block-tool-btn svg\s*\{[^}]*width:\s*18px/)
      expect(css).toMatch(/\.lark-doc \.lark-doc-file\.has-block-toolbar\s*\{\s*overflow:\s*visible/)
    } finally { editor.destroy() }
  })

  it('工具条「点不住」回归：跨 8px 间隙时保持可点（进入即开、离开延时关）', () => {
    const editor = mountFileBlock({ src: 'https://cdn.example.com/a.mp4', name: 'a.mp4', mimeType: 'video/mp4', viewType: 'Preview' })
    try {
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      const bar = figure.querySelector('.lark-doc-file-block-toolbar')
      const css = readFileSync(resolve(process.cwd(), 'src/components/lark-doc/lark-doc.css'), 'utf8')
      // 显隐类必须能单独把条点亮（不依赖 :hover），否则穿空隙那几帧就点不住。
      expect(css).toContain('.lark-doc .lark-doc-file.is-toolbar-open > .lark-doc-file-block-toolbar')
      expect(css).toMatch(/\.lark-doc-file\.is-toolbar-open[^{]*\{[^}]*pointer-events:\s*auto/)

      vi.useFakeTimers()
      figure.dispatchEvent(new Event('pointerenter'))
      expect(figure.classList.contains('is-toolbar-open')).toBe(true)
      // 移出到空隙：延时关，期间仍可点。
      figure.dispatchEvent(new Event('pointerleave'))
      expect(figure.classList.contains('is-toolbar-open')).toBe(true)
      // 没进条 → 到点才关。
      vi.advanceTimersByTime(179)
      expect(figure.classList.contains('is-toolbar-open')).toBe(true)
      vi.advanceTimersByTime(1)
      expect(figure.classList.contains('is-toolbar-open')).toBe(false)
      // 进了条 → 取消关闭，一直可点。
      figure.dispatchEvent(new Event('pointerenter'))
      figure.dispatchEvent(new Event('pointerleave'))
      bar.dispatchEvent(new Event('pointerenter'))
      vi.advanceTimersByTime(400)
      expect(figure.classList.contains('is-toolbar-open')).toBe(true)
      // 条上也移出后照旧延时关。
      bar.dispatchEvent(new Event('pointerleave'))
      vi.advanceTimersByTime(200)
      expect(figure.classList.contains('is-toolbar-open')).toBe(false)
    } finally { vi.useRealTimers(); editor.destroy() }
  })

  it('三态视图：Inline 落文本视图行，Card 落卡片，Preview 落播放器', () => {
    const inline = mountFileBlock({ src: 'https://cdn.example.com/a.mp4', name: 'a.mp4', size: 40016, mimeType: 'video/mp4', viewType: 'Inline' })
    try {
      const preview = inline.view.dom.querySelector('.lark-doc-file-preview')
      expect(preview.classList.contains('is-inline')).toBe(true)
      expect(preview.querySelector('.lark-doc-file-inline-link').textContent).toBe('a.mp4')
      expect(preview.querySelector('video')).toBeNull()
    } finally { inline.destroy() }

    const card = mountFileBlock({ src: 'https://cdn.example.com/a.mp4', name: 'a.mp4', mimeType: 'video/mp4', viewType: 'Card' })
    try {
      const preview = card.view.dom.querySelector('.lark-doc-file-preview')
      expect(preview.classList.contains('is-card')).toBe(true)
      expect(preview.querySelector('.lark-doc-file-card')).toBeTruthy()
    } finally { card.destroy() }
  })

  it('application/pdf 落 iframe viewer，且没有播放器', () => {
    const editor = mountFileBlock({ src: 'https://cdn.example.com/recon-doc.pdf', name: 'recon-doc.pdf', size: 40016, mimeType: 'application/pdf', viewType: 'Preview' })
    try {
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      const frame = figure.querySelector('iframe.lark-doc-file-frame')
      expect(frame).toBeTruthy()
      expect(frame.getAttribute('src')).toBe('https://cdn.example.com/recon-doc.pdf')
      expect(frame.getAttribute('title')).toBe('recon-doc.pdf')
      expect(figure.querySelector('video')).toBeNull()
    } finally { editor.destroy() }
  })

  it('application/zip 落卡片，不挂任何预览元素', () => {
    const editor = mountFileBlock({ src: 'https://cdn.example.com/a.zip', name: 'a.zip', size: 1024, mimeType: 'application/zip', viewType: 'Card' })
    try {
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      expect(figure.querySelector('.lark-doc-file-card')).toBeTruthy()
      expect(figure.querySelector('.lark-doc-file-card-name').textContent).toBe('a.zip')
      expect(figure.querySelector('video')).toBeNull()
      expect(figure.querySelector('iframe')).toBeNull()
      expect(figure.querySelector('.lark-doc-file-fallback')).toBeNull()
    } finally { editor.destroy() }
  })

  it('视频解码失败：照常落块，只把预览区换成兜底文案（块高不变）', () => {
    const editor = mountFileBlock({ src: 'https://cdn.example.com/broken.mp4', name: 'broken.mp4', size: 45 * 1024 * 1024, mimeType: 'video/mp4', viewType: 'Preview' })
    try {
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      figure.querySelector('video').dispatchEvent(new Event('error'))

      const fallback = figure.querySelector('.lark-doc-file-fallback')
      expect(fallback).toBeTruthy()
      expect(figure.querySelector('video')).toBeNull()
      expect(fallback.querySelector('.lark-doc-media-error').textContent).toBe('不支持的音频/视频格式 请下载文件后用其他软件打开')
      expect(fallback.querySelector('.lark-doc-file-fallback-meta').textContent).toBe('broken.mp4 · 45.00MB')
      // 与图片相反：失败也要留下载入口。
      expect(figure.querySelector('.lark-doc-file-download').getAttribute('href')).toBe('https://cdn.example.com/broken.mp4')
    } finally { editor.destroy() }
  })

  it('没有可预览地址：落块 + PDF 那套兜底文案，下载链接退成不可点', () => {
    const editor = mountFileBlock({ token: 'tk', name: 'recon-doc.pdf', size: 40016, mimeType: 'application/pdf', viewType: 'Preview' })
    try {
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      expect(figure.querySelector('.lark-doc-file-fallback .lark-doc-media-error').textContent)
        .toBe('文件因损坏或加密等原因无法预览，请下载到本地打开')
      const download = figure.querySelector('.lark-doc-file-download')
      expect(download.hasAttribute('href')).toBe(false)
      expect(download.getAttribute('aria-disabled')).toBe('true')
      expect(download.getAttribute('tabindex')).toBe('-1')
    } finally { editor.destroy() }
  })

  it('只存 token 时由 resolveFileUrl 换票，换到后挂播放器', async () => {
    const calls = []
    const editor = mountFileBlock(
      { token: 'boxcn-token', name: 'a.mp4', size: 40016, mimeType: 'video/mp4', viewType: 'Preview' },
      { resolveFileUrl: (token) => { calls.push(token); return 'https://cdn.example.com/signed.mp4' } },
    )
    try {
      await tick()
      expect(calls).toEqual(['boxcn-token'])
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      expect(figure.querySelector('video').getAttribute('src')).toBe('https://cdn.example.com/signed.mp4')
      expect(figure.querySelector('.lark-doc-file-download').getAttribute('href')).toBe('https://cdn.example.com/signed.mp4')
    } finally { editor.destroy() }
  })

  it.each([true, false])('token-only 换源立即退役旧地址，并在 editable=%s 时预览新文件', async (editable) => {
    const calls = []
    const editor = mountFileBlock(
      { token: 'token-a', src: null, name: 'a.mp4', mimeType: 'video/mp4', viewType: 'Preview' },
      { resolveFileUrl: (token) => { calls.push(token); return `https://cdn.example.com/${token}.mp4` } },
    )
    try {
      editor.setEditable(editable)
      await tick()
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      expect(figure.querySelector('video').getAttribute('src')).toBe('https://cdn.example.com/token-a.mp4')
      const file = editor.state.doc.firstChild
      editor.view.dispatch(editor.state.tr.setNodeMarkup(0, undefined, { ...file.attrs, token: 'token-b' }))
      const documentAfterUpdate = editor.getJSON()
      expect(editor.view.dom.querySelector('figure.lark-doc-file')).toBe(figure)
      expect(figure.querySelector('video')).toBeNull()
      expect(figure.querySelector('.lark-doc-file-download').hasAttribute('href')).toBe(false)
      await tick()
      expect(calls).toEqual(['token-a', 'token-b'])
      expect(figure.querySelector('video').getAttribute('src')).toBe('https://cdn.example.com/token-b.mp4')
      expect(figure.querySelector('.lark-doc-file-download').getAttribute('href')).toBe('https://cdn.example.com/token-b.mp4')
      expect(editor.getJSON()).toEqual(documentAfterUpdate)
      expect(editor.state.doc.firstChild.attrs.src).toBeNull()
    } finally { editor.destroy() }
  })

  it('pending token A 换成 B 后，迟到的 A 不得恢复旧预览或下载地址', async () => {
    const pending = new Map()
    const editor = mountFileBlock(
      { token: 'token-a', src: null, mimeType: 'video/mp4', viewType: 'Preview' },
      { resolveFileUrl: (token) => new Promise((resolve) => pending.set(token, resolve)) },
    )
    try {
      await tick()
      const file = editor.state.doc.firstChild
      editor.view.dispatch(editor.state.tr.setNodeMarkup(0, undefined, { ...file.attrs, token: 'token-b' }))
      await tick()
      expect([...pending.keys()]).toEqual(['token-a', 'token-b'])
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      pending.get('token-a')('https://cdn.example.com/a.mp4')
      await tick()
      expect(figure.querySelector('video')).toBeNull()
      expect(figure.querySelector('.lark-doc-file-download').hasAttribute('href')).toBe(false)
      pending.get('token-b')('https://cdn.example.com/b.mp4')
      await tick()
      expect(figure.querySelector('video').getAttribute('src')).toBe('https://cdn.example.com/b.mp4')
      expect(figure.querySelector('.lark-doc-file-download').getAttribute('href')).toBe('https://cdn.example.com/b.mp4')
    } finally { editor.destroy() }
  })

  it('pending token 换为直接地址后，旧请求失败不得损坏新文件预览', async () => {
    let rejectOld
    const editor = mountFileBlock(
      { token: 'token-a', src: null, mimeType: 'video/mp4', viewType: 'Preview' },
      { resolveFileUrl: () => new Promise((resolve, reject) => { rejectOld = reject }) },
    )
    try {
      await tick()
      const file = editor.state.doc.firstChild
      editor.view.dispatch(editor.state.tr.setNodeMarkup(0, undefined, { ...file.attrs, token: 'token-b', src: 'https://cdn.example.com/b.mp4' }))
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      const video = figure.querySelector('video')
      video.dispatchEvent(new Event('loadeddata'))
      rejectOld(new Error('retired A failed'))
      await tick()
      expect(figure.querySelector('video')).toBe(video)
      expect(video.getAttribute('src')).toBe('https://cdn.example.com/b.mp4')
      expect(figure.querySelector('.lark-doc-file-fallback')).toBeNull()
      expect(figure.querySelector('.lark-doc-file-download').getAttribute('href')).toBe('https://cdn.example.com/b.mp4')
    } finally { editor.destroy() }
  })

  it('销毁后迟到的换票结果不再挂预览或修改原下载入口', async () => {
    let resolvePending
    const editor = mountFileBlock(
      { token: 'token-a', src: null, mimeType: 'video/mp4', viewType: 'Preview' },
      { resolveFileUrl: () => new Promise((resolve) => { resolvePending = resolve }) },
    )
    try {
      await tick()
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      editor.destroy()
      const afterDestroy = figure.innerHTML
      resolvePending('https://cdn.example.com/late.mp4')
      await tick()
      expect(figure.innerHTML).toBe(afterDestroy)
      expect(figure.querySelector('video')).toBeNull()
    } finally { if (!editor.isDestroyed) editor.destroy() }
  })

  it.each(['error', 'loadeddata'])('换源后旧视频的 %s 事件不得改变新文件状态', async (eventType) => {
    const editor = mountFileBlock(
      { token: 'token-a', src: null, mimeType: 'video/mp4', viewType: 'Preview' },
      { resolveFileUrl: (token) => `https://cdn.example.com/${token}.mp4` },
    )
    try {
      await tick()
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      const oldVideo = figure.querySelector('video')
      const file = editor.state.doc.firstChild
      editor.view.dispatch(editor.state.tr.setNodeMarkup(0, undefined, { ...file.attrs, token: 'token-b' }))
      await tick()
      const currentVideo = figure.querySelector('video')
      expect(currentVideo).not.toBe(oldVideo)
      expect(currentVideo.getAttribute('src')).toBe('https://cdn.example.com/token-b.mp4')
      if (eventType === 'loadeddata') {
        currentVideo.dispatchEvent(new Event('error'))
        expect(figure.querySelector('.lark-doc-file-fallback')).toBeTruthy()
      }
      const beforeOldEvent = figure.innerHTML
      const documentBeforeOldEvent = editor.getJSON()
      oldVideo.dispatchEvent(new Event(eventType))
      expect(figure.innerHTML).toBe(beforeOldEvent)
      expect(editor.getJSON()).toEqual(documentBeforeOldEvent)
      expect(figure.querySelector('.lark-doc-file-download').getAttribute('href')).toBe('https://cdn.example.com/token-b.mp4')
    } finally { editor.destroy() }
  })

  it.each(['error', 'loadeddata'])('销毁已挂载视频后，旧 %s 事件不得修改退役 DOM', async (eventType) => {
    const editor = mountFileBlock({ src: 'https://cdn.example.com/a.mp4', mimeType: 'video/mp4', viewType: 'Preview' })
    try {
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      const video = figure.querySelector('video')
      editor.destroy()
      const afterDestroy = figure.innerHTML
      video.dispatchEvent(new Event(eventType))
      expect(figure.innerHTML).toBe(afterDestroy)
      expect(figure.querySelector('video')).toBeNull()
    } finally { if (!editor.isDestroyed) editor.destroy() }
  })

  it('相同 src 和 token 的元数据更新保留已解析播放器且不重复换票', async () => {
    const calls = []
    const editor = mountFileBlock(
      { token: 'token-a', src: null, name: 'a.mp4', mimeType: 'video/mp4', viewType: 'Preview' },
      { resolveFileUrl: (token) => { calls.push(token); return 'https://cdn.example.com/a.mp4' } },
    )
    try {
      await tick()
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      const video = figure.querySelector('video')
      const file = editor.state.doc.firstChild
      video.dispatchEvent(new Event('enterpictureinpicture'))
      editor.view.dispatch(editor.state.tr.setNodeMarkup(0, undefined, { ...file.attrs, name: 'renamed.mp4' }))
      await tick()
      expect(calls).toEqual(['token-a'])
      expect(figure.querySelector('video')).toBe(video)
      expect(figure.querySelector('.lark-doc-file-name').textContent).toBe('renamed.mp4')
      expect(figure.querySelector('.is-pip .lark-doc-video-pip-status span').textContent).toBe('renamed.mp4')
      expect(figure.querySelector('.lark-doc-video-name').textContent).toBe('renamed.mp4')
      expect(video.getAttribute('aria-label')).toBe('renamed.mp4')
      expect(figure.querySelector('.lark-doc-file-download').getAttribute('href')).toBe('https://cdn.example.com/a.mp4')
      video.dispatchEvent(new Event('loadeddata'))
      expect(figure.querySelector('video')).toBe(video)
      video.dispatchEvent(new Event('error'))
      expect(figure.querySelector('video')).toBeNull()
      expect(figure.querySelector('.lark-doc-file-fallback')).toBeTruthy()
    } finally { editor.destroy() }
  })

  it('换票失败按失败态处理，不抛错', async () => {
    const editor = mountFileBlock(
      { token: 'boxcn-token', name: 'a.pdf', size: 40016, mimeType: 'application/pdf', viewType: 'Preview' },
      { resolveFileUrl: () => { throw new Error('boom') } },
    )
    try {
      await tick()
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      expect(figure.querySelector('.lark-doc-file-fallback')).toBeTruthy()
      expect(figure.querySelector('iframe')).toBeNull()
    } finally { editor.destroy() }
  })

  it('被出网策略拦下的块（src 空 + originalSrc 有值）不再换票，直接走兜底', async () => {
    // 这是 `applyDocument` 在 offline / allowlist 下打出来的形态：src 清空、原地址留档。
    let calls = 0
    const editor = mountFileBlock(
      { token: 'boxcn-token', src: null, originalSrc: 'https://cdn.example.com/a.pdf', name: 'a.pdf', size: 40016, mimeType: 'application/pdf', viewType: 'Preview' },
      { resolveFileUrl: () => { calls += 1; return 'https://cdn.example.com/signed.pdf' } },
    )
    try {
      await tick()
      // 关键：策略刚挡掉一个远端地址，换票不能再用远端地址把它补回来。
      expect(calls).toBe(0)
      const figure = editor.view.dom.querySelector('figure.lark-doc-file')
      expect(figure.getAttribute('data-network-blocked')).toBe('true')
      expect(figure.querySelector('iframe')).toBeNull()
      expect(figure.querySelector('.lark-doc-file-fallback .lark-doc-media-error').textContent)
        .toBe('文件因损坏或加密等原因无法预览，请下载到本地打开')
      expect(figure.querySelector('.lark-doc-file-download').getAttribute('aria-disabled')).toBe('true')
    } finally { editor.destroy() }
  })

  it('applyDocument 降级后的块能进编辑器，originalSrc 落 document 且不丢文件名', async () => {
    const blocked = createNetworkPolicy({ mode: 'offline' })
      .applyDocument({ type: 'doc', content: [{ type: 'fileBlock', attrs: { src: 'https://cdn.example.com/a.mp4', name: 'a.mp4', size: 40016, mimeType: 'video/mp4', coverUrl: 'https://cdn.example.com/c.png' } }] })
    const editor = new Editor({ extensions: createLarkDocExtensions(), content: blocked })
    try {
      await tick()
      const attrs = editor.getJSON().content[0].attrs
      expect(attrs.src).toBeNull()
      expect(attrs.originalSrc).toBe('https://cdn.example.com/a.mp4')
      expect(attrs.coverUrl).toBe(BLOCKED_IMAGE_PLACEHOLDER)
      expect(attrs.name).toBe('a.mp4')
      // 重新序列化到 HTML 也要带上原地址，否则存盘再打开就查不到被拦的原图。
      expect(editor.view.dom.querySelector('figure.lark-doc-file').getAttribute('data-original-src'))
        .toBe('https://cdn.example.com/a.mp4')
    } finally { editor.destroy() }
  })
})
