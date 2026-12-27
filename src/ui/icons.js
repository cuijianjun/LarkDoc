/**
 * 工具栏 SVG 图标库：16×16、stroke 使用 currentColor（自动跟随激活态变色）、
 * 圆角线帽，风格对齐飞书扁平线性图标。由 `src/ui/icon.js` 统一渲染，禁止直接内嵌
 * 到模板字符串里拼 HTML。
 */
// 多色图标资源（唯一不用 currentColor 的地方）走色板常量表，见 palette.js（T0-04）。
import { ICON_PALETTE } from './palette'

const S = 'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"'
export const wrap = (inner, extra = '') => `<svg ${S} ${extra}>${inner}</svg>`

export const ICONS = {
  'share-embed-compass': '<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="8" cy="8" r="6.75" stroke="currentColor" stroke-width="1.25"/><path d="m11.15 4.85-1.94 4.36-4.36 1.94 1.94-4.36 4.36-1.94Z" fill="currentColor"/></svg>',
  'horizontal-rule': wrap('<path d="M2 8h12"/><path d="M2 3h3M7 3h3M12 3h2M2 13h3M7 13h3M12 13h2"/>'),
  // ---- 顶栏、侧栏和搜索共用的菜单图标 ----
  // 取飞书 Web 包的图标 path 原文（`data-icon` 名字标在右边），24 视图、fill:currentColor，
  // 用 `<lark-doc-icon>` 容器缩到 16px 渲染。一级项逐个用 16px 截图做过墨迹重合度校验
  // （IoU ≥ 0.98）；`menu-history` / `menu-admin-setting` / `menu-report` 直接从
  // web-scripts 的 `HistoryOutlined` / `AdminSettingOutlined` / `WarnReportOutlined` 原路径抄。
  'menu-pin': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.32 1.5c-.625 0-1.022.478-1.022 1.03 0 .534.487.973 1.022.97l1.692.003v4.526c0 .134-.113.264-.208.36l-4.156 4.77a.508.508 0 0 0-.147.358l-.001.803a1 1 0 0 0 1.01 1.012l6.482.001.007 6.6a1 1 0 0 0 1 .998h.021a1 1 0 0 0 1-1v-6.597l6.48-.002c.55 0 1-.452.999-1.012l.001-.804a.51.51 0 0 0-.15-.36l-4.144-4.769c-.092-.092-.186-.221-.186-.356V3.505l1.69-.005c.71 0 1.024-.603 1.024-.98 0-.616-.484-1.02-1.024-1.02H6.32Zm3.737 2.002L14.06 3.5l.006 5.419 3.826 4.416-11.698-.003L10.06 8.9l-.003-5.398Z" fill="currentColor"/></svg>',  // ChatPinOutlined
  'menu-template': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M19.482 14.763a1.99 1.99 0 0 0 .627-.998l2.07-7.727a2 2 0 0 0-1.414-2.45l-7.727-2.07a2 2 0 0 0-2.45 1.414L9.421 7.289a6.5 6.5 0 1 0-1.62 12.705C7.799 21.038 8.635 22 9.804 22h10.392c1.54 0 2.502-1.667 1.732-3l-2.446-4.237Zm.766-9.243-1.935 7.219L16.733 10c-.77-1.333-2.695-1.333-3.465 0l-.966 1.673-1.852-.496 2.07-7.728 7.728 2.071ZM8.75 17.824A4.505 4.505 0 0 1 3 13.5a4.5 4.5 0 0 1 5.903-4.277l-.385 1.436a2 2 0 0 0 1.414 2.45l1.335.357-2.516 4.358ZM15 11l5.196 9H9.804L15 11Z" fill="currentColor"/></svg>',  // TemplateOutlined
  'menu-translate': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M18.656 9.5h1.47a8.504 8.504 0 0 0-16.252 0H1.799c1.122-4.592 5.264-8 10.201-8 4.938 0 9.079 3.408 10.2 8h1.644a.16.16 0 0 1 .156.162.166.166 0 0 1-.046.115l-2.539 2.652a.226.226 0 0 1-.33 0l-2.54-2.652a.167.167 0 0 1 0-.23.152.152 0 0 1 .11-.047Zm-13.312 5h-1.47a8.504 8.504 0 0 0 16.252 0h2.075c-1.122 4.592-5.264 8-10.201 8s-9.079-3.408-10.2-8H.155a.152.152 0 0 1-.11-.048.168.168 0 0 1 0-.23l2.539-2.65a.226.226 0 0 1 .33 0l2.54 2.65a.169.169 0 0 1 .045.116.16.16 0 0 1-.156.162Z" fill="currentColor"/><path d="M13.015 7.5H11.01l-3.51 9h2.016l1.025-2.484H13.4l1.116 2.484H16.5l-3.485-9ZM12.93 12h-1.873l.958-2.52.915 2.52Z" fill="currentColor"/></svg>',  // TranslateOutlined
  'menu-versions': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M5 3h14v6.5h2V3a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v18a2 2 0 0 0 2 2h5v-2H5V3Z" fill="currentColor"/><path d="M7 7.5a1 1 0 0 1 1-1h8a1 1 0 1 1 0 2H8a1 1 0 0 1-1-1ZM8 11a1 1 0 1 0 0 2h2.5a1 1 0 1 0 0-2H8Zm10 4.5a1 1 0 1 0-2 0V18a1 1 0 0 0 1 1h2.5a1 1 0 1 0 0-2H18v-1.5Z" fill="currentColor"/><path d="M17.5 24a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Zm0-2a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Z" fill="currentColor"/></svg>',  // OperationrecordOutlined
  'menu-permission': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="m4.328 19.734-.31-.34a10.91 10.91 0 0 1-2.386-4.146l-.135-.436L3.545 12 1.497 9.188l.135-.436a10.91 10.91 0 0 1 2.385-4.147l.311-.339 3.442.377 1.398-3.187.448-.101A10.843 10.843 0 0 1 12 1.09c.809 0 1.607.089 2.384.264l.448.1 1.398 3.188 3.442-.377.31.34a10.91 10.91 0 0 1 2.386 4.146l.135.436L20.455 12l2.048 2.812-.135.436a10.91 10.91 0 0 1-2.385 4.147l-.311.339-3.442-.377-1.398 3.187-.448.101a10.848 10.848 0 0 1-4.768 0l-.448-.1-1.398-3.188-3.442.377Zm3.485-2.21a1.488 1.488 0 0 1 1.525.881l1.12 2.554a9.05 9.05 0 0 0 3.084 0l1.12-2.554a1.488 1.488 0 0 1 1.524-.881l2.755.3c.665-.8 1.19-1.71 1.547-2.69l-1.644-2.258a1.488 1.488 0 0 1 0-1.752l1.644-2.258a9.091 9.091 0 0 0-1.547-2.69l-2.755.3a1.488 1.488 0 0 1-1.524-.881l-1.12-2.554a9.053 9.053 0 0 0-3.084 0l-1.12 2.554a1.488 1.488 0 0 1-1.525.881l-2.754-.3a9.09 9.09 0 0 0-1.548 2.69l1.645 2.258c.38.522.38 1.23 0 1.752l-1.644 2.258c.358.98.882 1.89 1.547 2.69l2.754-.3ZM12 16.545c-2.502 0-4.528-2.036-4.528-4.545 0-2.51 2.026-4.545 4.528-4.545S16.528 9.49 16.528 12 14.502 16.545 12 16.545Zm0-1.818c1.496 0 2.71-1.22 2.71-2.727A2.719 2.719 0 0 0 12 9.273 2.719 2.719 0 0 0 9.29 12 2.719 2.719 0 0 0 12 14.727Z" fill="currentColor"/></svg>',  // SettingOutlined
  'menu-info': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0 2C5.925 23 1 18.075 1 12S5.925 1 12 1s11 4.925 11 11-4.925 11-11 11Zm-1-7.5v-4a1 1 0 1 1 0-2h1.004c.55 0 .998.445.998.996.003 1.668-.002 3.336-.002 5.004h.5a1 1 0 1 1 0 2h-3a1 1 0 1 1 0-2h.5Zm1-7a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z" fill="currentColor"/></svg>',  // InfoOutlined
  'menu-more': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M5.5 11.75a1.75 1.75 0 1 1-3.5 0 1.75 1.75 0 0 1 3.5 0Zm8.225 0a1.75 1.75 0 1 1-3.5 0 1.75 1.75 0 0 1 3.5 0Zm8.275 0a1.75 1.75 0 1 1-3.5 0 1.75 1.75 0 0 1 3.5 0Z" fill="currentColor"/></svg>',  // MoreOutlined
  'menu-help': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0 2C5.925 23 1 18.075 1 12S5.925 1 12 1s11 4.925 11 11-4.925 11-11 11Zm-1-6a1 1 0 1 1 2 0 1 1 0 0 1-2 0ZM8.05 9.282a5.17 5.17 0 0 1 .039-.28c.195-1.085.689-1.883 1.481-2.394.62-.405 1.383-.608 2.288-.608 1.189 0 2.176.288 2.962.864.787.575 1.18 1.428 1.18 2.558 0 .693-.17 1.277-.513 1.752-.2.287-.584.655-1.152 1.103l-.56.44c-.305.24-.507.52-.607.84a2.742 2.742 0 0 0-.072.486.5.5 0 0 1-.498.457h-1.12a.5.5 0 0 1-.498-.546c.065-.696.134-1.136.207-1.321.137-.344.49-.74 1.058-1.188l.575-.455c.19-.144 1.166-.831 1.166-1.44 0-.608-.106-.832-.412-1.166-.305-.333-.993-.44-1.613-.44-.61 0-1.132.161-1.387.572-.118.19-.215.393-.284.6a2.097 2.097 0 0 0-.073.307.5.5 0 0 1-.493.415H8.547a.5.5 0 0 1-.497-.556Z" fill="currentColor"/></svg>',  // MaybeOutlined
  'reference-graph': '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M13 7.855A3.502 3.502 0 0 0 12 1a3.5 3.5 0 0 0-1 6.855v2.271a4.002 4.002 0 0 0-2.82 5.063l-1.7 1.425a3.5 3.5 0 1 0 1.258 1.555l1.51-1.266A3.987 3.987 0 0 0 12 18a3.987 3.987 0 0 0 2.752-1.097l1.51 1.267a3.5 3.5 0 1 0 1.258-1.555l-1.7-1.427A4.002 4.002 0 0 0 13 10.125v-2.27ZM12 6a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm0 10a2 2 0 1 1 0-4 2 2 0 0 1 0 4Zm-6 3.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0ZM19.5 21a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Z"/></svg>',
  'reference-back': '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.293 2.293a1 1 0 0 1 0 1.414L8 12l8.293 8.293a1 1 0 0 1-1.414 1.414l-8.293-8.293a2 2 0 0 1 0-2.828l8.293-8.293a1 1 0 0 1 1.414 0Z"/></svg>',
  'menu-history': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M22.4 12c0 5.523-4.477 10-10 10a9.982 9.982 0 0 1-7.845-3.797l1.59-1.215a8 8 0 1 0-1.634-6.32H5.5a.532.532 0 0 1 .444.828L3.99 14a.533.533 0 0 1-.888 0l-2.046-2.505a.533.533 0 0 1 .444-.83h.988C3.14 5.775 7.33 2 12.4 2c5.523 0 10 4.477 10 10Z" fill="currentColor"/><path d="M13.5 11V8a1 1 0 1 0-2 0v4.467c0 .294.239.533.533.533h3.3a1 1 0 1 0 0-2H13.5Z" fill="currentColor"/></svg>',  // HistoryOutlined
  'block-file': wrap('<path d="m6.5 9.5 4-4a2.1 2.1 0 0 1 3 3l-6 6a3.5 3.5 0 0 1-5-5l6-6a1.4 1.4 0 0 1 2 2l-6 6a.7.7 0 0 1-1-1l5-5"/>'),
  'document-like': '<svg viewBox="0 0 60 60" fill="none" aria-hidden="true"><path stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M24.315 38.004H35.63c.438 0 .831-.272.982-.684l3.142-8.487a2.137 2.137 0 00-2.005-2.88h-6.064a.094.094 0 01-.083-.14c.282-.508 1.277-2.263 1.537-3.105.422-1.366-.04-2.951-2.341-3.754a.094.094 0 00-.064 0 .068.068 0 00-.031.025l-2.093 2.97-2.738 3.886a.28.28 0 01-.231.118h-1.327a.082.082 0 00-.082.082v11.886c0 .046.037.083.083.083z"/><path fill="currentColor" d="M21.071 39.051h-1.004a.502.502 0 01-.502-.502v-13.05c0-.277.225-.502.502-.502h1.004c.277 0 .502.225.502.502v13.05a.502.502 0 01-.502.502z"/></svg>',
  ...Object.fromEntries([
    'M11.4 9.2 13 8v5',
    'M11 9.1a1.5 1.5 0 0 1 3 0c0 .8-.8 1.4-3 3.9h3',
    'M11 8.3h2.7l-1.5 1.8c2.2-.2 2.8 2.9.7 3.1a2 2 0 0 1-2-.5',
    'M13 13V8l-2.5 3.4h3.9',
    'M14 8h-2.7l-.2 2.1h1.6c2.1 0 2.1 3 0 3H11',
    'M13.7 8.2c-2.5-.9-3.8 4.6-1.4 4.8a1.5 1.5 0 1 0 0-3c-.7 0-1.1.3-1.4.7',
  ].map((digit, index) => [`mobile-heading${index + 1}`, wrap(`<path d="M2.5 3.2v9.6M9 3.2v9.6M2.5 8H9" stroke-width="1.1"/><path d="${digit}" stroke-width="1"/>`)])),
  'mobile-ordered': wrap('<g stroke-width=".75"><path d="m2.1 2.4 1-.6v2.7"/><path d="M1.7 7.2a1 1 0 0 1 2 0c0 .5-.6.9-2 2.2h2"/><path d="M1.7 11.7h2l-1.1 1c1.6-.1 1.9 1.9.4 1.9-.5 0-.9-.1-1.2-.4"/></g><path d="M6.3 3.3H14M6.3 8H14M6.3 12.7H14" stroke-width="1.1"/>'),
  'mobile-quote': wrap('<path d="M6.8 2.5C3.5 4.2 1.7 6.9 1.7 10.5c0 2 1.1 3.1 2.7 3.1A2.5 2.5 0 0 0 6.9 11c0-1.5-.9-2.5-2.5-2.5h-.8c.5-2 1.7-3.5 3.8-5Z" fill="currentColor" stroke="none"/><path d="M14.1 2.5c-3.3 1.7-5.1 4.4-5.1 8 0 2 1.1 3.1 2.7 3.1a2.5 2.5 0 0 0 2.5-2.6c0-1.5-.9-2.5-2.5-2.5h-.8c.5-2 1.7-3.5 3.8-5Z" fill="currentColor" stroke="none"/>'),
  ...Object.fromEntries(Array.from({ length: 6 }, (_, index) => {
    const level = index + 4
    return [`block-h${level}`, wrap(`<text x="8" y="12" fill="currentColor" stroke="none" font-family="Helvetica, Arial, sans-serif" font-size="11.5" font-weight="650" text-anchor="middle">H<tspan font-size="8.5">${level}</tspan></text>`)]
  })),
  ...Object.fromEntries(Array.from({ length: 3 }, (_, i) => [`mobile-heading${i + 7}`, wrap(`<text x="8" y="11.6" fill="currentColor" stroke="none" font-family="Helvetica, Arial, sans-serif" font-size="9.5" font-weight="600" text-anchor="middle">H<tspan font-size="7">${i + 7}</tspan></text>`)])),
  "table-float-remove": "<svg viewBox=\"0 0 24 24\" fill=\"none\"><path d=\"M8 4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2h5a1 1 0 1 1 0 2h-1v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6H3a1 1 0 0 1 0-2h5ZM6 6v14h12V6H6Zm4 3a1 1 0 0 1 1 1v6a1 1 0 1 1-2 0v-6a1 1 0 0 1 1-1Zm4 0a1 1 0 0 1 1 1v6a1 1 0 1 1-2 0v-6a1 1 0 0 1 1-1Z\" fill=\"currentColor\"></path></svg>",

  'table-merge': wrap('<rect x="2" y="3" width="12" height="10" rx="1"/><path d="M2 8h4m4 0h4M4.5 6.5 6 8 4.5 9.5m7-3L10 8l1.5 1.5"/>'),
  'cell-background': wrap('<rect x="2" y="2" width="12" height="12" rx="1"/><path d="M2 6h12M6 2v12M10 2v12M2 10h12"/><path d="M6 6h4v4H6Z" fill="currentColor" stroke="none"/>'),
  'share-link': wrap('<path d="M9 2h5v5M14 2 7 9M5 4H2v10h10v-3"/>'),
  'share-globe': wrap('<circle cx="8" cy="8" r="6.2"/><path d="M1.8 8h12.4M8 1.8c1.8 1.7 2.8 3.9 2.8 6.2S9.8 12.5 8 14.2C6.2 12.5 5.2 10.3 5.2 8S6.2 3.5 8 1.8Z"/>'),
  'share-group': '<svg viewBox="0 0 24 24" fill="currentColor" data-icon="GroupOutlined"><path d="M8.5 4.5a2.5 2.5 0 1 0 .001 5.001A2.5 2.5 0 0 0 8.5 4.5ZM4 7a4.5 4.5 0 1 1 9 0 4.5 4.5 0 0 1-9 0Zm1.835 7.5c-1.82 0-3.335 1.498-3.335 3.4v1.6h12v-1.6c0-1.901-1.515-3.4-3.335-3.4h-5.33ZM.5 17.9c0-2.982 2.39-5.4 5.335-5.4h5.33c2.945 0 5.335 2.418 5.335 5.4v1.6c0 1.1-.9 2-2 2h-12c-1.1 0-2-.9-2-2v-1.6Zm22 2.6h-4.135v-2H21.5v-.6c0-1.002-.845-1.9-2-1.9h-1.31a5.46 5.46 0 0 0-.985-2H19.5c2.21 0 4 1.746 4 3.9v1.6c.025.535-.49 1.02-1 1Zm-6-11a1.001 1.001 0 1 1 1 1c-.55 0-1-.447-1-1Zm1-3a3.001 3.001 0 0 0 0 6 3.001 3.001 0 0 0 0-6Z"/></svg>',
  'share-expand-down': '<svg viewBox="0 0 24 24" fill="currentColor" data-icon="ExpandDownFilled"><path d="M11.22 18.46a1 1 0 0 0 1.56 0l8.305-10.334a1 1 0 0 0-.78-1.626H3.696a1 1 0 0 0-.78 1.626L11.22 18.46Z"/></svg>',
  'document-comment-image': '<svg viewBox="0 0 24 24" fill="currentColor" data-icon="ImageOutlined"><path d="m10.141 17.988-4.275-.01a.3.3 0 0 1-.212-.512l4.133-4.133a.4.4 0 0 1 .566 0l1.907 1.907 5.057-5.057a.4.4 0 0 1 .683.283V17.7a.3.3 0 0 1-.3.3h-7.476a.301.301 0 0 1-.083-.012ZM4 22c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h16c1.1 0 2 .9 2 2v16c0 1.1-.9 2-2 2H4Zm0-2h16V4H4v16ZM6 6h3v3H6V6Z"/></svg>',
  'document-comment-resolve': '<svg viewBox="0 0 24 24" fill="currentColor" data-icon="YesFilled"><path d="M1 12c0 6.075 4.925 11 11 11s11-4.925 11-11S18.075 1 12 1 1 5.925 1 12Zm14.794-2.674a.994.994 0 0 1 1.405.01.994.994 0 0 1 .01 1.404c-1.888 1.886-3.776 3.77-5.66 5.659a1.001 1.001 0 0 1-1.418 0c-.984-.986-1.97-1.971-2.956-2.956a.993.993 0 0 1 .01-1.403.992.992 0 0 1 1.403-.012l2.252 2.252 4.954-4.954Z"/></svg>',
  'share-help': wrap('<circle cx="8" cy="8" r="6"/><path d="M6.5 6.3a1.5 1.5 0 1 1 2.3 1.3c-.5.3-.8.7-.8 1.2m0 2.2h.01"/>'),
  'share-settings': wrap('<path d="M2 4h12M2 8h12M2 12h12"/><path d="M5 2v4m6 0v4m-5 0v4" stroke-width="2.25"/>'),
  'share-disclosure': wrap('<path d="m6 4 4 4-4 4"/>'),
  'share-chat': wrap('<path d="M12 6.5a4.5 4.5 0 0 1-4.5 4.5H6l-3 2v-3.6A4.5 4.5 0 0 1 6.5 2h1A4.5 4.5 0 0 1 12 6.5Z"/><path d="M13.7 6.4a3.8 3.8 0 0 1-.3 5.4V14l-2.2-1.3H9.5"/>'),
  'share-qr': wrap('<path d="M2 2h4v4H2zM10 2h4v4h-4zM2 10h4v4H2zM10 9v3h2v2h2m0-5v2m-5 3h.01"/>'),
  'share-lock': wrap('<rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2m-2.5 3v1"/>'),
  'image-crop': wrap('<path d="M5 1v10h10M1 5h10v10M8 2h6v6"/>'),
  'insert-file': wrap('<path d="m6 10 4.6-4.6a2 2 0 0 1 2.8 2.8L7 14.6a3.5 3.5 0 0 1-5-5l6.4-6.4a2.5 2.5 0 0 1 3.6 3.6L5.6 13"/>'),
  'insert-table': wrap('<rect x="2" y="2" width="12" height="12" rx=".8"/><path d="M2 6h12M2 10h12M6 2v12"/>'),
  'insert-callout': wrap('<rect x="2" y="2.5" width="12" height="5.5" rx=".8"/><path d="M2 11h12M2 14h7"/>'),
  'insert-synced': wrap('<path d="M7 9H2V2h8v5M9 7h5v7H6V9"/>'),
  'insert-divider': wrap('<path d="M2 8h12M2 3h2m3 0h2m3 0h2M2 13h2m3 0h2m3 0h2"/>'),
  'insert-columns': wrap('<rect x="2" y="2" width="12" height="12" rx="2"/><path d="M7 2v12M2 7h12"/>'),
  'insert-math': wrap('<text x="8" y="11.5" fill="currentColor" stroke="none" font-family="Georgia, serif" font-size="9" text-anchor="middle">T<tspan dy="1.5" font-size="6">E</tspan><tspan dy="-1.5">X</tspan></text>'),
  'insert-template': wrap('<path d="M3 1.5h7l3 3v10H3Z"/><path d="m8 5 3 3-3 3-3-3Z" fill="currentColor" stroke="none"/>'),
  'mobile-insert': wrap('<circle cx="8" cy="8" r="6"/><path d="M8 5v6M5 8h6"/>'),
  'keyboard-hide': wrap('<rect x="1.5" y="2" width="13" height="9" rx="1.5"/><path d="M4 5h1m2.5 0h1m2.5 0h1M4 8h8m-6 5 2 1.5 2-1.5"/>'),
  home: wrap('<path d="m2 7 6-5 6 5v7H9.5v-4h-3v4H2Z"/>'),
  'library-document': wrap('<rect x="3" y="1.5" width="10" height="13" rx="1.5"/><path d="M5.5 5h5M5.5 8h5M5.5 11h3"/>'),
  members: wrap('<circle cx="6" cy="5" r="2.5"/><path d="M1.5 14v-1.5a4.5 4.5 0 0 1 9 0V14ZM11 3a2.5 2.5 0 0 1 0 5M12 10a3.5 3.5 0 0 1 2.5 3.5V14"/>'),
  'mobile-home': '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round"><path d="M2.5 8.3 10 2.7l7.5 5.6v9.2h-5v-5h-5v5h-5Z"/></svg>',
  'mobile-outline': '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="2.5" cy="2.5" r="1.5" fill="currentColor" stroke="none"/><path d="M2.5 4v3H4M4 16H2.5v-4H1M8 2.5h8M8 9h8M8 15.5h8"/></svg>',
  'mobile-members': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><circle cx="8.5" cy="7" r="3.5"/><path d="M1.5 20.5v-2.6a4.4 4.4 0 0 1 4.3-4.4h5.4a4.4 4.4 0 0 1 4.3 4.4v2.6ZM18.5 15h1a3 3 0 0 1 3 3v2.5h-4"/><circle cx="17.5" cy="9.5" r="2"/></svg>',
  'mobile-menu': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 6h14M5 12h14M5 18h14"/></svg>',
  'comment-history-info': '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0 2C5.925 23 1 18.075 1 12S5.925 1 12 1s11 4.925 11 11-4.925 11-11 11Zm-1-7.5v-4a1 1 0 1 1 0-2h1.004c.55 0 .998.445.998.996.003 1.668-.002 3.336-.002 5.004h.5a1 1 0 1 1 0 2h-3a1 1 0 1 1 0-2h.5Zm1-7a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z" fill="currentColor"/></svg>',

  'comment-send': '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3.5 13.75c-.4.13-.5.49-.5.75L2.5 22a1 1 0 0 0 1.48.88l18.5-10a1 1 0 0 0 0-1.76l-18.5-10A1 1 0 0 0 2.5 2L3 9.5c0 .27.06.66.5.76l7.13 1.25a.5.5 0 0 1 0 .98L3.5 13.75Z" fill="currentColor"/></svg>',
  'diagram-flowchart': '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="1.5" width="6" height="3.5" rx="1"/><path d="m10 7 3 3-3 3-3-3Z"/><rect x="1.5" y="14.5" width="6" height="3.5" rx="1"/><rect x="12.5" y="14.5" width="6" height="3.5" rx="1"/><path d="M10 5v2M10 13v1.5M7.8 10H4.5v4.5M12.2 10h3.3v4.5"/></svg>',
  'diagram-sequence': '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2v16M16 2v16"/><rect x="2" y="2" width="4" height="3" rx=".8"/><rect x="14" y="2" width="4" height="3" rx=".8"/><path d="M6 7h8l-2-2M14 11H6l2 2M6 15h8l-2-2"/></svg>',
  'diagram-gantt': '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3.5v14M2 17.5h16M2 7.5h16M2 11.5h16"/><rect x="4" y="4.5" width="5" height="2" rx=".7"/><rect x="7" y="8.5" width="8" height="2" rx=".7"/><rect x="5" y="12.5" width="4" height="2" rx=".7"/></svg>',
  'diagram-pie': '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2a8 8 0 1 0 8 8h-8Z" fill="currentColor" stroke="none"/><path d="M11 2a7 7 0 0 1 7 7h-7Z"/><path d="M10 2v8h8"/></svg>',
  'diagram-state': '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><circle cx="3.5" cy="10" r="2.2"/><rect x="13" y="7" width="5" height="6" rx="3"/><path d="M5.7 10h6.1l-2-2M11.8 10l-2 2"/></svg>',
  'diagram-class': '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><rect x="1.5" y="1.5" width="8" height="7" rx=".7"/><path d="M1.5 4h8M1.5 6h8M3 3h5M3 5h2"/><rect x="11" y="11.5" width="7.5" height="7" rx=".7"/><path d="M11 14h7.5M11 16h7.5M12.5 13h4M12.5 15h2M9.5 6h2.5v9h-1.5"/></svg>',
  undo: wrap('<path d="M6.5 3.5 3 7l3.5 3.5"/><path d="M3 7h6.5a3.5 3.5 0 0 1 0 7H7"/>'),
  redo: wrap('<path d="M9.5 3.5 13 7l-3.5 3.5"/><path d="M13 7H6.5a3.5 3.5 0 0 0 0 7H9"/>'),
  inlineCode: wrap('<path d="M5.5 4 2 8l3.5 4"/><path d="M10.5 4 14 8l-3.5 4"/><path d="M9 3 7 13"/>'),
  link: wrap('<path d="M6.5 9.5l3-3"/><path d="M4.8 7.7 3.2 9.3a2.6 2.6 0 0 0 3.7 3.7l1.6-1.6"/><path d="M11.2 8.3l1.6-1.6a2.6 2.6 0 0 0-3.7-3.7L7.5 4.6"/>'),
  'link-view-link': wrap('<path d="M6 10l4-4M5 7l-2 2a3 3 0 0 0 4 4l2-2M7 5l2-2a3 3 0 0 1 4 4l-2 2"/>'),
  'link-view-title': wrap('<path d="M3 3h10M8 3v10M5 13h6"/>'),
  'link-view-card': wrap('<rect x="1.5" y="3" width="13" height="10" rx="1.5"/><path d="M4 6h8M4 9h5"/>'),
  'link-view-preview': wrap('<rect x="1.5" y="2" width="13" height="12" rx="1.5"/><path d="M2 5h12M4 3.5h.1M6 3.5h.1"/>'),
  'link-view-caret': wrap('<path d="m4 6 4 4 4-4"/>'),
  'link-unset': wrap('<path d="m2 2 12 12M6 6l-3 3a3 3 0 0 0 4 4l2-2M7 5l2-2a3 3 0 0 1 4 4l-2 2"/>'),
  'link-view-more': wrap('<circle cx="3" cy="8" r="1"/><circle cx="8" cy="8" r="1"/><circle cx="13" cy="8" r="1"/>'),
  'open-external': wrap('<path d="M9 2h5v5M14 2 7 9M6 3H3v10h10v-3"/>'),
  // 版本预览态顶栏「回到源文档」：飞书这枚是**闭合方框 + 右向箭头穿出右边**，
  // 与上面 open-external（↗ 斜箭头）、share-link（同为 ↗）都不同，别互相顶替。
  'version-preview-exit': wrap('<path d="M10.6 5.4V4a1.4 1.4 0 0 0-1.4-1.4H3.6A1.4 1.4 0 0 0 2.2 4v8a1.4 1.4 0 0 0 1.4 1.4h5.6A1.4 1.4 0 0 0 10.6 12v-1.4"/><path d="M6.4 8h6.6"/><path d="m10.6 5.4 2.6 2.6-2.6 2.6"/>'),
  // 版本预览态顶栏「复制版本链接」：真身是标准链条（两个互扣的挂钩），非 ↗。
  'version-preview-link': wrap('<path d="M6.7 9.3a2.9 2.9 0 0 1 0-4.1l1.9-1.9a2.9 2.9 0 0 1 4.1 4.1L11.6 8.5"/><path d="M9.3 6.7a2.9 2.9 0 0 1 0 4.1l-1.9 1.9a2.9 2.9 0 0 1-4.1-4.1L4.4 7.5"/>'),
  refresh: wrap('<path d="M13 6a5 5 0 1 0 0 4M13 2v4H9"/>'),
  'align-left': wrap('<path d="M2.5 4h11"/><path d="M2.5 8h7"/><path d="M2.5 12h9"/>'),
  'align-center': wrap('<path d="M2.5 4h11"/><path d="M4.5 8h7"/><path d="M3.5 12h9"/>'),
  'align-right': wrap('<path d="M2.5 4h11"/><path d="M6.5 8h7"/><path d="M4.5 12h9"/>'),
  'align-justify': wrap('<path d="M2.5 4h11"/><path d="M2.5 8h11"/><path d="M2.5 12h11"/>'),
  'indent-dec': wrap('<path d="M3 4h10"/><path d="M3 12h10"/><path d="M13 8H6.5"/><path d="m9 5.5-2.5 2.5L9 10.5"/>'),
  'indent-inc': wrap('<path d="M3 4h10"/><path d="M3 12h10"/><path d="M6.5 8H13"/><path d="m10.5 5.5 2.5 2.5-2.5 2.5"/>'),
  clear: wrap('<path d="M3 13.5h10"/><path d="M5.5 13.5 3.2 11.2a1.6 1.6 0 0 1 0-2.3l5.4-5.4a1.6 1.6 0 0 1 2.3 0l2.1 2.1a1.6 1.6 0 0 1 0 2.3l-5.6 5.6"/><path d="M6.5 5.5l4 4"/>'),
  plus: wrap('<path d="M8 3v10"/><path d="M3 8h10"/>'),
  table: wrap('<rect x="2.8" y="2.8" width="10.4" height="10.4" rx="1.4"/><path d="M2.8 8h10.4"/><path d="M8 2.8v10.4"/>'),
  chart: wrap('<rect x="2.8" y="2.8" width="10.4" height="4" rx="1.2"/><rect x="2.8" y="9.2" width="10.4" height="4" rx="1.2"/><path d="M5.5 4.8h.01M5.5 11.2h.01" stroke-width="1.8"/>'),
  sparkle: wrap('<path d="M8 2l1.4 4.1L13.5 7.5 9.4 8.9 8 13 6.6 8.9 2.5 7.5 6.6 6.1z" fill="currentColor" stroke="none"/><path d="M12.5 11.5l.5 1.5 1.5.5-1.5.5-.5 1.5-.5-1.5-1.5-.5 1.5-.5z" fill="currentColor" stroke="none"/>'),
  search: wrap('<circle cx="7" cy="7" r="4.4"/><path d="m10.4 10.4 3.4 3.4"/>'),
  'workspace-search-entry': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M16.473 17.887A9.46 9.46 0 0 1 10.5 20a9.5 9.5 0 1 1 9.5-9.5 9.46 9.46 0 0 1-2.113 5.973l3.773 3.773a.996.996 0 0 1-.007 1.407.996.996 0 0 1-1.407.007l-3.773-3.773ZM18 10.5a7.5 7.5 0 1 0-15 0 7.5 7.5 0 0 0 15 0Z"/></svg>',
  'workspace-search-field': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor"><path d="m12.495 11.553 2.65 2.65a.333.333 0 0 1 0 .471l-.471.471a.333.333 0 0 1-.472 0l-2.65-2.65a6.666 6.666 0 1 1 .943-.943m-5.162 1.114a5.333 5.333 0 1 0 0-10.666 5.333 5.333 0 0 0 0 10.666"/></svg>',
  'workspace-search-filter': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M1 4a1 1 0 0 1 1-1h20a1 1 0 1 1 0 2H2a1 1 0 0 1-1-1Zm3 8a1 1 0 0 1 1-1h14a1 1 0 1 1 0 2H5a1 1 0 0 1-1-1Zm4 7a1 1 0 1 0 0 2h8a1 1 0 1 0 0-2H8Z"/></svg>',
  'workspace-search-clear': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M20.207 20.207a.99.99 0 0 0 .003-1.403L13.406 12l6.804-6.804a.99.99 0 0 0-.003-1.403.99.99 0 0 0-1.403-.003L12 10.594 5.196 3.79a.99.99 0 0 0-1.403.003.99.99 0 0 0-.003 1.403L10.594 12 3.79 18.804a.99.99 0 0 0 .003 1.403.99.99 0 0 0 1.403.003L12 13.406l6.804 6.804a.99.99 0 0 0 1.403-.003Z"/></svg>',
  outline: wrap('<path d="M3 4h10"/><path d="M3 8h10"/><path d="M3 12h6"/>'),
  'outline-expand': '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18" fill="none"><path fill-rule="evenodd" clip-rule="evenodd" d="M1.5 3.375c0-.207.168-.375.375-.375h14.25c.207 0 .375.168.375.375v.75a.375.375 0 01-.375.375H1.875a.375.375 0 01-.375-.375v-.75zm0 5.25c0-.207.168-.375.375-.375h14.25c.207 0 .375.168.375.375v.75a.375.375 0 01-.375.375H1.875a.375.375 0 01-.375-.375v-.75zm.375 4.875a.375.375 0 0 0-.375.375v.75c0 .207.168.375.375.375h9.75a.375.375 0 00.375-.375v-.75a.75.75 0 00-.375-.375h-9.75z" fill="currentColor"/></svg>',
  'outline-branch': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" fill="currentColor"><path d="M7.76 4.675a.417.417 0 010 .65l-4.305 3.46a.417.417 0 01-.678-.324V1.539c0-.35.405-.544.678-.324l4.306 3.46z"/></svg>',
  // 目录的「收起」双左尖角：**实心 path，18 视图**，不能用 `wrap()`（那是 16 视图 + stroke，
  // 画出来会散架）。path 与 viewBox 逐字取飞书 `.catalogue__pin-btn-unpin` 的
  // `background-image`（2026-11-23 Playwright 解 base64 得到），fill 走 currentColor，
  // 颜色由容器 CSS 定成 `rgb(100, 106, 115)`（真身同值）。
  'outline-collapse': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18" fill="none"><path d="M7.987 13.228L3.76 9l4.457-4.458.627-.63A.75.75 0 107.78 2.858l-.498.5L2.17 8.47a.75.75 0 000 1.06l4.854 4.855.759.76a.75.75 0 001.062-1.057l-.857-.86z" fill="currentColor"/><path d="M14.668 13.228L10.44 9l4.457-4.458.627-.63a.75.75 0 10-1.064-1.056l-.498.5L8.85 8.47a.75.75 0 000 1.06l4.854 4.855.758.76a.75.75 0 001.062-1.057l-.856-.86z" fill="currentColor"/></svg>',
  'pin-solid': wrap('<path d="M4.2 2.5h7.6v1.2h-1.5v3l2.4 3v1H8.7v3.1a.7.7 0 0 1-1.4 0v-3.1H3.3v-1l2.4-3v-3H4.2Z" fill="currentColor" stroke="none"/>'),
  reading: wrap('<path d="M8 5.2A2.2 2.2 0 0 0 5.8 3H2.8v9.5h3.4A1.8 1.8 0 0 1 8 13.7"/><path d="M8 5.2A2.2 2.2 0 0 1 10.2 3h3v9.5h-3.4A1.8 1.8 0 0 0 8 13.7"/>'),
  fullscreen: wrap('<path d="M2.5 6V3.9a1.4 1.4 0 0 1 1.4-1.4H6"/><path d="M10 2.5h2.1a1.4 1.4 0 0 1 1.4 1.4V6"/><path d="M13.5 10v2.1a1.4 1.4 0 0 1-1.4 1.4H10"/><path d="M6 13.5H3.9a1.4 1.4 0 0 1-1.4-1.4V10"/>'),
  slides: wrap('<rect x="2.5" y="3" width="11" height="7.6" rx="1.3"/><path d="M7 5.6 9.6 6.8 7 8z" fill="currentColor" stroke="none"/><path d="M8 10.6v2"/><path d="M5.6 13h4.8"/>'),
  chevronDown: wrap('<path d="m4.2 6.2 3.8 3.8 3.8-3.8"/>'),
  // 翻译态顶栏「翻译偏好」齿轮（FR-616），16 视图 stroke。
  settings: wrap('<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6l1.4 1.4M11 11l1.4 1.4M12.4 3.6 11 5M5 11l-1.4 1.4"/>'),
  // 右栏标题旁的说明入口（飞书 `.docx-history-info-icon` 的「ⓘ」），点开是自动保存口径。
  info: wrap('<circle cx="8" cy="8" r="6"/><path d="M8 7.4v4"/><circle cx="8" cy="5.1" r=".75" fill="currentColor" stroke="none"/>'),
  'document-details': wrap('<path d="M4 2.5h8v11l-4-2-4 2zM8 7.1v2.4"/><circle cx="8" cy="5.25" r=".7" fill="currentColor" stroke="none"/>'),
  visibility: wrap('<path d="M1.7 8s2.3-4 6.3-4 6.3 4 6.3 4-2.3 4-6.3 4-6.3-4-6.3-4Z"/><circle cx="8" cy="8" r="1.6"/>'),
  'visibility-off': wrap('<path d="M2.1 7.4a7.6 7.6 0 0 0 11.8 0M4.6 9.4l-.9 1.3M8 10.2v1.7m3.4-2.5.9 1.3"/>'),
  shuffle: wrap('<path d="M2 4h1.6c3.2 0 5.6 8 8.8 8H14m-2-2 2 2-2 2M2 12h1.6c1 0 2-.8 2.8-2m3.2-4c.8-1.2 1.8-2 2.8-2H14m-2-2 2 2-2 2"/>'),
  'add-title-icon': wrap('<path d="M8.7 13.4A5.5 5.5 0 1 1 13.5 8M5.8 9c.7 1.2 2 1.7 3.3 1.1M12.6 9.8v4.4m-2.2-2.2h4.4"/><circle cx="6" cy="6.4" r=".7" fill="currentColor" stroke="none"/><circle cx="9.9" cy="6.4" r=".7" fill="currentColor" stroke="none"/>'),
  // 实心小三角：下拉触发器尾部的「▾」（飞书菜单用实心，比 chevron 更紧凑）
  caretSolid: wrap('<path d="M4.6 6.2h6.8L8 10.7z" fill="currentColor" stroke="none"/>'),
  // 分享面板范围/权限下拉那颗更宽的 ▼：飞书实测 ink 宽 9 CSS（截图 487..504 device @2x）。
  // caretSolid 的三角只占 6.8/16，等比放到 12px 时仅 5 CSS，不够宽，所以单画一颗。
  caretWide: wrap('<path d="M3.4 6h9.2l-4.6 5.6z" fill="currentColor" stroke="none"/>'),
  // 分享面板「邀请协作者」右侧那颗右向实心三角（飞书 ink 5×8 CSS，取三级文字灰），
  // 不是 chevron 线条。
  caretRight: wrap('<path d="M2 4 7 8l-5 4z" fill="currentColor" stroke="none"/>'),
  // 历史记录时间线「父子折叠」那颗实心三角（`▶`，展开时 CSS 转 90° 成 `▼`）。
  // 逐字取飞书真身 `.history-timeline-open-icon svg` 原文：12 视图、evenodd 填充、
  // 无描边。不用 wrap() 是因为它的 16 视图 + stroke 会把这颗实心三角画变形。
  // fill 走 currentColor（容器 CSS 定成 `rgb(100, 106, 115)`，与真身数值同源）。
  'version-group-arrow': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12" fill="none"><path fill-rule="evenodd" clip-rule="evenodd" d="M9.166 6.243l-4.69 3.41A.3.3 0 014 9.412V2.589a.3.3 0 01.476-.242l4.69 3.41a.3.3 0 010 .486z" fill="currentColor"/></svg>',
  chevronUp: wrap('<path d="m4.2 9.8 3.8-3.8 3.8 3.8"/>'),
  close: wrap('<path d="m4.6 4.6 6.8 6.8"/><path d="m11.4 4.6-6.8 6.8"/>'),
  // 编号菜单三项：对齐飞书（编号类图标都是「1.」+ 动作符号的组合，不是抽象线条）。
  // 左半是数字「1.」（text 用 currentColor 填充、去掉描边），右半是动作符号，两半互不重叠：
  // 继续=右向箭头、重新开始=逆时针回环、设置值=输入框+光标。
  'numbered-continue': wrap('<text x="4" y="10.8" fill="currentColor" stroke="none" font-family="Helvetica, Arial, sans-serif" font-size="8" font-weight="600" text-anchor="middle">1.</text><path d="M9.2 8h5"/><path d="m12.2 5.9 2.1 2.1-2.1 2.1"/>'),
  'numbered-restart': wrap('<text x="4" y="10.8" fill="currentColor" stroke="none" font-family="Helvetica, Arial, sans-serif" font-size="8" font-weight="600" text-anchor="middle">1.</text><path d="M9.2 8a2.6 2.6 0 1 0 2.6-2.6"/><path d="m12.9 4.2-1.1 1.2 1.2 1.1"/>'),
  'numbered-value': wrap('<text x="4" y="10.8" fill="currentColor" stroke="none" font-family="Helvetica, Arial, sans-serif" font-size="8" font-weight="600" text-anchor="middle">1.</text><rect x="9" y="4.8" width="5.8" height="6.4" rx="1.3"/><path d="M11.2 6.7v2.6"/>'),
  // —— 块菜单类型网格（对齐飞书：正文/标题是文字字形，列表/代码/引用是线性符号）——
  'block-text': '<svg viewBox="0 0 24 24" fill="none"><path d="M2 3a1 1 0 0 1 1-1h18a1 1 0 0 1 1 1v4a1 1 0 1 1-2 0V4h-7v16h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3V4H4v3a1 1 0 1 1-2 0V3Z" fill="currentColor"/></svg>',
  'block-h1': wrap('<text x="8" y="12" fill="currentColor" stroke="none" font-family="Helvetica, Arial, sans-serif" font-size="11.5" font-weight="650" text-anchor="middle">H<tspan font-size="8.5">1</tspan></text>'),
  'block-h2': wrap('<text x="8" y="12" fill="currentColor" stroke="none" font-family="Helvetica, Arial, sans-serif" font-size="11.5" font-weight="650" text-anchor="middle">H<tspan font-size="8.5">2</tspan></text>'),
  'block-h3': wrap('<text x="8" y="12" fill="currentColor" stroke="none" font-family="Helvetica, Arial, sans-serif" font-size="11.5" font-weight="650" text-anchor="middle">H<tspan font-size="8.5">3</tspan></text>'),
  'block-ordered': wrap('<text x="3.4" y="6.6" fill="currentColor" stroke="none" font-family="Helvetica, Arial, sans-serif" font-size="6" font-weight="600" text-anchor="middle">1</text><text x="3.4" y="13" fill="currentColor" stroke="none" font-family="Helvetica, Arial, sans-serif" font-size="6" font-weight="600" text-anchor="middle">2</text><path d="M7.4 5.2h6"/><path d="M7.4 8h6"/><path d="M7.4 11.6h6"/>'),
  'block-bullet': wrap('<circle cx="3.6" cy="4.9" r="1" fill="currentColor" stroke="none"/><circle cx="3.6" cy="8" r="1" fill="currentColor" stroke="none"/><circle cx="3.6" cy="11.1" r="1" fill="currentColor" stroke="none"/><path d="M7.4 4.9h6"/><path d="M7.4 8h6"/><path d="M7.4 11.1h6"/>'),
  'block-task': wrap('<rect x="2.8" y="2.8" width="10.4" height="10.4" rx="2.2"/><path d="m5.6 8.2 1.9 1.9 3.6-3.9"/>'),
  'block-code': wrap('<path d="M5.8 4c-1.3 0-1.6.7-1.6 1.7v1.1c0 .8-.4 1.2-1.4 1.2v.1c1 0 1.4.4 1.4 1.2v1.1c0 1 .3 1.7 1.6 1.7"/><path d="M10.2 4c1.3 0 1.6.7 1.6 1.7v1.1c0 .8.4 1.2 1.4 1.2v.1c-1 0-1.4.4-1.4 1.2v1.1c0 1-.3 1.7-1.6 1.7"/>'),
  'block-quote': wrap('<path d="M7 5.2c-1.9.4-3 1.6-3 3.6v2h3.2V7.6H5.6c.1-.9.7-1.5 1.4-1.8z" fill="currentColor" stroke="none"/><path d="M12.6 5.2c-1.9.4-3 1.6-3 3.6v2h3.2V7.6h-1.6c.1-.9.7-1.5 1.4-1.8z" fill="currentColor" stroke="none"/>'),
  // —— 块菜单操作行（剪切/复制/翻译/移动/删除）——
  copy: wrap('<rect x="5.6" y="5.6" width="7.6" height="7.6" rx="1.4"/><path d="M10.4 2.8H4.2a1.4 1.4 0 0 0-1.4 1.4v6.2"/>'),
  cut: wrap('<circle cx="4.4" cy="11.6" r="1.8"/><circle cx="11.6" cy="11.6" r="1.8"/><path d="M5.7 10.3 11.6 2.8"/><path d="m10.3 10.3-5.9-7.5"/>'),
  translate: wrap('<path d="M2.6 4.6h5"/><path d="M5 2.8v1.8"/><path d="M7 4.6c-.4 2.6-2 4.4-4.4 5.4"/><path d="M3.2 6.6c1 1.6 2.3 2.7 4 3.2"/><path d="M8.6 13.2 11 7.4l2.4 5.8"/><path d="M9.4 11.4h3.3"/>'),
  trash: wrap('<path d="M3 4.6h10"/><path d="M6.4 4.6V3.4c0-.6.4-1 1-1h1.2c.6 0 1 .4 1 1v1.2"/><path d="M4.4 4.6l.6 8c0 .6.5 1 1 1h4c.5 0 1-.4 1-1l.6-8"/><path d="M6.7 7.4v3.6"/><path d="M9.3 7.4v3.6"/>'),
  'move-up': wrap('<path d="M8 13V3.6"/><path d="M4.4 7.2 8 3.6l3.6 3.6"/>'),
  'move-down': wrap('<path d="M8 3v9.4"/><path d="M4.4 8.8 8 12.4l3.6-3.6"/>'),
  // —— 表格句柄菜单（对齐飞书：标题行/标题列 = 网格 + 深色首行/首列，均分列宽 = 双向箭头）——
  'table-header-row': wrap('<rect x="2.8" y="2.8" width="10.4" height="3.2" rx="1.4" fill="currentColor" stroke="none"/><rect x="2.8" y="2.8" width="10.4" height="10.4" rx="1.4"/><path d="M2.8 9.6h10.4"/><path d="M8 6v7.2"/>'),
  'table-header-col': wrap('<rect x="2.8" y="2.8" width="3.2" height="10.4" rx="1.4" fill="currentColor" stroke="none"/><rect x="2.8" y="2.8" width="10.4" height="10.4" rx="1.4"/><path d="M6 6.4h7.2"/><path d="M6 9.8h7.2"/><path d="M6 2.8v10.4"/>'),
  'distribute-cols': wrap('<path d="M4.2 4v8"/><path d="M11.8 4v8"/><path d="M5 8h6"/><path d="m6.4 6.6-1.4 1.4 1.4 1.4"/><path d="m9.6 6.6 1.4 1.4-1.4 1.4"/>'),
  // —— 气泡条格式按钮（对齐飞书：文字字形 + 装饰线，hover 跟随 currentColor）——
  'mark-bold': wrap('<text x="8" y="12" fill="currentColor" stroke="none" font-family="Georgia, \'Times New Roman\', serif" font-size="11.5" font-weight="800" text-anchor="middle">B</text>'),
  'mark-strike': wrap('<text x="8" y="11.8" fill="currentColor" stroke="none" font-family="Helvetica, Arial, sans-serif" font-size="10.5" text-anchor="middle">S</text><path d="M3.4 8.4h9.2"/>'),
  'mark-italic': wrap('<text x="8" y="12" fill="currentColor" stroke="none" font-family="Georgia, \'Times New Roman\', serif" font-size="11.5" font-style="italic" text-anchor="middle">I</text>'),
  'mark-underline': wrap('<text x="8" y="11" fill="currentColor" stroke="none" font-family="Helvetica, Arial, sans-serif" font-size="10.5" text-anchor="middle">U</text><path d="M4.6 13.2h6.8"/>'),
  // 选区工具栏专用：路径逐字取自飞书页面的 data-icon SVG（2026-11-28 实测 DOM）。
  // 使用独立 key，避免影响其他功能区既有的图标契约。
  'selection-text': '<svg viewBox="0 0 24 24" fill="none"><path d="M2 3a1 1 0 0 1 1-1h18a1 1 0 0 1 1 1v4a1 1 0 1 1-2 0V4h-7v16h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3V4H4v3a1 1 0 1 1-2 0V3Z" fill="currentColor"/></svg>',
  'selection-align': '<svg viewBox="0 0 24 24" fill="none"><path d="M2 4a1 1 0 0 1 1-1h18a1 1 0 1 1 0 2H3a1 1 0 0 1-1-1Zm0 4a1 1 0 0 1 1-1h10a1 1 0 1 1 0 2H3a1 1 0 0 1-1-1Zm1 3a1 1 0 1 0 0 2h18a1 1 0 0 0 0-2H3Zm-1 5a1 1 0 0 1 1-1h10a1 1 0 1 1 0 2H3a1 1 0 0 1-1-1Zm1 3a1 1 0 1 0 0 2h18a1 1 0 0 0 0-2H3Z" fill="currentColor"/></svg>',
  'selection-bold': '<svg viewBox="0 0 24 24" fill="none"><path d="M5 2.709C5 2.317 5.317 2 5.709 2h6.734a5.317 5.317 0 0 1 3.686 9.148 5.671 5.671 0 0 1-2.623 10.7H5.71a.709.709 0 0 1-.71-.707V2.71Zm2 7.798h5.443a3.19 3.19 0 0 0 3.19-3.19c0-1.762-1.428-3.317-3.19-3.317H7v6.507Zm0 2.126v7.09h6.507a3.544 3.544 0 0 0 0-7.09H7Z" fill="currentColor"/></svg>',
  'selection-strike': '<svg viewBox="0 0 24 24" fill="none"><path d="M5.49 7.226A5.107 5.107 0 0 1 6.9 3.831C8.017 2.636 9.718 2 11.819 2c2.142 0 3.779.57 4.867 1.689.4.392.869.958 1.26 1.595.443.723-.191 1.53-1.04 1.53-.606 0-1.039-.447-1.326-.981a2.864 2.864 0 0 0-.362-.517c-.735-.93-1.909-1.419-3.386-1.419-2.404 0-4.154 1.395-4.2 3.393-.02.846.337 1.58.995 2.043h-2.75c-.271-.621-.403-1.332-.385-2.107Zm8.906 6.024H4.038c-.518 0-.938-.38-.938-.897 0-.518.42-.978.938-.978h16.125c.518 0 .937.437.937.954 0 .518-.42.921-.937.921h-2.455c.542.806.96 1.954.934 3.055C18.563 19.82 15.87 22 11.572 22c-2.875 0-5.028-.964-6.13-2.745a6.884 6.884 0 0 1-.545-1.191c-.261-.72.318-1.432 1.084-1.432.574 0 1.034.416 1.24.952.17.445.4.794.733 1.142.805.858 2.104 1.305 3.766 1.305 2.845 0 4.696-1.39 4.747-3.61.024-1.072-.256-1.61-.897-2.42-.473-.598-1.174-.751-1.174-.751Z" fill="currentColor"/></svg>',
  'selection-italic': '<svg viewBox="0 0 24 24" fill="none"><path d="M14.825 5.077 11.19 18.923h4.052a1.038 1.038 0 1 1 0 2.077H4.954a1.038 1.038 0 1 1 0-2.077h4.053l3.636-13.846H8.591A1.038 1.038 0 1 1 8.59 3h10.287a1.038 1.038 0 0 1 0 2.077h-4.053Z" fill="currentColor"/></svg>',
  'selection-underline': '<svg viewBox="0 0 24 24" fill="none"><path d="M7.361 3.052a.99.99 0 0 0-.989-.994.998.998 0 0 0-.999.994v5.765c0 4.205 2.601 7.29 6.627 7.29s6.627-3.085 6.627-7.29V3.052a.996.996 0 0 0-.996-.994.992.992 0 0 0-.992.994v5.765c0 3.003-1.763 5.302-4.639 5.302-2.876 0-4.639-2.299-4.639-5.302V3.052ZM3.054 19.42a.988.988 0 0 0-.994.988 1 1 0 0 0 .994 1h17.892a1 1 0 0 0 .994-1.002.987.987 0 0 0-.994-.986H3.054Z" fill="currentColor"/></svg>',
  'selection-link': '<svg viewBox="0 0 24 24" fill="none"><path d="M18.849 2.699a5.037 5.037 0 0 0-7.1.97L8.97 7.372a4.784 4.784 0 0 0 .957 6.699l.972.729a1 1 0 0 0 1.2-1.6l-.972-.73a2.784 2.784 0 0 1-.557-3.898l2.777-3.703a3.037 3.037 0 1 1 4.8 3.72l-1.429 1.786a1 1 0 1 0 1.562 1.25l1.43-1.788a5.037 5.037 0 0 0-.862-7.138Z" fill="currentColor"/><path d="M5.152 21.301a5.037 5.037 0 0 0 7.1-.97l2.777-3.703a4.784 4.784 0 0 0-.957-6.699L13.1 9.2a1 1 0 0 0-1.2 1.6l.973.73a2.784 2.784 0 0 1 .556 3.898l-2.777 3.703a3.037 3.037 0 1 1-4.8-3.72l1.429-1.786a1 1 0 0 0-1.562-1.25l-1.43 1.787a5.037 5.037 0 0 0 .863 7.14Z" fill="currentColor"/></svg>',
  'selection-code': '<svg viewBox="0 0 24 24" fill="none"><path d="M13.31 1.082a1 1 0 0 0-1.115.87L9.758 21.805a1 1 0 0 0 1.985.243l2.437-19.85a1 1 0 0 0-.87-1.115ZM8.207 5.293a1 1 0 0 1 0 1.414L2.414 12.5l5.793 5.793a1 1 0 1 1-1.414 1.414l-6.5-6.5a1 1 0 0 1 0-1.414l6.5-6.5a1 1 0 0 1 1.414 0Zm7.586 0a1 1 0 0 0 0 1.414l5.793 5.793-5.793 5.793a1 1 0 0 0 1.414 1.414l6.5-6.5a1 1 0 0 0 0-1.414l-6.5-6.5a1 1 0 0 0-1.414 0Z" fill="currentColor"/></svg>',
  'selection-font-color': '<svg viewBox="0 0 24 24" fill="none"><path d="m16.439 15 3.14 7.391a1 1 0 1 0 1.842-.782L13.38 2.692c-.518-1.218-2.244-1.218-2.761 0L2.58 21.609a1 1 0 1 0 1.84.782L7.563 15h8.877Zm-.85-2H8.412L12 4.557 15.59 13Z" fill="currentColor"/></svg>',
  'selection-color-swatch': '<svg viewBox="0 0 22 22" fill="none"><path d="M10.277 5.5L6 16.5h1.34l1.156-3.081h4.993l1.156 3.081H16l-4.277-11h-1.446zm-1.385 6.856l2.085-5.5h.061l2.055 5.5H8.892z" fill="currentColor"/></svg>',
  'selection-more': '<svg viewBox="0 0 24 24" fill="none"><path d="M13.086 7.814a2 2 0 0 1 0-2.828l3.04-3.04a2 2 0 0 1 2.829 0l3.04 3.04a2 2 0 0 1 0 2.828l-3.04 3.04a2 2 0 0 1-2.829 0l-3.04-3.04Zm2.828-2.828L14.5 6.4l1.414 1.414.212.212 1.415 1.414 1.414-1.414.212-.212L20.58 6.4l-1.414-1.414-.212-.212-1.414-1.415-1.415 1.415-.212.212ZM4.2 2.199a2 2 0 0 0-2 2v4.5a2 2 0 0 0 2 2h4.5a2 2 0 0 0 2-2v-4.5a2 2 0 0 0-2-2H4.2Zm0 2h4.5v4.5H4.2v-4.5Zm0 9.101a2 2 0 0 0-2 2v4.5a2 2 0 0 0 2 2h4.5a2 2 0 0 0 2-2v-4.5a2 2 0 0 0-2-2H4.2Zm0 2h4.5v4.5H4.2v-4.5Zm11.1-2a2 2 0 0 0-2 2v4.501a2 2 0 0 0 2 2h4.5a2 2 0 0 0 2-2v-4.5a2 2 0 0 0-2-2h-4.5Zm0 2h4.5v4.501h-4.5v-4.5Z" fill="currentColor"/></svg>',
  'selection-share': '<svg viewBox="0 0 24 24" fill="none"><path d="M21.5 5c0-.552-.473-1-1.055-1H3.555C2.974 4 2.5 4.448 2.5 5s.473 1 1.056 1h16.889c.582 0 1.055-.448 1.055-1Zm-9.617 6c.647 0 1.172.448 1.172 1s-.525 1-1.172 1h-8.21c-.648 0-1.173-.448-1.173-1s.525-1 1.173-1h8.21Zm-3.167 7c.648 0 1.173.448 1.173 1s-.525 1-1.173 1H3.673c-.648 0-1.173-.448-1.173-1s.525-1 1.173-1h5.043Zm9.077-8.242a1 1 0 0 1 1.415 0l3.535 3.535a1 1 0 0 1 0 1.415l-3.535 3.535a1 1 0 0 1-1.415-1.414l1.822-1.822c-1.819.07-3.162.64-4.065 1.543-.965.965-1.55 2.435-1.55 4.45a1 1 0 1 1-2 0c0-2.403.706-4.434 2.136-5.864 1.356-1.356 3.251-2.06 5.491-2.13l-1.834-1.834a1 1 0 0 1 0-1.414Z" fill="currentColor"/></svg>',
  'selection-comment': '<svg viewBox="0 0 24 24" fill="none"><path d="M7 11a1 1 0 0 1 1-1h8a1 1 0 1 1 0 2H8a1 1 0 0 1-1-1Z" fill="currentColor"/><path d="M2 5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v11.5a2 2 0 0 1-2 2h-3.812a.5.5 0 0 0-.33.124l-2.541 2.224a2 2 0 0 1-2.634 0l-2.542-2.224a.5.5 0 0 0-.329-.124H4a2 2 0 0 1-2-2V5Zm2 0v11.5h3.812a2.5 2.5 0 0 1 1.646.619L12 19.343l2.542-2.224a2.5 2.5 0 0 1 1.646-.619H20V5H4Z" fill="currentColor"/></svg>',
  'selection-ask-doubao': '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.38892 1.96158C6.66161 1.74378 7.05189 1.78674 7.29053 2.04141C7.58896 2.35992 7.53069 2.8744 7.2063 3.16641C5.3975 4.79486 3.21678 8.30799 3.34204 9.95816C3.50307 9.87292 4.29972 9.57076 5.44263 9.57071C7.0904 9.57071 8.32617 10.8656 8.32617 12.5722C8.32604 14.3374 6.91418 15.7493 5.14893 15.7494C3.20691 15.7494 1.5 14.1609 1.5 11.2773C1.5 7.90301 3.8577 3.98398 6.38892 1.96158ZM5.02515 10.9499C4.11388 10.9499 3.375 11.6887 3.375 12.6C3.37506 13.5112 4.11391 14.2502 5.02515 14.2502C5.93632 14.2501 6.67524 13.5112 6.67529 12.6C6.67529 11.6888 5.93635 10.9499 5.02515 10.9499Z" fill="var(--text-title)"/><path d="M14.562 1.96158C14.8347 1.74369 15.2257 1.78669 15.4644 2.04141C15.7627 2.35993 15.7045 2.87443 15.3801 3.16641C13.5713 4.7948 11.3899 8.30794 11.5151 9.95816C11.6761 9.87292 12.4734 9.57071 13.6165 9.57071C15.2642 9.57072 16.5 10.8656 16.5 12.5722C16.4999 14.3375 15.0874 15.7494 13.322 15.7494C11.3801 15.7493 9.67383 14.1608 9.67383 11.2773C9.67383 7.90309 12.0309 3.98402 14.562 1.96158ZM13.2751 10.9499C12.3639 10.9499 11.625 11.6887 11.625 12.6C11.625 13.5112 12.3639 14.2502 13.2751 14.2502C14.1863 14.2501 14.9253 13.5112 14.9253 12.6C14.9253 11.6888 14.1863 10.9499 13.2751 10.9499Z" fill="var(--text-title)"/></svg>',
  // 高亮按钮：黄色小色块打底（飞书的高亮 icon 自带黄色），A 随 currentColor。
  'mark-highlight': wrap(`<rect x="3" y="3" width="10" height="10" rx="2" fill="${ICON_PALETTE.highlightSwatch}" stroke="none"/><text x="8" y="11.4" fill="${ICON_PALETTE.highlightGlyph}" stroke="none" font-family="Helvetica, Arial, sans-serif" font-size="9" font-weight="600" text-anchor="middle">A</text>`),
  // 块菜单「颜色」行的调色盘（飞书同款语义：调色盘 + 一笔）。
  palette: wrap('<path d="M8 2.6a5.4 5.4 0 1 0 0 10.8c1 0 1.4-.5 1.4-1.1 0-.9-.7-1.2-.7-2 0-.7.5-1.2 1.3-1.2h1.2c1.6 0 2.4-1 2.4-2.3C13.6 4.5 11.1 2.6 8 2.6z"/><circle cx="5.4" cy="6.4" r=".9" fill="currentColor" stroke="none"/><circle cx="8.2" cy="5" r=".9" fill="currentColor" stroke="none"/><circle cx="10.9" cy="6.6" r=".9" fill="currentColor" stroke="none"/>'),
  // —— P4-06 顶栏模式切换按钮（03 §顶栏右侧按钮组 #2：图标位 16×22）——
  // 文档三态复用 008-P02 实测的前导、勾选和展开图标。
  'mode-edit': wrap('<path d="M11.3 2.7a1.6 1.6 0 0 1 2.3 0l.6.6a1.6 1.6 0 0 1 0 2.3l-8 8L3 14.3l.7-3.2z"/><path d="m10.2 3.8 2.3 2.3"/>'),
  'mode-comment': wrap('<path d="M13.4 9.4a1.8 1.8 0 0 1-1.8 1.8H4.8L2.6 13.4V4.4a1.8 1.8 0 0 1 1.8-1.8h7.2a1.8 1.8 0 0 1 1.8 1.8z"/><path d="M5.4 6.4h5.2"/><path d="M5.4 9h3.2"/>'),
  'document-mode-edit': '<svg viewBox="0 0 24 24" fill="currentColor"><path d="m17.57 7.244-.006-.006.37-.37a1 1 0 0 0 .001-1.412l-3.434-3.453-.002-.002a1 1 0 0 0-1.414 0l-.705.706.01.01L2 13.186V17a1 1 0 0 0 1 1h3.814L17.57 7.244Zm-3.273.389-2.015-2.015 1.487-1.515 2.023 2.034-1.495 1.496Zm-3.415-.587 2.002 2.002-6.913 6.92h-.004l-1.934-1.935v-.003l6.849-6.984ZM3 20a1 1 0 1 0 0 2h18a1 1 0 1 0 0-2H3Z"/></svg>',
  'mode-suggest': '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M2 5a2 2 0 0 1 2-2h14.5a2 2 0 0 1 2 2v2h-2V5H4v15h3v2H4a2 2 0 0 1-2-2V5Z"/><path d="m22.475 13.308-.005-.005.308-.308a.833.833 0 0 0 .001-1.177l-2.863-2.879a.833.833 0 0 0-1.179 0l-.587.588.008.008L9.5 18.26v3.178c0 .46.373.834.833.834h3.179l8.963-8.964Zm-2.727.324-1.68-1.679 1.24-1.262 1.685 1.694-1.245 1.247Zm-2.846-.489 1.668 1.668-5.761 5.767h-.003l-1.612-1.613v-.002l5.708-5.82Z"/></svg>',
  'mode-read': '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M11.985 18.5c3.238 0 6.236-2.06 9.015-6.513C18.292 7.55 15.3 5.5 11.985 5.5 8.67 5.5 5.689 7.549 3 11.987c2.76 4.454 5.748 6.513 8.985 6.513ZM1.502 12.89a1.782 1.782 0 0 1 .023-1.838C4.428 6.017 7.915 3.5 11.984 3.5c4.086 0 7.594 2.538 10.523 7.614l.028.048c.296.519.294 1.16-.01 1.675-3.006 5.108-6.52 7.663-10.541 7.663-4.007 0-7.501-2.537-10.482-7.61ZM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm0-2a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"/></svg>',
  'mode-check': '<svg viewBox="0 0 24 24" fill="currentColor"><path d="m17.68 7.437 1.212 1.213a.523.523 0 0 1 0 .742l-7.828 7.828a.525.525 0 0 1-.742 0L5.85 12.749a.525.525 0 0 1 0-.743l1.213-1.212a.524.524 0 0 1 .742 0l2.888 2.887 6.244-6.245a.526.526 0 0 1 .743 0v.001Z"/></svg>',
  'mode-caret': '<svg viewBox="0 0 24 24" fill="currentColor"><path d="m3.414 7.086-.707.707a1 1 0 0 0 0 1.414l7.778 7.778a2 2 0 0 0 2.829 0l7.778-7.778a1 1 0 0 0 0-1.414l-.707-.707a1 1 0 0 0-1.415 0l-7.07 7.07-7.072-7.07a1 1 0 0 0-1.414 0Z"/></svg>',
  // —— P4-06 右下角帮助菜单 5 项（04 §3.5；图标区实测 16×16）——
  // 上传日志：纸面 + 向上箭头（对齐「导出/上报」语义）
  'help-log': wrap('<path d="M9.2 2.8H4.6a1.6 1.6 0 0 0-1.6 1.6v6.4a1.6 1.6 0 0 0 1.6 1.6h6.8a1.6 1.6 0 0 0 1.6-1.6V6.4z"/><path d="M9 2.8v3.6h3.4"/><path d="M8 12.4V8.4"/><path d="m6.4 9.9 1.6-1.6 1.6 1.6"/>'),
  // 联系客服：耳机 + 麦克风臂
  'help-support': wrap('<path d="M3.4 9.2V7.6a4.6 4.6 0 0 1 9.2 0v1.6"/><rect x="2.2" y="8.8" width="2.4" height="3.6" rx="1.2"/><rect x="11.4" y="8.8" width="2.4" height="3.6" rx="1.2"/><path d="M12.6 12.4v.4a1.8 1.8 0 0 1-1.8 1.8H9"/>'),
  // 功能更新：礼盒（飞书「功能更新」用礼盒/喇叭语义，取礼盒更好认）
  'help-whatsnew': wrap('<rect x="2.6" y="6" width="10.8" height="7.2" rx="1.4"/><path d="M2.6 9.2h10.8"/><path d="M8 6v7.2"/><path d="M8 6C7.2 4 5.9 3 4.9 3.6c-.9.6-.4 1.8 1.1 2.4"/><path d="M8 6c.8-2 2.1-3 3.1-2.4.9.6.4 1.8-1.1 2.4"/>'),
  // 帮助中心：问号圆环
  'help-center': wrap('<circle cx="8" cy="8" r="5.4"/><path d="M6.4 6.2a1.7 1.7 0 1 1 2.4 1.6c-.5.3-.8.7-.8 1.3v.3"/><path d="M8 11.6h.01" stroke-width="1.9"/>'),
  // 快捷键：键盘外形 + 三粒按键
  'help-keyboard': wrap('<rect x="2.2" y="4.4" width="11.6" height="7.2" rx="1.6"/><path d="M4.8 7h.01M7 7h.01M9.2 7h.01M11.4 7h.01" stroke-width="1.9"/><path d="M5.4 9.6h5.2"/>'),
  // —— P4-06 修订建议面板（07 §12.4：热区统一 16×16，图标本体 12/14 两档）——
  // 上下箭头 = 下一条 / 上一条建议；勾 = 接受修订。叉与链条直接复用 close / link，
  // 不重画（飞书那两颗的路径与通用叉/链一致，没必要为了「一物一图」多存两份）。
  // 字形未采集（07 只给了尺寸与色值）→ 取最通用的线性箭头/勾，与工具栏风格一致。
  'rev-next': wrap('<path d="M8 3.6v8.8"/><path d="m4.4 9 3.6 3.6L11.6 9"/>'),
  'rev-prev': wrap('<path d="M8 12.4V3.6"/><path d="m4.4 7 3.6-3.6L11.6 7"/>'),
  'rev-accept': wrap('<path d="m3.4 8.4 3.2 3.2 6-7.2"/>'),
  // 输入区右侧配图按钮（实测 16×16 占位，字形未采集）：取相框 + 山形，和飞书的图片语义一致。
  'rev-image': wrap('<rect x="2.6" y="3.4" width="10.8" height="9.2" rx="1.6"/><circle cx="6" cy="6.6" r="1"/><path d="m3.4 11 3.2-3.2 2.4 2.4 1.8-1.8 1.8 1.8"/>'),
  // 回复卡头像兜底（07 §12.3：灰底人形 SVG）。用半身剪影，别做成「两个圆」——
  // 32px 圆内头肩要留白，否则缩到 18px 就看不出是人。
  'rev-avatar': wrap('<circle cx="8" cy="5.5" r="2.7"/><path d="M3.1 13.7c0-2.6 2.2-4.4 4.9-4.4s4.9 1.8 4.9 4.4"/>'),
  // —— 链接悬浮卡 / 封面面板（04 §1.6 / §1.4）——
  // 这三颗规格里只有热区尺寸（链接卡 24×24 / 封面项图标到文字 20px），字形未采集，
  // 所以一律取语义最贴的线性符号与前两条线保持同一支线宽。
  // 编辑链接：铅笔（与「修订插入」区分开 —— 修订是勾/叉，编辑必须是笔）
  edit: wrap('<path d="M11.3 2.7a1.6 1.6 0 0 1 2.3 0l.6.6a1.6 1.6 0 0 1 0 2.3l-8 8L3 14.3l.7-3.2z"/><path d="m10.2 3.8 2.3 2.3"/>'),
  // 权限设置密码行的实心斜铅笔：flybook 真身是填充字形，描边 edit 在 16px 下几乎不可见（B22）。
  'pencil-solid': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor"><path d="M11.9 1.4a1.5 1.5 0 0 1 2.1 0l.6.6a1.5 1.5 0 0 1 0 2.1l-.4.4-2.7-2.7.4-.4ZM10.7 2.6 3.2 10.1l-.6 2.5 2.5-.6L12.6 4.5 10.7 2.6ZM2.3 12.9a.6.6 0 0 0-.2.5v.5h.5a.6.6 0 0 0 .5-.2l-.8-.8Z"/></svg>',
  // 更多：横向三点（飞书 24×24 更多按钮的标准字形）
  more: wrap('<circle cx="3.6" cy="8" r="1.15" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1.15" fill="currentColor" stroke="none"/><circle cx="12.4" cy="8" r="1.15" fill="currentColor" stroke="none"/>'),
  // 勾（04 §1.6.1：path 13×9）：不复用 rev-accept —— 那条虽然路径相同，
  // 但语义绑在「接受修订」上，改口径会让勾的确切用途失真。
  // 描边色不写死：用方由 currentColor 决定（当前主要挂在 --ld-brand-content 上）。
  check: wrap('<path d="m3.1 8.2 3.1 3.1 6.7-6.6"/>'),
  // 封面面板「选择图片」：与 rev-image 同款相框（同一件事不画两种图）
  image: wrap('<rect x="2.6" y="3.4" width="10.8" height="9.2" rx="1.6"/><circle cx="6" cy="6.6" r="1"/><path d="m3.4 11 3.2-3.2 2.4 2.4 1.8-1.8 1.8 1.8"/>'),
  // 封面面板「调整图片位置」：左右夹住图的两侧并双向拖动
  'cover-position': wrap('<path d="M8 1.8v12.4M1.8 8h12.4M5.9 4 8 1.8 10.1 4m-4.2 8L8 14.2l2.1-2.2M4 5.9 1.8 8 4 10.1m8-4.2L14.2 8 12 10.1"/>'),
  // —— 顶栏「新建」菜单与「通知」popover 专用（04 §4.6.3 / §4.6.4）——
  // 11 项里前 6 项与「知识库」是单色 `--ld-text-menu` 线框图标，后 4 项（画板/思维导图/流程图/
  // 上传及导入）是彩色图形 —— 颜色由项的 `iconColor` 走 `style.color` 覆盖，图标本身仍用
  // currentColor，这样彩色/单色两态共用同一份路径，不用画两套。
  'chevron-right': wrap('<path d="m6.2 4.2 3.8 3.8-3.8 3.8"/>'),
  'document-comment-menu-chevron': '<svg viewBox="0 0 24 24" fill="currentColor" data-icon="RightBoldOutlined"><path d="m7.586 20.486.707.707a1 1 0 0 0 1.414 0l7.778-7.778a2 2 0 0 0 0-2.829L9.707 2.808a1 1 0 0 0-1.414 0l-.707.707a1 1 0 0 0 0 1.414l7.07 7.072-7.07 7.07a1 1 0 0 0 0 1.415Z"/></svg>',
  'document-comment-original': '<svg viewBox="0 0 48 48" fill="currentColor" fill-rule="evenodd"><path d="M22.24 16h3.565L32 32h-3.53l-1.602-3.98h-5.624L19.584 32H16l6.24-16zM22 24h3l-1.466-4L22 24z"/><path d="M41.182 24c0-9.49-7.693-17.182-17.182-17.182a17.117 17.117 0 00-11.354 4.286l-1.94-3.36A20.913 20.913 0 0124 3c11.598 0 21 9.402 21 21 0 3.89-1.058 7.534-2.902 10.659l-2.278-3.945.007-.016L35.967 24h5.215zM9.959 14.094l3.002 5.138H7.488A17.19 17.19 0 006.818 24c0 9.49 7.693 17.182 17.182 17.182 5.534 0 10.457-2.616 13.599-6.68l2.033 3.522A20.947 20.947 0 0124 45C12.402 45 3 35.598 3 24c0-5.132 1.841-9.834 4.899-13.482l2.063 3.573-.003.003z"/></svg>',
  'chevrons-right': wrap('<path d="m3 3.5 4.5 4.5L3 12.5m5.5-9L13 8l-4.5 4.5"/>'),
  'comment-private': wrap('<path d="M5 7V5a3 3 0 1 1 6 0v2"/><path d="M3 7h10v7H3z" fill="currentColor" stroke="none"/><circle cx="8" cy="10.5" r="1.1" fill="var(--ld-comment-surface)" stroke="none"/>'),
  'comment-sidebar': wrap('<path d="M4.5 2.5h7a2 2 0 0 1 2 2v9l-3-2.5h-6a2 2 0 0 1-2-2V4.5a2 2 0 0 1 2-2Z"/><path d="M5.4 6.8h3.1"/><circle cx="10.7" cy="6.8" r=".75" fill="currentColor" stroke="none"/>'),
  // 飞书选区评论卡的可见 SVG，按用户授权复用。
  'comment-next': '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M2.293 7.707a1 1 0 0 1 1.414 0L12 16l8.293-8.293a1 1 0 1 1 1.414 1.414l-8.293 8.293a2 2 0 0 1-2.828 0L2.293 9.121a1 1 0 0 1 0-1.414Z"/></svg>',
  'comment-previous': '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M21.707 16.293a1 1 0 0 1-1.414 0L12 8l-8.293 8.293a1 1 0 0 1-1.414-1.414l8.293-8.293a2 2 0 0 1 2.828 0l8.293 8.293a1 1 0 0 1 0 1.414Z"/></svg>',
  'comment-resolve': '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0 2C5.925 23 1 18.075 1 12S5.925 1 12 1s11 4.925 11 11-4.925 11-11 11Zm-1.16-8.72 4.952-4.952a.996.996 0 0 1 1.409.005 1 1 0 0 1 .007 1.41c-1.888 1.905-3.752 3.842-5.685 5.7a.98.98 0 0 1-1.364-.001c-1.01-.98-1.993-1.992-2.983-2.993a1.003 1.003 0 0 1 .005-1.414.998.998 0 0 1 1.412-.002l2.247 2.247Z"/></svg>',
  'comment-reaction-filled': '<svg viewBox="0 0 14 14"><path fill="currentColor" d="M1.75 12.833h-.583a.29.29 0 01-.292-.291V4.958a.292.292 0 01.292-.291h.583a.292.292 0 01.292.291v7.584a.292.292 0 01-.292.291zm7-8.167h2.501c1.74 0 2.14 1.536 1.74 2.688l-1.74 4.582a1.237 1.237 0 01-1.196.902H3.204a.293.293 0 01-.292-.291v-7.59a.292.292 0 01.292-.291h.6a.583.583 0 00.477-.248L6.702.973c.164-.26.607-.46 1.078-.246.708.322 1.554 1.025 1.554 2.19 0 .44-.195 1.023-.585 1.749z"/></svg>',
  'comment-thumbs-up': wrap(`<g stroke="${ICON_PALETTE.reactionThumbOutline}" stroke-width=".75"><rect x="1.5" y="7.2" width="3" height="6.6" rx=".9" fill="${ICON_PALETTE.reactionThumbCuff}"/><path d="M4.5 8c1.3-.8 2.8-2.9 3.3-4.6l.3-1c.2-.5 1.2-.6 1.6 0 .6.9.4 2.3-.1 3.7h3.1c1 0 1.7.9 1.4 1.8l-1 4.5c-.2.9-1 1.5-1.9 1.5H7.8c-1.2 0-2.2-.5-3.3-1z" fill="${ICON_PALETTE.reactionThumb}"/><path d="M10.3 8.3h3.6m-4 2h3.6m-3.7 2h3.2" opacity=".55"/></g>`),
  'comment-quote-filled': '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M16.25 19.511 13.5 22.5c-.401.438-.957.68-1.5.68s-.967-.137-1.523-.68L7.75 19.511 3 19.5c-1.1-.011-2-.9-2-2v-13c0-1.1.9-2 2-2h18c1.1 0 2 .9 2 2v13c0 1.1-.9 1.989-2 2l-4.75.011ZM5.5 10.5v1a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-1a1 1 0 0 0-1-1h-1a1 1 0 0 0-1 1Zm6-1a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-1a1 1 0 0 0-1-1h-1Zm5 0a1 1 0 0 0-1 1v1a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-1a1 1 0 0 0-1-1h-1Z"/></svg>',
  'comment-launcher': wrap('<path d="M3 2.8h10a.9.9 0 0 1 .9.9v6.2a.9.9 0 0 1-.9.9H10l-2 2-2.2-2H3a.9.9 0 0 1-.9-.9V3.7a.9.9 0 0 1 .9-.9Z" stroke-width="1.333"/><path d="M5.4 6.7h5.2" stroke-width="1.333"/>'),
  'comment-reaction-add': wrap('<path d="M13.8 8a5.8 5.8 0 1 1-5.7-5.8m3.7 1.9h3.5m-1.75-1.75v3.5M5.7 9.8a2.7 2.7 0 0 0 4.6 0M6 6.8h.1m3.8 0h.1"/>'),
  'document-comments': wrap('<path d="M4.6 13H2.2V2.2h9.2v3.3M6.3 7h7.6v5.1H11l-2 1.8v-1.8H6.3zm2.2 2.6h3.2"/>'),
  // 钟身竖直两侧收到一条平底，裙边另画一条更宽的横线（飞书铃铛是「细横线裙边」，
  // 不是把梯形描边加粗 —— 后者在 16px 下会糊成一块）。
  bell: wrap('<path d="M4.4 10.2V5.9a3.6 3.6 0 0 1 7.2 0v4.3z"/><path d="M3.1 10.2h9.8"/><path d="M6.6 13a1.5 1.5 0 0 0 2.8 0"/>'),
  // 通知面板「关闭/开启通知」与「关注文档更新」：飞书真源分别是铃铛斜杠、圆勾、书签加号。
  'bell-off': wrap('<path d="M4.4 10.2V5.9a3.6 3.6 0 0 1 7.2 0v4.3z"/><path d="M3.1 10.2h9.8"/><path d="M6.6 13a1.5 1.5 0 0 0 2.8 0"/><path d="m2.2 2.2 11.6 11.6"/>'),
  'check-circle': wrap('<circle cx="8" cy="8" r="6"/><path d="m5.4 8.1 1.8 1.8 3.4-3.6"/>'),
  subscribe: wrap('<path d="M3.6 2.4h8.8v11.2L8 11l-4.4 2.6z"/><path d="M8 4.8v3.6"/><path d="M6.2 6.6h3.6"/>'),
  doc: wrap('<path d="M4.2 2.4h4.6l3 3v8.2H4.2z"/><path d="M8.6 2.4v3.2h3.2"/><path d="M6.2 8.6h3.6"/><path d="M6.2 11h3.6"/>'),
  'doc-grid': wrap('<rect x="2.6" y="2.6" width="10.8" height="10.8" rx="1.6"/><path d="M2.6 6.4h10.8"/><path d="M2.6 10.2h10.8"/><path d="M6.4 2.6v10.8"/>'),
  form: wrap('<rect x="2.6" y="2.6" width="10.8" height="10.8" rx="1.6"/><path d="M5.4 6.2h5.2"/><path d="M5.4 8.6h5.2"/><path d="M5.4 11h2.6"/>'),
  board: wrap('<rect x="2.4" y="3.4" width="11.2" height="9.2" rx="1.6"/><path d="M5.6 6.2v3.8" stroke-width="1.8"/><path d="m8.6 4.8 2.6 2.2-2.6 2.2z"/>'),
  mindmap: wrap('<circle cx="3.4" cy="8" r="1.5"/><circle cx="12.2" cy="4.4" r="1.3"/><circle cx="12.2" cy="11.6" r="1.3"/><path d="M4.9 8h3.2c1 0 1.4-.6 1.9-1.4"/><path d="M4.9 8h3.2c1 0 1.4.6 1.9 1.4"/>'),
  flow: wrap('<rect x="2.4" y="2.4" width="5" height="4" rx="1"/><rect x="8.6" y="9.6" width="5" height="4" rx="1"/><path d="M4.9 6.4v3.2h6.2"/>'),
  upload: wrap('<path d="M8 10.4V3.2"/><path d="m5.4 5.8 2.6-2.6 2.6 2.6"/><path d="M3 11.2v1.6h10v-1.6"/>'),
  'text-color': wrap('<path d="m4 12.6 3.1-8.8h1.8l3.1 8.8M5.2 9.3h5.6"/><path d="M2.8 14h10.4"/>'),
  'block-image': wrap('<rect x="2.4" y="2.4" width="11.2" height="11.2" rx="1.7"/><circle cx="5.7" cy="5.8" r="1.1"/><path d="m3.6 12 3.1-3.1 2.2 2.2 1.9-1.9 1.7 1.7"/>'),
  'block-table': '<svg viewBox="0 0 24 24" fill="none"><path d="M19.5 4.25v15.5H4V4.25h15.5ZM4 2.25a2 2 0 0 0-2 2v15.5a2 2 0 0 0 2 2h15.5a2 2 0 0 0 2-2V4.25a2 2 0 0 0-2-2H4Z" fill="currentColor"/><path d="M9.997 4.25v3.835H19.5v2H9.997v3.83H19.5v2H9.997v3.835h-2v-3.835H4v-2h3.997v-3.83H4v-2h3.997V4.25h2Z" fill="currentColor"/></svg>',
  'block-columns': wrap('<path d="M5 2.8v10.4M11 2.8v10.4" stroke-width="2.2"/>'),
  'block-details': wrap('<path d="m4.5 6.2 3.5 3.5 3.5-3.5"/>'),
  'block-template': wrap('<path d="m8 2.4 5.6 5.6L8 13.6 2.4 8 8 2.4Z"/><path d="M6.1 8h3.8"/>'),
  'block-diagram': wrap('<rect x="2.2" y="2.2" width="4.1" height="3.4" rx=".7"/><rect x="9.7" y="10.4" width="4.1" height="3.4" rx=".7"/><path d="M6.3 3.9h3.1v8.2M9.4 12.1H8"/>'),
  'mark-subscript': wrap('<path d="M2.8 4.3 7.2 8.7M7.2 4.3 2.8 8.7"/><path d="M9.6 10.2h3.7l-3.7 3.1h3.7"/>'),
  'mark-superscript': wrap('<path d="M2.8 7.7 7.2 12.1M7.2 7.7 2.8 12.1"/><path d="M9.6 5.8h3.7l-3.7-3.1h3.7"/>'),
  'block-callout': wrap('<rect x="2.4" y="2" width="11.2" height="6.4" rx=".8"/><path d="M2.4 11h11.2M2.4 14h7.2"/>'),
  'drag-handle': '<svg viewBox="0 0 24 24" fill="none"><path d="M8.25 6.5a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5Zm0 7.25a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5Zm1.75 5.5a1.75 1.75 0 1 1-3.5 0 1.75 1.75 0 0 1 3.5 0ZM14.753 6.5a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5ZM16.5 12a1.75 1.75 0 1 1-3.5 0 1.75 1.75 0 0 1 3.5 0Zm-1.747 9a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5Z" fill="currentColor"/></svg>',
}

export default ICONS
