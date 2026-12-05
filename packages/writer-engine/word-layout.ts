export const layoutFields = ['width', 'height', 'top', 'right', 'bottom', 'left'] as const
export type LayoutField = typeof layoutFields[number]
export type WordLayout = Record<LayoutField, number>
export const sectionStarts = { nextPage: 'Next page', continuous: 'Continuous', oddPage: 'Odd page', evenPage: 'Even page', nextColumn: 'Next column' } as const
export type SectionStart = keyof typeof sectionStarts
export const numberFormats = { decimal: '1, 2, 3', lowerRoman: 'i, ii, iii', upperRoman: 'I, II, III', lowerLetter: 'a, b, c', upperLetter: 'A, B, C' } as const
export const sectionFields = ['start', 'columns', 'columnGap', 'customColumns', 'numberStart', 'numberFormat'] as const
export type WordColumn = { width: number; gap: number }
export type WordSectionSettings = {
  start: string; columns: number | null; columnGap: number; customColumns: WordColumn[] | null
  numberStart: number | null; numberFormat: string
}
export type WordLayoutEdit = Partial<WordLayout & WordSectionSettings>
export type PageBreak = 'inherit' | 'always' | 'never'
export type WordBreakEdit = { page?: PageBreak; section?: SectionStart }

const attributes = ['w', 'h', 'top', 'right', 'bottom', 'left'] as const
const twipsPerUnit: Record<string, number> = { mm: 1440 / 25.4, cm: 1440 / 2.54, in: 1440, pt: 20, pc: 240, pi: 240 }

export function wordChild(parent: Element | undefined, name: string) {
  return Array.from(parent?.children ?? []).find(child => child.localName === name && child.namespaceURI === parent?.namespaceURI)
}

function twips(value: string | null) {
  const match = value?.match(/^(-?\d+(?:\.\d+)?)(mm|cm|in|pt|pc|pi)?$/)
  if (!match || (!match[2] && match[1].includes('.'))) return NaN
  return Math.round(Number(match[1]) * (match[2] ? twipsPerUnit[match[2]] : 1))
}

type Gutter = { field: 'top' | 'left' | 'right'; size: number }

export function validWordLayout(layout: WordLayout, gutter?: Gutter) {
  const horizontal = gutter && gutter.field !== 'top' ? gutter.size : 0
  const vertical = gutter?.field === 'top' ? gutter.size : 0
  return layoutFields.every(field => Number.isSafeInteger(layout[field]) && Math.abs(layout[field]) <= 31680) &&
    layout.left >= 0 && layout.right >= 0 &&
    layout.width > layout.left + layout.right + horizontal && layout.height > Math.abs(layout.top) + Math.abs(layout.bottom) + vertical
}

function active(element?: Element) {
  return !!element && !/^(0|false|off)$/i.test(element.getAttributeNS(element.namespaceURI, 'val') ?? '')
}

export function wordElement(context: Element, localName: string) {
  const ns = context.namespaceURI
  const prefix = context.prefix || context.lookupPrefix(ns)
  return context.ownerDocument.createElementNS(ns, prefix ? prefix + ':' + localName : localName)
}

export function wordAttribute(element: Element, name: string, value: string | number) {
  const ns = element.namespaceURI
  const prefix = element.getAttributeNodeNS(ns, name)?.prefix || element.prefix || element.lookupPrefix(ns) || 'w'
  element.setAttributeNS(ns, prefix + ':' + name, String(value))
}

function ensureProperty(parent: Element, name: string, following: readonly string[]) {
  const existing = wordChild(parent, name)
  if (existing) return existing
  const created = wordElement(parent, name)
  const next = Array.from(parent.children).find(child => child.namespaceURI === parent.namespaceURI && following.includes(child.localName))
  parent.insertBefore(created, next ?? null)
  return created
}

const afterColumns = ['formProt', 'vAlign', 'noEndnote', 'titlePg', 'textDirection', 'bidi', 'rtlGutter', 'docGrid', 'printerSettings', 'sectPrChange']
const afterNumbers = ['cols', ...afterColumns]
const afterSectionType = ['pgSz', 'pgMar', 'paperSrc', 'pgBorders', 'lnNumType', 'pgNumType', ...afterNumbers]

function readSectionSettings(properties?: Element): WordSectionSettings {
  const ns = properties?.namespaceURI ?? null
  const cols = wordChild(properties, 'cols')
  const numbers = wordChild(properties, 'pgNumType')
  const gap = twips(cols?.getAttributeNS(ns, 'space') ?? '720')
  const count = Number(cols?.getAttributeNS(ns, 'num') ?? '1')
  const start = numbers?.getAttributeNS(ns, 'start')
  const equal = !cols || !/^(0|false|off)$/i.test(cols.getAttributeNS(ns, 'equalWidth') ?? '')
  const custom = Array.from(cols?.children ?? []).filter(child => child.namespaceURI === ns && child.localName === 'col')
    .map(child => ({ width: twips(child.getAttributeNS(ns, 'w')), gap: twips(child.getAttributeNS(ns, 'space') ?? '0') }))
  const customColumns = !equal && custom.length > 0 && custom.length <= 45 && custom.every(validColumn) ? custom : null
  return {
    start: wordChild(properties, 'type')?.getAttributeNS(ns, 'val') ?? 'nextPage',
    columns: equal && Number.isInteger(count) && count >= 1 && count <= 45 && Number.isFinite(gap) && gap >= 0 ? count : customColumns?.length ?? null,
    columnGap: Number.isFinite(gap) ? gap : 720,
    customColumns,
    numberStart: start != null && /^\d+$/.test(start) && Number.isSafeInteger(Number(start)) ? Number(start) : null,
    numberFormat: numbers?.getAttributeNS(ns, 'fmt') ?? 'decimal',
  }
}

export function wordBodyWidth(layout: WordLayout, gutter: Gutter) {
  return layout.width - layout.left - layout.right - (gutter.field === 'top' ? 0 : gutter.size)
}

function validColumn(column: WordColumn) {
  return Number.isSafeInteger(column.width) && column.width > 0 && Number.isSafeInteger(column.gap) && column.gap >= 0
}

export function validWordColumns(layout: WordLayout, gutter: Gutter, settings: WordSectionSettings) {
  const { columns, columnGap, customColumns } = settings
  const bodyWidth = wordBodyWidth(layout, gutter)
  if (customColumns) return customColumns.length === columns && customColumns.length <= 45 &&
    customColumns.length > 0 && customColumns.every(validColumn) &&
    customColumns.reduce((total, column, index) => total + column.width + (index + 1 < customColumns.length ? column.gap : 0), 0) <= bodyWidth
  return columns === null || (Number.isInteger(columns) && columns >= 1 && columns <= 45 &&
    Number.isSafeInteger(columnGap) && columnGap >= 0 && columnGap <= 31680 && (columns - 1) * columnGap < bodyWidth)
}

export function readWordSections(body: Element, lockReason: string | undefined, settings?: Element) {
  const sections: { properties?: Element; blocks: Element[]; layout?: WordLayout; settings: WordSectionSettings; gutter: Gutter; editable: boolean }[] = []
  const ns = body.namespaceURI
  let blocks: Element[] = []
  function finish(properties?: Element, trackedParagraph = false) {
    const size = wordChild(properties, 'pgSz')
    const margins = wordChild(properties, 'pgMar')
    const values = layoutFields.map((field, index) => [
      field, twips((index < 2 ? size : margins)?.getAttributeNS(ns, attributes[index]) ?? null),
    ])
    const layout = Object.fromEntries(values) as WordLayout
    const gutter: Gutter = {
      field: active(wordChild(settings, 'gutterAtTop')) ? 'top' : active(wordChild(properties, 'rtlGutter')) ? 'right' : 'left',
      size: twips(margins?.getAttributeNS(ns, 'gutter') ?? '0'),
    }
    const valid = gutter.size >= 0 && validWordLayout(layout, gutter)
    sections.push({ properties, blocks, gutter, settings: readSectionSettings(properties), layout: valid ? layout : undefined,
      editable: !!properties && !lockReason && !trackedParagraph && !wordChild(properties, 'sectPrChange') })
    blocks = []
  }
  for (const block of body.children) {
    if (block.namespaceURI === ns && block.localName === 'sectPr') {
      finish(block)
      continue
    }
    blocks.push(block)
    if (block.namespaceURI === ns && block.localName === 'p') {
      const properties = wordChild(block, 'pPr')
      const section = wordChild(properties, 'sectPr')
      if (section) finish(section, !!wordChild(properties, 'pPrChange'))
    }
  }
  if (blocks.length || !sections.length || sections.at(-1)?.properties?.parentElement !== body) finish()
  return sections
}

export function applyWordLayout(properties: Element, original: WordLayout, edit: WordLayoutEdit, gutter: Gutter) {
  const next = { ...original, ...edit }
  const size = wordChild(properties, 'pgSz')!
  const margins = wordChild(properties, 'pgMar')!
  const ns = properties.namespaceURI
  if (!validWordLayout(next, gutter)) {
    throw new Error('Page dimensions and margins must leave room for content and any existing gutter.')
  }
  for (const [index, field] of layoutFields.entries()) {
    if (next[field] === original[field]) continue
    const element = index < 2 ? size : margins
    const name = attributes[index]
    const attribute = element.getAttributeNodeNS(ns, name)!
    attribute.value = String(next[field])
  }
  if (next.width !== original.width || next.height !== original.height) {
    const attribute = size.getAttributeNodeNS(ns, 'orient')
    const orientation = next.width > next.height ? 'landscape' : 'portrait'
    if (attribute) attribute.value = orientation
    else {
      const prefix = size.getAttributeNodeNS(ns, 'w')!.prefix
      size.setAttributeNS(ns, prefix + ':orient', orientation)
    }
  }
}

export function sameSectionSetting(first: WordSectionSettings[keyof WordSectionSettings], second: WordSectionSettings[keyof WordSectionSettings]) {
  if (Array.isArray(first) && Array.isArray(second)) return first.length === second.length &&
    first.every((column, index) => column.width === second[index].width && column.gap === second[index].gap)
  return first === second
}

export function applySectionSettings(properties: Element, original: WordSectionSettings, edit: WordLayoutEdit) {
  if (edit.start !== undefined) {
    if (!Object.hasOwn(sectionStarts, edit.start)) throw new Error('Choose a supported section break.')
    wordAttribute(ensureProperty(properties, 'type', afterSectionType), 'val', edit.start)
  }
  if (edit.columns !== undefined || edit.columnGap !== undefined || edit.customColumns !== undefined) {
    const next = { ...original, ...edit }
    if (next.columns === null) throw new Error('Choose a supported column layout.')
    const columns = ensureProperty(properties, 'cols', afterColumns)
    if (edit.columns !== undefined || edit.customColumns !== undefined) wordAttribute(columns, 'num', next.columns)
    if (edit.columnGap !== undefined) wordAttribute(columns, 'space', edit.columnGap)
    if (edit.customColumns !== undefined) {
      wordAttribute(columns, 'equalWidth', next.customColumns ? '0' : '1')
      const oldColumns = Array.from(columns.children).filter(child => child.namespaceURI === columns.namespaceURI && child.localName === 'col')
      const before = oldColumns.at(-1)?.nextSibling ?? null
      oldColumns.forEach(column => column.remove())
      for (const [index, column] of (next.customColumns ?? []).entries()) {
        const element = wordElement(columns, 'col')
        wordAttribute(element, 'w', column.width)
        if (column.gap || index + 1 < next.columns) wordAttribute(element, 'space', column.gap)
        columns.insertBefore(element, before)
      }
    }
  }
  if (edit.numberStart !== undefined || edit.numberFormat !== undefined) {
    const numbers = ensureProperty(properties, 'pgNumType', afterNumbers)
    if (edit.numberStart === null) numbers.removeAttributeNS(numbers.namespaceURI, 'start')
    else if (edit.numberStart !== undefined) {
      if (!Number.isSafeInteger(edit.numberStart) || edit.numberStart < 0 || edit.numberStart > 32767) {
        throw new Error('Enter a starting page number from 0 to 32767.')
      }
      wordAttribute(numbers, 'start', edit.numberStart)
    }
    if (edit.numberFormat !== undefined) {
      if (!Object.hasOwn(numberFormats, edit.numberFormat)) throw new Error('Choose a supported page number format.')
      wordAttribute(numbers, 'fmt', edit.numberFormat)
    }
    if (!numbers.attributes.length) numbers.remove()
  }
}

export function readPageBreak(paragraph: Element): PageBreak {
  const element = wordChild(wordChild(paragraph, 'pPr'), 'pageBreakBefore')
  return element ? active(element) ? 'always' : 'never' : 'inherit'
}

export function applyPageBreak(paragraph: Element, mode: PageBreak) {
  const existing = wordChild(paragraph, 'pPr')
  if (mode === 'inherit') {
    wordChild(existing, 'pageBreakBefore')?.remove()
    return
  }
  const properties = existing ?? wordElement(paragraph, 'pPr')
  if (!existing) paragraph.prepend(properties)
  const firstLaterProperty = Array.from(properties.children).find(child =>
    child.namespaceURI === properties.namespaceURI && !['pStyle', 'keepNext', 'keepLines', 'pageBreakBefore'].includes(child.localName))
  const pageBreak = wordChild(properties, 'pageBreakBefore') ?? wordElement(properties, 'pageBreakBefore')
  if (!pageBreak.parentElement) properties.insertBefore(pageBreak, firstLaterProperty ?? null)
  wordAttribute(pageBreak, 'val', mode === 'always' ? '1' : '0')
}

export function insertWordSection(paragraph: Element, section: Element, start: SectionStart) {
  const preceding = paragraph.previousElementSibling
  const precedingProperties = preceding && wordChild(preceding, 'pPr')
  const usePreceding = preceding?.namespaceURI === paragraph.namespaceURI && preceding?.localName === 'p' &&
    !wordChild(precedingProperties || undefined, 'sectPr') && !wordChild(precedingProperties || undefined, 'pPrChange')
  const boundary = usePreceding && preceding ? preceding : wordElement(paragraph, 'p')
  const properties = wordChild(boundary, 'pPr') ?? wordElement(boundary, 'pPr')
  if (!properties.parentElement) boundary.prepend(properties)
  properties.append(section.cloneNode(true))
  if (!boundary.parentElement) paragraph.before(boundary)
  wordAttribute(ensureProperty(section, 'type', afterSectionType), 'val', start)
  const numbers = wordChild(section, 'pgNumType')
  numbers?.removeAttributeNS(section.namespaceURI, 'start')
  if (numbers && !numbers.attributes.length) numbers.remove()
}
