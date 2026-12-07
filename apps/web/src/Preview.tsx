import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { pageIndices } from '../../../packages/pdf-engine/input'
import { pdfAssets } from '../../../packages/pdf-engine/assets'

GlobalWorkerOptions.workerSrc = workerUrl

function CanvasPage({ document, number, width }: { document: PDFDocumentProxy; number: number; width: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const host = ref.current
    return () => {
      for (const canvas of host?.querySelectorAll('canvas') ?? []) { canvas.width = 0; canvas.height = 0 }
    }
  }, [])
  useEffect(() => {
    let ended = false
    let cancel: (() => void) | undefined
    setError('')
    async function draw() {
      const page = await document.getPage(number)
      const host = ref.current
      if (ended || !host) return
      // Each render owns its canvas: a cancelled task may still be unwinding when
      // a rapid page/zoom change starts the next draw.
      const canvas = window.document.createElement('canvas')
      const base = page.getViewport({ scale: 1 })
      // Draw at the screen's pixel density so thumbnails stay sharp on high-density displays.
      const cssScale = width / base.width
      const ratio = Math.min(devicePixelRatio || 1, Math.sqrt(4_000_000 / (base.width * base.height)) / cssScale)
      const viewport = page.getViewport({ scale: cssScale * ratio })
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      canvas.style.width = `${width}px`
      const task = page.render({ canvas, viewport, background: '#ffffff' })
      cancel = () => task.cancel()
      try {
        await task.promise
        if (!ended) {
          for (const previous of host.querySelectorAll('canvas')) { previous.width = 0; previous.height = 0 }
          host.replaceChildren(canvas)
        }
      } finally {
        if (ended) { canvas.width = 0; canvas.height = 0 }
      }
    }
    void draw().catch(() => { if (!ended) setError('This page could not be rendered.') })
    return () => {
      ended = true
      cancel?.()
    }
  }, [document, number, width])
  return <>{error && <span role="status">{error}</span>}<div hidden={!!error} ref={ref} role="img" aria-label={`Preview of page ${number}`} /></>
}

export default function Preview({ file, organise = false, order, onOrder }: {
  file: File; organise?: boolean; order?: string; onOrder?: (pages: string) => void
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
    <div className="page-stage" ref={stage}><CanvasPage document={document} number={page}
      width={Math.max(1, Math.round(Math.min(600, stageWidth) * zoom))} /></div>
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
