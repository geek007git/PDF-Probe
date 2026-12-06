import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { preview } from 'vite'
import { chromium } from 'playwright'
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib'
import { unzipSync, strFromU8 } from 'fflate'

const base = 'http://127.0.0.1:4192'
const launch = process.env.PDF_PROBE_CHANNEL ? { channel: process.env.PDF_PROBE_CHANNEL } : {}
let server
before(async () => { server = (await preview({ preview: { host: '127.0.0.1', port: 4192, strictPort: true } })).httpServer })
after(async () => { if (server) await new Promise(resolve => server.close(resolve)) })

test('PDF to Word makes an editable document with text, colours and tables, not page pictures', async () => {
  const pdf = await PDFDocument.create()
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const body = await pdf.embedFont(StandardFonts.Helvetica)
  const page = pdf.addPage([595, 842])
  page.drawText('Invoice 2026-114', { x: 56, y: 770, size: 22, font: bold, color: rgb(0.8, 0.1, 0.1) })
  page.drawText('Thank you for your order. Payment is due within thirty days of the invoice date.', { x: 56, y: 735, size: 11, font: body })
  const rows = [['Item', 'Qty', 'Price'], ['Paper', '4', '12.00'], ['Ink', '2', '38.50']]
  rows.forEach((row, r) => row.forEach((cell, c) => page.drawText(cell, { x: [60, 260, 380][c], y: 690 - r * 18, size: 11, font: r ? body : bold })))
  for (let r = 0; r <= 3; r++) page.drawLine({ start: { x: 56, y: 702 - r * 18 }, end: { x: 480, y: 702 - r * 18 }, thickness: 0.6 })
  for (const x of [56, 256, 376, 480]) page.drawLine({ start: { x, y: 702 }, end: { x, y: 648 }, thickness: 0.6 })

  const browser = await chromium.launch(launch)
  try {
    const tab = await (await browser.newContext({ acceptDownloads: true })).newPage()
    const errors = []
    tab.on('pageerror', error => errors.push(String(error)))
    await tab.goto(base + '/pdf-to-word/')
    await tab.locator('input[type=file]').setInputFiles({ name: 'invoice.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) })
    assert.equal(await tab.getByLabel('Conversion mode').inputValue(), 'document')
    await tab.getByRole('button', { name: 'PDF to Word', exact: true }).click()
    const ready = tab.getByRole('link', { name: /^Download / })
    await ready.waitFor({ timeout: 60_000 })
    const [download] = await Promise.all([tab.waitForEvent('download'), ready.click()])
    const parts = unzipSync(new Uint8Array(await readFile(await download.path())))
    const document = strFromU8(parts['word/document.xml'])
    assert.equal(Object.keys(parts).some(name => name.startsWith('word/media/')), false, 'no page pictures')
    assert.match(document, /<w:color w:val="(C|D)[0-9A-F]{5}"\/>.*?Invoice 2026-114/, 'title keeps its red colour')
    assert.match(document, /Thank you for your order\. Payment is due/)
    assert.equal((document.match(/<w:tr>/g) ?? []).length, 3)
    assert.match(document, /<w:b\/>.*?Item/)
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})
