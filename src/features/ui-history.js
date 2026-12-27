import '../styles/versioning.css'
import { registerUiApi } from './ui-registry'
import { uiHistoryFactories } from './ui-history-factories'

export const uiApi = registerUiApi('ui.history', uiHistoryFactories)
