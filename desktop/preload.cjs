const { ipcRenderer } = require('electron')

window.addEventListener('DOMContentLoaded', () => {
  document.addEventListener('click', async event => {
    const link = event.target.closest?.('a[download]')
    if (!link || !link.href.startsWith('blob:app://pdf-probe/')) return
    event.preventDefault()
    try {
      const bytes = await (await fetch(link.href)).arrayBuffer()
      await ipcRenderer.invoke('save-document', { name: link.download, bytes })
    } catch (error) { console.error('Unable to save document:', error) }
  }, true)
})
