const { app, BrowserWindow, protocol, Menu, ipcMain, dialog } = require('electron')
const path = require('node:path')
const { stat, readFile, writeFile } = require('node:fs/promises')
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream' }

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true,
} }])

const origin = 'app://pdf-probe'
const csp = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; worker-src 'self' blob:; connect-src 'self' blob:; img-src 'self' blob: data:; font-src 'self' blob: data:; manifest-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'"
let window

async function createWindow() {
  window = new BrowserWindow({
    title: 'PDF Probe', width: 1280, height: 850, minWidth: 800, minHeight: 600,
    show: false, backgroundColor: '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, url) => {
    const target = new URL(url)
    if (url.startsWith('blob:' + origin + '/')) return
    if (target.protocol !== 'app:' || target.host !== 'pdf-probe') event.preventDefault()
  })
  window.once('ready-to-show', () => window.show())
  window.on('closed', () => { window = null })
  await window.loadURL(origin + '/')
}

app.whenReady().then(async () => {
  ipcMain.handle('save-document', async (event, payload) => {
    const sender = new URL(event.senderFrame.url)
    if (sender.protocol !== 'app:' || sender.host !== 'pdf-probe' ||
      typeof payload?.name !== 'string' || !(payload.bytes instanceof ArrayBuffer) || payload.bytes.byteLength > 512 * 1024 * 1024) throw new Error('Invalid document save request')
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      defaultPath: path.basename(payload.name), title: 'Save document',
    })
    if (!result.canceled && result.filePath) await writeFile(result.filePath, Buffer.from(payload.bytes))
  })
  const root = path.join(app.getAppPath(), 'dist')
  protocol.handle('app', async request => {
    try {
      const url = new URL(request.url)
      if (url.host !== 'pdf-probe' || !['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 403 })
      const pathname = decodeURIComponent(url.pathname)
      let file = path.resolve(root, '.' + pathname)
      if (!file.startsWith(root + path.sep) && file !== root) return new Response(null, { status: 403 })
      if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html')
      const bytes = await readFile(file)
      const headers = new Headers({ 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' })
      headers.set('Content-Security-Policy', csp)
      headers.set('X-Content-Type-Options', 'nosniff')
      return new Response(request.method === 'HEAD' ? null : bytes, { status: 200, headers })
    } catch { return new Response('Page unavailable', { status: 404 }) }
  })
  const session = require('electron').session.defaultSession
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  session.setPermissionCheckHandler(() => false)
  session.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !details.url.startsWith(origin + '/') && !/^(blob:|data:|devtools:)/.test(details.url) })
  })
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
  ]))
  await createWindow()
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) void createWindow() })
}).catch(error => { console.error(error); app.exit(1) })

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })

