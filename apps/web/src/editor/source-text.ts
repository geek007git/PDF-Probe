import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFPageProxy } from 'pdfjs-dist'
import type { SourceFont, SourceGlyph } from '../../../../packages/pdf-engine/source-font'
import { editingFont } from './font-face'
import { sourceGlyphs } from './font-encoding'
import type { FontEncoding } from './font-encoding'

type PdfFont = FontEncoding & { name?: string; data?: Uint8Array; vertical?: boolean; isType3Font?: boolean }
let faceId = 0
export async function sourceText(page: PDFPageProxy, register: (face: FontFace) => void) {
  const operators = await page.getOperatorList()
  const glyphs = new Map<string, Map<string, SourceGlyph>>()
  const paints: Array<{ text: string; color?: string; font: string }> = []
  let font = '', color: string | undefined = '#000000'
  const stack: Array<{ font: string; color: string | undefined }> = []
  for (let i = 0; i < operators.fnArray.length; i++) {
    const op = operators.fnArray[i], args = operators.argsArray[i]
    if (op === OPS.save) stack.push({ font, color })
    else if (op === OPS.restore) { const saved = stack.pop(); if (saved) { font = saved.font; color = saved.color } }
    else if (op === OPS.setFont) font = args[0]
    else if (op === OPS.setFillRGBColor) color = typeof args[0] === 'string' ? args[0] : undefined
    else if (op === OPS.setFillColorN) color = undefined
    else if (op === OPS.showText) {
      let text = ''
      const map = glyphs.get(font) ?? new Map<string, SourceGlyph>()
      glyphs.set(font, map)
      for (const glyph of args[0]) {
        if (typeof glyph !== 'object' || !glyph) continue
        text += glyph.unicode ?? ''
        if (glyph.unicode && Number.isInteger(glyph.originalCharCode) && (glyph.isInFont || glyph.isSpace) && !glyph.accent) {
          map.set(glyph.unicode, { unicode: glyph.unicode, code: glyph.originalCharCode, fontChar: glyph.fontChar })
        }
      }
      paints.push({ text, color, font })
    }
  }
  const fonts = new Map<string, SourceFont>()
  for (const [id, map] of glyphs) {
    let info: PdfFont
    try { info = page.commonObjs.get(id) as PdfFont } catch { continue }
    if (!info.name || !info.data || info.vertical || info.isType3Font) continue
    const entries = sourceGlyphs(info, [...map.values()])
    // Multi-character ligatures need shaping and are handled by the fallback.
    const simple = entries.filter(g => [...g.unicode].length === 1)
    try {
      const family = `${id}_editor_${faceId++}`
      const face = new FontFace(family, editingFont(info.data, simple))
      await face.load()
      register(face)
      fonts.set(id, { name: info.name, family, composite: !!info.composite, glyphs: simple })
    } catch { /* Damaged and unsupported fonts keep the ordinary text fallback. */ }
  }
  return { fonts, paints }
}
