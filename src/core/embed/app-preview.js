/** 外部应用只做链接预览与跳转；旧 sheet/bitable/cardEmbed 节点继续兼容读取。 */
import { BOARD_DIAGRAM_ITEMS } from './board-diagram'
import { ENTERPRISE_MENU_ITEMS } from './enterprise'

export const APP_PREVIEW_ITEMS = [
  { id: 'sheet', label: '电子表格' },
  { id: 'bitable', label: '多维表格' },
  { id: 'whiteboard', label: '画板' },
  ...BOARD_DIAGRAM_ITEMS.map(({ id, label }) => ({ id, label })),
  ...ENTERPRISE_MENU_ITEMS.filter(item => item.menuId !== 'agenda').map(item => ({ id: item.menuId, label: item.label })),
]

const byId = new Map(APP_PREVIEW_ITEMS.map(item => [item.id, item]))
export function appPreviewOf(id) { return byId.get(id) || null }

/** Only direct, supported Feishu/Lark references opt in to the application hover preview. */
export function appPreviewKindForLink(href) {
  try {
    const url = new URL(href)
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !/(^|\.)(feishu\.cn|larksuite\.com)$/.test(url.hostname)) return null
    const type = /^\/(sheets|base)\/[\da-z]+\/?$/i.exec(url.pathname)?.[1]
    return type === 'sheets' ? 'sheet' : type === 'base' ? 'bitable' : null
  } catch (_) { return null }
}

const previewText = value => typeof value === 'string' ? value.slice(0, 300).trim() : ''

/** Normalizes only bounded text from the authorized host. No markup or remote images. */
export function readAppLinkPreview(value) {
  if (value?.status === 'denied') return { status: 'denied' }
  if (value?.status !== 'ready') return { status: 'unavailable' }
  const updatedAt = typeof value.updatedAt === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value.updatedAt) && Number.isFinite(Date.parse(value.updatedAt)) ? value.updatedAt : null
  if (value.kind === 'board' && Array.isArray(value.columns)) {
    const columns = value.columns.slice(0, 8).filter(column => previewText(column?.title) && Array.isArray(column.cards)).map(column => ({
      title: previewText(column.title), cards: column.cards.slice(0, 12).map(previewText).filter(Boolean),
    }))
    if (columns.length) return { status: 'ready', kind: 'board', columns, updatedAt }
  }
  if (value.kind === 'table' && Array.isArray(value.headers) && Array.isArray(value.rows)) {
    const headers = value.headers.slice(0, 12).map(previewText)
    const rows = value.rows.slice(0, 24).filter(Array.isArray).map(row => headers.map((_, index) => {
      const cell = row[index]
      return typeof cell === 'boolean' ? (cell ? '✓' : '—') : Number.isFinite(cell) ? String(cell) : previewText(cell)
    }))
    if (headers.some(Boolean)) return { status: 'ready', kind: 'table', headers, rows, updatedAt }
  }
  return { status: 'unavailable' }
}
