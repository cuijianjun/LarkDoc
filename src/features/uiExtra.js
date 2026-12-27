/** Standalone document information panel, loaded only when requested. */
import '../styles/document-information.css'
import { registerFeature } from '../core/features/registry'
import * as documentInformation from '../ui/documentInformation'

registerFeature('ui.documentInformation', () => documentInformation)
