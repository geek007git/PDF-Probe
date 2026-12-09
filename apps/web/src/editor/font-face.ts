import type { SourceGlyph } from '../../../../packages/pdf-engine/source-font'

/** PDF.js fonts address glyphs through private characters. Give the editing font
 * a Unicode cmap so a normal textarea can use exactly those same glyphs. */
export function editingFont(data: Uint8Array, glyphs: SourceGlyph[]): ArrayBuffer {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const count = view.getUint16(4)
  const tables: Array<{ tag: number; bytes: Uint8Array }> = []
  let cmapOffset = 0
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16
    const tag = view.getUint32(at)
    const offset = view.getUint32(at + 8), length = view.getUint32(at + 12)
    if (tag === 0x636d6170) cmapOffset = offset
    else tables.push({ tag, bytes: data.slice(offset, offset + length) })
  }
  if (!cmapOffset) throw new Error('Font has no character map')
  const subtables: number[] = []
  for (let i = 0; i < view.getUint16(cmapOffset + 2); i++) {
    const at = cmapOffset + 4 + i * 8
    if (view.getUint16(at) === 0 || view.getUint16(at) === 3) subtables.push(cmapOffset + view.getUint32(at + 4))
  }
  function glyphId(code: number) {
    for (const at of subtables) {
      const format = view.getUint16(at)
      if (format === 12) {
        for (let i = 0; i < view.getUint32(at + 12); i++) {
          const p = at + 16 + i * 12
          if (code >= view.getUint32(p) && code <= view.getUint32(p + 4)) return view.getUint32(p + 8) + code - view.getUint32(p)
        }
      } else if (format === 4 && code <= 65535) {
        const segments = view.getUint16(at + 6) / 2
        for (let i = 0; i < segments; i++) {
          if (code > view.getUint16(at + 14 + i * 2) || code < view.getUint16(at + 16 + segments * 2 + i * 2)) continue
          const delta = view.getInt16(at + 16 + segments * 4 + i * 2)
          const p = at + 16 + segments * 6 + i * 2
          const range = view.getUint16(p)
          if (!range) return (code + delta) & 65535
          const id = view.getUint16(p + range + (code - view.getUint16(at + 16 + segments * 2 + i * 2)) * 2)
          return id ? (id + delta) & 65535 : 0
        }
      }
    }
    return 0
  }
  const mapping = new Map<number, number>()
  for (const glyph of glyphs) {
    if ([...glyph.unicode].length !== 1) continue
    const id = glyphId(glyph.fontChar.codePointAt(0)!)
    if (id) mapping.set(glyph.unicode.codePointAt(0)!, id)
  }
  if (!mapping.size) throw new Error('Font has no editable glyphs')
  const entries = [...mapping].sort((a, b) => a[0] - b[0])
  const cmap = new Uint8Array(28 + entries.length * 12)
  const cv = new DataView(cmap.buffer)
  cv.setUint16(2, 1); cv.setUint16(4, 3); cv.setUint16(6, 10); cv.setUint32(8, 12)
  cv.setUint16(12, 12); cv.setUint32(16, cmap.length - 12); cv.setUint32(24, entries.length)
  entries.forEach(([code, id], i) => { const p = 28 + i * 12; cv.setUint32(p, code); cv.setUint32(p + 4, code); cv.setUint32(p + 8, id) })
  tables.push({ tag: 0x636d6170, bytes: cmap })
  tables.sort((a, b) => a.tag - b.tag)
  const padded = (n: number) => (n + 3) & ~3
  const result = new ArrayBuffer(12 + count * 16 + tables.reduce((n, t) => n + padded(t.bytes.length), 0))
  const output = new Uint8Array(result), ov = new DataView(result)
  output.set(data.subarray(0, 12))
  const checksum = (bytes: Uint8Array) => { let sum = 0; for (let i = 0; i < bytes.length; i++) sum = (sum + (bytes[i] << (24 - i % 4 * 8))) >>> 0; return sum }
  let offset = 12 + count * 16, head = 0
  tables.forEach((table, i) => {
    if (table.tag === 0x68656164) { new DataView(table.bytes.buffer).setUint32(8, 0); head = offset }
    const p = 12 + i * 16
    ov.setUint32(p, table.tag); ov.setUint32(p + 4, checksum(table.bytes)); ov.setUint32(p + 8, offset); ov.setUint32(p + 12, table.bytes.length)
    output.set(table.bytes, offset); offset += padded(table.bytes.length)
  })
  if (head) ov.setUint32(head + 8, (0xb1b0afba - checksum(output)) >>> 0)
  return result
}
