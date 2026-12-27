import { replaceChildren } from '../utils/replaceChildren'
/** Private create/More surfaces. The top bar supplies live state and shared menu ownership. */
import { applyStyle, mountNode, setAttr, syncChildren } from './dom'
import { iconNode } from './icon'
import { createTooltip } from './tooltip'
import { NOTIFY_BRAND_BLUE, NOTIFY_ON_BRAND, TOAST_SUCCESS_BORDER } from './palette'
// 页宽浮层提示行的文案与菜单表同源，写在这里会与 mixin 的常量各说一套。
import { TOPBAR_MORE_WIDTH_TIP } from '../components/lark-doc/editor/constants'

export const TOPBAR_MENU_ICONS = {
  'menu-width': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 2a1 1 0 1 0 0 2h18a1 1 0 1 0 0-2H3Zm4.5 11v1.692a.7.7 0 0 1-1.088.582l-4.038-2.691a.7.7 0 0 1 0-1.165l4.038-2.692a.7.7 0 0 1 1.088.582V11h9V9.308a.7.7 0 0 1 1.088-.582l4.038 2.692a.7.7 0 0 1 0 1.165l-4.038 2.691a.7.7 0 0 1-1.088-.582V13h-9ZM2 21a1 1 0 0 1 1-1h18a1 1 0 0 1 0 2H3a1 1 0 0 1-1-1Z" fill="currentColor"/></svg>',  // FullWidthOutlined
  'menu-presentation': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M14.359 9.75a.292.292 0 0 0 0-.5l-3.294-2.187c-.233-.154-.565-.007-.565.25v4.374c0 .258.332.404.565.25l3.294-2.187Z" fill="currentColor"/><path d="M1 3a1 1 0 0 1 1-1h20a1 1 0 1 1 0 2h-1v11a2 2 0 0 1-2 2h-6v4h4a1 1 0 1 1 0 2H7a1 1 0 1 1 0-2h4v-4H5a2 2 0 0 1-2-2V4H2a1 1 0 0 1-1-1Zm4 12h14V4H5v11Z" fill="currentColor"/></svg>',  // PresentationOutlined
  'menu-follow': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M11 7a1 1 0 1 1 2 0v2h2a1 1 0 1 1 0 2h-2v2a1 1 0 1 1-2 0v-2H9a1 1 0 1 1 0-2h2V7Z" fill="currentColor"/><path d="m12.48 19.345 5.561 3.038c1.333.729 2.959-.236 2.959-1.755V3a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v17.628c0 1.519 1.626 2.484 2.959 1.755l5.562-3.038a1 1 0 0 1 .958 0ZM5 3h14v17.628l-5.562-3.038a3 3 0 0 0-2.877 0L5 20.628V3Z" fill="currentColor"/></svg>',  // SubscribeAddOutlined
  'menu-find': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M19 3H5v18h5v2H5a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7h-2V3Z" fill="currentColor"/><path d="M22 17a4.978 4.978 0 0 1-1.061 3.08l1.685 1.939a1 1 0 1 1-1.51 1.312l-1.697-1.953A5 5 0 1 1 22 17Zm-2 0a3 3 0 1 0-6 0 3 3 0 0 0 6 0ZM7 8a1 1 0 0 1 1-1h8a1 1 0 1 1 0 2H8a1 1 0 0 1-1-1Zm1 3.5a1 1 0 1 0 0 2h3a1 1 0 1 0 0-2H8Z" fill="currentColor"/></svg>',  // CardSearchOutlined
  'menu-shortcut': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M5 1a2 2 0 0 0-2 2v8h2V3h9.5v3.5a1 1 0 0 0 1 1h3.45l.05.053V21h-7v2h7a2 2 0 0 0 2-2V7.553a2 2 0 0 0-.555-1.383l-4.354-4.552A2 2 0 0 0 14.645 1H5Z" fill="currentColor"/><path d="M9.905 12.85a.7.7 0 0 1 .825.69l-.003 5.475a.7.7 0 0 1-1.148.537L8.016 18.25C6.381 19.291 5.083 24 5.083 24c-.875-1.313-1.06-5.223.613-7.687l-1.5-1.252a.7.7 0 0 1 .322-1.226l5.387-.985Z" fill="currentColor"/></svg>',  // NewShortcutOutlined
  'menu-move': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 3a2 2 0 0 1 2-2h9.672a2 2 0 0 1 1.414.586l4.328 4.328A2 2 0 0 1 21 7.328V11h-2V7.5h-3.5a1 1 0 0 1-1-1V3H5v18h4v2H5a2 2 0 0 1-2-2V3Z" fill="currentColor"/><path d="M21.207 17.793a1 1 0 0 1 0 1.414l-4 4a1 1 0 0 1-1.414-1.414l2.293-2.293H12a1 1 0 1 1 0-2h6.086l-2.293-2.293a1 1 0 0 1 1.414-1.414l4 4Z" fill="currentColor"/></svg>',  // MoveToOutlined
  'menu-favorite': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="m12 3.687 2.443 3.783a3 3 0 0 0 1.735 1.268l4.35 1.179-2.842 3.543a3 3 0 0 0-.656 2.03l.232 4.535-4.182-1.613a3 3 0 0 0-2.16 0l-4.182 1.613.232-4.534a3 3 0 0 0-.656-2.03L3.47 9.916l4.35-1.18A3 3 0 0 0 9.557 7.47L12 3.687Zm1.26-1.736a1.5 1.5 0 0 0-2.52 0L7.877 6.385a1 1 0 0 1-.579.422L2.211 8.186a1.5 1.5 0 0 0-.778 2.386l3.32 4.14a1 1 0 0 1 .22.677L4.7 20.692a1.5 1.5 0 0 0 2.038 1.476l4.901-1.89a1 1 0 0 1 .72 0l4.9 1.89a1.5 1.5 0 0 0 2.038-1.476l-.27-5.303a1 1 0 0 1 .218-.677l3.32-4.14a1.5 1.5 0 0 0-.777-2.386L16.7 6.807a1 1 0 0 1-.578-.422L13.26 1.95Z" fill="currentColor"/></svg>',  // CollectionOutlined
  'menu-duplicate': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M9 3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v12a1 1 0 1 1-2 0V4h-9a1 1 0 0 1-1-1Z" fill="currentColor"/><path d="M5 6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2H5Zm0 2h10v12H5V8Z" fill="currentColor"/></svg>',  // CopyOutlined
  'menu-download': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M2 5a3 3 0 0 1 3-3h12a1 1 0 1 1 0 2H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 1 1 0 2H5a3 3 0 0 1-3-3V5Z" fill="currentColor"/><path d="m19.086 11-2.793-2.793a1 1 0 0 1 1.414-1.414l4.5 4.5a1 1 0 0 1-.043 1.454l-4.5 4a1 1 0 0 1-1.328-1.494L18.87 13H9a1 1 0 1 1 0-2h10.086Z" fill="currentColor"/></svg>',  // ExportOutlined
  'menu-print': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M18.788 10.74a.97.97 0 1 1-1.94 0 .97.97 0 0 1 1.94 0Z" fill="currentColor"/><path d="M6.5 1.333h11c1.15 0 1.97.967 1.967 1.967v3.367h.29a2.91 2.91 0 0 1 2.91 2.909v5.814c0 1.11-.976 1.943-1.937 1.943h-1.942v3.394c0 1.07-.956 1.94-1.94 1.94H7.153c-1.063 0-1.94-.942-1.94-1.94v-3.394h-1.94c-.932 0-1.942-.833-1.938-1.94V9.577a2.91 2.91 0 0 1 2.909-2.91h.29V3.3c0-1.05.867-1.97 1.967-1.967Zm11.027 5.334V3.273H6.473v3.394h11.054ZM5.212 15.394v-.485c0-1.088.945-1.94 1.94-1.94h9.697c1.077 0 1.94.973 1.94 1.94v.485h1.938V9.576a.97.97 0 0 0-.97-.97H4.244a.97.97 0 0 0-.97.97v5.818h1.94Zm1.94-.485v5.818h9.697V14.91H7.152Z" fill="currentColor"/></svg>',  // PrinterOutlined
  'menu-save-version': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M19 3H5v18h5v2H5a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10h-2V3Z" fill="currentColor"/><path d="M22.207 15.793a1 1 0 0 1 0 1.414l-5.5 5.5a1 1 0 0 1-1.414 0l-3-3a1 1 0 0 1 1.414-1.414L16 20.586l4.793-4.793a1 1 0 0 1 1.414 0ZM7 8a1 1 0 0 1 1-1h8a1 1 0 1 1 0 2H8a1 1 0 0 1-1-1Zm1 3.5a1 1 0 1 0 0 2h4a1 1 0 1 0 0-2H8Z" fill="currentColor"/></svg>',  // ReadinfoOutlined
  'menu-widgets': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3.526 3.85a4.355 4.355 0 0 0 0 6.158 1.013 1.013 0 1 0 1.432-1.432 2.33 2.33 0 0 1 0-3.294l.314-.314a2.363 2.363 0 0 1 3.342 0l3.014 3.015a1.013 1.013 0 1 0 1.433-1.433l-3.015-3.014a4.389 4.389 0 0 0-6.207 0l-.313.313Zm8.691 11.985a1.013 1.013 0 0 0-1.433 1.432l3.184 3.183a4.39 4.39 0 0 0 6.207 0l.29-.29a4.39 4.39 0 0 0 0-6.206l-.145-.145a1.013 1.013 0 0 0-1.433 1.432l.145.145c.923.923.923 2.42 0 3.342l-.29.29a2.363 2.363 0 0 1-3.342 0l-3.183-3.183Zm3.632-2.619a1.013 1.013 0 0 1 0-1.433L19.032 8.6a2.363 2.363 0 0 0 0-3.342l-.145-.145a2.568 2.568 0 0 0-3.632 0 1.013 1.013 0 1 1-1.432-1.433 4.594 4.594 0 0 1 6.497 0l.145.145a4.389 4.389 0 0 1 0 6.207l-3.184 3.184a1.013 1.013 0 0 1-1.432 0ZM3.863 20.474a4.356 4.356 0 0 0 6.16 0 1.013 1.013 0 0 0-1.433-1.432 2.33 2.33 0 0 1-3.294 0l-.314-.314a2.363 2.363 0 0 1 0-3.342l3.015-3.014a1.013 1.013 0 1 0-1.433-1.433L3.55 13.954a4.39 4.39 0 0 0 0 6.207l.313.313Z" fill="currentColor"/></svg>',  // PluginOutlined
  'menu-mention': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M18.75 16a3.622 3.622 0 0 1-2.637-1.156A5 5 0 1 1 17 12c0 1.105.784 2 1.75 2 1.512 0 1.776-2 1.776-2 .08-.548.138-.903.138-1.568C20.664 6.997 17.164 3 12 3s-8.98 3.836-8.98 9 3.816 9.01 8.98 9.01c1.807 0 3.487-.634 4.916-1.544a.823.823 0 0 1 .853-.028l.041.024.903.519a.41.41 0 0 1 .067.682A10.953 10.953 0 0 1 12 23C5.925 23 1 18.075 1 12S5.925 1 12 1s10.657 4.265 10.657 9.432c0 .256.014.522-.136 1.794C22.296 14.326 20.75 16 18.75 16ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" fill="currentColor"/></svg>',  // AtOutlined
  'menu-history-comments': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M21 2c1.1 0 2 .9 2 2v13.011c0 1.1-.9 2-2 2h-4.759L13.5 22c-.45.51-1.086.707-1.5.7-.683-.069-1.018-.198-1.523-.7L7.76 19.011H3c-1.1 0-2-.99-2-2V4c0-1.1.9-2 2-2h18Zm0 2H3v13.011h5.5l3.5 3.66 3.5-3.66H21V4Zm-9 3a1 1 0 1 0-2 0v4.5a2 2 0 0 0 2 2h3.5a1 1 0 1 0 0-2H12V7Z" fill="currentColor"/></svg>',  // HistoryCommantOutlined
  'menu-rename': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M19.253 2.646a1.5 1.5 0 1 1 2.121 2.122l-1.06 1.06-2.122-2.121 1.061-1.06ZM17.14 4.76l2.12 2.122-7.817 7.818a1.417 1.417 0 0 1-.77.395l-1.89.315a.17.17 0 0 1-.196-.197l.336-1.882c.05-.281.185-.54.387-.741l7.83-7.83Z" fill="currentColor"/><path d="M13.5 3H4a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h15a2 2 0 0 0 2-2V10l-2 2v8H4V5h7.5l2-2Z" fill="currentColor"/></svg>',
  'menu-delete': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2h5a1 1 0 1 1 0 2h-1v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6H3a1 1 0 0 1 0-2h5ZM6 6v14h12V6H6Zm4 3a1 1 0 0 1 1 1v6a1 1 0 1 1-2 0v-6a1 1 0 0 1 1-1Zm4 0a1 1 0 0 1 1 1v6a1 1 0 1 1-2 0v-6a1 1 0 0 1 1-1Z" fill="currentColor"/></svg>',  // DeleteTrashOutlined
  'menu-arrow': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M7.707 21.707a1 1 0 0 1 0-1.414L16 12 7.707 3.707a1 1 0 1 1 1.414-1.414l8.293 8.293a2 2 0 0 1 0 2.828l-8.293 8.293a1 1 0 0 1-1.414 0Z" fill="currentColor"/></svg>',  // RightOutlined
  'menu-admin-setting': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M15.5 6.5a5 5 0 1 0-10.002.002A5 5 0 0 0 15.5 6.5Zm-5 3a3.001 3.001 0 0 1 0-6 3.001 3.001 0 0 1 0 6ZM4 19c0-.346.045-.68.125-1 .445-1.725 2.01-3 3.875-3h3.025a.5.5 0 0 0 .5-.5v-1a.5.5 0 0 0-.5-.5H8a6 6 0 0 0-6 6v2c0 .552.45 1 1 1h8.025a.5.5 0 0 0 .5-.5v-1a.5.5 0 0 0-.5-.5H4v-1Zm10.011 1.669a5.254 5.254 0 0 1-1.071-2.039l.646-.889a1.08 1.08 0 0 0 0-1.274L13 15.662a5.259 5.259 0 0 1 1.253-2.096l.928.101a1.083 1.083 0 0 0 1.11-.642l.378-.863a5.163 5.163 0 0 1 2.435-.034l.393.897a1.082 1.082 0 0 0 1.11.643l1.042-.114a5.258 5.258 0 0 1 1.226 1.989l-.672.924a1.083 1.083 0 0 0 0 1.274l.736 1.014a5.254 5.254 0 0 1-1.047 1.927l-1.285-.141a1.083 1.083 0 0 0-1.11.642l-.534 1.219c-.711.14-1.444.13-2.15-.03l-.522-1.189a1.082 1.082 0 0 0-1.11-.642l-1.17.128Zm3.928-1.319a2.1 2.1 0 1 0 0-4.2 2.1 2.1 0 0 0 0 4.2Z" fill="currentColor"/></svg>',  // AdminSettingOutlined
  'menu-report': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M11 10a1 1 0 1 1 2 0v5a1 1 0 1 1-2 0v-5Zm2 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z" fill="currentColor"/><path d="M10.268 3c.77-1.333 2.694-1.333 3.464 0l9.526 16.5c.77 1.333-.192 3-1.732 3H2.474c-1.54 0-2.502-1.667-1.732-3L10.268 3ZM12 4 2.474 20.5h19.052L12 4Z" fill="currentColor"/></svg>',  // WarnReportOutlined
}

export function createTopBarMenus(options) {
  const { el, mobileButton, moreButton, createButton, call, activeMoreMenus } = options
  let destroyed = false
  const isDisposed = () => destroyed || options.isDisposed()
  // 弹层独占一个子宿主，不能让工作台或通知的更新摘掉菜单。
  const menus = document.createElement('div')
  const createMenu = document.createElement('div')
  createMenu.className = 'lark-doc-create-menu'
  createMenu.setAttribute('role', 'menu')
  createMenu.setAttribute('aria-label', '新建')
  let createList = document.createElement('div')
  createList.className = 'lark-doc-create-menu-list'
  const createChildren = document.createElement('div')
  createChildren.dataset.createSubmenu = ''
  createChildren.setAttribute('role', 'menu')
  createChildren.setAttribute('aria-label', '上传及导入')
  createMenu.appendChild(createList)
  const moreMenu = document.createElement('div')
  moreMenu.className = 'lark-doc-topbar-more'
  moreMenu.setAttribute('role', 'menu')
  moreMenu.setAttribute('aria-label', '更多')
  moreMenu.tabIndex = -1
  const moreList = document.createElement('div')
  moreList.className = 'lark-doc-topbar-more-list'
  moreMenu.appendChild(moreList)
  const submenu = document.createElement('div')
  submenu.className = 'lark-doc-topbar-more-submenu'
  submenu.setAttribute('role', 'menu')
  moreMenu.appendChild(submenu)
  const savedVersionsList = document.createElement('div')
  savedVersionsList.className = 'lark-doc-saved-versions-list'
  savedVersionsList.setAttribute('role', 'group')
  savedVersionsList.setAttribute('aria-label', '已存版本')
  const savedVersionsDivider = document.createElement('div')
  savedVersionsDivider.className = 'lark-doc-topbar-more-divider'
  savedVersionsDivider.setAttribute('role', 'separator')
  const savedVersionsFooter = document.createElement('div')
  savedVersionsFooter.className = 'lark-doc-saved-versions-footer'
  savedVersionsFooter.setAttribute('role', 'presentation')
  // 页宽浮层的提示行（飞书原文「为当前窗口选择合适页宽」+ 行内紧跟 2px 的 help 圆点）。
  // 它不是菜单项、也不参与 `menuRows` 缓存，所以单独持有一个节点：身份稳定，
  // `syncChildren` 才会判定「已在正确位置」而不重插（重插会补发 mouseenter，见 dom.js）。
  const widthTip = document.createElement('div')
  widthTip.className = 'lark-doc-topbar-more-width-tip'
  const widthTipText = document.createElement('span')
  widthTipText.className = 'lark-doc-topbar-more-width-tip-text'
  widthTipText.textContent = TOPBAR_MORE_WIDTH_TIP
  const widthTipHelp = document.createElement('a')
  widthTipHelp.className = 'lark-doc-topbar-more-width-tip-help'
  widthTipHelp.href = 'https://www.feishu.cn/hc/zh-CN/articles/909135942944-设置文档页面宽度'
  widthTipHelp.target = '_blank'
  widthTipHelp.rel = 'noopener noreferrer'
  widthTipHelp.setAttribute('aria-label', '了解更多页宽设置')
  widthTipHelp.appendChild(iconNode('menu-help', 12))
  widthTip.append(widthTipText, widthTipHelp)
  const widthTooltip = createTooltip({ host: options.host || el })
  widthTooltip.bind(widthTipHelp, () => widthTipHelp.ownerDocument.defaultView.innerWidth > 760 &&
    widthTipHelp.closest('.lark-doc[data-theme-preset="feishu"]') ? false : { title: '了解更多' })
  // 飞书「关注文档更新」hover 引导卡：静态预览 + 说明，不接收指针事件。
  const followTip = document.createElement('div')
  followTip.className = 'lark-doc-follow-tip'
  followTip.setAttribute('role', 'tooltip')
  const followLogo = `<span class="lark-doc-follow-tip-logo"><svg width="24" height="24" viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="${NOTIFY_BRAND_BLUE}"/><path d="M11 8h7l4 4v12H11z" fill="${NOTIFY_ON_BRAND}"/><path d="M15 13h4M15 16.5h4M15 20h2" stroke="${NOTIFY_BRAND_BLUE}" stroke-width="1.5" stroke-linecap="round"/></svg></span>`
  followTip.innerHTML = `<div class="lark-doc-follow-tip-preview"><div class="lark-doc-follow-tip-app">${followLogo}<span class="lark-doc-follow-tip-name">云文档助手</span><span class="lark-doc-follow-tip-tag">机器人</span></div><div class="lark-doc-follow-tip-feed">${followLogo}<div class="lark-doc-follow-tip-msg"><b>文档内容变更提醒</b><p><em>@李天天</em> 编辑了文档 <em>项目进展</em></p><span class="lark-doc-follow-tip-btn">查看变更详情</span></div></div></div><p class="lark-doc-follow-tip-desc">开启后，云文档助手将在文档更新时通知你，时刻掌握文档动态。</p>`
  const tipHost = () => options.host || el
  const hideFollowTip = () => { followTip.remove() }
  // 「添加快捷方式到」右侧 help 圆点的说明气泡：飞书是无箭头深色气泡，贴在圆点右侧，
  // 右边放不下时翻到左侧。尺寸按 2× 截图实测（264×36：12px 字 ×20 字 + 左右各 12 内衬）。
  const helpTip = document.createElement('div')
  helpTip.className = 'lark-doc-topbar-more-tip'
  helpTip.setAttribute('role', 'tooltip')
  const hideHelpTip = () => { helpTip.remove() }
  function showHelpTip(row) {
    const text = row?._item?.help || row?._item?.hint
    if (isDisposed() || !text || !row.isConnected) return
    helpTip.textContent = text
    if (helpTip.parentNode !== tipHost()) tipHost().appendChild(helpTip)
    // 锚在整行右缘而不是圆点上：飞书气泡的左缘正好落在面板右边线上（截图 x4 vs 面板 x0..3）。
    const rect = row.getBoundingClientRect(), box = helpTip.getBoundingClientRect()
    const right = rect.right + 2
    applyStyle(helpTip, {
      left: `${right + box.width > window.innerWidth - 8 ? Math.max(8, rect.left - box.width - 2) : right}px`,
      top: `${Math.max(8, Math.min(rect.top + rect.height / 2 - box.height / 2, window.innerHeight - box.height - 8))}px`,
    })
  }
  function showFollowTip(node) {
    if (isDisposed() || !node.isConnected) return
    followTip._owner = node
    if (followTip.parentNode !== tipHost()) tipHost().appendChild(followTip)
    const rect = node.getBoundingClientRect(), tip = followTip.getBoundingClientRect()
    applyStyle(followTip, {
      left: `${Math.max(8, rect.left - tip.width - 12)}px`,
      top: `${Math.max(8, Math.min(rect.top + rect.height / 2 - tip.height / 2, window.innerHeight - tip.height - 8))}px`,
      visibility: 'visible',
    })
  }
  // 飞书顶部正式消息条：`.ud__msg-manager--top` 单例 + 多条堆叠，条体是 outlined 绿底 + 16px
  // 实心圆对勾。真身截图两条上下排列、文案不同也各占一条，故这里用栈而不是替换单条。
  // 本层只按状态渲染，3s 自动消失的计时由 mixin / 宿主持有。
  const docToastHost = document.createElement('div')
  docToastHost.className = 'lark-doc-toast-stack'
  const docToastSvg = `<span class="lark-doc-doc-toast-icon" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="12" fill="${TOAST_SUCCESS_BORDER}"/><path d="m7 12.3 3.3 3.3L17 9" stroke="${NOTIFY_ON_BRAND}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`
  function makeDocToast({ text, tone = 'success' }) {
    const node = document.createElement('div')
    node.className = 'lark-doc-doc-toast'
    node.setAttribute('role', 'status')
    node.dataset.tone = tone
    if (tone === 'info' || tone === 'brand') node.appendChild(iconNode('info', 16, 'lark-doc-doc-toast-icon'))
    else node.innerHTML = docToastSvg
    const label = document.createElement('span')
    label.className = 'lark-doc-doc-toast-text'
    label.textContent = text
    node.appendChild(label)
    return node
  }
  // 旧契约（单条 `docToast` state 字符串）仍由 update() 驱动；新栈容纳连续多条。
  let docToastTextValue = ''
  const refs = options.refs || {}
  Object.assign(refs, { createMenu, createMenuList: createList, topbarMoreMenu: moreMenu, topbarMoreSubmenu: submenu })
  const menuDocument = el.ownerDocument
  const moreTriggerNode = options.moreTriggerNode
  function dismissMore(restoreFocus = false) {
    if (isDisposed() || !moreMenu.isConnected) return
    hideFollowTip(); hideHelpTip(); widthTooltip.hide()
    watchDownloadPointer(null)
    cancelDownloadFade()
    options.setMoreDismissed(true)
    moreMenu.remove()
    if (!menus.children.length) menus.remove()
    if (activeMoreMenus.get(menuDocument) === moreMenu) activeMoreMenus.delete(menuDocument)
    setAttr(mobileButton, 'aria-expanded', String(options.getMobileOpen()))
    setAttr(moreButton, 'aria-expanded', 'false')
    call('closeTopbarMore')
    if (restoreFocus && moreTriggerNode().isConnected) moreTriggerNode().focus({ preventScroll: true })
  }
  function closeMoreLevel(closeFocusedDownload = true) {
    const state = options.readState()
    clearTimeout(submenuHover)
    const canReturnLevel = state.compactHeader && (state.topbarMoreSubmenu === 'width' || menuDocument.defaultView.innerWidth > 760)
    if (!canReturnLevel || !state.topbarMoreSubmenu || !submenu.isConnected ||
        (closeFocusedDownload && state.topbarMoreSubmenu === 'download' && submenu.contains(submenu.getRootNode().activeElement))) {
      dismissMore(true)
      return
    }
    const parent = moreList.querySelector('[aria-haspopup="menu"][aria-expanded="true"]')
    clearDownloadLeave()
    call('closeTopbarMoreSubmenu')
    const focus = parent?.isConnected && !parent.disabled ? parent : moreMenu
    focus.focus({ preventScroll: true })
  }
  const closeMoreOutside = event => {
    if (event.target.closest?.('dialog[open]')) return
    if (createMenu.isConnected && !createMenu.contains(event.target) && !createButton.contains(event.target) && !mobileButton.contains(event.target)) call('closeCreateMenu')
    if (!moreMenu.contains(event.target) && !moreTriggerNode().contains(event.target)) dismissMore()
  }
  const closeMoreEscape = event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
    if (event.currentTarget !== moreButton && activeMoreMenus.get(menuDocument) !== moreMenu) return
    const owner = el.closest('.lark-doc'), targetOwner = event.target.closest?.('.lark-doc')
    if (targetOwner && targetOwner !== owner) return
    if (!moreMenu.contains(event.target) && event.target.closest?.('dialog[open], [role="dialog"], [role="listbox"]')) return
    if (!moreMenu.isConnected) return
    event.preventDefault(); event.stopPropagation(); closeMoreLevel()
  }
  moreMenu.addEventListener('focusin', () => { if (!isDisposed() && moreMenu.isConnected) activeMoreMenus.set(menuDocument, moreMenu) })
  moreButton.addEventListener('keydown', closeMoreEscape)
  menuDocument.addEventListener('pointerdown', closeMoreOutside)
  menuDocument.addEventListener('keydown', closeMoreEscape)
  const reposition = () => { if (submenu.isConnected) call('positionTopbarMoreSubmenu') }
  moreList.addEventListener('scroll', reposition)
  const shortcuts = document.createElement('div'), shortcutNodes = new Map()
  shortcuts.className = 'lark-doc-mobile-shortcuts'; shortcuts.setAttribute('aria-label', '文档快捷操作')
  const shortcutDefinitions = [['share', '分享', 'share-link'], ['ai', '问问AI', 'sparkle'], ['add-navigation', '添加到导航栏', 'outline'], ['floating-window', '浮窗', 'copy'], ['move', '移动到', 'move-down'], ['pin', '置顶', 'outline'], ['favorite', '收藏', 'sparkle'], ['offline', '离线使用', 'rev-next'], ['shortcut', '快捷方式', 'link']]
  function syncShortcuts(state) {
    const on = state.referenceMobileMenu === true && window.matchMedia?.('(max-width:760px) and (pointer:coarse)').matches
    if (!on) { shortcuts.remove(); return }
    const rows = state.topbarMoreRows || []
    for (const [id, label, icon] of shortcutDefinitions) {
      let node = shortcutNodes.get(id)
      if (!node) {
        node = document.createElement('button'); node.type = 'button'; node.dataset.shortcut = id
        node.append(iconNode(icon, 24), document.createElement('span'), document.createElement('small'))
        node.addEventListener('click', event => {
          if (isDisposed() || !node.isConnected || node.disabled) return
          if (id === 'share') call('openMembers', event)
          else if (node._item) call('topbarMoreItem', node._item, event)
          else call('mobileHostAction', id)
        })
        shortcutNodes.set(id, node); shortcuts.appendChild(node)
      }
      node._item = rows.map(row => row.item || row).find(item => item.id === id) || null
      node.disabled = id === 'share' ? state.membersEnabled !== true : node._item ? node._item.enabled === false || node._item.disabled === true : state.mobileShortcutCapabilities?.[id] !== true
      node.querySelector('span:not(.lark-doc-icon)').textContent = node._item?.label || label
      node.querySelector('small').textContent = node.disabled ? '暂不可用' : ''
      node.title = node.disabled ? `${label}服务尚未配置或当前不可用` : label
    }
    if (shortcuts.parentNode !== moreMenu) moreMenu.insertBefore(shortcuts, moreList)
  }
  const menuRows = new Map()
  let createChildrenOpen = false, submenuHover, widthLeave
  function showImport(open) {
    if (createChildrenOpen === open || isDisposed()) return
    createChildrenOpen = open
    update()
  }
  createMenu.addEventListener('mouseleave', () => {
    if (createList.tagName === 'UL' && !createChildren.contains(menuDocument.activeElement)) showImport(false)
  })
  let downloadTrigger, downloadLeave, downloadFade
  function clearDownloadLeave() {
    clearTimeout(downloadLeave)
    downloadLeave = undefined
  }
  function cancelDownloadFade() {
    if (!downloadFade) return
    downloadFade.cancel()
    downloadFade = null
    submenu.inert = false
  }
  function onDownloadPointer(event) {
    if (event.pointerType !== 'mouse' || (event.type === 'pointerout' && event.relatedTarget)) return
    if (event.type === 'pointermove') {
      const { clientX: x, clientY: y } = event
      const root = moreMenu.getRootNode()
      const hit = event.target === root.host ? root.elementFromPoint?.(x, y) : event.target
      if (downloadTrigger.contains(hit) || submenu.contains(hit)) return clearDownloadLeave()
      // Bridge only the space between the two menus, including the row's extra bottom pixel.
      const row = downloadTrigger.getBoundingClientRect(), panel = submenu.getBoundingClientRect()
      const between = (x >= row.right && x < panel.left) || (x >= panel.right && x < row.left)
      if (between && y >= Math.max(row.top, panel.top) && y < Math.min(row.bottom + 1, panel.bottom)) return clearDownloadLeave()
    }
    if (downloadLeave !== undefined) return
    downloadLeave = setTimeout(() => {
      downloadLeave = undefined
      if (isDisposed() || !downloadTrigger?.isConnected || submenu.contains(submenu.getRootNode().activeElement)) return
      const state = options.readState()
      if (!state.topbarMoreOpen || state.topbarMoreSubmenu !== 'download') return
      if (submenu.animate && !menuDocument.defaultView.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        submenu.inert = true
        const fade = downloadFade = submenu.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'ease-out', fill: 'forwards' })
        fade.onfinish = () => {
          if (downloadFade !== fade) return
          cancelDownloadFade()
          update()
        }
      }
      call('closeTopbarMoreSubmenu')
    }, 100)
  }
  function watchDownloadPointer(trigger) {
    if (trigger === downloadTrigger) return
    downloadTrigger = trigger
    clearDownloadLeave()
    if (trigger) {
      menuDocument.addEventListener('pointermove', onDownloadPointer, true)
      menuDocument.addEventListener('pointerout', onDownloadPointer, true)
    } else {
      menuDocument.removeEventListener('pointermove', onDownloadPointer, true)
      menuDocument.removeEventListener('pointerout', onDownloadPointer, true)
    }
  }
  function leaveWidthCards(event) {
    const state = options.readState()
    if (event.pointerType !== 'mouse' || !state.compactHeader || state.topbarMoreSubmenu !== 'width' ||
      !submenu.classList.contains('is-width-cards')) return
    clearTimeout(widthLeave)
    const row = moreList.querySelector('[data-topbar-more-id="width"]')
    if (submenu.contains(event.relatedTarget) || row?.contains(event.relatedTarget)) return
    widthLeave = setTimeout(() => {
      if (moreMenu.isConnected && options.readState().topbarMoreSubmenu === 'width' &&
        !submenu.matches(':hover') && !row?.matches(':hover') && !submenu.contains(submenu.getRootNode().activeElement)) {
        call('closeTopbarMoreSubmenu')
      }
    }, 300)
  }
  submenu.addEventListener('pointerenter', () => clearTimeout(widthLeave))
  submenu.addEventListener('pointerleave', leaveWidthCards)
  ;[createMenu, moreMenu, submenu].forEach(menu => {
    menu.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
        event.preventDefault()
        event.stopPropagation()
        if (menu !== createMenu) closeMoreLevel()
        else if (createChildrenOpen && createChildren.contains(event.target)) {
          createChildrenOpen = false; update()
          createList.querySelector('[data-create-menu-id="import"]')?.focus()
        } else if (createList.tagName === 'UL') showImport(false)
        else { call('closeCreateMenu'); (window.innerWidth <= 760 ? mobileButton : createButton).focus() }
        return
      }
      const horizontalKey = ['ArrowLeft', 'ArrowRight'].includes(event.key) && !event.isComposing && event.keyCode !== 229 &&
        !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
      if (horizontalKey && moreMenu.classList.contains('is-compact-document-menu')) {
        const download = menu === moreMenu && event.key === 'ArrowRight' && event.target.closest('[data-topbar-more-id="download"]:not(:disabled)')
        const leavingDownload = menu === submenu && event.key === 'ArrowLeft' && options.readState().topbarMoreSubmenu === 'download'
        if (download || leavingDownload) {
          event.preventDefault()
          event.stopPropagation()
          if (leavingDownload) closeMoreLevel(false)
          else if (download.getAttribute('aria-expanded') === 'true') submenu.querySelector('button:not(:disabled)')?.focus()
          else download.click()
          return
        }
      }
      const horizontal = horizontalKey && menu === submenu && submenu.classList.contains('is-width-cards')
      if (!horizontal && !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      event.stopPropagation()
      const list = menu === moreMenu ? moreList : menu === createMenu && createChildren.contains(event.target) ? createChildren : menu === createMenu ? createList : menu
      const items = [...list.querySelectorAll('button:not(:disabled), li[role="menuitem"][aria-disabled="false"]')]
      if (!items.length) return
      event.preventDefault()
      const index = items.indexOf(menu.getRootNode().activeElement)
      const step = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + step + items.length) % items.length
      items[next].focus()
    })
  })
  function updateMenu(parent, entries, kind, state) {
    const widthCards = kind === 'sub' && submenu.classList.contains('is-width-cards')
    const mainList = kind === 'create' && parent.tagName === 'UL'
    const children = entries.map((entry, index) => {
      const item = entry.item || entry
      const card = widthCards && entry.kind !== 'divider' && entry.kind !== 'group'
      const id = `${entry.kind === 'status' ? 'status' : kind}:${item.id || index}:${item.value ?? ''}`
      const key = mainList ? 'desktop-' + id : id
      let node = menuRows.get(key)
      if (!node) {
        const interactive = !['divider', 'group', 'status'].includes(entry.kind)
        node = document.createElement(mainList ? 'li' : interactive ? 'button' : 'div')
        if (mainList) node.addEventListener('mouseenter', () => showImport(!!node._item.children && !node.disabled))
        if (interactive) {
          if (mainList) node.addEventListener('keydown', event => {
            if (event.isComposing || event.keyCode === 229 || !['Enter', ' '].includes(event.key)) return
            event.preventDefault()
            node.click()
          })
          else node.type = 'button'
          node.setAttribute('role', 'menuitem')
          node.addEventListener('click', event => {
            clearTimeout(submenuHover)
            if (node.disabled || !node.isConnected) return
            if (kind === 'more' && node._item.id === 'request-edit') {
              dismissMore()
              options.openEditRequest?.()
              return
            }
            if (kind === 'more' && node._item.id === 'download') clearDownloadLeave()
            if (kind === 'create' && node._item.children) {
              showImport(mainList || !createChildrenOpen)
              if (createChildrenOpen) createChildren.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })
            } else call(kind.startsWith('create') ? 'createMenuItem' : kind === 'more' ? 'topbarMoreItem' : 'topbarMoreSubmenuItem', node._item, event)
          })
          if (kind === 'more') {
            node.addEventListener('mouseenter', () => { if (!options.readState().compactHeader) call('hoverTopbarMoreItem', node._item) })
            node.addEventListener('mouseenter', () => { if (node._item?.id === 'follow' && !node.disabled) showFollowTip(node) })
            node.addEventListener('mouseleave', hideFollowTip)
            node.addEventListener('focus', () => { if (node._item?.id === 'follow' && !node.disabled) showFollowTip(node) })
            node.addEventListener('blur', hideFollowTip)
            node.addEventListener('mouseenter', () => { if (!node.disabled) showHelpTip(node) })
            node.addEventListener('mouseleave', hideHelpTip)
            node.addEventListener('focus', () => { if (!node.disabled) showHelpTip(node) })
            node.addEventListener('blur', hideHelpTip)
            node.addEventListener('pointerenter', event => {
              if (!options.readState().compactHeader || event.pointerType !== 'mouse' || node._item.kind !== 'submenu' || node.disabled) return
              if (node._item.id === 'width') clearTimeout(widthLeave)
              clearTimeout(submenuHover)
              submenuHover = setTimeout(() => {
                if (node.isConnected && !node.disabled && node.getAttribute('aria-expanded') !== 'true') call('topbarMoreItem', node._item, { detail: 1 })
              }, 450)
            })
            node.addEventListener('pointerleave', event => {
              clearTimeout(submenuHover)
              if (node._item.id === 'width') leaveWidthCards(event)
            })
          }
        }
        menuRows.set(key, node)
      }
      node._item = item
      node.className = entry.kind === 'divider' ? (kind === 'create' ? 'lark-doc-create-menu-divider' : 'lark-doc-topbar-more-divider') : entry.kind === 'group' ? 'lark-doc-create-menu-group' : card ? 'lark-doc-topbar-more-width-card' : kind.startsWith('create') ? 'lark-doc-create-menu-item' : kind === 'sub' ? 'lark-doc-topbar-more-submenu-item' : 'lark-doc-topbar-more-item'
      if (entry.kind === 'status') node.className = 'lark-doc-topbar-more-status'
      const label = entry.kind === 'divider' ? '' : item.label
      // 卡片的线宽 / 末线右缩 / 图标内衬都是数据，进签名 —— 几何变了要重建线节点。
      const renderLabel = card
        ? `${label}|width-card|${(item.lines || []).join(' ')}|${item.tailInset || 0}|${item.iconPad || 0}`
        : `${label}|${item.icon || ''}|${item.arrow || item.affordance || ''}|${item.help || ''}`
      if (node._renderLabel !== renderLabel) {
        node._renderLabel = renderLabel
        node.textContent = ''
        const text = document.createElement('span')
        text.className = kind === 'create' ? 'lark-doc-create-menu-label' : 'lark-doc-topbar-more-item-label'
        text.textContent = label || ''
        node.appendChild(text)
        if (card) {
          // 线形预览：4 条**无文本** div —— 子面板单测靠 `button.textContent === label` 定位行，
          // 线里塞文案会让定位全部失配。宽度/末线缩进走 style，颜色随 `[aria-checked]` 走 CSS。
          const preview = document.createElement('span')
          preview.className = 'lark-doc-topbar-more-width-card-icon'
          preview.setAttribute('aria-hidden', 'true')
          if (item.iconPad) preview.style.padding = `0 ${item.iconPad}px`
          const lines = item.lines || []
          lines.forEach((lineWidth, lineIndex) => {
            const line = document.createElement('span')
            line.className = 'lark-doc-topbar-more-width-card-line'
            line.style.width = `${lineWidth}px`
            // 末线比前三条短，用 margin-right 把「末线 + 缩进」补回前三条的宽度，
            // 于是居中后左缘仍与首线对齐（实测 20+4 / 28+6 / 38+12）。
            if (lineIndex === lines.length - 1 && item.tailInset) line.style.marginRight = `${item.tailInset}px`
            preview.appendChild(line)
          })
          node.prepend(preview)
        } else if ((mainList || node.tagName === 'BUTTON') && item.icon) {
          const icon = document.createElement('span')
          icon.className = kind === 'create' ? 'lark-doc-create-menu-icon' : 'lark-doc-topbar-more-item-icon'
          if (mainList) {
            icon.classList.toggle('is-solid', !['board', 'mindmap', 'flow', 'import'].includes(item.id))
            icon.style.setProperty('--create-color', 'var(--ld-create-' + item.id + ', ' + item.iconColor + ')')
          } else icon.style.color = item.iconColor || ''
          icon.appendChild(iconNode(item.icon, mainList && !icon.classList.contains('is-solid') ? 20 : 16, '', TOPBAR_MENU_ICONS))
          node.prepend(icon)
        }
        if (item.affordance === 'arrow' || item.arrow) {
          const arrow = document.createElement('span')
          arrow.className = kind === 'create' ? 'lark-doc-create-menu-arrow' : 'lark-doc-topbar-more-item-arrow'
          arrow.setAttribute('aria-hidden', 'true')
          arrow.appendChild(iconNode(kind === 'create' ? 'chevron-right' : 'menu-arrow', kind === 'create' ? 13 : 12, '', TOPBAR_MENU_ICONS))
          node.appendChild(arrow)
        }
        // help 圆点排在箭头之后（互斥：带 help 的项都不是 submenu）。
        if (kind === 'more' && item.help) {
          const help = document.createElement('span')
          help.className = 'lark-doc-topbar-more-item-help'
          help.setAttribute('aria-hidden', 'true')
          help.appendChild(iconNode('menu-help', 14))
          node.appendChild(help)
        }
      }
      if (entry.kind === 'divider') node.setAttribute('role', 'separator')
      if (entry.kind === 'group' && !mainList) node.setAttribute('role', 'presentation')
      if (entry.kind === 'status') node.setAttribute('role', 'status')
      if (node.tagName === 'BUTTON' || (mainList && entry.kind === 'item')) {
        node.classList.toggle('is-submenu', item.kind === 'submenu')
        node.classList.toggle('is-switch', item.kind === 'switch')
        setAttr(node, 'data-create-menu-id', kind.startsWith('create') ? item.id : null)
        const parentItem = (state.topbarMoreRows || []).find(row => row.item?.id === state.topbarMoreSubmenu)?.item
        node.disabled = item.enabled === false || item.disabled === true || (kind === 'create' && !!state.readonly) || (kind === 'sub' && parentItem?.enabled === false)
        if (item.id === 'follow' && (node.disabled || item.kind !== 'switch')) hideFollowTip()
        // 卡片是 56 宽的固定格子：行内联的 100% 宽度会把它撑满面宽，必须让给 CSS。
        if (mainList) {
          node.tabIndex = node.disabled ? -1 : 0
          setAttr(node, 'title', item.id === 'wiki' ? '新建知识库' : null)
        } else if (kind !== 'create-child') node.title = card ? '' : (item.title || item.label || '')
        node.classList.toggle('is-disabled', node.disabled)
        node.style.width = card ? '' : '100%'
        node.style.textAlign = card ? '' : 'left'
        setAttr(node, 'aria-disabled', String(node.disabled))
        setAttr(node, 'aria-description', node.disabled ? null : item.hint || null)
        setAttr(node, 'data-topbar-more-id', kind === 'more' ? item.id : null)
        const capability = options.capabilities[kind === 'sub' ? state.topbarMoreSubmenu : item.id]
        setAttr(node, 'data-capability', capability || null)
        setAttr(node, 'aria-haspopup', item.kind === 'submenu' || item.children ? 'menu' : null)
        setAttr(node, 'aria-expanded', item.children ? String(createChildrenOpen) : item.kind === 'submenu' ? String(state.topbarMoreSubmenu === item.id) : null)
        if (item.kind === 'personal-preference') {
          node.setAttribute('role', 'menuitem')
          setAttr(node, 'aria-checked', null)
        } else if (item.kind !== 'switch' && typeof item.checked === 'boolean') {
          node.setAttribute('role', 'menuitemradio')
          setAttr(node, 'aria-checked', String(item.checked))
        }
        if (item.kind === 'switch') {
          node.setAttribute('role', 'menuitemcheckbox')
          const checked = typeof item.checked === 'boolean' ? item.checked : item.id === 'show-author' ? !!state.topbarMoreShowAuthor : !!state.topbarMoreOffline
          setAttr(node, 'aria-checked', String(checked))
          let toggle = node.querySelector('.lark-doc-topbar-more-switch')
          if (!toggle) {
            toggle = document.createElement('span')
            toggle.className = 'lark-doc-topbar-more-switch'
            toggle.setAttribute('aria-hidden', 'true')
            const thumb = document.createElement('span')
            thumb.className = 'lark-doc-topbar-more-switch-handler'
            toggle.appendChild(thumb)
            node.appendChild(toggle)
          }
          toggle.classList.toggle('is-on', checked)
        }
      }
      return { node, on: true }
    })
    syncChildren(parent, widthCards ? [{ node: widthTip, on: true }, ...children] : children)
  }

  function update() {
    if (isDisposed()) return
    const state = options.readState(), visible = state.headerVisible !== false
    if (!state.topbarMoreOpen) { hideFollowTip(); hideHelpTip() }
    // 兼容两种入参：新栈 `docToasts`（多条）与旧单条 `docToast`。
    const toastItems = Array.isArray(state.docToasts) && state.docToasts.length
      ? state.docToasts
      : (state.docToast ? [{ text: state.docToast, id: 'legacy' }] : [])
    const toastSignature = toastItems.map(item => `${item.id}:${item.tone}:${item.text}`).join('|')
    if (toastSignature !== docToastTextValue) {
      docToastTextValue = toastSignature
      replaceChildren(docToastHost, ...toastItems.map(makeDocToast))
    }
    if (toastItems.length) {
      if (docToastHost.parentNode !== tipHost()) tipHost().appendChild(docToastHost)
    } else if (docToastHost.parentNode) docToastHost.remove()
    const desktopSource = state.compactHeader === true && !state.versionPreview && window.innerWidth > 760
    const showMore = visible && !!state.topbarMoreOpen && !options.getMoreDismissed()
    const fadingDownload = downloadFade && desktopSource && showMore && !state.topbarMoreSubmenu
    if (!fadingDownload) cancelDownloadFade()
    const versionCreate = state.compactHeader === true && !!state.versionPreview && window.innerWidth > 760 && state.hostCreateEnabled === true
    const createOpen = state.createMenuOpen && (versionCreate || (!state.readonly && (!state.compactHeader || desktopSource || window.innerWidth <= 760)))
    moreMenu.classList.toggle('is-compact-document-menu', desktopSource)
    createMenu.classList.toggle('is-compact-document-menu', desktopSource || versionCreate)
    if (!createOpen || !visible || state.readonly) createChildrenOpen = false
    const moreWasOpen = moreMenu.isConnected
    const focusCreate = !createMenu.isConnected && menuDocument.activeElement === createButton
    const width = state.topbarMoreSubmenu === 'width'
    const widthCards = width && (!state.compactHeader || menuDocument.defaultView.innerWidth > 760)
    submenu.classList.toggle('is-width-settings', width && !widthCards)
    submenu.classList.toggle('is-width-cards', widthCards)
    if (!state.topbarMoreOpen || !widthCards) widthTooltip.hide()
    const desktopCreate = desktopSource && state.headerCreate === true
    if (desktopCreate !== (createList.tagName === 'UL')) {
      const list = document.createElement(desktopCreate ? 'ul' : 'div')
      list.className = createList.className
      createList.replaceWith(list)
      createList = refs.createMenuList = list
      const target = desktopCreate ? list : createMenu
      setAttr(createMenu, 'role', null)
      setAttr(createMenu, 'aria-label', null)
      target.setAttribute('role', 'menu')
      target.setAttribute('aria-label', '新建')
      createChildrenOpen = false
    }
    createMenu.classList.toggle('is-header-create', desktopCreate)
    const createRows = state.createMenuRows || []
    const upload = createRows.find(row => row.children)
    if (!upload || upload.enabled === false) createChildrenOpen = false
    const listRows = desktopCreate ? createRows.flatMap(row => row.kind === 'group' || row.id === 'import'
      ? [{ kind: 'divider', id: 'before-' + row.id }, row] : [row]) : createRows
    updateMenu(createList, listRows, 'create', versionCreate ? { ...state, readonly: false } : state)
    const children = upload?.children
    if (createChildrenOpen && children) updateMenu(createChildren, children, 'create-child', state)
    mountNode(createMenu, createChildren, createChildrenOpen && !!children)
    const waitingForRows = moreList.children.length === 0 && menuDocument.activeElement === moreMenu
    const rows = state.topbarMoreRows || []
    updateMenu(moreList, state.requestEdit && window.innerWidth > 760 && !state.versionPreview?.open && !state.translationMode?.open ? [{ id: 'request-edit', label: '申请编辑权限' }, ...rows] : rows, 'more', state)
    if (showMore && waitingForRows) moreList.querySelector('button:not(:disabled):not([aria-disabled="true"])')?.focus({ preventScroll: true })
    syncShortcuts(state)
    if (!fadingDownload) setAttr(submenu, 'aria-label', `更多-${state.topbarMoreSubmenu || ''}`)
    const active = menuDocument.activeElement
    const focusedTrash = desktopSource && active?._item?.id === 'version-trash' && submenu.contains(active)
    const entries = state.topbarMoreSubmenuItems || []
    const savedVersions = (state.compactHeader === true && state.topbarMoreSubmenu === 'saved-versions') ||
      (state.topbarMoreSubmenu === 'view-versions' && entries.some(item => item.id === 'version-trash'))
    submenu.classList.toggle('is-saved-versions-menu', savedVersions)
    if (savedVersions) {
      const footer = entries.filter(entry => entry.id === 'version-trash')
      updateMenu(savedVersionsList, entries.filter(entry => entry.id !== 'version-trash'), 'sub', state)
      updateMenu(savedVersionsFooter, footer, 'sub', state)
      syncChildren(submenu, [
        { node: savedVersionsList, on: true }, { node: savedVersionsDivider, on: footer.length > 0 },
        { node: savedVersionsFooter, on: footer.length > 0 },
      ])
    } else if (!fadingDownload) updateMenu(submenu, entries, 'sub', state)
    applyStyle(createMenu, Object.fromEntries(Object.entries(state.createMenuStyle || {}).map(([key, value]) => [key, typeof value === 'number' ? `${value}px` : value])))
    applyStyle(moreMenu, Object.fromEntries(Object.entries(state.topbarMoreStyle || {}).map(([key, value]) => [key, typeof value === 'number' ? `${value}px` : value])))
    applyStyle(submenu, Object.fromEntries(Object.entries(state.topbarMoreSubmenuStyle || {}).map(([key, value]) => [key, typeof value === 'number' ? `${value}px` : value])))
    const showSubmenu = !!state.topbarMoreSubmenu && !!entries.length
    mountNode(moreMenu, submenu, fadingDownload || showSubmenu)
    syncChildren(menus, [
      { node: createMenu, on: visible && !!createOpen },
      { node: moreMenu, on: showMore },
    ])
    if (options.host) mountNode(options.host, menus, menus.children.length > 0)
    if (desktopCreate && focusCreate && createMenu.isConnected) createList.querySelector('[aria-disabled="false"]')?.focus({ preventScroll: true })
    watchDownloadPointer(desktopSource && showMore && showSubmenu && state.topbarMoreSubmenu === 'download'
      ? moreList.querySelector('[data-topbar-more-id="download"]') : null)
    if (focusedTrash && !active.isConnected && moreMenu.isConnected) {
      const trigger = moreList.querySelector('[aria-haspopup="menu"][aria-expanded="true"]:not(:disabled)')
      ;(trigger || moreMenu).focus({ preventScroll: true })
    }
    if (moreMenu.isConnected && !moreWasOpen) {
      activeMoreMenus.set(menuDocument, moreMenu)
      if (options.canFocusOnOpen?.() !== false) (moreList.querySelector('button:not(:disabled):not([aria-disabled="true"])') || moreMenu).focus({ preventScroll: true })
    } else if (!moreMenu.isConnected && activeMoreMenus.get(menuDocument) === moreMenu) activeMoreMenus.delete(menuDocument)
  }
  function destroy() {
    if (destroyed) return
    destroyed = true
    clearTimeout(submenuHover)
    clearTimeout(widthLeave)
    watchDownloadPointer(null)
    cancelDownloadFade()
    widthTooltip.destroy()
    moreButton.removeEventListener('keydown', closeMoreEscape)
    menuDocument.removeEventListener('pointerdown', closeMoreOutside)
    menuDocument.removeEventListener('keydown', closeMoreEscape)
    moreList.removeEventListener('scroll', reposition)
    if (activeMoreMenus.get(menuDocument) === moreMenu) activeMoreMenus.delete(menuDocument)
    menus.remove(); followTip.remove(); helpTip.remove(); docToastHost.remove()
    menuRows.clear(); shortcutNodes.clear(); shortcuts.remove()
    ;['createMenu', 'createMenuList', 'topbarMoreMenu', 'topbarMoreSubmenu'].forEach(key => {
      if ([createMenu, createList, moreMenu, submenu].includes(refs[key])) delete refs[key]
    })
  }
  return { el: menus, update, destroy }
}
