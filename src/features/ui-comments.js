import '../styles/comment-panel.css'
import { createCommentPanel } from '../ui/panels'
import { registerUiApi } from './ui-registry'

export const uiCommentFactories = { createCommentPanel }
registerUiApi('ui.comments', uiCommentFactories)
