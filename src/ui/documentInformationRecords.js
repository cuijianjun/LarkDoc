import { iconNode } from './icon'

const ACTIONS = { create: '创建了文档', initialize: '初始化了文档', edit: '编辑了文档', version: '更新了版本',
  permissions: '变更了协作者授权', move: '移动了文档', duplicate: '创建了文档副本', download: '下载了文档',
  delete: '删除了文档', restore: '恢复了文档', 'sharing-settings': '修改了权限设置',
  'template-enable': '将文档设为模板', 'template-disable': '取消了文档模板' }

export function renderDocumentRecords({ value, count, view, category, node, notice, body, footer, avatar, relative, date, unknown, helpLabel }) {
  if (!Array.isArray(value?.items)) { notice('记录数据暂时不可用，请重试。', true); return }
  const visits = view === 'visits'
  if (!visits && category !== 'all' && (value.category !== category || !value.supportedCategories?.includes(category))) {
    notice('当前服务未提供此类别的操作记录。'); return
  }
  if (visits) {
    body.appendChild(node('h3', '', '文档访问人数：' + unknown(value.visitorCount ?? count)))
    const header = node('div', 'lark-doc-document-information-visit-head')
    header.append(node('span', '', '访问者'), node('span', '', '最近访问时间')); body.appendChild(header)
    footer.append(node('span', '', '访问记录中不会显示已关闭访问记录的用户。'), helpLabel())
    footer.hidden = false
  }
  const list = node('div', 'lark-doc-document-information-records'); list.setAttribute('role', 'list')
  for (const item of value.items) {
    const record = node('div', 'lark-doc-document-information-record'); record.setAttribute('role', 'listitem')
    const person = unknown(visits ? item.principalName || item.principalId : item.actorName || item.actorId)
    const when = visits ? item.lastVisitedAt : item.occurredAt
    const details = node('div', 'lark-doc-document-information-record-person')
    const text = node('div')
    text.append(node(visits ? 'span' : 'strong', '', person))
    if (!visits) text.appendChild(node('span', '', ' ' + (ACTIONS[item.kind] || unknown(item.kind))))
    const time = node('time', '', relative(when, visits))
    time.dateTime = when; time.title = date(when)
    details.appendChild(text)
    if (visits && item.department) details.appendChild(node('small', '', String(item.department)))
    if (!visits) details.appendChild(time)
    record.append(avatar(person), details)
    if (visits) record.appendChild(time)
    list.appendChild(record)
  }
  body.appendChild(list)
  if (!value.items.length) {
    const empty = node('div', 'lark-doc-document-information-empty')
    empty.append(iconNode(visits ? 'reading' : 'menu-versions', 44),
      node('p', '', visits ? '暂无访问记录' : '暂无操作记录'))
    body.appendChild(empty)
  } else if (value.truncated || !visits) {
    notice(value.truncated ? '当前显示最近 100 条记录' : '无更多操作记录', false, 'is-record-end')
  }
  if (value.coverageSince) notice('记录自 ' + new Date(value.coverageSince).toLocaleDateString('zh-CN') + ' 开始统计', false, 'is-record-end')
}
