import { strToU8, unzipSync, zipSync } from 'fflate'
import type { Zippable } from 'fflate'

export const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
export const officeRelationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
export const packageRelationships = 'http://schemas.openxmlformats.org/package/2006/relationships'
export const documentPart = 'word/document.xml'
export const documentRelationshipsPart = 'word/_rels/document.xml.rels'
export const contentTypesPart = '[Content_Types].xml'
export const contentTypesNamespace = 'http://schemas.openxmlformats.org/package/2006/content-types'
export const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

export function escapeWordText(value: string) {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

export function packDocx(parts: Record<string, string | Uint8Array>) {
  const expected = Object.fromEntries(Object.entries(parts).map(([name, contents]) => [
    name, typeof contents === 'string' ? strToU8(contents) : contents,
  ]))
  const archive: Zippable = Object.fromEntries(Object.entries(expected).map(([name, bytes]) => [
    name, /\.(png|jpe?g)$/i.test(name) ? [bytes, { level: 0 }] : bytes,
  ]))
  const output = zipSync(archive, { level: 3 })
  const verified = unzipSync(output)
  const names = Object.keys(expected)
  if (Object.keys(verified).length !== names.length || names.some(name => {
    const encoded = expected[name]
    const decoded = verified[name]
    return !decoded || decoded.length !== encoded.length || encoded.some((byte, index) => byte !== decoded[index])
  })) throw new Error('The Word package could not be verified.')
  return output
}
