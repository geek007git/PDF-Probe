import type { PdfMark } from '../../../../packages/operation-registry/index'
import { encodeSourceText } from '../../../../packages/pdf-engine/source-font'
import type { SourceFont } from '../../../../packages/pdf-engine/source-font'
import { loadedFont, supportsText } from './font-library'
import type { LibraryFont } from './font-library'

export type FontName = 'helvetica' | 'times' | 'courier'
type Base = { id: string; page: number }
/** All positions are fractions of the displayed page, from its top-left corner. Sizes are in PDF points. */
export type TextObject = Base & { kind: 'text'; x: number; y: number; text: string; size: number; font: FontName; bold: boolean; italic: boolean; color: string; sourceFont?: SourceFont; libraryFont?: LibraryFont; originalFontName?: string; horizontalScale?: number }
export type BoxObject = Base & { kind: 'rect' | 'ellipse' | 'highlight' | 'whiteout'; x: number; y: number; w: number; h: number; stroke: string | null; fill: string | null; strokeWidth: number; opacity: number }
export type LineObject = Base & { kind: 'line' | 'arrow'; x1: number; y1: number; x2: number; y2: number; color: string; strokeWidth: number; opacity: number }
export type InkObject = Base & { kind: 'ink'; strokes: number[][]; color: string; strokeWidth: number; opacity: number; marker: boolean }
export type ImageObject = Base & { kind: 'image'; x: number; y: number; w: number; h: number; src: string; format: 'png' | 'jpg'; label: string }
export type EditorObject = TextObject | BoxObject | LineObject | InkObject | ImageObject
export type Rect = { x: number; y: number; w: number; h: number }
export type PageDims = { width: number; height: number }

export const LINE_HEIGHT = 1.2
export const baseline: Record<FontName, number> = { helvetica: 0.93, times: 0.92, courier: 0.86 }
export const fontStack: Record<FontName, string> = {
  helvetica: 'Helvetica, Arial, "Liberation Sans", Arimo, Roboto, sans-serif',
  times: '"Times New Roman", Times, "Liberation Serif", Tinos, "Noto Serif", serif',
  courier: '"Courier New", Courier, "Liberation Mono", Cousine, monospace',
}

let counter = 0
export const newId = () => `o${Date.now().toString(36)}${(counter++).toString(36)}`

let measureContext: CanvasRenderingContext2D | null = null
export function matchingFont(object: TextObject) {
  return object.sourceFont && object.text.split('\n').every(line => encodeSourceText(line, object.sourceFont!) !== undefined) ? object.sourceFont : undefined
}
export function matchingLibraryFont(object: TextObject) {
  return !matchingFont(object) && supportsText(object.libraryFont, object.text) ? object.libraryFont : undefined
}
export function textFontFamily(object: TextObject) {
  const face = matchingFont(object) ?? matchingLibraryFont(object)
  return face ? `"${face.family}"` : fontStack[object.font]
}
export function cssFont(object: Pick<TextObject, 'font' | 'bold' | 'italic'> & Partial<TextObject>, px: number) {
  const source = object.kind === 'text' ? matchingFont(object as TextObject) : undefined
  const library = object.kind === 'text' ? matchingLibraryFont(object as TextObject) : undefined
  if (source || library) return `400 ${px}px "${(source ?? library)!.family}"`
  return `${object.italic ? 'italic ' : ''}${object.bold ? '700 ' : '400 '}${px}px ${fontStack[object.font]}`
}
/** Browser line-box baseline, including the actual embedded font's ascent and descent. */
export function fieldBaseline(object: TextObject) {
  measureContext ??= document.createElement('canvas').getContext('2d')
  if (!measureContext || !(matchingFont(object) || matchingLibraryFont(object))) return { helvetica: 0.9465, times: 0.9375, courier: 0.8665 }[object.font]
  measureContext.font = cssFont(object, 100)
  // Measuring "Mg" can invoke a system fallback when a subset only contains
  // the selected line. Use a character actually present in the editing face.
  const sample = object.text.replace(/[\r\n]/g, '') || matchingFont(object)?.glyphs[0]?.unicode
    || String.fromCodePoint(loadedFont(object.libraryFont)?.characters.values().next().value ?? 32)
  const metrics = measureContext.measureText(sample)
  const ascent = metrics.fontBoundingBoxAscent, descent = metrics.fontBoundingBoxDescent
  return Number.isFinite(ascent + descent) ? (ascent + (100 * LINE_HEIGHT - ascent - descent) / 2) / 100 : baseline[object.font]
}
/** Text box size in points, measured with the same fonts the preview uses. */
export function textSize(object: TextObject) {
  measureContext ??= document.createElement('canvas').getContext('2d')
  const lines = object.text.split('\n')
  let width = 0
  if (measureContext) {
    measureContext.font = cssFont(object, 100)
    measureContext.fontKerning = 'none'
    for (const line of lines) width = Math.max(width, measureContext.measureText(line).width / 100 * object.size)
  } else width = Math.max(...lines.map(line => line.length)) * object.size * 0.55
  return { width: Math.max(width, object.size * 0.5) * (object.horizontalScale ?? 1), height: (lines.length - 1) * LINE_HEIGHT * object.size + object.size * 1.18 }
}

export function bounds(object: EditorObject, page: PageDims): Rect {
  switch (object.kind) {
    case 'text': {
      const size = textSize(object)
      return { x: object.x, y: object.y, w: size.width / page.width, h: size.height / page.height }
    }
    case 'line': case 'arrow':
      return { x: Math.min(object.x1, object.x2), y: Math.min(object.y1, object.y2), w: Math.abs(object.x2 - object.x1), h: Math.abs(object.y2 - object.y1) }
    case 'ink': {
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
      for (const stroke of object.strokes) for (let i = 0; i < stroke.length; i += 2) {
        x0 = Math.min(x0, stroke[i]); x1 = Math.max(x1, stroke[i]); y0 = Math.min(y0, stroke[i + 1]); y1 = Math.max(y1, stroke[i + 1])
      }
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
    }
    default:
      return { x: object.x, y: object.y, w: object.w, h: object.h }
  }
}

export function translate(object: EditorObject, dx: number, dy: number): EditorObject {
  switch (object.kind) {
    case 'line': case 'arrow': return { ...object, x1: object.x1 + dx, y1: object.y1 + dy, x2: object.x2 + dx, y2: object.y2 + dy }
    case 'ink': return { ...object, strokes: object.strokes.map(stroke => stroke.map((value, index) => value + (index % 2 ? dy : dx))) }
    default: return { ...object, x: object.x + dx, y: object.y + dy }
  }
}

/** Fits an object into a new bounding box. Text scales its font size with the height. */
export function resize(object: EditorObject, from: Rect, to: Rect): EditorObject {
  const sx = from.w > 1e-6 ? to.w / from.w : 1
  const sy = from.h > 1e-6 ? to.h / from.h : 1
  const mapX = (x: number) => to.x + (x - from.x) * sx
  const mapY = (y: number) => to.y + (y - from.y) * sy
  switch (object.kind) {
    case 'text': return { ...object, x: to.x, y: to.y, size: Math.min(200, Math.max(4, object.size * sy)) }
    case 'line': case 'arrow': return { ...object, x1: mapX(object.x1), y1: mapY(object.y1), x2: mapX(object.x2), y2: mapY(object.y2) }
    case 'ink': return { ...object, strokes: object.strokes.map(stroke => stroke.map((value, index) => index % 2 ? mapY(value) : mapX(value))) }
    default: return { ...object, x: to.x, y: to.y, w: Math.max(0.002, to.w), h: Math.max(0.002, to.h) }
  }
}

/** Topmost object under a point, with a tolerance in page fractions. */
export function hitTest(objects: EditorObject[], page: PageDims, x: number, y: number, tolerance: number) {
  for (let index = objects.length - 1; index >= 0; index--) {
    const object = objects[index]
    if (object.kind === 'line' || object.kind === 'arrow') {
      const [ax, ay, bx, by] = [object.x1 * page.width, object.y1 * page.height, object.x2 * page.width, object.y2 * page.height]
      const [px, py] = [x * page.width, y * page.height]
      const length = Math.hypot(bx - ax, by - ay) || 1
      const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / length ** 2))
      if (Math.hypot(px - (ax + t * (bx - ax)), py - (ay + t * (by - ay))) <= tolerance * page.width + object.strokeWidth) return object
      continue
    }
    const box = bounds(object, page)
    if (x >= box.x - tolerance && x <= box.x + box.w + tolerance && y >= box.y - tolerance && y <= box.y + box.h + tolerance) return object
  }
  return undefined
}

/** Smooth SVG path through ink points (in points), matching the exported curve. */
export function inkPath(stroke: number[], page: PageDims) {
  const points: Array<[number, number]> = []
  for (let i = 0; i < stroke.length; i += 2) points.push([stroke[i] * page.width, stroke[i + 1] * page.height])
  if (!points.length) return ''
  let path = `M${points[0][0]},${points[0][1]}`
  if (points.length === 1) return path + `l0.01,0`
  for (let i = 1; i < points.length - 1; i++) {
    path += `Q${points[i][0]},${points[i][1]} ${(points[i][0] + points[i + 1][0]) / 2},${(points[i][1] + points[i + 1][1]) / 2}`
  }
  const last = points[points.length - 1]
  return path + `L${last[0]},${last[1]}`
}

/** Characters the PDF standard fonts can encode (Windows-1252). */
const winAnsi = /^[\n\r\t\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/u

function dataBytes(src: string) {
  const comma = src.indexOf(',')
  const binary = atob(src.slice(comma + 1))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** Draws text that the standard fonts cannot encode (Hindi, Tamil, emoji…) as a sharp transparent image. */
function rasterizeText(object: TextObject, page: PageDims): PdfMark {
  const size = textSize(object)
  const k = 4 // 288 dpi
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(size.width * k + 4))
  canvas.height = Math.max(1, Math.ceil(size.height * k + 4))
  const context = canvas.getContext('2d')!
  context.font = cssFont(object, object.size * k)
  context.fillStyle = object.color
  context.textBaseline = 'alphabetic'
  context.scale(object.horizontalScale ?? 1, 1)
  object.text.split('\n').forEach((line, index) => {
    context.fillText(line, 0, (baseline[object.font] + index * LINE_HEIGHT) * object.size * k)
  })
  return {
    kind: 'image', page: object.page, x: object.x, y: object.y,
    width: canvas.width / k / page.width, height: canvas.height / k / page.height,
    format: 'png', data: dataBytes(canvas.toDataURL('image/png')),
  }
}

export function toMarks(objects: EditorObject[], pages: Map<number, PageDims>): PdfMark[] {
  // The same picture placed several times (such as a signature on every page) shares one byte array, so the PDF embeds it once.
  const decoded = new Map<string, Uint8Array<ArrayBuffer>>()
  const bytesOf = (src: string) => { let bytes = decoded.get(src); if (!bytes) { bytes = dataBytes(src); decoded.set(src, bytes) } return bytes }
  const marks: PdfMark[] = []
  for (const object of objects) {
    const page = pages.get(object.page)
    if (!page) continue
    switch (object.kind) {
      case 'text':
        if (!object.text.trim()) break
        marks.push(matchingFont(object) || matchingLibraryFont(object) || winAnsi.test(object.text)
          ? { kind: 'textbox', page: object.page, x: object.x, y: object.y, text: object.text, size: object.size, font: object.font, bold: object.bold, italic: object.italic, color: object.color, opacity: 1, horizontalScale: object.horizontalScale ?? 1,
            ...(matchingFont(object) ? { sourceFont: { name: object.sourceFont!.name, composite: object.sourceFont!.composite, lines: object.text.split('\n').map(line => encodeSourceText(line, object.sourceFont!)!) } } : {}),
            ...(matchingLibraryFont(object) ? { fontData: loadedFont(object.libraryFont)!.bytes } : {}) }
          : rasterizeText(object, page))
        break
      case 'rect': case 'ellipse': case 'highlight': case 'whiteout':
        marks.push({
          kind: 'shape', page: object.page, shape: object.kind === 'ellipse' ? 'ellipse' : 'rect', x: object.x, y: object.y, width: object.w, height: object.h,
          fill: object.fill, stroke: object.stroke, strokeWidth: object.strokeWidth, opacity: object.opacity, multiply: object.kind === 'highlight',
        })
        break
      case 'line': case 'arrow':
        marks.push({ kind: 'line', page: object.page, x1: object.x1, y1: object.y1, x2: object.x2, y2: object.y2, color: object.color, strokeWidth: object.strokeWidth, opacity: object.opacity, arrow: object.kind === 'arrow' })
        break
      case 'ink':
        marks.push({ kind: 'ink', page: object.page, strokes: object.strokes, color: object.color, strokeWidth: object.strokeWidth, opacity: object.opacity, multiply: object.marker })
        break
      case 'image':
        marks.push({ kind: 'image', page: object.page, x: object.x, y: object.y, width: object.w, height: object.h, format: object.format, data: bytesOf(object.src) })
        break
    }
  }
  return marks
}

/** Loads a picked image, converting other formats to PNG and capping its size. */
export async function loadImage(file: Blob, maxSide = 2400): Promise<{ src: string; format: 'png' | 'jpg'; width: number; height: number }> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const ratio = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight))
    const width = Math.max(1, Math.round(image.naturalWidth * ratio))
    const height = Math.max(1, Math.round(image.naturalHeight * ratio))
    if (ratio === 1 && (file.type === 'image/jpeg' || file.type === 'image/png') && file.size < 8_000_000) {
      const src = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(file)
      })
      return { src, format: file.type === 'image/png' ? 'png' : 'jpg', width, height }
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')!.drawImage(image, 0, 0, width, height)
    const jpeg = file.type === 'image/jpeg'
    return { src: canvas.toDataURL(jpeg ? 'image/jpeg' : 'image/png', 0.92), format: jpeg ? 'jpg' : 'png', width, height }
  } finally { URL.revokeObjectURL(url) }
}

/** Reads background and ink colours from the rendered page, for "Edit text". */
export function sampleColors(canvas: HTMLCanvasElement | undefined, rect: Rect) {
  const fallback = { background: '#ffffff', ink: '#000000' }
  const context = canvas?.getContext('2d', { willReadFrequently: true })
  if (!canvas || !context || !canvas.width) return fallback
  const toHex = (data: Uint8ClampedArray, offset = 0) => '#' + [0, 1, 2].map(i => data[offset + i].toString(16).padStart(2, '0')).join('')
  try {
    const x0 = Math.max(0, Math.floor(rect.x * canvas.width))
    const y0 = Math.max(0, Math.floor(rect.y * canvas.height))
    const w = Math.max(1, Math.min(canvas.width - x0, Math.ceil(rect.w * canvas.width)))
    const h = Math.max(1, Math.min(canvas.height - y0, Math.ceil(rect.h * canvas.height)))
    const data = context.getImageData(x0, y0, w, h).data
    // Background: the most common colour along the box edge. Ink: the colour farthest from it.
    const counts = new Map<string, number>()
    const edge = (px: number, py: number) => { const key = toHex(data, (py * w + px) * 4); counts.set(key, (counts.get(key) ?? 0) + 1) }
    for (let px = 0; px < w; px++) { edge(px, 0); edge(px, h - 1) }
    for (let py = 0; py < h; py++) { edge(0, py); edge(w - 1, py) }
    const background = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '#ffffff'
    const [br, bg, bb] = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16))
    let best = -1
    let ink = '#000000'
    for (let i = 0; i < data.length; i += 4 * 3) {
      const distance = Math.abs(data[i] - br) + Math.abs(data[i + 1] - bg) + Math.abs(data[i + 2] - bb)
      if (distance > best) { best = distance; ink = toHex(data, i) }
    }
    return { background, ink: best > 60 ? ink : fallback.ink }
  } catch { return fallback }
}

/**
 * Moves an object with its page when the page turns clockwise by quarter turns. Shapes, lines and drawings turn exactly;
 * text stays upright, centred where it was; pictures turn with their pixels (see turnImage).
 */
export function turnObject(object: EditorObject, page: PageDims, quarters: number): EditorObject {
  let result = object
  let dims = page
  for (let turn = 0; turn < ((quarters % 4) + 4) % 4; turn++) {
    const p = (x: number, y: number): [number, number] => [1 - y, x]
    const next = { width: dims.height, height: dims.width }
    switch (result.kind) {
      case 'line': case 'arrow': {
        const [x1, y1] = p(result.x1, result.y1)
        const [x2, y2] = p(result.x2, result.y2)
        result = { ...result, x1, y1, x2, y2 }
        break
      }
      case 'ink':
        result = { ...result, strokes: result.strokes.map(stroke => {
          const out: number[] = []
          for (let i = 0; i < stroke.length; i += 2) out.push(...p(stroke[i], stroke[i + 1]))
          return out
        }) }
        break
      case 'text': {
        const box = bounds(result, dims)
        const [cx, cy] = p(box.x + box.w / 2, box.y + box.h / 2)
        const size = textSize(result)
        result = { ...result, x: cx - size.width / next.width / 2, y: cy - size.height / next.height / 2 }
        break
      }
      default:
        result = { ...result, x: 1 - result.y - result.h, y: result.x, w: result.h, h: result.w }
    }
    dims = next
  }
  return result
}

/** Turns a picture clockwise by quarter turns. */
export async function turnImage(src: string, format: 'png' | 'jpg', quarters: number) {
  const turns = ((quarters % 4) + 4) % 4
  if (!turns) return src
  const image = new Image()
  image.src = src
  await image.decode()
  const [w, h] = [image.naturalWidth, image.naturalHeight]
  const canvas = document.createElement('canvas')
  canvas.width = turns % 2 ? h : w
  canvas.height = turns % 2 ? w : h
  const context = canvas.getContext('2d')!
  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate(turns * Math.PI / 2)
  context.drawImage(image, -w / 2, -h / 2)
  return canvas.toDataURL(format === 'jpg' ? 'image/jpeg' : 'image/png', 0.92)
}
