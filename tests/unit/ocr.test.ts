import test from 'node:test'
import assert from 'node:assert/strict'
import { ocrOptions } from '../../packages/ocr-engine/options.ts'
import { candidateTables, tableTsv } from '../../packages/ocr-engine/layout.ts'

test('OCR validates bundled languages and rotation', () => {
  assert.deepEqual(ocrOptions.parse({}), { languages: ['eng'], rotation: 0, deskew: true, cleanup: false })
  for (const value of [{ languages: [] }, { languages: ['not-a-model'] }, { languages: ['eng', 'hin', 'fra', 'deu'] }, { rotation: 45 }]) {
    assert.equal(ocrOptions.safeParse(value).success, false)
  }
})

test('table candidates require adjacent aligned multi-cell rows; export neutralizes formulas', () => {
  const line = (y: number, starts: number[], texts: string[]) => ({ text: texts.join(' '), bbox: { x0: starts[0], y0: y, x1: 400, y1: y + 20 },
    words: starts.map((x, i) => ({ text: texts[i], confidence: 90, bbox: { x0: x, y0: y, x1: x + 45, y1: y + 20 } })) })
  const table = candidateTables([line(10, [10, 200], ['Name', 'Total']), line(45, [12, 201], ['Apple', '120']), line(180, [10, 60], ['ordinary', 'prose'])])
  assert.deepEqual(table, [[['Name', 'Total'], ['Apple', '120']]])
  assert.equal(tableTsv([['=SUM(A1)', ' normal', '+10', 'a\tb']]), "'=SUM(A1)\t normal\t'+10\ta b\n")
  assert.deepEqual(candidateTables([line(10, [10, 200], ['Only', 'row'])]), [])
})
