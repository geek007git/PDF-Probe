import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Download, Redo, Undo, X } from 'lucide-react'
import { pdfMark } from '../../../packages/operation-registry/index'
import type { PdfMark } from '../../../packages/operation-registry/index'
import { submit } from '../../../packages/worker-runtime/client'
import { Upload } from './Upload'
import { ShareOutput } from './ShareOutput'
import { DownloadOutput } from './DownloadOutput'
import './editor.css'

const Preview = lazy(() => import('./Preview'))
const labels = { text: 'Text', signature: 'Typed signature', rectangle: 'Rectangle', highlight: 'Area highlight' }

export default function Editor({ initialFile, onSuccess }: { initialFile?: File; onSuccess: () => void }) {
  const [file, setFile] = useState(initialFile)
  const [page, setPage] = useState(1)
  const [history, setHistory] = useState<PdfMark[][]>([[]])
  const [step, setStep] = useState(0)
  const [kind, setKind] = useState<PdfMark['kind']>('text')
  const [text, setText] = useState('')
  const [x, setX] = useState('20')
  const [y, setY] = useState('20')
  const [width, setWidth] = useState('35')
  const [height, setHeight] = useState('10')
  const [size, setSize] = useState('16')
  const [color, setColor] = useState('#244ce5')
  const [acknowledged, setAcknowledged] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [output, setOutput] = useState<Uint8Array>()
  const [url, setUrl] = useState('')
  const [shareFile, setShareFile] = useState<File>()
  const work = useRef<ReturnType<typeof submit> | null>(null)
  const marks = history[step]
  const textMark = kind === 'text' || kind === 'signature'

  useEffect(() => () => work.current?.cancel(), [])
  useEffect(() => {
    if (!output) { setUrl(''); setShareFile(undefined); return }
    const file = new File([Uint8Array.from(output).buffer], 'edited.pdf', { type: 'application/pdf' })
    setShareFile(file)
    const objectUrl = URL.createObjectURL(file)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [output])

  function apply(next: PdfMark[]) {
    setHistory([...history.slice(0, step + 1), next])
    setStep(step + 1)
    setOutput(undefined)
  }

  function open(picked: File[]) {
    if (picked.length !== 1) { setError('Choose a single PDF.'); return }
    if (marks.length && !confirm('Open another PDF? Export first to keep a copy of these edits.')) return
    setFile(picked[0])
    setPage(1)
    setHistory([[]])
    setStep(0)
    setError('')
    setOutput(undefined)
  }

  function add(event: FormEvent) {
    event.preventDefault()
    const params = { kind, page, x: Number(x) / 100, y: Number(y) / 100, color }
    const parsed = pdfMark.safeParse(textMark ? { ...params, text, size: Number(size) }
      : { ...params, width: Number(width) / 100, height: Number(height) / 100 })
    if (!parsed.success) { setError('Enter valid text and placement settings.'); return }
    if (kind === 'signature' && !acknowledged) { setError('Confirm that you intend to add the typed signature.'); return }
    setError('')
    apply([...marks, parsed.data])
    if (textMark) setText('')
  }

  async function save() {
    if (!file || work.current || !marks.length) return
    setError('')
    setOutput(undefined)
    const job = submit({ id: 'edit-pdf', files: [file], options: { marks } }, (stage, complete, total) => {
      setStatus(total ? `${stage} (${complete}/${total})` : stage)
    })
    work.current = job
    try {
      const result = await job.result
      if (work.current === job) { setOutput(result.file.bytes); onSuccess() }
    } catch (cause) {
      if (work.current === job) setError(cause instanceof Error ? cause.message : 'The edited PDF could not be exported.')
    } finally {
      if (work.current === job) { work.current = null; setStatus('') }
    }
  }

  return <section className="wrap tool-page editor" aria-labelledby="editor-title">
    <h1 id="editor-title">PDF Editor</h1>
    <p>Place text, shapes and typed electronic signatures on PDF pages.</p>
    {!status && <div className="editor-upload"><Upload accept=".pdf" multiple={false} onFiles={open} /></div>}
    {file && <div className="editor-workspace">
      <div className="editor-document">
        <p className="filename">{file.name}</p>
        <Suspense fallback={<p role="status">Opening preview…</p>}><Preview file={file} marks={marks} onPage={setPage} onPlace={(left, top) => {
          setX((left * 100).toFixed(1))
          setY((top * 100).toFixed(1))
        }} /></Suspense>
      </div>
      <div className="editor-controls">
        <h2>Add to page {page}</h2>
        <p className="hint">Select a spot on the preview or enter a position.</p>
        <form onSubmit={add}>
          <fieldset disabled={!!status}>
            <label>Mark type<select value={kind} onChange={event => setKind(event.target.value as PdfMark['kind'])}>
              {Object.entries(labels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select></label>
            {textMark && <label>{kind === 'signature' ? 'Name to sign' : 'Text'}<input value={text} maxLength={kind === 'signature' ? 120 : 240} required onChange={event => setText(event.target.value)} /></label>}
            {kind === 'signature' && <label className="editor-check"><input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} /> I intend to place my typed electronic signature. It carries no digital certificate.</label>}
            <div className="editor-coordinates">
              <label>From left (%)<input type="number" min="0" max="100" step="0.1" required value={x} onChange={event => setX(event.target.value)} /></label>
              <label>From top (%)<input type="number" min="0" max="100" step="0.1" required value={y} onChange={event => setY(event.target.value)} /></label>
            </div>
            {textMark ? <label>Font size (pt)<input type="number" min="6" max="96" required value={size} onChange={event => setSize(event.target.value)} /></label> : <div className="editor-coordinates">
              <label>Width (%)<input type="number" min="1" max="100" required value={width} onChange={event => setWidth(event.target.value)} /></label>
              <label>Height (%)<input type="number" min="1" max="100" required value={height} onChange={event => setHeight(event.target.value)} /></label>
            </div>}
            <label>Colour<input type="color" value={color} onChange={event => setColor(event.target.value)} /></label>
            <button className="button primary">Add mark</button>
          </fieldset>
        </form>
        <div className="editor-history" aria-label="Edit history">
          <button className="icon-button" type="button" aria-label="Undo mark" disabled={step === 0 || !!status} onClick={() => { setStep(step - 1); setOutput(undefined) }}><Undo size={18} /></button>
          <button className="icon-button" type="button" aria-label="Redo mark" disabled={step >= history.length - 1 || !!status} onClick={() => { setStep(step + 1); setOutput(undefined) }}><Redo size={18} /></button>
          <span>{marks.length} {marks.length === 1 ? 'mark' : 'marks'}</span>
        </div>
        {marks.length > 0 && <ol className="editor-marks">{marks.map((mark, index) => <li key={index}>
          <span>Page {mark.page} · {labels[mark.kind]}{'text' in mark && ` · ${mark.text}`}</span>
          <button type="button" className="icon-button" disabled={!!status} aria-label={`Remove mark ${index + 1}`} onClick={() => apply(marks.filter((_, i) => i !== index))}><X size={17} /></button>
        </li>)}</ol>}
        <div className="editor-history">
          <button type="button" className="button primary" disabled={!marks.length || !!status} onClick={() => void save()}>Create edited PDF</button>
          {status && <button type="button" className="button outline" onClick={() => work.current?.cancel()}>Cancel</button>}
          {url && output && <DownloadOutput file={shareFile} className="button primary" href={url} download="edited.pdf"><Download size={17} /> Download PDF</DownloadOutput>}
          {output && <ShareOutput key={url} file={shareFile} />}
        </div>
        {status && <p role="status" className="hint">{status}</p>}
        {url && output && <p role="status" className="hint">Output verified and ready to download.</p>}
      </div>
    </div>}
    {error && <p role="alert" className="error">{error}</p>}
    <p className="hint">Marks become new content in the exported copy. This workspace supports adding marks and retains the original page content.</p>
  </section>
}
