/**
 * Rebuilds an editable document from a PDF page: text becomes paragraphs with their fonts, sizes, styles and colours,
 * aligned rows become tables, two-column text becomes Word columns, and pictures and drawn figures become images.
 * All positions are in PDF points measured from the top-left corner of the page as displayed.
 */
import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { zlibSync } from 'fflate'

export type Align = 'left' | 'center' | 'right' | 'both'
export type Run = { text: string; font: string; size: number; bold: boolean; italic: boolean; color: string; script?: 'superscript' | 'subscript'; link?: string; rtl?: boolean; field?: 'page' | 'pages' }
export type Tab = { pos: number; align: 'left' | 'right' }
export type Paragraph = {
  kind: 'paragraph'; runs: Run[]; align: Align; left: number; right: number; firstLine: number; before: number
  line: number | null; tabs: Tab[]; shade?: string; heading?: number; rtl: boolean; size: number; chars: number
  /** The last line runs to the margin, so the paragraph may continue in the next column. */
  open?: boolean
}
export type Picture = { kind: 'picture'; media: number; width: number; height: number; align: Align; left: number; before: number }
export type Table = { kind: 'table'; left: number; before: number; widths: number[]; heights: number[]; rows: Paragraph[][][]; shades: Array<Array<string | undefined>>; borders: boolean; inset: number }
export type Block = Paragraph | Picture | Table
export type Section = { columns: null | { widths: [number, number]; space: number }; blocks: Block[][] }
export type Backdrop = { media: number; x: number; y: number; width: number; height: number }
export type FlowPage = { width: number; height: number; margins: { top: number; right: number; bottom: number; left: number; header: number; footer: number }; sections: Section[]; backdrops: Backdrop[] }
/** A running header or footer repeated on the pages; a page number in it becomes a page-number field. */
export type Running = { paragraph: Paragraph; distance: number }
export type Media = { bytes: Uint8Array; type: 'png' | 'jpeg' }
export type FlowDocument = { pages: FlowPage[]; media: Media[]; font: string; size: number; scanned: number; garbled: boolean; text: number; header?: Running; footer?: Running }

/** Renders a page to RGBA pixels, if this environment can draw. */
export type Renderer = (page: PDFPageProxy, scale: number) => Promise<{ data: Uint8ClampedArray; width: number; height: number } | null>
/** Encodes opaque RGBA pixels as JPEG, if this environment can. */
export type JpegEncoder = (data: Uint8ClampedArray, width: number, height: number) => Promise<Uint8Array | null>

type Matrix = [number, number, number, number, number, number]
type Box = { x0: number; y0: number; x1: number; y1: number }
type Item = {
  str: string; x: number; right: number; baseline: number; top: number; bottom: number; size: number
  font: string; bold: boolean; italic: boolean; color: string; shade?: string; rtl: boolean; link?: string
}
type Segment = { items: Item[]; x: number; right: number }
type Line = {
  items: Item[]; segments: Segment[]; x: number; right: number; top: number; bottom: number; baseline: number; size: number
  picture?: { media: number; width: number; height: number }
}

const multiply = (a: number[], b: number[]): Matrix => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]
const apply = (m: number[], x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
function boxOf(m: number[], x0: number, y0: number, x1: number, y1: number): Box {
  const points = [apply(m, x0, y0), apply(m, x1, y0), apply(m, x0, y1), apply(m, x1, y1)]
  return { x0: Math.min(...points.map(p => p[0])), y0: Math.min(...points.map(p => p[1])), x1: Math.max(...points.map(p => p[0])), y1: Math.max(...points.map(p => p[1])) }
}
const area = (b: Box) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0)
const median = (values: number[]) => { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)] ?? 0 }
const hex = (r: number, g: number, b: number) => [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()

/* ----- Fonts ----- */
const known: Array<[RegExp, string]> = [
  [/^(helvetica|arial)/i, 'Arial'], [/^times/i, 'Times New Roman'], [/^courier/i, 'Courier New'], [/^symbol/i, 'Symbol'],
  [/^zapfdingbats/i, 'Wingdings'], [/^calibri/i, 'Calibri'], [/^cambria/i, 'Cambria'], [/^georgia/i, 'Georgia'], [/^verdana/i, 'Verdana'],
  [/^tahoma/i, 'Tahoma'], [/^garamond/i, 'Garamond'], [/^segoeui/i, 'Segoe UI'], [/^bookantiqua/i, 'Book Antiqua'], [/^centurygothic/i, 'Century Gothic'],
  [/^trebuchet/i, 'Trebuchet MS'], [/^palatino/i, 'Palatino Linotype'], [/^consolas/i, 'Consolas'], [/^aptos/i, 'Aptos'], [/^liberationsans/i, 'Arial'],
  [/^liberationserif/i, 'Times New Roman'], [/^liberationmono/i, 'Courier New'], [/^dejavusans(?!mono)/i, 'DejaVu Sans'], [/^nimbussan/i, 'Arial'],
  [/^nimbusrom/i, 'Times New Roman'], [/^nimbusmon/i, 'Courier New'], [/^roboto/i, 'Roboto'], [/^opensans/i, 'Open Sans'], [/^lato/i, 'Lato'],
  [/^cmr|^lmroman|^computermodern/i, 'Cambria'], [/^cmss|^lmsans/i, 'Arial'], [/^cmtt|^lmmono/i, 'Courier New'], [/^mangal/i, 'Mangal'], [/^nirmala/i, 'Nirmala UI'],
]
export function fontFamily(raw: string, serif: boolean, mono: boolean) {
  const base = raw.replace(/^[A-Z]{6}\+/, '').split(/[-,]/)[0].replace(/(PSMT|PS|MT|Std|Pro|LT)$/g, '')
  const compact = base.replace(/[\s_]/g, '')
  for (const [pattern, name] of known) if (pattern.test(compact)) return name
  // Generated or meaningless names, such as F1 or g_d0_f2, say nothing about the face.
  if (!compact || compact.length < 3 || /^(g_|[FTC]\d|TT\d|f\d|font\d|Type3)/i.test(base) || /^gd\d/i.test(compact)) return mono ? 'Courier New' : serif ? 'Times New Roman' : 'Arial'
  return compact.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/(Bold|Italic|Oblique|Regular|Roman|Medium|Light|Semibold|Black|Heavy|Book)$/i, '').trim() || 'Arial'
}

/* ----- PNG ----- */
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  let crc = 0xffffffff
  for (let i = 4; i < 8 + data.length; i++) crc = crcTable[(crc ^ out[i]) & 255] ^ (crc >>> 8)
  view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0)
  return out
}
/** Encodes RGBA pixels as a PNG, dropping the alpha channel when every pixel is opaque. */
export function encodePng(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number) {
  let opaque = true
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) { opaque = false; break }
  const channels = opaque ? 3 : 4
  const raw = new Uint8Array((width * channels + 1) * height)
  for (let y = 0, o = 0; y < height; y++) {
    raw[o++] = 0
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      raw[o++] = rgba[i]; raw[o++] = rgba[i + 1]; raw[o++] = rgba[i + 2]
      if (!opaque) raw[o++] = rgba[i + 3]
    }
  }
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width); view.setUint32(4, height)
  header[8] = 8; header[9] = opaque ? 2 : 6
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlibSync(raw, { level: 6 })), chunk('IEND', new Uint8Array())]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const part of parts) { out.set(part, at); at += part.length }
  return out
}

type ImageData = { width: number; height: number; kind?: number; data?: Uint8Array | Uint8ClampedArray; bitmap?: ImageBitmap }
function decodeImage(image: ImageData) {
  const { width, height, kind, data } = image
  if (!width || !height || width * height > 40_000_000) return null
  const out = new Uint8ClampedArray(width * height * 4)
  if (image.bitmap) {
    if (typeof OffscreenCanvas !== 'function') return null
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(image.bitmap, 0, 0)
    return context.getImageData(0, 0, width, height).data
  }
  if (!data) return null
  if (kind === 3) out.set(data.subarray(0, out.length))
  else if (kind === 2) for (let i = 0, j = 0; i < out.length; i += 4, j += 3) { out[i] = data[j]; out[i + 1] = data[j + 1]; out[i + 2] = data[j + 2]; out[i + 3] = 255 }
  else if (kind === 1) {
    const row = Math.ceil(width / 8)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const on = (data[y * row + (x >> 3)] >> (7 - (x & 7))) & 1
      const i = (y * width + x) * 4
      out[i] = out[i + 1] = out[i + 2] = on ? 255 : 0; out[i + 3] = 255
    }
  } else return null
  return out
}

/** Redraws an image in the orientation it is shown on the page. */
function orient(pixels: Uint8ClampedArray, width: number, height: number, m: number[], box: Box) {
  const scale = Math.max(width / Math.hypot(m[0], m[1]), height / Math.hypot(m[2], m[3]))
  let ow = Math.max(1, Math.round((box.x1 - box.x0) * scale))
  let oh = Math.max(1, Math.round((box.y1 - box.y0) * scale))
  const shrink = Math.max(1, ow / 3000, oh / 3000, Math.sqrt(ow * oh / 9_000_000))
  ow = Math.max(1, Math.round(ow / shrink)); oh = Math.max(1, Math.round(oh / shrink))
  const det = m[0] * m[3] - m[1] * m[2]
  if (!det) return null
  const inverse = [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det]
  const out = new Uint8ClampedArray(ow * oh * 4)
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const dx = box.x0 + (x + 0.5) / ow * (box.x1 - box.x0) - m[4]
    const dy = box.y0 + (y + 0.5) / oh * (box.y1 - box.y0) - m[5]
    const u = inverse[0] * dx + inverse[2] * dy
    const v = inverse[1] * dx + inverse[3] * dy
    if (u < 0 || u >= 1 || v <= 0 || v > 1) continue
    const sx = Math.min(width - 1, Math.floor(u * width))
    const sy = Math.min(height - 1, Math.floor((1 - v) * height))
    const s = (sy * width + sx) * 4
    const o = (y * ow + x) * 4
    out[o] = pixels[s]; out[o + 1] = pixels[s + 1]; out[o + 2] = pixels[s + 2]; out[o + 3] = pixels[s + 3]
  }
  return { data: out, width: ow, height: oh }
}

/* ----- Page reading ----- */
type Raw = {
  width: number; height: number; lines: Line[]; backdrops: Backdrop[]; rulings: Box[]; chars: number; odd: number
}

const bullet = /^(?:[•·▪▫●◦○■□◆◇►▶➢➤✓✔❖\-–—*]|\(?\d{1,3}[.)]|\(?[a-zA-Z][.)]|\(?[ivxlcIVXLC]{1,5}[.)])$/

class Reader {
  media: Media[] = []
  private cache = new Map<string, number>()
  private render?: Renderer
  private jpeg?: JpegEncoder
  constructor(render?: Renderer, jpeg?: JpegEncoder) { this.render = render; this.jpeg = jpeg }

  async addMedia(key: string | null, data: Uint8ClampedArray, width: number, height: number) {
    if (key && this.cache.has(key)) return this.cache.get(key)!
    let opaque = true
    for (let i = 3; i < data.length; i += 16) if (data[i] !== 255) { opaque = false; break }
    let entry: Media | null = null
    // Photographs are far smaller as JPEG; drawings and transparent images stay PNG.
    if (opaque && width * height > 160_000 && this.jpeg) {
      const bytes = await this.jpeg(data, width, height).catch(() => null)
      if (bytes) entry = { bytes, type: 'jpeg' }
    }
    entry ??= { bytes: encodePng(data, width, height), type: 'png' }
    this.media.push(entry)
    const index = this.media.length - 1
    if (key) this.cache.set(key, index)
    return index
  }

  async read(page: PDFPageProxy): Promise<Raw> {
    const viewport = page.getViewport({ scale: 1 })
    const W = viewport.width
    const H = viewport.height
    const operators = await page.getOperatorList()
    const content = await page.getTextContent()
    const annotations = await page.getAnnotations().catch(() => [] as Array<Record<string, unknown>>)

    // Walk the drawing operations for images and painted shapes.
    let ctm: Matrix = [1, 0, 0, 1, 0, 0]
    const stack: Matrix[] = []
    const images: Array<{ box: Box; m: number[]; source: unknown; key: string | null }> = []
    const shapes: Box[] = []
    const { fnArray, argsArray } = operators
    for (let i = 0; i < fnArray.length; i++) {
      const fn = fnArray[i]
      const args = argsArray[i] as unknown[]
      if (fn === OPS.save) stack.push(ctm)
      else if (fn === OPS.restore) ctm = stack.pop() ?? ctm
      else if (fn === OPS.transform) ctm = multiply(ctm, args as number[])
      else if (fn === OPS.paintFormXObjectBegin) { stack.push(ctm); if (Array.isArray(args[0])) ctm = multiply(ctm, args[0] as number[]) }
      else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm
      else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
        const m = multiply(viewport.transform, ctm)
        const box = boxOf(m, 0, 0, 1, 1)
        if (box.x1 - box.x0 < 3 || box.y1 - box.y0 < 3) continue
        images.push({ box, m, source: args[0], key: typeof args[0] === 'string' ? `${args[0]}:${m.slice(0, 4).map(v => Math.round(v)).join(',')}` : null })
      } else if (fn === OPS.constructPath) {
        const [op, , minMax] = args as [number, unknown, ArrayLike<number> | null]
        if (op === OPS.endPath || !minMax || minMax.length < 4 || !Number.isFinite(minMax[0])) continue
        shapes.push(boxOf(multiply(viewport.transform, ctm), minMax[0], minMax[1], minMax[2], minMax[3]))
      }
    }

    // Page pixels give text colours, backgrounds and drawn figures.
    const scale = Math.min(2, Math.sqrt(4_000_000 / (W * H)))
    const pixels = this.render ? await this.render(page, scale).catch(() => null) : null
    const sample = (box: Box) => {
      if (!pixels) return { color: '000000' }
      const x0 = Math.max(0, Math.floor(box.x0 * scale)); const x1 = Math.min(pixels.width, Math.ceil(box.x1 * scale))
      const y0 = Math.max(0, Math.floor(box.y0 * scale)); const y1 = Math.min(pixels.height, Math.ceil(box.y1 * scale))
      if (x1 <= x0 || y1 <= y0) return { color: '000000' }
      const step = Math.max(1, Math.floor(Math.sqrt((x1 - x0) * (y1 - y0) / 1600)))
      const counts = new Map<number, number>()
      const seen: number[] = []
      for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
        const i = (y * pixels.width + x) * 4
        const q = (pixels.data[i] >> 4) << 8 | (pixels.data[i + 1] >> 4) << 4 | pixels.data[i + 2] >> 4
        counts.set(q, (counts.get(q) ?? 0) + 1)
        seen.push(i)
      }
      let background = 0xfff; let most = -1
      for (const [q, n] of counts) if (n > most) { most = n; background = q }
      const br = ((background >> 8) & 15) * 17; const bg = ((background >> 4) & 15) * 17; const bb = (background & 15) * 17
      const distance = (i: number) => Math.abs(pixels.data[i] - br) + Math.abs(pixels.data[i + 1] - bg) + Math.abs(pixels.data[i + 2] - bb)
      let far = 0
      for (const i of seen) far = Math.max(far, distance(i))
      let color = '000000'
      if (far > 90) {
        let r = 0; let g = 0; let b = 0; let n = 0
        for (const i of seen) if (distance(i) >= far * 0.75) { r += pixels.data[i]; g += pixels.data[i + 1]; b += pixels.data[i + 2]; n++ }
        color = hex(r / n, g / n, b / n)
        // Near-black antialiased text reads as pure black.
        if (r / n < 60 && g / n < 60 && b / n < 60 && Math.max(r, g, b) / n - Math.min(r, g, b) / n < 25) color = '000000'
      }
      const shade = br + bg + bb < 720 ? hex(br, bg, bb) : undefined
      return { color, shade }
    }

    // Links
    const links: Array<{ box: Box; url: string }> = []
    for (const annotation of annotations) {
      if (annotation.subtype !== 'Link' || typeof annotation.url !== 'string' || !/^(https?:|mailto:)/i.test(annotation.url)) continue
      const rect = annotation.rect as number[]
      if (!Array.isArray(rect) || rect.length < 4) continue
      links.push({ box: boxOf(viewport.transform, rect[0], rect[1], rect[2], rect[3]), url: annotation.url })
    }

    // Text
    const items: Item[] = []
    const turned: Item[][] = []
    let chars = 0; let odd = 0
    const fonts = new Map<string, { font: string; bold: boolean; italic: boolean }>()
    for (const entry of content.items) {
      if (!('str' in entry) || !entry.str || !entry.str.trim()) continue
      const m = multiply(viewport.transform, entry.transform)
      const along = Math.hypot(m[0], m[1])
      const size = Math.hypot(m[2], m[3]) || entry.height
      if (!along || !size || size < 1) continue
      const style = content.styles[entry.fontName] as { fontFamily?: string; ascent?: number; descent?: number } | undefined
      let face = fonts.get(entry.fontName)
      if (!face) {
        let info: { name?: string; bold?: boolean; italic?: boolean; black?: boolean; isSerifFont?: boolean; isMonospace?: boolean } = {}
        try { info = page.commonObjs.get(entry.fontName) as typeof info } catch { /* font not loaded */ }
        const name = String(info?.name ?? '')
        face = {
          font: fontFamily(name, info?.isSerifFont ?? style?.fontFamily === 'serif', info?.isMonospace ?? style?.fontFamily === 'monospace'),
          bold: !!info?.bold || !!info?.black || /bold|black|heavy|semibold|demi/i.test(name),
          italic: !!info?.italic || /italic|oblique/i.test(name),
        }
        fonts.set(entry.fontName, face)
      }
      const ascent = style?.ascent && style.ascent > 0.3 && style.ascent < 1.3 ? style.ascent : 0.8
      const descent = style?.descent && Math.abs(style.descent) < 0.6 ? Math.abs(style.descent) : 0.2
      for (const ch of entry.str) { chars++; const code = ch.codePointAt(0)!; if (code === 0xfffd || (code >= 0xe000 && code <= 0xf8ff) || code < 32) odd++ }
      const horizontal = m[0] > 0 && Math.abs(m[1]) < 0.05 * along
      const item: Item = {
        str: entry.str, x: m[4], right: m[4] + entry.width, baseline: m[5], top: m[5] - ascent * size, bottom: m[5] + descent * size, size,
        ...face, color: '000000', rtl: entry.dir === 'rtl',
      }
      if (!horizontal) {
        const group = turned.find(list => list[0] && Math.abs(list[0].size - size) < 1)
        if (group) group.push(item); else turned.push([item])
        continue
      }
      const box = { x0: item.x, y0: item.top, x1: item.right, y1: item.bottom }
      Object.assign(item, sample(box))
      const centre = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2]
      item.link = links.find(link => centre[0] >= link.box.x0 && centre[0] <= link.box.x1 && centre[1] >= link.box.y0 && centre[1] <= link.box.y1)?.url
      items.push(item)
    }

    // Large images behind the text become page backdrops; others flow with the text.
    const backdrops: Backdrop[] = []
    const pictures: Line[] = []
    const objects = page.objs as unknown as { get(id: string): unknown }
    const common = page.commonObjs as unknown as { get(id: string): unknown }
    for (const image of images) {
      let data: ImageData | null = null
      try {
        data = (typeof image.source === 'string'
          ? (image.source.startsWith('g_') ? common.get(image.source) : objects.get(image.source))
          : image.source) as ImageData | null
      } catch { data = null }
      if (!data) continue
      const decoded = decodeImage(data)
      if (!decoded) continue
      const shown = orient(decoded, data.width, data.height, image.m, image.box)
      if (!shown) continue
      const media = await this.addMedia(image.key, shown.data, shown.width, shown.height)
      const { box } = image
      const width = box.x1 - box.x0; const height = box.y1 - box.y0
      const covered = items.filter(item => item.x < box.x1 && item.right > box.x0 && item.top < box.y1 && item.bottom > box.y0).length
      if (area(box) > 0.4 * W * H || covered >= 3) backdrops.push({ media, x: box.x0, y: box.y0, width, height })
      else pictures.push(pictureLine(media, box))
    }

    // Groups of painted shapes with little text inside are figures, such as charts and diagrams: keep them as pictures.
    const rulings: Box[] = []
    const groups: Array<Box & { count: number; thin: number }> = []
    for (const shape of shapes) {
      const w = shape.x1 - shape.x0; const h = shape.y1 - shape.y0
      if (w * h > 0.6 * W * H) continue
      if (w < 2 || h < 2) rulings.push(shape)
      if (shapes.length > 20_000) continue
      // Straight rules and cell outlines are what tables are drawn with; charts and diagrams have other shapes too.
      const straight = w < 2 || h < 2
      let merged: Box & { count: number; thin: number } = { ...shape, count: 1, thin: straight ? 1 : 0 }
      for (let g = groups.length - 1; g >= 0; g--) {
        const other = groups[g]
        if (other.x0 - 4 <= merged.x1 && merged.x0 <= other.x1 + 4 && other.y0 - 4 <= merged.y1 && merged.y0 <= other.y1 + 4) {
          merged = { x0: Math.min(other.x0, merged.x0), y0: Math.min(other.y0, merged.y0), x1: Math.max(other.x1, merged.x1), y1: Math.max(other.y1, merged.y1), count: other.count + merged.count, thin: other.thin + merged.thin }
          groups.splice(g, 1)
        }
      }
      groups.push(merged)
    }
    let kept = items
    if (pixels) for (const group of groups) {
      const w = group.x1 - group.x0; const h = group.y1 - group.y0
      if (group.count < 3 || w < 30 || h < 30 || w * h < 2500 || w * h > 0.85 * W * H) continue
      const inside = (item: Item) => (item.x + item.right) / 2 >= group.x0 - 2 && (item.x + item.right) / 2 <= group.x1 + 2 && (item.top + item.bottom) / 2 >= group.y0 - 2 && (item.top + item.bottom) / 2 <= group.y1 + 2
      const within = kept.filter(inside)
      const text = within.reduce((n, item) => n + item.str.length, 0)
      if (text / (w * h) > 0.002) continue
      // A grid of rules with rows of text in it is a table, which stays editable.
      const rows = new Set(within.map(item => Math.round(item.baseline / 4))).size
      if (group.thin >= 0.6 * group.count && rows >= 2) continue
      // So is a box or a shaded band behind text.
      if (group.count - group.thin <= 2 && within.length >= 2) continue
      const box = { x0: Math.max(0, group.x0 - 2), y0: Math.max(0, group.y0 - 2), x1: Math.min(W, group.x1 + 2), y1: Math.min(H, group.y1 + 2) }
      const px0 = Math.floor(box.x0 * scale); const py0 = Math.floor(box.y0 * scale)
      const pw = Math.min(pixels.width - px0, Math.ceil((box.x1 - box.x0) * scale)); const ph = Math.min(pixels.height - py0, Math.ceil((box.y1 - box.y0) * scale))
      if (pw < 2 || ph < 2) continue
      const crop = new Uint8ClampedArray(pw * ph * 4)
      for (let y = 0; y < ph; y++) crop.set(pixels.data.subarray(((py0 + y) * pixels.width + px0) * 4, ((py0 + y) * pixels.width + px0 + pw) * 4), y * pw * 4)
      const media = await this.addMedia(null, crop, pw, ph)
      kept = kept.filter(item => !inside(item))
      for (let p = pictures.length - 1; p >= 0; p--) if (pictures[p].x >= box.x0 - 1 && pictures[p].right <= box.x1 + 1 && pictures[p].top >= box.y0 - 1 && pictures[p].bottom <= box.y1 + 1) pictures.splice(p, 1)
      pictures.push(pictureLine(media, box))
    }

    const lines = [...buildLines(kept), ...pictures].sort((a, b) => a.top - b.top || a.x - b.x)
    // Text set at an angle follows the page in plain paragraphs.
    for (const group of turned) {
      const text = group.map(item => item.str).join(' ')
      const item = { ...group[0], str: text, x: 0, right: 0, top: H, bottom: H, baseline: H }
      lines.push({ items: [item], segments: [{ items: [item], x: 0, right: 0 }], x: 0, right: 0, top: H, bottom: H, baseline: H, size: item.size })
    }
    return { width: W, height: H, lines, backdrops, rulings, chars, odd }
  }
}

function pictureLine(media: number, box: Box): Line {
  return { items: [], segments: [], x: box.x0, right: box.x1, top: box.y0, bottom: box.y1, baseline: box.y1, size: 0, picture: { media, width: box.x1 - box.x0, height: box.y1 - box.y0 } }
}

function buildLines(items: Item[]): Line[] {
  const sorted = [...items].sort((a, b) => a.baseline - b.baseline || a.x - b.x)
  const groups: Array<{ baseline: number; size: number; items: Item[] }> = []
  for (const item of sorted) {
    const last = groups.at(-1)
    if (last && Math.abs(item.baseline - last.baseline) < 0.45 * Math.max(last.size, item.size)) {
      last.items.push(item)
      if (item.size > last.size) { last.size = item.size; last.baseline = item.baseline }
    } else groups.push({ baseline: item.baseline, size: item.size, items: [item] })
  }
  return groups.map(group => {
    const rtl = group.items.filter(item => item.rtl).length > group.items.length / 2
    const ordered = [...group.items].sort((a, b) => rtl ? b.x - a.x : a.x - b.x)
    const kept: Item[] = []
    for (const item of ordered) {
      const previous = kept.at(-1)
      // Text painted twice with a small offset is a fake bold.
      if (previous && previous.str === item.str && Math.abs(previous.x - item.x) < 0.3 * item.size) { previous.bold = true; continue }
      kept.push(item)
    }
    const segments: Segment[] = []
    for (const item of kept) {
      const segment = segments.at(-1)
      const gap = segment ? (rtl ? segment.x - item.right : item.x - segment.right) : 0
      if (segment && gap < Math.max(1.5 * item.size, 10)) {
        segment.items.push(item); segment.x = Math.min(segment.x, item.x); segment.right = Math.max(segment.right, item.right)
      } else segments.push({ items: [item], x: item.x, right: item.right })
    }
    if (rtl) segments.reverse()
    const weights = new Map<number, number>()
    for (const item of kept) weights.set(Math.round(item.size * 2) / 2, (weights.get(Math.round(item.size * 2) / 2) ?? 0) + item.str.length)
    const size = [...weights].sort((a, b) => b[1] - a[1])[0][0]
    return {
      items: kept, segments, size, baseline: group.baseline,
      x: Math.min(...kept.map(item => item.x)), right: Math.max(...kept.map(item => item.right)),
      top: Math.min(...kept.map(item => item.top)), bottom: Math.max(...kept.map(item => item.bottom)),
    }
  })
}

/* ----- Layout ----- */
function findGutter(lines: Line[], W: number): [number, number] | null {
  const text = lines.filter(line => !line.picture)
  if (text.length < 4) return null
  let best: { score: number; c: number } | null = null
  for (let c = W * 0.3; c <= W * 0.7; c += 2) {
    let cross = 0; let left = 0; let right = 0
    for (const line of lines) {
      if (line.picture) { if (line.x < c - 2 && line.right > c + 2) cross++; continue }
      for (const segment of line.segments) {
        if (segment.x < c - 2 && segment.right > c + 2) cross++
        else if (segment.right <= c && segment.right - segment.x > 0.25 * W) left++
        else if (segment.x >= c && segment.right - segment.x > 0.25 * W) right++
      }
    }
    // Full-width lines above or below the columns are fine: they become their own sections.
    if (left < 3 || right < 3) continue
    const score = Math.min(left, right) * 4 + left + right - cross
    if (!best || score > best.score) best = { score, c }
  }
  if (!best) return null
  const c = best.c
  let g0 = 0; let g1 = W
  for (const line of lines) for (const segment of line.picture ? [{ x: line.x, right: line.right }] : line.segments) {
    if (segment.right <= c) g0 = Math.max(g0, segment.right)
    else if (segment.x >= c) g1 = Math.min(g1, segment.x)
  }
  return g1 - g0 >= 6 ? [g0, g1] : null
}

const centredIn = (line: Line, left: number, right: number) => Math.abs((line.x + line.right) / 2 - (left + right) / 2) < Math.max(3, 0.025 * (right - left)) && line.x > left + 1.5 * line.size

function joinText(runs: Run[], next: string) {
  const last = runs.at(-1)
  if (!last) return ''
  const end = last.text
  if (/\p{L}-$/u.test(end) && /^\p{Ll}/u.test(next)) { last.text = end.slice(0, -1); return '' }
  if (/\s$/.test(end) || /[　-鿿가-힯]$/.test(end) && /^[　-鿿가-힯]/.test(next)) return ''
  return ' '
}

function pushRun(runs: Run[], run: Run) {
  const last = runs.at(-1)
  if (last && last.font === run.font && last.size === run.size && last.bold === run.bold && last.italic === run.italic && last.color === run.color &&
    last.script === run.script && last.link === run.link && last.rtl === run.rtl) last.text += run.text
  else runs.push(run)
}

/** Text runs of a line, with spaces between words and tabs between separate segments. */
function lineRuns(line: Line, runs: Run[], tabbed: boolean, bulletTab: boolean) {
  let previous: Item | undefined
  line.segments.forEach((segment, s) => {
    for (const item of segment.items) {
      let gap = ''
      if (previous) {
        if (s > 0 && segment.items[0] === item) gap = tabbed ? '\t' : ' '
        else if (bulletTab && previous === line.items[0]) gap = '\t'
        else if (!/\s$/.test(previous.str) && !/^\s/.test(item.str) && (item.rtl ? previous.x - item.right : item.x - previous.right) > 0.15 * Math.min(item.size, previous.size)) gap = ' '
      }
      let script: Run['script']
      if (item.size < 0.85 * line.size) {
        if (item.baseline < line.baseline - 0.15 * line.size) script = 'superscript'
        else if (item.baseline > line.baseline + 0.08 * line.size) script = 'subscript'
      }
      const size = script ? line.size : item.size
      const base = { font: item.font, size: Math.round(size * 2) / 2, bold: item.bold, italic: item.italic, color: item.color, script, link: item.link, rtl: item.rtl || undefined }
      if (gap) pushRun(runs, { ...base, text: gap, link: gap === ' ' && previous?.link === item.link ? item.link : undefined })
      pushRun(runs, { ...base, text: item.str.replace(/\s+/g, ' ') })
      previous = item
    }
  })
}

type Placed = { block: Block; top: number; bottom: number }

function paragraphOf(lines: Line[], left: number, right: number, page: Raw): Placed {
  const first = lines[0]
  const width = right - left
  const runs: Run[] = []
  const firstItem = first.items[0]
  const bulletTab = first.items.length > 1 && bullet.test(firstItem.str.trim()) && first.items[1].x - firstItem.right > 0.2 * first.size
  const tabbed = lines.length === 1 && first.segments.length > 1
  lines.forEach((line, index) => {
    if (index > 0) { const text = line.items[0]?.str ?? ''; const space = joinText(runs, text); if (space) pushRun(runs, { ...runs.at(-1)!, text: space }) }
    lineRuns(line, runs, tabbed, index === 0 && bulletTab)
  })
  const sizes = lines.map(line => line.size)
  const size = Math.max(...sizes)
  const distances = lines.slice(1).map((line, index) => line.baseline - lines[index].baseline)
  const line = Math.max(size * 1.02, distances.length ? median(distances) : size * 1.17)
  const textLeft = bulletTab ? first.items[1].x : lines.length > 1 ? Math.min(...lines.slice(1).map(l => l.x)) : first.x
  let align: Align = 'left'
  if (lines.every(l => centredIn(l, left, right))) align = 'center'
  else if (lines.every(l => Math.abs(l.right - right) < 3 && l.x > left + 0.25 * width)) align = 'right'
  else if (lines.length >= 3 && lines.slice(0, -1).every(l => Math.abs(l.right - right) < Math.max(2, 0.6 * l.size))) align = 'both'
  const maxRight = Math.max(...lines.map(l => l.right))
  const indentRight = align !== 'center' && align !== 'right' && lines.length >= 2 && maxRight < right - 4 * size ? right - maxRight : 0
  const shades = lines.map(l => l.items[0]?.shade)
  // Separate pieces on one line, such as a label and a date at the right margin, keep their places with tab stops.
  const tabs: Tab[] = tabbed ? first.segments.slice(1).map(segment => Math.abs(segment.right - right) < 3
    ? { pos: right - left, align: 'right' as const } : { pos: segment.x - left, align: 'left' as const }) : []
  const rtl = first.items.filter(item => item.rtl).length > first.items.length / 2
  const plain = align === 'center' || align === 'right' || rtl
  const paragraph: Paragraph = {
    kind: 'paragraph', runs, align, rtl, tabs, line, size, before: 0,
    left: plain ? 0 : Math.max(0, textLeft - left), right: plain ? 0 : indentRight,
    firstLine: plain ? 0 : Math.max(-(textLeft - left), first.x - textLeft),
    shade: shades.every(s => s && s === shades[0]) ? shades[0] : undefined,
    chars: runs.reduce((n, run) => n + run.text.length, 0),
  }
  void page
  return { block: paragraph, top: first.baseline - 0.8 * line, bottom: lines.at(-1)!.baseline + 0.2 * line }
}

/** Finds a table starting at a line: two or more rows whose segments line up in two or more columns. */
function tableAt(lines: Line[], start: number, left: number, right: number, page: Raw): { placed: Placed; end: number } | null {
  if (lines[start].picture || lines[start].segments.length < 2) return null
  let end = start
  while (end < lines.length) {
    const line = lines[end]
    if (line.picture) break
    if (end > start) {
      const previous = lines[end - 1]
      if (line.top - previous.bottom > 2.2 * line.size) break
      if (line.segments.length === 1 && line.right - line.x > 0.55 * (right - left)) break
      if (Math.abs(line.size - previous.size) > 0.3 * previous.size) break
    }
    end++
  }
  while (end > start && lines[end - 1].segments.length < 2) end--
  const rows = lines.slice(start, end)
  if (rows.filter(line => line.segments.length >= 2).length < 2) return null
  // Columns are the spans that the multi-segment rows occupy.
  const spans = rows.filter(line => line.segments.length >= 2).flatMap(line => line.segments.map(segment => ({ x: segment.x, right: segment.right })))
    .sort((a, b) => a.x - b.x)
  const columns: Array<{ x: number; right: number }> = []
  for (const span of spans) {
    const last = columns.at(-1)
    if (last && span.x <= last.right + 2) last.right = Math.max(last.right, span.right)
    else columns.push({ ...span })
  }
  if (columns.length < 2 || columns.length > 30) return null
  const cells = rows.reduce((n, line) => n + line.segments.length, 0)
  if (cells / rows.length < 1.5) return null
  // Rows made of long runs of prose side by side are newspaper-style columns, not a table.
  const multi = rows.filter(line => line.segments.length >= 2)
  if (multi.length >= 3 && multi.every(line => line.segments.every(segment => segment.right - segment.x > 0.3 * (right - left)))) return null
  const columnOf = (segment: Segment) => {
    const centre = (segment.x + segment.right) / 2
    let index = columns.findIndex(column => centre >= column.x - 2 && centre <= column.right + 2)
    if (index < 0) index = columns.reduce((best, column, i) => Math.abs((column.x + column.right) / 2 - centre) < Math.abs((columns[best].x + columns[best].right) / 2 - centre) ? i : best, 0)
    return index
  }
  type Cell = Line[]
  const grid: Cell[][] = []
  rows.forEach((line, index) => {
    const parts: Cell[] = columns.map(() => [])
    for (const segment of line.segments) parts[columnOf(segment)].push({ ...line, items: segment.items, segments: [segment], x: segment.x, right: segment.right })
    const previous = rows[index - 1]
    const continuation = previous && !parts[0].length && line.baseline - previous.baseline <= 1.35 * line.size
    if (continuation && grid.length) grid.at(-1)!.forEach((cell, c) => cell.push(...parts[c]))
    else grid.push(parts)
  })
  const y0 = rows[0].top; const y1 = rows.at(-1)!.bottom
  // Ruled tables: the vertical rules are the column edges.
  const verticals = page.rulings.filter(r => r.y1 - r.y0 > r.x1 - r.x0 && r.y1 >= y0 - 6 && r.y0 <= y1 + 6).map(r => (r.x0 + r.x1) / 2).sort((a, b) => a - b)
  const rules: number[] = []
  for (const x of verticals) if (!rules.length || x - rules.at(-1)! > 3) rules.push(x)
  let bounds: number[] | null = null
  if (rules.length >= columns.length + 1) {
    const picked = [rules.filter(x => x <= columns[0].x + 1).at(-1)]
    for (let c = 1; c < columns.length; c++) picked.push(rules.find(x => x >= columns[c - 1].right - 1 && x <= columns[c].x + 1))
    picked.push(rules.find(x => x >= columns.at(-1)!.right - 1))
    if (picked.every(x => x !== undefined)) bounds = picked as number[]
  }
  const ruled = !!bounds
  if (!bounds) {
    bounds = [Math.max(left, columns[0].x - 3)]
    for (let c = 1; c < columns.length; c++) bounds.push((columns[c - 1].right + columns[c].x) / 2)
    bounds.push(columns.at(-1)!.right + 3)
  }
  const edges = bounds
  const widths = edges.slice(1).map((bound, i) => Math.max(12, bound - edges[i]))
  const box = { x0: edges[0], y0, x1: edges.at(-1)!, y1 }
  const borders = ruled || page.rulings.filter(r => r.x1 >= box.x0 - 4 && r.x0 <= box.x1 + 4 && r.y1 >= box.y0 - 6 && r.y0 <= box.y1 + 6).length >= 2
  // How each column lines up: cells sharing a left edge are left aligned, a right edge right aligned, a centre centred.
  const spread = (values: number[]) => values.length ? Math.max(...values) - Math.min(...values) : 0
  const columnAlign = columns.map((_, c) => {
    const parts = grid.flatMap(row => row[c])
    if (parts.length < 2 || spread(parts.map(p => p.x)) < 2) return 'left' as const
    if (spread(parts.map(p => p.right)) < 2) return 'right' as const
    if (spread(parts.map(p => (p.x + p.right) / 2)) < 3) return 'center' as const
    return 'left' as const
  })
  const cellAlign = (cell: Line[], c: number): Align => {
    if (!ruled) return columnAlign[c]
    const x = Math.min(...cell.map(p => p.x)); const right = Math.max(...cell.map(p => p.right))
    const before = x - edges[c]; const after = edges[c + 1] - right
    return before < 8 || cell.length > 1 ? 'left' : after < 8 ? 'right' : Math.abs(before - after) < 6 ? 'center' : 'left'
  }
  const baselines = grid.map(row => Math.min(...row.flat().map(p => p.baseline)))
  const pitches = baselines.slice(1).map((b, i) => b - baselines[i])
  const typical = pitches.length ? median(pitches) : rows[0].size * 1.4
  // Horizontal rules give the real row edges and the table's top and bottom.
  const size = rows[0].size
  const across = page.rulings.filter(r => r.x1 - r.x0 > r.y1 - r.y0 && r.x0 < box.x1 && r.x1 > box.x0 && r.y0 >= y0 - 2 * size && r.y1 <= y1 + 2 * size)
    .map(r => (r.y0 + r.y1) / 2).sort((a, b) => a - b)
  const levels: number[] = []
  for (const y of across) if (!levels.length || y - levels.at(-1)! > 2) levels.push(y)
  let tableTop = y0; let tableBottom = y1
  let heights = baselines.map((_, i) => Math.max(size * 1.15, pitches[i] ?? typical) - 1.5)
  if (levels.length === grid.length + 1) {
    tableTop = levels[0]; tableBottom = levels.at(-1)!
    heights = levels.slice(1).map((y, i) => Math.max(size * 1.15, y - levels[i] - 1))
  } else if (levels.length >= 2) { tableTop = Math.min(y0, levels[0]); tableBottom = Math.max(y1, levels.at(-1)!) }
  const cellsOf = grid.map(row => row.map((cell, c) => {
    if (!cell.length) return []
    const placed = paragraphOf(cell, edges[c] + 2, edges[c + 1] - 2, page).block as Paragraph
    return [{ ...placed, line: null, left: 0, right: 0, firstLine: 0, tabs: [], align: cellAlign(cell, c) }]
  }))
  // Shading behind a cell's text fills the whole cell; a row shaded in every filled cell is shaded throughout.
  const shades = cellsOf.map(row => {
    const own = row.map(cell => cell[0]?.shade)
    const filled = own.filter((_, c) => row[c].length)
    const whole = filled.length && filled.every(shade => shade && shade === filled[0]) ? filled[0] : undefined
    row.forEach(cell => cell.forEach(p => { p.shade = undefined }))
    return own.map(shade => whole ?? shade)
  })
  // Space between a cell's edge and its left-aligned text.
  const gaps = grid.flatMap(row => row.flatMap((cell, c) => cell.length && cellAlign(cell, c) === 'left' ? [Math.min(...cell.map(p => p.x)) - edges[c]] : []))
  const inset = ruled && gaps.length ? Math.max(1, Math.min(10, median(gaps))) : 2
  const table: Table = { kind: 'table', left: edges[0] - left, before: 0, widths, borders, heights, rows: cellsOf, shades, inset }
  return { placed: { block: table, top: tableTop, bottom: tableBottom }, end }
}

function shouldJoin(paragraph: Line[], line: Line, left: number, right: number) {
  const last = paragraph.at(-1)!
  if (line.picture || last.picture || line.segments.length > 1 || last.segments.length > 1) return false
  if (bullet.test(line.items[0]?.str.trim() ?? '') || /^[•·▪●◦○■►▶➢➤✓✔❖]\s/.test(line.items[0]?.str ?? '')) return false
  if (Math.abs(line.size - last.size) > 0.15 * last.size) return false
  const bold = (l: Line) => l.items.every(item => item.bold)
  if (bold(line) !== bold(last)) return false
  const distance = line.baseline - last.baseline
  if (distance <= 0 || distance > 1.75 * last.size) return false
  if (paragraph.length >= 2) {
    const typical = paragraph[paragraph.length - 1].baseline - paragraph[paragraph.length - 2].baseline
    if (distance > typical * 1.25 + 1) return false
  }
  if (centredIn(last, left, right) && centredIn(line, left, right)) return true
  const first = paragraph[0]
  const bulletStart = first.items.length > 1 && bullet.test(first.items[0].str.trim()) ? first.items[1].x : null
  const textLeft = paragraph.length >= 2 ? paragraph[1].x : bulletStart ?? first.x
  const aligned = Math.abs(line.x - textLeft) <= 0.8 * line.size || (paragraph.length === 1 && bulletStart === null && first.x > line.x && first.x - line.x < 4 * line.size)
  if (!aligned) return false
  // A line that stops well short of the margin ended its paragraph.
  return last.right >= right - Math.max(4 * last.size, 0.12 * (right - left))
}

function layoutColumn(lines: Line[], left: number, right: number, page: Raw): Placed[] {
  const placed: Placed[] = []
  // Lines that end near the furthest any line reaches in this column run on into the next line.
  const reach = Math.max(left + 36, ...lines.filter(line => !line.picture).map(line => line.right))
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (line.picture) {
      const width = Math.min(line.picture.width, right - left)
      const height = line.picture.height * width / line.picture.width
      const centred = Math.abs((line.x + line.right) / 2 - (left + right) / 2) < 0.05 * (right - left) && line.x > left + 6
      placed.push({ block: { kind: 'picture', media: line.picture.media, width, height, align: centred ? 'center' : 'left', left: centred ? 0 : Math.max(0, Math.min(line.x - left, right - left - width)), before: 0 }, top: line.top, bottom: line.bottom })
      i++
      continue
    }
    const table = tableAt(lines, i, left, right, page)
    if (table) { placed.push(table.placed); i = table.end; continue }
    const group = [line]
    i++
    while (i < lines.length && shouldJoin(group, lines[i], left, Math.min(right, reach))) group.push(lines[i++])
    const made = paragraphOf(group, left, right, page)
    const last = group.at(-1)!
    if (made.block.kind === 'paragraph' && last.segments.length === 1 && last.right >= Math.min(right, reach) - Math.max(4 * last.size, 0.12 * (right - left))) made.block.open = true
    placed.push(made)
  }
  return placed
}

function spaced(placed: Placed[], top: number) {
  let previous = top
  return placed.map(({ block, top: start, bottom }) => {
    block.before = Math.max(0, start - previous)
    previous = Math.max(previous, bottom)
    return block
  })
}

type Bounds = { left: number; right: number }
function layoutPage(page: Raw, bounds: Bounds | null, running: { header: number; footer: number }, carried: { gutter: [number, number] | null }): FlowPage {
  const { width: W, height: H } = page
  const lines = page.lines
  const header = running.header || 0
  const footer = running.footer || 0
  const empty = { width: W, height: H, margins: { top: 72, right: 72, bottom: 72, left: 72, header, footer }, sections: [{ columns: null, blocks: [[]] }], backdrops: page.backdrops }
  if (!lines.length) return empty
  // Pages share the document's usual text width unless their own content is wider.
  let left = Math.max(0, Math.min(...lines.map(line => line.x), bounds?.left ?? W))
  let right = Math.min(W, Math.max(...lines.map(line => line.right), bounds?.right ?? 0))
  if (right - left < 72) { left = Math.max(0, Math.min(left, W - 72)); right = Math.min(W, left + 72) }
  let gutter = findGutter(lines, W)
  // Text continuing the previous page's columns stays in columns.
  const previous = carried.gutter
  if (!gutter && previous && lines.every(line => line.right <= previous[0] + 2 || line.x >= previous[1] - 2)) gutter = previous
  carried.gutter = gutter
  type Region = { columns: null | [Line[], Line[]]; lines: Line[] }
  const regions: Region[] = []
  if (!gutter) regions.push({ columns: null, lines })
  else {
    const [g0, g1] = gutter
    const centre = (g0 + g1) / 2
    const sideOf = (line: Line) => line.right <= centre ? 0 : line.x >= centre ? 1 : -1
    const extent = [0, 1].map(side => {
      const own = lines.filter(line => sideOf(line) === side)
      return own.length ? [Math.min(...own.map(line => line.top)), Math.max(...own.map(line => line.bottom))] : [H, 0]
    })
    for (const line of lines) {
      const spans = line.picture ? [{ x: line.x, right: line.right }] : line.segments
      // A title above both columns, or a note below them, spans the page even when it is short.
      const side = sideOf(line)
      const otherEmpty = extent[1 - Math.max(0, side)][1] === 0
      const outside = side >= 0 && !otherEmpty && (line.bottom <= extent[1 - side][0] + 1 || line.top >= extent[1 - side][1] - 1)
      const crowded = !line.picture && (line.segments.filter(s => (s.x + s.right) / 2 < centre).length > 1 || line.segments.filter(s => (s.x + s.right) / 2 >= centre).length > 1)
      const crosses = spans.some(s => s.x < g0 - 1 && s.right > g1 + 1) || line.top >= H || outside || crowded
      let region = regions.at(-1)
      if (crosses) {
        if (!region || region.columns) regions.push(region = { columns: null, lines: [] })
        region.lines.push(line)
        continue
      }
      if (!region || !region.columns) regions.push(region = { columns: [[], []], lines: [] })
      region.lines.push(line)
      if (line.picture) { region.columns![(line.x + line.right) / 2 < centre ? 0 : 1].push(line); continue }
      const leftPart = line.segments.filter(s => (s.x + s.right) / 2 < centre)
      const rightPart = line.segments.filter(s => (s.x + s.right) / 2 >= centre)
      const part = (segments: Segment[]): Line => {
        const items = segments.flatMap(s => s.items)
        return { ...line, items, segments, x: Math.min(...segments.map(s => s.x)), right: Math.max(...segments.map(s => s.right)) }
      }
      if (leftPart.length) region.columns![0].push(part(leftPart))
      if (rightPart.length) region.columns![1].push(part(rightPart))
    }
  }
  const top = Math.max(8, Math.min(H / 2, Math.min(...lines.map(line => line.picture ? line.top : line.baseline - 0.8 * line.size * 1.17)) - 1))
  const sections: Section[] = []
  let cursor = top
  for (const region of regions) {
    if (!region.columns) {
      const placed = layoutColumn(region.lines, left, right, page)
      sections.push({ columns: null, blocks: [spaced(placed, cursor)] })
      cursor = Math.max(cursor, ...placed.map(p => p.bottom))
      continue
    }
    const [g0, g1] = gutter!
    // Columns hold running text; short pieces side by side are laid out as one column.
    if (!region.columns.some(column => column.some(line => !line.picture && line.right - line.x > 0.25 * W))) {
      const placed = layoutColumn(region.lines, left, right, page)
      sections.push({ columns: null, blocks: [spaced(placed, cursor)] })
      cursor = Math.max(cursor, ...placed.map(p => p.bottom))
      continue
    }
    const leftPlaced = layoutColumn(region.columns[0], left, g0, page)
    const rightPlaced = layoutColumn(region.columns[1], g1, right, page)
    const leftBlocks = spaced(leftPlaced, cursor)
    const rightBlocks = spaced(rightPlaced, cursor)
    // A paragraph carried over from the foot of the left column joins its start, and Word flows it between the columns.
    const tail = leftBlocks.at(-1)
    const head = rightBlocks[0]
    let flowing = false
    if (tail?.kind === 'paragraph' && tail.open && head?.kind === 'paragraph' && Math.abs(head.size - tail.size) < 0.5 && !head.heading && head.firstLine <= 0) {
      const text = head.runs[0]?.text ?? ''
      const ended = /[.!?:;"”’)]\s*$/.test(tail.runs.at(-1)?.text ?? '')
      if (!ended || /^\p{Ll}/u.test(text)) {
        const space = joinText(tail.runs, text)
        if (space) pushRun(tail.runs, { ...tail.runs.at(-1)!, text: space })
        for (const run of head.runs) pushRun(tail.runs, { ...run })
        tail.chars += head.chars
        rightBlocks.shift()
        flowing = true
      }
    }
    // Each column gets a few points beyond its longest line, so Word does not wrap that line a word early.
    const slack = Math.min(4, Math.max(0, (g1 - g0 - 8) / 2))
    sections.push({ columns: { widths: [g0 - left + slack, right - g1 + slack], space: g1 - g0 - 2 * slack }, blocks: flowing ? [[...leftBlocks, ...rightBlocks]] : [leftBlocks, rightBlocks] })
    cursor = Math.max(cursor, ...leftPlaced.map(p => p.bottom), ...rightPlaced.map(p => p.bottom))
  }
  // A little spare width and depth keeps substituted fonts from pushing lines onto an extra page.
  return { width: W, height: H, margins: { top, left, right: Math.max(0, W - right - 6), bottom: Math.min(14, Math.max(0, H - cursor)), header, footer }, sections, backdrops: page.backdrops }
}

const lineText = (line: Line) => line.items.map(item => item.str).join(' ').replace(/\s+/g, ' ').trim()
const pageNumber = /^(?:page\s*)?(\d{1,4})(?:\s*(?:of|\/)\s*\d{1,4})?$|^[-–—]\s*\d{1,4}\s*[-–—]$/i

/**
 * Lines near the top or bottom edge that repeat on most pages (with their numbers changing) are running headers and footers.
 * They are taken out of the page text and written once as a Word header or footer, with live page numbers.
 */
function takeRunning(raws: Raw[]): { header?: Running; footer?: Running } {
  const result: { header?: Running; footer?: Running } = {}
  for (const where of ['header', 'footer'] as const) {
    const edge = (raw: Raw) => raw.lines.filter(line => !line.picture && (where === 'header' ? line.bottom < raw.height * 0.09 : line.top > raw.height * 0.9))
    const candidates = raws.map(edge)
    const key = (line: Line) => lineText(line).replace(/\d+/g, '#').toLowerCase()
    const counts = new Map<string, number>()
    for (const lines of candidates) for (const k of new Set(lines.map(key))) counts.set(k, (counts.get(k) ?? 0) + 1)
    const needed = raws.length >= 2 ? Math.max(2, Math.ceil(raws.length * 0.5)) : 1
    const repeated = new Set([...counts].filter(([k, n]) => n >= needed && (raws.length >= 2 || pageNumber.test(k.replace(/#/g, '1')))).map(([k]) => k))
    if (!repeated.size) continue
    let sample: { line: Line; raw: Raw; number: number } | null = null
    raws.forEach((raw, index) => {
      const taken = candidates[index].filter(line => repeated.has(key(line)))
      if (!taken.length) return
      if (!sample) { const line = taken.sort((a, b) => a.top - b.top)[0]; sample = { line, raw, number: index + 1 } }
      raw.lines = raw.lines.filter(line => !taken.includes(line))
    })
    if (!sample) continue
    const { line, raw, number } = sample as { line: Line; raw: Raw; number: number }
    const left = Math.min(...raws.flatMap(r => r.lines.map(l => l.x)), line.x)
    const right = Math.max(...raws.flatMap(r => r.lines.map(l => l.right)), line.right)
    const paragraph = paragraphOf([line], left, right, raw).block as Paragraph
    paragraph.before = 0; paragraph.line = null
    // The page's own number becomes a field that counts every page.
    paragraph.runs = paragraph.runs.flatMap(run => {
      const parts = run.text.split(new RegExp(`(?<!\\d)(${number})(?!\\d)`))
      if (parts.length === 1) return [run]
      return parts.filter(Boolean).map(part => part === String(number) ? { ...run, text: part, field: 'page' as const } : { ...run, text: part })
    })
    result[where] = { paragraph, distance: where === 'header' ? Math.max(0, line.top) : Math.max(0, raw.height - line.bottom) }
  }
  return result
}

/** Converts every page of a PDF into editable flowing content. */
export async function pdfToFlow(pdf: PDFDocumentProxy, progress: (page: number, total: number) => void, render?: Renderer, jpeg?: JpegEncoder): Promise<FlowDocument> {
  const reader = new Reader(render, jpeg)
  const raws: Raw[] = []
  let scanned = 0; let chars = 0; let odd = 0
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number)
    try {
      const raw = await reader.read(page)
      chars += raw.chars; odd += raw.odd
      if (!raw.lines.some(line => !line.picture) && raw.backdrops.length) scanned++
      raws.push(raw)
    } finally { page.cleanup() }
    progress(number, pdf.numPages)
  }
  const running = takeRunning(raws)
  // The usual text width across pages with enough text.
  const full = raws.filter(raw => raw.lines.filter(line => !line.picture).length >= 5)
  const bounds = full.length ? { left: median(full.map(raw => Math.min(...raw.lines.map(line => line.x)))), right: median(full.map(raw => Math.max(...raw.lines.map(line => line.right)))) } : null
  const carried = { gutter: null as [number, number] | null }
  const pages = raws.map(raw => layoutPage(raw, bounds, { header: running.header?.distance ?? 0, footer: running.footer?.distance ?? 0 }, carried))
  // Body text is the most common size; clearly larger short paragraphs are headings.
  const weights = new Map<number, number>()
  const fonts = new Map<string, number>()
  const paragraphs = pages.flatMap(page => page.sections.flatMap(section => section.blocks.flat())).filter((block): block is Paragraph => block.kind === 'paragraph')
  for (const paragraph of paragraphs) for (const run of paragraph.runs) {
    weights.set(run.size, (weights.get(run.size) ?? 0) + run.text.length)
    fonts.set(run.font, (fonts.get(run.font) ?? 0) + run.text.length)
  }
  const body = [...weights].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 11
  const font = [...fonts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Arial'
  const headingSizes = [...new Set(paragraphs.filter(p => p.size >= body * 1.25 && p.chars < 200).map(p => Math.round(p.size)))].sort((a, b) => b - a).slice(0, 3)
  for (const paragraph of paragraphs) {
    const level = headingSizes.indexOf(Math.round(paragraph.size))
    if (level >= 0 && paragraph.chars < 200) paragraph.heading = level
  }
  return { pages, media: reader.media, font, size: body, scanned, garbled: chars > 50 && odd / chars > 0.15, text: chars, header: running.header, footer: running.footer }
}
