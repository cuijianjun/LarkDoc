/** All preview entry points share one on-demand implementation. */
export async function loadImageViewer() {
  const { createImageViewer } = await import('./image-viewer')
  return createImageViewer
}
