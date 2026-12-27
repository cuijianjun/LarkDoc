/**
 * 评论表情目录（188 项离线 PNG 雪碧图）按需加载。
 *
 * 目录近 1MB，按需加载，失败后允许重试。
 */
let promise = null

async function prepareSprite(catalog) {
  const prefix = 'data:image/png;base64,'
  if (!catalog.sprite?.startsWith(prefix) || typeof URL.createObjectURL !== 'function' ||
      typeof Image === 'undefined' || typeof Image.prototype.decode !== 'function') return catalog
  const raw = atob(catalog.sprite.slice(prefix.length))
  const bytes = new Uint8Array(raw.length)
  for (let index = 0; index < raw.length; index++) bytes[index] = raw.charCodeAt(index)
  // Every icon shares one short CSS URL. Keep the original for hosts whose CSP only permits data images.
  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return { ...catalog, sprite: url }
  } catch (_) {
    URL.revokeObjectURL(url)
    return catalog
  }
}

export const loadReactionCatalog = () => promise || (promise = import('./reaction-catalog.json')
  .then(module => typeof module.default === 'function' ? module.default() : module.default || module)
  .then(prepareSprite)
  .catch((error) => { promise = null; throw error }))
