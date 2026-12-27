import { feishuDesktop, feishuDividers, historyBlockedBySidebar, shortcutHelp, compactDesktop, documentMenuChildren, documentPreference, referenceDocumentMenuItems, referenceDocumentMenuChildren, referenceVisibilityModel } from './documentMenuView'
import { TOPBAR_MORE_CAPABILITY } from './constants'

const referenceMenu = host => host._mobileEditorMedia ? host._mobileEditorMedia.matches === true : typeof window !== 'undefined' && window.innerWidth <= 760

/**
 * 顶栏「更多」菜单（P6b 顶栏四浮层之一）。
 *
 * 规格真源：requirements/04 §4.2.1 + 2026-11-22 的飞书「更多」菜单 2× 截图逐行复核
 * （像素规格：z 1030、行 30 高、9 条分隔线穿满整宽、子面板 z 1050）。
 * 面板宽度由最长文案自适应，**没有固定值** —— 2026-11-23 用 Playwright 连测三次拿到
 * 175 / 176 / 180 三个宽度（同一份菜单，只因为当次渲染的字体度量略有差别），
 * 早先注释里的「186 宽」是照 2× 截图反推出来的估值，已作废。
 *
 * 三条必须守住的红线：
 *
 *   1. **一级菜单是 23 项**，顺序照截图自上而下；`主题` 是我们自加的第 24 项，恒在末尾
 *      （飞书没有这一项，见 `topbarMoreItems` 的追加）。历史上曾按「手动建版本已改为
 *      后端自动快照」把 `另存为版本` 从表里删掉 —— 截图证明飞书桌面端仍然保留它，
 *      已恢复，并落在「打印」与「查看已存版本」之间。把「更多」子菜单里的 5 项
 *      （上传日志/联系客服/功能更新/帮助中心/快捷键）计进来会多出 5 项 —— 那 5 项来自
 *      **另一个离屏预挂载菜单**（采集快照坐标 -8560,-9123），§4.2 明确「不要写进『更多』
 *      子菜单」。
 *   2. **7 个项带右侧箭头**（页宽设置 / 下载为 / 翻译为英语 / 查看已存版本 / 文档权限 /
 *      文档小组件 / 更多），其中「文档小组件」的子面板内容来自 `documentWidgetItems`
 *      而非静态表。`翻译为英语` 的类名是 `ud__menu-normal-submenu` 但 **hover 与 click
 *      都不展开**，它是**立即执行的命令**（点击进入翻译模式）——飞书自身的类名复用，
 *      不是我们漏读。所以它的 `kind` 记成 `route`（有箭头、无面板、点击即执行）。
 *      另外 2 个项右侧是开关（关注文档更新 / 转换为模板），1 个是 help 圆点（添加快捷方式到）。
 *   3. **菜单宽度不许硬编码 175**。§4.2 ④-2 末尾给的反证：翻译模式菜单宽 160、项 152、
 *      分隔线 158，整体窄 15 —— 宽度由**最长文案自适应**。所以这里用 `fit-content`
 *      + `min-width`，CSS 里不写 175。
 *
 * 为什么把菜单项抽成常量而不是写在模板里：
 *   ① 23 项里大部分能力（打印 / 创建副本 / 移动到 / 历史记录 …）在编辑器内核里**没有
 *      对应实现**，只有「抛给宿主」一条路；清单收在一张表里，才能一眼看出哪些是真接了线
 *      的、哪些是 emit 出去的，避免以后有人把 emit 项误当成已实现。
 *   ② 单测要能脱离 Vue 验证「顺序 / 分组 / 子面板归属 / 定位」，逻辑必须是纯函数。
 */

/**
 * 一级菜单 23 项，逐项对齐飞书「更多」菜单的 2× 截图（行 30 高、面板宽随最长文案、
 * 右侧附属物 7 个箭头 / 2 个开关 / 1 个 help 圆点全部逐行核对过）。
 *
 * `icon` 指向 `src/ui/icons.js` 的 `menu-*`，注释里是飞书的 `data-icon` 原名 ——
 * 逐个用 16px 截图做过墨迹重合度校验（IoU ≥ 0.98），只有 `menu-history` 是拟合的。
 * 第 5 列 `help` 存在时，右侧画 `?` 圆点并在悬停时给说明气泡（文案取飞书原文）。
 */
export const TOPBAR_MORE_ITEMS = Object.freeze([
  ['width', '页宽设置', 'menu-width', 'submenu'], // FullWidthOutlined
  ['slides', '演示模式', 'menu-presentation'], // PresentationOutlined
  ['follow', '关注文档更新', 'menu-follow', 'switch'], // SubscribeAddOutlined
  ['find', '查找和替换', 'menu-find'], // CardSearchOutlined
  // 「添加快捷方式到」右侧是 help 圆点而非子菜单箭头，悬停出说明。
  ['shortcut', '添加快捷方式到', 'menu-shortcut', 'item', shortcutHelp], // NewShortcutOutlined
  ['move', '移动到', 'menu-move'], // MoveToOutlined
  ['pin', '添加到“置顶”', 'menu-pin'], // ChatPinOutlined
  ['favorite', '添加到收藏', 'menu-favorite'], // CollectionOutlined
  ['template', '转换为模板', 'menu-template', 'switch'], // TemplateOutlined
  ['duplicate', '创建副本', 'menu-duplicate'], // CopyOutlined
  ['download-as', '下载为', 'menu-download', 'submenu'], // ExportOutlined
  // 翻译点击后进入翻译模式，右侧箭头指向该操作。
  ['translate', '翻译为英语', 'menu-translate', 'route'], // TranslateOutlined
  ['print', '打印', 'menu-print'], // PrinterOutlined
  ['save-version', '另存为版本', 'menu-save-version'], // ReadinfoOutlined
  ['view-versions', '查看已存版本', 'menu-versions', 'submenu'], // OperationrecordOutlined
  ['doc-permission', '文档权限', 'menu-permission', 'submenu'], // SettingOutlined
  ['widgets', '文档小组件', 'menu-widgets', 'submenu'], // PluginOutlined
  ['doc-info', '文档信息', 'menu-info'], // InfoOutlined
  ['mentioned', '提及的人', 'menu-mention'], // AtOutlined
  ['history', '历史记录', 'menu-history'], // 飞书该图标未捕获，按截图拟合
  ['history-comments', '历史评论', 'menu-history-comments'], // HistoryCommantOutlined
  ['more', '更多', 'menu-more', 'submenu'], // MoreOutlined
  ['delete', '删除', 'menu-delete'], // DeleteTrashOutlined
].map(([id, label, icon, kind = 'item', help], index) => ({
  id, label, icon, kind, order: index + 1, enabled: true, action: id,
  ...(help ? { help } : {}),
  // 右侧是开关的项（关注文档更新 / 转换为模板）不画子面板箭头。
  affordance: kind === 'submenu' || kind === 'route' ? 'arrow' : 'none',
})))

/**
 * 分隔线：标记「哪一项之后画线」。
 *
 * 直接照 2× 截图里 9 条线的位置写死（y 序列 236/370/624/886/960/1102/1184/1264 + 尾段
 * 「历史评论」之后那条），落成 10 个分组：
 *
 *   ① 视图（页宽设置/演示模式）② 关注（关注文档更新/查找和替换）
 *   ③ 快捷方式（添加快捷方式到/移动到/添加到「置顶」/添加到收藏）
 *   ④ 模板与副本（转换为模板/创建副本）⑤ 导出（下载为/翻译为英语）
 *   ⑥ 打印 ⑦ 版本（另存为版本/查看已存版本）⑧ 权限（文档权限）
 *   ⑨ 小组件（文档小组件）⑩ 信息（文档信息/提及的人/历史记录/历史评论）
 *   ⑪ 危险区（更多/删除）
 *
 * 注意两处「反直觉」但截图确凿的事实：
 *   ① 「页宽设置」与「演示模式」之间**没有**线（都在视图组里）；
 *   ② 「打印」独自成组 —— 它前后各有一条线，别把「另存为版本」并进去。
 */
export const TOPBAR_MORE_DIVIDER_AFTER = Object.freeze([
  'slides', 'find', 'favorite', 'translate', 'print', 'view-versions', 'doc-permission', 'widgets', 'history-comments',
])

/**
 * 版本预览态「···」菜单：**9 项独立名单**（不是 23 项的子集）。
 *
 * 取证来源：2026-11-23 Playwright 直连飞书真身，进入「查看已存版本 → 预览」后点顶栏
 * `···`，逐行走 DOM + computed style。外框 198×326 @(1101,53)、白底、`radius: 6px`、
 * `padding: 2px 0`；每行 190×32；只有两条分隔线（y195 / y338，1px，贯穿 196 宽）。
 *
 * 逐行实测（`aria-haspopup` / 右侧附属物）：
 *
 *   页宽设置 ›            演示模式        查找        在段落前显示作者[开关 28×16]
 *   ── 分隔线 ──
 *   下载为 ›              翻译为英语 ›     打印        重命名
 *   ── 分隔线 ──
 *   删除
 *
 * 为什么另起一张表，而不是从 `TOPBAR_MORE_ITEMS` 过滤：
 *   ① 预览态**多**一项 `重命名` —— 编辑态 23 项里没有（那是文档重命名，预览态生效的是
 *      **版本**重命名，点开是 `重命名版本` 对话框，见 `openRenameVersion`）；
 *   ② 预览态**少** 16 项：关注文档更新 / 添加快捷方式到 / 移动到 / 置顶 / 收藏 /
 *      转换为模板 / 创建副本 / 另存为版本 / 查看已存版本 / 文档权限 / 文档小组件 /
 *      文档信息 / 提及的人 / 历史记录 / 历史评论 / 更多；
 *   ③ `查找和替换` 在这里只叫 `查找`（同名命令、不同文案）。
 *   靠过滤 + 条件剔除拼出这 9 项，会把「少了哪些」藏进否定条件里；独立表更难以骗自己。
 *
 * 图标：除 `重命名` 用新增的 `menu-rename`（path 逐字取自真身），其余 7 项的
 * `svg path[d]` 与 `TOPBAR_MORE_ITEMS` 同名项**逐字节相同**（已用真身导出串接比对）。
 * `在段落前显示作者` 在该菜单里**没有图标**，只有右侧开关 —— 实测 `iconCls` 为空数组。
 */
export const TOPBAR_MORE_PREVIEW_ITEMS = Object.freeze([
  ['width', '页宽设置', 'menu-width', 'submenu'],
  ['slides', '演示模式', 'menu-presentation'],
  ['find', '查找', 'menu-find'],
  // 动作名沿用编辑态子面板里那个开关的 `more.show-author`：同一个宿主事件、同一份宿主逻辑，
  // 只是这一份出现在一级菜单里（`id` 必须是 `show-author`，渲染器按它找开关状态）。
  ['show-author', '在段落前显示作者', '', 'switch', 'more.show-author'],
  ['download-as', '下载为', 'menu-download', 'submenu'],
  ['translate', '翻译为英语', 'menu-translate', 'route'],
  ['print', '打印', 'menu-print'],
  ['rename', '重命名', 'menu-rename'],
  ['delete', '删除', 'menu-delete'],
].map(([id, label, icon, kind = 'item', action = id], index) => ({
  id, label, kind, order: index + 1, enabled: true, action,
  ...(icon ? { icon } : {}),
  affordance: kind === 'submenu' || kind === 'route' ? 'arrow' : 'none',
})))

/** 预览态的两条分隔线：`在段落前显示作者` 之后、`重命名` 之后（实测 y195 / y338）。 */
export const TOPBAR_MORE_PREVIEW_DIVIDER_AFTER = Object.freeze(['show-author', 'rename'])

/**
 * 三档线形预览的几何（2026-11-23 Playwright 实测，单位 CSS px）。
 *
 * 每档 4 条横线：前 3 条等宽、末条更短并带 `tailInset` 的右外边距 ——
 * 「末线宽 + tailInset」恒等于前三条的宽度，配合 `align-items: center` 让
 * 末线与首线的**左缘**对齐（截图上三档都是右侧收进一块，就是这个技巧）。
 * 全宽档的 `iconPad` 再往内让 4px：它的线最长（38），46 宽的图标底已经撑满了。
 *
 * 线条本身恒为高 2 / 圆角 4 / 下外边距 2（末条无下外边距），所以纵向 pitch = 4，
 * 4 条线正好落在图标底 28 高的正中（4×4 = 16，上下各留 6）。
 */
export const TOPBAR_MORE_WIDTH_LINES = Object.freeze({
  standard: Object.freeze({ lines: Object.freeze([20, 20, 20, 16]), tailInset: 4, iconPad: 0 }),
  wide: Object.freeze({ lines: Object.freeze([28, 28, 28, 22]), tailInset: 6, iconPad: 0 }),
  full: Object.freeze({ lines: Object.freeze([38, 38, 38, 26]), tailInset: 12, iconPad: 4 }),
})

/**
 * 页宽浮层的外框尺寸（实测 242×136，含 1px 描边）。
 *
 * 之所以要写死而不用 fit-content：卡片是固定 56 宽 + 16 间距 = 200 内容宽，
 * 加左右各 20 内衬与各 1 描边正好 242 —— 它**不随文案浮动**，
 * 与一级菜单「宽度自适应」的规矩相反。
 */
export const TOPBAR_MORE_WIDTH_PANEL = Object.freeze({ width: 242, height: 136 })

/**
 * 5 个子面板。
 *
 * 前 3 个来自 §4.2 ④-3 的实测（下载为 120×108 / 文档权限 121×115 / 更多 198×142），
 * 后 2 个来自 §4.2.1 的前台复核（查看已存版本窄面板 / 页宽设置三档）。
 * 宽度同样是自适应，不做常量断言（页宽浮层除外，见 TOPBAR_MORE_WIDTH_PANEL）。
 */
export const TOPBAR_MORE_SUBPANELS = Object.freeze({
  'download-as': Object.freeze([
    { id: 'word', label: 'Word', action: 'export.word' },
    { id: 'pdf', label: 'PDF', action: 'export.pdf' },
    { id: 'markdown', label: 'Markdown', action: 'export.markdown' },
  ]),
  'doc-permission': Object.freeze([
    // 飞书只有「管理协作者」这一项带图标（`AdminSettingOutlined`），另两项源码无 icon，别补。
    { id: 'manage-collaborator', label: '管理协作者', icon: 'menu-admin-setting', action: 'permission.manage' },
    { id: 'permission-settings', label: '权限设置', action: 'permission.settings' },
    { id: 'divider', label: '', kind: 'divider' },
    { id: 'transfer-owner', label: '转移所有权', action: 'permission.transfer' },
  ]),
  more: Object.freeze([
    { id: 'add-app', label: '添加文档应用', action: 'more.add-app' },
    // 第 125/127 版真机：二级五项含「显示引用列表」开关（与 documentMenuView 同源）。
    { id: 'references', label: '显示引用列表', kind: 'switch', action: 'more.references' },
    { id: 'show-author', label: '在段落前显示作者', kind: 'switch', action: 'more.show-author' },
    { id: 'offline', label: '设为离线可使用', kind: 'switch', action: 'more.offline' },
    // 飞书该项带图标（`WarnReportOutlined`）；同面板其余项源码无 icon。
    { id: 'report', label: '举报', icon: 'menu-report', action: 'more.report' },
  ]),
  'view-versions': Object.freeze([
    { id: 'v1', label: '/code 第 1 版复盘V1', action: 'version.open' },
    { id: 'trash', label: '版本回收站', action: 'version.trash' },
  ]),
  // §4.2.1：页宽三档文案是 默认 / 较宽 / 全宽，映射到内核 widthMode 的 standard/wide/full。
  // `lines` / `tailInset` / `iconPad` 是线形预览的几何，见 TOPBAR_MORE_WIDTH_LINES。
  width: Object.freeze([
    { id: 'standard', label: '默认', action: 'width.standard', ...TOPBAR_MORE_WIDTH_LINES.standard },
    { id: 'wide', label: '较宽', action: 'width.wide', ...TOPBAR_MORE_WIDTH_LINES.wide },
    { id: 'full', label: '全宽', action: 'width.full', ...TOPBAR_MORE_WIDTH_LINES.full },
  ]),
})

/** 只读态（阅读模式）下必须置灰的项 —— 全是写操作，读态不该给入口。 */
export const TOPBAR_MORE_READONLY_DISABLED = Object.freeze([
  'delete', 'duplicate', 'template', 'translate', 'move', 'pin', 'favorite', 'shortcut', 'follow',
])


/**
 * 把 23 项展平成「渲染行」：菜单项之间按需插入 divider 行。
 * divider 不占 `order`，因此不影响 §4.2.1 的项序断言。
 */
export function topbarMoreRows(items = TOPBAR_MORE_ITEMS, dividerAfter = TOPBAR_MORE_DIVIDER_AFTER) {
  const rows = []
  for (let i = 0; i < items.length; i += 1) {
    rows.push({ kind: 'item', item: items[i] })
    if (dividerAfter.indexOf(items[i].id) >= 0) rows.push({ kind: 'divider', id: `divider-${items[i].id}` })
  }
  return rows
}

export const topbarMoreComputed = {
  /** 23 项（含运行时启用态），模板唯一数据源。 */
  topbarMoreItems() {
    if (this.versionPreviewPageId) return TOPBAR_MORE_PREVIEW_ITEMS.map(item => {
      if (item.id === 'rename') return { ...item, enabled: !!this.versionPageCanRename }
      if (item.id === 'delete') return { ...item, enabled: !!this.versionPageCanDelete }
      if (item.id === 'find') return { ...item, enabled: this.versionPageReady && this.featureEnabled('search') }
      if (item.id === 'slides') return { ...item, enabled: this.versionPageReady }
      if (item.id === 'print') return { ...item, enabled: this.canPrintVersion() }
      if (item.id === 'download-as') return { ...item, enabled: this.canExportSavedVersion() }
      if (item.id === 'translate') return { ...item, enabled: this.canTranslateVersion() }
      if (item.id === 'show-author') return { ...item, enabled: this.versionPageReady &&
        typeof this.versionProvider?.getParagraphAuthors === 'function', checked: this.versionParagraphAuthorsOn }
      return item
    })
    if (referenceMenu(this) || this.compactHeader) {
      const items = this.topbarMoreOpen ? referenceDocumentMenuItems(this) : []
      // 读取 revision 建立依赖：关注写入后开关必须立刻反映新状态。
      if (this.topbarMoreRevision < 0) return []
      return items.map(item => this.topbarMoreBusy ? { ...item, enabled: false, title: '正在处理文档操作。' } : item)
    }
    const capability = TOPBAR_MORE_CAPABILITY
    // 读取 revision 建立依赖：关注写入后开关必须立刻反映新状态（Provider 状态不是响应式的）。
    if (this.topbarMoreRevision < 0) return []
    const port = this.session?.getProvider?.('documentBusiness')
    const business = port?.getState?.()
    const followed = business?.followed
    return [...TOPBAR_MORE_ITEMS, { id: 'theme', label: '主题', kind: 'submenu', icon: 'sparkle', enabled: true }]
      .filter(item => item.id !== 'translate' || this.larkDocConfig?.features?.translation !== false)
      .filter(item => item.id !== 'history' || this.session?.can?.('canEdit') !== false).map((item) => {
      const preference = documentPreference(this, item.id, item.label, port, business)
      if (preference) return { ...item, ...preference, enabled: !preference.disabled && !this.topbarMoreBusy }
      const key = capability[item.id]
      let enabled = item.enabled
      if (item.id === 'translate' && this.contentCopyAllowed?.() === false) enabled = false
      if (key && typeof this.shareCan === 'function' && !this.shareCan(key)) enabled = false
      // 阅读态（只读）下写操作一律置灰：删除/创建副本/转换为模板/翻译。
      if (enabled && this.effectiveReadonly && TOPBAR_MORE_READONLY_DISABLED.indexOf(item.id) >= 0) enabled = false
      if (item.id === 'doc-info' && feishuDesktop(this)) enabled = enabled && this.shareCan('canView') && !this.topbarMoreBusy
      if (item.id === 'history-comments') {
        if (historyBlockedBySidebar(this)) return { ...item, enabled: false, title: '请先收起评论侧栏' }
        enabled = enabled && this.commentCanViewHistory?.() === true
      }
      if (item.id === 'view-versions' && feishuDesktop(this)) {
        enabled = enabled && this.shareCan('canView') && typeof this.versionProvider?.list === 'function'
      }
      if (item.id === 'save-version') enabled = enabled && this.versionCanSave === true
      // 没有任何已装小组件时子面板会是空的，飞书此时也不给入口。
      if (item.id === 'widgets') enabled = enabled && !!this.documentWidgetItems?.length
      // 「置顶」是**状态化文案**（2026-11-23 扩展模式实测：该文档已置顶时飞书显示
      // `从“置顶”移除`）。移动参考菜单那边是「取消置顶」，两条链路各自保留，不合并。
      if (item.id === 'pin') return { ...item, enabled, label: business?.pinned === true ? '从“置顶”移除' : item.label }
      // 关注 / 转换为模板是开关：勾选态来自 documentBusiness，写入期间整行禁用（飞书同款）。
      if (item.id === 'follow' || item.id === 'template') return { ...item, enabled: enabled && !this.topbarMoreBusy,
        ...(this.topbarMoreBusy ? { title: '正在处理文档操作。' } : {}),
        checked: (item.id === 'follow' ? followed : business?.isTemplate) === true }
      return { ...item, enabled, ...(!enabled && item.id === 'history-comments' ? { title: '当前评论服务不可用或没有查看权限' } : {}) }
    })
  },
  /** 渲染行（含分隔线）。 */
  topbarMoreRows() {
    if (this.compactHeader && this.versionPreviewPageId) return topbarMoreRows(this.topbarMoreItems, TOPBAR_MORE_PREVIEW_DIVIDER_AFTER)
    const reference = !this.versionPreviewPageId && (referenceMenu(this) || this.compactHeader)
    if (reference || feishuDesktop(this)) {
      const rows = reference ? [] : topbarMoreRows(this.topbarMoreItems, feishuDividers)
      if (reference) this.topbarMoreItems.forEach(item => {
        if (item.separator) rows.push({ kind: 'divider', item: { id: 'before-' + item.id } })
        rows.push({ kind: 'item', item })
        if (item.separatorAfter) rows.push({ kind: 'divider', item: { id: 'after-' + item.id } })
      })
      if (this.topbarMoreMessage) rows.push({ kind: !reference || compactDesktop(this) ? 'status' : 'item',
        item: { id: 'operation-status', label: this.topbarMoreMessage, enabled: false, title: this.topbarMoreMessage } })
      return rows
    }
    return topbarMoreRows(this.topbarMoreItems, this.versionPreviewPageId ? TOPBAR_MORE_PREVIEW_DIVIDER_AFTER : TOPBAR_MORE_DIVIDER_AFTER)
  },
  /** 当前子面板项列表；无子面板时为 []。 */
  topbarMoreSubmenuItems() {
    if (this.topbarMoreRevision < 0 || !this.topbarMoreSubmenu) return []
    if (!this.versionPreviewPageId && (referenceMenu(this) || this.compactHeader)) {
      if (this.topbarMoreSubmenu === 'saved-versions' && compactDesktop(this) && !this.topbarNamedVersions.length) return []
      const items = referenceDocumentMenuChildren(this, this.topbarMoreSubmenu)
      if (this.topbarMoreSubmenu === 'width') return items.map(item => ({ ...item, ...TOPBAR_MORE_WIDTH_LINES[item.value] }))
      if (this.topbarMoreSubmenu === 'saved-versions' && !compactDesktop(this) && (this.versionLoading || this.versionError || !items.some(item => item.id === 'saved-versions'))) {
        const label = this.versionLoading ? '正在加载已存版本…' : this.versionError ? '已存版本加载失败，请关闭后重试' : '暂无已存版本'
        items.unshift({ id: 'saved-versions-status', label, title: label, enabled: false, disabled: true })
      }
      return items
    }
    if (this.topbarMoreSubmenu === 'doc-permission' && feishuDesktop(this)) {
      return referenceDocumentMenuChildren(this, 'permissions').map(item =>
        item.id === 'manage-members' ? { ...item, icon: 'menu-admin-setting' } : item)
    }
    if (this.topbarMoreSubmenu === 'view-versions' && feishuDesktop(this)) {
      if (!this.shareCan('canView') || !this.shareCan('canRestoreVersion') || !this.versionProvider?.list) return []
      const items = documentMenuChildren(this, 'saved-versions')
      if (!this.versionOperationMatches(this._desktopSavedVersionsContext)) {
        for (const item of items) item.disabled = true
      }
      if (!this.topbarNamedVersions.length) items.unshift({ id: 'saved-versions-status',
        label: this.topbarSavedVersionsStatus || '暂无已存版本', disabled: true })
      return items
    }
    if (this.topbarMoreSubmenu === 'theme') return documentMenuChildren(this, 'theme')
    if (this.versionPreviewPageId && this.topbarMoreSubmenu === 'download-as') {
      return TOPBAR_MORE_SUBPANELS['download-as'].map(entry => ({ ...entry, enabled: this.canExportSavedVersion(entry.id) }))
    }
    // 页宽三档的选中态来自内核 widthMode。飞书这边只加 `.wide-mode-active` 类、没有
    // aria-checked，但我们照既有约定继续给 role=menuitemradio（可访问性更好，视觉一致）。
    if (this.topbarMoreSubmenu === 'width') {
      const current = this.widthMode
      return (TOPBAR_MORE_SUBPANELS.width || []).map(entry => ({ ...entry, checked: current === entry.id }))
    }
    // 文档小组件的子面板是动态的（已装小组件 + 「更多/管理小组件」两个入口），不在静态表里。
    if (this.topbarMoreSubmenu === 'widgets') return (this.documentWidgetItems || []).map(item => ({ ...item, action: 'widgets' }))
    // 「显示引用列表」开关态读 provider 实际值（与 documentMenuView 同源），不写死。
    if (this.topbarMoreSubmenu === 'more') {
      const ref = referenceVisibilityModel(this)
      const menu = feishuDesktop(this)
        ? documentMenuChildren(this, 'more') : []
      return (TOPBAR_MORE_SUBPANELS.more || []).map(entry => {
        if (entry.id === 'references') return { ...entry, checked: ref.checked, title: ref.title }
        const id = entry.id === 'show-author' ? 'authors' : entry.id === 'add-app' ? 'applications' : entry.id
        const action = id && menu.find(item => item.id === id)
        return action ? { ...entry, icon: undefined, checked: action.checked, disabled: action.disabled, title: action.title } : entry
      })
    }
    return TOPBAR_MORE_SUBPANELS[this.topbarMoreSubmenu] || []
  },
}

export function readReferenceMoreModel() {
  return { referenceDocumentMenuItems, referenceDocumentMenuChildren }
}
