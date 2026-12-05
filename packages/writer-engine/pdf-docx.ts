import { documentPart, escapeWordText, officeRelationships, packageRelationships, packDocx, wordNamespace, xmlHeader } from './docx-archive.ts'
import { hasSignature, JobError } from '../pdf-engine/input.ts'

type PageDimensions = { width: number; height: number }
type VisualPage = PageDimensions & { image: Uint8Array }
type TextPage = PageDimensions & { text: string }

const drawing = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const picture = 'http://schemas.openxmlformats.org/drawingml/2006/picture'
const position = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing'
const minimumTwips = 144
const maximumTwips = 31680

export function wordPageDimensions(width: number, height: number, page: number): PageDimensions {
  const dimensions = { width: Math.round(width * 20), height: Math.round(height * 20) }
  if (Object.values(dimensions).some(value => !Number.isInteger(value) || value < minimumTwips || value > maximumTwips)) {
    throw new JobError('unsupported', `Page ${page} is outside Word’s supported page dimensions. Its original size cannot be preserved.`)
  }
  return dimensions
}

function section(page: PageDimensions, margin: number) {
  return `<w:sectPr><w:type w:val="nextPage"/><w:pgSz w:w="${page.width}" w:h="${page.height}"${page.width > page.height ? ' w:orient="landscape"' : ''}/>` +
    `<w:pgMar w:top="${margin}" w:right="${margin}" w:bottom="${margin}" w:left="${margin}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>`
}

function fullPageImage(page: VisualPage, number: number) {
  const cx = page.width * 635
  const cy = page.height * 635
  const label = `Original PDF page ${number}`
  return `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="0" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">
    <wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV>
    <wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>
    <wp:docPr id="${number}" name="PDF page ${number}" descr="${label}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>
    <a:graphic><a:graphicData uri="${picture}"><pic:pic>
      <pic:nvPicPr><pic:cNvPr id="${number}" name="page-${number}.png"/><pic:cNvPicPr/></pic:nvPicPr>
      <pic:blipFill><a:blip r:embed="rIdImage${number}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
      <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
    </pic:pic></a:graphicData></a:graphic>
  </wp:anchor></w:drawing></w:r>`
}

function documentBody(body: string, images: VisualPage[] = []) {
  const parts: Record<string, string | Uint8Array> = {
    '[Content_Types].xml': `${xmlHeader}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${images.length ? '<Default Extension="png" ContentType="image/png"/>' : ''}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    '_rels/.rels': `${xmlHeader}<Relationships xmlns="${packageRelationships}"><Relationship Id="rId1" Type="${officeRelationships}/officeDocument" Target="word/document.xml"/></Relationships>`,
    [documentPart]: `${xmlHeader}<w:document xmlns:w="${wordNamespace}" xmlns:r="${officeRelationships}" xmlns:wp="${position}" xmlns:a="${drawing}" xmlns:pic="${picture}"><w:body>${body}</w:body></w:document>`,
  }
  if (images.length) {
    parts['word/_rels/document.xml.rels'] = `${xmlHeader}<Relationships xmlns="${packageRelationships}">${images.map((_, index) =>
      `<Relationship Id="rIdImage${index + 1}" Type="${officeRelationships}/image" Target="media/page-${index + 1}.png"/>`).join('')}</Relationships>`
    for (const [index, page] of images.entries()) {
      if (!hasSignature(page.image, 'png')) throw new JobError('processing', 'A rendered page image could not be verified.')
      parts[`word/media/page-${index + 1}.png`] = page.image
    }
  }
  return packDocx(parts)
}

export function visualWord(pages: VisualPage[]) {
  const last = pages.at(-1)
  if (!last) throw new JobError('input', 'This PDF has no pages.')
  const body = pages.map((page, index) => {
    const boundary = index < pages.length - 1 ? section(page, 0) : ''
    return `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${boundary}</w:pPr>${fullPageImage(page, index + 1)}</w:p>`
  }).join('')
  return documentBody(body + section(last, 0), pages)
}

export function editableWord(pages: TextPage[]) {
  if (!pages.some(page => page.text.trim())) {
    throw new JobError('unsupported', 'No selectable text was found. Use Preserve layout for an image-based Word copy.')
  }
  const margin = (page: TextPage) => Math.min(1080, Math.floor(Math.min(page.width, page.height) / 8))
  let body = ''
  for (const [index, page] of pages.entries()) {
    const lines = page.text.split('\n')
    const lastPage = index === pages.length - 1
    for (const [row, line] of lines.entries()) {
      const boundary = !lastPage && row === lines.length - 1 ? section(page, margin(page)) : ''
      const run = line ? `<w:r><w:t xml:space="preserve">${escapeWordText(line)}</w:t></w:r>` : ''
      body += `<w:p><w:pPr><w:spacing w:after="0"/>${boundary}</w:pPr>${run}</w:p>`
    }
    if (lastPage) body += section(page, margin(page))
  }
  return documentBody(body)
}
