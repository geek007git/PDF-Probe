import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { PDFDocumentProxy, TextLayer } from 'pdfjs-dist'
import {
  ChevronDown, ChevronLeft, ChevronRight, ChevronUp, EllipsisVertical, Maximize2, Minimize2, MoonStar,
  PanelLeft, PenLine, RotateCw, Search, X, ZoomIn, ZoomOut,
} from 'lucide-react'
import { Upload } from './Upload'
import { openPdf, pdfErrorMessage } from './pdf/open'
import PdfPages from './pdf/PdfPages'
import type { PdfPagesHandle, PdfPagesState } from './pdf/PdfPages'
import { highlight, searchDocument } from './pdf/search'
import type { Match } from './pdf/search'
import { isAndroid, setImmersive } from './native'
import { useZoomControls } from './pdf/zoomControls'
import './viewer.css'

const Sidebar = lazy(() => import('./pdf/Sidebar'))
const zoomSteps = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8]

export default function Viewer({ initialFile, onEdit }: { initialFile?: File; onEdit: (file: File) => void }) {
  const [file, setFile] = useState(initialFile)
  const [error, setError] = useState('')
  const [pdf, setPdf] = useState<PDFDocumentProxy>()
  const [needsPassword, setNeedsPassword] = useState(false)
  const [password, setPassword] = useState('')
  const [attempt, setAttempt] = useState<string>()
  const [state, setState] = useState<PdfPagesState>()
  const [pageInput, setPageInput] = useState('1')
  const [rotation, setRotation] = useState(0)
  const [invert, setInvert] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [chrome, setChrome] = useState(true)
  const [sidebar, setSidebar] = useState(() => matchMedia('(min-width: 1000px)').matches)
  const [menu, setMenu] = useState(false)
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<Match[]>([])
  const [scanned, setScanned] = useState(0)
  const [hit, setHit] = useState(0)
  const pages = useRef<PdfPagesHandle>(null)
  const frame = useRef<HTMLDivElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const layers = useRef(new Map<number, TextLayer>())
  /** History entries this viewer added: one while a document is open, one more in full screen. Back removes them in turn. */
  const historyEntry = useRef(false)
  const workspaceEntry = useRef(false)
  /** popstate events caused by the viewer's own history.back()/go() calls. */
  const ignorePop = useRef(0)

  // Open the document. A password prompt retries with the entered password.
  useEffect(() => {
    setPdf(undefined)
    setError('')
    setState(undefined)
    setMatches([])
    layers.current.clear()
    if (!file) return
    let ended = false
    let close: (() => void) | undefined
    void openPdf(file, attempt).then(opened => {
      if (ended) { opened.close(); return }
      close = opened.close
      setNeedsPassword(false)
      setPdf(opened.document)
    }).catch(cause => {
      if (ended) return
      if (cause instanceof Error && cause.name === 'PasswordException') { setNeedsPassword(true); setError(attempt ? pdfErrorMessage(cause) : '') }
      else setError(pdfErrorMessage(cause))
    })
    return () => { ended = true; close?.() }
  }, [file, attempt])

  useEffect(() => { if (state) setPageInput(String(state.page)) }, [state?.page])

  /* ----- Window ----- */
  // An open document fills the window. Back closes it, so the system Back gesture never leaves the app by surprise.
  useEffect(() => {
    if (!file) return
    const root = window.document.documentElement
    root.dataset.workspace = 'viewer'
    history.pushState({ ...history.state, viewerWorkspace: true }, '', location.href)
    workspaceEntry.current = true
    return () => {
      delete root.dataset.workspace
      if (workspaceEntry.current) { workspaceEntry.current = false; ignorePop.current++; history.back() }
    }
  }, [file])
  useZoomControls(!!pdf, pages)

  /* ----- Full screen ----- */
  const leaveFullscreen = useCallback(() => {
    setFullscreen(false)
    setChrome(true)
    void setImmersive(false).catch(() => {})
    if (window.document.fullscreenElement) void window.document.exitFullscreen().catch(() => {})
  }, [])
  const exitFullscreen = useCallback((fromHistory = false) => {
    leaveFullscreen()
    if (historyEntry.current) {
      historyEntry.current = false
      if (!fromHistory) { ignorePop.current++; history.back() }
    }
  }, [leaveFullscreen])
  function enterFullscreen() {
    setFullscreen(true)
    setMenu(false)
    if (isAndroid) void setImmersive(true).catch(() => {})
    else if (!matchMedia('(pointer: coarse)').matches) void frame.current?.requestFullscreen?.().catch(() => {})
    // The system Back gesture leaves full screen instead of the viewer.
    history.pushState({ ...history.state, viewerFullscreen: true }, '', location.href)
    historyEntry.current = true
  }
  useEffect(() => {
    const onPop = () => {
      if (ignorePop.current) { ignorePop.current--; return }
      if (historyEntry.current) exitFullscreen(true)
      else if (workspaceEntry.current) { workspaceEntry.current = false; reset() }
    }
    const onChange = () => { if (!window.document.fullscreenElement && fullscreen && !isAndroid && !matchMedia('(pointer: coarse)').matches) exitFullscreen() }
    addEventListener('popstate', onPop)
    window.document.addEventListener('fullscreenchange', onChange)
    return () => { removeEventListener('popstate', onPop); window.document.removeEventListener('fullscreenchange', onChange) }
  }, [fullscreen, exitFullscreen])
  useEffect(() => {
    window.document.documentElement.toggleAttribute('data-viewer-fullscreen', fullscreen)
    return () => window.document.documentElement.removeAttribute('data-viewer-fullscreen')
  }, [fullscreen])
  useEffect(() => () => { if (historyEntry.current) { historyEntry.current = false; void setImmersive(false).catch(() => {}) } }, [])

  /* ----- Search ----- */
  useEffect(() => {
    if (!pdf || !searching) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setScanned(0)
      void searchDocument(pdf, query, controller.signal, (found, count) => {
        setMatches(found)
        setScanned(count)
      }).catch(() => {})
    }, 220)
    setHit(0)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [pdf, query, searching])
  const current = matches[hit]
  // Group matches by page once, instead of filtering the whole list for every page layer.
  const byPage = useMemo(() => {
    const groups = new Map<number, Match[]>()
    if (searching) for (const match of matches) {
      const list = groups.get(match.page)
      if (list) list.push(match); else groups.set(match.page, [match])
    }
    return groups
  }, [matches, searching])
  const paint = useCallback((page: number, layer: TextLayer) => highlight(layer, byPage.get(page) ?? [], current), [byPage, current])
  useEffect(() => {
    for (const [page, layer] of layers.current) paint(page, layer)
  }, [paint])
  useEffect(() => {
    if (current) pages.current?.reveal(current.page, current.x, current.y)
  }, [current])
  function step(direction: number) {
    if (matches.length) setHit((hit + direction + matches.length) % matches.length)
  }
  function closeSearch() {
    setSearching(false)
    setQuery('')
    setMatches([])
  }

  /* ----- Keyboard shortcuts ----- */
  useEffect(() => {
    if (!pdf) return
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && event.target.matches('input, textarea, select, [contenteditable="true"]')
      const command = event.ctrlKey || event.metaKey
      if (command && event.key.toLowerCase() === 'f') { event.preventDefault(); setSearching(true); requestAnimationFrame(() => searchInput.current?.select()) }
      else if (event.key === 'Escape') { if (searching) closeSearch(); else if (fullscreen) exitFullscreen(); setMenu(false) }
      else if (typing || command || event.altKey) return
      else if (event.key === 'ArrowRight' || event.key === 'n') pages.current?.goToPage((state?.page ?? 1) + 1)
      else if (event.key === 'ArrowLeft' || event.key === 'p') pages.current?.goToPage((state?.page ?? 1) - 1)
      else if (event.key === 'f') fullscreen ? exitFullscreen() : enterFullscreen()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  function goTo(event: FormEvent) {
    event.preventDefault()
    const number = Number(pageInput)
    if (pdf && Number.isInteger(number) && number >= 1 && number <= pdf.numPages) pages.current?.goToPage(number)
    else setPageInput(String(state?.page ?? 1))
    ;(window.document.activeElement as HTMLElement | null)?.blur()
  }
  function zoomStep(direction: 1 | -1) {
    const percent = (state?.percent ?? 100) / 100
    const next = direction > 0 ? zoomSteps.find(value => value > percent + 0.01) : [...zoomSteps].reverse().find(value => value < percent - 0.01)
    if (next) pages.current?.setZoom(next)
  }
  function reset() {
    leaveFullscreen()
    closeSearch()
    setFile(undefined)
    setAttempt(undefined)
    setPassword('')
    setNeedsPassword(false)
  }
  function close() {
    const steps = (historyEntry.current ? 1 : 0) + (workspaceEntry.current ? 1 : 0)
    historyEntry.current = false
    workspaceEntry.current = false
    if (steps) { ignorePop.current++; history.go(-steps) }
    reset()
  }
  function edit() {
    if (!file) return
    // The app replaces this viewer's history entry with the editor's.
    leaveFullscreen()
    historyEntry.current = false
    workspaceEntry.current = false
    onEdit(file)
  }

  if (!file) return <div className="work-panel">
    <Upload accept=".pdf" multiple={false} onFiles={files => {
      if (files.length !== 1) { setError('Choose one PDF to view.'); return }
      setError('')
      setFile(files[0])
    }} />
    {error && <p className="error" role="alert">{error}</p>}
  </div>

  return <div ref={frame} className={`viewer-frame${fullscreen ? ' viewer-fullscreen' : ''}${fullscreen && !chrome ? ' viewer-chrome-hidden' : ''}`}
    role={fullscreen ? 'dialog' : undefined} aria-modal={fullscreen || undefined} aria-label={fullscreen ? `${file.name}, full screen` : undefined}>
    <div className="viewer-top">
      <button type="button" className="viewer-tool" aria-pressed={sidebar} aria-label={sidebar ? 'Hide page thumbnails' : 'Show page thumbnails'} disabled={!pdf} onClick={() => setSidebar(!sidebar)}><PanelLeft size={20} /></button>
      <p className="viewer-title" title={file.name}>{file.name}</p>
      <button type="button" className="viewer-tool" aria-label="Search in document" aria-pressed={searching} disabled={!pdf} onClick={() => {
        if (searching) closeSearch(); else { setSearching(true); requestAnimationFrame(() => searchInput.current?.focus()) }
      }}><Search size={20} /></button>
      <button type="button" className="viewer-tool viewer-edit" aria-label="Open in Editor" disabled={!pdf} onClick={edit}><PenLine size={18} /><span aria-hidden="true">Edit</span></button>
      <button type="button" className="viewer-tool" aria-label={fullscreen ? 'Exit full screen' : 'Full screen'} disabled={!pdf} onClick={() => fullscreen ? exitFullscreen() : enterFullscreen()}>
        {fullscreen ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
      </button>
      <div className="viewer-menu-wrap">
        <button type="button" className="viewer-tool" aria-label="More options" aria-expanded={menu} disabled={!pdf} onClick={() => setMenu(!menu)}><EllipsisVertical size={20} /></button>
        {menu && <div className="viewer-menu" role="menu" onClick={() => setMenu(false)}>
          <button type="button" role="menuitem" onClick={() => pages.current?.setZoom('width')}>Fit to width</button>
          <button type="button" role="menuitem" onClick={() => pages.current?.setZoom('page')}>Fit whole page</button>
          <button type="button" role="menuitem" onClick={() => pages.current?.setZoom(1)}>Actual size (100%)</button>
          <button type="button" role="menuitem" onClick={() => setRotation((rotation + 90) % 360)}><RotateCw size={17} /> Rotate view</button>
          <button type="button" role="menuitemcheckbox" aria-checked={invert} onClick={() => setInvert(!invert)}><MoonStar size={17} /> Dark pages</button>
        </div>}
      </div>
      <button type="button" className="viewer-tool viewer-close" aria-label="Close document" onClick={close}><X size={21} /></button>
    </div>

    {searching && pdf && <form className="viewer-search" role="search" onSubmit={event => { event.preventDefault(); step(1) }}>
      <Search size={17} aria-hidden="true" />
      <input ref={searchInput} type="search" enterKeyHint="search" aria-label="Find in document" placeholder="Find in document" value={query}
        onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && event.shiftKey) { event.preventDefault(); step(-1) } }} />
      <span aria-live="polite" className="viewer-search-count">{query.trim() ? matches.length ? `${hit + 1} of ${matches.length}` : scanned < pdf.numPages ? 'Searching…' : 'No matches' : ''}</span>
      <button type="button" className="viewer-tool" aria-label="Previous match" disabled={!matches.length} onClick={() => step(-1)}><ChevronUp size={19} /></button>
      <button type="button" className="viewer-tool" aria-label="Next match" disabled={!matches.length} onClick={() => step(1)}><ChevronDown size={19} /></button>
      <button type="button" className="viewer-tool" aria-label="Close search" onClick={closeSearch}><X size={19} /></button>
    </form>}

    <div className="viewer-body">
      <div className="viewer-main">
        {pdf ? <PdfPages ref={pages} document={pdf} rotation={rotation} textLayer links invert={invert} onState={setState}
          onTap={() => { if (fullscreen) setChrome(value => !value); setMenu(false) }}
          onTextLayer={(page, layer) => { if (layer) { layers.current.set(page, layer); paint(page, layer) } else layers.current.delete(page) }} />
          : needsPassword ? <form className="viewer-password" onSubmit={event => { event.preventDefault(); setAttempt(password) }}>
            <h2>Password required</h2>
            <p>This PDF is protected. Enter its password to open it on this device.</p>
            <label>Password<input type="password" autoComplete="off" value={password} autoFocus onChange={event => setPassword(event.target.value)} /></label>
            <button className="button primary" disabled={!password}>Open</button>
          </form>
          : error ? <p className="error viewer-message" role="alert">{error}</p>
          : <p className="viewer-message" role="status">Reading PDF…</p>}
      </div>
      {pdf && sidebar && <Suspense fallback={<aside className="pdf-sidebar" />}><Sidebar document={pdf} page={state?.page ?? 1} rotation={rotation} onSelect={page => {
        pages.current?.goToPage(page)
        if (matchMedia('(max-width: 760px), (max-height: 500px) and (pointer: coarse)').matches) setSidebar(false)
      }} /></Suspense>}
    </div>

    {pdf && state && <div className="viewer-bottom">
      <div className="viewer-pill">
        <button type="button" className="viewer-tool" aria-label="Previous page" disabled={state.page <= 1} onClick={() => pages.current?.goToPage(state.page - 1)}><ChevronLeft size={20} /></button>
        <form onSubmit={goTo} className="viewer-page">
          <input aria-label="Page number" inputMode="numeric" enterKeyHint="go" value={pageInput} onChange={event => setPageInput(event.target.value.replace(/\D/g, ''))} onFocus={event => event.currentTarget.select()} onBlur={() => setPageInput(String(state.page))} />
          <span aria-live="polite" data-total={state.numPages}>Page {state.page} of {state.numPages}</span>
        </form>
        <button type="button" className="viewer-tool" aria-label="Next page" disabled={state.page >= state.numPages} onClick={() => pages.current?.goToPage(state.page + 1)}><ChevronRight size={20} /></button>
        <span className="viewer-divider" aria-hidden="true" />
        <button type="button" className="viewer-tool" aria-label="Zoom out" disabled={state.percent <= 10} onClick={() => zoomStep(-1)}><ZoomOut size={20} /></button>
        <button type="button" className="viewer-zoom" aria-label={`Zoom ${state.percent}%. Fit to width`} onClick={() => pages.current?.setZoom(state.fit === 'width' ? 'page' : 'width')}>{state.percent}%</button>
        <button type="button" className="viewer-tool" aria-label="Zoom in" disabled={state.percent >= 800} onClick={() => zoomStep(1)}><ZoomIn size={20} /></button>
      </div>
    </div>}
    {fullscreen && !chrome && <button type="button" className="viewer-float-close" aria-label="Exit full screen" onClick={() => exitFullscreen()}><X size={22} /></button>}
  </div>
}
