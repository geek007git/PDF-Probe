import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { chromium, devices } from 'playwright'
import { PDFDocument } from '@cantoo/pdf-lib'
import { readFile } from 'node:fs/promises'
import { specimen } from '../fixtures.mjs'

const enabled = (process.env.PDF_PROBE_BROWSERS ?? 'chromium,firefox,webkit').split(',').includes('chromium')
const base = 'http://127.0.0.1:4190'
let server
let browser

if (enabled) {
  before(async () => {
    server = (await preview({ preview: { host: '127.0.0.1', port: 4190, strictPort: true } })).httpServer
    browser = await chromium.launch({ channel: process.env.PDF_PROBE_CHANNEL })
  })
  after(async () => {
    await browser?.close()
    if (server) await new Promise(resolve => server.close(resolve))
  })
}

for (const profile of ['iPhone 13', 'Pixel 7']) {
  test(profile + ' viewport, touch picker, download and sharing path in Chromium', { skip: !enabled, timeout: 45_000 }, async () => {
    const { defaultBrowserType: _engine, ...device } = devices[profile]
    const context = await browser.newContext({ ...device, acceptDownloads: true })
    try {
      await context.addInitScript(() => {
        Object.defineProperty(navigator, 'canShare', { value: data => data.files?.length === 1 })
        Object.defineProperty(navigator, 'share', { value: async ({ files }) => {
          window.sharedResult = { name: files[0].name, type: files[0].type, size: files[0].size }
        } })
      })
      const page = await context.newPage()
      await page.goto(base)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
      await page.getByRole('link', { name: 'Install app' }).tap()
      await page.getByRole('heading', { name: 'iPhone and iPad' }).waitFor()
      assert.match(await page.locator('main').innerText(), /Add to Home Screen/)
      assert.match(await page.locator('main').innerText(), /Install and create shortcut/)
      await page.goto(base + '/merge-pdf/')
      const choosing = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: 'Choose files' }).tap()
      await (await choosing).setFiles([
        { name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await specimen(['Mobile A'])) },
        { name: 'b.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await specimen(['Mobile B'])) },
      ])
      await page.getByRole('button', { name: 'Merge PDF', exact: true }).tap()
      const save = page.getByRole('link', { name: 'Download PDF', exact: true })
      await save.waitFor()
      const downloading = page.waitForEvent('download')
      await save.tap()
      const download = await downloading
      const bytes = await readFile(await download.path())
      assert.equal((await PDFDocument.load(bytes)).getPageCount(), 2)
      await page.getByRole('button', { name: 'Share file', exact: true }).tap()
      assert.deepEqual(await page.evaluate(() => window.sharedResult), {
        name: 'merged.pdf', type: 'application/pdf', size: bytes.length,
      })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    } finally { await context.close() }
  })
}
