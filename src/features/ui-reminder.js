import { registerUiApi } from './ui-registry'
import { createReminder } from '../ui/reminder'
import { createReminderModel } from '../components/lark-doc/editor/reminderModel'

export const uiApi = registerUiApi('ui.reminder', { createReminder, createReminderModel })
