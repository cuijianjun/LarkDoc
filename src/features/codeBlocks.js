import { registerFeature } from '../core/features/registry'
import { createCodeBlockNodeView } from '../core/nodeviews/code-block'

registerFeature('nodeview.code-block', () => ({ createCodeBlockNodeView }))
