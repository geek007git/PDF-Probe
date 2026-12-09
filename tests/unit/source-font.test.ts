import test from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, PDFRawStream, StandardFonts, decodePDFRawStream } from '@cantoo/pdf-lib'
import { encodeSourceText } from '../../packages/pdf-engine/source-font.ts'
import { execute } from '../../packages/worker-runtime/execute.ts'
import { sourceGlyphs } from '../../apps/web/src/editor/font-encoding.ts'

test('editing includes unused encoded glyphs and honors encoding differences', () => {
  const defaultEncoding: string[] = []
  defaultEncoding[65] = 'A'
  defaultEncoding[90] = 'Z'
  defaultEncoding[91] = 'bracketleft'
  defaultEncoding[32] = 'space'
  defaultEncoding[45] = 'hyphen'
  const glyphs = sourceGlyphs({ defaultEncoding, differences: new Map([[91, 'Euro']]),
    toFontChar: new Map([[65, 0xe001], [90, 0xe002], [91, 0xe003], [32, 0xe004], [45, 0xe005]]) },
  [{ unicode: 'A', code: 65, fontChar: '\ue001' }])
  const font = { name: 'Subset', family: 'preview', composite: false, glyphs }
  assert.equal(encodeSourceText('AZ€', font), '415a5b')
  assert.equal(encodeSourceText('A - Z', font), '41202d205a')
  assert.equal(encodeSourceText('[', font), undefined)
  assert.equal(encodeSourceText('B', font), undefined)
})

test('observed Unicode overrides inferred glyph names and composite codes are never guessed', () => {
  const used = [{ unicode: 'Ω', code: 65, fontChar: '\ue001' }]
  const info = { defaultEncoding: Array.from({ length: 66 }, (_, i) => i === 65 ? 'A' : ''), toFontChar: new Map([[65, 0xe001]]) }
  assert.deepEqual(sourceGlyphs(info, used), used)
  assert.deepEqual(sourceGlyphs({ ...info, composite: true }, used), used)
})

test('source font encoding preserves original simple and composite character codes and rejects missing glyphs', () => {
  const font = { name: 'Subset', family: 'preview', composite: false, glyphs: [
    { unicode: 'A', code: 65, fontChar: '\ue001' }, { unicode: 'fi', code: 66, fontChar: '\ue002' },
  ] }
  assert.equal(encodeSourceText('AfiA', font), '414241')
  assert.equal(encodeSourceText('Z', font), undefined)
  assert.equal(encodeSourceText('A', { ...font, composite: true }), '0041')
})

test('editor exports selectable text through the original font with fractional size and exact colour', async () => {
  const input = await PDFDocument.create()
  const font = await input.embedFont(StandardFonts.TimesRomanBoldItalic)
  input.addPage([300, 400]).drawText('ABC', { font, size: 13.25, x: 30, y: 320 })
  const result = await execute({ id: 'edit-pdf', files: [new Blob([new Uint8Array(await input.save())])], options: { marks: [{
    kind: 'textbox', page: 1, x: 0.1, y: 0.2, text: 'CAB', size: 13.25, font: 'times', color: '#123abc',
    sourceFont: { name: 'Times-BoldItalic', composite: false, lines: ['434142'] },
  }] } })
  const saved = await PDFDocument.load(result.file.bytes)
  const page = saved.getPage(0)
  const fonts = page.node.Resources()!.lookup(PDFName.of('Font'))
  assert.match(fonts.toString(), /OriginalFont/)
  const stream = saved.context.enumerateIndirectObjects().filter(([, obj]) => obj instanceof PDFRawStream)
    .map(([, obj]) => Buffer.from(decodePDFRawStream(obj as PDFRawStream).decode()).toString()).join('\n')
  assert.match(stream, /<434142> Tj/)
  assert.match(stream, /13\.25 Tf/)
})

test('original composite font reuse selects the Type0 font rather than its CID descendant', async () => {
  const pdf = await PDFDocument.create()
  const descendant = pdf.context.register(pdf.context.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'ABCDEF+Probe',
    CIDSystemInfo: { Registry: 'Adobe', Ordering: 'Identity', Supplement: 0 } }))
  const font = pdf.context.register(pdf.context.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'ABCDEF+Probe', Encoding: 'Identity-H', DescendantFonts: [descendant] }))
  const page = pdf.addPage()
  page.node.setFontDictionary(PDFName.of('Probe'), font)
  const result = await execute({ id: 'edit-pdf', files: [new Blob([new Uint8Array(await pdf.save())])], options: { marks: [{
    kind: 'textbox', page: 1, x: 0.1, y: 0.2, text: 'A', size: 12, color: '#000000',
    sourceFont: { name: 'ABCDEF+Probe', composite: true, lines: ['0031'] },
  }] } })
  const saved = await PDFDocument.load(result.file.bytes)
  assert.match(saved.getPage(0).node.Resources()!.toString(), /OriginalFont/)
})
