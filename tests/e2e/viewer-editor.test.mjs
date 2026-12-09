import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { chromium } from 'playwright'
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib'
import { fontEditingPdf, subsetFontPdf } from '../fixtures.mjs'

const base = 'http://127.0.0.1:4193'
const launch = process.env.PDF_PROBE_CHANNEL ? { channel: process.env.PDF_PROBE_CHANNEL } : {}
let server
let bytes

before(async () => {
  server = (await preview({ preview: { host: '127.0.0.1', port: 4193, strictPort: true } })).httpServer
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.TimesRoman)
  for (let n = 1; n <= 4; n++) {
    const page = pdf.addPage([595, 842])
    page.drawText(`Section ${n}`, { x: 56, y: 770, size: 22, font, color: rgb(0.1, 0.15, 0.35) })
    for (let line = 0; line < 30; line++) page.drawText(`Line ${line + 1} of section ${n}: payment reference 4471.`, { x: 56, y: 730 - line * 20, size: 11, font })
  }
  bytes = Buffer.from(await pdf.save())
})
after(async () => { if (server) await new Promise(resolve => server.close(resolve)) })

async function phone(options = {}) {
  const browser = await chromium.launch(launch)
  const context = await browser.newContext({ viewport: { width: 393, height: 873 }, deviceScaleFactor: 2.75, isMobile: true, hasTouch: true, ...options })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(String(error)))
  const cdp = await context.newCDPSession(page)
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
  return { browser, page, errors, touch }
}

async function open(page, route) {
  await page.goto(base + route)
  await page.locator('input[type=file]').setInputFiles({ name: 'sections.pdf', mimeType: 'application/pdf', buffer: bytes })
  await page.waitForFunction(() => document.querySelector('.pdf-canvas'))
}

test('viewer renders at screen density, pinch and double-tap zoom, search, full screen and Back', async () => {
  const { browser, page, errors, touch } = await phone()
  try {
    await open(page, '/viewer/')
    const density = await page.evaluate(() => {
      const canvas = document.querySelector('.pdf-canvas')
      return canvas.width / canvas.getBoundingClientRect().width
    })
    assert.ok(Math.abs(density - 2.75) < 0.05, `page canvas density ${density}`)
    await page.locator('.textLayer span').first().waitFor()
    const zoom = () => page.locator('.viewer-zoom').innerText().then(text => parseInt(text))
    const start = await zoom()

    // Two-finger pinch outwards.
    await touch('touchStart', [[150, 400], [240, 400]])
    for (let step = 1; step <= 8; step++) await touch('touchMove', [[150 - step * 10, 400], [240 + step * 10, 400]])
    await touch('touchEnd', [])
    await page.waitForFunction(value => parseInt(document.querySelector('.viewer-zoom').textContent) > value * 1.5, start)
    const pinched = await zoom()
    assert.equal(await page.locator('.pdf-inner').evaluate(element => element.style.transform), '')

    // Double tap toggles back to fit width.
    await page.waitForTimeout(400)
    await touch('touchStart', [[200, 450]]); await touch('touchEnd', [])
    await page.waitForTimeout(80)
    await touch('touchStart', [[200, 450]]); await touch('touchEnd', [])
    await page.waitForFunction(value => parseInt(document.querySelector('.viewer-zoom').textContent) < value, pinched)

    // A sharper tile covers the visible area when zoomed beyond the page canvas limit.
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Zoom in' }).tap()
    await page.locator('.pdf-detail').first().waitFor({ timeout: 5000 })
    await page.getByRole('button', { name: /Fit to width/ }).tap()

    await page.getByRole('button', { name: 'Search in document' }).tap()
    await page.getByLabel('Find in document').fill('reference 4471')
    await page.getByText('1 of 120').waitFor()
    assert.ok(await page.locator('mark.pdf-hit-current').count() >= 1)
    await page.getByRole('button', { name: 'Close search' }).tap()

    await page.getByRole('button', { name: 'Full screen' }).tap()
    const frame = await page.locator('.viewer-frame').boundingBox()
    assert.deepEqual([frame.width, frame.height], [393, 873])
    assert.equal(await page.locator('.mobile-nav').isVisible(), false)
    await page.goBack()
    await page.waitForFunction(() => !document.querySelector('.viewer-fullscreen'))
    assert.equal(new URL(page.url()).pathname, '/viewer/')
    assert.ok(await page.locator('.viewer-frame').isVisible())
    // An open document fills the screen; the app's navigation returns once it is closed.
    assert.equal(await page.locator('.mobile-nav').isVisible(), false)
    await page.getByRole('button', { name: 'Close document' }).tap()
    await page.getByRole('button', { name: /Choose files/ }).waitFor()
    assert.ok(await page.locator('.mobile-nav').isVisible())
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})

test('tool preview survives rapid page, zoom and viewport changes', async () => {
  const { browser, page, errors } = await phone()
  try {
    await page.goto(base + '/rotate-pdf/')
    await page.locator('input[type=file]').setInputFiles({ name: 'sections.pdf', mimeType: 'application/pdf', buffer: bytes })
    await page.getByRole('button', { name: 'Preview first PDF' }).click()
    await page.locator('.page-stage canvas').waitFor()
    for (let n = 0; n < 3; n++) await page.getByRole('button', { name: 'Next page', exact: true }).evaluate(button => button.click())
    for (let n = 0; n < 2; n++) await page.getByRole('button', { name: 'Zoom in', exact: true }).evaluate(button => button.click())
    await page.setViewportSize({ width: 800, height: 360 })
    await page.setViewportSize({ width: 360, height: 800 })
    await page.getByRole('img', { name: 'Preview of page 4', exact: true }).locator('canvas').waitFor()
    await page.waitForFunction(() => {
      const canvas = document.querySelector('.page-stage canvas')
      return canvas?.width > 0 && canvas.getBoundingClientRect().width > 350
    })
    assert.equal(await page.getByText('This page could not be rendered.').count(), 0)
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})

test('failed page renders stop retrying and leave navigation responsive', async () => {
  const { browser, page, errors } = await phone()
  try {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext
      window.failedDraws = 0
      HTMLCanvasElement.prototype.getContext = function (...args) {
        if (this.classList.contains('pdf-canvas')) {
          window.failedDraws++
          throw new Error('Simulated canvas allocation failure')
        }
        return original.apply(this, args)
      }
    })
    await page.goto(base + '/viewer/')
    await page.locator('input[type=file]').setInputFiles({ name: 'sections.pdf', mimeType: 'application/pdf', buffer: bytes })
    await page.locator('.pdf-failed').first().waitFor()
    await page.waitForTimeout(500)
    const attempts = await page.evaluate(() => window.failedDraws)
    assert.ok(attempts > 0 && attempts <= 4, `${attempts} failed draws`)
    await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => window.failedDraws), attempts)
    await page.getByRole('button', { name: 'Close document' }).tap()
    await page.getByRole('button', { name: /Choose files/ }).waitFor()
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})

test('cancelled touches do not toggle viewer controls or leave a pinch transform', async () => {
  const { browser, page, errors, touch } = await phone()
  try {
    await open(page, '/viewer/')
    await page.getByRole('button', { name: 'Full screen' }).tap()
    await touch('touchStart', [[150, 400]])
    await touch('touchCancel', [])
    await page.waitForTimeout(400)
    assert.ok(await page.getByRole('button', { name: 'Exit full screen' }).isVisible())
    await touch('touchStart', [[150, 400], [240, 400]])
    await touch('touchMove', [[120, 400], [270, 400]])
    await touch('touchCancel', [])
    await page.waitForFunction(() => document.querySelector('.pdf-inner').style.transform === '')
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})

test('editor draws with one finger, ignores two-finger gestures, edits text and saves a valid PDF', async () => {
  const { browser, page, errors, touch } = await phone()
  try {
    await open(page, '/edit-pdf/')
    assert.equal(await page.locator('.mobile-nav').isVisible(), false)
    const box = await page.locator('.ed-overlay').first().boundingBox()
    const paths = () => page.locator('.ed-svg path').count()

    await page.getByRole('button', { name: 'Edit text', exact: true }).tap()
    const section = 1 - 770 / 842
    await page.mouse.click(box.x + box.width * 0.12, box.y + box.height * (section - 0.008))
    const field = page.getByLabel('Text', { exact: true })
    assert.equal(await field.inputValue(), 'Section 1')
    assert.equal(Number(await page.getByLabel('Font size', { exact: true }).inputValue()), 22)
    await page.getByText('Original font: Times-Roman', { exact: true }).waitFor()
    assert.match(await field.evaluate(element => getComputedStyle(element).fontFamily), /_editor/)
    // All of these glyphs exist in the source font; changing their order keeps it.
    await field.fill('Section 2')
    await page.getByText('Original font: Times-Roman', { exact: true }).waitFor()
    await field.fill('Section 1 (revised)')
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('.ed-svg rect').count(), 1)

    await page.getByRole('button', { name: 'Draw', exact: true }).tap()
    await touch('touchStart', [[box.x + 60, box.y + 300]])
    for (let i = 1; i <= 12; i++) await touch('touchMove', [[box.x + 60 + i * 12, box.y + 300 + (i % 2) * 14]])
    await touch('touchEnd', [])
    assert.equal(await paths(), 1)

    // Pinching while the pen is active zooms the page and must not leave a stroke behind.
    await touch('touchStart', [[box.x + 100, box.y + 200], [box.x + 200, box.y + 200]])
    for (let step = 1; step <= 5; step++) await touch('touchMove', [[box.x + 100 - step * 8, box.y + 200], [box.x + 200 + step * 8, box.y + 200]])
    await touch('touchEnd', [])
    assert.equal(await paths(), 1)
    assert.ok((await page.locator('.ed-overlay').first().boundingBox()).width > box.width * 1.2)

    // Undo removes the most recent action (the stroke) and keeps the text edit.
    await page.getByRole('button', { name: 'Undo', exact: true }).tap()
    assert.equal(await paths(), 0)
    assert.equal(await page.locator('.ed-svg rect').count(), 1)
    await page.getByRole('button', { name: 'Redo', exact: true }).tap()
    assert.equal(await paths(), 1)

    await page.getByRole('button', { name: 'Save', exact: true }).tap()
    const link = page.getByRole('link', { name: /Download PDF/ })
    await link.waitFor({ timeout: 20_000 })
    const [download] = await Promise.all([page.waitForEvent('download'), link.tap()])
    const saved = await PDFDocument.load(await (await import('node:fs/promises')).readFile(await download.path()))
    assert.equal(saved.getPageCount(), 4)

    // Back leaves the workspace once the edits are saved.
    await page.getByRole('button', { name: 'Keep editing' }).tap()
    await page.goBack()
    await page.getByRole('heading', { name: 'PDF Editor', exact: true }).waitFor()
    assert.ok(await page.locator('.mobile-nav').isVisible())
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})

test('embedded font, fractional size and original ink survive typing and saving', async () => {
  const { browser, page, errors } = await phone()
  try {
    await page.goto(base + '/edit-pdf/')
    await page.locator('input[type=file]').setInputFiles({ name: 'font.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await fontEditingPdf()) })
    await page.locator('.pdf-canvas').first().waitFor()
    await page.getByRole('button', { name: 'Edit text', exact: true }).tap()
    const box = await page.locator('.ed-overlay').first().boundingBox()
    await page.mouse.click(box.x + box.width * 0.16, box.y + box.height * 0.19)
    const field = page.getByLabel('Text', { exact: true })
    assert.equal(await field.inputValue(), 'ABCD abcd 1234')
    assert.equal(Number(await page.getByLabel('Font size', { exact: true }).inputValue()), 13.25)
    assert.equal(await field.evaluate(element => getComputedStyle(element).color), 'rgb(51, 102, 153)')
    await field.fill('Z')
    await page.getByText('Original font: ProbeSans-BoldItalic', { exact: true }).waitFor()
    assert.match(await field.evaluate(element => getComputedStyle(element).fontFamily), /_editor/)
    assert.equal(Number(await page.getByLabel('Font size', { exact: true }).inputValue()), 13.25)
    await field.fill('🙂')
    await page.getByText('The original font or some characters are unavailable. A substitute font is shown and will be saved.', { exact: true }).waitFor()
    await field.fill('ZDCBA dcba 4321')
    await page.getByText('Original font: ProbeSans-BoldItalic', { exact: true }).waitFor()
    assert.match(await field.evaluate(element => getComputedStyle(element).fontFamily), /_editor/)
    await page.keyboard.press('Escape')
    const text = page.locator('.ed-svg text').first()
    assert.match(await text.getAttribute('font-family'), /_editor/)
    assert.equal(await text.getAttribute('font-size'), '13.25')
    assert.equal(await text.getAttribute('fill'), '#336699')
    assert.ok(Math.abs(Number(/scale\(([^ ]+)/.exec(await text.getAttribute('transform'))[1]) - 0.8) < 1e-10)
    await page.getByRole('button', { name: 'Save', exact: true }).tap()
    const link = page.getByRole('link', { name: /Download PDF/ })
    await link.waitFor({ timeout: 20_000 })
    const [download] = await Promise.all([page.waitForEvent('download'), link.tap()])
    const savedBytes = await (await import('node:fs/promises')).readFile(await download.path())
    const saved = await PDFDocument.load(savedBytes)
    assert.match(saved.getPage(0).node.Resources().toString(), /OriginalFont/)
    // Reopening must expose normal, selectable Unicode through the original encoding.
    await page.goto(base + '/viewer/')
    await page.locator('input[type=file]').setInputFiles({ name: 'saved.pdf', mimeType: 'application/pdf', buffer: savedBytes })
    await page.getByText('ZDCBA dcba 4321', { exact: true }).waitFor()
    const pixels = async () => {
      const canvas = page.locator('.pdf-canvas').first()
      await canvas.screenshot() // Wait for the visible rendered page.
      return canvas.evaluate(canvas => {
        const x = Math.floor(canvas.width * 0.08), y = Math.floor(canvas.height * 0.15)
        return [...canvas.getContext('2d').getImageData(x, y, Math.floor(canvas.width * 0.5), Math.floor(canvas.height * 0.1)).data]
      })
    }
    const actualPixels = await pixels()
    await page.getByRole('button', { name: 'Close document' }).tap()
    await page.locator('input[type=file]').setInputFiles({ name: 'expected.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await fontEditingPdf('ZDCBA dcba 4321')) })
    await page.getByText('ZDCBA dcba 4321', { exact: true }).waitFor()
    const expectedPixels = await pixels()
    assert.equal(actualPixels.length, expectedPixels.length)
    let different = 0
    for (let i = 0; i < actualPixels.length; i += 4) {
      if ([0, 1, 2].some(channel => Math.abs(actualPixels[i + channel] - expectedPixels[i + channel]) > 32)) different++
    }
    assert.ok(different / (actualPixels.length / 4) < 0.01, `Original-font render differs in ${different} pixels`)
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})

test('editor finds a full font for subset text, preserves size, and saves new selectable characters', async () => {
  const { browser, page, errors } = await phone()
  const external = []
  page.on('request', request => { if (!request.url().startsWith(base) && /^https?:/.test(request.url())) external.push(request.url()) })
  try {
    await page.goto(base + '/edit-pdf/')
    await page.locator('input[type=file]').setInputFiles({ name: 'subset.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await subsetFontPdf()) })
    await page.locator('.pdf-canvas').first().waitFor()
    await page.getByRole('button', { name: 'Edit text', exact: true }).tap()
    const box = await page.locator('.ed-overlay').first().boundingBox()
    await page.mouse.click(box.x + box.width * .13, box.y + box.height * .19)
    const field = page.getByLabel('Text', { exact: true })
    await field.fill('Zebra Żółć')
    await page.getByText('Matched font: Roboto', { exact: true }).waitFor()
    assert.match(await field.evaluate(element => getComputedStyle(element).fontFamily), /library_roboto_400/)
    assert.equal(Number(await page.getByLabel('Font size', { exact: true }).inputValue()), 13.25)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Select', exact: true }).tap()
    await page.mouse.click(box.x + box.width * .13, box.y + box.height * .19)
    await page.getByRole('button', { name: 'Bold', exact: true }).tap()
    await page.waitForFunction(() => document.querySelector('.ed-svg text')?.getAttribute('font-family').includes('library_roboto_700'))
    await page.getByRole('button', { name: 'Save', exact: true }).tap()
    const link = page.getByRole('link', { name: /Download PDF/ })
    await link.waitFor({ timeout: 20000 })
    const [download] = await Promise.all([page.waitForEvent('download'), link.tap()])
    const saved = await (await import('node:fs/promises')).readFile(await download.path())
    await page.goto(base + '/viewer/')
    await page.locator('input[type=file]').setInputFiles({ name: 'saved.pdf', mimeType: 'application/pdf', buffer: saved })
    await page.getByText('Zebra Żółć', { exact: true }).waitFor()
    assert.deepEqual(external, [])
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})

test('font picker searches the full catalogue, selects a real style, and imports font files', async () => {
  const { browser, page, errors } = await phone()
  try {
    await open(page, '/edit-pdf/')
    await page.getByRole('button', { name: 'Add text', exact: true }).tap()
    await page.getByRole('button', { name: 'More fonts', exact: true }).tap()
    const dialog = page.getByRole('dialog', { name: 'Font library' })
    await dialog.getByLabel('Search font families').fill('Montserrat')
    await dialog.getByRole('option', { name: /^Montserrat 18 styles/ }).click()
    const variant = dialog.getByLabel('Font variant')
    const index = await variant.locator('option').evaluateAll(options => options.find(option => option.textContent === '700 Italic').value)
    await variant.selectOption(index)
    await page.screenshot({ path: '.test-output/font-picker.png' })
    await dialog.getByRole('button', { name: 'Use font', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    const box = await page.locator('.ed-overlay').first().boundingBox()
    await page.mouse.click(box.x + box.width * .2, box.y + box.height * .25)
    const field = page.getByLabel('Text', { exact: true })
    await field.fill('New font text')
    assert.match(await field.evaluate(element => getComputedStyle(element).fontFamily), /library_montserrat_700i/)
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'More fonts', exact: true }).tap()
    await page.locator('.ed-font-picker input[type=file]').setInputFiles('public/fonts/lato-400.ttf')
    await dialog.waitFor({ state: 'hidden' })
    assert.match(await page.locator('.ed-svg text').getAttribute('font-family'), /library_/)
    await page.getByText('Matched font: Lato Regular', { exact: true }).waitFor()
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})

test('downloaded font files are cached and reused without sending document text', async () => {
  const { browser, page, errors } = await phone({ serviceWorkers: 'block' })
  let requests = 0
  const url = 'https://fonts.gstatic.com/s/test/probe.ttf'
  const fontBytes = await (await import('node:fs/promises')).readFile('public/fonts/roboto-400.ttf')
  const catalogue = JSON.parse(await (await import('node:fs/promises')).readFile('public/fonts/catalog.json', 'utf8'))
  const roboto = catalogue.families.find(font => font.id === 'roboto')
  for (const variant of roboto.variants) { delete variant.local; variant.url = url }
  await page.route(base + '/fonts/catalog.json', route => route.fulfill({ json: catalogue }))
  await page.route(url, route => { requests++; return route.fulfill({ body: fontBytes, headers: { 'access-control-allow-origin': '*' }, contentType: 'font/ttf' }) })
  try {
    for (let pass = 0; pass < 2; pass++) {
      await page.goto(base + '/edit-pdf/')
      await page.locator('input[type=file]').setInputFiles({ name: 'subset.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await subsetFontPdf()) })
      await page.locator('.pdf-canvas').first().waitFor()
      await page.getByRole('button', { name: 'Edit text', exact: true }).tap()
      const box = await page.locator('.ed-overlay').first().boundingBox()
      await page.mouse.click(box.x + box.width * .13, box.y + box.height * .19)
      await page.getByLabel('Text', { exact: true }).fill('Private text Z')
      await page.getByText('Matched font: Roboto', { exact: true }).waitFor()
    }
    assert.equal(requests, 1)
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})

test('long documents keep only nearby pages in memory and stay still while page sizes load', async () => {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (let n = 1; n <= 300; n++) {
    // Every tenth page is landscape, so sizes measured in the background change the layout.
    const page = pdf.addPage(n % 10 === 0 ? [842, 595] : [595, 842])
    page.drawText(`Page ${n}`, { x: 56, y: page.getHeight() - 80, size: 28, font })
  }
  const long = Buffer.from(await pdf.save())
  const { browser, page, errors } = await phone()
  try {
    await page.goto(base + '/viewer/')
    await page.locator('input[type=file]').setInputFiles({ name: 'long.pdf', mimeType: 'application/pdf', buffer: long })
    await page.waitForFunction(() => document.querySelector('.pdf-canvas'))
    // Scroll a little, then wait for the background size pass to finish: the visible page must not jump.
    await page.locator('.pdf-scroller').evaluate(element => { element.scrollTop = 2000 })
    await page.waitForTimeout(300)
    const before = await page.evaluate(() => document.querySelector('[data-page="4"]')?.getBoundingClientRect().top)
    await page.waitForTimeout(2500)
    const after = await page.evaluate(() => document.querySelector('[data-page="4"]')?.getBoundingClientRect().top)
    assert.ok(before !== undefined && Math.abs(after - before) < 2, `page moved from ${before} to ${after}`)

    const counts = () => page.evaluate(() => ({ pages: document.querySelectorAll('.pdf-page').length, canvases: document.querySelectorAll('.pdf-canvas').length }))
    let { pages, canvases } = await counts()
    assert.ok(pages <= 14, `${pages} page elements mounted`)
    assert.ok(canvases <= 8, `${canvases} canvases alive`)

    await page.getByLabel('Page number').fill('250')
    await page.getByLabel('Page number').press('Enter')
    await page.locator('[data-page="250"] .pdf-canvas').waitFor({ timeout: 10_000 })
    ;({ pages, canvases } = await counts())
    assert.ok(pages <= 14 && canvases <= 8, `${pages} pages, ${canvases} canvases after jumping`)
    assert.equal(await page.locator('[data-page="4"]').count(), 0)
    assert.equal(await page.getByLabel('Page number').inputValue(), '250')

    // Coming back draws the page again.
    await page.getByLabel('Page number').fill('4')
    await page.getByLabel('Page number').press('Enter')
    await page.locator('[data-page="4"] .pdf-canvas').waitFor({ timeout: 10_000 })
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})

test('editor fills form fields, organises pages and zooms the PDF without scaling the interface', async () => {
  const form = await PDFDocument.create()
  const font = await form.embedFont(StandardFonts.Helvetica)
  const fields = form.getForm()
  for (let n = 1; n <= 3; n++) form.addPage([595, 842]).drawText(`Form page ${n}`, { x: 50, y: 780, size: 20, font })
  const first = form.getPage(0)
  fields.createTextField('name').addToPage(first, { x: 140, y: 728, width: 260, height: 22 })
  fields.createCheckBox('agree').addToPage(first, { x: 50, y: 696, width: 14, height: 14 })
  const city = fields.createDropdown('city'); city.addOptions(['Delhi', 'Chennai']); city.addToPage(first, { x: 140, y: 655, width: 160, height: 22 })
  const source = Buffer.from(await form.save())

  const browser = await chromium.launch(launch)
  try {
    const page = await (await browser.newContext({ viewport: { width: 1366, height: 820 }, acceptDownloads: true })).newPage()
    const errors = []
    page.on('pageerror', error => errors.push(String(error)))
    await page.goto(base + '/edit-pdf/')
    await page.locator('input[type=file]').setInputFiles({ name: 'form.pdf', mimeType: 'application/pdf', buffer: source })
    await page.locator('.ed-field').first().waitFor()

    // Ctrl + plus and Ctrl + wheel over the toolbar zoom the pages, never the interface.
    const zoom = () => page.locator('.ed-zoom').innerText()
    const before = await zoom()
    await page.mouse.move(600, 30)
    await page.keyboard.press('Control+Equal')
    await page.waitForFunction(previous => document.querySelector('.ed-zoom')?.textContent !== previous, before)
    await page.keyboard.down('Control'); await page.mouse.wheel(0, 300); await page.keyboard.up('Control')
    assert.deepEqual(await page.evaluate(() => [devicePixelRatio, visualViewport.scale]), [1, 1])
    assert.notEqual(await zoom(), '')

    await page.getByLabel('name', { exact: true }).fill('Priya Sharma')
    await page.getByLabel('agree').check()
    await page.getByLabel('city').selectOption('Chennai')
    await page.locator('.pdf-thumb').nth(1).click()
    await page.getByRole('button', { name: 'Rotate right' }).click()
    await page.getByRole('button', { name: 'Insert blank page after' }).click()
    await page.locator('.pdf-thumb').nth(3).click()
    await page.getByRole('button', { name: 'Delete page' }).click()
    assert.equal(await page.locator('.pdf-thumb').count(), 3)

    await page.getByRole('button', { name: 'Save', exact: true }).click()
    const link = page.getByRole('link', { name: /Download PDF/ })
    await link.waitFor({ timeout: 30000 })
    const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
    const saved = await PDFDocument.load(await (await import('node:fs/promises')).readFile(await download.path()))
    assert.deepEqual(saved.getPages().map(p => [Math.round(p.getWidth()), Math.round(p.getHeight()), p.getRotation().angle]), [[595, 842, 0], [595, 842, 90], [842, 595, 0]]) // the blank page matches the turned page before it
    assert.equal(saved.getForm().getTextField('name').getText(), 'Priya Sharma')
    assert.equal(saved.getForm().getCheckBox('agree').isChecked(), true)
    assert.deepEqual(saved.getForm().getDropdown('city').getSelected(), ['Chennai'])
    assert.deepEqual(errors, [])
  } finally { await browser.close() }
})
