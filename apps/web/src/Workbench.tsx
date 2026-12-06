import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, CheckCircle2, Download, FileText, ShieldCheck, X } from 'lucide-react'
import { mime, registry } from '../../../packages/operation-registry/index'
import type { OperationId } from '../../../packages/operation-registry/index'
import { submit } from '../../../packages/worker-runtime/client'
import type { Result } from '../../../packages/worker-runtime/protocol'
import { Upload } from './Upload'
import { ShareOutput } from './ShareOutput'
import { DownloadOutput } from './DownloadOutput'
import { ocrLanguages } from '../../../packages/ocr-engine/options'

const Preview = lazy(() => import('./Preview'))
const formats = { pdf: '.pdf', jpg: '.jpg,.jpeg', png: '.png', zip: '.zip', txt: '.txt', docx: '.docx', scan: '.pdf,.jpg,.jpeg,.png' }
function size(bytes: number) {
  return bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(2)} MB`
}
const pageTools = ['remove-pages', 'extract-pages', 'organise-pdf', 'duplicate-pages']

export default function Workbench({ id, initialFiles, onSuccess }: { id: OperationId; initialFiles: File[]; onSuccess: () => void }) {
  const tool = registry[id]
  const [files, setFiles] = useState(initialFiles)
  const [options, setOptions] = useState<Record<string, unknown>>(() => {
    if (id === 'rotate-pdf') return { angle: '90' }
    if (id === 'crop-pdf') return { margin: '18' }
    if (pageTools.includes(id)) return { pages: '' }
    if (id === 'add-watermark') return { text: '' }
    if (id === 'insert-blank-pages') return { after: '0', count: '1' }
    if (id === 'insert-pdf-pages') return { after: '0' }
    return {}
  })
  const [preview, setPreview] = useState(id === 'organise-pdf')
  const [status, setStatus] = useState<{ stage: string; completed?: number; total?: number }>()
  const [error, setError] = useState('')
  const [result, setResult] = useState<Result>()
  const [url, setUrl] = useState('')
  const [shareFile, setShareFile] = useState<File>()
  const task = useRef<ReturnType<typeof submit> | null>(null)
  const action = useRef<HTMLButtonElement>(null)
  const download = useRef<HTMLAnchorElement>(null)

  useEffect(() => () => task.current?.cancel(), [])
  useEffect(() => {
    if (!result) { setUrl(''); setShareFile(undefined); return }
    const file = new File([result.file.bytes as Uint8Array<ArrayBuffer>], result.file.name, { type: mime[result.file.format] })
    setShareFile(file)
    const objectUrl = URL.createObjectURL(file)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [result])
  useEffect(() => { if (url && result) download.current?.focus() }, [url, result])

  function add(picked: File[]) {
    if (!tool.multiple && picked.length > 1) { setError('Choose one file for this tool.'); return }
    if (tool.multiple && files.length + picked.length > tool.maxFiles) {
      setError(`Choose exactly ${tool.maxFiles} files. Remove a selected file to replace it.`)
      return
    }
    setFiles(current => tool.multiple ? [...current, ...picked] : picked)
    if (id === 'organise-pdf') setOptions({ pages: '' })
    setError('')
    setResult(undefined)
  }
  function move(index: number, delta: number) {
    const reordered = [...files]
    const [item] = reordered.splice(index, 1)
    reordered.splice(index + delta, 0, item)
    setFiles(reordered)
  }
  async function start() {
    if (task.current) return
    setError('')
    setResult(undefined)
    const job = submit({ id, files, options }, (stage, completed, total) => setStatus({ stage, completed, total }))
    task.current = job
    try {
      const output = await job.result
      if (task.current !== job) return
      setResult(output)
      onSuccess()
    } catch (cause) {
      if (task.current === job) setError(cause instanceof Error ? cause.message : 'Processing failed.')
    } finally {
      if (task.current === job) { task.current = null; setStatus(undefined) }
    }
  }
  return <>
    <div className="work-heading"><div><p className="tool-category">{tool.category}</p><h1>{tool.name}</h1><p>{tool.description}</p></div><span className="tool-local"><ShieldCheck size={18} /> On-device processing</span></div>
    <ol className="workflow-steps" aria-label="Document workflow">
      <li aria-current={!files.length && !result ? 'step' : undefined}><span>1</span> Add files</li>
      <li aria-current={!!files.length && !result ? 'step' : undefined}><span>2</span> Make changes</li>
      <li aria-current={result ? 'step' : undefined}><span>3</span> Save a copy</li>
    </ol>
    <div className="work-panel">
      {!status && !result && <Upload accept={formats[tool.input]} multiple={tool.multiple} onFiles={add} compact={!!files.length} />}
      {!!files.length && !result && <ol className="file-list" aria-label="Selected files">
        {files.map((file, index) => <li key={index}>
          <span className="file-symbol"><FileText size={21} aria-hidden="true" /></span><div className="file-details"><span className="filename">{file.name}</span><span className="file-size">{size(file.size)}{tool.multiple ? ` · File ${index + 1}` : ''}</span></div>
          <div className="file-controls">{tool.multiple && <><button type="button" className="icon-button" disabled={!!status || index === 0} aria-label={`Move file ${index + 1} up`} onClick={() => move(index, -1)}><ArrowUp size={18} /></button>
          <button type="button" className="icon-button" disabled={!!status || index === files.length - 1} aria-label={`Move file ${index + 1} down`} onClick={() => move(index, 1)}><ArrowDown size={16} /></button></>}
          <button type="button" className="icon-button" disabled={!!status} aria-label={`Remove file ${index + 1}`} onClick={() => {
            setFiles(current => current.filter((_, i) => i !== index))
            if (id === 'organise-pdf') setOptions({ pages: '' })
          }}><X size={18} /></button></div>
        </li>)}
      </ol>}
      {!!files.length && !status && !result && <>
        {id === 'compare-pdf' && <p className="hint">File 1 is the original. File 2 is the revised version. Comparison pairs pages by page number.</p>}
        {id === 'insert-pdf-pages' && <p className="hint">File 1 receives the pages. File 2 supplies the pages to insert.</p>}
        {tool.input === 'pdf' && <div className="preview-toggle">
          <button type="button" className="button outline" aria-expanded={preview} onClick={() => setPreview(current => !current)}>{preview ? 'Hide preview' : 'Preview first PDF'}</button>
          {preview && <Suspense fallback={<p role="status">Loading preview…</p>}><Preview file={files[0]} organise={id === 'organise-pdf'} order={String(options.pages ?? '')} onOrder={pages => setOptions({ pages })} /></Suspense>}
        </div>}
        <div className="settings">
          {tool.input === 'scan' && <>
            <fieldset className="language-picker"><legend>Recognition languages <span>Choose up to 3</span></legend><div className="language-grid">
              {Object.entries(ocrLanguages).map(([code, label]) => {
                const selected = (options.languages as string[] | undefined) ?? ['eng']
                const checked = selected.includes(code)
                return <label key={code} className="language-choice"><input type="checkbox" checked={checked} disabled={checked ? selected.length === 1 : selected.length >= 3} onChange={() => setOptions({ ...options, languages: checked ? selected.filter(value => value !== code) : [...selected, code] })} /><span>{label}</span></label>
              })}
            </div><p className="hint">Select the languages in your document. All ten work offline in the installed app.</p></fieldset>
            <label>Rotate scans clockwise<select value={String(options.rotation ?? 0)} onChange={event => setOptions({ ...options, rotation: event.target.value })}>
              <option value="0">No rotation</option><option value="90">90 degrees</option><option value="180">180 degrees</option><option value="270">270 degrees</option>
            </select></label>
            <label className="compare-option"><input type="checkbox" checked={options.deskew !== false} onChange={event => setOptions({ ...options, deskew: event.target.checked })} /> Automatically straighten small scan tilts</label>
            <label className="compare-option"><input type="checkbox" checked={options.cleanup === true} onChange={event => setOptions({ ...options, cleanup: event.target.checked })} /> Clean scan background (grayscale and contrast)</label>
            <p className="hint">OCR can make mistakes. Review names, numbers and tables. Searchable PDFs are rebuilt from scan images; forms, annotations and original digital text are flattened. Word output contains editable paragraphs. Table and layout detection is approximate and does not recreate complex formatting.</p>
          </>}
          {pageTools.includes(id) && <label>{id === 'organise-pdf' ? 'Page order' : 'Pages'}<input aria-describedby="page-hint" value={String(options.pages ?? '')} onChange={event => setOptions({ pages: event.target.value })} placeholder="e.g. 1, 3–5" /><small id="page-hint">Use commas and hyphens. Example: 1, 3-5.</small></label>}
          {id === 'rotate-pdf' && <label>Clockwise rotation<select value={String(options.angle)} onChange={event => setOptions({ angle: event.target.value })}><option value="90">90°</option><option value="180">180°</option><option value="270">270°</option></select></label>}
          {id === 'crop-pdf' && <label>Trim per edge (points)<input type="number" min="0.1" step="0.1" value={String(options.margin)} onChange={event => setOptions({ margin: event.target.value })} /><small>Cropping changes the visible area. Hidden content remains in the file.</small></label>}
          {id === 'add-watermark' && <label>Watermark text<input maxLength={120} value={String(options.text)} onChange={event => setOptions({ text: event.target.value })} placeholder="e.g. Draft" /></label>}
          {id === 'pdf-to-word' && <>
            <label>Conversion mode<select value={String(options.mode ?? 'document')} onChange={event => setOptions({ ...options, mode: event.target.value })}>
              <option value="document">Editable Word document (recommended)</option><option value="editable">Plain text only</option><option value="layout">Page pictures (exact look, not editable)</option>
            </select><small>{options.mode === 'editable'
              ? 'Only the words, as plain paragraphs. Fonts, tables and images are left out.'
              : options.mode === 'layout'
                ? 'Each PDF page becomes a picture at its original size. It looks identical but the text cannot be edited.'
                : 'Real Word text you can edit: paragraphs, fonts, sizes, bold, italic, colours, headings, lists, tables, columns, links and images. Scanned pages need OCR & scans instead.'}</small></label>
            {options.mode === 'layout' && <label>Image quality<select value={String(options.dpi ?? '144')} onChange={event => setOptions({ ...options, dpi: event.target.value })}>
              <option value="96">Smaller file (96 dpi)</option><option value="144">Standard (144 dpi)</option><option value="216">High (216 dpi)</option>
            </select><small>Oversized pages may use a lower resolution to fit in memory.</small></label>}
          </>}
          {id === 'compare-pdf' && <>
            <label className="compare-option"><input type="checkbox" checked={options.visuals === true} onChange={event => setOptions({ ...options, visuals: event.target.checked })} /> Compare rendered page appearance</label>
            <label className="compare-option"><input type="checkbox" checked={options.includeText === true} onChange={event => setOptions({ ...options, includeText: event.target.checked })} /> Include changed page text in the report</label>
          </>}
          {id === 'split-pdf' && <label>Page groups (optional)<textarea rows={3} value={String(options.ranges ?? '')} placeholder={'1-3\n4-6'} onChange={event => setOptions({ ranges: event.target.value })} /><small>Enter one group per line. Leave blank to split into single pages.</small></label>}
          {(id === 'insert-blank-pages' || id === 'insert-pdf-pages') && <label>Insert after page<input type="number" min="0" step="1" value={String(options.after)} onChange={event => setOptions({ ...options, after: event.target.value })} /><small>Choose 0 to insert before the first page.</small></label>}
          {id === 'insert-blank-pages' && <label>Blank pages to insert<input type="number" min="1" max="1000" step="1" value={String(options.count)} onChange={event => setOptions({ ...options, count: event.target.value })} /><small>Blank pages match the size and rotation of the neighboring page.</small></label>}
          {id === 'insert-pdf-pages' && <label>Pages from file 2 (optional)<input value={String(options.pages ?? '')} placeholder="1, 3-5" onChange={event => setOptions({ ...options, pages: event.target.value })} /><small>Leave blank to insert all pages from file 2.</small></label>}
        </div>
        <div className="work-action"><span>{files.length < tool.minFiles ? `Choose at least ${tool.minFiles} files to continue` : `${files.length} ${files.length === 1 ? 'file' : 'files'} ready`}</span><button type="button" ref={action} className="button primary" disabled={files.length < tool.minFiles} onClick={() => void start()}>{tool.name}</button></div>
      </>}
      {status && <div className="status">
        <p role="status">{status.stage}{status.total ? ` (${status.completed} of ${status.total})` : '…'}</p>
        {status.total ? <progress aria-label={status.stage} value={status.completed} max={status.total} /> : <progress aria-label={status.stage} />}
        <button type="button" className="button outline" onClick={() => { task.current?.cancel(); requestAnimationFrame(() => action.current?.focus()) }}>Cancel</button>
      </div>}
      {error && <p role="alert" className="error">{error}</p>}
      {result && <div className="result">
        <div className="result-mark"><CheckCircle2 size={24} /></div>
        <h2>Ready to download</h2>
        <p>{result.detail ?? 'Output verified.'} · {size(result.file.bytes.length)} · {(result.elapsed / 1000).toFixed(2)} s</p>
        {result.compression && <p>{size(result.compression.input)} to {size(result.compression.output)} · {((1 - result.compression.output / result.compression.input) * 100).toFixed(1)}% smaller</p>}
        <div className="result-actions">
          {url && <DownloadOutput ref={download} file={shareFile} className="button primary" href={url} download={result.file.name}><Download size={18} /> Download {result.file.format.toUpperCase()}</DownloadOutput>}
          <ShareOutput key={url} file={shareFile} />
          <button type="button" className="button outline" onClick={() => { setFiles([]); setResult(undefined); setError(''); if (pageTools.includes(id)) setOptions({ pages: '' }) }}>Start over</button>
        </div>
      </div>}
    </div>
  </>
}
