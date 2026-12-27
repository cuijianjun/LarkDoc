// An absent field is an older snapshot without cover evidence. A JSON null is a known empty cover.
export function validDocumentCover(value) {
  if (value === null) return true
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => ['preset', 'offset', 'assetId'].includes(key)) &&
    Number.isFinite(value.offset) && value.offset >= 0 && value.offset <= 100 &&
    (value.assetId === undefined ? [null, 'preview-dunes', 'preview-lake'].includes(value.preset) :
      value.preset === null && typeof value.assetId === 'string' &&
      /^asset-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?![\s\S])/.test(value.assetId)))
}

export function sameDocumentCover(left, right) {
  if (!left || !right) return left === right
  return left.preset === right.preset && left.offset === right.offset && left.assetId === right.assetId
}
