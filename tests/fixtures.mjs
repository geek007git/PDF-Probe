import { PDFDocument, PDFName, PDFNumber, degrees, rgb } from '@cantoo/pdf-lib'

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
