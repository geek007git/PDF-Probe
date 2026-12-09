import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  ArrowLeft, Bold, Brush, Check, Circle, Copy, Download, Eraser, Files, FormInput, Highlighter, ImagePlus, Italic, Maximize2, Minimize2, Minus,
  MousePointer2, MoveUpRight, Pencil, Redo2, Signature as SignatureIcon, Square, TextCursorInput, Trash2, Type, Undo2, X, ZoomIn, ZoomOut,
} from 'lucide-react'
import { submit } from '../../../packages/worker-runtime/client'
import { Upload } from './Upload'
import { ShareOutput } from './ShareOutput'
import { DownloadOutput } from './DownloadOutput'
import { openPdf, pdfErrorMessage } from './pdf/open'
import PdfPages from './pdf/PdfPages'
import type { PdfPagesHandle, PdfPagesState, Sheet } from './pdf/PdfPages'
import { useZoomControls } from './pdf/zoomControls'
import Overlay from './editor/Overlay'
import type { Style, Tool } from './editor/Overlay'
import { FormLayer, readWidgets } from './editor/FormFields'
import type { FieldValue, Widget } from './editor/FormFields'
import { baseline, loadImage, matchingFont, matchingLibraryFont, newId, sampleColors, toMarks, translate, turnImage, turnObject } from './editor/model'
import { sourceText } from './editor/source-text'
import { resolveFont } from './editor/font-library'
import type { LibraryFont } from './editor/font-library'
import { fontWeight } from '../../../packages/pdf-engine/font-catalog'
import type { SourceFont } from '../../../packages/pdf-engine/source-font'
import type { EditorObject, FontName, PageDims, TextObject } from './editor/model'
import type { Signature } from './editor/SignaturePad'
import { isAndroid, setImmersive } from './native'
import './viewer.css'
import './editor.css'

const PagePanel = lazy(() => import('./editor/PagePanel'))
const SignaturePad = lazy(() => import('./editor/SignaturePad'))
const FontPicker = lazy(() => import('./editor/FontPicker'))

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

/** Everything the user changed: added items, the page plan and form values. Undo and redo move between these. */
type Doc = { objects: EditorObject[]; sheets: Sheet[]; fields: Record<string, FieldValue> }
type History = { past: Doc[]; present: Doc; future: Doc[] }
const emptyDoc: Doc = { objects: [], sheets: [], fields: {} }
type TextItem = { str: string; x: number; y: number; w: number; h: number; size: number; horizontalScale: number; baselineY: number; color?: string; sourceFont?: SourceFont; originalFontName?: string; font: FontName; bold: boolean; italic: boolean }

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
  const editingFaces = useRef(new Set<FontFace>())
  const editRequest = useRef(0)
  const styleRequest = useRef(0)
  useEffect(() => {
    ++editRequest.current
    ++styleRequest.current
    const faces = editingFaces.current = new Set<FontFace>()
    return () => { faces.forEach(face => document.fonts.delete(face)); faces.clear(); if (editingFaces.current === faces) editingFaces.current = new Set() }
  }, [pdf])
  const [openError, setOpenError] = useState('')
  const [history, setHistory] = useState<History>({ past: [], present: emptyDoc, future: [] })
  const [live, setLive] = useState<EditorObject[] | null>(null)
  const [tool, setTool] = useState<Tool>('select')
  const [style, setStyle] = useState<Style>({ color: '#111111', fill: null, strokeWidth: 2, opacity: 1, font: 'helvetica', size: 14, bold: false, italic: false, highlight: '#ffe14d' })
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [view, setView] = useState<PdfPagesState>()
  const [sidebar, setSidebar] = useState(() => matchMedia('(min-width: 1100px)').matches)
  const [fullscreen, setFullscreen] = useState(false)
  const [widgets, setWidgets] = useState<Record<string, Widget[]>>({})
  const [dirty, setDirty] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [output, setOutput] = useState<File>()
  const [url, setUrl] = useState('')
  const [dialog, setDialog] = useState<'save' | 'discard' | 'signature' | 'fonts' | null>(null)
  const [signature, setSignature] = useState<Signature>()
  const pages = useRef<PdfPagesHandle>(null)
  const dims = useRef(new Map<number, PageDims>())
  const work = useRef<ReturnType<typeof submit> | null>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const textCache = useRef(new Map<string, Promise<TextItem[]>>())
  const nextKey = useRef(0)
  const original = useRef<Doc>(emptyDoc)
  const clipboard = useRef<EditorObject | null>(null)
  const lastInk = useRef<{ id: string; time: number } | null>(null)
  const pending = useRef<{ textId: string; coverId: string; original: string } | null>(null)
  const historyEntry = useRef(false)
  const doc = history.present
  const present = doc.objects
  const sheets = doc.sheets
  const objects = live ?? present
  const selected = objects.find(object => object.id === selectedId)
  const baseName = file ? file.name.replace(/\.pdf$/i, '') : 'document'

  /* ----- Open and close ----- */
  useEffect(() => {
    setPdf(undefined)
    setOpenError('')
    setHistory({ past: [], present: emptyDoc, future: [] })
    setWidgets({})
    setLive(null)
    setSelectedId(null)
    setEditingId(null)
    setDirty(false)
    setOutput(undefined)
    editRequest.current++
    dims.current.clear()
    textCache.current.clear()
    if (!file) return
    let ended = false
    let close: (() => void) | undefined
    void openPdf(file, undefined, true).then(opened => {
      if (ended) { opened.close(); return }
      close = opened.close
      const count = opened.document.numPages
      nextKey.current = count
      const start = { ...emptyDoc, sheets: Array.from({ length: count }, (_, index) => ({ key: index + 1, source: index + 1, rotate: 0 })) }
      original.current = start
      setHistory({ past: [], present: start, future: [] })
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
    if (dirty) setDialog('discard')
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
  dirtyRef.current = dirty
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
  const commitDoc = useCallback((change: (doc: Doc) => Doc) => {
    setHistory(current => {
      const next = change(current.present)
      return next === current.present ? current : { past: [...current.past, current.present].slice(-300), present: next, future: [] }
    })
    setLive(null)
    setDirty(true)
    setOutput(undefined)
  }, [])
  const commit = useCallback((next: EditorObject[]) => commitDoc(current => ({ ...current, objects: next })), [commitDoc])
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
      setLive([...present, object])
      setSelectedId(object.id)
      setEditingId(object.id)
      return
    }
    if (how === 'ink' && object.kind === 'ink') {
      // Strokes drawn in quick succession form one drawing, so a handwritten signature moves as one piece.
      const now = performance.now()
      const previous = lastInk.current && now - lastInk.current.time < 1600 ? present.find(item => item.id === lastInk.current!.id) : undefined
      if (previous?.kind === 'ink' && previous.page === object.page && previous.color === object.color && previous.strokeWidth === object.strokeWidth && previous.marker === object.marker) {
        commit(present.map(item => item.id === previous.id ? { ...previous, strokes: [...previous.strokes, ...object.strokes] } : item))
        lastInk.current = { id: previous.id, time: now }
      } else {
        commit([...present, object])
        lastInk.current = { id: object.id, time: now }
      }
      return
    }
    commit([...present, object])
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
    const existed = present.some(item => item.id === id)
    if (pair && pair.textId === id && object.text === pair.original) { setLive(null); setSelectedId(null); return }
    if (!object.text.trim()) {
      const next = objects.filter(item => item.id !== id)
      setSelectedId(null)
      if (existed || pair) commit(next); else setLive(null)
      return
    }
    const before = present.find(item => item.id === id)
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
  async function restyle(patch: Partial<Style>) {
    const request = ++styleRequest.current
    const next = { ...style, ...patch, ...('font' in patch ? { libraryFont: undefined } : {}) }
    if (next.libraryFont && ('bold' in patch || 'italic' in patch)) {
      try {
        const font = await resolveFont(next.libraryFont.name, 'bold' in patch ? next.bold ? 700 : 400 : next.libraryFont.weight, next.italic)
        if (request !== styleRequest.current) return
        if (!font) { setToast('Choose the required font style from More fonts or import its font file.'); return }
        next.libraryFont = font; next.bold = font.weight >= 600; next.italic = font.italic
      } catch { setToast('That font style could not be loaded. Try More fonts.'); return }
    }
    setStyle(next)
    if (!selected) return
    let changed: EditorObject = selected
    if (selected.kind === 'text') changed = { ...selected, color: next.color, font: next.font, size: next.size, bold: next.bold, italic: next.italic, libraryFont: next.libraryFont,
      ...('font' in patch || 'bold' in patch || 'italic' in patch ? { sourceFont: undefined, originalFontName: undefined } : {}) }
    else if (selected.kind === 'highlight') changed = { ...selected, fill: next.highlight }
    else if (selected.kind === 'rect' || selected.kind === 'ellipse') changed = { ...selected, stroke: next.color, fill: next.fill, strokeWidth: next.strokeWidth }
    else if (selected.kind === 'line' || selected.kind === 'arrow') changed = { ...selected, color: next.color, strokeWidth: next.strokeWidth }
    else if (selected.kind === 'ink') changed = selected.marker ? { ...selected, color: next.highlight } : { ...selected, color: next.color, strokeWidth: next.strokeWidth }
    if (changed !== selected) update(changed, true)
  }
  function chooseLibraryFont(font: LibraryFont) {
    ++editRequest.current
    ++styleRequest.current
    setStyle(current => ({ ...current, libraryFont: font, bold: font.weight >= 600, italic: font.italic }))
    if (selected?.kind === 'text') update({ ...selected, libraryFont: font, sourceFont: undefined, bold: font.weight >= 600, italic: font.italic }, true)
    setDialog(null)
  }
  function select(id: string | null) {
    ++styleRequest.current
    ++editRequest.current
    setSelectedId(id)
    const object = objects.find(item => item.id === id)
    if (!object) return
    // Show the selected item's own settings in the toolbar.
    if (object.kind === 'text') setStyle(current => ({ ...current, color: object.color, font: object.font, size: object.size, bold: object.bold, italic: object.italic, libraryFont: object.libraryFont }))
    else if (object.kind === 'rect' || object.kind === 'ellipse') setStyle(current => ({ ...current, color: object.stroke ?? current.color, fill: object.fill, strokeWidth: object.strokeWidth }))
    else if (object.kind === 'line' || object.kind === 'arrow' || (object.kind === 'ink' && !object.marker)) setStyle(current => ({ ...current, color: object.color, strokeWidth: object.strokeWidth }))
  }
  function centerOfView() {
    const page = sheets[(view?.page ?? 1) - 1]?.key ?? 1
    return { page, dims: dims.current.get(page) }
  }

  /* ----- Pages ----- */
  const sheetOf = (key: number) => sheets.find(sheet => sheet.key === key)
  async function rotateSheet(key: number, quarters: number) {
    const size = dims.current.get(key)
    // Items on the page turn with it.
    const turned = await Promise.all(present.map(async object => {
      if (object.page !== key || !size) return object
      const next = turnObject(object, size, quarters)
      return next.kind === 'image' ? { ...next, src: await turnImage(next.src, next.format, quarters) } : next
    }))
    commitDoc(current => ({ ...current, objects: turned, sheets: current.sheets.map(sheet => sheet.key === key ? { ...sheet, rotate: (((sheet.rotate + quarters * 90) % 360) + 360) % 360 } : sheet) }))
    if (size && quarters % 2) dims.current.set(key, { width: size.height, height: size.width })
    setSelectedId(null)
  }
  function duplicateSheet(key: number) {
    const index = sheets.findIndex(sheet => sheet.key === key)
    if (index < 0) return
    const copy = { ...sheets[index], key: ++nextKey.current }
    const size = dims.current.get(key)
    if (size) dims.current.set(copy.key, size)
    commitDoc(current => ({
      ...current,
      sheets: [...current.sheets.slice(0, index + 1), copy, ...current.sheets.slice(index + 1)],
      objects: [...current.objects, ...current.objects.filter(object => object.page === key).map(object => ({ ...object, id: newId(), page: copy.key }))],
    }))
    requestAnimationFrame(() => pages.current?.goToPage(index + 2))
  }
  function blankAfter(key: number) {
    const index = sheets.findIndex(sheet => sheet.key === key)
    const size = dims.current.get(key) ?? { width: 595.28, height: 841.89 }
    const blank: Sheet = { key: ++nextKey.current, source: null, rotate: 0, width: size.width, height: size.height }
    dims.current.set(blank.key, size)
    commitDoc(current => ({ ...current, sheets: [...current.sheets.slice(0, index + 1), blank, ...current.sheets.slice(index + 1)] }))
    requestAnimationFrame(() => pages.current?.goToPage(index + 2))
  }
  function deleteSheet(key: number) {
    if (sheets.length < 2) return
    const index = sheets.findIndex(sheet => sheet.key === key)
    commitDoc(current => ({ ...current, sheets: current.sheets.filter(sheet => sheet.key !== key), objects: current.objects.filter(object => object.page !== key) }))
    setSelectedId(null)
    setToast(`Page ${index + 1} deleted. Use Undo to restore it.`)
  }
  function moveSheet(key: number, to: number) {
    const from = sheets.findIndex(sheet => sheet.key === key)
    if (from < 0 || from === to) return
    commitDoc(current => {
      const next = current.sheets.filter(sheet => sheet.key !== key)
      next.splice(Math.max(0, Math.min(next.length, to)), 0, current.sheets[from])
      return { ...current, sheets: next }
    })
    requestAnimationFrame(() => pages.current?.goToPage(to + 1))
  }

  /* ----- Form fields ----- */
  // Read the fields of the pages around the one on screen, once per page and orientation.
  const loading = useRef(new Set<string>())
  useEffect(() => { loading.current.clear() }, [pdf])
  const viewPage = view?.page ?? 1
  useEffect(() => {
    if (!pdf) return
    for (const sheet of sheets.slice(Math.max(0, viewPage - 4), viewPage + 3)) {
      const id = `${sheet.source}:${sheet.rotate}`
      if (!sheet.source || loading.current.has(id)) continue
      loading.current.add(id)
      void pdf.getPage(sheet.source)
        .then(page => readWidgets(page, (page.rotate + sheet.rotate) % 360))
        .then(found => setWidgets(current => ({ ...current, [id]: found })))
        .catch(() => loading.current.delete(id))
    }
  }, [pdf, sheets, viewPage])
  const setField = useCallback((name: string, value: FieldValue) => {
    commitDoc(current => current.fields[name] === value ? current : { ...current, fields: { ...current.fields, [name]: value } })
  }, [commitDoc])
  const currentSheet = sheets[viewPage - 1]
  const fieldCount = currentSheet ? widgets[`${currentSheet.source}:${currentSheet.rotate}`]?.length ?? 0 : 0

  /* ----- Full screen ----- */
  async function toggleFullscreen() {
    const next = !fullscreen
    if (isAndroid) { await setImmersive(next).catch(() => {}); setFullscreen(next); return }
    try {
      if (next) await document.documentElement.requestFullscreen()
      else if (document.fullscreenElement) await document.exitFullscreen()
    } catch { setToast('Full screen is not available here.') }
  }
  useEffect(() => {
    if (isAndroid) return
    const sync = () => setFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  useEffect(() => () => { if (isAndroid) void setImmersive(false).catch(() => {}) }, [])
  useEffect(() => {
    if (file) return
    if (isAndroid) void setImmersive(false).catch(() => {})
    else if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    setFullscreen(false)
  }, [file])
  useZoomControls(!!pdf, pages)
  function placeImage(src: string, format: 'png' | 'jpg', width: number, height: number, label: string, share = 0.4) {
    const { page, dims: size } = centerOfView()
    if (!size) return
    const aspect = (height / width) * (size.width / size.height)
    let w = share
    let h = w * aspect
    if (h > 0.6) { h = 0.6; w = h / aspect }
    const object: EditorObject = { id: newId(), kind: 'image', page, x: (1 - w) / 2, y: (1 - h) / 2, w, h, src, format, label }
    commit([...present, object])
    setSelectedId(object.id)
    setTool('select')
    setToast(`${label} added to page ${page}. Drag to move it.`)
  }

  /* ----- Edit existing text ----- */
  /** Text lines of a displayed page that read left to right on screen, in fractions of the page. */
  function textItems(key: number) {
    const sheet = sheetOf(key)
    const id = `${sheet?.source}:${sheet?.rotate}`
    let entry = textCache.current.get(id)
    if (!entry && pdf && sheet?.source) {
      const source = sheet.source
      const turn = sheet.rotate
      entry = (async () => {
        const proxy = await pdf.getPage(source)
        const viewport = proxy.getViewport({ scale: 1, rotation: (proxy.rotate + turn) % 360 })
        const content = await proxy.getTextContent()
        const faces = editingFaces.current
        const appearance = await sourceText(proxy, face => { if (editingFaces.current === faces) { document.fonts.add(face); faces.add(face) } })
          .catch(() => ({ fonts: new Map<string, SourceFont>(), paints: [] as Array<{ text: string; font: string; color?: string }> }))
        let paintIndex = 0
        const items: TextItem[] = []
        for (const item of content.items) {
          if (!('str' in item) || !item.str.trim()) continue
          const [a, b, c, d, e, f] = item.transform
          const along = Math.hypot(a, b)
          const size = Math.hypot(c, d)
          if (!along || !size) continue
          const [ux, uy, vx, vy] = [a / along, b / along, c / size, d / size]
          // Only text that runs left to right on screen can be retyped in an upright box.
          const [sx, sy] = viewport.convertToViewportPoint(e, f)
          const [tx, ty] = viewport.convertToViewportPoint(e + ux, f + uy)
          if (!(tx - sx > 0) || Math.abs(ty - sy) > 0.02 * (tx - sx)) continue
          const corners = [[-0.24, 0], [-0.24, item.width], [0.95, 0], [0.95, item.width]].map(([up, run]) =>
            viewport.convertToViewportPoint(e + ux * run + vx * size * up, f + uy * run + vy * size * up))
          const xs = corners.map(point => point[0])
          const ys = corners.map(point => point[1])
          const family = content.styles[item.fontName]?.fontFamily ?? ''
          let name = ''
          try { name = String((proxy.commonObjs.get(item.fontName) as { name?: string } | undefined)?.name ?? '') } catch { /* font not loaded */ }
          const paintAt = appearance.paints.findIndex((paint, index) => index >= paintIndex && paint.font === item.fontName && paint.text === item.str)
          const paint = paintAt >= 0 ? appearance.paints[paintAt] : undefined
          if (paintAt >= 0) paintIndex = paintAt + 1
          items.push({
            str: item.str, x: Math.min(...xs) / viewport.width, y: Math.min(...ys) / viewport.height,
            w: (Math.max(...xs) - Math.min(...xs)) / viewport.width, h: (Math.max(...ys) - Math.min(...ys)) / viewport.height,
            size, horizontalScale: along / size, baselineY: sy / viewport.height, color: paint?.color, sourceFont: appearance.fonts.get(item.fontName), originalFontName: name || 'Unknown font',
            font: /mono|courier/i.test(family + name) ? 'courier' : /serif/i.test(family) && !/sans/i.test(family) || /times|roman|georgia|garamond/i.test(name) ? 'times' : 'helvetica',
            bold: /bold|black|heavy|semibold/i.test(name), italic: /italic|oblique/i.test(name),
          })
        }
        return items
      })()
      textCache.current.set(id, entry)
    }
    return entry ?? Promise.resolve([])
  }
  async function editTextAt(page: number, x: number, y: number) {
    const request = ++editRequest.current
    const size = dims.current.get(page)
    if (!size) return
    const items = await textItems(page).catch(() => [])
    if (request !== editRequest.current) return
    const slack = 4 / size.width
    const item = items.find(entry => x >= entry.x - slack && x <= entry.x + entry.w + slack && y >= entry.y - slack && y <= entry.y + entry.h + slack)
    if (!item) { setToast('No editable text found there. Tap directly on a line of text.'); return }
    let libraryFont: LibraryFont | undefined
    try {
      setToast(`Finding ${item.originalFontName?.replace(/^[A-Z]{6}\+/, '') || 'matching font'}…`)
      libraryFont = await resolveFont(item.originalFontName ?? '', fontWeight(item.originalFontName ?? '', item.bold), item.italic)
    } catch { /* Embedded fonts remain usable when downloads are unavailable. */ }
    if (request !== editRequest.current) return
    setToast('')
    const pad = 1 / size.width
    const cover = { x: item.x - pad, y: item.y - pad, w: item.w + pad * 2, h: item.h + pad * 2 }
    const { background, ink } = sampleColors(pages.current?.pageCanvas(page), cover)
    const coverObject: EditorObject = { id: newId(), kind: 'whiteout', page, ...cover, fill: background, stroke: null, strokeWidth: 0, opacity: 1 }
    const fontSize = item.size
    const text: TextObject = { id: newId(), kind: 'text', page, x: item.x, y: item.baselineY - baseline[item.font] * fontSize / size.height, text: item.str, size: fontSize, font: item.font, bold: item.bold, italic: item.italic, color: item.color ?? ink, sourceFont: item.sourceFont, libraryFont, originalFontName: item.originalFontName, horizontalScale: item.horizontalScale }
    setStyle(current => ({ ...current, font: text.font, size: text.size, color: text.color, bold: text.bold, italic: text.italic, libraryFont }))
    pending.current = { textId: text.id, coverId: coverObject.id, original: item.str }
    setLive([...present, coverObject, text])
    setSelectedId(text.id)
    setEditingId(text.id)
  }

  /* ----- Export ----- */
  async function save() {
    if (editingId) finishEdit()
    if (!file || work.current) return
    if (!pdf) return
    // Items refer to pages by key; the saved PDF numbers pages in their new order.
    const order = new Map(sheets.map((sheet, index) => [sheet.key, index + 1]))
    const placed = present.filter(object => order.has(object.page)).map(object => ({ ...object, page: order.get(object.page)! }))
    const sizes = new Map<number, PageDims>()
    sheets.forEach((sheet, index) => { const size = dims.current.get(sheet.key); if (size) sizes.set(index + 1, size) })
    const marks = toMarks(placed, sizes)
    const unchanged = sheets.length === pdf.numPages && sheets.every((sheet, index) => sheet.source === index + 1 && !sheet.rotate)
    const plan = unchanged ? undefined : sheets.map(sheet => sheet.source ? { source: sheet.source, rotate: sheet.rotate } : { source: null, rotate: sheet.rotate, width: sheet.width, height: sheet.height })
    const fields = Object.entries(doc.fields).map(([name, value]) => ({ name, value }))
    if (!marks.length && !plan && !fields.length) { setToast('Make a change first.'); return }
    setError('')
    setOutput(undefined)
    setDialog('save')
    const job = submit({ id: 'edit-pdf', files: [file], options: { marks, ...(plan ? { pages: plan } : {}), ...(fields.length ? { fields } : {}) } }, (stage, complete, total) => setStatus(total ? `${stage} (${complete} of ${total})` : stage))
    work.current = job
    try {
      const result = await job.result
      if (work.current !== job) return
      setOutput(new File([result.file.bytes as Uint8Array<ArrayBuffer>], `${baseName}-edited.pdf`, { type: 'application/pdf' }))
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
      else if (command && (key === 'c' || key === 'x') && selected) {
        event.preventDefault()
        clipboard.current = selected
        if (key === 'x') remove()
      } else if (command && key === 'v' && clipboard.current) {
        event.preventDefault()
        const target = centerOfView().page
        const source = clipboard.current
        const copy = { ...(source.page === target ? translate(source, 0.02, 0.02) : source), id: newId(), page: target }
        clipboard.current = copy
        commit([...objects, copy])
        setSelectedId(copy.id)
      }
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

  const none = useMemo<EditorObject[]>(() => [], [])
  const byPage = useMemo(() => {
    const groups = new Map<number, EditorObject[]>()
    for (const object of objects) {
      const list = groups.get(object.page)
      if (list) list.push(object); else groups.set(object.page, [object])
    }
    return groups
  }, [objects])
  const noWidgets = useMemo<Widget[]>(() => [], [])
  const overlay = useCallback((page: number, info: { width: number; height: number; scale: number }) => {
    dims.current.set(page, { width: info.width, height: info.height })
    const sheet = sheets.find(item => item.key === page)
    return <>
      <Overlay page={page} dims={info} scale={info.scale} objects={byPage.get(page) ?? none} tool={tool} style={style}
        selectedId={selectedId} editingId={editingId} onSelect={select} onCreate={create} onUpdate={update}
        onEdit={id => setEditingId(id)} onFinishEdit={finishEdit} onEditTextAt={(p, x, y) => void editTextAt(p, x, y)} />
      <FormLayer page={page} widgets={sheet ? widgets[`${sheet.source}:${sheet.rotate}`] ?? noWidgets : noWidgets} values={doc.fields} dims={info} scale={info.scale}
        interactive={tool === 'select'} onChange={setField} />
    </>
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [byPage, none, tool, style, selectedId, editingId, present, pdf, sheets, widgets, doc.fields, setField])

  const activeTool = tools.find(item => item.id === tool)!
  const propsKind = selected?.kind ?? (tool === 'text' || tool === 'edit-text' ? 'text' : tool === 'highlight' ? 'highlight' : tool === 'marker' ? 'marker'
    : tool === 'pen' ? 'pen' : tool === 'rect' || tool === 'ellipse' ? 'rect' : tool === 'line' || tool === 'arrow' ? 'line' : tool === 'check' || tool === 'cross' ? 'stamp' : 'none')
  const kind = selected?.kind === 'ink' ? (selected.marker ? 'marker' : 'pen') : selected?.kind === 'ellipse' ? 'rect' : selected?.kind === 'arrow' ? 'line' : propsKind

  const properties = (() => {
    if (kind === 'text') return <>
      <Swatches value={style.color} options={colors.slice(0, 8)} label="Text colour" onPick={color => restyle({ color })} />
      <div className="ed-group" role="group" aria-label="Font">
        <select aria-label="Font" value={selected?.kind === 'text' && matchingFont(selected) ? 'original' : style.libraryFont ? 'library' : style.font} onChange={event => { if (!['original', 'library'].includes(event.target.value)) restyle({ font: event.target.value as FontName }) }}>
          {selected?.kind === 'text' && matchingFont(selected) && <option value="original">{selected.sourceFont!.name.replace(/^[A-Z]{6}\+/, '')}</option>}
          {style.libraryFont && <option value="library">{style.libraryFont.name} {style.libraryFont.weight}{style.libraryFont.italic ? ' Italic' : ''}</option>}
          {fonts.map(font => <option key={font.id} value={font.id}>{font.label}</option>)}
        </select>
        <button type="button" className="ed-mini" onClick={() => setDialog('fonts')}>More fonts</button>
        <button type="button" className="ed-mini" aria-label="Smaller text" onClick={() => restyle({ size: Math.max(4, style.size - (style.size > 24 ? 4 : 1)) })}>A−</button>
        <input className="ed-size" aria-label="Font size" inputMode="decimal" value={style.size} onChange={event => { const size = Number(event.target.value); if (size >= 4 && size <= 200) restyle({ size }) }} />
        <button type="button" className="ed-mini" aria-label="Larger text" onClick={() => restyle({ size: Math.min(200, style.size + (style.size >= 24 ? 4 : 1)) })}>A+</button>
        <button type="button" className="ed-mini" aria-label="Bold" aria-pressed={style.bold} onClick={() => restyle({ bold: !style.bold })}><Bold size={17} /></button>
        <button type="button" className="ed-mini" aria-label="Italic" aria-pressed={style.italic} onClick={() => restyle({ italic: !style.italic })}><Italic size={17} /></button>
      </div>
      {selected?.kind === 'text' && (selected.originalFontName || selected.libraryFont) && <span className="hint" role="status">{matchingFont(selected) ? `Original font: ${selected.originalFontName!.replace(/^[A-Z]{6}\+/, '')}`
        : matchingLibraryFont(selected) ? `${selected.libraryFont!.kind === 'substitute' ? 'Substitute font' : 'Matched font'}: ${selected.libraryFont!.name}`
        : 'The original font or some characters are unavailable. A substitute font is shown and will be saved.'}</span>}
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
    <p>Edit text, fill forms, sign, draw, highlight, white out, insert images, and rotate, reorder, add or delete pages. Everything happens on this device.</p>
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
      <li><FormInput size={20} /><span><strong>Fill forms</strong> Type into the PDF’s own form fields, tick boxes and pick options.</span></li>
      <li><Files size={20} /><span><strong>Organise pages</strong> Rotate, reorder, duplicate, insert blank pages or delete pages.</span></li>
    </ul>
    <p className="hint">Edits are added to a new copy. Whiteout and Edit text cover the original content visually; the covered text remains in the file underneath, so do not use them to remove confidential information.</p>
  </section>

  /* ----- Workspace ----- */
  return <div className="ed-workspace" aria-label="PDF editor">
    <header className="ed-head">
      <button type="button" className="viewer-tool" aria-label="Close editor" onClick={requestClose}><ArrowLeft size={21} /></button>
      <h1 className="sr-only">PDF Editor</h1>
      <p className="ed-title" title={file.name}>{file.name}</p>
      <button type="button" className="viewer-tool" aria-pressed={sidebar} aria-label={sidebar ? 'Hide pages' : 'Show pages'} title="Pages" onClick={() => setSidebar(!sidebar)}><Files size={20} /></button>
      <button type="button" className="viewer-tool ed-desktop" aria-label="Zoom out" onClick={() => pages.current?.zoomBy(0.8)}><ZoomOut size={20} /></button>
      <button type="button" className="viewer-tool ed-desktop ed-zoom" aria-label="Fit to width" onClick={() => pages.current?.setZoom('width')}>{view?.percent ?? 100}%</button>
      <button type="button" className="viewer-tool ed-desktop" aria-label="Zoom in" onClick={() => pages.current?.zoomBy(1.25)}><ZoomIn size={20} /></button>
      <button type="button" className="viewer-tool" aria-label={fullscreen ? 'Exit full screen' : 'Full screen'} title={fullscreen ? 'Exit full screen' : 'Full screen'} onClick={() => void toggleFullscreen()}>
        {fullscreen ? <Minimize2 size={20} /> : <Maximize2 size={20} />}</button>
      <span className="ed-sep ed-desktop" aria-hidden="true" />
      <button type="button" className="viewer-tool" aria-label="Undo" disabled={!history.past.length && !live} onClick={undo}><Undo2 size={20} /></button>
      <button type="button" className="viewer-tool" aria-label="Redo" disabled={!history.future.length} onClick={redo}><Redo2 size={20} /></button>
      <button type="button" className="button primary ed-save" aria-label="Save" disabled={doc === original.current || !!status} onClick={() => void save()}><Download size={18} /><span>Save</span></button>
    </header>

    <div className="ed-tools" role="toolbar" aria-label="Editing tools">
      {tools.slice(0, 3).map(item => <button key={item.id} type="button" className="ed-tool" aria-label={item.label} title={item.label} aria-pressed={tool === item.id} onClick={() => { setTool(item.id); setSelectedId(null) }}>{item.icon}<span>{item.label}</span></button>)}
      <button type="button" className="ed-tool" aria-label={signature ? 'Signature' : 'Sign'} title={signature ? 'Signature' : 'Sign'} onClick={() => { if (signature) placeImage(signature.src, 'png', signature.width, signature.height, 'Signature', 0.28); else setDialog('signature') }}>
        <SignatureIcon size={20} /><span>{signature ? 'Signature' : 'Sign'}</span></button>
      {tools.slice(3).map(item => <button key={item.id} type="button" className="ed-tool" aria-label={item.label} title={item.label} aria-pressed={tool === item.id} onClick={() => { setTool(item.id); setSelectedId(null) }}>{item.icon}<span>{item.label}</span></button>)}
      <button type="button" className="ed-tool" aria-label="Image" title="Image" onClick={() => imageInput.current?.click()}><ImagePlus size={20} /><span>Image</span></button>
      {signature && <button type="button" className="ed-tool" aria-label="New sign" title="New sign" onClick={() => setDialog('signature')}><SignatureIcon size={20} /><span>New sign</span></button>}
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
      </> : <>{properties}<p className="ed-hint">{tool === 'select' && fieldCount ? `This page has ${fieldCount} form ${fieldCount === 1 ? 'field' : 'fields'}: tap one to fill it in. ` : ''}{activeTool.hint}</p></>}
    </div>

    <div className="ed-body">
      <div className="ed-main">
        {pdf && sheets.length ? <PdfPages ref={pages} document={pdf} sheets={sheets} forms doubleTapZoom={false} onState={setView} overlay={overlay} className={tool === 'select' ? 'ed-pages' : 'ed-pages ed-drawing'} />
          : openError ? <div className="viewer-message"><p className="error" role="alert">{openError}</p><button type="button" className="button outline" onClick={closeWorkspace}>Choose another PDF</button></div>
          : <p className="viewer-message" role="status">Opening PDF…</p>}
        {pdf && view && <div className="ed-pagechip" aria-live="polite">Page {view.page} of {view.numPages}</div>}
      </div>
      {pdf && sidebar && sheets.length > 0 && <Suspense fallback={<aside className="pdf-sidebar" />}><PagePanel document={pdf} sheets={sheets} current={view?.page ?? 1}
        onGo={page => { pages.current?.goToPage(page); if (matchMedia('(max-width: 760px)').matches) setSidebar(false) }}
        onRotate={(key, quarters) => void rotateSheet(key, quarters)} onDuplicate={duplicateSheet} onBlank={blankAfter} onDelete={deleteSheet} onMove={moveSheet}
        onClose={() => setSidebar(false)} /></Suspense>}
    </div>

    {toast && <div className="ed-toast" role="status">{toast}</div>}
    {dialog === 'fonts' && <Suspense fallback={null}><FontPicker onClose={() => setDialog(null)} onChoose={chooseLibraryFont} /></Suspense>}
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

