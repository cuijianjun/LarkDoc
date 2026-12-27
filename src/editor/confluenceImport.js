import { createBlockId } from '../core/documentSections'
import JSZip from 'jszip'

// Read only HTML and referenced raster files, limiting actual inflated bytes.
export async function readConfluence(bytes, document, signal) {
  const zip = await JSZip.loadAsync(bytes)
  const files = Object.values(zip.files)
  const invalid = () => new Error('Confluence 压缩包路径无效、内容缺失或超出限制')
  if (files.length > 500 || files.some(file => !file.dir && (file.unsafeOriginalName !== file.name ||
    /(^\/|\\|:|[?#%]|(^|\/)\.{1,2}\/)/.test(file.name)))) throw invalid()
  const pages = files.filter(file => !file.dir && /\.html?$/i.test(file.name))
  if (!pages.length || pages.length > 80) throw invalid()
  pages.sort((a, b) => Number(b.name === 'index.html') - Number(a.name === 'index.html'))
  let budget = 8 * 1024 * 1024
  const read = file => new Promise((resolve, reject) => {
    const stream = file.internalStream('uint8array')
    let length = 0
    const chunks = []
    stream.on('data', chunk => {
      budget -= chunk.length
      length += chunk.length
      if (budget < 0 || length > 2 * 1024 * 1024 || signal?.aborted) {
        stream.pause()
        reject(invalid())
      } else chunks.push(chunk)
    }).on('error', reject).on('end', () => {
      const result = new Uint8Array(length)
      let offset = 0
      for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length }
      resolve(result)
    }).resume()
  })
  const warnings = new Set(), anchors = new Map(), sections = []
  const warn = () => warnings.add('未解析的链接、附件或外部图片已移除，请核对原文件。')
  const toData = (data, mime) => {
    let binary = ''
    for (let i = 0; i < data.length; i += 16384) binary += String.fromCharCode(...data.subarray(i, i + 16384))
    return 'data:' + mime + ';base64,' + btoa(binary)
  }
  for (const page of pages) {
    const template = document.createElement('template')
    template.innerHTML = new TextDecoder('utf-8', { fatal: true }).decode(await read(page))
    const root = template.content.querySelector('#main-content') || template.content
    root.querySelectorAll('script,style,link,meta,svg,iframe,object,embed,form,template,video,audio,source,noscript,base').forEach(el => el.remove())
    const title = document.createElement('h2')
    title.textContent = template.content.querySelector('title')?.textContent || page.name.replace(/\.html?$/i, '')
    root.querySelectorAll('title').forEach(el => el.remove())
    if (!root.textContent.trim() && !root.querySelector('img')) { warn(); continue }
    const section = template.content.ownerDocument.createElement('div')
    section.append(title, ...Array.from(root.childNodes))
    const targets = []
    for (const el of section.querySelectorAll('*')) {
      const anchor = el === title ? '' : el.id || el.getAttribute('name')
      for (const attr of Array.from(el.attributes)) {
        if (!(el.localName === 'a' && attr.name === 'href' || el.localName === 'img' && ['src', 'alt'].includes(attr.name))) el.removeAttribute(attr.name)
      }
      if (anchor || el === title) targets.push([el, anchor])
    }
    for (const [el, anchor] of targets) {
        const key = page.name + '#' + anchor
        const block = el.closest('p,h1,h2,h3,h4,h5,h6') || el.querySelector('p,h1,h2,h3,h4,h5,h6') || title
        if (!block.dataset.blockId) block.dataset.blockId = createBlockId()
        if (!anchors.has(key)) anchors.set(key, block.dataset.blockId)
    }
    sections.push({ section, page })
  }
  for (const { section, page } of sections) {
    for (const el of section.querySelectorAll('a[href],img')) {
      const image = el.localName === 'img', attr = image ? 'src' : 'href'
      const path = el.getAttribute(attr)
      el.removeAttribute(attr)
      if (!path || /^(?:\/|\w+:)|\\/.test(path)) { warn(); continue }
      const url = new URL(path, 'https://archive.invalid/' + page.name)
      if (url.origin !== 'https://archive.invalid') { warn(); continue }
      const name = decodeURIComponent(url.pathname.slice(1))
      if (!image) {
        const id = anchors.get(name + '#' + decodeURIComponent(url.hash.slice(1)))
        if (id) el.setAttribute('href', '#share-' + id)
        else if (/^(.+\/)?attachments\/.+\.pdf$/i.test(name) && zip.file(name)) {
          const data = await read(zip.file(name))
          if (new TextDecoder().decode(data.slice(0, 5)) !== '%PDF-') throw invalid()
          const file = section.ownerDocument.createElement('figure')
          Object.assign(file.dataset, { type: 'file', name: name.split('/').pop(), size: String(data.length),
            mimeType: 'application/pdf', src: toData(data, 'application/pdf') })
          section.append(file)
          warn()
        } else warn()
        continue
      }
      const file = zip.file(name)
      const data = file && /\.(png|jpe?g)$/i.test(name) && await read(file)
      const mime = data && (data[0] === 137 && data[1] === 80 && data[2] === 78 && data[3] === 71 ? 'png'
        : data[0] === 255 && data[1] === 216 && data[2] === 255 ? 'jpeg' : '')
      if (!mime) { el.replaceWith(el.getAttribute('alt') || ''); warn(); continue }
      el.setAttribute('src', toData(data, 'image/' + mime))
    }
  }
  if (!sections.some(({ section }) => Array.from(section.childNodes).slice(1).some(node =>
    node.textContent.trim() || node.matches?.('img[src],figure[data-src]') || node.querySelector?.('img[src],figure[data-src]')))) throw invalid()
  if (pages.length > 1) warnings.add('多个页面已合并为一篇文档，请核对页面顺序和跳转位置。')
  return { html: sections.map(item => item.section.innerHTML).join(''), warnings: [...warnings] }
}
