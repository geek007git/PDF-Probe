import {
  PDFDocument, PDFName, PDFNumber, PDFArray, PDFDict, PDFRef, PDFStream, PDFBool, PDFTextField, PDFCheckBox, PDFRadioGroup, PDFDropdown, PDFOptionList,
  StandardFonts, degrees, rgb, BlendMode, LineCapStyle, LineJoinStyle, setLineJoin, PDFHexString, drawLinesOfText,
  pushGraphicsState, popGraphicsState, setCharacterSpacing, setWordSpacing, setCharacterSqueeze, setTextRise, setTextRenderingMode, TextRenderingMode,
} from '@cantoo/pdf-lib'
import type { PDFFont, PDFImage, PDFObject, PDFPage } from '@cantoo/pdf-lib'
import { JobError, isJobError, pageIndices } from './input.ts'
import type { OperationId } from '../operation-registry/index.ts'
import { editOptions } from '../operation-registry/index.ts'
import type { EditSheet, FormValue } from '../operation-registry/index.ts'
import type { Payload, Progress } from '../worker-runtime/protocol.ts'

/** Loads a PDF to rewrite. The editor (allowForms) may change ordinary form PDFs; signed and XFA-only forms are refused. */
export async function rewriteInput(bytes: Uint8Array, allowForms = false) {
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
    if (pdf.isEncrypted || pdf.catalog.has(PDFName.of('Perms'))) {
      throw new JobError('unsupported', 'This tool cannot safely rewrite encrypted or certified PDFs.')
    }
    if (allowForms) {
      if (form?.has(PDFName.of('XFA')) && !fields?.size()) throw new JobError('unsupported', 'This PDF is a dynamic XFA form, which cannot be edited here.')
      if (fields && hasSignature(fields, pdf.context)) throw new JobError('unsupported', 'This PDF is digitally signed. Editing it would invalidate the signature.')
    } else if (fields?.size() || form?.has(PDFName.of('XFA'))) {
      throw new JobError('unsupported', 'This tool cannot safely rewrite interactive PDFs. Use the PDF Editor to fill and change forms.')
    }
    if (!pdf.getPageCount()) throw new JobError('input', 'This PDF has no pages.')
  } catch (error) {
    if (isJobError(error)) throw error
    throw new JobError('input', 'This PDF could not be read. Choose a valid PDF.')
  }
  return pdf
}

/** Characters the standard PDF fonts can draw (Windows-1252). pdf-lib would silently print "?" for others. */
const winAnsi = /^[\n\r\t\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/u
const encodable = (text: string) => winAnsi.test(text)

/** True when any field in the tree is a signature field holding a signature. */
function hasSignature(fields: PDFArray, context: PDFDocument['context'], depth = 0): boolean {
  if (depth > 32) return false
  for (const item of fields.asArray()) {
    const field = item instanceof PDFRef ? context.lookup(item) : item
    if (!(field instanceof PDFDict)) continue
    if (field.get(PDFName.of('FT')) === PDFName.of('Sig') && field.has(PDFName.of('V'))) return true
    const kids = field.lookupMaybe(PDFName.of('Kids'), PDFArray)
    if (kids && hasSignature(kids, context, depth + 1)) return true
  }
  return false
}

/** Writes values into the PDF's own form fields and redraws their appearance. */
async function fillForm(pdf: PDFDocument, values: FormValue[]) {
  const form = pdf.getForm()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  let regenerate = false
  for (const { name, value } of values) {
    const field = form.getFieldMaybe(name)
    if (!field || field.isReadOnly()) continue
    try {
      if (field instanceof PDFTextField && typeof value === 'string') {
        const limit = field.getMaxLength()
        field.setText(limit !== undefined ? value.slice(0, limit) : value)
      } else if (field instanceof PDFCheckBox) {
        if (value === true || value === 'true') field.check(); else field.uncheck()
      } else if (field instanceof PDFRadioGroup) {
        if (typeof value === 'string' && value) field.select(value); else field.clear()
      } else if ((field instanceof PDFDropdown || field instanceof PDFOptionList) && typeof value === 'string') {
        if (value) field.select(value, field instanceof PDFDropdown && field.isEditable()); else field.clear()
      } else continue
    } catch {
      throw new JobError('input', `The form field “${name}” could not be filled with that value.`)
    }
    const shown = field instanceof PDFTextField ? field.getText() ?? '' : field instanceof PDFDropdown || field instanceof PDFOptionList ? field.getSelected().join(' ') : ''
    if (encodable(shown)) {
      try {
        if (field instanceof PDFTextField || field instanceof PDFDropdown || field instanceof PDFOptionList) field.updateAppearances(font)
      } catch { regenerate = true }
    } else {
      // The standard font cannot draw this text (for example Hindi): ask PDF readers to draw the value themselves.
      regenerate = true
    }
    form.markFieldAsClean(field.ref)
  }
  if (regenerate) form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
}

/** Puts pages in the planned order: reorders, duplicates, rotates, inserts blank pages and removes the rest completely. */
async function applyPagePlan(pdf: PDFDocument, plan: EditSheet[]) {
  const originals = pdf.getPages()
  const used = new Set<number>()
  const pages: PDFPage[] = []
  for (const sheet of plan) {
    if (sheet.source === null) {
      pages.push(pdf.addPage([sheet.width ?? 595.28, sheet.height ?? 841.89]))
      continue
    }
    const index = sheet.source - 1
    if (index >= originals.length) throw new JobError('input', 'The page plan refers to a page outside this PDF.')
    if (used.has(index)) pages.push((await pdf.copyPages(pdf, [index]))[0])
    else { used.add(index); pages.push(originals[index]) }
  }
  // Rebuild the page tree as one flat list. Inherited attributes move onto each page first.
  const root = pdf.catalog.get(PDFName.of('Pages'))
  const tree = pdf.catalog.Pages()
  if (!(root instanceof PDFRef)) throw new JobError('input', 'This PDF has an invalid page tree.')
  for (const page of pages) {
    for (const key of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
      const name = PDFName.of(key)
      const value = page.node.getInheritableAttribute(name)
      if (value !== undefined && !page.node.has(name)) page.node.set(name, value)
    }
    page.node.set(PDFName.of('Parent'), root)
  }
  tree.set(PDFName.of('Kids'), pdf.context.obj(pages.map(page => page.ref)))
  tree.set(PDFName.of('Count'), PDFNumber.of(pages.length))
  // pdf-lib caches the page list and the page count separately; both describe the old tree now.
  const internals = pdf as unknown as { pageCache: { invalidate(): void }; pageCount: number | undefined }
  internals.pageCache.invalidate()
  internals.pageCount = undefined
  plan.forEach((sheet, index) => {
    const page = pages[index]
    page.setRotation(degrees((((page.getRotation().angle + sheet.rotate) % 360) + 360) % 360))
  })
  const removed = originals.filter((_, index) => !used.has(index))
  if (!removed.length) { pruneUnreachable(pdf); return }
  // Deleted pages leave nothing behind: drop their form fields, empty them, then remove every object no longer reachable.
  const widgets = new Set<PDFRef>()
  for (const page of removed) {
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
    annots?.asArray().forEach(item => { if (item instanceof PDFRef) widgets.add(item) })
    page.node.delete(PDFName.of('Contents'))
    page.node.delete(PDFName.of('Annots'))
    page.node.delete(PDFName.of('Thumb'))
    page.node.set(PDFName.of('Resources'), pdf.context.obj({}))
  }
  const acroForm = pdf.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
  const fields = acroForm?.lookupMaybe(PDFName.of('Fields'), PDFArray)
  if (fields) dropWidgets(fields, widgets, pdf.context)
  pruneUnreachable(pdf)
}

/** Removes the given widget annotations from a field tree, and fields left without widgets. */
function dropWidgets(array: PDFArray, widgets: Set<PDFRef>, context: PDFDocument['context'], depth = 0) {
  for (let index = array.size() - 1; index >= 0; index--) {
    const item = array.get(index)
    if (item instanceof PDFRef && widgets.has(item)) { array.remove(index); continue }
    const field = item instanceof PDFRef ? context.lookup(item) : item
    const kids = field instanceof PDFDict ? field.lookupMaybe(PDFName.of('Kids'), PDFArray) : undefined
    if (kids && depth < 32) {
      dropWidgets(kids, widgets, context, depth + 1)
      if (!kids.size()) array.remove(index)
    }
  }
}

/** Deletes objects that the document no longer refers to, so removed content is not written to the file. */
export function pruneUnreachable(pdf: PDFDocument) {
  const { context } = pdf
  const seen = new Set<PDFRef>()
  const stack: PDFObject[] = []
  const { Root, Info, ID } = context.trailerInfo
  for (const value of [Root, Info, ID]) if (value) stack.push(value)
  while (stack.length) {
    const object = stack.pop()!
    if (object instanceof PDFRef) {
      if (seen.has(object)) continue
      seen.add(object)
      const target = context.lookup(object)
      if (target) stack.push(target)
    } else if (object instanceof PDFDict) {
      for (const [, value] of object.entries()) stack.push(value)
    } else if (object instanceof PDFArray) {
      for (const value of object.asArray()) stack.push(value)
    } else if (object instanceof PDFStream) {
      stack.push(object.dict)
    }
  }
  for (const [ref] of context.enumerateIndirectObjects()) if (!seen.has(ref)) context.delete(ref)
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

/** Line height and first-baseline offset, as multiples of the font size, shared with the editor preview. */
const LINE_HEIGHT = 1.2
const baseline = { helvetica: 0.93, times: 0.92, courier: 0.86 } as const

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
  const pdf = await rewriteInput(original, id === 'edit-pdf')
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
      const { marks, pages: plan, fields: values } = editOptions.parse(options)
      if (values?.length) { progress('Filling form'); await fillForm(pdf, values) }
      if (plan) { progress('Arranging pages'); await applyPagePlan(pdf, plan); count = pdf.getPageCount() }
      const fonts = new Map<string, PDFFont>()
      const customFonts = new Map<Uint8Array, PDFFont>()
      // Repeated pictures arrive as the same array; embed each once.
      const images = new Map<Uint8Array, PDFImage>()
      const font = async (name: StandardFonts) => {
        let embedded = fonts.get(name)
        if (!embedded) { embedded = await pdf.embedFont(name); fonts.set(name, embedded) }
        return embedded
      }
      const normal = await font(StandardFonts.Helvetica)
      const italic = await font(StandardFonts.TimesRomanItalic)
      for (const [index, mark] of marks.entries()) {
        if (mark.page > count) throw new JobError('input', 'A mark refers to a page outside this PDF.')
        const page = pdf.getPage(mark.page - 1)
        const box = visibleBox(page)
        const angle = ((page.getRotation().angle % 360) + 360) % 360
        const turned = angle === 90 || angle === 270
        const width = turned ? box.height : box.width
        const height = turned ? box.width : box.height
        const colorOf = (hex: string) => rgb(...(hex.slice(1).match(/../g)!.map(channel => parseInt(channel, 16) / 255) as [number, number, number]))
        // Maps a point measured from the displayed page's top-left corner, in points, to PDF user space.
        const map = (u: number, down: number) => {
          const v = height - down
          const [x, y] = angle === 90 ? [box.width - v, u] : angle === 180 ? [box.width - u, box.height - v] : angle === 270 ? [v, box.height - u] : [u, v]
          return { x: box.x + x, y: box.y + y }
        }
        // pdf-lib draws SVG paths with a flipped y axis; pass mapped points with y negated.
        const point = (u: number, down: number) => { const { x, y } = map(u, down); return `${x.toFixed(3)} ${(-y).toFixed(3)}` }
        if (mark.kind === 'text' || mark.kind === 'signature') {
          const color = colorOf(mark.color)
          const u = mark.x * width
          let v = (1 - mark.y) * height
          const origin = () => {
            const [x, y] = angle === 90 ? [box.width - v, u] : angle === 180 ? [box.width - u, box.height - v] : angle === 270 ? [v, box.height - u] : [u, v]
            return { x: box.x + x, y: box.y + y, rotate: degrees(angle) }
          }
          const face = mark.kind === 'signature' ? italic : normal
          try {
            if (!encodable(mark.text)) throw new Error('unencodable')
            if (face.widthOfTextAtSize(mark.text, mark.size) > width - u || mark.size > v) {
              throw new JobError('input', 'Some text extends past the page. Move it or use a smaller font.')
            }
            v -= mark.size
            page.drawText(mark.text, { ...origin(), size: mark.size, font: face, color })
          } catch (error) {
            if (isJobError(error)) throw error
            throw new JobError('input', 'The built-in font cannot display one or more characters.')
          }
        } else if (mark.kind === 'rectangle' || mark.kind === 'highlight') {
          const color = colorOf(mark.color)
          if (mark.x + mark.width > 1.00000001 || mark.y + mark.height > 1.00000001) {
            throw new JobError('input', 'A shape extends past the page. Move it or reduce its size.')
          }
          const { x, y } = map(mark.x * width, (mark.y + mark.height) * height)
          page.drawRectangle({
            x, y, rotate: degrees(angle), width: mark.width * width, height: mark.height * height,
            ...(mark.kind === 'highlight' ? { color, opacity: 0.28 } : { borderColor: color, borderWidth: 1.5 }),
          })
        } else if (mark.kind === 'textbox') {
          const cleanText = () => [setCharacterSpacing(0), setWordSpacing(0), setCharacterSqueeze(100), setTextRise(0), setTextRenderingMode(TextRenderingMode.Fill)]
          const textMatrix = (x: number, y: number): [number, number, number, number, number, number] | undefined => {
            if (mark.horizontalScale === 1) return undefined
            const c = Math.cos(angle * Math.PI / 180), s = Math.sin(angle * Math.PI / 180), scale = mark.horizontalScale
            const a = scale * c * c + s * s, b = (scale - 1) * c * s, d = scale * s * s + c * c
            return [a, b, b, d, x - a * x - b * y, y - b * x - d * y]
          }
          if (mark.sourceFont) {
            const source = mark.sourceFont
            let candidates = pdf.context.enumerateIndirectObjects().filter(([, object]) => {
              if (!(object instanceof PDFDict) || object.lookupMaybe(PDFName.of('Type'), PDFName)?.decodeText() !== 'Font') return false
              const subtype = object.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText()
              if (source.composite ? subtype !== 'Type0' : !['Type1', 'TrueType', 'MMType1'].includes(subtype ?? '')) return false
              const descendant = object.lookupMaybe(PDFName.of('DescendantFonts'), PDFArray)?.lookup(0, PDFDict)
              const descriptor = (descendant ?? object).lookupMaybe(PDFName.of('FontDescriptor'), PDFDict)
              const normalize = (name: string | undefined) => name?.replace(/[,_]/g, '-').replace(/\s/g, '')
              return normalize(object.lookupMaybe(PDFName.of('BaseFont'), PDFName)?.decodeText()) === normalize(source.name)
                || normalize(descriptor?.lookupMaybe(PDFName.of('FontName'), PDFName)?.decodeText()) === normalize(source.name)
            })
            // A name can occur in several independent subsets. Prefer the fonts
            // reachable from this page (including nested Form XObjects).
            const reachable = new Set<string>(), seen = new Set<PDFDict>()
            const visit = (resources: PDFDict | undefined) => {
              if (!resources || seen.has(resources)) return
              seen.add(resources)
              const fonts = resources.lookupMaybe(PDFName.of('Font'), PDFDict)
              fonts?.entries().forEach(([, value]) => { if (value instanceof PDFRef) reachable.add(value.toString()) })
              const objects = resources.lookupMaybe(PDFName.of('XObject'), PDFDict)
              objects?.entries().forEach(([, value]) => {
                const object = pdf.context.lookup(value)
                if (object instanceof PDFStream) visit(object.dict.lookupMaybe(PDFName.of('Resources'), PDFDict))
              })
            }
            visit(page.node.Resources())
            const local = candidates.filter(([ref]) => reachable.has(ref.toString()))
            if (local.length) candidates = local
            if (candidates.length !== 1) throw new JobError('unsupported', 'The original font could not be identified uniquely. Choose a substitute font in the editor.')
            const [ref, dictionary] = candidates[0] as [PDFRef, PDFDict]
            const composite = dictionary.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() === 'Type0'
            const encoding = dictionary.get(PDFName.of('Encoding'))
            if (composite !== source.composite || composite && (!(encoding instanceof PDFName) || encoding.decodeText() !== 'Identity-H')) {
              throw new JobError('unsupported', 'This original font uses an unsupported character encoding. Choose a substitute font in the editor.')
            }
            if (source.lines.length !== mark.text.split('\n').length || source.lines.some(line => line.length % (composite ? 4 : 2))) {
              throw new JobError('input', 'The original font text is invalid.')
            }
            const { x, y } = map(mark.x * width, mark.y * height + mark.size * baseline[mark.font])
            page.pushOperators(pushGraphicsState(), ...cleanText(), ...drawLinesOfText(source.lines.map(line => PDFHexString.of(line)), {
              font: page.node.newFontDictionary('OriginalFont', ref), size: mark.size, color: colorOf(mark.color),
              x, y, rotate: degrees(angle), xSkew: degrees(0), ySkew: degrees(0), lineHeight: mark.size * LINE_HEIGHT, matrix: textMatrix(x, y),
            }), popGraphicsState())
            continue
          }
          if (mark.fontData) {
            let face = customFonts.get(mark.fontData)
            if (!face) {
              const { default: fontkit } = await import('@cantoo/fontkit')
              pdf.registerFontkit(fontkit)
              face = await pdf.embedFont(mark.fontData, { subset: true, features: { kern: false, liga: false } })
              customFonts.set(mark.fontData, face)
            }
            const supported = new Set(face.getCharacterSet())
            if ([...mark.text].some(char => char !== '\n' && char !== '\r' && !supported.has(char.codePointAt(0)!))) {
              throw new JobError('unsupported', 'The selected font does not contain every character in this text.')
            }
            for (const [line, text] of mark.text.replace(/\r\n?/g, '\n').split('\n').entries()) {
              if (!text) continue
              const { x, y } = map(mark.x * width, mark.y * height + mark.size * baseline[mark.font] + line * mark.size * LINE_HEIGHT)
              page.pushOperators(pushGraphicsState(), ...cleanText())
              page.drawText(text, { x, y, rotate: degrees(angle), size: mark.size, font: face, color: colorOf(mark.color), opacity: mark.opacity, matrix: textMatrix(x, y) })
              page.pushOperators(popGraphicsState())
            }
            continue
          }
          const name = {
            helvetica: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
            times: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
            courier: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
          }[mark.font][(mark.bold ? 1 : 0) + (mark.italic ? 2 : 0)]
          const face = await font(name)
          const lines = mark.text.replace(/\r\n?/g, '\n').split('\n')
          for (const [line, text] of lines.entries()) {
            if (!text.trim()) continue
            const { x, y } = map(mark.x * width, mark.y * height + mark.size * baseline[mark.font] + line * mark.size * LINE_HEIGHT)
            try {
              if (!encodable(text)) throw new Error('unencodable')
              page.pushOperators(pushGraphicsState(), ...cleanText())
              page.drawText(text, { x, y, rotate: degrees(angle), size: mark.size, font: face, color: colorOf(mark.color), opacity: mark.opacity, matrix: textMatrix(x, y) })
              page.pushOperators(popGraphicsState())
            } catch {
              throw new JobError('input', 'The built-in fonts cannot display one or more characters.')
            }
          }
        } else if (mark.kind === 'shape') {
          const [left, top, w, h] = [mark.x * width, mark.y * height, mark.width * width, mark.height * height]
          let path: string
          if (mark.shape === 'rect') {
            path = `M ${point(left, top)} L ${point(left + w, top)} L ${point(left + w, top + h)} L ${point(left, top + h)} Z`
          } else {
            const [cx, cy, rx, ry, k] = [left + w / 2, top + h / 2, w / 2, h / 2, 0.5522847498]
            path = `M ${point(cx + rx, cy)} C ${point(cx + rx, cy + k * ry)} ${point(cx + k * rx, cy + ry)} ${point(cx, cy + ry)}` +
              ` C ${point(cx - k * rx, cy + ry)} ${point(cx - rx, cy + k * ry)} ${point(cx - rx, cy)}` +
              ` C ${point(cx - rx, cy - k * ry)} ${point(cx - k * rx, cy - ry)} ${point(cx, cy - ry)}` +
              ` C ${point(cx + k * rx, cy - ry)} ${point(cx + rx, cy - k * ry)} ${point(cx + rx, cy)} Z`
          }
          if (!mark.fill && !(mark.stroke && mark.strokeWidth > 0)) continue
          page.drawSvgPath(path, {
            x: 0, y: 0,
            ...(mark.fill ? { color: colorOf(mark.fill), opacity: mark.opacity } : {}),
            ...(mark.stroke && mark.strokeWidth > 0 ? { borderColor: colorOf(mark.stroke), borderWidth: mark.strokeWidth, borderOpacity: mark.opacity } : {}),
            ...(mark.multiply ? { blendMode: BlendMode.Multiply } : {}),
          })
        } else if (mark.kind === 'line') {
          const [x1, y1, x2, y2] = [mark.x1 * width, mark.y1 * height, mark.x2 * width, mark.y2 * height]
          const length = Math.hypot(x2 - x1, y2 - y1)
          if (length < 0.01) continue
          const head = mark.arrow ? Math.min(length * 0.6, Math.max(7, mark.strokeWidth * 4)) : 0
          const [dx, dy] = [(x2 - x1) / length, (y2 - y1) / length]
          // Stop the shaft inside the arrowhead so its square end does not show past the tip.
          const [ex, ey] = [x2 - dx * head * 0.7, y2 - dy * head * 0.7]
          page.drawSvgPath(`M ${point(x1, y1)} L ${point(ex, ey)}`, {
            x: 0, y: 0, borderColor: colorOf(mark.color), borderWidth: mark.strokeWidth, borderOpacity: mark.opacity, borderLineCap: LineCapStyle.Round,
          })
          if (head) {
            const [bx, by] = [x2 - dx * head, y2 - dy * head]
            const [nx, ny] = [-dy * head * 0.5, dx * head * 0.5]
            page.drawSvgPath(`M ${point(x2, y2)} L ${point(bx + nx, by + ny)} L ${point(bx - nx, by - ny)} Z`, {
              x: 0, y: 0, color: colorOf(mark.color), opacity: mark.opacity,
            })
          }
        } else if (mark.kind === 'ink') {
          page.pushOperators(setLineJoin(LineJoinStyle.Round))
          for (const stroke of mark.strokes) {
            const points: Array<[number, number]> = []
            for (let i = 0; i < stroke.length; i += 2) points.push([stroke[i] * width, stroke[i + 1] * height])
            let path = `M ${point(...points[0])}`
            if (points.length === 1) path += ` L ${point(points[0][0] + 0.01, points[0][1])}`
            // Quadratic segments through midpoints give the same smooth curve the editor draws.
            for (let i = 1; i < points.length - 1; i++) {
              const middle: [number, number] = [(points[i][0] + points[i + 1][0]) / 2, (points[i][1] + points[i + 1][1]) / 2]
              path += ` Q ${point(...points[i])} ${point(...middle)}`
            }
            if (points.length > 1) path += ` L ${point(...points[points.length - 1])}`
            page.drawSvgPath(path, {
              x: 0, y: 0, borderColor: colorOf(mark.color), borderWidth: mark.strokeWidth, borderOpacity: mark.opacity, borderLineCap: LineCapStyle.Round,
              ...(mark.multiply ? { blendMode: BlendMode.Multiply } : {}),
            })
          }
          page.pushOperators(setLineJoin(LineJoinStyle.Miter))
        } else {
          let image = images.get(mark.data)
          if (!image) {
            try { image = mark.format === 'png' ? await pdf.embedPng(mark.data) : await pdf.embedJpg(mark.data) }
            catch { throw new JobError('input', 'An inserted image could not be read. Use a PNG or JPEG image.') }
            images.set(mark.data, image)
          }
          const { x, y } = map(mark.x * width, (mark.y + mark.height) * height)
          page.drawImage(image, { x, y, rotate: degrees(angle), width: mark.width * width, height: mark.height * height })
        }
        progress('Applying edits', index + 1, marks.length)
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
        try {
          if (!encodable(label)) throw new Error('unencodable')
          unitWidth = font.widthOfTextAtSize(label, 1)
        } catch {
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
