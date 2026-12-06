import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { WorkerMessageHandler } from 'pdfjs-dist/legacy/build/pdf.worker.mjs'
import { JobError } from './input.ts'
import { pdfAssets } from './assets.ts'
import { compareText } from './compare.ts'
import { changedPixels } from './visual-diff.ts'
import { decodedPageText } from './text.ts'
import { editableWord, visualWord, wordPageDimensions } from '../writer-engine/pdf-docx.ts'
import { flowWord } from '../writer-engine/flow-docx.ts'
import { pdfToFlow } from './word-flow.ts'
import type { JpegEncoder, Renderer } from './word-flow.ts'
import type { PDFDocumentProxy, PDFPageProxy, PageViewport } from 'pdfjs-dist'
import type { OperationId } from '../operation-registry/index.ts'
import type { Output, Payload, Progress } from '../worker-runtime/protocol.ts'

Object.assign(globalThis, { pdfjsWorker: { WorkerMessageHandler } })

class WorkerCanvasFactory {
  create(width: number, height: number) {
    if (width <= 0 || height <= 0 || width * height > 24_000_000) {
      throw new JobError('resource', 'A page or image is too large to render on this device.')
    }
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new JobError('resource', 'A drawing surface could not be created.')
    return { canvas, context }
  }
  reset(surface: { canvas: OffscreenCanvas }, width: number, height: number) {
    if (width <= 0 || height <= 0 || width * height > 24_000_000) {
      throw new JobError('resource', 'A page or image is too large to render on this device.')
    }
    surface.canvas.width = width
    surface.canvas.height = height
  }
  destroy(surface: { canvas: OffscreenCanvas }) {
    surface.canvas.width = 0
    surface.canvas.height = 0
  }
}

export async function readDocument<T>(data: ArrayBuffer, read: (pdf: PDFDocumentProxy) => Promise<T>, analyse = false): Promise<T> {
  GlobalWorkerOptions.workerPort = null
  const task = getDocument({
    data, enableXfa: false,
    // Layout analysis needs font names and raw image pixels.
    ...(analyse ? { fontExtraProperties: true, isOffscreenCanvasSupported: false } : {}),
    disableFontFace: true, useSystemFonts: false, useWasm: false, stopAtErrors: true,
    canvasMaxAreaInBytes: 96_000_000,
    standardFontDataUrl: new URL(pdfAssets + 'standard_fonts/', self.location.origin).href,
    cMapUrl: new URL(pdfAssets + 'cmaps/', self.location.origin).href,
    cMapPacked: true,
    CanvasFactory: WorkerCanvasFactory as never,
  })
  try {
    const pdf = await task.promise
    if (!pdf.numPages) throw new JobError('input', 'This PDF has no pages.')
    return await read(pdf)
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') throw new JobError('unsupported', 'This tool needs an unencrypted PDF.')
    if (error instanceof Error && error.name === 'InvalidPDFException') throw new JobError('input', 'This PDF could not be read.')
    throw error
  } finally { await task.destroy() }
}

async function pageText(page: PDFPageProxy) {
  const content = await page.getTextContent()
  return decodedPageText(content.items)
}

async function extractText(pdf: PDFDocumentProxy, stage: string, progress: Progress) {
  const pages: string[] = []
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number)
    pages.push(await pageText(page))
    page.cleanup()
    progress(stage, number, pdf.numPages)
  }
  return pages
}

function textOutput(name: string, text: string, detail?: string): Payload {
  return { files: [{ name, format: 'txt', bytes: new TextEncoder().encode(text) }], detail }
}

const renderPixels: Renderer = async (page, scale) => {
  if (typeof OffscreenCanvas !== 'function') return null
  const viewport = page.getViewport({ scale })
  const factory = new WorkerCanvasFactory()
  const surface = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height))
  try {
    await page.render({ canvas: null, canvasContext: surface.context as unknown as CanvasRenderingContext2D, viewport, background: '#ffffff' }).promise
    const { data, width, height } = surface.context.getImageData(0, 0, surface.canvas.width, surface.canvas.height)
    return { data, width, height }
  } finally { factory.destroy(surface) }
}
const encodeJpeg: JpegEncoder = async (data, width, height) => {
  if (typeof OffscreenCanvas !== 'function') return null
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) return null
  context.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0)
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
  canvas.width = canvas.height = 0
  return new Uint8Array(await blob.arrayBuffer())
}

async function pdfToWord(pdf: PDFDocumentProxy, mode: unknown, dpi: number, progress: Progress): Promise<Payload> {
  if (mode === 'document') {
    const flow = await pdfToFlow(pdf, (page, total) => progress('Reading text, fonts, tables and images', page, total), renderPixels, encodeJpeg)
    if (!flow.text && !flow.media.length) throw new JobError('unsupported', 'This PDF has no text or images to convert. Use OCR & scans → Word for scanned pages.')
    progress('Building Word document')
    const notes = [`${pdf.numPages} ${pdf.numPages === 1 ? 'page' : 'pages'} of editable text`]
    if (flow.media.length) notes.push(`${flow.media.length} ${flow.media.length === 1 ? 'image' : 'images'}`)
    if (flow.scanned) notes.push(`${flow.scanned} scanned ${flow.scanned === 1 ? 'page has' : 'pages have'} no text: use OCR & scans → Word to make it editable`)
    if (flow.garbled) notes.push('some text in this PDF has no readable character mapping and may look wrong: try OCR & scans → Word')
    return { files: [{ name: 'pdf-document.docx', format: 'docx', bytes: flowWord(flow) }], detail: notes.join(' · ') }
  }
  if (mode === 'editable') {
    const text = []
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number)
      try {
        const { width, height } = page.getViewport({ scale: 1 })
        text.push({ ...wordPageDimensions(width, height, number), text: await pageText(page) })
        progress('Extracting editable text', number, pdf.numPages)
      } finally { page.cleanup() }
    }
    progress('Building Word document')
    return { files: [{ name: 'pdf-editable-text.docx', format: 'docx', bytes: editableWord(text) }],
      detail: `Editable text from ${pdf.numPages} PDF pages` }
  }
  if (typeof OffscreenCanvas !== 'function') {
    throw new JobError('unsupported', 'Page pictures need a browser with worker canvas support. Choose Editable Word document instead.')
  }
  const images = []
  const factory = new WorkerCanvasFactory()
  let lowestScale = dpi / 72
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number)
    const { width, height } = page.getViewport({ scale: 1 })
    const dimensions = wordPageDimensions(width, height, number)
    const scale = Math.min(dpi / 72, 4095 / Math.max(width, height), Math.sqrt(5_990_000 / (width * height)))
    lowestScale = Math.min(lowestScale, scale)
    const viewport = page.getViewport({ scale })
    const surface = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height))
    try {
      await page.render({ canvas: null, canvasContext: surface.context as unknown as CanvasRenderingContext2D, viewport, background: '#ffffff' }).promise
      const rendered = await surface.canvas.convertToBlob({ type: 'image/png' })
      images.push({ ...dimensions, image: new Uint8Array(await rendered.arrayBuffer()) })
      progress('Rendering Word pages', number, pdf.numPages)
    } finally {
      factory.destroy(surface)
      page.cleanup()
    }
  }
  progress('Verifying Word package')
  return {
    files: [{ name: 'pdf-layout.docx', format: 'docx', bytes: visualWord(images) }],
    detail: `${pdf.numPages} page images · ${lowestScale * 72 < dpi - 0.05 ? `${(lowestScale * 72).toFixed(1)}–${dpi} dpi` : `${dpi} dpi`}`,
  }
}

async function fingerprint(file: Blob) {
  const data = await file.arrayBuffer()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  const sha256 = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
  return { data, sha256 }
}

async function comparePdf(inputs: readonly Blob[], includeText: boolean, visuals: boolean, progress: Progress) {
  if (!crypto.subtle) throw new JobError('unsupported', 'PDF fingerprints require HTTPS or a local preview.')
  const [prior, next] = [await fingerprint(inputs[0]), await fingerprint(inputs[1])]
  return readDocument(prior.data, original => readDocument(next.data, async revised => {
    const priorText: string[] = []
    const nextText: string[] = []
    const renderNotes: string[] = []
    let visualChanges = 0
    const total = Math.max(original.numPages, revised.numPages)
    for (let page = 1; page <= total; page++) {
      const before = page <= original.numPages ? await original.getPage(page) : undefined
      const after = page <= revised.numPages ? await revised.getPage(page) : undefined
      if (before) priorText.push(await pageText(before))
      if (after) nextText.push(await pageText(after))
      if (visuals && before && after) {
        const visual = await comparePageAppearance(before, after)
        visualChanges += Number(visual.changed)
        renderNotes.push(`Page ${page}  ${visual.note}`)
      }
      before?.cleanup()
      after?.cleanup()
      progress(visuals ? 'Comparing text and page appearance' : 'Comparing selectable text', page, total)
    }
    const { report, count } = compareText({ pages: priorText, sha256: prior.sha256 }, { pages: nextText, sha256: next.sha256 }, includeText)
    const detail = `${count.changed} text differences · ${count.added + count.removed} extra pages` +
      (visuals ? ` · ${visualChanges} visual differences` : ` · ${count.unassessed} pairs without selectable text`)
    const visualReport = visuals ? [
      '', 'Rendered page comparison', 'Page boxes and exact raster pixels at 72 DPI. Oversized pages are sampled at a lower resolution.',
      `${visualChanges} matched-position pages differ in rendering or dimensions.`, ...renderNotes,
    ].join('\n') + '\n' : ''
    return textOutput('pdf-comparison.txt', report + visualReport, detail)
  }))
}

async function comparePageAppearance(original: PDFPageProxy, revised: PDFPageProxy) {
  if (typeof OffscreenCanvas !== 'function') throw new JobError('unsupported', 'Visual comparison requires a browser with worker canvas support. Text comparison is available.')
  const before = original.getViewport({ scale: 1 })
  const after = revised.getViewport({ scale: 1 })
  if (Math.abs(before.width - after.width) > 0.01 || Math.abs(before.height - after.height) > 0.01) {
    const dimensions = (page: PageViewport) => `${page.width.toFixed(2)} × ${page.height.toFixed(2)} pt`
    return { changed: true, note: `Visible page dimensions differ (${dimensions(before)} → ${dimensions(after)})` }
  }
  const scale = Math.min(1, 3000 / Math.max(before.width, before.height), Math.sqrt(3_000_000 / (before.width * before.height)))
  const width = Math.max(1, Math.ceil(before.width * scale))
  const height = Math.max(1, Math.ceil(before.height * scale))
  const factory = new WorkerCanvasFactory()
  async function pixels(page: PDFPageProxy) {
    const surface = factory.create(width, height)
    try {
      await page.render({ canvas: null, canvasContext: surface.context as unknown as CanvasRenderingContext2D,
        viewport: page.getViewport({ scale }), background: '#ffffff' }).promise
      return surface.context.getImageData(0, 0, width, height).data
    } finally { factory.destroy(surface) }
  }
  const count = changedPixels(await pixels(original), await pixels(revised))
  return {
    changed: count > 0,
    note: count ? `${count} of ${width * height} sampled pixels differ at ${(72 * scale).toFixed(1)} DPI`
      : `Rendered pixels match at ${(72 * scale).toFixed(1)} DPI`,
  }
}

export async function renderOperation(id: OperationId, inputs: readonly Blob[], options: Record<string, unknown>, progress: Progress): Promise<Payload> {
  if (id === 'compare-pdf') {
    return comparePdf(inputs, options.includeText === true, options.visuals === true, progress)
  }
  const input = await inputs[0].arrayBuffer()
  if (id === 'pdf-to-word') return readDocument(input, pdf => pdfToWord(pdf, options.mode, Number(options.dpi), progress), options.mode === 'document')
  if (id === 'pdf-to-txt') {
    const pages = await readDocument(input, pdf => extractText(pdf, 'Extracting text', progress))
    if (!pages.some(Boolean)) throw new JobError('unsupported', 'No selectable text was found. Scanned pages need OCR.')
    return textOutput('extracted-text.txt', pages.join('\n\n\f\n\n'))
  }
  if (id === 'extract-metadata') {
    return readDocument(input, async pdf => {
      const { info, metadata } = await pdf.getMetadata()
      const permissions = await pdf.getPermissions()
      const configuration = await pdf.getOptionalContentConfig({ intent: 'display' })
      const layers = Array.from(configuration)
      const javascriptActionsDetected = await pdf.hasJSActions()
      const report = JSON.stringify({
        scope: 'Embedded metadata and selected parser indicators. Absence of an indicator does not establish that a document is safe or fully sanitized.',
        pages: pdf.numPages,
        documentInfo: info,
        xmp: metadata?.getRaw() ?? null,
        declaredPermissionFlags: permissions,
        indicators: {
          optionalContentLayers: layers.length,
          layersHiddenInDefaultView: layers.filter(([, group]) => group.visible === false).length,
          javascriptActionsDetected,
        },
      }, null, 2)
      const checked = JSON.parse(report)
      if (checked.pages !== pdf.numPages || typeof checked.documentInfo !== 'object') {
        throw new JobError('processing', 'The metadata report could not be verified.')
      }
      return textOutput('pdf-metadata.txt', report, `${pdf.numPages} pages inspected`)
    })
  }
  if (id === 'extract-hyperlinks') {
    return readDocument(input, async pdf => {
      const links: Array<{ page: number; url: string }> = []
      let otherLinkAnnotations = 0
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number)
        const annotations = await page.getAnnotations()
        for (const annotation of annotations) {
          if (annotation.subtype !== 'Link') continue
          if (typeof annotation.url === 'string' && /^(https?:|mailto:|tel:)/i.test(annotation.url)) {
            links.push({ page: number, url: annotation.url })
          } else {
            otherLinkAnnotations++
          }
        }
        page.cleanup()
        progress('Inspecting page links', number, pdf.numPages)
      }
      return textOutput('pdf-hyperlinks.txt', [
        'PDF Probe • PDF hyperlinks',
        `${links.length} external links across ${pdf.numPages} pages`,
        `${otherLinkAnnotations} other link annotations, such as internal destinations or unsupported address types`,
        'Scope  Link annotations with web, email or telephone addresses.',
        ...links.map(link => `Page ${link.page}  ${JSON.stringify(link.url)}`),
      ].join('\n') + '\n', `${links.length} external links extracted`)
    })
  }
  if (id !== 'pdf-to-jpg' && id !== 'pdf-to-png') throw new JobError('unsupported', 'This operation is unavailable.')
  if (typeof OffscreenCanvas !== 'function') {
    throw new JobError('unsupported', 'This browser cannot export page images. Try a current browser.')
  }
  const format = id === 'pdf-to-jpg' ? 'jpg' : 'png'
  return readDocument(input, async pdf => {
    const files: Output[] = []
    const factory = new WorkerCanvasFactory()
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number)
      const viewport = page.getViewport({ scale: 1.5 })
      const surface = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height))
      try {
        await page.render({ canvas: null, canvasContext: surface.context as unknown as CanvasRenderingContext2D, viewport, background: '#ffffff' }).promise
        const blob = await surface.canvas.convertToBlob({ type: format === 'jpg' ? 'image/jpeg' : 'image/png', quality: 0.92 })
        files.push({ name: `page-${number}.${format}`, format, bytes: new Uint8Array(await blob.arrayBuffer()) })
      } finally { factory.destroy(surface) }
      page.cleanup()
      progress('Rendering pages', number, pdf.numPages)
    }
    return { files, archive: true }
  })
}
