import { z } from 'zod'
import { ocrOptions } from '../ocr-engine/options.ts'

export const categories = ['Organise PDF', 'Optimise PDF', 'Convert to PDF', 'Convert from PDF', 'Edit PDF', 'PDF Security', 'OCR & scans'] as const
type Category = typeof categories[number]
export type Format = 'pdf' | 'jpg' | 'png' | 'txt' | 'zip' | 'docx'
export const mime: Record<Format, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png', txt: 'text/plain', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}
const params = {
  empty: z.object({}).strict(),
  pages: z.object({ pages: z.string().trim().min(1, 'Enter one or more page numbers.') }).strict(),
  split: z.object({ ranges: z.string().trim().default('') }).strict(),
  blank: z.object({
    after: z.coerce.number().int().nonnegative(),
    count: z.coerce.number().int().min(1).max(1000, 'Insert at most 1,000 blank pages per pass.'),
  }).strict(),
  insert: z.object({
    after: z.coerce.number().int().nonnegative(),
    pages: z.string().trim().default(''),
  }).strict(),
  rotation: z.object({ angle: z.coerce.number().pipe(z.union([z.literal(90), z.literal(180), z.literal(270)])) }).strict(),
  crop: z.object({ margin: z.coerce.number().finite().positive('Enter a margin greater than zero.') }).strict(),
  watermark: z.object({ text: z.string().trim().min(1, 'Enter watermark text.').max(120) }).strict(),
}

const position = {
  page: z.number().int().positive(), x: z.number().min(0).max(1), y: z.number().min(0).max(1),
  color: z.string().regex(/^#[a-f\d]{6}$/i),
}
const color = z.string().regex(/^#[a-f\d]{6}$/i)
const unit = z.number().min(-0.5).max(1.5)
const opacity = z.number().min(0.05).max(1).default(1)
export const pdfMark = z.discriminatedUnion('kind', [
  z.object({ ...position, kind: z.literal('text'), text: z.string().trim().min(1).max(240), size: z.number().min(6).max(96) }),
  z.object({ ...position, kind: z.literal('signature'), text: z.string().trim().min(1).max(120), size: z.number().min(6).max(96) }),
  z.object({ ...position, kind: z.literal('rectangle'), width: z.number().gt(0).max(1), height: z.number().gt(0).max(1) }),
  z.object({ ...position, kind: z.literal('highlight'), width: z.number().gt(0).max(1), height: z.number().gt(0).max(1) }),
  // Editor objects. Positions are fractions of the visible page, measured from its top-left corner as displayed.
  z.object({
    kind: z.literal('textbox'), page: position.page, x: unit, y: unit, color, opacity,
    text: z.string().min(1).max(5000), size: z.number().min(4).max(200),
    font: z.enum(['helvetica', 'times', 'courier']).default('helvetica'), bold: z.boolean().default(false), italic: z.boolean().default(false),
    sourceFont: z.object({ name: z.string().min(1).max(256), composite: z.boolean(), lines: z.array(z.string().regex(/^(?:[a-f\d]{2})*$/i).max(40000)).max(5000) }).strict().optional(),
    horizontalScale: z.number().min(0.01).max(100).default(1),
    fontData: z.instanceof(Uint8Array).refine(bytes => bytes.length > 0 && bytes.length <= 40_000_000, 'Fonts must be under 40 MB.').optional(),
  }).strict(),
  z.object({
    kind: z.literal('shape'), page: position.page, shape: z.enum(['rect', 'ellipse']), x: unit, y: unit,
    width: z.number().gt(0).max(2), height: z.number().gt(0).max(2),
    fill: color.nullable(), stroke: color.nullable(), strokeWidth: z.number().min(0).max(60), opacity, multiply: z.boolean().default(false),
  }).strict(),
  z.object({
    kind: z.literal('line'), page: position.page, x1: unit, y1: unit, x2: unit, y2: unit, color, opacity,
    strokeWidth: z.number().gt(0).max(60), arrow: z.boolean().default(false),
  }).strict(),
  z.object({
    kind: z.literal('ink'), page: position.page, color, opacity, strokeWidth: z.number().gt(0).max(80), multiply: z.boolean().default(false),
    strokes: z.array(z.array(unit).min(2).max(40_000).refine(points => points.length % 2 === 0, 'Ink points come in x, y pairs.')).min(1).max(400),
  }).strict(),
  z.object({
    kind: z.literal('image'), page: position.page, x: unit, y: unit, width: z.number().gt(0).max(2), height: z.number().gt(0).max(2),
    format: z.enum(['png', 'jpg']), data: z.instanceof(Uint8Array).refine(bytes => bytes.length > 0 && bytes.length <= 25_000_000, 'Images must be under 25 MB.'),
  }).strict(),
])
export type PdfMark = z.infer<typeof pdfMark>
/** The editor's page plan: output pages in order, each a page of the input (1-based) or a blank page, turned clockwise. */
export const editSheet = z.object({
  source: z.number().int().positive().nullable(),
  rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0),
  width: z.number().min(10).max(14_400).optional(), height: z.number().min(10).max(14_400).optional(),
}).strict()
export type EditSheet = z.infer<typeof editSheet>
/** Values typed into the PDF's own form fields, by fully qualified field name. */
export const formValue = z.object({ name: z.string().min(1).max(2000), value: z.union([z.string().max(100_000), z.boolean()]) }).strict()
export type FormValue = z.infer<typeof formValue>
export const editOptions = z.object({
  marks: z.array(pdfMark).max(5000).default([]),
  pages: z.array(editSheet).min(1, 'Leave at least one page in the PDF.').max(10_000).optional(),
  fields: z.array(formValue).max(10_000).optional(),
}).strict().refine(options => options.marks.length || options.pages || options.fields?.length, 'Make a change before saving.')

function tool(name: string, description: string, category: Category, schema = params.empty as z.ZodType, input: Format | 'scan' = 'pdf', output: Format = 'pdf', minFiles = 1, multiple = false, maxFiles = multiple ? Infinity : 1) {
  return {
    name, description, category, schema, input, output, minFiles, multiple, maxFiles,
    engine: input === 'scan' ? 'ocr' : input === 'pdf' && (output === 'jpg' || output === 'png' || output === 'txt' || output === 'docx') ? 'pdfjs' : 'pdf-lib',
    browser: 'Modern browser with module workers. Image export also requires OffscreenCanvas.',
    resources: 'Input and output buffered in memory. One job at a time.',
    progress: 'Completed files, pages or processing stages.',
    cancellation: 'Terminate worker.',
    errors: 'Typed input, unsupported, resource or processing error.',
    verification: 'Reopen PDF and count pages. Validate image signatures, text encoding and ZIP contents.',
  } as const
}

export const registry = {
  'ocr-pdf': tool('Searchable PDF (OCR)', 'Recognize scanned PDFs or images and add searchable text to a new PDF.', 'OCR & scans', ocrOptions, 'scan', 'pdf', 1, true),
  'ocr-word': tool('Scan to Word', 'Turn scanned PDFs and images into editable Word paragraphs using OCR.', 'OCR & scans', ocrOptions, 'scan', 'docx', 1, true),
  'ocr-text': tool('Scan to text', 'Recognize text in scanned PDFs or images in multiple languages.', 'OCR & scans', ocrOptions, 'scan', 'txt', 1, true),
  'ocr-tables': tool('Scan tables & layout', 'Extract approximate table rows and document layout with word positions and confidence.', 'OCR & scans', ocrOptions, 'scan', 'zip', 1, true),
  'merge-pdf': tool('Merge PDF', 'Combine multiple PDFs into one file, in the order you choose.', 'Organise PDF', params.empty, 'pdf', 'pdf', 2, true),
  'split-pdf': tool('Split PDF', 'Split a PDF into single pages or custom page groups in a ZIP download.', 'Organise PDF', params.split, 'pdf', 'zip'),
  'remove-pages': tool('Remove pages', 'Remove selected pages and download a fresh copy.', 'Organise PDF', params.pages),
  'extract-pages': tool('Extract pages', 'Save selected pages as a new PDF.', 'Organise PDF', params.pages),
  'organise-pdf': tool('Organise PDF', 'Rearrange, duplicate or remove pages in a new PDF.', 'Organise PDF', params.pages),
  'reverse-pages': tool('Reverse pages', 'Flip the order of all pages in a PDF.', 'Organise PDF'),
  'duplicate-pages': tool('Duplicate pages', 'Insert a copy immediately after each selected page.', 'Organise PDF', params.pages),
  'insert-blank-pages': tool('Insert blank pages', 'Add blank pages at a chosen position in a PDF.', 'Organise PDF', params.blank),
  'insert-pdf-pages': tool('Insert PDF pages', 'Insert all or selected pages from a second PDF.', 'Organise PDF', params.insert, 'pdf', 'pdf', 2, true, 2),
  'compress-pdf': tool('Compress PDF', 'Try lossless structural compression and see the actual size difference.', 'Optimise PDF'),
  'jpg-to-pdf': tool('JPG to PDF', 'Place each JPEG on its own page, with the original image proportions.', 'Convert to PDF', params.empty, 'jpg', 'pdf', 1, true),
  'png-to-pdf': tool('PNG to PDF', 'Combine PNG images into a PDF with one image per page.', 'Convert to PDF', params.empty, 'png', 'pdf', 1, true),
  'pdf-to-jpg': tool('PDF to JPG', 'Render every PDF page as a JPEG and download the images in a ZIP.', 'Convert from PDF', params.empty, 'pdf', 'jpg'),
  'pdf-to-png': tool('PDF to PNG', 'Render every PDF page as a PNG and download the images in a ZIP.', 'Convert from PDF', params.empty, 'pdf', 'png'),
  'pdf-to-txt': tool('PDF to TXT', 'Extract selectable text from a PDF into a plain text file.', 'Convert from PDF', params.empty, 'pdf', 'txt'),
  'pdf-to-word': tool('PDF to Word', 'Turn a PDF into an editable Word document with its text, fonts, headings, tables and images.', 'Convert from PDF', z.object({
    mode: z.enum(['document', 'layout', 'editable']).default('document'),
    dpi: z.coerce.number().pipe(z.union([z.literal(96), z.literal(144), z.literal(216)])).default(144),
  }).strict(), 'pdf', 'docx'),
  'extract-metadata': tool('Extract metadata', 'Download a report of PDF metadata and document security indicators.', 'Convert from PDF', params.empty, 'pdf', 'txt'),
  'extract-hyperlinks': tool('Extract hyperlinks', 'List the external link annotations and their page numbers in a PDF.', 'Convert from PDF', params.empty, 'pdf', 'txt'),
  'compare-pdf': tool('Compare PDF', 'Compare selectable text and page appearance with a report tied to both files.', 'PDF Security', z.object({
    includeText: z.boolean().default(false), visuals: z.boolean().default(false),
  }).strict(), 'pdf', 'txt', 2, true, 2),
  'rotate-pdf': tool('Rotate PDF', 'Turn every page clockwise by the angle you choose.', 'Edit PDF', params.rotation),
  'crop-pdf': tool('Crop PDF', 'Trim the visible margins of every page by the same amount.', 'Edit PDF', params.crop),
  'add-page-numbers': tool('Add page numbers', 'Place consecutive page numbers in the visible footer.', 'Edit PDF'),
  'add-watermark': tool('Add watermark', 'Place your own translucent text stamp on every page.', 'Edit PDF', params.watermark),
  'edit-pdf': tool('Edit PDF', 'Edit text, fill forms, draw, highlight, white out, insert images, sign, and rotate, reorder, add or delete pages.', 'Edit PDF', editOptions),
} satisfies Record<string, ReturnType<typeof tool>>

export type OperationId = keyof typeof registry
export function isOperation(value: string): value is OperationId {
  return Object.hasOwn(registry, value)
}
export const operationIds = Object.keys(registry) as OperationId[]
