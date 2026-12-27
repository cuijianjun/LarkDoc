import { registerUiApi } from './ui-registry'
import { createChatCard, createPrintOptionsDialog } from '../ui/dialogs'
import { createTopBarMenus } from '../ui/topBarMenus'
import { createTopBarVersion } from '../ui/topBarVersion'
import { createTopBarTranslation } from '../ui/topBarTranslation'
import { readReferenceMoreModel, topbarMoreComputed } from '../components/lark-doc/editor/topbarMoreModel'
import { registerFeature } from '../core/features/registry'
import { runDocumentMenuAction, runReferenceDocumentMenuAction, runReferenceVisibilityToggle } from '../components/lark-doc/editor/documentMenuActions'

export const uiApi = registerUiApi('ui.topbarMenus', { createChatCard, createPrintOptionsDialog, createTopBarMenus, createTopBarVersion, createTopBarTranslation, readReferenceMoreModel, topbarMoreComputed })
registerFeature('ui.documentMenuActions', () => ({ runDocumentMenuAction, runReferenceDocumentMenuAction, runReferenceVisibilityToggle }))
