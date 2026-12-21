// Chrome 79 支持 append，但没有 replaceChildren。只处理编辑器自己的节点。
export function replaceChildren(parent, ...children) {
  if (typeof parent.replaceChildren === 'function') return parent.replaceChildren(...children)
  parent.textContent = ''
  if (children.length) parent.append(...children)
}
