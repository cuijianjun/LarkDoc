import { lockPageScroll } from './dom'
import { iconNode } from './icon'

const VIEWS = [
  ['information', '信息与数据', 'align-left'], ['visits', '访问记录', 'reading'],
  ['operations', '操作记录', 'menu-versions'], ['privacy', '隐私设置', 'menu-permission'],
]
const CATEGORIES = [['all', '全部'], ['share', '分享授权'], ['duplicate', '创建副本'], ['download', '下载'], ['settings', '权限设置变更']]
const HELP = 'https://www.feishu.cn/hc/zh-CN/articles/849872303611'
const unknown = value => value == null || value === '' ? '未知' : String(value)
const date = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('zh-CN') : '未知'
const relativeTime = new Intl.RelativeTimeFormat('zh-CN', { numeric: 'auto' })
function relative(value, calendar = false) {
  if (date(value) === '未知') return '未知'
  const time = new Date(value), now = new Date()
  if (calendar && time.toDateString() === now.toDateString()) return '今天'
  const minutes = Math.floor((now - time) / 60_000)
  if (minutes < 0 || minutes >= 1440 || calendar) return time.toLocaleDateString('zh-CN')
  if (minutes === 0) return '刚刚'
  return minutes < 60 ? relativeTime.format(-minutes, 'minute') : relativeTime.format(-Math.floor(minutes / 60), 'hour')
}

export function createDocumentInformationPanel({ host, read, privacyPort, statistics, current = () => true, onClose, initialView = 'information', returnFocus } = {}) {
  if (!host || !current()) return null
  const owner = host.ownerDocument
  const active = () => host.getRootNode().activeElement
  const previousFocus = returnFocus || active()
  let destroyed = false, request = 0, view = initialView, category = 'all', privacyBusy = false
  function node(tag, className, text) {
    const result = owner.createElement(tag)
    if (className) result.className = className
    if (text !== undefined) result.textContent = text
    return result
  }
  function button(label, action, className) {
    const result = node('button', className, label)
    result.type = 'button'
    result.addEventListener('click', () => { if (guard()) action() })
    return result
  }
  const root = node('section', 'lark-doc-document-information')
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.tabIndex = -1
  root.setAttribute('aria-label', initialView === 'page-settings' ? '页面设置' : '文档信息')
  const mask = button('', destroy, 'lark-doc-document-information-mask')
  mask.tabIndex = -1; mask.setAttribute('aria-hidden', 'true')
  const sheet = node('div', 'lark-doc-document-information-sheet')
  const head = node('header', 'lark-doc-document-information-head')
  const title = node('h2', '', root.getAttribute('aria-label'))
  const close = button('', destroy, 'lark-doc-document-information-close')
  close.setAttribute('aria-label', '关闭'); close.appendChild(iconNode('close', 20))
  head.append(title, close)
  const layout = node('div', 'lark-doc-document-information-layout')
  const navigation = node('nav', 'lark-doc-document-information-nav')
  navigation.setAttribute('aria-label', '文档信息页面'); navigation.hidden = initialView === 'page-settings'
  const pages = VIEWS.map(([id, label, icon]) => {
    const item = button('', () => show(id))
    item.append(iconNode(icon, 18), node('span', '', label))
    item.dataset.informationView = id
    navigation.appendChild(item)
    return item
  })
  const content = node('div', 'lark-doc-document-information-content')
  const tabs = node('div', 'lark-doc-document-information-tabs')
  tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', '操作记录类别')
  const body = node('div', 'lark-doc-document-information-body'); body.tabIndex = 0
  const categoryButtons = CATEGORIES.map(([id, label]) => {
    const item = button(label, () => show('operations', id))
    item.setAttribute('role', 'tab'); item.dataset.informationCategory = id
    tabs.appendChild(item)
    return item
  })
  tabs.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return
    const index = categoryButtons.indexOf(event.target)
    if (index < 0) return
    const size = categoryButtons.length
    const next = { ArrowLeft: (index + size - 1) % size, ArrowRight: (index + 1) % size, Home: 0, End: size - 1 }[event.key]
    if (typeof next !== 'number') return
    event.preventDefault(); categoryButtons[next].click(); categoryButtons[next].focus()
  })
  const footer = node('footer', 'lark-doc-document-information-footer')
  content.append(tabs, body, footer); layout.append(navigation, content)
  sheet.append(head, layout); root.append(mask, sheet); host.appendChild(root)
  const scrollLocks = [...new Set([owner.body, host.closest('.lark-doc')?.querySelector('.lark-doc-main')].filter(Boolean))].map(lockPageScroll)
  mask.style.touchAction = 'none'
  mask.addEventListener('touchmove', event => event.preventDefault(), { passive: false })
  root.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); destroy(); return }
    if (['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', ' '].includes(event.key) && (event.target === root || event.target === mask)) { event.preventDefault(); return }
    if (event.key !== 'Tab') return
    const choices = [...sheet.querySelectorAll('button:not(:disabled),a[href],[tabindex="0"]')]
      .filter(item => !item.closest('[hidden]') && item.tabIndex >= 0)
    const index = choices.indexOf(active())
    if (choices.length && (event.shiftKey ? index <= 0 : index === choices.length - 1)) {
      event.preventDefault(); choices[event.shiftKey ? choices.length - 1 : 0].focus()
    }
  })
  function guard() { if (destroyed) return false; if (!current()) { destroy(); return false } return true }
  function notice(text, error = false, className = '') {
    const result = node('p', 'lark-doc-document-information-notice ' + className, text)
    result.setAttribute('role', error ? 'alert' : 'status'); body.appendChild(result)
  }
  function helpLabel() {
    const link = document.createElement('a')
    link.textContent = '了解详情'
    link.href = HELP; link.target = '_blank'; link.rel = 'noopener noreferrer'
    return link
  }
  function avatar(person) {
    const value = Array.from(person).slice(-2).join('')
    const result = node('span', 'lark-doc-document-information-avatar', value)
    result.setAttribute('aria-hidden', 'true')
    return result
  }
  function cardSection(label, rows, type = '', deltas = []) {
    const section = node('section', 'lark-doc-document-information-section')
    const heading = node('h3', '', label)
    const grid = node('dl', 'lark-doc-document-information-grid ' + type)
    rows.forEach(([name, value, kind], index) => {
      const card = node('div', 'lark-doc-document-information-card')
      const data = node('dd')
      if (kind === 'person' && value) data.appendChild(avatar(String(value)))
      const text = node(kind === 'time' ? 'time' : 'span', '', kind === 'time' ? relative(value) : unknown(value))
      if (kind === 'time' && date(value) !== '未知') { text.dateTime = value; text.title = date(value) }
      data.appendChild(text)
      card.append(node('dt', '', name), data)
      if (/^[1-9]\d*$/.test(deltas[index])) {
        data.appendChild(node('small', 'lark-doc-document-information-delta', '↑ 今日新增 ' + deltas[index]))
      }
      grid.appendChild(card)
    })
    section.append(heading, grid); body.appendChild(section)
  }
  function renderInformation(value) {
    cardSection('概览', [['所有者', value?.ownerName || value?.ownerId, 'person'], ['创建者', value?.creatorName || value?.creatorId, 'person'],
      ['创建时间', value?.createdAt, 'time'], ['最近修改', value?.updatedAt, 'time']])
    cardSection('文档统计', [['总字数', statistics?.words], ['总字符数', statistics?.characters],
      ['正文 JSON 大小', Number.isFinite(statistics?.bytes) ? (statistics.bytes / 1024).toFixed(2) + ' KB' : null]], 'is-statistics')
    const values = value?.interaction
    cardSection('互动统计', [['访问人数', values?.visitors], ['访问次数', values?.visits], ['点赞总数', values?.likes], ['评论总数', values?.comments]],
      'is-interaction', [values?.todayVisitors, values?.todayVisits, values?.todayLikes, values?.todayComments])
  }
  function readOnlySetting(label) {
    const input = node('input'); input.type = 'checkbox'; input.disabled = true; input.indeterminate = true
    input.setAttribute('aria-label', label + '，状态未知')
    const row = node('label', 'lark-doc-document-information-privacy-control')
    row.append(node('span', '', label), input); body.appendChild(row)
  }
  function renderPrivacy(value, pending, message) {
    body.appendChild(node('h3', '', '权限与隐私'))
    for (const [key, label, explanation] of [
      ['showVisitRecords', '展示访问记录', '关闭后，你访问他人文档以及他人访问你的文档时不记录访问记录。'],
      ['showVisitAvatars', '展示访问头像', '关闭后，访问他人文档时不在协作者栏展示你的头像。'],
    ]) {
      const field = node('section', 'lark-doc-document-information-privacy-field')
      const toggle = button('', () => updatePrivacy({ kind: 'privacy', expectedRevision: value.revision, changes: { [key]: !value[key] } }),
        'lark-doc-document-information-privacy-control')
      const known = typeof value?.[key] === 'boolean'
      toggle.dataset.privacyKey = key
      toggle.setAttribute('role', 'switch'); toggle.setAttribute('aria-label', label + (known ? '' : '，状态未知'))
      toggle.setAttribute('aria-checked', String(value?.[key] === true))
      toggle.disabled = !known || !privacyPort || !value?.revision || Boolean(pending) || privacyBusy
      toggle.append(node('span', '', label), node('span', 'lark-doc-document-information-switch'))
      const description = node('p', '', explanation)
      description.append(owner.createElement('br'), helpLabel())
      field.append(toggle, description); body.appendChild(field)
    }
    if (message) notice(message, message !== '设置已保存')
    if (pending?.operationId) {
      notice('上次设置结果待确认。')
      if (pending.status === 'pending') body.appendChild(button('刷新状态', () => show('privacy')))
      else {
        body.appendChild(button('查询原操作', () => updatePrivacy(pending.operationId, 'query')))
        if (pending.retryable) body.appendChild(button('以原请求重试', () => updatePrivacy(pending.operationId, 'retry')))
      }
    }
  }
  async function updatePrivacy(input, method = 'request') {
    if (!privacyPort || privacyBusy || !guard()) return
    privacyBusy = true
    body.querySelectorAll('button').forEach(item => { item.disabled = true })
    notice('正在确认设置…')
    const activeKey = typeof input === 'string' ? null : Object.keys(input.changes)[0]
    let message = '设置已保存'
    try {
      const response = await privacyPort(method, input)
      if (response?.status !== 'committed') throw new Error('unconfirmed')
    } catch (error) {
      message = error?.status === 'unknown' ? '设置结果尚未确认。'
        : error?.httpStatus === 409 ? '设置已从其他页面更新，已重新读取，请核对后再试。'
          : '未能确认保存，请核对当前设置。'
    } finally {
      privacyBusy = false
      if (view === 'privacy' && guard()) {
        await show('privacy', 'all', message)
        if (guard() && view === 'privacy' && !root.contains(active())) {
          const target = activeKey && body.querySelector('[data-privacy-key="' + activeKey + '"]:not(:disabled)')
          ;(target || body.querySelector('button:not(:disabled)') || body).focus()
        }
      }
    }
  }
  async function show(next, nextCategory = 'all', message = '') {
    if ((next !== 'page-settings' && !VIEWS.some(([id]) => id === next)) || !CATEGORIES.some(([id]) => id === nextCategory) || !guard()) return
    view = next; category = nextCategory
    const ticket = ++request
    root.dataset.informationView = view
    pages.forEach(item => item.setAttribute('aria-current', item.dataset.informationView === view ? 'page' : 'false'))
    tabs.hidden = view !== 'operations'
    categoryButtons.forEach(item => {
      const selected = item.dataset.informationCategory === category
      item.setAttribute('aria-selected', String(selected)); item.tabIndex = selected ? 0 : -1
    })
    footer.replaceChildren(); footer.hidden = true
    body.replaceChildren(); body.scrollTop = 0; body.removeAttribute('aria-busy')
    if (view === 'page-settings') {
      notice('当前文档尚未配置页面显示设置服务，无法读取或保存显示偏好。')
      for (const label of ['展示文档信息', '作者', '最近修改时间', '创建时间', '访问人数', '访问次数', '点赞总数', '评论总数']) readOnlySetting(label)
      return
    }
    if (view === 'information') renderInformation(null)
    if (typeof read !== 'function') {
      if (view === 'privacy') renderPrivacy(null)
      notice('当前文档尚未配置文档信息服务。'); return
    }
    body.setAttribute('aria-busy', 'true'); notice('正在加载…')
    let pending
    try {
      if (next === 'privacy' && privacyPort) pending = await privacyPort('operation', 'privacy')
      if (!guard() || request !== ticket) return
      const result = await read(next === 'operations' ? { kind: 'operations', category: nextCategory } : next)
      if (!guard() || request !== ticket) return
      let count
      if (next === 'visits' && result?.visitorCount == null) {
        const summary = await read('information').catch(() => null)
        if (result?.privacyGeneration === summary?.privacyGeneration) count = summary?.interaction?.visitors
      }
      const records = next === 'visits' || next === 'operations' ? await import('./documentInformationRecords') : null
      if (!guard() || request !== ticket) return
      body.replaceChildren(); body.scrollTop = 0
      if (next === 'information') renderInformation(result)
      else if (next === 'privacy') renderPrivacy(result, pending, message)
      else records.renderDocumentRecords({ value: result, count, view: next, category: nextCategory, node, notice, body, footer, avatar, relative, date, unknown, helpLabel })
    } catch (cause) {
      if (!guard() || request !== ticket) return
      body.replaceChildren()
      const denied = [401, 403, 404].includes(cause?.status) || /AUTHORIZATION|FORBIDDEN/.test(cause?.code || '')
      const unsupported = next === 'operations' && cause?.status === 501
      if (next === 'information' && !denied) renderInformation(null)
      if (next === 'privacy' && pending && !denied) renderPrivacy(null, pending)
      notice(denied ? '当前权限无法读取此信息。' : unsupported ? '当前服务未提供此类别的操作记录。' : '信息加载失败，请重试。', !unsupported)
      if (!unsupported) body.appendChild(button('重试', () => show(view, category)))
    } finally { if (!destroyed && request === ticket) body.removeAttribute('aria-busy') }
  }
  function destroy() {
    if (destroyed) return
    destroyed = true; request++
    root.remove(); body.replaceChildren(); footer.replaceChildren()
    scrollLocks.reverse().forEach(unlock => unlock())
    if (current() && previousFocus?.isConnected) previousFocus.focus?.({ preventScroll: true })
    onClose?.()
  }
  void show(initialView)
  close.focus({ preventScroll: true })
  return { el: root, destroy }
}
