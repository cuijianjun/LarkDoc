import { closeHistory } from '@tiptap/pm/history'

export function stopCollaborationUndoCapture(editor) {
  editor.state.plugins.forEach(plugin => plugin.getState(editor.state)?.undoManager?.stopCapturing?.())
}

export function closeEditorHistory(editor) {
  stopCollaborationUndoCapture(editor)
  editor.view.dispatch(closeHistory(editor.state.tr))
}

export function withIsolatedHistory(editor, apply) {
  closeEditorHistory(editor)
  try { return apply() }
  finally { if (!editor.isDestroyed) closeEditorHistory(editor) }
}

export function dispatchIsolatedHistory(editor, transaction) {
  stopCollaborationUndoCapture(editor)
  try { editor.view.dispatch(closeHistory(transaction)) }
  finally { if (!editor.isDestroyed) closeEditorHistory(editor) }
}
