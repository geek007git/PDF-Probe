import { createWorker, OEM, PSM } from 'tesseract.js'
import { PDFDocument } from '@cantoo/pdf-lib'
import { hasSignature, JobError } from '../pdf-engine/input.ts'
import { readDocument } from '../pdf-engine/render.worker-engine.ts'
import { editableWord, wordPageDimensions } from '../writer-engine/pdf-docx.ts'
import type { OperationId } from '../operation-registry/index.ts'
import type { Output, Payload, Progress } from '../worker-runtime/protocol.ts'
import { ocrOptions } from './options.ts'
import { candidateTables, layoutLines, tableTsv } from './layout.ts'

const maxPixels = 12_000_000
function surface(width: number, height: number) {
  if (width < 1 || height < 1 || width * height > maxPixels + 20_000) throw new JobError('resource', 'This scan is too large. Try a smaller image.')
  const canvas = new OffscreenCanvas(Math.ceil(width), Math.ceil(height))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new JobError('resource', 'A scan drawing surface could not be created.')
  context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height)
  return { canvas, context }
}

export async function recognizeScans(id: OperationId, inputs: readonly Blob[], raw: Record<string, unknown>, progress: Progress, gzip = true): Promise<Payload> {
  if (typeof OffscreenCanvas !== 'function') throw new JobError('unsupported', 'OCR requires a browser with worker canvas support.')
  const options = ocrOptions.parse(raw)
  const root = new URL('/ocr-assets/', self.location.origin).href
  progress('Loading offline OCR engine')
  const worker = await createWorker(options.languages.join('+'), OEM.LSTM_ONLY, {
    workerPath: root + 'worker.min.js', corePath: root + 'core', langPath: root + 'languages',
    workerBlobURL: false, cacheMethod: 'none', gzip,
    logger: message => progress(`OCR: ${message.status}`, Math.round(message.progress * 100), 100),
  })
  const pdf = id === 'ocr-pdf' ? await PDFDocument.create() : undefined
  const pages: Array<{ text: string; width: number; height: number }> = []
  const files: Output[] = []
  const layouts: unknown[] = []
  let recognized = 0
  let number = 0
  const textFile = (name: string, text: string): Output => ({ name, format: 'txt', bytes: new TextEncoder().encode(text) })
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, user_defined_dpi: '216', preserve_interword_spaces: '1' })
    async function recognize(canvas: OffscreenCanvas, pointWidth: number, pointHeight: number) {
      number++
      const rotation = options.rotation * Math.PI / 180
      const sideways = options.rotation === 90 || options.rotation === 270
      const prepared = surface(sideways ? canvas.height : canvas.width, sideways ? canvas.width : canvas.height)
      try {
        prepared.context.translate(prepared.canvas.width / 2, prepared.canvas.height / 2)
        prepared.context.rotate(rotation)
        prepared.context.drawImage(canvas, -canvas.width / 2, -canvas.height / 2)
        if (options.cleanup) {
          const image = prepared.context.getImageData(0, 0, prepared.canvas.width, prepared.canvas.height)
          for (let pixel = 0; pixel < image.data.length; pixel += 4) {
            const gray = image.data[pixel] * .299 + image.data[pixel + 1] * .587 + image.data[pixel + 2] * .114
            const contrast = Math.max(0, Math.min(255, (gray - 128) * 1.35 + 150))
            image.data[pixel] = image.data[pixel + 1] = image.data[pixel + 2] = contrast
          }
          prepared.context.putImageData(image, 0, 0)
        }
        progress(`Recognizing scan page ${number}`)
        const { data } = await worker.recognize(await prepared.canvas.convertToBlob({ type: 'image/png' }),
          { rotateAuto: options.deskew, pdfTextOnly: false, pdfTitle: 'PDF Probe OCR' },
          { text: true, blocks: id === 'ocr-tables', pdf: !!pdf })
        if (data.text.trim()) recognized++
        const width = sideways ? pointHeight : pointWidth
        const height = sideways ? pointWidth : pointHeight
        if (id === 'ocr-word') pages.push({ text: data.text, ...wordPageDimensions(width, height, number) })
        else pages.push({ text: data.text, width, height })
        if (pdf) {
          if (!data.pdf) throw new JobError('processing', 'The searchable PDF page could not be created.')
          const source = await PDFDocument.load(new Uint8Array(data.pdf))
          const [page] = await pdf.copyPages(source, [0])
          page.scale(width / page.getWidth(), height / page.getHeight())
          pdf.addPage(page)
        }
        if (id === 'ocr-tables') {
          const lines = layoutLines(data.blocks)
          const tables = candidateTables(lines)
          layouts.push({ page: number, width: prepared.canvas.width, height: prepared.canvas.height,
            coordinateSpace: 'pixels after rotation and straightening', straightenedRadians: data.rotateRadians,
            confidence: data.confidence, lines, candidateTables: tables })
          tables.forEach((table, index) => files.push(textFile(`page-${number}-table-${index + 1}.tsv`, tableTsv(table))))
        }
      } finally { prepared.canvas.width = prepared.canvas.height = 0 }
    }
    for (const input of inputs) {
      const header = new Uint8Array(await input.slice(0, 1024).arrayBuffer())
      if (hasSignature(header, 'pdf')) {
        await readDocument(await input.arrayBuffer(), async document => {
          for (let index = 1; index <= document.numPages; index++) {
            const page = await document.getPage(index)
            const original = page.getViewport({ scale: 1 })
            const scale = Math.min(3, Math.sqrt(maxPixels / (original.width * original.height)), 6000 / Math.max(original.width, original.height))
            const viewport = page.getViewport({ scale })
            const rendered = surface(viewport.width, viewport.height)
            try {
              await page.render({ canvas: null, canvasContext: rendered.context as unknown as CanvasRenderingContext2D, viewport, background: '#ffffff' }).promise
              await recognize(rendered.canvas, original.width, original.height)
            } finally { rendered.canvas.width = rendered.canvas.height = 0; page.cleanup() }
          }
        })
      } else {
        const image = await createImageBitmap(input)
        const scale = Math.min(1, Math.sqrt(maxPixels / (image.width * image.height)), 6000 / Math.max(image.width, image.height))
        const rendered = surface(image.width * scale, image.height * scale)
        try {
          rendered.context.drawImage(image, 0, 0, rendered.canvas.width, rendered.canvas.height)
          await recognize(rendered.canvas, rendered.canvas.width / 3, rendered.canvas.height / 3)
        } finally { image.close(); rendered.canvas.width = rendered.canvas.height = 0 }
      }
    }
    if (!recognized) throw new JobError('processing', 'No text was recognized. Check the language, rotation and scan quality.')
    const detail = `OCR completed: ${recognized} of ${number} pages with text. Review recognition accuracy.`
    if (pdf) {
      const bytes = await pdf.save()
      if ((await PDFDocument.load(bytes)).getPageCount() !== number) throw new JobError('processing', 'The searchable PDF could not be verified.')
      return { files: [{ name: 'searchable-ocr.pdf', format: 'pdf', bytes }], detail }
    }
    if (id === 'ocr-word') return { files: [{ name: 'scan-editable.docx', format: 'docx', bytes: editableWord(pages) }], detail }
    const text = textFile('recognized-text.txt', pages.map(page => page.text).join('\n\n\f\n\n'))
    if (id === 'ocr-tables') {
      files.push(text, textFile('layout.json', JSON.stringify({ version: 1, note: 'Approximate OCR layout and candidate tables. Review merged cells, reading order and all values.', pages: layouts }, null, 2)),
        textFile('README.txt', 'Candidate tables are detected from aligned rows and wide word gaps. Complex, merged and borderless tables may be missed. TSV cells beginning with spreadsheet formula characters are prefixed with an apostrophe. Layout coordinates are pixels after processing. Review OCR accuracy.\n'))
      return { files, archive: true, detail }
    }
    return { files: [text], detail }
  } finally { await worker.terminate() }
}
