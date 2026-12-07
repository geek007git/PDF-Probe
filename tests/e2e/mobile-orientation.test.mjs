import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { preview } from 'vite'
import { chromium } from 'playwright'
import { specimen } from '../fixtures.mjs'

const origin = 'http://127.0.0.1:4196'
let server, browser, pdf
before(async () => {
  server = (await preview({ preview: { host: '127.0.0.1', port: 4196, strictPort: true } })).httpServer
  browser = await chromium.launch({ channel: process.env.PDF_PROBE_CHANNEL })
  pdf = { name: 'A very long document name from Downloads for orientation testing.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await specimen(['Portrait', 'Landscape', 'Third page'])) }
  await mkdir('.test-output/mobile-orientation', { recursive: true })
})
after(async () => { await browser?.close(); if (server) await new Promise(resolve => server.close(resolve)) })

async function contained(page, selector) {
  const problems = await page.locator(selector).evaluateAll(elements => elements.flatMap(element => {
    if (!element.getClientRects().length) return []
    const box = element.getBoundingClientRect()
    return box.left < -1 || box.right > innerWidth + 1 || box.top < -1 || box.bottom > innerHeight + 1
      ? [`${element.getAttribute('aria-label') || element.className}: ${JSON.stringify(box.toJSON())}`] : []
  }))
  assert.deepEqual(problems, [], `Clipped controls at ${page.url()}`)
}
async function fits(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Horizontal page overflow at ${page.url()}`)
}
async function touchTargets(page, selector) {
  const small = await page.locator(selector).evaluateAll(elements => elements.flatMap(element => {
    if (!element.getClientRects().length) return []
    const box = element.getBoundingClientRect()
    return box.width < 43.5 || box.height < 43.5 ? [`${element.getAttribute('aria-label') || element.textContent}: ${box.width}x${box.height}`] : []
  }))
  assert.deepEqual(small, [], 'Touch controls must be at least 44x44 CSS pixels')
}

for (const [width, height, text] of [[280, 653, 100], [320, 568, 100], [360, 800, 100], [393, 873, 100], [432, 960, 100], [540, 720, 100], [600, 960, 100], [320, 740, 200], [412, 915, 200], [768, 1024, 100]]) {
  test(`phone workspace rotation ${width}x${height}, ${text}% text`, { timeout: 60_000 }, async () => {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    try {
      await page.goto(origin + '/viewer/')
      await page.locator('input[type=file]').setInputFiles(pdf)
      await page.locator('.pdf-canvas').first().waitFor()
      await page.evaluate(text => document.documentElement.style.fontSize = `${text}%`, text)
      for (const size of [{ width, height }, { width: height, height: width }, { width, height }]) {
        await page.setViewportSize(size)
        await page.waitForTimeout(100)
        await fits(page)
        await contained(page, '.viewer-top button, .viewer-pill')
        await touchTargets(page, '.viewer-top button, .viewer-pill button, .viewer-page input')
        await page.getByRole('button', { name: 'Search in document' }).tap()
        await page.getByRole('searchbox', { name: 'Find in document' }).fill('Portrait')
        await contained(page, '.viewer-search input, .viewer-search button, .viewer-search-count')
        const input = await page.getByRole('searchbox', { name: 'Find in document' }).boundingBox()
        assert.ok(input.width >= 100, `Search input is only ${input.width}px wide`)
        await page.getByRole('button', { name: 'Close search' }).tap()
        const scroller = await page.locator('.pdf-scroller').boundingBox()
        assert.ok(scroller.height >= Math.min(120, size.height / 3), `Only ${scroller.height}px available for PDF`)
      }
      await page.getByRole('button', { name: 'Open in Editor' }).tap()
      await page.locator('.ed-overlay').first().waitFor()
      for (const size of [{ width, height }, { width: height, height: width }, { width, height }]) {
        await page.setViewportSize(size)
        await page.waitForTimeout(100)
        await fits(page)
        await contained(page, '.ed-head button, .ed-tools, .ed-props')
        await touchTargets(page, '.ed-head button, .ed-tools button')
        assert.equal(await page.getByRole('button', { name: 'Sign', exact: true }).count(), 1)
        assert.equal(await page.getByRole('button', { name: 'Draw', exact: true }).count(), 1)
        const scroller = await page.locator('.pdf-scroller').boundingBox()
        assert.ok(scroller.height >= Math.min(120, size.height / 3), `Only ${scroller.height}px available for editor PDF`)
      }
      await page.screenshot({ path: `.test-output/mobile-orientation/editor-${width}-${text}.png` })
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  })
}

test('rotation with a focused field does not masquerade as an open keyboard', async () => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true })
  try {
    const page = await context.newPage()
    await page.goto(origin + '/add-watermark/')
    await page.locator('input[type=file]').setInputFiles(pdf)
    await page.getByLabel('Watermark text').focus()
    await page.setViewportSize({ width: 915, height: 412 })
    await page.waitForTimeout(150)
    assert.equal(await page.locator('html').getAttribute('data-keyboard'), 'false')
    assert.ok(await page.locator('.mobile-nav').isVisible())
    await page.setViewportSize({ width: 915, height: 240 })
    await page.waitForFunction(() => document.documentElement.dataset.keyboard === 'true')
    await page.getByLabel('Watermark text').fill('Rotation retained')
    await page.getByLabel('Watermark text').blur()
    await page.setViewportSize({ width: 412, height: 915 })
    await page.waitForFunction(() => document.documentElement.dataset.keyboard === 'false')
    assert.equal(await page.getByLabel('Watermark text').inputValue(), 'Rotation retained')
    await fits(page)
  } finally { await context.close() }
})

for (const [width, height, text] of [[280, 653, 100], [320, 740, 200], [412, 915, 200], [1024, 412, 150]]) {
  test(`phone app layout ${width}x${height}, ${text}% text: home, Writer, Word and OCR`, { timeout: 60_000 }, async () => {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true })
    try {
      const page = await context.newPage()
      page.setDefaultTimeout(8000)
      await page.addInitScript(text => document.documentElement.style.fontSize = `${text}%`, text)
      for (const route of ['/', '/writer/', '/word-fidelity/', '/ocr-text/']) {
        await page.goto(origin + route)
        await page.locator('.mobile-nav').waitFor()
        await fits(page)
        await contained(page, '.mobile-nav a')
        if (route === '/writer/') {
          const body = page.getByRole('textbox', { name: 'Document body' })
          await body.fill('A document that must survive rotation and resizing.')
          await page.setViewportSize({ width: height, height: width })
          await fits(page)
          assert.match(await body.innerText(), /must survive rotation/)
          await page.setViewportSize({ width, height })
        }
        if (route === '/ocr-text/') {
          await page.locator('input[type=file]').setInputFiles(pdf)
          await page.waitForTimeout(150)
          await fits(page)
          const action = page.locator('.work-action')
          if (await action.evaluate(element => getComputedStyle(element).position === 'fixed')) {
            const box = await action.boundingBox()
            const nav = await page.locator('.mobile-nav').boundingBox()
            assert.ok(box.y + box.height <= nav.y + 1, 'Process button overlaps bottom navigation')
          }
        }
      }
    } finally { await context.close() }
  })
}

test('landscape cutouts keep viewer menus, search and editor dialogs inside safe areas', { timeout: 60_000 }, async () => {
  const context = await browser.newContext({ viewport: { width: 812, height: 375 }, isMobile: true, hasTouch: true })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    await page.goto(origin + '/viewer/')
    await page.locator('input[type=file]').setInputFiles(pdf)
    await page.locator('.pdf-canvas').first().waitFor()
    await page.evaluate(() => {
      for (const [side, value] of Object.entries({ top: 24, bottom: 24, left: 44, right: 24 })) document.documentElement.style.setProperty(`--safe-area-inset-${side}`, `${value}px`)
      document.documentElement.style.fontSize = '150%'
    })
    await page.getByRole('button', { name: 'More options' }).tap()
    await contained(page, '.viewer-menu, .viewer-menu button')
    await page.getByRole('menuitem', { name: 'Rotate view' }).tap()
    await page.getByRole('button', { name: 'Search in document' }).tap()
    await contained(page, '.viewer-search input, .viewer-search button')
    await page.getByRole('button', { name: 'Close search' }).tap()
    await page.getByRole('button', { name: 'Open in Editor' }).tap()
    await page.locator('.ed-overlay').first().waitFor()
    await contained(page, '.ed-head button, .ed-tools, .ed-props')
    await page.getByRole('button', { name: 'Sign', exact: true }).tap()
    await page.getByRole('dialog').waitFor()
    await contained(page, '.ed-modal')
    const modal = await page.locator('.ed-modal').boundingBox()
    assert.ok(modal.x >= 44 && modal.x + modal.width <= 812 - 24, 'Dialog crosses a display cutout')
    await page.getByRole('button', { name: 'Cancel', exact: true }).scrollIntoViewIfNeeded()
    await page.getByRole('button', { name: 'Cancel', exact: true }).tap()
    await page.screenshot({ path: '.test-output/mobile-orientation/landscape-cutouts.png' })
  } finally { await context.close() }
})
