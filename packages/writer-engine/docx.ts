import { strFromU8, unzipSync } from 'fflate'
import { cleanContent } from './content.ts'
import { documentPart as main, escapeWordText as xml, packDocx, wordNamespace as word, xmlHeader as header } from './docx-archive.ts'

const strictWord = 'http://purl.oclc.org/ooxml/wordprocessingml/main'
const textRun = (text: string, style = '') => `<w:r>${style ? '<w:rPr>' + style + '</w:rPr>' : ''}<w:t xml:space="preserve">${xml(text)}</w:t></w:r>`
const tags: Record<string, string> = { B: '<w:b/>', STRONG: '<w:b/>', I: '<w:i/>', EM: '<w:i/>', U: '<w:u w:val="single"/>', S: '<w:strike/>', STRIKE: '<w:strike/>' }

function runs(node: Node, style = ''): string {
  if (node.nodeType === Node.TEXT_NODE) return textRun(node.textContent ?? '', style)
  if (!(node instanceof HTMLElement)) return ''
  if (node.tagName === 'BR') return '<w:r><w:br/></w:r>'
  const mark = tags[node.tagName]
  return Array.from(node.childNodes, child => runs(child, mark && !style.includes(mark) ? style + mark : style)).join('')
}

function paragraphs(root: HTMLElement): string {
  let result = ''
  let pending = ''
  const flush = () => { if (pending) { result += '<w:p>' + pending + '</w:p>'; pending = '' } }
  for (const node of Array.from(root.childNodes)) {
    const tag = node instanceof HTMLElement ? node.tagName : ''
    if (node instanceof HTMLTableElement) {
      flush()
      const rows = Array.from(node.rows)
      const columns = rows.reduce((max, row) => Math.max(max, row.cells.length), 0)
      if (!columns) continue
      result += '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr><w:tblGrid>' +
        '<w:gridCol w:w="1800"/>'.repeat(columns) + '</w:tblGrid>' +
        rows.map(row => '<w:tr>' + Array.from(row.cells, cell => '<w:tc>' + (paragraphs(cell) || '<w:p/>') + '</w:tc>').join('') + '</w:tr>').join('') + '</w:tbl>'
    } else if (node instanceof HTMLElement && tag === 'DIV' && Array.from(node.children).some(child => /^(P|DIV|H[1-3]|TABLE|UL|OL)$/.test(child.tagName))) {
      flush()
      result += paragraphs(node)
    } else if (node instanceof HTMLElement && /^(P|DIV|H[1-3]|BLOCKQUOTE|LI)$/.test(tag)) {
      flush()
      const properties = /^H/.test(tag) ? `<w:pPr><w:pStyle w:val="Heading${tag[1]}"/></w:pPr>` : ''
      result += '<w:p>' + properties + runs(node) + '</w:p>'
    } else if (node instanceof HTMLElement && (tag === 'UL' || tag === 'OL')) {
      flush()
      Array.from(node.children).forEach((item, index) => {
        if (item.tagName === 'LI') result += '<w:p>' + textRun(tag === 'OL' ? `${index + 1}. ` : '• ') + runs(item) + '</w:p>'
      })
    } else {
      pending += runs(node)
    }
  }
  flush()
  return result
}

export function createDocx(html: string) {
  const body = paragraphs(cleanContent(html)) || '<w:p/>'
  const styles = ['Heading1', 'Heading2', 'Heading3'].map((id, index) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="heading ${index + 1}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="${index}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${[40, 32, 26][index]}"/></w:rPr></w:style>`).join('')
  const members = {
    '[Content_Types].xml': `${header}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`,
    '_rels/.rels': `${header}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    [main]: `${header}<w:document xmlns:w="${word}"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    'word/_rels/document.xml.rels': `${header}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'word/styles.xml': `${header}<w:styles xmlns:w="${word}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${styles}</w:styles>`,
  }
  return packDocx(members)
}

export function openDocx(bytes: Uint8Array) {
  // Only read the main document, leaving attachments, macros and relationships unused.
  const contents = unzipSync(bytes, { filter(entry) {
    if (entry.name !== main) return false
    if (entry.originalSize > 16 * 1024 * 1024) throw new Error('The expanded Word document is too large for this editor.')
    return true
  } })
  if (!contents[main]) throw new Error('This file does not contain a supported Word document.')
  const source = strFromU8(contents[main])
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('Unsupported XML declarations in the Word document.')
  const parsed = new DOMParser().parseFromString(source, 'application/xml')
  const ns = parsed.documentElement.namespaceURI
  if (ns !== word && ns !== strictWord) throw new Error('The Word document could not be read.')
  const body = parsed.getElementsByTagNameNS(ns, 'body')[0]
  if (!body) throw new Error('The Word document is missing its body.')
  const rendered = renderWordBlocks(Array.from(body.children), ns)
  const notes = new Set(rendered.omitted)
  for (const [name, label] of [['headerReference', 'headers'], ['footerReference', 'footers']]) {
    if (body.getElementsByTagNameNS(ns, name).length) notes.add(label)
  }
  return { output: rendered.output, omitted: Array.from(notes) }
}

function renderWordBlocks(blocks: Element[], ns: string) {
  const output = document.createElement('div')
  const notes = new Set<string>()
  const kids = (parent: Element, name: string) => Array.from(parent.children).filter(el => el.namespaceURI === ns && el.localName === name)
  const first = (parent: Element | undefined, name: string) => parent ? kids(parent, name)[0] : undefined
  const val = (element?: Element) => element?.getAttributeNS(ns, 'val') ?? ''
  const active = (element?: Element) => !!element && !/^(0|false|off|none)$/.test(val(element))
  function paragraph(element: Element) {
    const properties = first(element, 'pPr')
    const style = /^heading([1-3])$/i.exec(val(first(properties, 'pStyle')))
    const paragraph = document.createElement(style ? 'h' + style[1] : 'p')
    if (first(properties, 'numPr')) notes.add('list numbering')
    for (const run of Array.from(element.children).flatMap(child => {
      if (child.namespaceURI !== ns) return []
      if (child.localName === 'hyperlink') return kids(child, 'r')
      return child.localName === 'r' ? [child] : []
    })) {
      let wrapper = document.createDocumentFragment() as DocumentFragment | HTMLElement
      const section = wrapper
      const formatting = first(run, 'rPr')
      for (const [name, tag] of [['b', 'strong'], ['i', 'em'], ['u', 'u'], ['strike', 's']]) {
        if (!active(first(formatting, name))) continue
        const mark = document.createElement(tag)
        wrapper.append(mark)
        wrapper = mark
      }
      for (const child of Array.from(run.children)) {
        if (child.namespaceURI !== ns) continue
        if (child.localName === 't') wrapper.append(document.createTextNode(child.textContent ?? ''))
        if (child.localName === 'br' || child.localName === 'cr') wrapper.append(document.createElement('br'))
        if (child.localName === 'tab') wrapper.append(document.createTextNode('\t'))
      }
      paragraph.append(section)
    }
    if (!paragraph.hasChildNodes()) paragraph.append(document.createElement('br'))
    return paragraph
  }
  for (const element of blocks) {
    if (element.namespaceURI !== ns) continue
    for (const [name, label] of [['drawing', 'images and drawings'], ['ins', 'tracked changes'], ['del', 'tracked changes'], ['fldChar', 'fields'], ['fldSimple', 'fields']]) {
      if (element.getElementsByTagNameNS(ns, name).length) notes.add(label)
    }
    if (element.localName === 'p') output.append(paragraph(element))
    else if (element.localName === 'tbl') {
      const table = document.createElement('table')
      for (const row of kids(element, 'tr')) {
        const tr = table.insertRow()
        for (const cell of kids(row, 'tc')) {
          const td = tr.insertCell()
          if (first(first(cell, 'tcPr'), 'gridSpan') || first(first(cell, 'tcPr'), 'vMerge')) notes.add('merged cells')
          td.append(...kids(cell, 'p').map(paragraph))
        }
      }
      output.append(table)
    } else if (element.localName !== 'sectPr') notes.add('unsupported document objects')
  }
  return { output, omitted: Array.from(notes) }
}
