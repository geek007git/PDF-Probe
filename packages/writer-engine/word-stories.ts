import { contentTypesPart, contentTypesNamespace, documentRelationshipsPart, officeRelationships, packageRelationships } from './docx-archive.ts'
import { wordAttribute, wordElement } from './word-layout.ts'

export type WordStoryKind = 'header' | 'footer'
export type NewWordStory = { section: number; kind: WordStoryKind; text: string; addPageNumber: boolean }
export const storyKinds: WordStoryKind[] = ['header', 'footer']
const strictRelationships = 'http://purl.oclc.org/ooxml/officeDocument/relationships'
const xmlNamespace = 'http://www.w3.org/XML/1998/namespace'

function readPackageXml(source: string, ns: string, name: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('Unsupported declaration in Word XML.')
  const root = new DOMParser().parseFromString(source, 'application/xml').documentElement
  if (root.namespaceURI !== ns || root.localName !== name) throw new Error('The Word package metadata could not be read.')
  return root
}

export function getStoryReference(section: Element | undefined, kind: WordStoryKind) {
  return Array.from(section?.children ?? []).find(child => child.namespaceURI === section?.namespaceURI &&
    child.localName === kind + 'Reference' && child.getAttributeNS(child.namespaceURI, 'type') === 'default')
}

export function getStoryReferenceId(reference?: Element) {
  return reference?.getAttributeNS(officeRelationships, 'id') ?? reference?.getAttributeNS(strictRelationships, 'id')
}

export function appendPageNumber(root: Element) {
  const paragraph = wordElement(root, 'p')
  const properties = wordElement(root, 'pPr')
  const alignment = wordElement(root, 'jc')
  wordAttribute(alignment, 'val', 'right')
  properties.append(alignment)
  const field = wordElement(root, 'fldSimple')
  wordAttribute(field, 'instr', ' PAGE ')
  const run = wordElement(root, 'r')
  const value = wordElement(root, 't')
  value.textContent = '1'
  run.append(value)
  field.append(run)
  paragraph.append(properties, field)
  root.append(paragraph)
}

export function addWordStories(
  requests: ReadonlyMap<string, NewWordStory>, contentTypes: string, documentRels: string | undefined,
  occupied: string[], sectionAt: (index: number) => Element, serializer: XMLSerializer,
) {
  const types = readPackageXml(contentTypes, contentTypesNamespace, 'Types')
  const relationships = readPackageXml(documentRels ?? `<Relationships xmlns="${packageRelationships}"/>`, packageRelationships, 'Relationships')
  const parts = new Set([...occupied, ...Array.from(types.children, child => child.getAttribute('PartName')?.slice(1) ?? '')].map(name => name.toLowerCase()))
  const usedIds = new Set(Array.from(relationships.children, child => child.getAttribute('Id')))
  const changes: Record<string, string> = {}
  const placements: Array<NewWordStory & { name: string; id: string }> = []
  let nextId = 1
  for (const request of requests.values()) {
    const { section, kind, text, addPageNumber } = request
    const properties = sectionAt(section)
    if (!storyKinds.includes(kind) || getStoryReference(properties, kind)) {
      throw new Error('This section already has its own header or footer of that type.')
    }
    if (/[\u0000-\u001f\ufffe\uffff]|[\ud800-\udfff]/u.test(text)) {
      throw new Error('Use printable header or footer text without tabs or line breaks.')
    }
    let number = 1
    while (parts.has(`word/${kind}${number}.xml`)) number++
    while (usedIds.has(`rId${nextId}`)) nextId++
    const target = `${kind}${number}.xml`
    const name = 'word/' + target
    const id = 'rId' + nextId
    parts.add(name)
    usedIds.add(id)
    placements.push({ ...request, name, id })

    const wordNs = properties.namespaceURI
    const relNs = wordNs?.startsWith('http://purl.oclc.org/') ? strictRelationships : officeRelationships
    const part = properties.ownerDocument.implementation.createDocument(wordNs, kind === 'header' ? 'w:hdr' : 'w:ftr')
    const root = part.documentElement
    if (text || !addPageNumber) {
      const paragraph = wordElement(root, 'p')
      const run = wordElement(root, 'r')
      const node = wordElement(root, 't')
      node.textContent = text
      node.setAttributeNS(xmlNamespace, 'xml:space', 'preserve')
      run.append(node)
      paragraph.append(run)
      root.append(paragraph)
    }
    if (addPageNumber) appendPageNumber(root)
    changes[name] = serializer.serializeToString(part)

    const relation = relationships.ownerDocument.createElementNS(packageRelationships, 'Relationship')
    relation.setAttribute('Id', id)
    relation.setAttribute('Type', relNs + '/' + kind)
    relation.setAttribute('Target', target)
    relationships.append(relation)

    const override = types.ownerDocument.createElementNS(contentTypesNamespace, 'Override')
    override.setAttribute('PartName', '/' + name)
    override.setAttribute('ContentType', `application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml`)
    types.append(override)

    const reference = wordElement(properties, kind + 'Reference')
    wordAttribute(reference, 'type', 'default')
    reference.setAttributeNS(relNs, 'r:id', id)
    const firstOther = Array.from(properties.children).find(child =>
      child.namespaceURI === wordNs && child.localName !== 'headerReference' &&
      (kind === 'header' || child.localName !== 'footerReference'))
    properties.insertBefore(reference, firstOther ?? null)
  }
  changes[documentRelationshipsPart] = serializer.serializeToString(relationships.ownerDocument)
  changes[contentTypesPart] = serializer.serializeToString(types.ownerDocument)
  return { changes, placements }
}
