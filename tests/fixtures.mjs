import { PDFDocument, PDFName, PDFNumber, StandardFonts, degrees, rgb } from '@cantoo/pdf-lib'
import { readFile } from 'node:fs/promises'
import fontkit from '@cantoo/fontkit'

export async function subsetFontPdf() {
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const font = await pdf.embedFont(new Uint8Array(await readFile('public/fonts/roboto-400.ttf')), { subset: true, customName: 'ABCDEF+Roboto-Regular' })
  pdf.addPage([400, 400]).drawText('ABCD', { x: 40, y: 320, font, size: 13.25, color: rgb(.2, .4, .6) })
  return pdf.save()
}

/** Embedded TrueType font without fontkit; exercises the PDF editor's source-font path. */
export async function fontEditingPdf(text = 'ABCD abcd 1234') {
  const pdf = await PDFDocument.create()
  const metrics = await pdf.embedFont(StandardFonts.HelveticaBoldOblique)
  const bytes = await readFile(new URL('../node_modules/pdfjs-dist/standard_fonts/LiberationSans-BoldItalic.ttf', import.meta.url))
  const file = pdf.context.register(pdf.context.flateStream(bytes, { Length1: bytes.length }))
  const descriptor = pdf.context.register(pdf.context.obj({ Type: 'FontDescriptor', FontName: 'ProbeSans-BoldItalic',
    Flags: 96, FontBBox: [-550, -300, 1450, 1100], ItalicAngle: -12, Ascent: 900, Descent: -220, CapHeight: 700, StemV: 120, FontFile2: file }))
  const dictionary = pdf.context.register(pdf.context.obj({ Type: 'Font', Subtype: 'TrueType', BaseFont: 'ProbeSans-BoldItalic',
    Encoding: 'WinAnsiEncoding', FirstChar: 32, LastChar: 126, Widths: Array.from({ length: 95 }, (_, index) => metrics.widthOfTextAtSize(String.fromCharCode(32 + index), 1000)), FontDescriptor: descriptor }))
  const page = pdf.addPage([400, 400])
  page.node.setFontDictionary(PDFName.of('Custom'), dictionary)
  page.node.addContentStream(pdf.context.register(pdf.context.flateStream(`BT /Custom 13.25 Tf 0.2 0.4 0.6 rg 80 Tz 1 0 0 1 40 320 Tm (${text}) Tj ET`)))
  return pdf.save()
}

export async function specimen(labels, { normalStreams = false, decorated = false } = {}) {
  const pdf = await PDFDocument.create()
  for (const [index, label] of labels.entries()) {
    const page = pdf.addPage([360 + 40 * index, 480 + 25 * index])
    page.drawText(label, { x: 45, y: 300, size: 24 })
    page.drawRectangle({ x: 40, y: 200, width: 100, height: 60, color: rgb(.9, .12, .2) })
    if (decorated && index === 1) {
      page.setCropBox(12, 17, 360, 450)
      page.setRotation(degrees(90))
    }
  }
  return pdf.save({ useObjectStreams: !normalStreams })
}

export async function interactivePdf() {
  const pdf = await PDFDocument.create()
  const page = pdf.addPage()
  pdf.getForm().createTextField('name').addToPage(page)
  return pdf.save()
}

export async function streamHeavyPdf() {
  const pdf = await PDFDocument.create()
  for (let i = 0; i < 30; i++) {
    const page = pdf.addPage([240, 260])
    page.node.set(PDFName.of('ProbeFixture'), PDFNumber.of(i))
  }
  return pdf.save({ useObjectStreams: false })
}

export const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/nYsAAAAASUVORK5CYII=', 'base64')
