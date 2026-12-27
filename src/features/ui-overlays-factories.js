import { createCalloutTools } from '../ui/calloutTools'
import { createColorPalette } from '../ui/colorPalette'
import { createExtendedOverlays } from '../ui/extendedOverlays'
import { createDocumentOverlays } from '../ui/overlays'
import { createExportInteraction } from '../components/lark-doc/editor/exportInteraction'
import { createShareInteraction } from '../components/lark-doc/editor/shareInteraction'

export const uiOverlayFactories = { createCalloutTools, createColorPalette, createExtendedOverlays, createDocumentOverlays, createExportInteraction, createShareInteraction }
