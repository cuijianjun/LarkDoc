/**
 * 引用面板体系的 UI 工厂表（ui.ready 暴露给宿主/测试）。
 *
 * 独立挂载：不碰 commentPanel 内部 DOM，宿主按能力自行把 panel.node 放到
 * 文档尾；未配置 provider 时全部走空态/样例，无哑按钮。
 */
import '../styles/reference-panel.css'
import { createReferencePanelProvider, hasReferencePanelCapability, REFERENCE_PANEL_TEXT } from '../providers/referencePanel'
import { createReferencePanel, createReferenceVisibilityDialog } from '../ui/referencePanel'
import { createReferenceGraph, openReferenceGraph } from '../ui/referenceGraph'

/** 经 provider 切换引用列表可见性；无 provider 时静默降级，不抛错。 */
export function setReferenceVisibility(provider, visible) {
  const next = visible !== false
  if (provider && typeof provider.setReferenceVisibility === 'function') {
    return Promise.resolve(provider.setReferenceVisibility(next))
  }
  if (provider && typeof provider.setVisible === 'function') {
    return Promise.resolve(provider.setVisible(next))
  }
  return Promise.resolve(next)
}

export const uiReferenceFactories = {
  createReferencePanelProvider,
  hasReferencePanelCapability,
  createReferencePanel,
  createReferenceVisibilityDialog,
  createReferenceGraph,
  openReferenceGraph,
  setReferenceVisibility,
  REFERENCE_PANEL_TEXT,
}
