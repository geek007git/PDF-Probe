import test from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, PDFRawStream, PDFString, decodePDFRawStream } from '@cantoo/pdf-lib'
import { unzipSync } from 'fflate'
import { execute } from '../../packages/worker-runtime/execute.ts'
import { pageIndices } from '../../packages/pdf-engine/input.ts'
import { compareText } from '../../packages/pdf-engine/compare.ts'
import { changedPixels } from '../../packages/pdf-engine/visual-diff.ts'
import { specimen, interactivePdf, streamHeavyPdf, png } from '../fixtures.mjs'

const asBlob = (bytes: Uint8Array) => new Blob([new Uint8Array(bytes)])
const input = await specimen(['Alpha', 'Beta', 'Gamma'], { decorated: true })
const other = await specimen(['Delta'])
const source = asBlob(input)

test('comparison reports changed, added, matching and unassessed pages without exposing text by default', () => {
  const original = { pages: ['Mañana', 'Before text', '', 'Different spacing'], sha256: 'original-hash' }
  const revised = { pages: ['Man\u0303ana', 'After text', '', 'Different\n  spacing', 'Extra page'], sha256: 'revised-hash' }
  const compared = compareText(original, revised)
  assert.deepEqual(compared.count, { changed: 1, added: 1, removed: 0, matching: 2, unassessed: 1 })
  assert.match(compared.report, /Page 3  No selectable text in either PDF/)
  assert.doesNotMatch(compared.report, /Before text|After text|Extra page/)
  const reversed = compareText(revised, original, true)
  assert.equal(reversed.count.removed, 1)
  assert.match(reversed.report, /Original  "After text"/)
  assert.match(reversed.report, /Revised   "Before text"/)
})

test('comparison validates the file count before dispatching a PDF.js job', async () => {
  for (const files of [[source], [source, source, source]]) {
    await assert.rejects(execute({ id: 'compare-pdf', files, options: {} }), /exactly 2/)
  }
})

test('visual comparison counts changed pixels once across their channels', () => {
  const a = new Uint8ClampedArray([255, 255, 255, 255, 64, 64, 64, 255, 0, 0, 0, 255])
  const b = new Uint8ClampedArray([0, 0, 255, 255, 64, 64, 64, 255, 0, 0, 0, 255])
  assert.equal(changedPixels(a, a), 0)
  assert.equal(changedPixels(a, b), 1)
  assert.throws(() => changedPixels(a, b.subarray(4)), /grids do not match/)
})

async function descriptions(bytes: Uint8Array) {
  const pdf = await PDFDocument.load(bytes)
  return pdf.getPages().map(page => {
    const streams = page.node.Contents()
    assert.ok(streams && 'asArray' in streams)
    const parts = streams.asArray().map(ref => {
      const stream = pdf.context.lookup(ref, PDFRawStream)
      return new TextDecoder().decode(decodePDFRawStream(stream).decode())
    })
    return { size: page.getSize(), rotation: page.getRotation().angle, crop: page.getCropBox(), content: parts.join('\n') }
  })
}

test('merge preserves order, page geometry, rotation and content streams', async () => {
  const status: string[] = []
  const result = await execute({ id: 'merge-pdf', files: [source, asBlob(other)], options: {} }, stage => status.push(stage))
  assert.deepEqual(await descriptions(result.file.bytes), [...await descriptions(input), ...await descriptions(other)])
  assert.equal(result.detail, '4 pages merged')
  assert.ok(status.includes('Checking output'))
  assert.deepEqual(new Uint8Array(await source.arrayBuffer()), input)
})

test('split produces one independently valid PDF per input page', async () => {
  const result = await execute({ id: 'split-pdf', files: [source], options: {} })
  const contents = unzipSync(result.file.bytes)
  const pages = await descriptions(input)
  assert.equal(Object.keys(contents).length, pages.length)
  for (const [index, page] of pages.entries()) {
    assert.deepEqual(await descriptions(contents[`page-${index + 1}.pdf`]), [page])
  }
})

test('split groups preserve the selected ranges and order in each file', async () => {
  const result = await execute({ id: 'split-pdf', files: [source], options: { ranges: '2-3\r\n1, 3' } })
  const contents = unzipSync(result.file.bytes)
  const pages = await descriptions(input)
  assert.deepEqual(Object.keys(contents), ['part-1.pdf', 'part-2.pdf'])
  assert.deepEqual(await descriptions(contents['part-1.pdf']), [pages[1], pages[2]])
  assert.deepEqual(await descriptions(contents['part-2.pdf']), [pages[0], pages[2]])
  await assert.rejects(execute({ id: 'split-pdf', files: [source], options: { ranges: '1-4' } }), /between 1 and 3/)
})

test('inserting blank pages uses the reference page geometry and retains original order', async () => {
  const result = await execute({ id: 'insert-blank-pages', files: [source], options: { after: '2', count: '2' } })
  const pdf = await PDFDocument.load(result.file.bytes)
  assert.equal(pdf.getPageCount(), 5)
  const pages = await descriptions(input)
  for (const blank of [pdf.getPage(2), pdf.getPage(3)]) {
    assert.deepEqual(blank.getSize(), { width: pages[1].crop.width, height: pages[1].crop.height })
    assert.equal(blank.getRotation().angle, 90)
    assert.equal(blank.node.Contents(), undefined)
  }
  assert.deepEqual(pdf.getPages().map(page => page.getRotation().angle), [0, 90, 90, 90, 0])
  await assert.rejects(execute({ id: 'insert-blank-pages', files: [source], options: { after: '9', count: '1' } }), /between 0 and 3/)
})

test('inserting PDF pages preserves mixed dimensions and the selected source order', async () => {
  const result = await execute({ id: 'insert-pdf-pages', files: [asBlob(other), source], options: { after: '0', pages: '3, 2' } })
  const first = await descriptions(input)
  const second = await descriptions(other)
  assert.deepEqual(await descriptions(result.file.bytes), [first[2], first[1], second[0]])
})

const orderTests = [
  ['extract-pages', { pages: '3, 1' }, [2, 0]],
  ['remove-pages', { pages: '2' }, [0, 2]],
  ['organise-pdf', { pages: '2, 3, 1' }, [1, 2, 0]],
  ['duplicate-pages', { pages: '2' }, [0, 1, 1, 2]],
  ['reverse-pages', {}, [2, 1, 0]],
] as const
for (const [id, options, order] of orderTests) {
  test(id + ' preserves selected page content and geometry', async () => {
    const result = await execute({ id, files: [source], options })
    const pages = await descriptions(input)
    assert.deepEqual(await descriptions(result.file.bytes), order.map(i => pages[i]))
  })
}

test('rotate changes geometry only through page rotation', async () => {
  const result = await execute({ id: 'rotate-pdf', files: [source], options: { angle: '270' } })
  const expected = (await descriptions(input)).map(page => ({ ...page, rotation: (page.rotation + 270) % 360 }))
  assert.deepEqual(await descriptions(result.file.bytes), expected)
})

test('crop respects nonzero crop-box origins and preserves content', async () => {
  const result = await execute({ id: 'crop-pdf', files: [source], options: { margin: '11' } })
  const expected = (await descriptions(input)).map(page => ({ ...page, crop: {
    x: page.crop.x + 11, y: page.crop.y + 11, width: page.crop.width - 22, height: page.crop.height - 22,
  } }))
  assert.deepEqual(await descriptions(result.file.bytes), expected)
  await assert.rejects(execute({ id: 'crop-pdf', files: [source], options: { margin: '200' } }), /too large/)
})

for (const [id, options, hex] of [['add-page-numbers', {}, '31'], ['add-watermark', { text: 'Draft' }, '4472616674']] as const) {
  test(id + ' adds visible text operators and retains original content', async () => {
    const before = await descriptions(input)
    const result = await execute({ id, files: [source], options })
    const pages = await descriptions(result.file.bytes)
    for (const [i, page] of pages.entries()) {
      assert.ok(page.content.includes(before[i].content))
      assert.equal(page.rotation, before[i].rotation)
    }
    assert.match(pages[0].content, new RegExp('<' + hex + '> Tj', 'i'))
  })
}

test('compression measures actual sizes and never returns a larger file', async () => {
  const original = await streamHeavyPdf()
  const result = await execute({ id: 'compress-pdf', files: [asBlob(original)], options: {} })
  assert.deepEqual(result.compression, { input: original.length, output: result.file.bytes.length })
  assert.ok(result.file.bytes.length < original.length)
  const pdf = await PDFDocument.load(result.file.bytes)
  assert.equal(pdf.getPageCount(), 30)
  assert.equal(pdf.getPage(12).node.get(PDFName.of('ProbeFixture'))?.toString(), '12')
})

test('PDF Editor writes text and shapes only to selected pages', async () => {
  const marks = [
    { kind: 'text', page: 1, text: 'Editor check', size: 20, x: 0.25, y: 0.1, color: '#172b55' },
    { kind: 'highlight', page: 2, width: 0.3, height: 0.1, x: 0.4, y: 0.5, color: '#f9d423' },
  ]
  const { file } = await execute({ id: 'edit-pdf', files: [source], options: { marks } })
  const actual = await descriptions(file.bytes)
  const before = await descriptions(input)
  assert.ok(actual[0].content.includes(before[0].content))
  assert.match(actual[0].content, /456469746F7220636865636B/i)
  assert.ok(actual[1].content.includes(before[1].content))
  assert.notEqual(actual[1].content, before[1].content)
  assert.equal(actual[1].rotation, 90)
  assert.deepEqual(actual[2], before[2])
  await assert.rejects(execute({ id: 'edit-pdf', files: [source], options: { marks: [{ ...marks[0], x: 0.99 }] } }), /past the page/)
})

test('PDF Editor objects are drawn inside the visible page, including rotated pages', async () => {
  const shapes = (page: number) => [
    { kind: 'textbox', page, x: 0.1, y: 0.1, text: 'Line one\nLine two', size: 14, font: 'times', bold: true, italic: false, color: '#112233', opacity: 1 },
    { kind: 'shape', page, shape: 'ellipse', x: 0.2, y: 0.3, width: 0.3, height: 0.2, fill: '#ffeeaa', stroke: '#224488', strokeWidth: 2, opacity: 0.8, multiply: false },
    { kind: 'shape', page, shape: 'rect', x: 0.6, y: 0.6, width: 0.3, height: 0.3, fill: '#ffff00', stroke: null, strokeWidth: 0, opacity: 0.4, multiply: true },
    { kind: 'line', page, x1: 0.05, y1: 0.95, x2: 0.95, y2: 0.05, color: '#ff0000', strokeWidth: 3, opacity: 1, arrow: true },
    { kind: 'ink', page, strokes: [[0.1, 0.5, 0.2, 0.55, 0.3, 0.5, 0.4, 0.6]], color: '#000000', strokeWidth: 2, opacity: 1, multiply: false },
    { kind: 'image', page, x: 0.7, y: 0.05, width: 0.2, height: 0.1, format: 'png', data: new Uint8Array(png) },
  ]
  const marks = [...shapes(1), ...shapes(2)]
  const { file } = await execute({ id: 'edit-pdf', files: [source], options: { marks } })
  const after = await descriptions(file.bytes)
  const before = await descriptions(input)
  for (const index of [0, 1]) {
    assert.ok(after[index].content.startsWith(before[index].content) || after[index].content.includes(before[index].content))
    const added = after[index].content.slice(after[index].content.indexOf(before[index].content) + before[index].content.length)
    assert.match(added, /4C696E65206F6E65/i) // "Line one"
    assert.match(added, /4C696E652074776F/i) // "Line two"
    assert.match(added, / Do\b/)
    assert.match(added, /\/Multiply|gs/)
    // Every path point lies within the visible page box (paths are drawn with a flipped y axis).
    const { x, y, width, height } = after[index].crop
    const points = [...added.matchAll(/(-?[\d.]+) (-?[\d.]+) [ml]\b/g)].map(match => [Number(match[1]), -Number(match[2])])
    assert.ok(points.length > 10)
    for (const [px, py] of points) {
      assert.ok(px >= x - 0.5 && px <= x + width + 0.5 && py >= y - 0.5 && py <= y + height + 0.5, `point ${px},${py} outside page ${index + 1}`)
    }
  }
  assert.equal(after[1].rotation, 90)
  assert.deepEqual(after[2], before[2])
  await assert.rejects(execute({ id: 'edit-pdf', files: [source], options: { marks: [{ ...marks[5], data: new Uint8Array([1, 2, 3]) }] } }), /image could not be read/)
})

test('PNG import writes a PDF with image paints and native page dimensions', async () => {
  const result = await execute({ id: 'png-to-pdf', files: [asBlob(png), asBlob(png)], options: {} })
  const pages = await descriptions(result.file.bytes)
  assert.deepEqual(pages.map(page => page.size), [{ width: 1, height: 1 }, { width: 1, height: 1 }])
  assert.ok(pages.every(page => / Do\b/.test(page.content)))
})

test('rejects forged, malformed and interactive PDFs and prevents empty page output', async () => {
  await assert.rejects(execute({ id: 'merge-pdf', files: [source, new Blob(['hello'])], options: {} }), /valid PDF/)
  await assert.rejects(execute({ id: 'rotate-pdf', files: [new Blob(['%PDF-1.7\nno body'])], options: { angle: '90' } }), /no pages|could not be read/)
  await assert.rejects(execute({ id: 'merge-pdf', files: [source, asBlob(await interactivePdf())], options: {} }), /interactive PDFs/)
  await assert.rejects(execute({ id: 'remove-pages', files: [source], options: { pages: '1-3' } }), /at least one/)
  assert.deepEqual(pageIndices('3, 1-2, 3', 3), [2, 0, 1, 2])
  for (const pages of ['0', '3-1', '1,,3', '1-1000000']) assert.throws(() => pageIndices(pages, 3))
})

test('PDF Editor embeds a picture placed on several pages only once', async () => {
  const data = new Uint8Array(png)
  const marks = [1, 2, 3].map(page => ({ kind: 'image', page, x: 0.1, y: 0.1, width: 0.2, height: 0.1, format: 'png', data }))
  const { file } = await execute({ id: 'edit-pdf', files: [source], options: { marks } })
  const pdf = await PDFDocument.load(file.bytes)
  const images = pdf.context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFRawStream && object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'))
  const before = (await PDFDocument.load(input)).context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFRawStream && object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'))
  assert.equal(images.length - before.length, 1)
})

test('PDF Editor page plan reorders, rotates, duplicates, adds blank pages and removes deleted pages completely', async () => {
  const pages = [
    { source: 3, rotate: 90 }, { source: 1, rotate: 0 }, { source: null, rotate: 0, width: 300, height: 400 }, { source: 1, rotate: 180 },
  ]
  const marks = [{ kind: 'shape', page: 3, shape: 'rect', x: 0.1, y: 0.1, width: 0.5, height: 0.2, fill: '#ff0000', stroke: null, strokeWidth: 0, opacity: 1, multiply: false }]
  const { file } = await execute({ id: 'edit-pdf', files: [source], options: { pages, marks } })
  const pdf = await PDFDocument.load(file.bytes)
  const summary = pdf.getPages().map(page => [Math.round(page.getWidth()), Math.round(page.getHeight()), page.getRotation().angle])
  assert.deepEqual(summary, [[440, 530, 90], [360, 480, 0], [300, 400, 0], [360, 480, 180]])
  // "Beta" (page 2, deleted) must not survive anywhere in the file, while the others do.
  const text = pdf.context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFRawStream)
    .map(([, object]) => { try { return Buffer.from(decodePDFRawStream(object as PDFRawStream).decode()).toString('latin1') } catch { return '' } }).join('\n').toLowerCase()
  assert.ok(!text.includes(Buffer.from('Beta').toString('hex')), 'deleted page content remains')
  assert.ok(text.includes(Buffer.from('Gamma').toString('hex')))
  assert.match((await descriptions(file.bytes))[2].content, /1 0 0 rg/) // the red box on the new blank page
  // Deleting only (no pages added) must also give the right page count.
  const removed = await execute({ id: 'edit-pdf', files: [source], options: { pages: [{ source: 1, rotate: 0 }, { source: 3, rotate: 0 }] } })
  assert.equal((await PDFDocument.load(removed.file.bytes)).getPageCount(), 2)
  await assert.rejects(execute({ id: 'edit-pdf', files: [source], options: { pages: [] } }), /at least one page/)
  await assert.rejects(execute({ id: 'edit-pdf', files: [source], options: {} }), /Make a change/)
})

test('PDF Editor fills form fields and refuses signed PDFs', async () => {
  const form = await PDFDocument.create()
  const page = form.addPage([400, 400])
  const fields = form.getForm()
  fields.createTextField('person.name').addToPage(page, { x: 20, y: 340, width: 200, height: 24 })
  fields.createTextField('note').addToPage(page, { x: 20, y: 300, width: 200, height: 24 })
  fields.createCheckBox('agree').addToPage(page, { x: 20, y: 260, width: 16, height: 16 })
  const dropdown = fields.createDropdown('city')
  dropdown.addOptions(['Delhi', 'Chennai'])
  dropdown.addToPage(page, { x: 20, y: 220, width: 120, height: 24 })
  const radio = fields.createRadioGroup('size')
  radio.addOptionToPage('small', page, { x: 20, y: 180, width: 14, height: 14 })
  radio.addOptionToPage('large', page, { x: 60, y: 180, width: 14, height: 14 })
  const values = [
    { name: 'person.name', value: 'Ada Lovelace' }, { name: 'note', value: 'नमस्ते' }, { name: 'agree', value: true },
    { name: 'city', value: 'Chennai' }, { name: 'size', value: 'large' },
  ]
  const { file } = await execute({ id: 'edit-pdf', files: [asBlob(await form.save())], options: { fields: values } })
  const filled = (await PDFDocument.load(file.bytes)).getForm()
  assert.equal(filled.getTextField('person.name').getText(), 'Ada Lovelace')
  assert.equal(filled.getTextField('note').getText(), 'नमस्ते')
  assert.equal(filled.getCheckBox('agree').isChecked(), true)
  assert.deepEqual(filled.getDropdown('city').getSelected(), ['Chennai'])
  assert.equal(filled.getRadioGroup('size').getSelected(), 'large')
  // Hindi cannot be drawn with the standard font: PDF readers are asked to draw the value.
  assert.equal(filled.acroForm.dict.get(PDFName.of('NeedAppearances'))?.toString(), 'true')

  const signed = await PDFDocument.create()
  signed.addPage()
  const signature = signed.context.register(signed.context.obj({ FT: 'Sig', T: PDFString.of('Signature1'), V: signed.context.obj({ Type: 'Sig' }) }))
  signed.catalog.set(PDFName.of('AcroForm'), signed.context.obj({ Fields: [signature] }))
  await assert.rejects(execute({ id: 'edit-pdf', files: [asBlob(await signed.save())], options: { fields: [{ name: 'x', value: 'y' }] } }), /digitally signed/)
})
