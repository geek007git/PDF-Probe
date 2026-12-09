import { matchFont } from '../../../../packages/pdf-engine/font-catalog'
import type { FontCatalogue, FontMatch } from '../../../../packages/pdf-engine/font-catalog'

export type LibraryFont = { key: string; name: string; family: string; weight: number; italic: boolean; kind: 'family' | 'substitute' | 'imported'; requestedName?: string }
type LoadedFont = { font: LibraryFont; bytes: Uint8Array<ArrayBuffer>; characters: Set<number>; face: FontFace }
const loaded = new Map<string, LoadedFont>()
const pending = new Map<string, Promise<LibraryFont>>()
let catalogue: Promise<FontCatalogue> | undefined

export function fontCatalogue() {
  return catalogue ??= fetch('/fonts/catalog.json').then(async response => {
    if (!response.ok) throw new Error('The font catalogue could not be loaded.')
    return response.json() as Promise<FontCatalogue>
  }).catch(error => { catalogue = undefined; throw error })
}
export function loadedFont(font: LibraryFont | undefined) { return font ? loaded.get(font.key) : undefined }
export function supportsText(font: LibraryFont | undefined, text: string) {
  const data = loadedFont(font)
  return !!data && [...text].every(char => char === '\n' || char === '\r' || data.characters.has(char.codePointAt(0)!))
}
async function register(key: string, name: string, bytes: Uint8Array<ArrayBuffer>, weight: number, italic: boolean, kind: LibraryFont['kind']) {
  const { default: fontkit } = await import('@cantoo/fontkit')
  const parsed = fontkit.create(bytes)
  if (!parsed || !('characterSet' in parsed)) throw new Error('Choose a single TrueType or OpenType font file.')
  const permissions = (parsed as unknown as { 'OS/2'?: { fsType?: number | { restrictedLicenseEmbedding?: boolean } } })['OS/2']?.fsType
  if (typeof permissions === 'number' ? !!(permissions & 2) : permissions?.restrictedLicenseEmbedding) throw new Error('This font does not allow embedding.')
  const family = `library_${key.replace(/[^a-z0-9]/gi, '_')}`
  const face = new FontFace(family, bytes.buffer)
  await face.load()
  document.fonts.add(face)
  const font = { key, name, family, weight, italic, kind }
  loaded.set(key, { font, bytes, characters: new Set(parsed.characterSet), face })
  return font
}
export async function loadLibraryFont(match: FontMatch): Promise<LibraryFont> {
  const { font, variant, kind } = match
  const key = `${font.id}-${variant.weight}${variant.italic ? 'i' : ''}`
  const existing = loaded.get(key)
  if (existing) return { ...existing.font, kind }
  let job = pending.get(key)
  if (!job) {
    job = (async () => {
      const url = variant.local ?? variant.url
      if (!variant.local && !/^https:\/\/fonts\.gstatic\.com\/s\/[\w/.-]+\.ttf$/.test(url)) throw new Error('Invalid font download URL.')
      const cache = typeof caches !== 'undefined' ? await caches.open('pdf-probe-fonts-v1').catch(() => undefined) : undefined
      let response = await cache?.match(url)
      if (!response) {
        response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30000) })
        if (!response.ok) throw new Error('Font download failed. Connect to the internet or import the font file.')
      }
      const stored = response.clone()
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes.length > 40_000_000) throw new Error('This font exceeds the 40 MB limit.')
      const registered = await register(key, font.family, bytes, variant.weight, variant.italic, kind)
      if (cache) await cache.put(url, stored).catch(() => {})
      return registered
    })().finally(() => pending.delete(key))
    pending.set(key, job)
  }
  return { ...await job, kind }
}
export async function resolveFont(name: string, weight?: number, italic?: boolean) {
  const match = matchFont(await fontCatalogue(), name, weight, italic)
  return match ? { ...await loadLibraryFont(match), requestedName: name } : undefined
}
export async function importFont(file: File) {
  if (file.size > 40_000_000) throw new Error('Choose a font smaller than 40 MB.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('')
  const { default: fontkit } = await import('@cantoo/fontkit')
  const parsed = fontkit.create(bytes)
  if (!parsed || !('characterSet' in parsed)) throw new Error('Choose a single .ttf or .otf font.')
  const name = parsed.fullName || parsed.postscriptName || file.name
  return loaded.get(digest)?.font ?? register(digest, name, bytes, /bold/i.test(name) ? 700 : 400, /italic|oblique/i.test(name), 'imported')
}
