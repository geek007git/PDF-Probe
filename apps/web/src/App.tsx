import { lazy, Suspense, useEffect, useState } from 'react'
import {
  Archive, ArrowDownUp, ArrowLeft, ArrowUpRight, Camera, ChevronRight, Copy, Crop,
  FileDiff, FileImage, FilePlus2, Files, FileText, Hash, Info, Layers, Link, LockKeyhole, Moon, ScanLine,
  Search, Scissors, RotateCw, Stamp, Sun, Upload, X, Grid2X2, BookOpen, PenLine,
} from 'lucide-react'
import { categories, isOperation, operationIds, registry } from '../../../packages/operation-registry/index'
import type { OperationId } from '../../../packages/operation-registry/index'
import { readPreference, writePreference } from './preferences'
import { Upload as FilePicker } from './Upload'
import { routeFromPath } from '../../../packages/operation-registry/routes'
import { updateSystemBars } from './native'
import { UpdateNotice } from './UpdatePrompt'

const Workbench = lazy(() => import('./Workbench'))
const Viewer = lazy(() => import('./Viewer'))
const Writer = lazy(() => import('./Writer'))
const WordFidelity = lazy(() => import('./WordFidelity'))
const Editor = lazy(() => import('./Editor'))
const Install = lazy(() => import('./Install'))
const icons = {
  'ocr-pdf': ScanLine, 'ocr-word': FileText, 'ocr-text': FileText, 'ocr-tables': Layers,
  'merge-pdf': Files, 'split-pdf': Scissors, 'remove-pages': X, 'extract-pages': FilePlus2,
  'organise-pdf': Layers, 'reverse-pages': ArrowDownUp, 'duplicate-pages': Copy,
  'insert-blank-pages': FilePlus2, 'insert-pdf-pages': Files,
  'compress-pdf': Archive, 'jpg-to-pdf': FileImage, 'png-to-pdf': Camera, 'pdf-to-jpg': FileImage,
  'pdf-to-png': Camera, 'pdf-to-txt': FileText, 'rotate-pdf': RotateCw, 'crop-pdf': Crop,
  'pdf-to-word': FileText,
  'add-page-numbers': Hash, 'add-watermark': Stamp,
  'edit-pdf': ScanLine,
  'compare-pdf': FileDiff, 'extract-metadata': Info, 'extract-hyperlinks': Link,
}
const popular: OperationId[] = ['merge-pdf', 'split-pdf', 'compress-pdf', 'jpg-to-pdf', 'organise-pdf', 'rotate-pdf']
const path = () => routeFromPath(window.location.pathname)
const categoryClass = (category: string) => 'tone-' + categories.indexOf(category as typeof categories[number])
function getRecent(): OperationId[] {
  try {
    const value: unknown = JSON.parse(readPreference('recent') ?? '[]')
    return Array.isArray(value) ? value.filter((id): id is OperationId => typeof id === 'string' && isOperation(id)) : []
  } catch { return [] }
}

function Brand() {
  return <a className="brand" href="/" aria-label="PDF Probe home"><span className="brand-icon"><ScanLine size={22} /></span> PDF<span>Probe</span></a>
}

function Card({ id }: { id: OperationId }) {
  const tool = registry[id]
  const Icon = icons[id]
  return <a className="tool-card" href={`/${id}`}>
    <span className={`tool-icon ${categoryClass(tool.category)}`}><Icon size={23} strokeWidth={1.8} /></span>
    <ArrowUpRight className="card-link-icon" size={17} aria-hidden="true" />
    <h3>{tool.name}</h3>
    <p>{tool.description}</p>
  </a>
}

export function App() {
  const [route, setRoute] = useState(path)
  const [files, setFiles] = useState<File[]>([])
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<string>('All tools')
  const [recent, setRecent] = useState(getRecent)
  const [startError, setStartError] = useState('')
  const [online, setOnline] = useState(navigator.onLine)
  const [theme, setTheme] = useState(() => readPreference('theme') === 'dark' || (!readPreference('theme') && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light')
  const tool = isOperation(route) ? registry[route] : undefined

  useEffect(() => {
    const change = () => { setRoute(path()); setFiles([]) }
    const update = () => setOnline(navigator.onLine)
    addEventListener('popstate', change)
    addEventListener('online', update)
    addEventListener('offline', update)
    return () => { removeEventListener('popstate', change); removeEventListener('online', update); removeEventListener('offline', update) }
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#181f33' : '#ffffff')
    void updateSystemBars(theme).catch(() => {})
  }, [theme])
  useEffect(() => {
    const viewport = window.visualViewport
    let availableHeight = viewport?.height ?? innerHeight
    let availableWidth = innerWidth
    const typing = () => document.activeElement instanceof HTMLElement && document.activeElement.matches('input:not([type="checkbox"], [type="radio"]), textarea, [contenteditable="true"]')
    const update = () => {
      const height = viewport?.height ?? innerHeight
      // Rotation and split-screen resizing establish a new baseline, even with
      // a focused field. A keyboard changes height without changing width.
      if (!typing() || innerWidth !== availableWidth) availableHeight = height
      availableWidth = innerWidth
      document.documentElement.dataset.keyboard = String(typing() && (viewport?.scale ?? 1) === 1 && availableHeight - height > 140)
    }
    const focus = () => requestAnimationFrame(update)
    const rotate = () => { availableWidth = innerWidth; availableHeight = viewport?.height ?? innerHeight; update() }
    viewport?.addEventListener('resize', update)
    addEventListener('resize', update)
    addEventListener('orientationchange', rotate)
    document.addEventListener('focusin', focus)
    document.addEventListener('focusout', focus)
    return () => {
      viewport?.removeEventListener('resize', update)
      removeEventListener('resize', update)
      removeEventListener('orientationchange', rotate)
      document.removeEventListener('focusin', focus)
      document.removeEventListener('focusout', focus)
      delete document.documentElement.dataset.keyboard
    }
  }, [])
  // Publish the real header and bottom-navigation heights for full-height workspaces.
  useEffect(() => {
    const header = document.querySelector<HTMLElement>('.site-header')
    const nav = document.querySelector<HTMLElement>('.mobile-nav')
    const root = document.documentElement
    const measure = () => {
      if (header) root.style.setProperty('--header-height', `${header.getBoundingClientRect().height}px`)
      if (nav) root.style.setProperty('--nav-height', `${getComputedStyle(nav).display === 'none' ? 0 : nav.getBoundingClientRect().height}px`)
    }
    measure()
    const observer = new ResizeObserver(measure)
    if (header) observer.observe(header)
    if (nav) observer.observe(nav)
    addEventListener('resize', measure)
    return () => { observer.disconnect(); removeEventListener('resize', measure) }
  }, [])
  useEffect(() => {
    document.title = tool ? `${tool.name} | PDF Probe` : route === 'viewer' ? 'PDF Viewer | PDF Probe' : route === 'writer' ? 'Writer | PDF Probe' : route === 'word-fidelity' ? 'Edit Word text and page layout | PDF Probe' : route === 'install' ? 'Install PDF Probe' : 'PDF Probe | Free, private PDF tools'
  }, [route, tool])

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    writePreference('theme', next)
  }
  function openFiles(picked: File[]) {
    const kind = (file: File) => /\.pdf$/i.test(file.name) || file.type === 'application/pdf' ? 'pdf'
      : /\.jpe?g$/i.test(file.name) || file.type === 'image/jpeg' ? 'jpg'
        : /\.png$/i.test(file.name) || file.type === 'image/png' ? 'png' : ''
    const format = kind(picked[0])
    if (!format || picked.some(file => kind(file) !== format)) {
      setStartError('Choose PDF, JPG or PNG files of the same format, or open a specific tool below.')
      return
    }
    const next = format === 'pdf' ? picked.length > 1 ? 'merge-pdf' : 'viewer' : `${format}-to-pdf`
    setStartError('')
    setFiles(picked)
    history.pushState(null, '', '/' + next)
    setRoute(next)
    window.scrollTo(0, 0)
  }

  const matches = operationIds.filter(id => {
    const candidate = registry[id]
    const search = query.trim().toLowerCase()
    return (category === 'All tools' || category === candidate.category) &&
      `${candidate.name} ${candidate.description} ${candidate.category}`.toLowerCase().includes(search)
  })
  const filtered = category !== 'All tools' || query.trim() !== ''
  const cardIds = filtered ? matches : popular
  function remember(id: OperationId) {
    const next = [id, ...recent.filter(tool => tool !== id)].slice(0, 4)
    setRecent(next)
    writePreference('recent', JSON.stringify(next))
  }

  return <>
    <a className="skip" href="#main">Skip to content</a>
    <header className="site-header"><div className="wrap nav">
      <Brand />
      <nav className="desktop-nav" aria-label="Main navigation">
        <a href="/#tools" aria-current={!route || (tool && route !== 'edit-pdf') ? 'location' : undefined}>All tools</a>
        <a href="/viewer" aria-current={route === 'viewer' ? 'page' : undefined}>PDF viewer</a>
        <a href="/edit-pdf" aria-current={route === 'edit-pdf' ? 'page' : undefined}>Editor</a>
        <a href="/writer" aria-current={route === 'writer' || route === 'word-fidelity' ? 'page' : undefined}>Writer</a>
      </nav>
      <div className="nav-actions">
        {!online && <span className="offline" role="status">Offline</span>}
        <button className="icon-button" onClick={toggleTheme} type="button" aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}>
          {theme === 'light' ? <Moon size={19} /> : <Sun size={19} />}
        </button>
      </div>
    </div></header>
    <main id="main">
      {!route && <>
        <section className="hero wrap">
          <div className="hero-copy">
            <div className="eyebrow"><span /> THE LOCAL DOCUMENT TOOLKIT</div>
            <h1>Every PDF tool<br className="wide-break" /> you’ll ever need<span>.</span></h1>
            <p className="hero-sub">Free, private and open source.</p>
            <p className="hero-description">Merge, convert and organise documents directly in your browser. Your files stay on your device.</p>
            <a className="button outline" href="#tools">Explore all tools <ChevronRight size={17} /></a>
          </div>
          <div className="hero-art">
            <div className="quick-start-copy"><span><Upload size={22} /></span><div><h2>Start with a document</h2><p>Open a file. Make it yours.</p></div></div>
            <div className="blue-grid" aria-hidden="true" />
            <div className="hero-art-top"><span><Upload size={16} /> Quick start</span><span className="local-chip"><span /> Local processing</span></div>
            <div className="docs-art" aria-hidden="true">
              <div className="paper paper-left"><i /><i /><i /></div>
              <div className="paper paper-right"><i /><i /><i /></div>
              <div className="paper paper-front"><div className="paper-fold" /><div className="paper-symbol"><FileText size={27} strokeWidth={1.7} /></div><i /><i /><i /><strong>PDF</strong></div>
              <div className="art-spark spark-one">+</div><div className="art-spark spark-two">+</div>
            </div>
            <FilePicker accept=".pdf,.jpg,.jpeg,.png" multiple onFiles={openFiles} hero />
            {startError && <p role="alert" className="hero-error">{startError}</p>}
          </div>
        </section>
        <section className="catalogue wrap" id="tools" aria-labelledby="tool-title">
          <div className="catalogue-head">
            <div><h2 id="tool-title">PDF tools</h2><p>Find the right tool for the job.</p></div>
            <div className="search"><Search size={20} /><input aria-label="Search PDF tools" type="search" enterKeyHint="search" placeholder="What do you want to do?" value={query} onChange={event => setQuery(event.target.value)} />{query && <button className="search-clear" type="button" aria-label="Clear search" onClick={() => setQuery('')}><X size={18} /></button>}</div>
          </div>
          <div className="filters" aria-label="Filter tools">
            {['All tools', ...categories].map(label => <button key={label} type="button" aria-pressed={category === label} onClick={event => { setCategory(label); event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }}>{label}</button>)}
          </div>
          <div className="section-label"><h3>{filtered ? 'Matching tools' : 'Popular tools'}</h3><span aria-live="polite">{cardIds.length} tools</span></div>
          {cardIds.length ? <div className="tool-grid">{cardIds.map(id => <Card key={id} id={id} />)}</div> : <p className="empty">No tools match your search.</p>}
          {!filtered && <>
            {!!recent.length && <><div className="section-label"><h3>Recently used</h3></div><div className="tool-grid">{recent.map(id => <Card key={id} id={id} />)}</div></>}
            <div className="section-label"><h3>More PDF tools</h3><span>{operationIds.length - popular.length} tools</span></div>
            <div className="tool-grid">{operationIds.filter(id => !popular.includes(id)).map(id => <Card key={id} id={id} />)}</div>
          </>}
        </section>
      </>}
      {isOperation(route) && route !== 'edit-pdf' && <section className="wrap tool-page">
        <a className="back" href="/#tools"><ArrowLeft size={17} /> All tools</a>
        <Suspense fallback={<p role="status">Opening tool…</p>}><Workbench key={route} id={route} initialFiles={files} onSuccess={() => remember(route)} /></Suspense>
        <div className="section-label"><h3>Related tools</h3></div>
        <div className="tool-grid">{(route === 'compare-pdf' ? ['pdf-to-txt', 'extract-metadata'] as const
          : operationIds.filter(id => id !== route && registry[id].category === registry[route].category).slice(0, 3)).map(id => <Card key={id} id={id} />)}</div>
      </section>}
      {route === 'edit-pdf' && <Suspense fallback={<p role="status" className="wrap">Opening PDF Editor…</p>}><Editor initialFile={files[0]} onSuccess={() => remember('edit-pdf')} /></Suspense>}
      {route === 'viewer' && <section className="wrap tool-page">
        <a className="back" href="/#tools"><ArrowLeft size={17} /> All tools</a>
        <h1>PDF viewer</h1><p>Open and read a PDF privately in your browser.</p>
        <Suspense fallback={<p role="status">Opening viewer…</p>}><Viewer initialFile={files[0]} onEdit={file => {
          // Replaces the open viewer's history entry: Back from the editor returns to the viewer page.
          history.replaceState(null, '', '/edit-pdf')
          setFiles([file])
          setRoute('edit-pdf')
          window.scrollTo(0, 0)
        }} /></Suspense>
      </section>}
      {route === 'writer' && <Suspense fallback={<p role="status" className="wrap">Opening Writer…</p>}><Writer /></Suspense>}
      {route === 'word-fidelity' && <Suspense fallback={<p role="status" className="wrap">Opening Word editor…</p>}><WordFidelity /></Suspense>}
      {route === 'install' && <Suspense fallback={<p role="status" className="wrap">Opening installation help…</p>}><Install /></Suspense>}
      {!!route && !tool && !['viewer', 'writer', 'word-fidelity', 'install'].includes(route) && <section className="wrap tool-page"><h1>Page unavailable</h1><p>Browse the available PDF tools.</p><a href="/#tools">All tools</a></section>}
      <section className="wrap privacy" id="privacy"><span className="privacy-icon"><LockKeyhole size={24} /></span><div><h2>Your files stay yours.</h2><p>PDF Probe processes documents in your browser. There’s no account, file upload or tracking.</p></div></section>
    </main>
    <UpdateNotice />
    <footer><div className="wrap footer"><Brand /><p>Every document. Every device. Everyone.</p><a href="/install">Install &amp; updates</a><a href="/#privacy">Privacy</a>{import.meta.env.VITE_PDF_PROBE_REPOSITORY && <a href={import.meta.env.VITE_PDF_PROBE_REPOSITORY}>GitHub</a>}<a href={import.meta.env.DEV ? '/THIRD_PARTY_NOTICES.md' : '/licenses.txt'}>Open-source licences</a></div></footer>
    <nav className="mobile-nav" aria-label="Mobile navigation">
      <a href="/#tools" aria-current={!route || (tool && route !== 'edit-pdf') ? 'page' : undefined}><span><Grid2X2 size={22} /></span>Tools</a>
      <a href="/viewer" aria-current={route === 'viewer' ? 'page' : undefined}><span><BookOpen size={22} /></span>Viewer</a>
      <a href="/edit-pdf" aria-current={route === 'edit-pdf' ? 'page' : undefined}><span><ScanLine size={22} /></span>Editor</a>
      <a href="/writer" aria-current={route === 'writer' || route === 'word-fidelity' ? 'page' : undefined}><span><PenLine size={22} /></span>Writer</a>
    </nav>
  </>
}
