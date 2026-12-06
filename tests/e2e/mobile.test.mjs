import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { chromium, devices } from 'playwright'
import { PDFDocument } from '@cantoo/pdf-lib'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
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
      await page.getByRole('link', { name: 'Install & updates' }).tap()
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

test('Android bridge saves a valid PDF, chunks large UTF-8 exports, handles cancellation and shares', { skip: !enabled, timeout: 60_000 }, async () => {
  const context = await browser.newContext()
  try {
    await context.addInitScript(() => {
      window.androidBridge = {}
      const files = new Map()
      window.nativeResults = { saved: [], shared: [], chunks: [], cancel: false, printed: false }
      const methods = {
        Filesystem: ['writeFile', 'appendFile', 'deleteFile', 'getUri', 'rmdir'],
        DocumentSave: ['save', 'print'], Share: ['share'],
      }
      window.Capacitor = {
        PluginHeaders: Object.entries(methods).map(([name, names]) => ({ name, methods: names.map(name => ({ name, rtype: 'promise' })) })),
        nativePromise: async (plugin, method, options) => {
          const result = window.nativeResults
          if (plugin === 'Filesystem') {
            if (method === 'rmdir') { files.clear(); return {} }
            if (method === 'writeFile') files.set(options.path, '')
            if (method === 'appendFile') {
              const chunk = atob(options.data)
              result.chunks.push(chunk.length)
              files.set(options.path, files.get(options.path) + chunk)
            }
            if (method === 'getUri') return { uri: 'file:///cache/' + options.path }
            if (method === 'deleteFile') files.delete(options.path)
          }
          if (plugin === 'DocumentSave' && method === 'save') {
            if (result.cancel) throw Object.assign(new Error('Save cancelled'), { code: 'CANCELLED' })
            result.saved.push({ name: options.name, base64: btoa(files.get(options.path)) })
          }
          if (plugin === 'DocumentSave' && method === 'print') result.printed = true
          if (plugin === 'Share') result.shared.push(options.files)
          return {}
        },
      }
    })
    const page = await context.newPage()
    await page.goto(base + '/merge-pdf/')
    await page.locator('input[type=file]').setInputFiles([
      { name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await specimen(['Native A'])) },
      { name: 'b.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await specimen(['Native B'])) },
    ])
    await page.getByRole('button', { name: 'Merge PDF', exact: true }).click()
    await page.getByRole('link', { name: 'Download PDF', exact: true }).click()
    await page.waitForFunction(() => window.nativeResults.saved.length === 1)
    const saved = await page.evaluate(() => window.nativeResults.saved[0])
    assert.equal((await PDFDocument.load(Buffer.from(saved.base64, 'base64'))).getPageCount(), 2)
    await page.getByRole('button', { name: 'Share file', exact: true }).click()
    await page.waitForFunction(() => window.nativeResults.shared.length === 1)
    assert.match((await page.evaluate(() => window.nativeResults.shared[0]))[0], /^file:\/\/\/cache\/exports\//)

    // AAPT expands gzip assets inside APKs. Native OCR must request the plain model.
    const model = gunzipSync(await readFile('dist/ocr-assets/languages/eng.traineddata.gz'))
    let plainModelRequested = false
    await page.route('**/ocr-assets/languages/eng.traineddata', route => {
      plainModelRequested = true
      return route.fulfill({ body: model, contentType: 'application/octet-stream' })
    })
    const image = Buffer.from(await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 1100; canvas.height = 220
      const context = canvas.getContext('2d')
      context.fillStyle = 'white'; context.fillRect(0, 0, 1100, 220)
      context.fillStyle = 'black'; context.font = '48px Arial'
      context.fillText('Android offline invoice 12345', 40, 110)
      return Array.from(new Uint8Array(await (await new Promise(resolve => canvas.toBlob(resolve))).arrayBuffer()))
    }))
    await page.goto(base + '/ocr-text/')
    await page.locator('input[type=file]').setInputFiles({ name: 'scan.png', mimeType: 'image/png', buffer: image })
    await page.getByRole('button', { name: 'Scan to text', exact: true }).click()
    await page.getByRole('link', { name: 'Download TXT', exact: true }).click()
    await page.waitForFunction(() => window.nativeResults.saved.length === 1)
    const recognized = await page.evaluate(() => window.nativeResults.saved[0].base64)
    assert.match(Buffer.from(recognized, 'base64').toString('utf8'), /invoice 12345/)
    assert.ok(plainModelRequested)

    await page.goto(base + '/writer/')
    const text = 'Android UTF-8 café नमस्ते '.repeat(12000).trim()
    await page.getByRole('textbox', { name: 'Document body' }).evaluate((body, text) => {
      body.textContent = text
      body.dispatchEvent(new Event('input', { bubbles: true }))
    }, text)
    await page.getByLabel('Export format').selectOption('txt')
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    await page.waitForFunction(() => window.nativeResults.saved.length === 1)
    const result = await page.evaluate(() => window.nativeResults)
    assert.equal(Buffer.from(result.saved[0].base64, 'base64').toString('utf8').trim(), text)
    assert.ok(result.chunks.length > 1)
    assert.ok(result.chunks.every(size => size <= 196608))
    await page.evaluate(() => { window.nativeResults.cancel = true })
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    await page.getByRole('button', { name: 'Print / PDF', exact: true }).click()
    await page.waitForFunction(() => window.nativeResults.printed)
    assert.equal(await page.evaluate(() => window.nativeResults.saved.length), 1)
    assert.equal(await page.getByRole('alert').count(), 0)
  } finally { await context.close() }
})
