import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { preview } from 'vite'
import { chromium } from 'playwright'
import { specimen } from '../fixtures.mjs'

const enabled = (process.env.PDF_PROBE_BROWSERS ?? 'chromium,firefox,webkit').split(',').includes('chromium')
const origin = 'http://127.0.0.1:4192'
let server, browser
if (enabled) {
  before(async () => {
    server = (await preview({ preview: { host: '127.0.0.1', port: 4192, strictPort: true } })).httpServer
    browser = await chromium.launch({ channel: process.env.PDF_PROBE_CHANNEL })
    await mkdir('.test-output/mobile-ui', { recursive: true })
  })
  after(async () => {
    await browser?.close()
    if (server) await new Promise(resolve => server.close(resolve))
  })
}

async function fits(page, width) {
  assert.ok(await page.evaluate(width => document.documentElement.scrollWidth <= width + 1 && innerWidth <= width + 1, width), `Page overflowed ${width}px viewport at ${page.url()}`)
}

for (const [width, height] of [[320, 740], [360, 800], [384, 854], [393, 873], [412, 915], [432, 960], [480, 854], [600, 960], [800, 360], [915, 412]]) {
  test(`Android touch layout ${width} x ${height}: navigation, file controls and save`, { skip: !enabled, timeout: 45_000 }, async () => {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, acceptDownloads: true })
    try {
      const page = await context.newPage()
      await page.goto(origin)
      await page.getByRole('heading', { name: /Every PDF tool/ }).waitFor()
      await fits(page, width)
      const navigation = page.getByRole('navigation', { name: 'Mobile navigation' })
      assert.equal(await navigation.isVisible(), true)
      for (const link of await navigation.getByRole('link').all()) {
        const box = await link.boundingBox()
        assert.ok(box.width >= 44 && box.height >= 48)
      }
      if ([360, 412, 800].includes(width)) await page.screenshot({ path: `.test-output/mobile-ui/home-${width}.png` })
      await navigation.getByRole('link', { name: 'Editor', exact: true }).tap()
      await page.getByRole('heading', { name: 'PDF Editor', exact: true }).waitFor()
      assert.equal(await navigation.getByRole('link', { name: 'Editor', exact: true }).getAttribute('aria-current'), 'page')
      await fits(page, width)
      await navigation.getByRole('link', { name: 'Writer', exact: true }).tap()
      await page.getByRole('heading', { name: 'PDF Probe Writer' }).waitFor()
      await fits(page, width)
      await page.goto(origin + '/merge-pdf/')
      const bytes = Buffer.from(await specimen(['Android layout check']))
      await page.locator('input[type=file]').setInputFiles([
        { name: 'A long document filename from Downloads with spaces and numbers 12345.pdf', mimeType: 'application/pdf', buffer: bytes },
        { name: 'Second.pdf', mimeType: 'application/pdf', buffer: bytes },
      ])
      await fits(page, width)
      for (const button of await page.locator('.file-controls button').all()) {
        const box = await button.boundingBox()
        assert.ok(box.width >= 44 && box.height >= 44)
      }
      await page.getByRole('button', { name: 'Move file 2 up', exact: true }).tap()
      assert.match(await page.locator('.file-list li').first().innerText(), /Second.pdf/)
      await page.getByRole('button', { name: 'Merge PDF', exact: true }).tap()
      const saving = page.waitForEvent('download')
      await page.getByRole('link', { name: 'Download PDF', exact: true }).tap()
      assert.equal((await saving).suggestedFilename(), 'merged.pdf')
      await fits(page, width)
    } finally { await context.close() }
  })
}

test('Android safe areas, large text, touch language choices, dark theme and keyboard', { skip: !enabled, timeout: 60_000 }, async () => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  try {
    const page = await context.newPage()
    await page.goto(origin + '/ocr-text/')
    await page.getByRole('heading', { name: 'Scan to text', exact: true }).waitFor()
    await page.evaluate(() => {
      const root = document.documentElement
      root.style.setProperty('--safe-area-inset-top', '28px')
      root.style.setProperty('--safe-area-inset-bottom', '24px')
      root.style.setProperty('--safe-area-inset-left', '8px')
      root.style.setProperty('--safe-area-inset-right', '8px')
    })
    await page.locator('input[type=file]').setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await specimen(['Scan'])) })
    const languages = page.getByRole('group', { name: /Recognition languages/ })
    await languages.getByLabel('Hindi', { exact: true }).check()
    await languages.getByLabel('French', { exact: true }).check()
    assert.equal(await languages.getByLabel('Spanish', { exact: true }).isDisabled(), true)
    await languages.getByLabel('English', { exact: true }).uncheck()
    await languages.getByLabel('Spanish', { exact: true }).check()
    assert.equal(await languages.getByRole('checkbox', { checked: true }).count(), 3)
    const action = await page.locator('.work-action').boundingBox()
    const nav = await page.locator('.mobile-nav').boundingBox()
    assert.ok(action.y + action.height <= nav.y)
    assert.ok(await page.locator('.site-header').evaluate(element => parseFloat(getComputedStyle(element).paddingTop) >= 28))
    await page.getByRole('button', { name: 'Switch to dark theme' }).tap()
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
    await languages.scrollIntoViewIfNeeded()
    await page.screenshot({ path: '.test-output/mobile-ui/ocr-dark-safe-areas.png' })
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
    await fits(page, 412)
    assert.equal(await languages.getByLabel('Hindi', { exact: true }).isChecked(), true)
    await page.goto(origin + '/add-watermark/')
    await page.locator('input[type=file]').setInputFiles({ name: 'document.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await specimen(['Watermark'])) })
    await page.getByLabel('Watermark text').focus()
    await page.setViewportSize({ width: 412, height: 500 })
    await page.waitForFunction(() => document.documentElement.dataset.keyboard === 'true')
    assert.equal(await page.locator('.mobile-nav').isVisible(), false)
    await page.getByLabel('Watermark text').fill('Reviewed')
    await page.getByLabel('Watermark text').blur()
    await page.setViewportSize({ width: 412, height: 915 })
    await page.waitForFunction(() => document.documentElement.dataset.keyboard === 'false')
    assert.equal(await page.locator('.mobile-nav').isVisible(), true)
    await fits(page, 412)
  } finally { await context.close() }
})
