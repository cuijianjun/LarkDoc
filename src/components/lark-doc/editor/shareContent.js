/** Inert share content shared by the editor and the cold UI without editor dependencies. */
import { safeUrl } from '../../../core/policy/url'
import { createNetworkPolicy, BLOCKED_IMAGE_PLACEHOLDER } from '../../../core/policy/network'

export const SHARE_POLICY_LABELS = Object.freeze({ readers: '可阅读的用户', editors: '可编辑的用户', managers: '可管理的用户' })

export const SHARE_POLICY_SWITCHES = Object.freeze({
  allowExternalSharing: '允许内容被分享到组织外',
  externalSharingManagersOnly: '仅“可管理权限”可以将内容分享到组织外',
  collaboratorsOrganizationOnly: '仅组织内的用户可以查看、添加、移除协作者',
  ownerSuperiorAutoApprove: '文档所有者上级申请访问时自动通过',
  ownerSuperiorCanDiscover: '文档所有者上级可搜索和访问该文档',
  referenceAccessManagersOnly: '仅可管理权限的用户可以申请',
})

export const SECURE_CONFIRM_MESSAGES = Object.freeze([
  '启用后，互联网上获得链接和密码的人都可以访问此文档，实际操作权限由链接设置中的「可阅读」或「可编辑」决定。',
  '请只将链接和密码发给需要访问的人，并通过可信渠道分别发送。文档中包含敏感信息时，请先确认分享范围。',
  '如需停止访问，可在分享设置中关闭链接分享。',
])

export const SECURE_LINK_TIP = '通过此分享链接访问文档时需要验证密码。'

export const isApprovalShareSource = source => /^access-request-[a-f0-9]{64}$/.test(source?.sourceGrantKey ?? '')

export function editableShareSource(member) {
  const active = member?.sources?.filter(source => !source.revoked) ?? []
  const approvals = active.filter(source => source.originType === 'share' && !source.sourceGap && isApprovalShareSource(source))
  if (approvals.length) return approvals.find(source => source.scopes.includes('document.write')) ?? approvals[0]
  const [source] = active
  if (active.length === 1 && source.originType === 'share' && !source.sourceGap && /^ui-share-[a-f0-9-]{36}$/.test(source.sourceGrantKey)) return source
}

function shareExcerptImageUrl(value, network) {
  // Browsers treat backslashes as URL separators; the shared policy's relative
  // path shortcut must not turn /\host into an offline/allowlisted image.
  return typeof value === 'string' && !value.includes('\\') && safeUrl(value, true) && network.allows(value) ? value : null
}

/** Inert static excerpts; only the core bookmark's single, gated image resource survives CSS cleanup. */
export function cloneShareExcerpt(source, network = createNetworkPolicy()) {
  const inert = source.ownerDocument.implementation.createHTMLDocument('')
  const clone = inert.importNode(source, true)
  const removed = 'script,style,link,meta,base,iframe,object,embed,video,audio,source,track,button,input,select,textarea,form,svg,math,template,noscript,canvas,[data-lark-doc-ui],[data-lark-doc-image-ui],[data-lark-doc-link-ui],[data-lark-doc-embed-ui],.column-resize-handle,.lark-doc-link-preview-resize'
  if (clone.matches(removed)) { const label = inert.createElement('div'); label.textContent = source.textContent; return label }
  clone.setAttribute('inert', '')
  clone.setAttribute('draggable', 'false')
  clone.querySelectorAll(removed).forEach(element => element.remove())
  for (const element of [clone, ...clone.querySelectorAll('*')]) {
    const bookmarkMedia = element.classList.contains('lark-doc-bookmark-cover') || element.classList.contains('lark-doc-bookmark-icon')
    // CSSOM supplies the canonical property, but escaped tokens and composite
    // images still fail closed. Rebuild one url() instead of retaining a style.
    const background = bookmarkMedia && element.style.getPropertyValue('background-image')
    const match = background && /^url\(\s*(?:"([^"\\]*)"|'([^'\\]*)'|([^\s"'()\\]+))\s*\)$/i.exec(background)
    const imageUrl = match && shareExcerptImageUrl(match[1] ?? match[2] ?? match[3], network)
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase()
      if (/^on/.test(name) || ['id', 'data-block-id', 'data-record-id', 'contenteditable', 'tabindex', 'href', 'xlink:href', 'srcset', 'srcdoc', 'poster', 'background', 'action', 'formaction', 'autofocus'].includes(name) || (name === 'src' && element.tagName !== 'IMG')) element.removeAttribute(attribute.name)
    }
    for (const property of Array.from(element.style || [])) {
      if (/url\s*\(|image-set\s*\(|expression|@import|\\/i.test(element.style.getPropertyValue(property)) || /^(?:background-image|border-image|list-style-image|mask|filter|clip-path|cursor|content)/.test(property)) element.style.removeProperty(property)
    }
    if (imageUrl) element.style.setProperty('background-image', `url("${imageUrl.replace(/"/g, '%22')}")`)
    if (element.tagName === 'IMG') {
      const src = element.getAttribute('src')
      if (!shareExcerptImageUrl(src, network)) element.setAttribute('src', BLOCKED_IMAGE_PLACEHOLDER)
    }
  }
  return clone
}

