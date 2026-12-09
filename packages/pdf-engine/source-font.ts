/** A reversible mapping into a font already present in the source PDF. */
export type SourceGlyph = { unicode: string; code: number; fontChar: string }
export type SourceFont = { name: string; family: string; composite: boolean; glyphs: SourceGlyph[] }

export function encodeSourceText(text: string, font: SourceFont): string | undefined {
  const glyphs = [...font.glyphs].sort((a, b) => b.unicode.length - a.unicode.length)
  let result = ''
  for (let offset = 0; offset < text.length;) {
    const glyph = glyphs.find(g => g.unicode && text.startsWith(g.unicode, offset))
    if (!glyph || glyph.code < 0 || glyph.code > (font.composite ? 65535 : 255)) return undefined
    result += glyph.code.toString(16).padStart(font.composite ? 4 : 2, '0')
    offset += glyph.unicode.length
  }
  return result
}
