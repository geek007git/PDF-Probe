import { PDFDocument, PDFName, PDFArray, PDFDict, StandardFonts, degrees, rgb } from '@cantoo/pdf-lib'
import type { PDFPage } from '@cantoo/pdf-lib'
import { JobError, pageIndices } from './input.ts'
import type { OperationId } from '../operation-registry/index.ts'
import { pdfMark } from '../operation-registry/index.ts'
import type { Payload, Progress } from '../worker-runtime/protocol.ts'

export async function rewriteInput(bytes: Uint8Array) {
  let pdf: PDFDocument
  try {
    pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true })
  } catch (error) {
    if (error instanceof Error && /encrypt/i.test(error.message)) {
      throw new JobError('unsupported', 'This tool needs an unencrypted PDF.')
    }
    throw new JobError('input', 'This PDF could not be read. Choose a valid PDF.')
  }
  try {
    const form = pdf.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
    const fields = form?.lookupMaybe(PDFName.of('Fields'), PDFArray)
    if (pdf.isEncrypted || fields?.size() || form?.has(PDFName.of('XFA')) || pdf.catalog.has(PDFName.of('Perms'))) {
      throw new JobError('unsupported', 'This tool cannot safely rewrite encrypted, signed or interactive PDFs.')
    }
    if (!pdf.getPageCount()) throw new JobError('input', 'This PDF has no pages.')
  } catch (error) {
    if (error instanceof JobError) throw error
    throw new JobError('input', 'This PDF could not be read. Choose a valid PDF.')
  }
  return pdf
}

async function serialize(pdf: PDFDocument, expected: number) {
  const data = await pdf.save({ addDefaultPage: false, useObjectStreams: true, updateFieldAppearances: false })
  const check = await PDFDocument.load(data, { updateMetadata: false, throwOnInvalidObject: true })
  if (check.getPageCount() !== expected || expected < 1) {
    throw new JobError('processing', 'The output page count could not be verified.')
  }
  return data
}

async function copy(source: PDFDocument, indices: number[], target?: PDFDocument) {
  const result = target ?? await PDFDocument.create()
  const pages = await result.copyPages(source, indices)
  pages.forEach(page => result.addPage(page))
  return result
}

function visibleBox(page: PDFPage) {
  const crop = page.getCropBox()
  const media = page.getMediaBox()
  const x = Math.max(media.x, crop.x)
  const y = Math.max(media.y, crop.y)
  const width = Math.min(media.x + media.width, crop.x + crop.width) - x
  const height = Math.min(media.y + media.height, crop.y + crop.height) - y
  if (!(width > 0 && height > 0)) throw new JobError('input', 'A page has invalid dimensions.')
  return { x, y, width, height }
}

export async function mutate(id: OperationId, files: readonly Blob[], options: Record<string, unknown>, progress: Progress): Promise<Payload> {
  if (id === 'merge-pdf') {
    const out = await PDFDocument.create()
    let count = 0
    for (const [i, file] of files.entries()) {
      const source = await rewriteInput(new Uint8Array(await file.arrayBuffer()))
      const indices = source.getPageIndices()
      await copy(source, indices, out)
      count += indices.length
      progress('Copying documents', i + 1, files.length)
    }
    progress('Verifying PDF')
    return { files: [{ name: 'merged.pdf', format: 'pdf', bytes: await serialize(out, count) }], detail: `${count} pages merged` }
  }
  if (id === 'jpg-to-pdf' || id === 'png-to-pdf') {
    const out = await PDFDocument.create()
    for (const [i, file] of files.entries()) {
      const data = new Uint8Array(await file.arrayBuffer())
      if (id === 'png-to-pdf') {
        const header = new DataView(data.buffer)
        if (data.length < 33 || header.getUint32(12) !== 0x49484452) {
          throw new JobError('input', 'The PNG header is invalid.')
        }
        const width = header.getUint32(16)
        const height = header.getUint32(20)
        if (!width || !height || width * height > 24_000_000) {
          throw new JobError('resource', 'This PNG exceeds the decoded image budget. Try a lower-resolution image.')
        }
      }
      const image = id === 'jpg-to-pdf' ? await out.embedJpg(data) : await out.embedPng(data)
      if (!(image.width > 0 && image.height > 0)) throw new JobError('input', 'An image has invalid dimensions.')
      const scale = Math.min(1, 14400 / Math.max(image.width, image.height))
      const width = image.width * scale
      const height = image.height * scale
      out.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height })
      progress('Adding images', i + 1, files.length)
    }
    progress('Verifying PDF')
    return { files: [{ name: 'images.pdf', format: 'pdf', bytes: await serialize(out, files.length) }] }
  }

  const original = new Uint8Array(await files[0].arrayBuffer())
  const pdf = await rewriteInput(original)
  const indices = pdf.getPageIndices()

  if (id === 'split-pdf') {
    const outputs: Payload['files'] = []
    const ranges = String(options.ranges ?? '').split(/\r?\n/).map(range => range.trim()).filter(Boolean)
    const groups = ranges.length
      ? ranges.map((range, index) => ({ pages: pageIndices(range, indices.length), name: `part-${index + 1}.pdf` }))
      : indices.map(index => ({ pages: [index], name: `page-${index + 1}.pdf` }))
    for (const [index, group] of groups.entries()) {
      outputs.push({ name: group.name, format: 'pdf', bytes: await serialize(await copy(pdf, group.pages), group.pages.length) })
      progress('Creating PDFs', index + 1, groups.length)
    }
    return { files: outputs, archive: true }
  }

  if (id === 'insert-blank-pages' || id === 'insert-pdf-pages') {
    const after = Number(options.after)
    if (after > indices.length) throw new JobError('input', `Choose an insertion position between 0 and ${indices.length}.`)
    let inserted: number
    if (id === 'insert-pdf-pages') {
      const source = await rewriteInput(new Uint8Array(await files[1].arrayBuffer()))
      const selection = String(options.pages ?? '')
      const pages = await pdf.copyPages(source, selection ? pageIndices(selection, source.getPageCount()) : source.getPageIndices())
      pages.forEach((page, offset) => pdf.insertPage(after + offset, page))
      inserted = pages.length
    } else {
      const reference = pdf.getPage(Math.max(0, after - 1))
      const box = visibleBox(reference)
      inserted = Number(options.count)
      for (let offset = 0; offset < inserted; offset++) {
        pdf.insertPage(after + offset, [box.width, box.height]).setRotation(reference.getRotation())
      }
    }
    progress('Verifying PDF')
    const bytes = await serialize(pdf, indices.length + inserted)
    return { files: [{ name: 'with-inserted-pages.pdf', format: 'pdf', bytes }], detail: `${inserted} pages inserted` }
  }

  const selected = typeof options.pages === 'string' ? pageIndices(options.pages, indices.length) : []
  const selectedSet = new Set(selected)
  let edited: PDFDocument = pdf
  let count = indices.length
  switch (id) {
    case 'edit-pdf': {
      const marks = pdfMark.array().parse(options.marks)
      const normal = await pdf.embedFont(StandardFonts.Helvetica)
      const italic = await pdf.embedFont(StandardFonts.TimesRomanItalic)
      for (const [index, mark] of marks.entries()) {
        if (mark.page > count) throw new JobError('input', 'A mark refers to a page outside this PDF.')
        const page = pdf.getPage(mark.page - 1)
        const box = visibleBox(page)
        const angle = ((page.getRotation().angle % 360) + 360) % 360
        const turned = angle === 90 || angle === 270
        const width = turned ? box.height : box.width
        const height = turned ? box.width : box.height
        const color = rgb(...(mark.color.slice(1).match(/../g)!.map(channel => parseInt(channel, 16) / 255) as [number, number, number]))
        const u = mark.x * width
        let v = (1 - mark.y) * height
        const origin = () => {
          const [x, y] = angle === 90 ? [box.width - v, u] : angle === 180 ? [box.width - u, box.height - v] : angle === 270 ? [v, box.height - u] : [u, v]
          return { x: box.x + x, y: box.y + y, rotate: degrees(angle) }
        }
        if ('text' in mark) {
          const font = mark.kind === 'signature' ? italic : normal
          try {
            if (font.widthOfTextAtSize(mark.text, mark.size) > width - u || mark.size > v) {
              throw new JobError('input', 'Some text extends past the page. Move it or use a smaller font.')
            }
            v -= mark.size
            page.drawText(mark.text, { ...origin(), size: mark.size, font, color })
          } catch (error) {
            if (error instanceof JobError) throw error
            throw new JobError('input', 'The built-in font cannot display one or more characters.')
          }
        } else {
          if (mark.x + mark.width > 1.00000001 || mark.y + mark.height > 1.00000001) {
            throw new JobError('input', 'A shape extends past the page. Move it or reduce its size.')
          }
          v -= mark.height * height
          page.drawRectangle({
            ...origin(), width: mark.width * width, height: mark.height * height,
            ...(mark.kind === 'highlight' ? { color, opacity: 0.28 } : { borderColor: color, borderWidth: 1.5 }),
          })
        }
        progress('Applying marks', index + 1, marks.length)
      }
      break
    }
    case 'extract-pages':
    case 'organise-pdf':
    case 'reverse-pages':
    case 'duplicate-pages':
    case 'remove-pages': {
      let order: number[]
      switch (id) {
        case 'extract-pages':
        case 'organise-pdf': order = selected; break
        case 'reverse-pages': order = indices.reverse(); break
        case 'duplicate-pages': order = indices.flatMap(i => selectedSet.has(i) ? [i, i] : [i]); break
        case 'remove-pages': order = indices.filter(i => !selectedSet.has(i)); break
      }
      if (!order.length) throw new JobError('input', 'Leave at least one page in the output.')
      count = order.length
      edited = await copy(pdf, order)
      break
    }
    case 'rotate-pdf':
      pdf.getPages().forEach(page => page.setRotation(degrees((page.getRotation().angle + Number(options.angle)) % 360)))
      break
    case 'crop-pdf':
      pdf.getPages().forEach(page => {
        const { x, y, width, height } = visibleBox(page)
        const margin = Number(options.margin)
        if (2 * margin >= Math.min(width, height)) throw new JobError('input', 'The margin is too large for at least one page.')
        page.setCropBox(x + margin, y + margin, width - 2 * margin, height - 2 * margin)
      })
      break
    case 'add-page-numbers':
    case 'add-watermark': {
      const watermark = id === 'add-watermark'
      const font = await pdf.embedFont(StandardFonts.Helvetica)
      pdf.getPages().forEach((page, index) => {
        const label = watermark ? String(options.text) : String(index + 1)
        const box = visibleBox(page)
        const angle = ((page.getRotation().angle % 360) + 360) % 360
        const vertical = angle === 90 || angle === 270
        const width = vertical ? box.height : box.width
        const height = vertical ? box.width : box.height
        let unitWidth: number
        try { unitWidth = font.widthOfTextAtSize(label, 1) } catch {
          throw new JobError('input', 'This font cannot display one or more characters in the watermark.')
        }
        const size = Math.min(watermark ? 40 : 11, width * 0.86 / unitWidth, height / 8)
        const u = (width - unitWidth * size) / 2
        const v = watermark ? (height - size) / 2 : Math.min(24, height / 5)
        const [x, y] = angle === 90 ? [box.width - v, u] : angle === 180 ? [box.width - u, box.height - v] : angle === 270 ? [v, box.height - u] : [u, v]
        page.drawText(label, { x: box.x + x, y: box.y + y, size, font, rotate: degrees(angle), opacity: watermark ? 0.26 : 1, color: rgb(0.12, 0.15, 0.23) })
      })
      break
    }
    case 'compress-pdf': break
    default: throw new JobError('unsupported', 'This operation is unavailable.')
  }

  progress('Verifying PDF')
  const result = await serialize(edited, count)
  if (id === 'compress-pdf') {
    const compressed = result.length < original.length
    const bytes = compressed ? result : original
    return {
      files: [{ name: compressed ? 'compressed.pdf' : 'original-copy.pdf', format: 'pdf', bytes }],
      detail: compressed ? 'Lossless structural compression applied.' : 'No smaller output was found. Download the original bytes.',
      compression: { input: original.length, output: bytes.length },
    }
  }
  return { files: [{ name: `${id}.pdf`, format: 'pdf', bytes: result }] }
}
