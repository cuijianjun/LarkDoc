import { registerFeature } from '../core/features/registry'
import { createWorkspaceSearch } from '../ui/workspaceSearch'

registerFeature('ui.workspaceSearch', () => ({ createWorkspaceSearch }))
