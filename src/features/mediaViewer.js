/** Classic Element serves the same preview used by ESM as a local feature pack. */
import { registerFeature } from '../core/features/registry'
import { createImageViewer } from '../core/nodeviews/image-viewer'

registerFeature('media.imageViewer', () => ({ createImageViewer }))
