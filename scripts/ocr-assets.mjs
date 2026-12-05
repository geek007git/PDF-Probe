import { cp, mkdir, readdir } from 'node:fs/promises'
import { ocrLanguages } from '../packages/ocr-engine/options.ts'

export async function copyOcrAssets(destination) {
  await mkdir(destination + '/core', { recursive: true })
  await mkdir(destination + '/languages', { recursive: true })
  await cp('node_modules/tesseract.js/dist/worker.min.js', destination + '/worker.min.js')
  for (const file of await readdir('node_modules/tesseract.js-core')) {
    if (/^tesseract-core.*lstm.*\.(js|wasm)$/.test(file)) await cp('node_modules/tesseract.js-core/' + file, destination + '/core/' + file)
  }
  for (const language of Object.keys(ocrLanguages)) {
    await cp(`node_modules/@tesseract.js-data/${language}/4.0.0/${language}.traineddata.gz`, `${destination}/languages/${language}.traineddata.gz`)
  }
}
