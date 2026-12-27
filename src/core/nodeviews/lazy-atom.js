import { replaceChildren } from '../../utils/replaceChildren'
import { syncAsyncBlockDomState } from '../blocks/shared'

/** Keep ProseMirror's node DOM stable while an atomic block's controls load. */
export function attachAtomDom(target, prepared) {
  if (!target) return prepared
  for (const { name, value } of prepared.attributes) {
    if (name === 'class') target.classList.add(...prepared.classList)
    else if (name !== 'style') target.setAttribute(name, value)
  }
  for (const key of Array.from(prepared.style)) {
    target.style.setProperty(key, prepared.style.getPropertyValue(key), prepared.style.getPropertyPriority(key))
  }
  replaceChildren(target, ...prepared.childNodes)
  return target
}

export function lazyAtomView(load, factoryName, tag, placeholder) {
  let factory, pending
  const tagFor = typeof tag === 'function' ? tag : () => tag
  function prepare() {
    if (!pending) pending = load().then(module => {
      const create = module[factoryName]
      if (typeof create !== 'function') throw new Error('BLOCK_VIEW_UNAVAILABLE')
      factory = create
      return factory
    }).catch(error => { pending = null; throw error })
    return pending
  }
  return props => {
    if (factory) return factory(props)
    const doc = props.view.dom.ownerDocument
    const dom = doc.createElement(tagFor(props.node))
    dom.setAttribute('contenteditable', 'false')
    if (placeholder) dom.className = placeholder.className
    let node = props.node, decorations = props.decorations, innerDecorations = props.innerDecorations
    let active, destroyed = false, selected = false
    function select() {
      if (active?.selectNode) {
        dom.classList.remove('ProseMirror-selectednode')
        if (!node.type.spec.draggable) dom.removeAttribute('draggable')
        active.selectNode()
      } else {
        dom.classList.add('ProseMirror-selectednode')
        if (!node.type.spec.draggable) dom.draggable = true
      }
    }
    function ready() {
      dom.setAttribute('aria-busy', 'true')
      dom.textContent = '正在加载区块…'
      prepare().then(create => {
        if (destroyed || props.editor.isDestroyed) return
        dom.removeAttribute('aria-busy')
        if (placeholder) dom.style.removeProperty('min-height')
        active = create({ ...props, node, decorations, innerDecorations }, dom)
        // Preserve the media node views' existing programmatic controls.
        for (const [name, value] of Object.entries(active)) if (!(name in nodeView)) nodeView[name] = value
        if (selected) select()
      }).catch(() => {
        if (destroyed || props.editor.isDestroyed) return
        dom.removeAttribute('aria-busy')
        const retry = doc.createElement('button')
        retry.type = 'button'
        retry.textContent = '区块加载失败，重试'
        retry.addEventListener('click', ready, { once: true })
        replaceChildren(dom, retry)
      })
    }
    function identify() {
      if (node.attrs.blockId) dom.setAttribute('data-block-id', node.attrs.blockId)
      else dom.removeAttribute('data-block-id')
      const state = node.attrs.asyncState
      if (state !== null && state !== undefined && state !== '') syncAsyncBlockDomState(dom, state)
      else if (dom.hasAttribute('data-async-state')) {
        dom.removeAttribute('data-async-state')
        for (const name of dom.classList) if (name.startsWith('is-async-')) { dom.classList.remove(name); break }
      }
      if (placeholder) dom.style.minHeight = `${placeholder.height(node)}px`
    }
    const nodeView = {
      dom,
      update(next, outer, inner) {
        if (next.type !== node.type || tagFor(next) !== dom.localName) return false
        if (active) return active.update?.(next, outer, inner) ?? false
        node = next; decorations = outer; innerDecorations = inner
        identify()
        return true
      },
      selectNode() { selected = true; select() },
      deselectNode() {
        selected = false
        if (active?.deselectNode) active.deselectNode()
        else {
          dom.classList.remove('ProseMirror-selectednode')
          if (!node.type.spec.draggable) dom.removeAttribute('draggable')
        }
      },
      stopEvent(event) { return active ? active.stopEvent?.(event) === true : !!event.target?.closest?.('button') },
      ignoreMutation(mutation) { return active?.ignoreMutation?.(mutation) ?? mutation.type !== 'selection' },
      destroy() { destroyed = true; active?.destroy?.() },
    }
    identify()
    ready()
    return nodeView
  }
}
