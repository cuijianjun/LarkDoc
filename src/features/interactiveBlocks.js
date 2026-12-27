import { registerFeature } from '../core/features/registry'
import { createBitableNodeView } from '../core/nodeviews/bitable'
import { createCalendarEventNodeView } from '../core/nodeviews/calendar-event'
import { createPollNodeView } from '../core/nodeviews/poll'
import { createSheetNodeView } from '../core/nodeviews/sheet'

registerFeature('nodeview.bitable', () => ({ createBitableNodeView }))
registerFeature('nodeview.calendar-event', () => ({ createCalendarEventNodeView }))
registerFeature('nodeview.poll', () => ({ createPollNodeView }))
registerFeature('nodeview.sheet', () => ({ createSheetNodeView }))
