const { ipcRenderer, contextBridge } = require('electron')

// App updates: the desktop app checks GitHub and downloads the installer; the page only shows the result.
const plain = error => { throw new Error(String(error?.message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')) }
contextBridge.exposeInMainWorld('pdfProbeUpdates', {
  platform: () => ({ os: process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux', arch: process.arch, portable: !!process.env.PORTABLE_EXECUTABLE_FILE }),
  check: () => ipcRenderer.invoke('update-check').catch(plain),
  install: asset => ipcRenderer.invoke('update-install', { url: asset?.url, name: asset?.name }).catch(plain),
  onProgress: listener => {
    const handler = (_event, fraction) => { if (typeof fraction === 'number') listener(fraction) }
    ipcRenderer.on('update-progress', handler)
    return () => ipcRenderer.removeListener('update-progress', handler)
  },
})

// Zoom commands: an open PDF viewer or editor takes them (and cancels the event); otherwise the interface zooms.
ipcRenderer.on('zoom', (_event, direction) => {
  if (!['in', 'out', 'reset'].includes(direction)) return
  const handled = !window.dispatchEvent(new CustomEvent('pdfprobe:zoom', { detail: direction, cancelable: true }))
  if (!handled) ipcRenderer.send('ui-zoom', direction)
})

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
