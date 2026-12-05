import test from 'node:test'
import assert from 'node:assert/strict'
import { decodedPageText } from '../../packages/pdf-engine/text.ts'
import { routeFromPath } from '../../packages/operation-registry/routes.ts'
import { editableWord } from '../../packages/writer-engine/pdf-docx.ts'
import { unzipSync, strFromU8 } from 'fflate'

const fragment = (str: string, x: number, y = 100, hasEOL = false) =>
  ({ str, transform: [10, 0, 0, 10, x, y], width: str.length * 5, height: 10, hasEOL })

test('PDF decoding joins glyph fragments and infers word gaps and line breaks', () => {
  const text = decodedPageText([fragment('Hel', 0), fragment('lo', 15), fragment('world', 30), fragment('Next', 0, 85)])
  assert.equal(text, 'Hello world\nNext')
  const parts = unzipSync(editableWord([{ width: 12240, height: 15840, text }]))
  const xml = strFromU8(parts['word/document.xml'])
  assert.match(xml, />Hello world<\/w:t>/)
  assert.match(xml, />Next<\/w:t>/)
})

test('PDF decoding respects explicit line breaks and existing whitespace', () => {
  assert.equal(decodedPageText([fragment('One ', 0), fragment('two', 25, 100, true), { type: 'beginMarkedContent' }, fragment('Three', 0, 85)]), 'One two\nThree')
})

test('static directory and index routes resolve to the same tool', () => {
  for (const path of ['/pdf-to-word', '/pdf-to-word/', '/pdf-to-word/index.html', '//pdf-to-word//']) {
    assert.equal(routeFromPath(path), 'pdf-to-word')
  }
  assert.equal(routeFromPath('/index.html'), '')
})
