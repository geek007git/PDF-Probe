import { unzipSync, zipSync } from 'fflate'
import { contentTypesPart, documentPart as mainPart, documentRelationshipsPart } from './docx-archive.ts'

const settingsPart = 'word/settings.xml'
const storyPath = /^word\/(header|footer)[0-9]*\.xml$/i
const MAX_XML = 16 * 1024 * 1024
const MAX_EXPANDED = 96 * 1024 * 1024
const utf8 = new TextDecoder('utf-8', { fatal: true })
const encoder = new TextEncoder()

export function readWordPackage(bytes: Uint8Array) {
  const names = new Set<string>()
  let total = 0
  const parts = unzipSync(bytes, { filter(entry) {
    const normalized = entry.name.toLowerCase()
    const tokens = entry.name.replace(/\/$/, '').split('/')
    if (names.has(normalized) || tokens.some(part => !part || /^\.{1,2}$/.test(part)) ||
      /[\u0000-\u001F\\:]/.test(entry.name) || ['__proto__', 'constructor', 'prototype'].includes(normalized)) {
      throw new Error('The Word archive has an invalid or duplicate part name.')
    }
    names.add(normalized)
    total += entry.originalSize
    if (total > MAX_EXPANDED || (normalized.endsWith('.xml') && entry.originalSize > MAX_XML)) {
      throw new Error('The expanded document exceeds the memory budget for Word editing.')
    }
    return true
  } })
  if (!parts[mainPart] || !parts[contentTypesPart] || !parts['_rels/.rels']) {
    throw new Error('Choose an unencrypted DOCX with a standard Word document part.')
  }
  const main = utf8.decode(parts[mainPart])
  const settings = parts[settingsPart] ? utf8.decode(parts[settingsPart]) : undefined
  const manifest = utf8.decode(parts[contentTypesPart])
  const relationships = utf8.decode(parts['_rels/.rels'])
  const documentRels = parts[documentRelationshipsPart] ? utf8.decode(parts[documentRelationshipsPart]) : undefined
  const signed = Array.from(names).some(name => name.startsWith('_xmlsignatures/')) || /digital-signature/i.test(manifest + relationships)
  const macros = /macroEnabled|vbaProject/i.test(manifest) || names.has('word/vbaproject.bin')
  const lockReason = signed ? 'This Word package is signed. You can download an original copy.'
    : macros ? 'This Word package contains macros. You can download an original copy.' : undefined
  const stories: Record<string, string> = {}
  const storyNames = Object.keys(parts).filter(name => storyPath.test(name))
  for (const name of storyNames) {
    try { stories[name] = utf8.decode(parts[name]) }
    catch { /* Leave unsupported text encodings unchanged. */ }
  }
  return { parts, header: { main, settings, lockReason, documentRels, stories, storyNames, contentTypes: manifest } }
}

export function writeWordPackage(source: ReturnType<typeof readWordPackage>, changes: Record<string, string>) {
  if (source.header.lockReason) throw new Error('This Word package is read-only.')
  const expected: Record<string, Uint8Array> = { ...source.parts }
  const changed = Object.entries(changes)
  const existingNames = new Set(Object.keys(expected).map(name => name.toLowerCase()))
  for (const [name, xml] of changed) {
    const newStory = /^word\/(header|footer)[1-9][0-9]*\.xml$/.test(name) && !existingNames.has(name)
    const metadata = (name === contentTypesPart || name === documentRelationshipsPart) &&
      (!existingNames.has(name.toLowerCase()) || Object.hasOwn(expected, name))
    if (name !== mainPart && !metadata && !newStory && !Object.hasOwn(source.header.stories, name)) {
      throw new Error('The selected package part cannot be edited.')
    }
    const contents = encoder.encode(xml)
    if (contents.length > MAX_XML) throw new Error('The updated document exceeds the XML memory budget.')
    expected[name] = contents
  }
  const expanded = Object.values(expected).reduce((sum, part) => sum + part.length, 0)
  if (expanded > MAX_EXPANDED) throw new Error('The updated document exceeds the Word archive memory budget.')
  const bytes = zipSync(expected, { level: 3 })
  const actual = unzipSync(bytes)
  const parts = Object.keys(expected)
  if (Object.keys(actual).length !== parts.length || parts.some(name => {
    const initial = expected[name]
    const written = actual[name]
    return !written || initial.length !== written.length || initial.some((byte, index) => byte !== written[index])
  })) throw new Error('The exported Word package did not pass verification.')
  return { bytes, preserved: parts.length - changed.length }
}
