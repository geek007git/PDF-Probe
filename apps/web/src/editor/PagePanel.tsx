import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { ArrowDown, ArrowUp, Copy, FilePlus2, RotateCcw, RotateCw, Trash2, X } from 'lucide-react'
import type { Sheet } from '../pdf/PdfPages'

function Thumb({ document, sheet, number, active, onSelect, onDrop }: {
  document: PDFDocumentProxy; sheet: Sheet; number: number; active: boolean
  onSelect: () => void; onDrop: (key: number) => void
}) {
  const ref = useRef<HTMLButtonElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [visible, setVisible] = useState(false)
  const [ratio, setRatio] = useState(sheet.width && sheet.height ? (sheet.rotate % 180 ? sheet.width / sheet.height : sheet.height / sheet.width) : 1.294)
  const [over, setOver] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: '300px 0px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useEffect(() => { if (active) ref.current?.scrollIntoView({ block: 'nearest' }) }, [active])
  useEffect(() => {
    if (!visible || !sheet.source) return
    let task: { cancel(): void; promise: Promise<void> } | undefined
    let ended = false
    void (async () => {
      const page = await document.getPage(sheet.source!)
      const target = canvas.current
      if (ended || !target) return
      const angle = (page.rotate + sheet.rotate) % 360
      const base = page.getViewport({ scale: 1, rotation: angle })
      setRatio(base.height / base.width)
      const viewport = page.getViewport({ scale: 112 * Math.min(3, devicePixelRatio || 1) / base.width, rotation: angle })
      target.width = Math.floor(viewport.width)
      target.height = Math.floor(viewport.height)
      task = page.render({ canvas: target, viewport, background: '#ffffff' })
      await task.promise
    })().catch(() => {})
    return () => { ended = true; task?.cancel() }
  }, [visible, document, sheet.source, sheet.rotate])
  return <button ref={ref} type="button" className={`pdf-thumb${over ? ' ed-thumb-over' : ''}`} aria-current={active ? 'page' : undefined}
    aria-label={`Page ${number}${sheet.source ? '' : ', blank'}`} onClick={onSelect} draggable
    onDragStart={event => { event.dataTransfer.setData('text/x-pdfprobe-sheet', String(sheet.key)); event.dataTransfer.effectAllowed = 'move' }}
    onDragOver={event => { if (event.dataTransfer.types.includes('text/x-pdfprobe-sheet')) { event.preventDefault(); setOver(true) } }}
    onDragLeave={() => setOver(false)}
    onDrop={event => { event.preventDefault(); setOver(false); const key = Number(event.dataTransfer.getData('text/x-pdfprobe-sheet')); if (key) onDrop(key) }}>
    <span className="pdf-thumb-frame" style={{ aspectRatio: `1 / ${ratio}` }}>{sheet.source ? <canvas ref={canvas} /> : null}</span>
    <span>{number}</span>
  </button>
}

/** Page thumbnails with tools to rotate, duplicate, insert, delete and reorder pages. Drag a thumbnail onto another to move it. */
export default function PagePanel({ document, sheets, current, onGo, onRotate, onDuplicate, onBlank, onDelete, onMove, onClose }: {
  document: PDFDocumentProxy; sheets: Sheet[]; current: number
  onGo: (index: number) => void; onRotate: (key: number, quarters: number) => void; onDuplicate: (key: number) => void
  onBlank: (afterKey: number) => void; onDelete: (key: number) => void; onMove: (key: number, index: number) => void; onClose: () => void
}) {
  const index = Math.min(sheets.length, Math.max(1, current)) - 1
  const sheet = sheets[index]
  return <aside className="pdf-sidebar ed-pages-panel" aria-label="Pages">
    <div className="ed-pages-head">
      <strong>Page {index + 1} of {sheets.length}</strong>
      <button type="button" className="ed-mini ed-panel-close" aria-label="Close pages" onClick={onClose}><X size={17} /></button>
    </div>
    {sheet && <div className="ed-pages-tools" role="toolbar" aria-label={`Page ${index + 1} actions`}>
      <button type="button" className="ed-mini" aria-label="Rotate left" title="Rotate left" onClick={() => onRotate(sheet.key, -1)}><RotateCcw size={16} /></button>
      <button type="button" className="ed-mini" aria-label="Rotate right" title="Rotate right" onClick={() => onRotate(sheet.key, 1)}><RotateCw size={16} /></button>
      <button type="button" className="ed-mini" aria-label="Duplicate page" title="Duplicate page" onClick={() => onDuplicate(sheet.key)}><Copy size={16} /></button>
      <button type="button" className="ed-mini" aria-label="Insert blank page after" title="Insert blank page after" onClick={() => onBlank(sheet.key)}><FilePlus2 size={16} /></button>
      <button type="button" className="ed-mini" aria-label="Move page up" title="Move page up" disabled={index === 0} onClick={() => onMove(sheet.key, index - 1)}><ArrowUp size={16} /></button>
      <button type="button" className="ed-mini" aria-label="Move page down" title="Move page down" disabled={index === sheets.length - 1} onClick={() => onMove(sheet.key, index + 1)}><ArrowDown size={16} /></button>
      <button type="button" className="ed-mini ed-danger" aria-label="Delete page" title="Delete page" disabled={sheets.length === 1} onClick={() => onDelete(sheet.key)}><Trash2 size={16} /></button>
    </div>}
    <div className="pdf-thumbs">
      {sheets.map((item, position) => <Thumb key={item.key} document={document} sheet={item} number={position + 1} active={position === index}
        onSelect={() => onGo(position + 1)} onDrop={key => onMove(key, position)} />)}
    </div>
  </aside>
}
