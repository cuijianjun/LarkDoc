import JSZip from 'jszip'
import { safeFileName, withExtension } from './fileName.js'
import { safeUrl } from '../../core/policy/url'
import { safeAttachmentId } from '../../core/documentValidation'
import { createNetworkPolicy } from '../../core/policy/network'
import { safeFileUrl } from '../../core/media/file-block'
import { cropImageBlob, normalizeImageCrop } from '../../core/media/image-crop'

/** 打包成功前不落盘。分段读取限制浏览器内存占用，权限或正文变化时取消。 */
export async function buildMarkdownZip(doc, settings, serializeMarkdown) {
  const maxBytes = 128 * 1024 * 1024
  const network = createNetworkPolicy(settings.network)
  const assertCurrent = () => {
    settings.signal?.throwIfAborted()
    if (settings.shouldDownload && !settings.shouldDownload()) throw new Error('导出条件已改变，请重新导出')
  }
  assertCurrent()
  const zip = new JSZip()
  const cached = new Map()
  let total = 0
  async function addMedia(node) {
    const image = node.type === 'image'
    const { src, originalSrc, crop, mimeType, name, alt, title, attchId, token } = node.attrs || {}
    const id = image ? attchId : token
    const byId = safeAttachmentId(id) && typeof settings.assets?.getContent === 'function'
    // 禁止恢复被出网策略屏蔽的原始地址，也不以公开 URL 兜底权限拒绝。
    if (originalSrc && (!src || !network.allows(originalSrc))) throw new Error('有资源受出网策略限制，无法导出全部内容')
    const key = JSON.stringify([byId ? id : src, byId, image, crop, name || ''])
    if (cached.has(key)) return cached.get(key)
    assertCurrent()
    const chunks = []
    const take = chunk => {
      assertCurrent()
      total += chunk.byteLength
      if (total > maxBytes) throw new Error('图片与附件合计超过 128 MB，无法生成 ZIP')
      chunks.push(chunk)
    }
    let type
    if (byId) {
      const result = await settings.assets.getContent({ assetId: id, onChunk: take, signal: settings.signal })
      if (result?.status !== 'completed') throw new Error('无法读取附件，未生成 ZIP')
      type = result.mimeType
    } else {
      const valid = image ? safeUrl(src, true) : safeFileUrl(src)
      if (!valid || src.startsWith('#') || src.includes('\\') || !network.allows(src)) throw new Error('有资源无法读取，未生成 ZIP')
      const response = await fetch(src, { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: settings.signal })
      if (!response.ok || !response.body?.getReader) throw new Error('有资源无法读取，未生成 ZIP')
      type = response.headers.get('Content-Type')?.split(';')[0]
      const reader = response.body.getReader()
      try {
        for (;;) {
          const part = await reader.read()
          if (part.done) break
          take(part.value)
        }
      } catch (error) { await reader.cancel().catch(() => {}); throw error }
      finally { reader.releaseLock() }
    }
    assertCurrent()
    type ||= mimeType
    if (!chunks.length || (image && !/^image\/(?:png|jpeg|gif|webp|avif|bmp)$/i.test(type || ''))) throw new Error('有资源为空或图片格式不受支持，未生成 ZIP')
    let blob = new Blob(chunks, { type })
    if (crop) {
      const normalized = normalizeImageCrop(crop)
      if (!normalized) throw new Error('有图片裁剪范围无效，未生成 ZIP')
      blob = await cropImageBlob(blob, normalized)
    }
    assertCurrent()
    const ext = /^(?:image|video|audio)\/([a-z0-9]{1,8})$/i.exec(blob.type)?.[1]?.replace('jpeg', 'jpg') || (blob.type === 'application/pdf' ? 'pdf' : 'bin')
    const label = String(name || alt || title || (image ? '图片' : '附件'))
    const file = safeFileName(label.replace(/\p{Cc}/gu, ' ')).replace(/[\uD800-\uDFFF]/gu, '�').replace(/[. ]+$/, '')
    const hasExtension = image ? file.toLowerCase().endsWith(`.${ext}`) : /\.[a-z0-9]{1,8}$/i.test(file)
    const entry = `assets/${cached.size + 1}-${file}${hasExtension ? '' : `.${ext}`}`
    zip.file(entry, blob)
    const url = `./assets/${encodeURIComponent(entry.slice('assets/'.length)).replace(/[()]/g, value => value === '(' ? '%28' : '%29')}`
    cached.set(key, url)
    return url
  }
  async function project(node) {
    if (node.type === 'image') return { ...node, attrs: { ...node.attrs, src: await addMedia(node), crop: null } }
    if (node.type === 'fileBlock') {
      const href = await addMedia(node)
      return { type: 'paragraph', content: [{ type: 'text', text: node.attrs?.name || '附件', marks: [{ type: 'link', attrs: { href } }] }] }
    }
    if (!Array.isArray(node.content)) return node
    const content = []
    for (const child of node.content) content.push(await project(child))
    return { ...node, content }
  }
  const archiveDoc = await project(doc)
  const markdown = await serializeMarkdown(archiveDoc)
  zip.file(withExtension(settings.fileName, 'md'), markdown)
  const blob = await zip.generateAsync({ type: 'blob' })
  assertCurrent()
  const fileName = withExtension(settings.fileName, 'zip')
  return { fileName, markdown, scope: 'all', blob }
}
