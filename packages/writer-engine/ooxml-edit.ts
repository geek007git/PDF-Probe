import { documentPart, documentRelationshipsPart } from './docx-archive.ts'
import {
  applyPageBreak, applySectionSettings, applyWordLayout, insertWordSection, layoutFields,
  readPageBreak, readWordSections, sameSectionSetting, sectionFields, sectionStarts, validWordColumns, wordChild, wordElement,
} from './word-layout.ts'
import type { PageBreak, WordBreakEdit, WordLayoutEdit } from './word-layout.ts'
import { addWordStories, appendPageNumber, getStoryReference, getStoryReferenceId, storyKinds } from './word-stories.ts'
import type { NewWordStory } from './word-stories.ts'

const namespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const strictNamespace = 'http://purl.oclc.org/ooxml/wordprocessingml/main'
const xmlNamespace = 'http://www.w3.org/XML/1998/namespace'
const blockedContainers = new Set(['sdt', 'customXml', 'fldSimple', 'ins', 'del', 'moveFrom', 'moveTo', 'txbxContent', 'hyperlink', 'smartTag'])
const trackedProperties = new Set(['pPrChange', 'rPrChange', 'moveFromRangeStart', 'moveToRangeStart', 'moveFromRangeEnd', 'moveToRangeEnd'])

export type WordRun = { id: number; text: string; editable: boolean }
export type WordParagraph = {
  id: number; text: string; runs: WordRun[]; pageBreak: PageBreak; breakEditable: boolean; canSplit: boolean
}
export type WordPackageHeader = {
  main: string; settings?: string; lockReason?: string; documentRels?: string; stories?: Record<string, string>
  storyNames?: string[]; contentTypes?: string
}
export type WordStoryEdit = { text: ReadonlyMap<number, string>; addPageNumber: boolean }

function parse(source: string, expected: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('Unsupported declaration in Word XML.')
  const document = new DOMParser().parseFromString(source, 'application/xml')
  const root = document.documentElement
  if (root.localName !== expected || (root.namespaceURI !== namespace && root.namespaceURI !== strictNamespace)) {
    throw new Error('The Word document has unsupported XML.')
  }
  return { document, root, ns: root.namespaceURI }
}

function readWordSettings(header: WordPackageHeader): { lockReason?: string; settings?: Element } {
  if (header.lockReason) return { lockReason: header.lockReason }
  if (header.documentRels) {
    if (/<!DOCTYPE|<!ENTITY/i.test(header.documentRels)) throw new Error('Unsupported declaration in Word XML.')
    const relationships = new DOMParser().parseFromString(header.documentRels, 'application/xml').documentElement
    if (relationships.localName !== 'Relationships') throw new Error('The Word relationships could not be read.')
    const settings = Array.from(relationships.children).filter(rel => rel.getAttribute('Type')?.endsWith('/settings'))
    if (settings.length > 1 || settings.some(rel => !header.settings ||
      rel.getAttribute('TargetMode') === 'External' || !['settings.xml', '/word/settings.xml'].includes(rel.getAttribute('Target') ?? ''))) {
      return { lockReason: 'This document uses a settings part at an unsupported location. You can download an original copy.' }
    }
  }
  if (!header.settings) return {}
  const { root: settings, ns } = parse(header.settings, 'settings')
  const active = (element: Element, name: string) => !/^(false|0|off)$/i.test(element.getAttributeNS(ns, name) ?? '')
  const restricted = settings.getElementsByTagNameNS(ns, 'documentProtection')[0]
  if (restricted && active(restricted, 'enforcement')) return { settings, lockReason: 'The document has editing restrictions. You can download an original copy.' }
  const tracking = settings.getElementsByTagNameNS(ns, 'trackRevisions')[0]
  if (tracking && active(tracking, 'val')) return { settings, lockReason: 'Track Changes is enabled. You can download an original copy.' }
  return { settings }
}

function inspectRuns(body: Element, ns: string, lockReason?: string) {
  const paragraphs: Array<WordParagraph & { nodes: Map<number, Element>; block: Element; sectionIndex: number }> = []
  const byParagraph = new Map<Element, typeof paragraphs[number]>()
  let nextRun = 0
  let fieldDepth = 0
  let unpairedField = false
  const walker = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_ELEMENT)
  for (let node = walker.nextNode() as Element | null; node; node = walker.nextNode() as Element | null) {
    if (node.namespaceURI !== ns) continue
    if (node.localName === 'fldChar') {
      const kind = node.getAttributeNS(ns, 'fldCharType')
      if (kind === 'begin') fieldDepth++
      if (kind === 'end') {
        if (!fieldDepth) unpairedField = true
        fieldDepth = Math.max(0, fieldDepth - 1)
      }
    }
    if (node.localName !== 't') continue
    const run = node.parentElement
    if (!run || run.localName !== 'r' || run.namespaceURI !== ns) continue
    let block = run.parentElement
    while (block && (block.localName !== 'p' || block.namespaceURI !== ns) && block !== body) block = block.parentElement
    if (!block || block === body) continue
    let paragraph = byParagraph.get(block)
    if (!paragraph) {
      paragraph = { id: paragraphs.length + 1, text: '', runs: [], nodes: new Map(), block,
        sectionIndex: -1, pageBreak: readPageBreak(block), breakEditable: false, canSplit: false }
      byParagraph.set(block, paragraph)
      paragraphs.push(paragraph)
    }
    let blocked = false
    for (let ancestor = run.parentElement; ancestor && ancestor !== body; ancestor = ancestor.parentElement) {
      if (ancestor.namespaceURI !== ns || blockedContainers.has(ancestor.localName)) { blocked = true; break }
    }
    const otherRunData = Array.from(run.children).some(child => child.namespaceURI !== ns || !['rPr', 't'].includes(child.localName))
    const trackingMarkup = Array.from(block.children).some(child => trackedProperties.has(child.localName) ||
      (child.localName === 'pPr' && child.getElementsByTagNameNS(ns, 'pPrChange').length > 0)) ||
      Array.from(run.getElementsByTagNameNS(ns, 'rPrChange')).length > 0
    const text = node.textContent ?? ''
    const editable = !lockReason && !blocked && !trackingMarkup && !otherRunData && !fieldDepth && node.children.length === 0
    paragraph.runs.push({ id: nextRun, text, editable })
    paragraph.text += text
    paragraph.nodes.set(nextRun++, node)
  }
  const unsafeFields = unpairedField || fieldDepth > 0
  if (unsafeFields) paragraphs.forEach(paragraph => paragraph.runs.forEach(run => { run.editable = false }))
  const reason = lockReason ?? (unsafeFields ? 'The document contains fields with incomplete boundaries. You can download an original copy.' : undefined)
  return { paragraphs, byParagraph, lockReason: reason }
}

function inspect(header: WordPackageHeader) {
  const { document, root, ns } = parse(header.main, 'document')
  const body = wordChild(root, 'body')
  if (!body) throw new Error('The Word document has no body.')
  const { settings, lockReason } = readWordSettings(header)
  const { paragraphs, byParagraph, lockReason: reason } = inspectRuns(body, ns, lockReason)
  const sections = readWordSections(body, reason, settings)
  sections.forEach((section, index) => {
    section.blocks.forEach((block, blockIndex) => {
      const paragraph = byParagraph.get(block)
      if (!paragraph) return
      paragraph.sectionIndex = index
      const properties = wordChild(block, 'pPr')
      paragraph.breakEditable = !reason && paragraph.runs.some(run => run.editable) &&
        !wordChild(properties, 'pPrChange')
      paragraph.canSplit = paragraph.breakEditable && section.editable && blockIndex > 0
    })
  })
  return { document, body, paragraphs, sections, lockReason: reason }
}

function inspectStories(header: WordPackageHeader, lockReason: string | undefined) {
  if (!header.stories || !header.documentRels || /<!DOCTYPE|<!ENTITY/i.test(header.documentRels)) return []
  const relationships = new DOMParser().parseFromString(header.documentRels, 'application/xml').documentElement
  const stories = new Map<string, ReturnType<typeof inspectRuns> & {
    name: string; kind: 'header' | 'footer'; document: XMLDocument; root: Element; hasPageNumber: boolean
  }>()
  for (const relation of relationships.children) {
    const kind = relation.getAttribute('Type')?.split('/').at(-1)
    if ((kind !== 'header' && kind !== 'footer') || relation.getAttribute('TargetMode') === 'External') continue
    const target = relation.getAttribute('Target') ?? ''
    const name = target.startsWith('/') ? target.slice(1) : 'word/' + target
    if (!Object.hasOwn(header.stories, name) || stories.has(name)) continue
    try {
      const { document, root, ns } = parse(header.stories[name], kind === 'header' ? 'hdr' : 'ftr')
      const inspected = inspectRuns(root, ns, lockReason)
      const instructions = Array.from(root.getElementsByTagNameNS(ns, 'instrText'), node => node.textContent ?? '').join('')
      const hasPageNumber = /\bPAGE\b/i.test(instructions) ||
        Array.from(root.getElementsByTagNameNS(ns, 'fldSimple')).some(node => /^\s*PAGE(?:\s|$)/i.test(node.getAttributeNS(ns, 'instr') ?? ''))
      stories.set(name, { name, kind, document, root, hasPageNumber, ...inspected })
    } catch {
      // An unsupported story does not prevent opening the rest of the DOCX.
    }
  }
  return Array.from(stories.values())
}

export function inspectWord(header: WordPackageHeader) {
  const result = inspect(header)
  return {
    lockReason: result.lockReason,
    paragraphs: result.paragraphs.map(({ id, text, runs, pageBreak, breakEditable, canSplit }) =>
      ({ id, text, runs, pageBreak, breakEditable, canSplit })),
    sections: result.sections.map(({ layout, settings, gutter, editable, properties }, index) => ({
      layout, settings, gutter, editable,
      availableStories: !result.lockReason && (editable || (!properties && index === result.sections.length - 1)) ?
        storyKinds.filter(kind => !getStoryReference(properties, kind)) : [],
    })),
    stories: inspectStories(header, result.lockReason).map(({ name, kind, paragraphs, lockReason, hasPageNumber }) => ({
      name, kind, hasPageNumber, lockReason, paragraphs: paragraphs.map(({ id, runs }) => ({ id, runs })),
    })),
  }
}

function updateRuns(paragraphs: ReturnType<typeof inspectRuns>['paragraphs'], edits: ReadonlyMap<number, string>) {
  let applied = 0
  for (const paragraph of paragraphs) {
    for (const run of paragraph.runs) {
      const text = edits.get(run.id)
      if (text === undefined || text === run.text) continue
      if (!run.editable) throw new Error('One of the selected text runs cannot be edited safely.')
      if (/[\u0000-\u001F\uFFFE\uFFFF]|[\uD800-\uDFFF]/u.test(text)) {
        throw new Error('Use printable text without tabs or line breaks.')
      }
      const original = paragraph.nodes.get(run.id)!
      original.textContent = text
      if (/^\s|\s$/u.test(text)) original.setAttributeNS(xmlNamespace, 'xml:space', 'preserve')
      applied++
    }
  }
  if (applied !== edits.size) throw new Error('The edits could not be matched to the original document.')
}

function verifyRuns(paragraphs: ReturnType<typeof inspectRuns>['paragraphs'], edits: ReadonlyMap<number, string>) {
  const values = new Map(paragraphs.flatMap(paragraph => paragraph.runs.map(run => [run.id, run.text] as const)))
  if (Array.from(edits).some(([id, text]) => values.get(id) !== text)) throw new Error('The updated text failed verification.')
}

export function editWordDocument(header: WordPackageHeader, edits: ReadonlyMap<number, string>,
  layouts: ReadonlyMap<number, WordLayoutEdit>, breaks: ReadonlyMap<number, WordBreakEdit>,
  storyEdits: ReadonlyMap<string, WordStoryEdit>, newStories: ReadonlyMap<string, NewWordStory> = new Map()) {
  const result = inspect(header)
  if (result.lockReason) throw new Error(result.lockReason)
  updateRuns(result.paragraphs, edits)
  for (const [index, edit] of layouts) {
    const section = result.sections[index]
    if (!section?.editable || !section.properties) {
      throw new Error('One of the selected sections does not support page layout edits.')
    }
    const geometryChanged = layoutFields.some(field => edit[field] !== undefined)
    const columnChanged = edit.columns !== undefined || edit.columnGap !== undefined || edit.customColumns !== undefined
    if (geometryChanged || columnChanged) {
      if (!section.layout) throw new Error('This section has no explicit page size and margins.')
      if (!validWordColumns({ ...section.layout, ...edit }, section.gutter, { ...section.settings, ...edit })) {
        throw new Error('Reduce the column spacing or use a wider page.')
      }
      if (geometryChanged) applyWordLayout(section.properties, section.layout, edit, section.gutter)
    }
    applySectionSettings(section.properties, section.settings, edit)
  }
  const serializer = new XMLSerializer()
  const added = newStories.size ? addWordStories(newStories, header.contentTypes ?? '', header.documentRels, header.storyNames ?? [], index => {
    const section = result.sections[index]
    if (!section || (!section.editable && (section.properties || index !== result.sections.length - 1))) {
      throw new Error('The selected section cannot have a header or footer added.')
    }
    if (!section.properties) {
      section.properties = wordElement(result.body, 'sectPr')
      result.body.append(section.properties)
    }
    return section.properties
  }, serializer) : undefined
  const inserted = result.sections.map(() => 0)
  const splitIndices = new Map<number, number>()
  let extraSections = 0
  let appliedBreaks = 0
  for (const paragraph of result.paragraphs) {
    const change = breaks.get(paragraph.id)
    if (!change) continue
    if (!paragraph.breakEditable) throw new Error('One of the selected paragraphs cannot have a break edited.')
    if (change.page !== undefined) applyPageBreak(paragraph.block, change.page)
    if (change.section !== undefined) {
      const section = result.sections[paragraph.sectionIndex]
      if (!paragraph.canSplit || !section?.properties || !Object.hasOwn(sectionStarts, change.section)) {
        throw new Error('The selected paragraph cannot start a new section.')
      }
      insertWordSection(paragraph.block, section.properties, change.section)
      inserted[paragraph.sectionIndex]++
      splitIndices.set(paragraph.id, paragraph.sectionIndex + ++extraSections)
    }
    appliedBreaks++
  }
  if (appliedBreaks !== breaks.size) throw new Error('The break edits could not be matched to the original document.')
  const updated = serializer.serializeToString(result.document)
  const verified = inspect({ ...header, main: updated })
  verifyRuns(verified.paragraphs, edits)
  let first = 0
  for (const [index, count] of inserted.entries()) {
    const edit = layouts.get(index)
    const section = verified.sections[first]
    if (edit && (layoutFields.some(field => edit[field] !== undefined && edit[field] !== section?.layout?.[field]) ||
      sectionFields.some(field => edit[field] !== undefined &&
        (!section || !sameSectionSetting(edit[field], section.settings[field]))))) {
      throw new Error('The updated page layout failed verification.')
    }
    first += count + 1
  }
  const verifiedParagraphs = new Map(verified.paragraphs.map(paragraph => [paragraph.id, paragraph]))
  for (const [id, edit] of breaks) {
    const paragraph = verifiedParagraphs.get(id)
    if (!paragraph || (edit.page !== undefined && paragraph.pageBreak !== edit.page) ||
      (edit.section !== undefined && (paragraph.sectionIndex !== splitIndices.get(id) ||
        verified.sections[paragraph.sectionIndex]?.settings.start !== edit.section))) {
      throw new Error('The updated page or section break failed verification.')
    }
  }
  const changed: Record<string, string> = added?.changes ?? {}
  if (edits.size || layouts.size || breaks.size || newStories.size) changed[documentPart] = updated
  if (added) {
    const stories = inspectStories({ ...header, documentRels: changed[documentRelationshipsPart],
      stories: { ...header.stories, ...changed } }, result.lockReason)
    for (const placement of added.placements) {
      const index = placement.section + inserted.slice(0, placement.section).reduce((sum, count) => sum + count, 0)
      const reference = getStoryReference(verified.sections[index]?.properties, placement.kind)
      const story = stories.find(item => item.name === placement.name)
      if (getStoryReferenceId(reference) !== placement.id || !story ||
        story.hasPageNumber !== placement.addPageNumber ||
        (placement.text && story.paragraphs[0]?.text !== placement.text)) {
        throw new Error('The added header or footer failed verification.')
      }
    }
  }
  if (storyEdits.size) {
    const stories = inspectStories(header, result.lockReason)
    for (const [name, edit] of storyEdits) {
      const story = stories.find(item => item.name === name)
      if (!story || story.lockReason) throw new Error('The header or footer cannot be edited safely.')
      updateRuns(story.paragraphs, edit.text)
      if (edit.addPageNumber) {
        if (story.hasPageNumber) throw new Error('This header or footer already has a page-number field.')
        appendPageNumber(story.root)
      }
      const xml = serializer.serializeToString(story.document)
      const check = parse(xml, story.kind === 'header' ? 'hdr' : 'ftr')
      verifyRuns(inspectRuns(check.root, check.ns).paragraphs, edit.text)
      if (edit.addPageNumber && !Array.from(check.root.getElementsByTagNameNS(check.ns, 'fldSimple'))
        .some(node => node.getAttributeNS(check.ns, 'instr') === ' PAGE ')) {
        throw new Error('The updated page number failed verification.')
      }
      changed[name] = xml
    }
  }
  return changed
}

