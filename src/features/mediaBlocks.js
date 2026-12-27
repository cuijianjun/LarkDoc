import { registerFeature } from '../core/features/registry'
import { createImageNodeView } from '../core/nodeviews/image'
import { createFileBlockNodeView } from '../core/nodeviews/file-block'

registerFeature('nodeview.image', () => ({ createImageNodeView }))
registerFeature('nodeview.file-block', () => ({ createFileBlockNodeView }))
