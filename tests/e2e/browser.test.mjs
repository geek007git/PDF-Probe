import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { chromium, firefox, webkit } from 'playwright'
import { PDFDocument, PDFName, PDFString, rgb } from '@cantoo/pdf-lib'
import { unzipSync } from 'fflate'
import { mkdir, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { specimen } from '../fixtures.mjs'

const matrix = { chromium, firefox, webkit }
const selected = (process.env.PDF_PROBE_BROWSERS ?? 'chromium,firefox,webkit').split(',')
const base = 'http://127.0.0.1:4188'
const alpha = await specimen(['Alpha', 'Beta'], { decorated: true })
const bravo = await specimen(['Gamma'])
const files = [
  { name: 'alpha.pdf', mimeType: 'application/pdf', buffer: Buffer.from(alpha) },
  { name: 'bravo.pdf', mimeType: 'application/pdf', buffer: Buffer.from(bravo) },
]
let server

before(async () => {
  server = (await preview({ preview: { host: '127.0.0.1', port: 4188, strictPort: true } })).httpServer
  await mkdir('.test-output', { recursive: true })
})
after(async () => { if (server) await new Promise(resolve => server.close(resolve)) })

async function choose(page, payload) {
  await page.locator('input[type=file]').setInputFiles(payload)
}
async function download(page, action) {
  await page.getByRole('button', { name: action, exact: true }).click()
  const ready = page.getByRole('link', { name: /^Download / })
  const outcome = await Promise.race([
    ready.waitFor({ timeout: 20_000 }).then(() => ''),
    page.getByRole('alert').waitFor({ timeout: 20_000 }).then(() => page.getByRole('alert').innerText()),
  ])
  assert.equal(outcome, '')
  const event = page.waitForEvent('download')
  await ready.click()
  return event
}

for (const name of selected) {
  test(name + ' catalogue, merge, preview, conversion, cancellation and offline', { timeout: 100_000 }, async () => {
    const browser = await matrix[name].launch({ channel: name === 'chromium' ? process.env.PDF_PROBE_CHANNEL : undefined })
    try {
      console.log(`${name} ${browser.version()}`)
      const context = await browser.newContext({ acceptDownloads: true })
      const networkWrites = []
      context.on('request', request => {
        if (!/^https?:/.test(request.url())) return
        if (!['GET', 'HEAD'].includes(request.method()) || new URL(request.url()).origin !== base) {
          networkWrites.push(new URL(request.url()).origin)
        }
      })
      const page = await context.newPage()
      await page.goto(base)
      // The static page has a placeholder heading until the app starts.
      await page.getByRole('heading', { level: 1, name: /Every PDF tool/ }).waitFor()
      const workerCanvas = await page.evaluate(() => new Promise((resolve, reject) => {
        const url = URL.createObjectURL(new Blob(['postMessage(typeof OffscreenCanvas === "function")']))
        const worker = new Worker(url)
        const cleanup = () => { worker.terminate(); URL.revokeObjectURL(url) }
        worker.onmessage = event => { cleanup(); resolve(event.data === true) }
        worker.onerror = event => { cleanup(); reject(new Error(event.message)) }
      }))
      await page.getByRole('searchbox').fill('merge')
      await page.getByRole('link', { name: /Merge PDF.*Combine/ }).click()
      await choose(page, files)
      await page.getByRole('button', { name: 'Move file 2 up' }).click()
      const merged = await download(page, 'Merge PDF')
      await merged.saveAs(`.test-output/${name}-merged.pdf`)
      const pdf = await PDFDocument.load(await readFile(await merged.path()))
      assert.deepEqual(pdf.getPages().map(p => p.getWidth()), [360, 360, 400])
      assert.equal(pdf.getPage(2).getRotation().angle, 90)
      await page.getByRole('button', { name: 'Start over' }).click()
      await choose(page, [
        { name: 'bad.pdf', mimeType: 'application/pdf', buffer: Buffer.from('invalid') },
        files[1],
      ])
      await page.getByRole('button', { name: 'Merge PDF', exact: true }).click()
      assert.match(await page.getByRole('alert').innerText(), /valid PDF/)
      await page.goto(base + '/viewer/')
      await choose(page, files[0])
      await page.getByLabel('Preview of page 1').waitFor()
      await page.waitForFunction(() => {
        const canvas = document.querySelector('canvas')
        if (!canvas) return false
        return canvas.getContext('2d').getImageData(100, 400, 1, 1).data[3] > 0
      })
      await page.getByRole('button', { name: 'Next page' }).click()
      await page.getByLabel('Preview of page 2').waitFor()
      await page.getByRole('button', { name: 'Open in Editor' }).click()
      await page.getByRole('heading', { name: 'PDF Editor', exact: true }).waitFor()
      await page.getByLabel('Preview of page 1').waitFor()
      await page.goto(base + '/organise-pdf/')
      await choose(page, files[0])
      await page.getByRole('button', { name: 'Move item 2 earlier' }).click()
      assert.equal(await page.getByLabel('Page order').inputValue(), '2, 1')
      const reordered = await download(page, 'Organise PDF')
      const arranged = await PDFDocument.load(await readFile(await reordered.path()))
      assert.equal(arranged.getPage(0).getRotation().angle, 90)

      await page.goto(base + '/edit-pdf/')
      await choose(page, files[0])
      await page.getByRole('button', { name: 'Add text', exact: true }).click()
      await page.getByLabel('Preview of page 1').click({ position: { x: 85, y: 75 } })
      await page.getByLabel('Text', { exact: true }).fill('Editor test')
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      assert.equal(await page.getByRole('button', { name: 'Save', exact: true }).isDisabled(), true)
      await page.getByRole('button', { name: 'Redo', exact: true }).click()
      await page.getByRole('button', { name: 'Highlight', exact: true }).click()
      await page.getByLabel('Preview of page 2').click({ position: { x: 60, y: 60 } })
      const edited = await download(page, 'Save')
      if (name === 'chromium') await edited.saveAs('.test-output/editor-marks.pdf')
      assert.equal((await PDFDocument.load(await readFile(await edited.path()))).getPageCount(), 2)

      await page.goto(base + '/pdf-to-txt/')
      await choose(page, files[0])
      const extracted = await download(page, 'PDF to TXT')
      assert.match(await readFile(await extracted.path(), 'utf8'), /Alpha[\s\S]+Beta/)
      await page.goto(base + '/compare-pdf/')
      await choose(page, files)
      const comparison = await download(page, 'Compare PDF')
      const written = await readFile(await comparison.path(), 'utf8')
      assert.ok(written.includes(createHash('sha256').update(alpha).digest('hex')))
      assert.ok(written.includes(createHash('sha256').update(bravo).digest('hex')))
      assert.match(written, /Page 1  Selectable text differs/)
      assert.match(written, /Page 2  Present only in original PDF/)
      assert.doesNotMatch(written, /Alpha|Beta|Gamma|alpha\.pdf/)
      await page.getByRole('button', { name: 'Start over' }).click()
      const changed = await PDFDocument.load(alpha)
      changed.getPage(0).drawRectangle({ x: 180, y: 100, width: 12, height: 20, color: rgb(0, 0, 0) })
      await choose(page, [files[0], { ...files[1], buffer: Buffer.from(await changed.save()) }])
      await page.getByRole('checkbox', { name: 'Compare rendered page appearance' }).check()
      // Visual comparison needs canvas in workers; where the browser lacks it, the user is told so plainly.
      if (workerCanvas) {
        const viewDiff = await download(page, 'Compare PDF')
        const viewReport = await readFile(await viewDiff.path(), 'utf8')
        assert.match(viewReport, /0 changed, 0 extra revised, 0 extra original, 2 matching/)
        assert.match(viewReport, /Page 1  240 of 172800 sampled pixels differ at 72.0 DPI/)
        assert.match(viewReport, /Page 2  Rendered pixels match at 72.0 DPI/)
      } else {
        await page.getByRole('button', { name: 'Compare PDF', exact: true }).click()
        assert.match(await page.getByRole('alert').innerText(), /Visual comparison requires a browser with worker canvas support/)
      }
      await page.goto(base + '/extract-metadata/')
      const metadataFixture = await PDFDocument.load(alpha)
      metadataFixture.setTitle('Synthetic PDF Probe title')
      metadataFixture.setAuthor('Fixture author')
      await choose(page, { name: 'metadata.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await metadataFixture.save()) })
      const metadata = await download(page, 'Extract metadata')
      const metadataReport = JSON.parse(await readFile(await metadata.path(), 'utf8'))
      assert.equal(metadataReport.pages, 2)
      assert.equal(metadataReport.documentInfo.Title, 'Synthetic PDF Probe title')
      assert.equal(metadataReport.documentInfo.Author, 'Fixture author')
      assert.equal(metadataReport.indicators.javascriptActionsDetected, false)
      assert.equal(metadataReport.indicators.optionalContentLayers, 0)
      await page.goto(base + '/extract-hyperlinks/')
      const linked = await PDFDocument.load(alpha)
      const annotation = linked.context.obj({
        Type: 'Annot', Subtype: 'Link', Rect: [40, 200, 140, 260],
        A: { S: 'URI', URI: PDFString.of('https://example.invalid/fixture') },
      })
      linked.getPage(1).node.set(PDFName.of('Annots'), linked.context.obj([linked.context.register(annotation)]))
      await choose(page, { ...files[0], buffer: Buffer.from(await linked.save()) })
      const extractedLinks = await download(page, 'Extract hyperlinks')
      assert.match(await readFile(await extractedLinks.path(), 'utf8'), /Page 2  "https:\/\/example\.invalid\/fixture"/)
      await page.goto(base + '/insert-pdf-pages/')
      await choose(page, files)
      await page.getByLabel('Insert after page').fill('1')
      const inserted = await download(page, 'Insert PDF pages')
      const insertedPdf = await PDFDocument.load(await readFile(await inserted.path()))
      assert.deepEqual(insertedPdf.getPages().map(page => page.getRotation().angle), [0, 0, 90])
      for (const format of ['png', 'jpg']) {
        await page.goto(base + '/pdf-to-' + format + '/')
        await choose(page, files[0])
        if (!workerCanvas) {
          // Windows WebKit has no worker canvas. Verify the supported error path,
          // then still exercise image-to-PDF using a real main-thread canvas image.
          await page.getByRole('button', { name: 'PDF to ' + format.toUpperCase(), exact: true }).click()
          assert.match(await page.getByRole('alert').innerText(), /This browser cannot export page images/)
          const base64 = await page.evaluate(format => {
            const canvas = document.createElement('canvas')
            canvas.width = 540; canvas.height = 720
            const context = canvas.getContext('2d')
            context.fillStyle = 'white'; context.fillRect(0, 0, 540, 720)
            context.fillStyle = 'red'; context.fillRect(100, 350, 80, 60)
            return canvas.toDataURL(format === 'png' ? 'image/png' : 'image/jpeg').split(',')[1]
          }, format)
          await page.goto(base + '/' + format + '-to-pdf/')
          await choose(page, { name: 'page.' + format, mimeType: format === 'png' ? 'image/png' : 'image/jpeg', buffer: Buffer.from(base64, 'base64') })
          const converted = await download(page, format.toUpperCase() + ' to PDF')
          const convertedPdf = await PDFDocument.load(await readFile(await converted.path()))
          assert.equal(convertedPdf.getPageCount(), 1)
          assert.deepEqual(convertedPdf.getPage(0).getSize(), { width: 540, height: 720 })
          continue
        }
        const imageZip = await download(page, 'PDF to ' + format.toUpperCase())
        const images = unzipSync(await readFile(await imageZip.path()))
        assert.deepEqual(Object.keys(images), ['page-1.' + format, 'page-2.' + format])
        const image = images['page-1.' + format]
        assert.equal(image[0], format === 'png' ? 137 : 255)
        const [width, height, red, green, blue] = await page.evaluate(async ({ bytes, type }) => {
          const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type }))
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
          const context = canvas.getContext('2d')
          context.drawImage(bitmap, 0, 0)
          return [bitmap.width, bitmap.height, ...context.getImageData(120, 370, 1, 1).data.slice(0, 3)]
        }, { bytes: Array.from(image), type: format === 'png' ? 'image/png' : 'image/jpeg' })
        assert.deepEqual([width, height], [540, 720])
        assert.ok(red > 190 && green < 80 && blue < 95, 'Rendered PDF rectangle has the expected colour')
        await page.goto(base + '/' + format + '-to-pdf/')
        await choose(page, { name: 'page.' + format, mimeType: format === 'png' ? 'image/png' : 'image/jpeg', buffer: Buffer.from(image) })
        const roundtrip = await download(page, format.toUpperCase() + ' to PDF')
        assert.equal((await PDFDocument.load(await readFile(await roundtrip.path()))).getPageCount(), 1)
      }

      const isolated = await browser.newContext({ serviceWorkers: 'block' })
      const cancellable = await isolated.newPage()
      await cancellable.route('**/assets/job.worker-*.js', () => {})
      await cancellable.goto(base + '/merge-pdf/')
      await choose(cancellable, files)
      await cancellable.getByRole('button', { name: 'Merge PDF', exact: true }).click()
      await cancellable.getByRole('button', { name: 'Cancel' }).click()
      assert.match(await cancellable.getByRole('alert').innerText(), /cancelled/i)
      await isolated.close()
      await page.goto(base + '/merge-pdf/')
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
      await page.waitForFunction(() => !!navigator.serviceWorker.controller)
      await choose(page, files)
      await download(page, 'Merge PDF')
      await context.setOffline(true)
      await page.reload()
      await page.getByText('Offline', { exact: true }).waitFor()
      await choose(page, files)
      await download(page, 'Merge PDF')
      assert.deepEqual(networkWrites, [])

      const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
      await mobile.goto(base)
      const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth)
      assert.equal(overflow, false)
      await mobile.screenshot({ path: `.test-output/${name}-mobile.png`, fullPage: true })
      if (name === 'chromium') {
        await mobile.setViewportSize({ width: 1440, height: 960 })
        await mobile.screenshot({ path: '.test-output/desktop.png' })
      }
    } finally { await browser.close() }
  })
}
