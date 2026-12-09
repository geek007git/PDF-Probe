import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from '@cantoo/pdf-lib'
import fontkit from '@cantoo/fontkit'
import { matchFont } from '../../packages/pdf-engine/font-catalog.ts'
import { execute } from '../../packages/worker-runtime/execute.ts'

const catalogue = JSON.parse(await readFile('public/fonts/catalog.json', 'utf8'))
test('catalogue contains thousands of real font faces and matches PDF subset names and exact styles', () => {
  assert.ok(catalogue.families.length > 1900)
  assert.ok(catalogue.families.reduce((n: number, f: { variants: unknown[] }) => n + f.variants.length, 0) > 8000)
  const match = matchFont(catalogue, 'ABCDEF+Roboto-BoldItalic')!
  assert.equal(match.font.id, 'roboto')
  assert.equal(match.variant.weight, 700)
  assert.equal(match.variant.italic, true)
  assert.equal(match.kind, 'family')
  assert.equal(matchFont(catalogue, 'Inter-SemiBold')!.variant.weight, 600)
  assert.equal(matchFont(catalogue, 'NotoSansDevanagari-Regular')!.font.id, 'noto-sans-devanagari')
  assert.equal(matchFont(catalogue, 'RobotoCondensed-Regular')!.font.id, 'roboto-condensed')
  assert.equal(matchFont(catalogue, 'UnknownTypeface-Bold'), undefined)
})

test('proprietary aliases are explicitly substitutes, never labelled as original fonts', () => {
  for (const [name, id] of [['Arial-BoldMT', 'arimo'], ['TimesNewRomanPS-ItalicMT', 'tinos'], ['Calibri', 'carlito'], ['Cambria', 'caladea']]) {
    const match = matchFont(catalogue, name)!
    assert.equal(match.kind, 'substitute')
    assert.equal(match.font.id, id)
  }
})

test('bundled multilingual fonts contain their actual script glyphs and redistribution licences', async () => {
  for (const [id, code] of [['noto-sans-devanagari', 0x0915], ['noto-sans-tamil', 0x0b95], ['noto-sans-telugu', 0x0c15], ['noto-sans-bengali', 0x0995], ['noto-naskh-arabic', 0x0627]] as const) {
    const font = fontkit.create(new Uint8Array(await readFile(`public/fonts/${id}-400.ttf`)))
    assert.ok('characterSet' in font && font.characterSet.includes(code), id)
    assert.match(await readFile(`public/fonts/licenses/${id}.txt`, 'utf8'), /Open Font License/i)
  }
})

test('downloaded fonts export as embedded selectable text with fractional sizes and scaling', async () => {
  const pdf = await PDFDocument.create(); pdf.addPage([400, 400])
  const bytes = new Uint8Array(await readFile('public/fonts/roboto-400.ttf'))
  const result = await execute({ id: 'edit-pdf', files: [new Blob([new Uint8Array(await pdf.save())])], options: { marks: [{
    kind: 'textbox', page: 1, x: .1, y: .2, text: 'Zebra Żółć', size: 13.25, horizontalScale: .8, color: '#336699', fontData: bytes,
  }, { kind: 'textbox', page: 1, x: .1, y: .4, text: 'Another line', size: 14, color: '#000000', fontData: bytes }] } })
  const saved = await PDFDocument.load(result.file.bytes)
  const resources = saved.getPage(0).node.Resources()!.lookup(PDFName.of('Font'))
  assert.match(resources.toString(), /Roboto/)
  const streams = saved.context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFRawStream)
    .map(([, object]) => Buffer.from(decodePDFRawStream(object as PDFRawStream).decode()).toString()).join('\n')
  assert.match(streams, /13\.25 Tf/)
  assert.match(streams, /beginbfchar/)
  assert.match(streams, /005a/i)
})
