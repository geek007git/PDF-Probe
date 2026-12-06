import { Capacitor, registerPlugin } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

export const isAndroid = Capacitor.getPlatform() === 'android'
const SystemBars = registerPlugin<{ setStyle(options: { style: 'LIGHT' | 'DARK' }): Promise<void> }>('SystemBars')
export async function updateSystemBars(theme: string) {
  if (isAndroid) await SystemBars.setStyle({ style: theme === 'dark' ? 'DARK' : 'LIGHT' })
}
const DocumentSave = registerPlugin<{
  save(options: { path: string; name: string; mime: string }): Promise<void>
  print(options: { title: string }): Promise<void>
  immersive(options: { enabled: boolean }): Promise<void>
  openDownload(options: { url: string }): Promise<void>
}>('DocumentSave')
/** Opens a PDF Probe release download in the browser, which saves the APK and offers to install it. */
export async function openReleaseDownload(url: string) {
  await DocumentSave.openDownload({ url })
}
/** Hides Android's status and navigation bars; a swipe from the edge shows them briefly. */
export async function setImmersive(enabled: boolean) {
  if (isAndroid) await DocumentSave.immersive({ enabled })
}
export async function printDocument(title: string) {
  if (isAndroid) await DocumentSave.print({ title })
  else window.print()
}

// Keep base64 bridge messages small; a whole OCR PDF can exceed WebView IPC limits.
async function stage(file: File) {
  const path = `exports/${crypto.randomUUID()}/${file.name.replace(/[^a-zA-Z0-9._-]/g, '_') || 'document'}`
  await Filesystem.writeFile({ path, directory: Directory.Cache, data: '', recursive: true })
  try {
    for (let offset = 0; offset < file.size; offset += 196608) {
      const bytes = new Uint8Array(await file.slice(offset, offset + 196608).arrayBuffer())
      let binary = ''
      for (const byte of bytes) binary += String.fromCharCode(byte)
      await Filesystem.appendFile({ path, directory: Directory.Cache, data: btoa(binary) })
    }
    return path
  } catch (error) {
    await Filesystem.deleteFile({ path, directory: Directory.Cache }).catch(() => {})
    throw error
  }
}

export async function saveAndroidFile(file: File) {
  const path = await stage(file)
  try { await DocumentSave.save({ path, name: file.name, mime: file.type || 'application/octet-stream' }) }
  finally { await Filesystem.deleteFile({ path, directory: Directory.Cache }).catch(() => {}) }
}

export async function shareAndroidFile(file: File) {
  const path = await stage(file)
  const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache })
  // Receivers can read after the chooser closes. Clean up on the next launch.
  try { await Share.share({ files: [uri], title: file.name }) }
  catch (cause) {
    if (cause instanceof Error && cause.message === 'Share canceled') throw new DOMException('Share cancelled.', 'AbortError')
    throw cause
  }
}

export async function clearAndroidExports() {
  if (isAndroid) await Filesystem.rmdir({ path: 'exports', directory: Directory.Cache, recursive: true }).catch(() => {})
}
