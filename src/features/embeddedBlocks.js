import { registerFeature } from '../core/features/registry'
import { createBookmarkNodeView } from '../core/nodeviews/bookmark'
import { createCardEmbedNodeView } from '../core/nodeviews/card-embed'
import { createIsvNodeView } from '../core/nodeviews/isv'
import { createLinkEmbedNodeView } from '../core/nodeviews/link-embed'
import { createWebEmbedNodeView } from '../core/nodeviews/web-embed'

registerFeature('nodeview.bookmark', () => ({ createBookmarkNodeView }))
registerFeature('nodeview.card-embed', () => ({ createCardEmbedNodeView }))
registerFeature('nodeview.isv', () => ({ createIsvNodeView }))
registerFeature('nodeview.link-embed', () => ({ createLinkEmbedNodeView }))
registerFeature('nodeview.web-embed', () => ({ createWebEmbedNodeView }))
