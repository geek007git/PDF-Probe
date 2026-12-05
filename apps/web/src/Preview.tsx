import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { pageIndices } from '../../../packages/pdf-engine/input'
import { pdfAssets } from '../../../packages/pdf-engine/assets'
import type { PdfMark } from '../../../packages/operation-registry/index'

GlobalWorkerOptions.workerSrc = workerUrl

function CanvasPage({ document, number, width, marks, onPlace }: {
  document: PDFDocumentProxy; number: number; width: number; marks?: PdfMark[]; onPlace?: (x: number, y: number) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState('')
  const [pageSize, setPageSize] = useState<{ width: number; height: number }>()
  useEffect(() => {
    let ended = false
    let cancel: (() => void) | undefined
    setError('')
    async function draw() {
      const page = await document.getPage(number)
      const canvas = ref.current
      if (ended || !canvas) return
      const base = page.getViewport({ scale: 1 })
      if (onPlace) setPageSize({ width: base.width, height: base.height })
      const scale = Math.min(width / base.width, Math.sqrt(4_000_000 / (base.width * base.height)), 4096 / Math.max(base.width, base.height))
      const viewport = page.getViewport({ scale })
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      const task = page.render({ canvas, viewport })
      cancel = () => task.cancel()
      await task.promise
    }
    void draw().catch(() => { if (!ended) setError('This page could not be rendered.') })
    return () => { ended = true; cancel?.() }
  }, [document, number, width, !!onPlace])
  const canvas = <canvas hidden={!!error} ref={ref} aria-label={`Preview of page ${number}`} onClick={event => {
    const bounds = event.currentTarget.getBoundingClientRect()
    onPlace?.((event.clientX - bounds.left) / bounds.width, (event.clientY - bounds.top) / bounds.height)
  }} />
  return <>{error && <span role="status">{error}</span>}{onPlace ? <div className="edit-page-preview">
    {canvas}
    {pageSize && !error && <svg className="edit-page-marks" viewBox={`0 0 ${pageSize.width} ${pageSize.height}`} preserveAspectRatio="none" aria-hidden="true">
      {marks?.map((mark, index) => 'width' in mark
        ? <rect key={index} x={mark.x * pageSize.width} y={mark.y * pageSize.height} width={mark.width * pageSize.width} height={mark.height * pageSize.height}
            stroke={mark.kind === 'rectangle' ? mark.color : 'none'} strokeWidth="1.5" fill={mark.kind === 'highlight' ? mark.color : 'none'} fillOpacity="0.28" />
        : <text key={index} x={mark.x * pageSize.width} y={mark.y * pageSize.height + mark.size} fill={mark.color} fontSize={mark.size}
            fontFamily={mark.kind === 'signature' ? 'Times New Roman, serif' : 'Arial, sans-serif'} fontStyle={mark.kind === 'signature' ? 'italic' : 'normal'}>{mark.text}</text>)}
    </svg>}
  </div> : canvas}</>
}

export default function Preview({ file, organise = false, order, onOrder, marks, onPlace, onPage }: {
  file: File; organise?: boolean; order?: string; onOrder?: (pages: string) => void
  marks?: PdfMark[]; onPlace?: (x: number, y: number) => void; onPage?: (page: number) => void
}) {
  const [document, setDocument] = useState<PDFDocumentProxy>()
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(1)
  const [stageWidth, setStageWidth] = useState(600)
  const [group, setGroup] = useState(0)
  const drag = useRef<number | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!stage.current) return
    const observer = new ResizeObserver(([entry]) => setStageWidth(entry.contentRect.width))
    observer.observe(stage.current)
    return () => observer.disconnect()
  }, [document])
  useEffect(() => {
    setDocument(undefined)
    setError('')
    setPage(1)
    setGroup(0)
    let ended = false
    let stop: (() => void) | undefined
    async function open() {
      const data = await file.arrayBuffer()
      if (ended) return
      const task = getDocument({
        data, enableXfa: false, useWasm: false, stopAtErrors: true,
        standardFontDataUrl: pdfAssets + 'standard_fonts/', cMapUrl: pdfAssets + 'cmaps/', cMapPacked: true,
        canvasMaxAreaInBytes: 64_000_000,
      })
      stop = () => { void task.destroy().catch(() => {}) }
      const opened = await task.promise
      if (!ended) setDocument(opened)
    }
    void open().catch(cause => {
      if (!ended) setError(cause instanceof Error && cause.name === 'PasswordException'
        ? 'This viewer needs an unencrypted PDF.'
        : 'The PDF could not be previewed.')
    })
    return () => { ended = true; stop?.() }
  }, [file])
  useEffect(() => {
    if (organise && document && !order) onOrder?.(document.numPages === 1 ? '1' : `1-${document.numPages}`)
  }, [organise, document, order, onOrder])
  useEffect(() => { onPage?.(page) }, [page, onPage])

  if (error) return <p role="alert" className="error">{error}</p>
  if (!document) return <p role="status">Reading PDF…</p>
  if (!organise) return <div className="preview">
    <div className="preview-bar">
      <button type="button" className="icon-button" onClick={() => setPage(page - 1)} disabled={page <= 1} aria-label="Previous page"><ChevronLeft size={18} /></button>
      <span aria-live="polite">Page {page} of {document.numPages}</span>
      <button type="button" className="icon-button" onClick={() => setPage(page + 1)} disabled={page >= document.numPages} aria-label="Next page"><ChevronRight size={18} /></button>
      <button type="button" className="icon-button" onClick={() => setZoom(zoom - 0.25)} disabled={zoom <= 0.5} aria-label="Zoom out"><Minus size={18} /></button>
      <span aria-live="polite">{Math.round(zoom * 100)}%</span>
      <button type="button" className="icon-button" onClick={() => setZoom(zoom + 0.25)} disabled={zoom >= 2} aria-label="Zoom in"><Plus size={18} /></button>
    </div>
    <div className="page-stage" ref={stage}><CanvasPage key={`${page}-${zoom}-${stageWidth}`} document={document} number={page}
      width={Math.max(1, Math.round(Math.min(600, stageWidth) * zoom))} marks={marks?.filter(mark => mark.page === page)} onPlace={onPlace} /></div>
  </div>

  let pages: number[]
  try { pages = pageIndices(order || `1-${document.numPages}`, document.numPages).map(index => index + 1) }
  catch { return <p className="hint">Enter a valid page order to see thumbnails.</p> }
  const batch = 12
  const cursor = Math.min(group, Math.max(0, Math.ceil(pages.length / batch) - 1))
  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= pages.length) return
    const next = [...pages]
    next.splice(to, 0, next.splice(from, 1)[0])
    onOrder?.(next.join(', '))
  }
  return <div className="preview">
    <div className="preview-bar">
      <span>Drag thumbnails or use the move buttons.</span>
      <button type="button" className="icon-button" aria-label="Previous thumbnails" disabled={cursor === 0} onClick={() => setGroup(cursor - 1)}><ChevronLeft size={17} /></button>
      <button type="button" className="icon-button" aria-label="Next thumbnails" disabled={(cursor + 1) * batch >= pages.length} onClick={() => setGroup(cursor + 1)}><ChevronRight size={17} /></button>
    </div>
    <ol className="thumbnails">{pages.slice(cursor * batch, (cursor + 1) * batch).map((number, index) => {
      const position = cursor * batch + index
      return <li key={position} draggable onDragStart={event => {
        drag.current = position
        event.dataTransfer.setData('text/plain', String(position))
      }} onDragEnd={() => { drag.current = null }} onDragOver={event => {
        if (drag.current !== null) event.preventDefault()
      }} onDrop={event => {
        if (drag.current === null) return
        event.preventDefault()
        move(drag.current, position)
        drag.current = null
      }}>
        <CanvasPage key={number} document={document} number={number} width={130} />
        <div><button type="button" className="icon-button" aria-label={`Move item ${position + 1} earlier`} disabled={!position} onClick={() => move(position, position - 1)}><ChevronLeft size={16} /></button>
        <span>{number}</span>
        <button type="button" className="icon-button" aria-label={`Move item ${position + 1} later`} disabled={position >= pages.length - 1} onClick={() => move(position, position + 1)}><ChevronRight size={16} /></button></div>
      </li>
    })}</ol>
  </div>
}
