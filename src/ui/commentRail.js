export function setDesktopCommentRailOffset(root, right, expanded = false) {
  if (!root) return
  if (right == null) {
    root.style.removeProperty('--ld-comment-rail-right')
    root.style.removeProperty('--ld-comment-rail-occupied-width')
    root.removeAttribute('data-comment-rail-dock')
    return
  }
  const width = root.ownerDocument.defaultView?.innerWidth <= 1050 ? 220 : 270
  const offset = `${right}px`
  if (root.style.getPropertyValue('--ld-comment-rail-right') !== offset) root.style.setProperty('--ld-comment-rail-right', offset)
  const occupied = expanded ? 'var(--ld-comment-rail-width)' : 'var(--ld-comment-launcher-width)'
  if (root.style.getPropertyValue('--ld-comment-rail-occupied-width') !== occupied) root.style.setProperty('--ld-comment-rail-occupied-width', occupied)
  // Keep the normal right dock when the editor is embedded far enough from that edge.
  const dock = right >= width + 24 ? 'right' : 'left'
  if (root.getAttribute('data-comment-rail-dock') !== dock) root.setAttribute('data-comment-rail-dock', dock)
}
