/** Element 选区、悬浮、表格和顶栏工厂，随包发布各面板复用的基础样式。 */
import '../styles/deferred-ui.css'
import { registerUiApi } from './ui-registry'
import { registerFeature } from '../core/features/registry'
import * as headingNumberMenu from '../ui/headingNumberMenu'
import { uiCoreFactories } from './ui-core-factories'

export const uiApi = registerUiApi('ui', uiCoreFactories)
registerFeature('ui.headingNumberMenu', () => headingNumberMenu)
