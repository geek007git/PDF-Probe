/** Writes the flowing content rebuilt from a PDF as an editable Word document. */
import { escapeWordText, officeRelationships, packageRelationships, packDocx, wordNamespace, xmlHeader } from './docx-archive.ts'
import { wordPageDimensions } from './pdf-docx.ts'
import type { Block, FlowDocument, FlowPage, Paragraph, Picture, Run, Table } from '../pdf-engine/word-flow.ts'

const drawingNs = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const pictureNs = 'http://schemas.openxmlformats.org/drawingml/2006/picture'
const positionNs = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing'
const tw = (pt: number) => Math.max(0, Math.round(pt * 20))
const emu = (pt: number) => Math.max(1, Math.round(pt * 12700))

class Writer {
  links = new Map<string, string>()
  drawings = 0
  private doc: FlowDocument
  constructor(doc: FlowDocument) { this.doc = doc }

  link(url: string) {
    let id = this.links.get(url)
    if (!id) { id = `rIdLink${this.links.size + 1}`; this.links.set(url, id) }
    return id
  }

  run(run: Run) {
    const { font, size } = this.doc
    const props = (run.font !== font ? `<w:rFonts w:ascii="${escapeWordText(run.font)}" w:hAnsi="${escapeWordText(run.font)}" w:cs="${escapeWordText(run.font)}" w:eastAsia="${escapeWordText(run.font)}"/>` : '') +
      (run.bold ? '<w:b/><w:bCs/>' : '') + (run.italic ? '<w:i/><w:iCs/>' : '') +
      (run.color !== '000000' ? `<w:color w:val="${run.color}"/>` : '') +
      (run.size !== size ? `<w:sz w:val="${Math.round(run.size * 2)}"/><w:szCs w:val="${Math.round(run.size * 2)}"/>` : '') +
      (run.script ? `<w:vertAlign w:val="${run.script}"/>` : '') + (run.rtl ? '<w:rtl/>' : '')
    const text = run.text.split('\t').map(part => part ? `<w:t xml:space="preserve">${escapeWordText(part)}</w:t>` : '').join('<w:tab/>')
    const xml = `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${text}</w:r>`
    return run.field ? `<w:fldSimple w:instr=" ${run.field === 'page' ? 'PAGE' : 'NUMPAGES'} ">${xml}</w:fldSimple>` : xml
  }

  runs(runs: Run[]) {
    let out = ''
    for (let i = 0; i < runs.length;) {
      const url = runs[i].link
      if (!url) { out += this.run(runs[i++]); continue }
      let inner = ''
      while (i < runs.length && runs[i].link === url) inner += this.run(runs[i++])
      out += `<w:hyperlink r:id="${this.link(url)}" w:history="1">${inner}</w:hyperlink>`
    }
    return out
  }

  paragraph(p: Paragraph, extra = '') {
    const style = p.heading !== undefined ? `<w:pStyle w:val="Heading${p.heading + 1}"/>` : ''
    const tabs = p.tabs.length ? `<w:tabs>${p.tabs.map(tab => `<w:tab w:val="${tab.align}" w:pos="${tw(tab.pos)}"/>`).join('')}</w:tabs>` : ''
    const spacing = `<w:spacing w:before="${tw(p.before)}" w:after="0" ${p.line ? `w:line="${Math.max(20, tw(p.line))}" w:lineRule="exact"` : 'w:line="240" w:lineRule="auto"'}/>`
    const indent = p.left || p.right || p.firstLine
      ? `<w:ind w:left="${tw(p.left)}" w:right="${tw(p.right)}"${p.firstLine < 0 ? ` w:hanging="${tw(-p.firstLine)}"` : p.firstLine > 0 ? ` w:firstLine="${tw(p.firstLine)}"` : ''}/>` : ''
    const align = p.rtl ? (p.align === 'center' ? 'center' : p.align === 'both' ? 'both' : '') : p.align === 'left' ? '' : p.align
    return `<w:p><w:pPr>${style}<w:widowControl w:val="0"/>${p.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${p.shade}"/>` : ''}${tabs}` +
      `${p.rtl ? '<w:bidi/>' : ''}${spacing}${indent}${align ? `<w:jc w:val="${align}"/>` : ''}</w:pPr>${extra}${this.runs(p.runs)}</w:p>`
  }

  graphic(media: number, width: number, height: number) {
    const id = ++this.drawings
    return `<wp:extent cx="${emu(width)}" cy="${emu(height)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>` +
      `<wp:docPr id="${id}" name="Picture ${id}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
      `<a:graphic><a:graphicData uri="${pictureNs}"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="image${media + 1}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="rIdMedia${media + 1}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(width)}" cy="${emu(height)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`
  }

  picture(p: Picture) {
    const drawing = `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">${this.graphic(p.media, p.width, p.height)}</wp:inline></w:drawing></w:r>`
    return `<w:p><w:pPr><w:widowControl w:val="0"/><w:spacing w:before="${tw(p.before)}" w:after="0" w:line="240" w:lineRule="auto"/>` +
      `${p.left ? `<w:ind w:left="${tw(p.left)}"/>` : ''}${p.align === 'center' ? '<w:jc w:val="center"/>' : ''}</w:pPr>${drawing}</w:p>`
  }

  table(t: Table) {
    const total = t.widths.reduce((a, b) => a + b, 0)
    const edge = (name: string) => t.borders ? `<w:${name} w:val="single" w:sz="4" w:space="0" w:color="000000"/>` : `<w:${name} w:val="none" w:sz="0" w:space="0" w:color="auto"/>`
    const rows = t.rows.map((row, r) => `<w:tr><w:trPr><w:trHeight w:val="${tw(t.heights[r] ?? 0)}" w:hRule="atLeast"/></w:trPr>${row.map((cell, c) =>
      `<w:tc><w:tcPr><w:tcW w:w="${tw(t.widths[c])}" w:type="dxa"/>${t.shades[r]?.[c] ? `<w:shd w:val="clear" w:color="auto" w:fill="${t.shades[r][c]}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr>${cell.length ? cell.map(p => this.paragraph(p)).join('') : '<w:p><w:pPr><w:spacing w:after="0"/></w:pPr></w:p>'}</w:tc>`).join('')}</w:tr>`).join('')
    return `<w:tbl><w:tblPr><w:tblW w:w="${tw(total)}" w:type="dxa"/><w:tblInd w:w="${tw(t.left)}" w:type="dxa"/>` +
      `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(edge).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/>` +
      `<w:tblCellMar><w:top w:w="15" w:type="dxa"/><w:left w:w="${tw(t.inset)}" w:type="dxa"/><w:bottom w:w="15" w:type="dxa"/><w:right w:w="${tw(t.inset)}" w:type="dxa"/></w:tblCellMar>` +
      `<w:tblLook w:val="0000" w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="1" w:noVBand="1"/></w:tblPr>` +
      `<w:tblGrid>${t.widths.map(w => `<w:gridCol w:w="${tw(w)}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`
  }

  /** A paragraph one point high, used for spacing, page backdrops and section ends. */
  spacer(height: number, inside = '', content = '') {
    return `<w:p><w:pPr><w:widowControl w:val="0"/><w:spacing w:before="0" w:after="0" w:line="${Math.max(20, tw(height))}" w:lineRule="exact"/>${inside}</w:pPr>${content}</w:p>`
  }

  blocks(blocks: Block[]) {
    let out = ''
    let previous: Block | undefined
    for (const block of blocks) {
      if (block.kind === 'table') {
        // A table cannot carry space above it, and two tables in a row would merge.
        if (block.before >= 1 || previous?.kind === 'table') out += this.spacer(Math.max(1, block.before))
        out += this.table(block)
      } else out += block.kind === 'picture' ? this.picture(block) : this.paragraph(block)
      previous = block
    }
    return out
  }

  section(page: FlowPage, number: number, columns: FlowPage['sections'][number]['columns'], first: boolean) {
    const size = wordPageDimensions(page.width, page.height, number)
    const { top, right, bottom, left, header, footer } = page.margins
    const references = (this.doc.header ? '<w:headerReference w:type="default" r:id="rIdHeader"/>' : '') + (this.doc.footer ? '<w:footerReference w:type="default" r:id="rIdFooter"/>' : '')
    const cols = columns
      ? `<w:cols w:num="2" w:space="${tw(columns.space)}" w:equalWidth="0"><w:col w:w="${tw(columns.widths[0])}" w:space="${tw(columns.space)}"/><w:col w:w="${tw(columns.widths[1])}"/></w:cols>`
      : '<w:cols w:space="720"/>'
    return `<w:sectPr>${references}<w:type w:val="${first ? 'nextPage' : 'continuous'}"/><w:pgSz w:w="${size.width}" w:h="${size.height}"${page.width > page.height ? ' w:orient="landscape"' : ''}/>` +
      `<w:pgMar w:top="${tw(top)}" w:right="${tw(right)}" w:bottom="${tw(bottom)}" w:left="${tw(left)}" w:header="${tw(header)}" w:footer="${tw(footer)}" w:gutter="0"/>${cols}</w:sectPr>`
  }

  backdrop(media: number, x: number, y: number, width: number, height: number) {
    const id = this.drawings + 1
    return `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${id}" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1">` +
      `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${Math.round(x * 12700)}</wp:posOffset></wp:positionH>` +
      `<wp:positionV relativeFrom="page"><wp:posOffset>${Math.round(y * 12700)}</wp:posOffset></wp:positionV>` +
      `${this.graphic(media, width, height).replace(/^<wp:extent[^>]*\/><wp:effectExtent[^>]*\/>/, match => match + '<wp:wrapNone/>')}</wp:anchor></w:drawing></w:r>`
  }

  body() {
    let out = ''
    let finalSection = ''
    this.doc.pages.forEach((page, index) => {
      const number = index + 1
      const lastPage = index === this.doc.pages.length - 1
      if (page.backdrops.length) out += this.spacer(1, '', page.backdrops.map(b => this.backdrop(b.media, b.x, b.y, b.width, b.height)).join(''))
      page.sections.forEach((section, s) => {
        const [first, second] = section.blocks
        out += this.blocks(first ?? [])
        if (section.columns && second) {
          // The column break goes at the start of the right column's first paragraph, so both columns start level.
          const [head, ...rest] = second ?? []
          const columnBreak = '<w:r><w:br w:type="column"/></w:r>'
          out += head?.kind === 'paragraph' ? this.paragraph(head, columnBreak) + this.blocks(rest) : this.spacer(1, '', columnBreak) + this.blocks(second ?? [])
        }
        const properties = this.section(page, number, section.columns, s === 0)
        if (lastPage && s === page.sections.length - 1) finalSection = properties
        else out += this.spacer(1, properties)
      })
    })
    return out + finalSection
  }
}

export function flowWord(doc: FlowDocument) {
  const writer = new Writer(doc)
  const body = writer.body()
  const font = escapeWordText(doc.font)
  const headings = [0, 1, 2].map(level => `<w:style w:type="paragraph" w:styleId="Heading${level + 1}"><w:name w:val="heading ${level + 1}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="${level}"/></w:pPr></w:style>`).join('')
  const types = new Set(doc.media.map(item => item.type))
  const namespaces = `xmlns:w="${wordNamespace}" xmlns:r="${officeRelationships}" xmlns:wp="${positionNs}" xmlns:a="${drawingNs}" xmlns:pic="${pictureNs}"`
  const running: Record<string, string> = {}
  if (doc.header) running['word/header1.xml'] = `${xmlHeader}<w:hdr ${namespaces}>${writer.paragraph(doc.header.paragraph)}</w:hdr>`
  if (doc.footer) running['word/footer1.xml'] = `${xmlHeader}<w:ftr ${namespaces}>${writer.paragraph(doc.footer.paragraph)}</w:ftr>`
  const parts: Record<string, string | Uint8Array> = {
    '[Content_Types].xml': `${xmlHeader}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
      `${types.has('png') ? '<Default Extension="png" ContentType="image/png"/>' : ''}${types.has('jpeg') ? '<Default Extension="jpeg" ContentType="image/jpeg"/>' : ''}` +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
      (doc.header ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : '') +
      (doc.footer ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : '') + '</Types>',
    ...running,
    '_rels/.rels': `${xmlHeader}<Relationships xmlns="${packageRelationships}"><Relationship Id="rId1" Type="${officeRelationships}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/document.xml': `${xmlHeader}<w:document ${namespaces}><w:body>${body}</w:body></w:document>`,
    'word/styles.xml': `${xmlHeader}<w:styles xmlns:w="${wordNamespace}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}" w:eastAsia="${font}"/>` +
      `<w:sz w:val="${Math.round(doc.size * 2)}"/><w:szCs w:val="${Math.round(doc.size * 2)}"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
      `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${headings}` +
      `<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>` +
      `<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`,
    'word/settings.xml': `${xmlHeader}<w:settings xmlns:w="${wordNamespace}"><w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`,
  }
  const relationships = [
    `<Relationship Id="rIdStyles" Type="${officeRelationships}/styles" Target="styles.xml"/>`,
    `<Relationship Id="rIdSettings" Type="${officeRelationships}/settings" Target="settings.xml"/>`,
    ...(doc.header ? [`<Relationship Id="rIdHeader" Type="${officeRelationships}/header" Target="header1.xml"/>`] : []),
    ...(doc.footer ? [`<Relationship Id="rIdFooter" Type="${officeRelationships}/footer" Target="footer1.xml"/>`] : []),
    ...doc.media.map((item, index) => `<Relationship Id="rIdMedia${index + 1}" Type="${officeRelationships}/image" Target="media/image${index + 1}.${item.type}"/>`),
    ...[...writer.links].map(([url, id]) => `<Relationship Id="${id}" Type="${officeRelationships}/hyperlink" Target="${escapeWordText(url)}" TargetMode="External"/>`),
  ]
  parts['word/_rels/document.xml.rels'] = `${xmlHeader}<Relationships xmlns="${packageRelationships}">${relationships.join('')}</Relationships>`
  doc.media.forEach((item, index) => { parts[`word/media/image${index + 1}.${item.type}`] = item.bytes })
  return packDocx(parts)
}
