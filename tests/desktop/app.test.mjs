import test from 'node:test'
import assert from 'node:assert/strict'
import { _electron as electron } from 'playwright'
import { readFile, rm, mkdir } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import { specimen } from '../fixtures.mjs'
import { resolve } from 'node:path'

test('offline desktop opens routes and converts PDF to both Word modes', { timeout: 120000 }, async () => {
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
    for (const mode of ['editable', 'layout']) {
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
      if (mode === 'editable') {
        assert.match(xml, /Hello desktop/)
        assert.match(xml, /Second page/)
      } else {
        assert.ok(parts['word/media/page-1.png'])
        assert.ok(parts['word/media/page-2.png'])
      }
    }
    assert.deepEqual(external, [])
    await page.goto('app://pdf-probe/writer/')
    await page.getByRole('textbox', { name: 'Document body' }).waitFor()
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  } finally { await app.close() }
})
