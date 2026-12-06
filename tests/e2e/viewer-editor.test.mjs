import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { chromium } from 'playwright'
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib'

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

async function phone() {
  const browser = await chromium.launch(launch)
  const context = await browser.newContext({ viewport: { width: 393, height: 873 }, deviceScaleFactor: 2.75, isMobile: true, hasTouch: true })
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
    assert.ok(await page.locator('.mobile-nav').isVisible())
    await page.getByRole('button', { name: 'Close document' }).tap()
    await page.getByRole('button', { name: /Choose files/ }).waitFor()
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
