import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { unzipSync } from 'fflate'

export async function verifyAndroidAssets(apk) {
  const models = (await readdir('dist/ocr-assets/languages')).filter(name => name.endsWith('.traineddata.gz'))
  assert.equal(models.length, 10, 'Expected ten offline OCR languages')
  const bundled = unzipSync(await readFile(apk), {
    filter: entry => /^assets\/public\/ocr-assets\/languages\/[a-z_]+\.traineddata$/.test(entry.name)
      || /^assets\/public\/fonts\//.test(entry.name),
  })
  const hash = bytes => createHash('sha256').update(bytes).digest('hex')
  for (const model of models) {
    const asset = bundled['assets/public/ocr-assets/languages/' + model.slice(0, -3)]
    assert.ok(asset, `APK is missing the expanded model: ${model}`)
    assert.equal(hash(asset), hash(gunzipSync(await readFile('dist/ocr-assets/languages/' + model))), `OCR model bytes differ: ${model}`)
  }
  console.log('Verified all ten packaged OCR model names and SHA-256 digests')
  const catalogueBytes = await readFile('dist/fonts/catalog.json')
  assert.equal(hash(bundled['assets/public/fonts/catalog.json']), hash(catalogueBytes), 'Font catalogue differs')
  const catalogue = JSON.parse(catalogueBytes.toString())
  let fontCount = 0
  for (const family of catalogue.families) {
    for (const variant of family.variants.filter(value => value.local)) {
      const filename = variant.local.replace(/^\//, '')
      const asset = bundled['assets/public/' + filename]
      assert.ok(asset, `APK is missing font: ${filename}`)
      assert.equal(hash(asset), hash(await readFile('dist/' + filename)), `Font bytes differ: ${filename}`)
      fontCount++
    }
    if (family.variants.some(value => value.local)) {
      assert.ok(bundled[`assets/public/fonts/licenses/${family.id}.txt`], `Missing font licence: ${family.id}`)
    }
  }
  assert.ok(fontCount >= 66, 'Expected at least 66 bundled font files')
  console.log(`Verified ${fontCount} packaged font files, their licences and the font catalogue`)
}
