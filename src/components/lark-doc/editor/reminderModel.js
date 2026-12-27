import { REMINDER_OFFSETS, REMINDER_OFFSET_LABELS, reminderTone } from '../../../core/blocks/reminder'

/** 时间粒度 30 分钟（02 §19.4 ④-quinquies 实测：面板 166×246 = 8 项视口，行 32 高）。 */
const REMINDER_TIME_STEP = 30

/** 6×7 = 42 格（02 §19.4 ④-ter：DOM 里同时预渲染约 7 个月，一个月只有 42 格）。 */
const CALENDAR_CELLS = 42

function pad2(value) {
  return value < 10 ? `0${value}` : String(value)
}

/** 本地日历键 `YYYY-M-D`：跨时区比较「同一天」必须按本地日历算，不能比 UTC 串。 */
function dayKeyOf(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function createReminderModel(toDate) {
  const computed = {
    reminderSelectedDay() {
      const date = toDate(this.reminderAt)
      return date ? dayKeyOf(date) : ''
    },
    reminderSelectedTime() {
      const date = toDate(this.reminderAt)
      return date ? `${pad2(date.getHours())}:${pad2(date.getMinutes())}` : ''
    },
    reminderViewTitle() {
      if (this.reminderCalendarMode === 'year') {
        const start = Math.floor(this.reminderView.year / 20) * 20
        return `${start} - ${start + 19}`
      }
      return `${this.reminderView.year}年 ${this.reminderView.month + 1}月`
    },
    reminderUser() { return this.session?.user?.name || this.user?.name || '我' },
    reminderTone() { return reminderTone({ remindAt: this.reminderAt, hasTime: this.reminderHasTime }) },
    reminderOffsetOptions() { return REMINDER_OFFSETS.map(value => ({ value, label: REMINDER_OFFSET_LABELS[value] })) },
    reminderPeriodCells() {
      const year = this.reminderCalendarMode === 'year'
      const start = year ? Math.floor(this.reminderView.year / 20) * 20 : 0
      const selected = toDate(this.reminderAt)
      return Array.from({ length: year ? 20 : 12 }, (_, index) => {
        const value = start + index
        return { value, label: year ? String(value) : `${value + 1}月`, selected: !!selected && (year ? selected.getFullYear() === value : selected.getFullYear() === this.reminderView.year && selected.getMonth() === value) }
      })
    },
    /**
     * 42 个日历格。`outside`（前后月补白）在飞书里**点了连校验都不跑**（02 §19.4 ④-ter ②），
     * 模板直接 `disabled` —— 同样的「点了没反应」，但不会让人以为程序卡住。
     */
    reminderCells() {
      const year = this.reminderView.year
      const month = this.reminderView.month
      const lead = new Date(year, month, 1).getDay()
      const first = new Date(year, month, 1 - lead)
      const todayKey = dayKeyOf(new Date())
      const selectedKey = this.reminderSelectedDay
      const cells = []
      for (let index = 0; index < CALENDAR_CELLS; index += 1) {
        const date = new Date(first.getFullYear(), first.getMonth(), first.getDate() + index)
        const key = dayKeyOf(date)
        cells.push({
          key,
          day: date.getDate(),
          year: date.getFullYear(),
          month: date.getMonth(),
          outside: date.getMonth() !== month,
          today: key === todayKey,
          selected: key === selectedKey,
        })
      }
      return cells
    },
    /** 48 个半点档位（00:00 … 23:30）。 */
    reminderTimeOptions() {
      const total = (24 * 60) / REMINDER_TIME_STEP
      const options = []
      for (let index = 0; index < total; index += 1) {
        const minutes = index * REMINDER_TIME_STEP
        options.push(`${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`)
      }
      return options
    },
    /** 通知提前量独立于旧 repeat 属性；旧值继续往返，不误用作提前量。 */
    reminderRepeatText() {
      return REMINDER_OFFSET_LABELS[this.reminderNotifyOffset] || REMINDER_OFFSET_LABELS[0]
    },
  }
  const methods = {
    shiftReminderMonth(step) {
      if (!this.reminderEditable()) return
      const view = this.reminderView
      const years = this.reminderCalendarMode === 'year' ? 20 : 1
      const date = this.reminderCalendarMode === 'date' ? new Date(view.year, view.month + step, 1) : new Date(view.year + step * years, view.month, 1)
      this.reminderView = { year: date.getFullYear(), month: date.getMonth() }
    },
    setReminderCalendarMode(mode) {
      if (!this.reminderEditable() || !this.reminderOpen || !['date', 'month', 'year'].includes(mode)) return
      this.reminderCalendarMode = mode
      this.reminderTimesOpen = false
      this.reminderOffsetsOpen = false
    },
    chooseReminderPeriod(value) {
      if (!this.reminderEditable() || !this.reminderOpen || !Number.isInteger(value)) return
      if (this.reminderCalendarMode === 'year' && value >= 1 && value <= 9999) this.reminderView = { ...this.reminderView, year: value }
      else if (this.reminderCalendarMode === 'month' && value >= 0 && value < 12) this.reminderView = { ...this.reminderView, month: value }
      else return
      this.reminderCalendarMode = 'date'
    },
    setReminderHasTime(value) { this.reminderTimesOpen = false; this.reminderTimeDraft = null; this.applyReminder({ hasTime: !!value }) },
    setReminderNotify(value) { this.reminderOffsetsOpen = false; this.applyReminder({ notify: !!value }) },
    chooseReminderOffset(value) {
      if (!this.reminderNotify || !REMINDER_OFFSETS.includes(value)) return
      this.reminderOffsetsOpen = false
      this.applyReminder({ notifyOffset: value })
    },
    toggleReminderOffsets() {
      if (!this.reminderEditable() || !this.reminderOpen || !this.reminderNotify) return
      this.reminderTimesOpen = false
      this.reminderOffsetsOpen = !this.reminderOffsetsOpen
      this.$nextTick(() => { this.positionReminderTimes(); this.scrollReminderTimeIntoView() })
    },
    /** 选日：时间沿用当前 chip 的时分（飞书的日历只换日期，不动时刻）。 */
    chooseReminderDay(cell) {
      if (!cell || cell.outside) return
      if (![cell.year, cell.month, cell.day].every(Number.isInteger) || cell.year < 100 || cell.year > 9999 || cell.month < 0 || cell.month > 11 || cell.day < 1 || cell.day > 31) return
      const base = toDate(this.reminderAt) || new Date()
      const picked = new Date(cell.year, cell.month, cell.day, base.getHours(), base.getMinutes(), 0, 0)
      if (picked.getMonth() !== cell.month || picked.getDate() !== cell.day) return
      this.applyReminder({ remindAt: picked.toISOString() })
    },
    /** 选时：日期沿用当前选中的那天。 */
    chooseReminderTime(value) {
      if (!/^\d{1,2}:\d{1,2}$/.test(String(value))) return false
      const parts = String(value || '').split(':')
      const hours = Number(parts[0])
      const minutes = Number(parts[1])
      if (!this.reminderEditable() || !this.reminderOpen || !this.reminderHasTime || !Number.isInteger(hours) || hours < 0 || hours > 23 || !Number.isInteger(minutes) || minutes < 0 || minutes > 59) return false
      const base = toDate(this.reminderAt) || new Date()
      const picked = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hours, minutes, 0, 0)
      this.reminderTimesOpen = false
      this.reminderTimeDraft = null
      this.applyReminder({ remindAt: picked.toISOString() })
      return true
    },
    editReminderTime(value) {
      if (!this.reminderEditable() || !this.reminderOpen || !this.reminderHasTime) return
      this.reminderTimeDraft = String(value).slice(0, 16)
      this.reminderOffsetsOpen = false
      this.reminderTimesOpen = true
      this.refreshReminder?.()
      this.$nextTick(() => this.positionReminderTimes())
    },
    commitReminderTime(value) {
      if (this.chooseReminderTime(value)) return true
      this.reminderTimeDraft = null
      this.refreshReminder?.()
      return false
    },
    blurReminderTime() { this.reminderTimesOpen = false; this.refreshReminder?.() },
    toggleReminderTimes() {
      if (!this.reminderEditable() || !this.reminderOpen || !this.reminderHasTime) return
      this.reminderOffsetsOpen = false
      this.reminderTimesOpen = !this.reminderTimesOpen
      if (!this.reminderTimesOpen) return
      this.$nextTick(() => {
        this.positionReminderTimes()
        this.scrollReminderTimeIntoView()
      })
    },
    /** 下拉打开时把选中档滚进视口（48 档、视口只有 8 项，不滚就会落在看不见的位置）。 */
    scrollReminderTimeIntoView() {
      const root = this.$refs.root
      if (!root) return
      const list = root.querySelector('.lark-doc-reminder-times')
      const active = root.querySelector('.lark-doc-reminder-time-row.is-selected')
      if (!list || !active) return
      const offset = active.offsetTop - list.clientHeight / 2 + active.offsetHeight / 2
      list.scrollTop = Math.max(0, offset)
    },
  }
  return { computed, methods }
}
