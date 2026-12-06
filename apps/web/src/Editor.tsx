import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  ArrowLeft, Bold, Brush, Check, Circle, Copy, Download, Eraser, Highlighter, ImagePlus, Italic, Minus, MousePointer2, MoveUpRight,
  PanelLeft, Pencil, Redo2, Signature as SignatureIcon, Square, TextCursorInput, Trash2, Type, Undo2, X, ZoomIn, ZoomOut,
} from 'lucide-react'
import { submit } from '../../../packages/worker-runtime/client'
import { Upload } from './Upload'
import { ShareOutput } from './ShareOutput'
import { DownloadOutput } from './DownloadOutput'
import { openPdf, pdfErrorMessage } from './pdf/open'
import PdfPages from './pdf/PdfPages'
import type { PdfPagesHandle, PdfPagesState } from './pdf/PdfPages'
import Overlay from './editor/Overlay'
import type { Style, Tool } from './editor/Overlay'
import { loadImage, newId, sampleColors, toMarks, translate } from './editor/model'
import type { EditorObject, FontName, PageDims, TextObject } from './editor/model'
import type { Signature } from './editor/SignaturePad'
import './viewer.css'
import './editor.css'

const Sidebar = lazy(() => import('./pdf/Sidebar'))
const SignaturePad = lazy(() => import('./editor/SignaturePad'))

const tools: Array<{ id: Tool; label: string; icon: ReactNode; hint: string }> = [
  { id: 'select', label: 'Select', icon: <MousePointer2 size={20} />, hint: 'Tap an item to select it, then drag to move or use the handles to resize.' },
  { id: 'edit-text', label: 'Edit text', icon: <TextCursorInput size={20} />, hint: 'Tap a line of existing text to change it.' },
  { id: 'text', label: 'Add text', icon: <Type size={20} />, hint: 'Tap the page where the text should start.' },
  { id: 'pen', label: 'Draw', icon: <Pencil size={20} />, hint: 'Draw with one finger. Use two fingers to scroll or zoom.' },
  { id: 'marker', label: 'Marker', icon: <Brush size={20} />, hint: 'Mark freely like a highlighter pen.' },
  { id: 'highlight', label: 'Highlight', icon: <Highlighter size={20} />, hint: 'Drag across text to highlight it.' },
  { id: 'whiteout', label: 'Whiteout', icon: <Eraser size={20} />, hint: 'Drag over content to cover it with the page colour.' },
  { id: 'rect', label: 'Box', icon: <Square size={20} />, hint: 'Drag to draw a rectangle.' },
  { id: 'ellipse', label: 'Ellipse', icon: <Circle size={20} />, hint: 'Drag to draw an ellipse.' },
  { id: 'line', label: 'Line', icon: <Minus size={20} />, hint: 'Drag to draw a line.' },
  { id: 'arrow', label: 'Arrow', icon: <MoveUpRight size={20} />, hint: 'Drag to draw an arrow.' },
  { id: 'check', label: 'Tick', icon: <Check size={20} />, hint: 'Tap to place a tick mark.' },
  { id: 'cross', label: 'Cross', icon: <X size={20} />, hint: 'Tap to place a cross.' },
]
const colors = ['#111111', '#5b6475', '#d92d20', '#f79009', '#12b76a', '#1570ef', '#244ce5', '#7a5af8', '#ffffff']
const highlights = ['#ffe14d', '#7ef29d', '#ff9ccf', '#7cd4fd', '#ffb35c']
const widths = [1, 2, 3, 5, 8]
const fonts: Array<{ id: FontName; label: string }> = [{ id: 'helvetica', label: 'Sans' }, { id: 'times', label: 'Serif' }, { id: 'courier', label: 'Mono' }]

type History = { past: EditorObject[][]; present: EditorObject[]; future: EditorObject[][] }
type TextItem = { str: string; x: number; y: number; w: number; h: number; size: number; font: FontName; bold: boolean; italic: boolean }

function Swatches({ value, options, label, onPick, custom = true }: { value: string | null; options: string[]; label: string; onPick: (color: string) => void; custom?: boolean }) {
  return <div className="ed-swatches" role="radiogroup" aria-label={label}>
    {options.map(color => <button key={color} type="button" role="radio" aria-checked={value?.toLowerCase() === color} aria-label={color}
      className="ed-swatch" style={{ background: color }} onClick={() => onPick(color)} />)}
    {custom && <label className="ed-swatch ed-swatch-custom" title="Custom colour"><span className="sr-only">Custom colour</span>
      <input type="color" value={value ?? '#000000'} onChange={event => onPick(event.target.value)} /></label>}
  </div>
}

function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose?: () => void }) {
  useEffect(() => {
    if (!onClose) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onClose])
  return <div className="ed-modal-backdrop" onPointerDown={event => { if (onClose && event.target === event.currentTarget) onClose() }}>
    <div className="ed-modal" role="dialog" aria-modal="true" aria-label={title}>{children}</div>
  </div>
}

export default function Editor({ initialFile, onSuccess }: { initialFile?: File; onSuccess: () => void }) {
  const [file, setFile] = useState(initialFile)
  const [pdf, setPdf] = useState<PDFDocumentProxy>()
  const [openError, setOpenError] = useState('')
  const [history, setHistory] = useState<History>({ past: [], present: [], future: [] })
  const [live, setLive] = useState<EditorObject[] | null>(null)
  const [tool, setTool] = useState<Tool>('select')
  const [style, setStyle] = useState<Style>({ color: '#111111', fill: null, strokeWidth: 2, opacity: 1, font: 'helvetica', size: 14, bold: false, italic: false, highlight: '#ffe14d' })
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [view, setView] = useState<PdfPagesState>()
  const [sidebar, setSidebar] = useState(() => matchMedia('(min-width: 1100px)').matches)
  const [dirty, setDirty] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [output, setOutput] = useState<File>()
  const [url, setUrl] = useState('')
  const [dialog, setDialog] = useState<'save' | 'discard' | 'signature' | null>(null)
  const [signature, setSignature] = useState<Signature>()
  const pages = useRef<PdfPagesHandle>(null)
  const dims = useRef(new Map<number, PageDims>())
  const work = useRef<ReturnType<typeof submit> | null>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const textCache = useRef(new Map<number, Promise<TextItem[]>>())
  const lastInk = useRef<{ id: string; time: number } | null>(null)
  const pending = useRef<{ textId: string; coverId: string; original: string } | null>(null)
  const historyEntry = useRef(false)
  const objects = live ?? history.present
  const selected = objects.find(object => object.id === selectedId)
  const baseName = file ? file.name.replace(/\.pdf$/i, '') : 'document'

  /* ----- Open and close ----- */
  useEffect(() => {
    setPdf(undefined)
    setOpenError('')
    setHistory({ past: [], present: [], future: [] })
    setLive(null)
    setSelectedId(null)
    setEditingId(null)
    setDirty(false)
    setOutput(undefined)
    dims.current.clear()
    textCache.current.clear()
    if (!file) return
    let ended = false
    let close: (() => void) | undefined
    void openPdf(file).then(opened => {
      if (ended) { opened.close(); return }
      close = opened.close
      setPdf(opened.document)
    }).catch(cause => { if (!ended) setOpenError(cause instanceof Error && cause.name === 'PasswordException' ? 'This PDF is password protected. Remove the password before editing.' : pdfErrorMessage(cause)) })
    return () => { ended = true; close?.() }
  }, [file])

  const closeWorkspace = useCallback(() => {
    work.current?.cancel()
    setDialog(null)
    setFile(undefined)
    if (historyEntry.current) { historyEntry.current = false; window.history.back() }
  }, [])
  function requestClose() {
    if (dirty && objects.length) setDialog('discard')
    else closeWorkspace()
  }
  // The workspace fills the screen: hide the site chrome and give Back a place to land.
  useEffect(() => {
    if (!file) return
    const root = document.documentElement
    root.dataset.workspace = 'editor'
    window.history.pushState({ ...window.history.state, editorWorkspace: true }, '', location.href)
    historyEntry.current = true
    return () => {
      delete root.dataset.workspace
      if (historyEntry.current) { historyEntry.current = false; window.history.back() }
    }
  }, [file])
  const dirtyRef = useRef(false)
  dirtyRef.current = dirty && objects.length > 0
  useEffect(() => {
    const onPop = () => {
      if (!historyEntry.current) return
      historyEntry.current = false
      if (dirtyRef.current) {
        // Stay in the editor and ask first.
        window.history.pushState({ ...window.history.state, editorWorkspace: true }, '', location.href)
        historyEntry.current = true
        setDialog('discard')
      } else setFile(undefined)
    }
    const onUnload = (event: BeforeUnloadEvent) => { if (dirtyRef.current) event.preventDefault() }
    addEventListener('popstate', onPop)
    addEventListener('beforeunload', onUnload)
    return () => { removeEventListener('popstate', onPop); removeEventListener('beforeunload', onUnload) }
  }, [])

  useEffect(() => {
    if (!output) { setUrl(''); return }
    const objectUrl = URL.createObjectURL(output)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [output])
  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3200)
    return () => window.clearTimeout(timer)
  }, [toast])

  /* ----- History ----- */
  const commit = useCallback((next: EditorObject[]) => {
    setHistory(current => ({ past: [...current.past, current.present].slice(-300), present: next, future: [] }))
    setLive(null)
    setDirty(true)
    setOutput(undefined)
  }, [])
  function undo() {
    if (editingId) finishEdit()
    if (!history.past.length) return
    setHistory({ past: history.past.slice(0, -1), present: history.past[history.past.length - 1], future: [history.present, ...history.future] })
    setLive(null)
    setSelectedId(null)
    setDirty(true)
    setOutput(undefined)
  }
  function redo() {
    if (!history.future.length) return
    setHistory({ past: [...history.past, history.present], present: history.future[0], future: history.future.slice(1) })
    setLive(null)
    setSelectedId(null)
    setDirty(true)
    setOutput(undefined)
  }

  /* ----- Object operations ----- */
  function update(object: EditorObject, final: boolean) {
    const next = objects.map(item => item.id === object.id ? object : item)
    if (final) commit(next); else setLive(next)
  }
  function create(object: EditorObject, how: 'select' | 'edit' | 'ink' | 'stay') {
    if (object.kind === 'whiteout') {
      const { background } = sampleColors(pages.current?.pageCanvas(object.page), { x: object.x - 0.004, y: object.y - 0.004, w: object.w + 0.008, h: object.h + 0.008 })
      object = { ...object, fill: background }
    }
    if (how === 'edit') {
      setLive([...history.present, object])
      setSelectedId(object.id)
      setEditingId(object.id)
      return
    }
    if (how === 'ink' && object.kind === 'ink') {
      // Strokes drawn in quick succession form one drawing, so a handwritten signature moves as one piece.
      const now = performance.now()
      const previous = lastInk.current && now - lastInk.current.time < 1600 ? history.present.find(item => item.id === lastInk.current!.id) : undefined
      if (previous?.kind === 'ink' && previous.page === object.page && previous.color === object.color && previous.strokeWidth === object.strokeWidth && previous.marker === object.marker) {
        commit(history.present.map(item => item.id === previous.id ? { ...previous, strokes: [...previous.strokes, ...object.strokes] } : item))
        lastInk.current = { id: previous.id, time: now }
      } else {
        commit([...history.present, object])
        lastInk.current = { id: object.id, time: now }
      }
      return
    }
    commit([...history.present, object])
    setSelectedId(object.id)
  }
  function finishEdit() {
    if (!editingId) return
    const id = editingId
    setEditingId(null)
    const object = objects.find(item => item.id === id) as TextObject | undefined
    const pair = pending.current
    pending.current = null
    if (!object) { setLive(null); return }
    const existed = history.present.some(item => item.id === id)
    if (pair && pair.textId === id && object.text === pair.original) { setLive(null); setSelectedId(null); return }
    if (!object.text.trim()) {
      const next = objects.filter(item => item.id !== id)
      setSelectedId(null)
      if (existed || pair) commit(next); else setLive(null)
      return
    }
    const before = history.present.find(item => item.id === id)
    if (!existed || pair || JSON.stringify(before) !== JSON.stringify(object)) commit(objects)
    else setLive(null)
    if (tool === 'edit-text') setSelectedId(null)
  }
  function remove(id = selectedId) {
    if (!id) return
    if (editingId === id) setEditingId(null)
    commit(objects.filter(item => item.id !== id))
    setSelectedId(null)
  }
  function duplicate() {
    if (!selected) return
    const copy = { ...translate(selected, 0.02, 0.02), id: newId() }
    commit([...objects, copy])
    setSelectedId(copy.id)
  }
  function restyle(patch: Partial<Style>) {
    const next = { ...style, ...patch }
    setStyle(next)
    if (!selected) return
    let changed: EditorObject = selected
    if (selected.kind === 'text') changed = { ...selected, color: next.color, font: next.font, size: next.size, bold: next.bold, italic: next.italic }
    else if (selected.kind === 'highlight') changed = { ...selected, fill: next.highlight }
    else if (selected.kind === 'rect' || selected.kind === 'ellipse') changed = { ...selected, stroke: next.color, fill: next.fill, strokeWidth: next.strokeWidth }
    else if (selected.kind === 'line' || selected.kind === 'arrow') changed = { ...selected, color: next.color, strokeWidth: next.strokeWidth }
    else if (selected.kind === 'ink') changed = selected.marker ? { ...selected, color: next.highlight } : { ...selected, color: next.color, strokeWidth: next.strokeWidth }
    if (changed !== selected) update(changed, true)
  }
  function select(id: string | null) {
    setSelectedId(id)
    const object = objects.find(item => item.id === id)
    if (!object) return
    // Show the selected item's own settings in the toolbar.
    if (object.kind === 'text') setStyle(current => ({ ...current, color: object.color, font: object.font, size: Math.round(object.size), bold: object.bold, italic: object.italic }))
    else if (object.kind === 'rect' || object.kind === 'ellipse') setStyle(current => ({ ...current, color: object.stroke ?? current.color, fill: object.fill, strokeWidth: object.strokeWidth }))
    else if (object.kind === 'line' || object.kind === 'arrow' || (object.kind === 'ink' && !object.marker)) setStyle(current => ({ ...current, color: object.color, strokeWidth: object.strokeWidth }))
  }
  function centerOfView() {
    const page = view?.page ?? 1
    return { page, dims: dims.current.get(page) }
  }
  function placeImage(src: string, format: 'png' | 'jpg', width: number, height: number, label: string, share = 0.4) {
    const { page, dims: size } = centerOfView()
    if (!size) return
    const aspect = (height / width) * (size.width / size.height)
    let w = share
    let h = w * aspect
    if (h > 0.6) { h = 0.6; w = h / aspect }
    const object: EditorObject = { id: newId(), kind: 'image', page, x: (1 - w) / 2, y: (1 - h) / 2, w, h, src, format, label }
    commit([...history.present, object])
    setSelectedId(object.id)
    setTool('select')
    setToast(`${label} added to page ${page}. Drag to move it.`)
  }

  /* ----- Edit existing text ----- */
  function textItems(page: number) {
    let entry = textCache.current.get(page)
    if (!entry && pdf) {
      entry = (async () => {
        const proxy = await pdf.getPage(page)
        const viewport = proxy.getViewport({ scale: 1 })
        const content = await proxy.getTextContent()
        const items: TextItem[] = []
        for (const item of content.items) {
          if (!('str' in item) || !item.str.trim()) continue
          const [a, b, c, d, e, f] = item.transform
          if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01 || a <= 0 || d <= 0) continue // Only upright text.
          const size = Math.hypot(c, d) || d
          const [x1, y1] = viewport.convertToViewportPoint(e, f - size * 0.24)
          const [x2, y2] = viewport.convertToViewportPoint(e + item.width, f + size * 0.95)
          const family = content.styles[item.fontName]?.fontFamily ?? ''
          let name = ''
          try { name = String((proxy.commonObjs.get(item.fontName) as { name?: string } | undefined)?.name ?? '') } catch { /* font not loaded */ }
          items.push({
            str: item.str, x: Math.min(x1, x2) / viewport.width, y: Math.min(y1, y2) / viewport.height,
            w: Math.abs(x2 - x1) / viewport.width, h: Math.abs(y2 - y1) / viewport.height,
            size, font: /mono|courier/i.test(family + name) ? 'courier' : /serif/i.test(family) && !/sans/i.test(family) || /times|roman|georgia|garamond/i.test(name) ? 'times' : 'helvetica',
            bold: /bold|black|heavy|semibold/i.test(name), italic: /italic|oblique/i.test(name),
          })
        }
        return items
      })()
      textCache.current.set(page, entry)
    }
    return entry ?? Promise.resolve([])
  }
  async function editTextAt(page: number, x: number, y: number) {
    const size = dims.current.get(page)
    if (!size) return
    const items = await textItems(page)
    const slack = 4 / size.width
    const item = items.find(entry => x >= entry.x - slack && x <= entry.x + entry.w + slack && y >= entry.y - slack && y <= entry.y + entry.h + slack)
    if (!item) { setToast('No editable text found there. Tap directly on a line of text.'); return }
    const pad = 1 / size.width
    const cover = { x: item.x - pad, y: item.y - pad, w: item.w + pad * 2, h: item.h + pad * 2 }
    const { background, ink } = sampleColors(pages.current?.pageCanvas(page), cover)
    const coverObject: EditorObject = { id: newId(), kind: 'whiteout', page, ...cover, fill: background, stroke: null, strokeWidth: 0, opacity: 1 }
    const fontSize = Math.round(item.h * size.height / 1.19 * 10) / 10
    const text: TextObject = { id: newId(), kind: 'text', page, x: item.x, y: item.y + (item.h * size.height - fontSize * 1.18) / size.height / 2, text: item.str, size: fontSize, font: item.font, bold: item.bold, italic: item.italic, color: ink }
    pending.current = { textId: text.id, coverId: coverObject.id, original: item.str }
    setLive([...history.present, coverObject, text])
    setSelectedId(text.id)
    setEditingId(text.id)
  }

  /* ----- Export ----- */
  async function save() {
    if (editingId) finishEdit()
    if (!file || work.current) return
    const marks = toMarks(history.present, dims.current)
    if (!marks.length) { setToast('Add something to the page first.'); return }
    setError('')
    setOutput(undefined)
    setDialog('save')
    const job = submit({ id: 'edit-pdf', files: [file], options: { marks } }, (stage, complete, total) => setStatus(total ? `${stage} (${complete} of ${total})` : stage))
    work.current = job
    try {
      const result = await job.result
      if (work.current !== job) return
      setOutput(new File([Uint8Array.from(result.file.bytes).buffer], `${baseName}-edited.pdf`, { type: 'application/pdf' }))
      setDirty(false)
      onSuccess()
    } catch (cause) {
      if (work.current === job) setError(cause instanceof Error ? cause.message : 'The edited PDF could not be created.')
    } finally {
      if (work.current === job) { work.current = null; setStatus('') }
    }
  }

  /* ----- Keyboard ----- */
  useEffect(() => {
    if (!pdf) return
    const onKey = (event: KeyboardEvent) => {
      if (dialog) return
      const typing = event.target instanceof HTMLElement && event.target.matches('input, textarea, select, [contenteditable="true"]')
      if (typing) return
      const command = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()
      if (command && key === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo() }
      else if (command && key === 'y') { event.preventDefault(); redo() }
      else if (command && key === 's') { event.preventDefault(); void save() }
      else if (command && key === 'd' && selected) { event.preventDefault(); duplicate() }
      else if ((event.key === 'Delete' || event.key === 'Backspace') && selected) { event.preventDefault(); remove() }
      else if (event.key === 'Escape') { if (selectedId) setSelectedId(null); else setTool('select') }
      else if (event.key === 'Enter' && selected?.kind === 'text') { event.preventDefault(); setEditingId(selected.id) }
      else if (event.key.startsWith('Arrow') && selected) {
        event.preventDefault()
        const size = dims.current.get(selected.page)
        if (!size) return
        const step = event.shiftKey ? 10 : 1
        const [dx, dy] = event.key === 'ArrowLeft' ? [-step, 0] : event.key === 'ArrowRight' ? [step, 0] : event.key === 'ArrowUp' ? [0, -step] : [0, step]
        update(translate(selected, dx / size.width, dy / size.height), true)
      } else if (!command && !event.altKey) {
        const shortcut: Record<string, Tool> = { v: 'select', e: 'edit-text', t: 'text', p: 'pen', h: 'highlight', w: 'whiteout', r: 'rect', o: 'ellipse', l: 'line', a: 'arrow' }
        if (shortcut[key]) setTool(shortcut[key])
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  const overlay = useCallback((page: number, info: { width: number; height: number; scale: number }) => {
    dims.current.set(page, { width: info.width, height: info.height })
    return <Overlay page={page} dims={info} scale={info.scale} objects={objects.filter(object => object.page === page)} tool={tool} style={style}
      selectedId={selectedId} editingId={editingId} onSelect={select} onCreate={create} onUpdate={update}
      onEdit={id => setEditingId(id)} onFinishEdit={finishEdit} onEditTextAt={(p, x, y) => void editTextAt(p, x, y)} />
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [objects, tool, style, selectedId, editingId, history.present, pdf])

  const activeTool = tools.find(item => item.id === tool)!
  const propsKind = selected?.kind ?? (tool === 'text' || tool === 'edit-text' ? 'text' : tool === 'highlight' ? 'highlight' : tool === 'marker' ? 'marker'
    : tool === 'pen' ? 'pen' : tool === 'rect' || tool === 'ellipse' ? 'rect' : tool === 'line' || tool === 'arrow' ? 'line' : tool === 'check' || tool === 'cross' ? 'stamp' : 'none')
  const kind = selected?.kind === 'ink' ? (selected.marker ? 'marker' : 'pen') : selected?.kind === 'ellipse' ? 'rect' : selected?.kind === 'arrow' ? 'line' : propsKind

  const properties = (() => {
    if (kind === 'text') return <>
      <Swatches value={style.color} options={colors.slice(0, 8)} label="Text colour" onPick={color => restyle({ color })} />
      <div className="ed-group" role="group" aria-label="Font">
        <select aria-label="Font" value={style.font} onChange={event => restyle({ font: event.target.value as FontName })}>
          {fonts.map(font => <option key={font.id} value={font.id}>{font.label}</option>)}
        </select>
        <button type="button" className="ed-mini" aria-label="Smaller text" onClick={() => restyle({ size: Math.max(4, style.size - (style.size > 24 ? 4 : 1)) })}>A−</button>
        <input className="ed-size" aria-label="Font size" inputMode="decimal" value={style.size} onChange={event => { const size = Number(event.target.value); if (size >= 4 && size <= 200) restyle({ size }) }} />
        <button type="button" className="ed-mini" aria-label="Larger text" onClick={() => restyle({ size: Math.min(200, style.size + (style.size >= 24 ? 4 : 1)) })}>A+</button>
        <button type="button" className="ed-mini" aria-label="Bold" aria-pressed={style.bold} onClick={() => restyle({ bold: !style.bold })}><Bold size={17} /></button>
        <button type="button" className="ed-mini" aria-label="Italic" aria-pressed={style.italic} onClick={() => restyle({ italic: !style.italic })}><Italic size={17} /></button>
      </div>
    </>
    if (kind === 'highlight' || kind === 'marker') return <Swatches value={style.highlight} options={highlights} label="Highlight colour" custom={false} onPick={highlight => restyle({ highlight })} />
    if (kind === 'pen' || kind === 'line' || kind === 'rect' || kind === 'stamp') return <>
      <Swatches value={style.color} options={colors.slice(0, 8)} label={kind === 'rect' ? 'Border colour' : 'Colour'} onPick={color => restyle({ color })} />
      {kind !== 'stamp' && <div className="ed-group" role="radiogroup" aria-label="Line thickness">
        {widths.map(width => <button key={width} type="button" role="radio" aria-checked={style.strokeWidth === width} aria-label={`${width} point line`} className="ed-mini ed-width" onClick={() => restyle({ strokeWidth: width })}>
          <span style={{ height: Math.min(8, width + 1) }} /></button>)}
      </div>}
      {kind === 'rect' && <div className="ed-group" role="group" aria-label="Fill">
        <button type="button" className="ed-mini" aria-pressed={style.fill === null} onClick={() => restyle({ fill: null })}>No fill</button>
        <Swatches value={style.fill} options={['#ffffff', '#fff3b0', '#d1e9ff', '#111111']} label="Fill colour" onPick={fill => restyle({ fill })} />
      </div>}
      {kind === 'stamp' && <div className="ed-group"><button type="button" className="ed-mini" aria-label="Smaller mark" onClick={() => restyle({ size: Math.max(6, style.size - 2) })}>−</button>
        <span className="ed-label">Size</span><button type="button" className="ed-mini" aria-label="Larger mark" onClick={() => restyle({ size: Math.min(72, style.size + 2) })}>+</button></div>}
    </>
    return null
  })()

  /* ----- Landing ----- */
  if (!file) return <section className="wrap tool-page editor" aria-labelledby="editor-title">
    <h1 id="editor-title">PDF Editor</h1>
    <p>Edit text, add your own, draw, highlight, white out, insert images and sign. Everything happens on this device.</p>
    <div className="editor-upload"><Upload accept=".pdf" multiple={false} onFiles={files => {
      if (files.length !== 1) { setOpenError('Choose a single PDF.'); return }
      setOpenError('')
      setFile(files[0])
    }} /></div>
    {openError && <p role="alert" className="error">{openError}</p>}
    <ul className="editor-features">
      <li><TextCursorInput size={20} /><span><strong>Edit existing text</strong> Tap a line to retype it in a matching font and colour.</span></li>
      <li><Pencil size={20} /><span><strong>Draw and annotate</strong> Pen, marker, highlighter, shapes, lines, arrows, ticks and crosses.</span></li>
      <li><SignatureIcon size={20} /><span><strong>Sign</strong> Draw, type or upload a signature and place it anywhere.</span></li>
      <li><ImagePlus size={20} /><span><strong>Images and whiteout</strong> Insert photos and logos, or cover content with the page colour.</span></li>
    </ul>
    <p className="hint">Edits are added to a new copy. Whiteout and Edit text cover the original content visually; the covered text remains in the file underneath, so do not use them to remove confidential information.</p>
  </section>

  /* ----- Workspace ----- */
  return <div className="ed-workspace" aria-label="PDF editor">
    <header className="ed-head">
      <button type="button" className="viewer-tool" aria-label="Close editor" onClick={requestClose}><ArrowLeft size={21} /></button>
      <h1 className="sr-only">PDF Editor</h1>
      <p className="ed-title" title={file.name}>{file.name}</p>
      <button type="button" className="viewer-tool ed-desktop" aria-pressed={sidebar} aria-label={sidebar ? 'Hide pages' : 'Show pages'} onClick={() => setSidebar(!sidebar)}><PanelLeft size={20} /></button>
      <button type="button" className="viewer-tool ed-desktop" aria-label="Zoom out" onClick={() => pages.current?.zoomBy(0.8)}><ZoomOut size={20} /></button>
      <button type="button" className="viewer-tool ed-desktop ed-zoom" aria-label="Fit to width" onClick={() => pages.current?.setZoom('width')}>{view?.percent ?? 100}%</button>
      <button type="button" className="viewer-tool ed-desktop" aria-label="Zoom in" onClick={() => pages.current?.zoomBy(1.25)}><ZoomIn size={20} /></button>
      <span className="ed-sep ed-desktop" aria-hidden="true" />
      <button type="button" className="viewer-tool" aria-label="Undo" disabled={!history.past.length && !live} onClick={undo}><Undo2 size={20} /></button>
      <button type="button" className="viewer-tool" aria-label="Redo" disabled={!history.future.length} onClick={redo}><Redo2 size={20} /></button>
      <button type="button" className="button primary ed-save" disabled={!history.present.length || !!status} onClick={() => void save()}><Download size={18} /> Save</button>
    </header>

    <div className="ed-tools" role="toolbar" aria-label="Editing tools">
      {tools.slice(0, 3).map(item => <button key={item.id} type="button" className="ed-tool" aria-pressed={tool === item.id} onClick={() => { setTool(item.id); setSelectedId(null) }}>{item.icon}<span>{item.label}</span></button>)}
      <button type="button" className="ed-tool" onClick={() => { if (signature) placeImage(signature.src, 'png', signature.width, signature.height, 'Signature', 0.28); else setDialog('signature') }}>
        <SignatureIcon size={20} /><span>{signature ? 'Signature' : 'Sign'}</span></button>
      {tools.slice(3).map(item => <button key={item.id} type="button" className="ed-tool" aria-pressed={tool === item.id} onClick={() => { setTool(item.id); setSelectedId(null) }}>{item.icon}<span>{item.label}</span></button>)}
      <button type="button" className="ed-tool" onClick={() => imageInput.current?.click()}><ImagePlus size={20} /><span>Image</span></button>
      {signature && <button type="button" className="ed-tool" onClick={() => setDialog('signature')}><SignatureIcon size={20} /><span>New sign</span></button>}
      <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp" hidden onChange={event => {
        const picked = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (picked) void loadImage(picked).then(image => placeImage(image.src, image.format, image.width, image.height, 'Image')).catch(() => setToast('That image could not be opened.'))
      }} />
    </div>

    <div className="ed-props" aria-label="Properties">
      {selected ? <>
        {properties}
        <div className="ed-group ed-actions">
          {selected.kind === 'text' && <button type="button" className="ed-mini" onClick={() => setEditingId(selected.id)}>Edit text</button>}
          <button type="button" className="ed-mini" aria-label="Duplicate" onClick={duplicate}><Copy size={17} /></button>
          <button type="button" className="ed-mini ed-danger" aria-label="Delete" onClick={() => remove()}><Trash2 size={17} /></button>
        </div>
      </> : <>{properties}<p className="ed-hint">{activeTool.hint}</p></>}
    </div>

    <div className="ed-body">
      <div className="ed-main">
        {pdf ? <PdfPages ref={pages} document={pdf} doubleTapZoom={false} onState={setView} overlay={overlay} className={tool === 'select' ? 'ed-pages' : 'ed-pages ed-drawing'} />
          : openError ? <div className="viewer-message"><p className="error" role="alert">{openError}</p><button type="button" className="button outline" onClick={closeWorkspace}>Choose another PDF</button></div>
          : <p className="viewer-message" role="status">Opening PDF…</p>}
        {pdf && view && <div className="ed-pagechip" aria-live="polite">Page {view.page} of {view.numPages}</div>}
      </div>
      {pdf && sidebar && <Suspense fallback={<aside className="pdf-sidebar" />}><Sidebar document={pdf} page={view?.page ?? 1} rotation={0} onSelect={page => pages.current?.goToPage(page)} /></Suspense>}
    </div>

    {toast && <div className="ed-toast" role="status">{toast}</div>}
    {dialog === 'signature' && <Suspense fallback={null}><SignaturePad onCancel={() => setDialog(null)} onDone={result => {
      setDialog(null)
      setSignature(result)
      placeImage(result.src, 'png', result.width, result.height, 'Signature', 0.28)
    }} /></Suspense>}
    {dialog === 'discard' && <Dialog title="Discard edits?" onClose={() => setDialog(null)}>
      <h2>Leave without saving?</h2>
      <p>Your edits to this PDF have not been saved and will be lost.</p>
      <div className="ed-modal-actions">
        <button type="button" className="button outline" onClick={() => setDialog(null)}>Keep editing</button>
        <button type="button" className="button primary ed-danger-button" onClick={closeWorkspace}>Discard edits</button>
      </div>
    </Dialog>}
    {dialog === 'save' && <Dialog title="Save PDF" onClose={status ? undefined : () => setDialog(null)}>
      {status ? <>
        <h2>Creating your PDF…</h2><p role="status">{status}</p>
        <div className="ed-modal-actions"><button type="button" className="button outline" onClick={() => { work.current?.cancel(); work.current = null; setStatus(''); setDialog(null) }}>Cancel</button></div>
      </> : error ? <>
        <h2>Could not create the PDF</h2><p role="alert" className="error">{error}</p>
        <div className="ed-modal-actions"><button type="button" className="button outline" onClick={() => setDialog(null)}>Back to editing</button></div>
      </> : output && url ? <>
        <h2>Your PDF is ready</h2>
        <p role="status">{output.name} · {(output.size / 1024 / 1024).toFixed(output.size > 1_048_576 ? 1 : 2)} MB</p>
        <div className="ed-modal-actions ed-save-actions">
          <DownloadOutput file={output} className="button primary" href={url} download={output.name}><Download size={17} /> Download PDF</DownloadOutput>
          <ShareOutput key={url} file={output} />
          <button type="button" className="button outline" onClick={() => setDialog(null)}>Keep editing</button>
        </div>
      </> : null}
    </Dialog>}
  </div>
}

