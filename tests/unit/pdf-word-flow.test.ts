import test from 'node:test'
import assert from 'node:assert/strict'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PDFDocument, PDFString, StandardFonts, rgb } from '@cantoo/pdf-lib'
import { unzipSync, strFromU8 } from 'fflate'
import { encodePng, fontFamily, pdfToFlow } from '../../packages/pdf-engine/word-flow.ts'
import { flowWord } from '../../packages/writer-engine/flow-docx.ts'

/** A report with a title, a heading, a wrapped paragraph, italics, bullets, a ruled table, a picture, a link and page numbers; then a two-column page. */
async function report() {
  const pdf = await PDFDocument.create()
  const serif = await pdf.embedFont(StandardFonts.TimesRoman)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const italic = await pdf.embedFont(StandardFonts.TimesRomanItalic)
  const page = pdf.addPage([595, 842])
  page.drawText('Quarterly Report', { x: 56, y: 770, size: 24, font: bold, color: rgb(0.1, 0.2, 0.55) })
  page.drawText('Summary', { x: 56, y: 735, size: 16, font: bold })
  const words = 'Revenue grew strongly this quarter across every region, driven by new customers and higher retention, while costs stayed flat and the outlook remains positive for the rest of the year ahead.'.split(' ')
  let y = 710; let line = ''
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (serif.widthOfTextAtSize(next, 11) > 480) { page.drawText(line, { x: 56, y, size: 11, font: serif }); y -= 14; line = word } else line = next
  }
  page.drawText(line, { x: 56, y, size: 11, font: serif }); y -= 30
  page.drawText('An italic sentence.', { x: 56, y, size: 11, font: italic }); y -= 24
  for (const item of ['First point', 'Second point']) { page.drawText('•', { x: 66, y, size: 11, font: serif }); page.drawText(item, { x: 80, y, size: 11, font: serif }); y -= 15 }
  y -= 15
  const rows = [['Region', 'Q1'], ['North', '1,200'], ['South', '980']]
  const top = y + 12
  rows.forEach((row, r) => row.forEach((cell, c) => page.drawText(cell, { x: [60, 224][c], y: y - r * 18, size: 11, font: r ? serif : bold })))
  for (let r = 0; r <= rows.length; r++) page.drawLine({ start: { x: 56, y: top - r * 18 }, end: { x: 340, y: top - r * 18 }, thickness: 0.7 })
  for (const x of [56, 220, 340]) page.drawLine({ start: { x, y: top }, end: { x, y: top - rows.length * 18 }, thickness: 0.7 })
  y = top - rows.length * 18 - 30
  const pixels = new Uint8Array(20 * 10 * 4).map((_, i) => i % 4 === 3 ? 255 : i % 4 === 0 ? 200 : 40)
  page.drawImage(await pdf.embedPng(encodePng(pixels, 20, 10)), { x: 56, y: y - 60, width: 120, height: 60 })
  page.drawText('Visit example.com', { x: 56, y: y - 85, size: 11, font: serif })
  page.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [56, y - 88, 150, y - 74], A: { S: 'URI', URI: PDFString.of('https://example.com/') } })))
  const second = pdf.addPage([595, 842])
  for (const [column, x] of [[1, 56], [2, 316]] as const) {
    let yy = 780
    for (let n = 1; n <= 5; n++) {
      const text = `Column ${column} paragraph ${n}. Running text in columns must read down each column before the next.`.split(' ')
      let current = ''
      for (const word of text) {
        const next = current ? `${current} ${word}` : word
        if (serif.widthOfTextAtSize(next, 10.5) > 222) { second.drawText(current, { x, y: yy, size: 10.5, font: serif }); yy -= 13; current = word } else current = next
      }
      second.drawText(current, { x, y: yy, size: 10.5, font: serif }); yy -= 22
    }
  }
  pdf.getPages().forEach((p, index) => p.drawText(String(index + 1), { x: 294, y: 30, size: 10, font: serif }))
  return pdf.save()
}

test('PDF to Word rebuilds editable paragraphs, styles, tables, images, links, columns and page numbers', async () => {
  const task = getDocument({ data: await report(), fontExtraProperties: true, isOffscreenCanvasSupported: false, verbosity: 0 })
  const pdf = await task.promise
  try {
    const flow = await pdfToFlow(pdf, () => {})
    const parts = unzipSync(flowWord(flow))
    const document = strFromU8(parts['word/document.xml'])
    const text = [...document.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map(match => match[1]).join('')
    // Real text, not a picture of the page.
    for (const phrase of ['Quarterly Report', 'Revenue grew strongly', 'the year ahead.', 'An italic sentence.', 'First point', 'North', '1,200', 'Visit example.com', 'Column 2 paragraph 5.']) assert.ok(text.includes(phrase), phrase)
    // The wrapped paragraph is one paragraph again.
    assert.match(document, /retention, while costs[^<]*<\/w:t>|retention,[^<]*<\/w:t>/)
    assert.equal([...document.matchAll(/<w:p>/g)].filter(match => document.slice(match.index, document.indexOf('</w:p>', match.index)).includes('Revenue grew')).length, 1)
    // Headings, bold, italics, fonts and sizes.
    assert.match(document, /<w:pStyle w:val="Heading1"\/>.*?Quarterly Report/)
    assert.match(document, /<w:b\/>.*?Quarterly Report/)
    assert.match(document, /<w:i\/>.*?An italic sentence/)
    assert.match(document, /w:ascii="Arial".*?Summary/)
    assert.match(strFromU8(parts['word/styles.xml']), /w:ascii="Times New Roman"/)
    // Bullets keep a hanging indent and a tab.
    assert.match(document, /w:hanging="\d+"\/>.*?<w:t xml:space="preserve">•<\/w:t><w:tab\/>/)
    // A real table with borders, its columns at the ruled lines.
    assert.equal((document.match(/<w:tbl>/g) ?? []).length, 1)
    assert.equal((document.match(/<w:tr>/g) ?? []).length, 3)
    assert.match(document, /<w:gridCol w:w="3280"\/><w:gridCol w:w="2400"\/>/)
    assert.match(document, /w:val="single"/)
    // The picture, the link and the two-column section.
    assert.equal(Object.keys(parts).filter(name => name.startsWith('word/media/')).length, 1)
    assert.match(document, /<wp:inline/)
    assert.match(strFromU8(parts['word/_rels/document.xml.rels']), /Target="https:\/\/example.com\/" TargetMode="External"/)
    assert.match(document, /<w:hyperlink r:id="rIdLink1"/)
    assert.match(document, /<w:cols w:num="2"/)
    // Page numbers become a footer with a live page number, not text in the body.
    assert.match(strFromU8(parts['word/footer1.xml']), /<w:fldSimple w:instr=" PAGE ">/)
    assert.doesNotMatch(text, /2$/)
    assert.equal((document.match(/w:type w:val="nextPage"/g) ?? []).length, 2)
  } finally { await task.destroy() }
})

test('PDF font names map to fonts Word has', () => {
  assert.equal(fontFamily('ABCDEF+Calibri-Bold', false, false), 'Calibri')
  assert.equal(fontFamily('TimesNewRomanPSMT', true, false), 'Times New Roman')
  assert.equal(fontFamily('Helvetica-Oblique', false, false), 'Arial')
  assert.equal(fontFamily('g_d0_f3', true, false), 'Times New Roman')
  assert.equal(fontFamily('F1', false, true), 'Courier New')
  assert.equal(fontFamily('BCDEEE+SourceSansPro-Regular', false, false), 'Source Sans')
})
