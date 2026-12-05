import test from 'node:test'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { chromium } from 'playwright'
import { PDFDocument } from '@cantoo/pdf-lib'
import { unzipSync, strFromU8 } from 'fflate'
import { readFile, mkdir } from 'node:fs/promises'

test('OCR recognizes image-only PDFs, Word/text, tables, rotation, cancellation and cached offline use', { timeout: 180000 }, async () => {
  const server = (await preview({ preview: { host: '127.0.0.1', port: 4191, strictPort: true } })).httpServer
  const browser = await chromium.launch({ channel: process.env.PDF_PROBE_CHANNEL || 'chrome' })
  try {
    const context = await browser.newContext({ acceptDownloads: true })
    const page = await context.newPage()
    page.on('pageerror', error => console.error('OCR page:', error.message))
    page.on('console', message => { if (message.type() === 'error') console.error('OCR console:', message.text()) })
    const external = []
    context.on('request', request => { if (/^https?:/.test(request.url()) && !request.url().startsWith('http://127.0.0.1:4191/')) external.push(request.url()) })
    await page.goto('http://127.0.0.1:4191/ocr-text/')
    const png = Buffer.from(await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 1600; canvas.height = 1000
      const ctx = canvas.getContext('2d'); ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 1600, 1000)
      ctx.fillStyle = 'black'; ctx.font = '48px Arial'
      ctx.fillText('Invoice number 12345', 100, 130)
      for (const [i, row] of [['Product', 'Quantity', 'Total'], ['Apples', '12', '120'], ['Oranges', '20', '200']].entries()) {
        row.forEach((text, col) => ctx.fillText(text, 100 + col * 440, 350 + i * 100))
      }
      return Array.from(Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c => c.charCodeAt(0)))
    }))
    const source = await PDFDocument.create()
    const image = await source.embedPng(png)
    source.addPage([533.333, 333.333]).drawImage(image, { x: 0, y: 0, width: 533.333, height: 333.333 })
    const scanned = Buffer.from(await source.save())
    await mkdir('.test-output', { recursive: true })
    async function run(route, name, file, configure) {
      await page.goto('http://127.0.0.1:4191/' + route + '/')
      await page.locator('input[type=file]').setInputFiles(file)
      if (configure) await configure()
      await page.getByRole('button', { name, exact: true }).click()
      await Promise.race([
        page.getByRole('link', { name: /^Download / }).waitFor({ timeout: 60000 }),
        page.getByRole('alert').waitFor({ timeout: 60000 }).then(async () => { throw new Error(await page.getByRole('alert').innerText()) }),
      ])
      const download = page.waitForEvent('download')
      await page.getByRole('link', { name: /^Download / }).click()
      const result = await download
      await result.saveAs('.test-output/ocr-' + result.suggestedFilename())
      return new Uint8Array(await readFile(await result.path()))
    }
    const pdfFile = { name: 'scan.pdf', mimeType: 'application/pdf', buffer: scanned }
    const imageFile = { name: 'scan.png', mimeType: 'image/png', buffer: png }
    const text = await run('ocr-text', 'Scan to text', pdfFile, async () => {
      await page.getByRole('group', { name: /Recognition languages/ }).getByLabel('French', { exact: true }).check()
      await page.getByLabel('Clean scan background').check()
    })
    assert.match(new TextDecoder().decode(text), /Invoice number 12345/)
    const word = await run('ocr-word', 'Scan to Word', imageFile)
    assert.match(strFromU8(unzipSync(word)['word/document.xml']), /Invoice number 12345/)
    const searchable = await run('ocr-pdf', 'Searchable PDF (OCR)', pdfFile)
    assert.equal((await PDFDocument.load(searchable)).getPageCount(), 1)
    // Extract with the app's separate PDF.js path to prove the result has searchable text.
    const extracted = await run('pdf-to-txt', 'PDF to TXT', { name: 'ocr.pdf', mimeType: 'application/pdf', buffer: Buffer.from(searchable) })
    assert.match(new TextDecoder().decode(extracted), /Invoice number 12345/)
    const archive = unzipSync(await run('ocr-tables', 'Scan tables & layout', imageFile))
    const layout = JSON.parse(strFromU8(archive['layout.json']))
    assert.ok(layout.pages[0].lines.length >= 4)
    assert.ok(Object.keys(archive).some(name => name.endsWith('.tsv')), 'Aligned table should produce TSV')
    const rotated = Buffer.from(await page.evaluate(async png => {
      const image = await createImageBitmap(new Blob([new Uint8Array(png)], { type: 'image/png' }))
      const canvas = document.createElement('canvas'); canvas.width = image.height; canvas.height = image.width
      const ctx = canvas.getContext('2d'); ctx.translate(canvas.width / 2, canvas.height / 2); ctx.rotate(-Math.PI / 2); ctx.drawImage(image, -image.width / 2, -image.height / 2)
      return Array.from(new Uint8Array(await (await new Promise(resolve => canvas.toBlob(resolve))).arrayBuffer()))
    }, [...png]))
    const turned = await run('ocr-text', 'Scan to text', { ...imageFile, buffer: rotated }, async () => page.getByLabel('Rotate scans').selectOption('90'))
    assert.match(new TextDecoder().decode(turned), /Invoice number 12345/)
    const skewed = Buffer.from(await page.evaluate(async png => {
      const image = await createImageBitmap(new Blob([new Uint8Array(png)], { type: 'image/png' }))
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height
      const ctx = canvas.getContext('2d'); ctx.fillStyle = 'white'; ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.translate(canvas.width / 2, canvas.height / 2); ctx.rotate(0.035); ctx.drawImage(image, -image.width / 2, -image.height / 2)
      return Array.from(new Uint8Array(await (await new Promise(resolve => canvas.toBlob(resolve))).arrayBuffer()))
    }, [...png]))
    const straightened = unzipSync(await run('ocr-tables', 'Scan tables & layout', { ...imageFile, buffer: skewed }))
    const angle = JSON.parse(strFromU8(straightened['layout.json'])).pages[0].straightenedRadians
    assert.ok(Math.abs(angle) > 0.01 && Math.abs(angle) < 0.08, `Expected correction for tilted scan, got ${angle}`)
    assert.match(strFromU8(straightened['recognized-text.txt']), /Invoice number 12345/)
    const hindiImage = Buffer.from(await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 1600; canvas.height = 700
      const ctx = canvas.getContext('2d'); ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 1600, 700)
      ctx.fillStyle = 'black'; ctx.font = '70px "Nirmala UI", sans-serif'
      ctx.fillText('भारत हिंदी भाषा', 100, 200); ctx.fillText('भारत हिंदी भाषा', 100, 340)
      return Array.from(Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c => c.charCodeAt(0)))
    }))
    const hindi = await run('ocr-text', 'Scan to text', { ...imageFile, buffer: hindiImage }, async () => {
      const languages = page.getByRole('group', { name: /Recognition languages/ })
      await languages.getByLabel('Hindi', { exact: true }).check()
      await languages.getByLabel('English', { exact: true }).uncheck()
    })
    assert.match(new TextDecoder().decode(hindi), /भारत/)
    // Wait for the service worker and warm every required OCR asset before offline reload.
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.reload()
    await context.setOffline(true)
    const offline = await run('ocr-text', 'Scan to text', imageFile)
    assert.match(new TextDecoder().decode(offline), /Invoice number 12345/)
    await page.getByRole('button', { name: 'Start over' }).click()
    await page.locator('input[type=file]').setInputFiles(imageFile)
    await page.getByRole('button', { name: 'Scan to text', exact: true }).click()
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.getByRole('alert').filter({ hasText: /cancelled/ }).waitFor()
    assert.deepEqual(external, [])
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)) }
})
