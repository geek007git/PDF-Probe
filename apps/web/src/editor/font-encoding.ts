import { Encodings } from '@cantoo/pdf-lib/standard-fonts'
import type { SourceGlyph } from '../../../../packages/pdf-engine/source-font'

export type FontEncoding = {
  composite?: boolean
  defaultEncoding?: string[]
  differences?: Map<number, string>
  toFontChar?: Map<number, number>
}

let unicodeByName: Map<string, string> | undefined

/** Include encoded glyphs that exist in the font even when the page never used
 * them. The operator list alone only contains characters already painted. */
export function sourceGlyphs(info: FontEncoding, used: SourceGlyph[]): SourceGlyph[] {
  const result = new Map<string, SourceGlyph>()
  if (!info.composite && info.toFontChar) {
    if (!unicodeByName) {
      unicodeByName = new Map()
      for (const encoding of Object.values(Encodings)) {
        for (const point of encoding.supportedCodePoints) {
          const { name } = encoding.encodeUnicodeCodePoint(point)
          if (!unicodeByName.has(name)) unicodeByName.set(name, String.fromCodePoint(point))
        }
      }
    }
    for (const [code, point] of info.toFontChar) {
      if (code < 0 || code > 255 || !Number.isInteger(point) || point < 0 || point > 0x10ffff) continue
      const name = info.differences?.get(code) ?? info.defaultEncoding?.[code]
      if (!name || name === '.notdef') continue
      let unicode = unicodeByName.get(name)
      if (!unicode && /^(?:uni[\da-f]{4}|u[\da-f]{4,6})$/i.test(name)) {
        const value = parseInt(name.replace(/^uni|^u/i, ''), 16)
        if (value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff)) unicode = String.fromCodePoint(value)
      }
      if (unicode) result.set(unicode, { unicode, code, fontChar: String.fromCodePoint(point) })
    }
  }
  // The PDF's actual Unicode mapping takes precedence over glyph names. Remove
  // inferred aliases for codes with an explicit, different Unicode value.
  const explicit = new Map(used.map(glyph => [glyph.code, glyph.unicode]))
  for (const [unicode, glyph] of result) {
    if (explicit.has(glyph.code) && explicit.get(glyph.code) !== unicode) result.delete(unicode)
  }
  for (const glyph of used) result.set(glyph.unicode, glyph)
  return [...result.values()]
}
