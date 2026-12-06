import test from 'node:test'
import assert from 'node:assert/strict'
import { _electron as electron } from 'playwright'
import { readFile, rm, mkdir } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import { specimen } from '../fixtures.mjs'
import { resolve } from 'node:path'
import { PDFDocument } from '@cantoo/pdf-lib'

test('offline desktop opens routes, converts Word and runs bundled OCR', { timeout: 180000 }, async () => {
  const env = { ...process.env }
  await mkdir('.test-output', { recursive: true })
  delete env.ELECTRON_RUN_AS_NODE
  const executablePath = process.env.PDF_PROBE_DESKTOP_EXECUTABLE
  const app = await electron.launch({ executablePath, args: executablePath ? [] : ['.'], env })
  try {
    const page = await app.firstWindow()
    page.on('pageerror', error => console.error('Desktop page:', error.message))
    page.on('console', message => { if (message.type() === 'error') console.error('Desktop console:', message.text()) })
    page.setDefaultTimeout(30000)
    await page.waitForLoadState('domcontentloaded')
    await page.getByRole('heading', { name: /Every PDF tool/ }).waitFor()
    const external = []
    page.on('request', request => { if (/^https?:/.test(request.url())) external.push(request.url()) })
    const buffer = Buffer.from(await specimen(['Hello desktop', 'Second page']))
    // The update bridge is there, and nothing contacts the network until an update check runs.
    assert.deepEqual(Object.keys(await page.evaluate(() => window.pdfProbeUpdates ?? {})).sort(), ['check', 'install', 'onProgress', 'platform'])
    assert.ok(['windows', 'mac', 'linux'].includes(await page.evaluate(() => window.pdfProbeUpdates.platform().os)))
    for (const mode of ['document', 'editable', 'layout']) {
      await page.goto('app://pdf-probe/pdf-to-word/index.html')
      await page.locator('input[type=file]').setInputFiles({ name: 'offline.pdf', mimeType: 'application/pdf', buffer })
      await page.getByLabel('Conversion mode').selectOption(mode)
      await page.getByRole('button', { name: 'PDF to Word', exact: true }).click()
      const link = page.getByRole('link', { name: /^Download / })
      await link.waitFor()
      const saved = resolve('.test-output', 'desktop-' + mode + '.docx')
      await rm(saved, { force: true })
      await app.evaluate(({ dialog }, saved) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: saved })
        return saved
      }, saved)
      await link.click()
      await page.waitForTimeout(1500)
      const parts = unzipSync(await readFile(saved))
      const xml = strFromU8(parts['word/document.xml'])
      if (mode === 'document') {
        assert.match(xml, /Hello desktop/)
        assert.equal(Object.keys(parts).some(name => name.startsWith('word/media/')), false)
      } else if (mode === 'editable') {
        assert.match(xml, /Hello desktop/)
        assert.match(xml, /Second page/)
      } else {
        assert.ok(parts['word/media/page-1.png'])
        assert.ok(parts['word/media/page-2.png'])
      }
    }
    const scan = Buffer.from(await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 1500; canvas.height = 600
      const context = canvas.getContext('2d'); context.fillStyle = 'white'; context.fillRect(0, 0, 1500, 600)
      context.font = '60px Arial'; context.fillStyle = 'black'; context.fillText('Offline OCR invoice 12345', 80, 180)
      return Array.from(Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c => c.charCodeAt(0)))
    }))
    const scannedPdf = await PDFDocument.create()
    const image = await scannedPdf.embedPng(scan)
    scannedPdf.addPage([500, 200]).drawImage(image, { x: 0, y: 0, width: 500, height: 200 })
    const imageOnlyPdf = Buffer.from(await scannedPdf.save())
    for (const [route, action] of [['ocr-text', 'Scan to text'], ['ocr-word', 'Scan to Word'], ['ocr-pdf', 'Searchable PDF (OCR)']]) {
      await page.goto('app://pdf-probe/' + route + '/')
      await page.locator('input[type=file]').setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: imageOnlyPdf })
      await page.getByRole('button', { name: action, exact: true }).click()
      await Promise.race([
        page.getByRole('link', { name: /^Download / }).waitFor({ timeout: 60000 }),
        page.getByRole('alert').waitFor({ timeout: 60000 }).then(async () => { throw new Error(await page.getByRole('alert').innerText()) }),
      ])
      const bytes = new Uint8Array(await page.getByRole('link', { name: /^Download / }).evaluate(async link => [...new Uint8Array(await (await fetch(link.href)).arrayBuffer())]))
      if (route === 'ocr-text') assert.match(new TextDecoder().decode(bytes), /Offline OCR invoice 12345/)
      if (route === 'ocr-word') assert.match(strFromU8(unzipSync(bytes)['word/document.xml']), /Offline OCR invoice 12345/)
      if (route === 'ocr-pdf') assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1)
    }
    assert.deepEqual(external, [])
    await page.goto('app://pdf-probe/writer/')
    await page.getByRole('textbox', { name: 'Document body' }).waitFor()
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  } finally { await app.close() }
})
