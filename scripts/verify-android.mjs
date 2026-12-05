import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { unzipSync } from 'fflate'

export async function verifyAndroidAssets(apk) {
  const models = (await readdir('dist/ocr-assets/languages')).filter(name => name.endsWith('.traineddata.gz'))
  assert.equal(models.length, 10, 'Expected ten offline OCR languages')
  const bundled = unzipSync(await readFile(apk), {
    filter: entry => /^assets\/public\/ocr-assets\/languages\/[a-z_]+\.traineddata$/.test(entry.name),
  })
  const hash = bytes => createHash('sha256').update(bytes).digest('hex')
  for (const model of models) {
    const asset = bundled['assets/public/ocr-assets/languages/' + model.slice(0, -3)]
    assert.ok(asset, `APK is missing the expanded model: ${model}`)
    assert.equal(hash(asset), hash(gunzipSync(await readFile('dist/ocr-assets/languages/' + model))), `OCR model bytes differ: ${model}`)
  }
  console.log('Verified all ten packaged OCR model names and SHA-256 digests')
}
