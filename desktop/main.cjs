const { app, BrowserWindow, protocol, Menu, ipcMain, dialog, shell, session: sessions } = require('electron')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { spawn } = require('node:child_process')
const { createWriteStream } = require('node:fs')
const { stat, readFile, writeFile, mkdir, rm, chmod, rename } = require('node:fs/promises')
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf', '.otf': 'font/otf' }

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true,
} }])

const origin = 'app://pdf-probe'
const csp = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; worker-src 'self' blob:; connect-src 'self' blob: https://fonts.gstatic.com; img-src 'self' blob: data:; font-src 'self' blob: data:; manifest-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'"
let window

/* ----- Updates -----
 * The page can only download public font files (see onBeforeRequest below). Update checks and downloads run here instead,
 * in their own session, and only for PDF Probe's GitHub releases. */
const releasesApi = 'https://api.github.com/repos/geek007git/PDF-Probe/releases?per_page=15'
const downloadPrefix = 'https://github.com/geek007git/PDF-Probe/releases/download/'
const offered = new Map()
let downloading = false
const fromApp = event => { try { return new URL(event.senderFrame.url).host === 'pdf-probe' } catch { return false } }
const updateSession = () => sessions.fromPartition('pdf-probe-updates')

async function checkReleases() {
  const response = await updateSession().fetch(releasesApi, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'PDF-Probe-Updater' }, cache: 'no-store' })
  if (!response.ok) throw new Error(response.status === 403 ? 'GitHub is limiting update checks. Try again later.' : 'Could not reach GitHub to check for updates.')
  const releases = await response.json()
  if (!Array.isArray(releases)) throw new Error('GitHub returned an unexpected answer.')
  offered.clear()
  for (const release of releases) for (const asset of release.assets ?? []) {
    if (typeof asset.browser_download_url === 'string' && asset.browser_download_url.startsWith(downloadPrefix)) offered.set(asset.browser_download_url, asset)
  }
  return releases
}

async function downloadUpdate(event, request) {
  const asset = offered.get(request?.url)
  if (!asset || asset.name !== request.name || !/^PDF-Probe-[\w.-]+\.(exe|dmg|AppImage)$/.test(asset.name)) throw new Error('This download is not a PDF Probe release.')
  if (downloading) throw new Error('An update is already downloading.')
  downloading = true
  const folder = path.join(app.getPath('temp'), 'pdf-probe-update')
  const partial = path.join(folder, asset.name + '.part')
  try {
    await mkdir(folder, { recursive: true })
    const response = await updateSession().fetch(asset.browser_download_url, { headers: { 'User-Agent': 'PDF-Probe-Updater' } })
    if (!response.ok || !response.body) throw new Error('The update could not be downloaded.')
    const total = Number(response.headers.get('content-length')) || asset.size || 0
    const hash = createHash('sha256')
    const file = createWriteStream(partial)
    let received = 0; let last = 0
    try {
      for await (const chunk of response.body) {
        hash.update(chunk)
        received += chunk.length
        if (!file.write(chunk)) await new Promise(resolve => file.once('drain', resolve))
        if (total && Date.now() - last > 150) { last = Date.now(); event.sender.send('update-progress', Math.min(0.99, received / total)) }
      }
    } finally { await new Promise(resolve => file.end(resolve)) }
    // Check the file against what GitHub lists for it.
    if (asset.size && received !== asset.size) throw new Error('The download was incomplete. Try again.')
    const digest = typeof asset.digest === 'string' && asset.digest.startsWith('sha256:') ? asset.digest.slice(7) : null
    if (digest && hash.digest('hex') !== digest.toLowerCase()) throw new Error('The download did not match the published checksum, so it was not used.')
    event.sender.send('update-progress', 1)
    const portable = !!process.env.PORTABLE_EXECUTABLE_FILE
    if (process.platform === 'win32' && /-Setup\.exe$/.test(asset.name) && !portable) {
      const installer = path.join(folder, asset.name)
      await rm(installer, { force: true }); await rename(partial, installer)
      spawn(installer, [], { detached: true, stdio: 'ignore' }).unref()
      setTimeout(() => app.quit(), 800)
      return 'installing'
    }
    // Portable, macOS and Linux copies are saved next to the user's downloads to replace the old one.
    const target = path.join(app.getPath('downloads'), asset.name)
    await rm(target, { force: true }); await rename(partial, target).catch(async () => { await writeFile(target, await readFile(partial)); await rm(partial, { force: true }) })
    if (process.platform === 'linux') await chmod(target, 0o755)
    if (process.platform === 'darwin') await shell.openPath(target)
    else shell.showItemInFolder(target)
    return 'saved'
  } catch (error) {
    await rm(partial, { force: true }).catch(() => {})
    throw error
  } finally { downloading = false }
}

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
  // Zoom shortcuts go to the page first: an open PDF zooms its pages, anything else zooms the interface.
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) return
    const direction = input.key === '+' || input.key === '=' || input.code === 'NumpadAdd' ? 'in'
      : input.key === '-' || input.key === '_' || input.code === 'NumpadSubtract' ? 'out'
      : input.key === '0' || input.code === 'Numpad0' ? 'reset' : null
    if (!direction) return
    event.preventDefault()
    window.webContents.send('zoom', direction)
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
  ipcMain.handle('update-check', event => { if (!fromApp(event)) throw new Error('Invalid request'); return checkReleases() })
  ipcMain.handle('update-install', (event, request) => { if (!fromApp(event)) throw new Error('Invalid request'); return downloadUpdate(event, request) })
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
    const fontDownload = details.method === 'GET' && /^https:\/\/fonts\.gstatic\.com\/s\/[\w/.-]+\.ttf$/.test(details.url)
    callback({ cancel: !fontDownload && !details.url.startsWith(origin + '/') && !/^(blob:|data:|devtools:)/.test(details.url) })
  })
  ipcMain.on('ui-zoom', (event, direction) => {
    const contents = event.sender
    if (new URL(event.senderFrame.url).host !== 'pdf-probe') return
    contents.zoomLevel = direction === 'reset' ? 0 : Math.max(-3, Math.min(4, contents.zoomLevel + (direction === 'in' ? 0.5 : -0.5)))
  })
  const zoom = direction => () => window?.webContents.send('zoom', direction)
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { role: 'fileMenu' }, { role: 'editMenu' },
    { label: 'View', submenu: [
      { role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' },
      // Shortcuts are handled before the page sees them (see before-input-event), so they are shown here but not registered.
      { label: 'Actual Size', accelerator: 'CommandOrControl+0', registerAccelerator: false, click: zoom('reset') },
      { label: 'Zoom In', accelerator: 'CommandOrControl+=', registerAccelerator: false, click: zoom('in') },
      { label: 'Zoom Out', accelerator: 'CommandOrControl+-', registerAccelerator: false, click: zoom('out') },
      { type: 'separator' }, { role: 'togglefullscreen' },
    ] },
    { role: 'windowMenu' },
  ]))
  await createWindow()
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) void createWindow() })
}).catch(error => { console.error(error); app.exit(1) })

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })

