import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Download, Eye, FileText,
  FolderOpen, PanelTop, Search, ShieldCheck, SlidersHorizontal, Type,
} from 'lucide-react'
import { editWordDocument, inspectWord } from '../../../packages/writer-engine/ooxml-edit'
import type { WordPackageHeader, WordStoryEdit } from '../../../packages/writer-engine/ooxml-edit'
import { sectionStarts } from '../../../packages/writer-engine/word-layout'
import type { PageBreak, SectionStart, WordBreakEdit, WordLayoutEdit } from '../../../packages/writer-engine/word-layout'
import type { WordOutput, WordRequest, WordResponse } from '../../../packages/writer-engine/word.worker'
import type { NewWordStory } from '../../../packages/writer-engine/word-stories'
import { Upload } from './Upload'
import { ShareOutput } from './ShareOutput'
import { DownloadOutput } from './DownloadOutput'
import WordDocumentPreview from './WordDocumentPreview'
import { WordHeadersFooters } from './WordHeadersFooters'
import { WordPageLayout } from './WordPageLayout'
import { WordRunFields } from './WordRunFields'
import './word-fidelity.css'

const pageSize = 12
const wordMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const workspaceTabs = [
  { id: 'text', title: 'Text and breaks', icon: Type },
  { id: 'layout', title: 'Page layout', icon: SlidersHorizontal },
  { id: 'stories', title: 'Headers and footers', icon: PanelTop },
] as const
type WorkspaceTab = typeof workspaceTabs[number]['id']

export default function WordFidelity() {
  const worker = useRef<Worker | null>(null)
  const replacementInput = useRef<HTMLInputElement>(null)
  const previewDock = useRef<HTMLElement>(null)
  const [file, setFile] = useState<File>()
  const [word, setWord] = useState<WordPackageHeader>()
  const [structure, setStructure] = useState<ReturnType<typeof inspectWord>>()
  const [edits, setEdits] = useState(new Map<number, string>())
  const [layouts, setLayouts] = useState(new Map<number, WordLayoutEdit>())
  const [breaks, setBreaks] = useState(new Map<number, WordBreakEdit>())
  const [storyEdits, setStoryEdits] = useState(new Map<string, WordStoryEdit>())
  const [newStories, setNewStories] = useState(new Map<string, NewWordStory>())
  const [tab, setTab] = useState<WorkspaceTab>('text')
  const [query, setQuery] = useState('')
  const [section, setSection] = useState(0)
  const [busy, setBusy] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [exported, setExported] = useState<File>()
  const [previewFile, setPreviewFile] = useState<File>()
  const [previewRequested, setPreviewRequested] = useState(false)
  const [previewDirty, setPreviewDirty] = useState(false)
  const [previewRevision, setPreviewRevision] = useState(0)
  const [url, setUrl] = useState('')
  const editCount = edits.size + layouts.size + breaks.size + storyEdits.size + newStories.size

  useEffect(() => () => worker.current?.terminate(), [])
  useEffect(() => {
    if (!exported) { setUrl(''); return }
    const download = URL.createObjectURL(exported)
    setUrl(download)
    return () => URL.revokeObjectURL(download)
  }, [exported])

  function open(files: File[]) {
    if (files.length !== 1 || !/\.docx$/i.test(files[0].name)) {
      setError('Choose one Word document (.docx).')
      return
    }
    if (editCount && !confirm('Open another document? Download a copy first to keep your edits.')) return
    worker.current?.terminate()
    setFile(undefined)
    setWord(undefined)
    setStructure(undefined)
    setEdits(new Map())
    setLayouts(new Map())
    setBreaks(new Map())
    setStoryEdits(new Map())
    setNewStories(new Map())
    setTab('text')
    setExported(undefined)
    setPreviewFile(undefined)
    setPreviewRequested(false)
    setPreviewDirty(false)
    setQuery('')
    setSection(0)
    setStatus('')
    setError('')
    setBusy('Reading Word document…')
    try {
      const next = new Worker(new URL('../../../packages/writer-engine/word.worker.ts', import.meta.url), { type: 'module' })
      worker.current = next
      const source = files[0]
      next.onmessage = ({ data }: MessageEvent<WordResponse>) => {
        if (worker.current !== next) return
        setBusy('')
        if (data.type === 'opened') {
          try {
            const document = inspectWord(data.header)
            setStructure(document)
            setWord(data.header)
            setFile(source)
            setStatus('Word document opened.')
          } catch (cause) {
            next.terminate()
            worker.current = null
            setError(cause instanceof Error ? cause.message : 'The Word document could not be opened.')
          }
        } else if (data.type === 'exported') {
          const name = source.name.replace(/\.docx$/i, '') + '-edited.docx'
          const output = new File([data.bytes], name, { type: wordMime })
          if (data.purpose === 'preview') {
            publishPreview(output)
          } else {
            setExported(output)
            setStatus(`Verified the edited document and ${data.preserved} unchanged Word package parts.`)
          }
        } else {
          setError(data.message)
        }
      }
      next.onerror = () => {
        if (worker.current !== next) return
        next.terminate()
        worker.current = null
        setBusy('')
        setError('The browser could not process this Word document. Try reopening it.')
      }
      next.postMessage({ type: 'open', file: source } satisfies WordRequest)
    } catch {
      setBusy('')
      setError('The browser could not start the Word worker.')
    }
  }

  function edit(id: number, value: string, before: string) {
    setEdits(current => {
      const next = new Map(current)
      if (value === before) next.delete(id)
      else next.set(id, value)
      return next
    })
    clearOutput()
  }

  function editLayout(index: number, edit: WordLayoutEdit) {
    setLayouts(current => {
      const next = new Map(current)
      const staged = Object.fromEntries(Object.entries({ ...current.get(index), ...edit }).filter(([, value]) => value !== undefined))
      if (Object.keys(staged).length) next.set(index, staged)
      else next.delete(index)
      return next
    })
    clearOutput()
  }

  function editBreak(id: number, edit: WordBreakEdit) {
    setBreaks(current => {
      const next = new Map(current)
      const staged = { ...current.get(id), ...edit }
      if (staged.page !== undefined || staged.section !== undefined) next.set(id, staged)
      else next.delete(id)
      return next
    })
    clearOutput()
  }

  function editStory(name: string, edit: WordStoryEdit) {
    setStoryEdits(current => {
      const next = new Map(current)
      if (edit.text.size || edit.addPageNumber) next.set(name, edit)
      else next.delete(name)
      return next
    })
    clearOutput()
  }

  function stageStory(key: string, story?: NewWordStory) {
    setNewStories(current => {
      const next = new Map(current)
      if (story) next.set(key, story)
      else next.delete(key)
      return next
    })
    clearOutput()
  }

  function clearOutput() {
    setExported(undefined)
    setPreviewDirty(!!previewFile)
    setStatus('')
    setError('')
  }

  function publishPreview(output: File) {
    setPreviewFile(output)
    setPreviewDirty(false)
    setPreviewRevision(revision => revision + 1)
  }

  function prepare(purpose: WordOutput = 'download') {
    if (!file || !word) return
    setError('')
    if (purpose === 'download') setExported(undefined)
    if (!editCount) {
      if (purpose === 'preview') {
        publishPreview(file)
      } else {
        setExported(file)
        setStatus('The original Word file is ready to download.')
      }
      return
    }
    if (!worker.current) { setError('Reopen the Word document before exporting edits.'); return }
    try {
      const changes = editWordDocument(word, edits, layouts, breaks, storyEdits, newStories)
      worker.current.postMessage({ type: 'export', changes, purpose } satisfies WordRequest)
      setBusy(purpose === 'preview' ? 'Preparing edited pages…' : 'Verifying and packaging edited copy…')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The edited document could not be saved.')
    }
  }

  function togglePreview() {
    if (previewFile) {
      setPreviewFile(undefined)
      setPreviewRequested(false)
      setPreviewDirty(false)
      return
    }
    setPreviewRequested(true)
    prepare('preview')
    if (matchMedia('(max-width: 900px)').matches) {
      requestAnimationFrame(() => previewDock.current?.scrollIntoView({ block: 'start' }))
    }
  }

  const key = query.trim().toLowerCase()
  const matches = structure?.paragraphs.filter(paragraph => !key || paragraph.runs
    .map(run => edits.get(run.id) ?? run.text).join('').toLowerCase().includes(key)) ?? []
  const page = Math.min(section, Math.max(0, Math.ceil(matches.length / pageSize) - 1))

  return <section className="wrap tool-page word-fidelity" aria-labelledby="word-fidelity-title">
    <header className="word-masthead">
      <a className="back" href="/writer"><ArrowLeft size={17} /> Writer</a>
      <div className="word-masthead-row">
        <div><h1 id="word-fidelity-title">Word layout editor</h1>
          <p>Edit text, sections, headers, and footers in a DOCX copy.</p></div>
        <span className="word-local"><ShieldCheck size={17} /> On this device</span>
      </div>
    </header>
    {!file && <div className="word-open">
      <span className="word-file-icon"><FileText size={27} /></span>
      <h2>Open a Word document</h2>
      <p>Choose a .docx file to edit and preview.</p>
      {!busy && <Upload accept=".docx" multiple={false} onFiles={open} />}
    </div>}
    {file && structure && <div className="word-filebar">
      <div className="word-fileinfo">
        <span className="word-file-icon"><FileText size={21} /></span>
        <div><strong className="filename" title={file.name}>{file.name}</strong>
          <span className={editCount ? 'word-file-state edited' : 'word-file-state'}>
            {editCount ? `${editCount} staged ${editCount === 1 ? 'edit' : 'edits'}` : `${structure.sections.length} ${structure.sections.length === 1 ? 'section' : 'sections'}`}
          </span></div>
      </div>
      <div className="word-file-actions">
        <input hidden ref={replacementInput} type="file" accept=".docx" onChange={event => {
          if (event.currentTarget.files?.length) open(Array.from(event.currentTarget.files))
          event.currentTarget.value = ''
        }} />
        <button type="button" className="icon-button" disabled={!!busy} aria-label="Open another document"
          title="Open another document" onClick={() => replacementInput.current?.click()}><FolderOpen size={19} /></button>
        <button type="button" className="button outline" disabled={!!busy} onClick={togglePreview} aria-controls="word-preview-dock">
          <Eye size={17} />{previewFile ? 'Close page preview' : 'Preview pages'}
        </button>
        {exported && url ? <DownloadOutput file={exported} className="button primary" href={url} download={exported.name}><Download size={18} /> Download DOCX</DownloadOutput> :
          <button type="button" className="button primary" disabled={!!busy} onClick={() => prepare()}>
            <Download size={17} />{editCount ? 'Prepare edited copy' : 'Prepare original copy'}
          </button>}
        <ShareOutput key={url} file={exported} />
      </div>
    </div>}
    <p className="word-status" role="status">{busy || status}</p>
    {error && <p className="error" role="alert">{error}</p>}
    {file && structure && <>
      {structure.lockReason && <p className="word-lock">{structure.lockReason}</p>}
      <div className="word-workspace">
        <section className="word-editing" aria-label="Word editing controls">
          <div className="word-tabs" role="tablist" aria-label="Editing mode" onKeyDown={event => {
            const current = workspaceTabs.findIndex(item => item.id === tab)
            const keys: Record<string, number> = {
              ArrowLeft: (current + workspaceTabs.length - 1) % workspaceTabs.length,
              ArrowRight: (current + 1) % workspaceTabs.length, Home: 0, End: workspaceTabs.length - 1,
            }
            if (!Object.hasOwn(keys, event.key)) return
            event.preventDefault()
            const next = workspaceTabs[keys[event.key]].id
            setTab(next)
            event.currentTarget.querySelector<HTMLButtonElement>(`#word-tab-${next}`)?.focus()
          }}>
            {workspaceTabs.map(({ id, title, icon: Icon }) => <button type="button" key={id} role="tab" id={`word-tab-${id}`}
              aria-selected={tab === id} aria-controls={`word-panel-${id}`} tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}><Icon size={17} />{title}</button>)}
          </div>
          <div className="word-pane" role="tabpanel" id="word-panel-text" aria-labelledby="word-tab-text" hidden={tab !== 'text'}>
            <div className="word-pane-title">
              <div><h2>Text and breaks</h2><p>Open a paragraph to edit its text or change where it begins.</p></div>
            </div>
            <div className="word-text-toolbar">
              <label className="word-search"><Search size={17} aria-hidden="true" /><input aria-label="Find text" type="search"
                placeholder="Find text in this document" value={query} onChange={event => { setQuery(event.target.value); setSection(0) }} /></label>
              <div className="word-text-pagination">
                <button type="button" className="icon-button" aria-label="Previous paragraphs" disabled={page <= 0} onClick={() => setSection(page - 1)}><ChevronLeft size={17} /></button>
                <span aria-live="polite">{matches.length ? `${page * pageSize + 1}–${Math.min((page + 1) * pageSize, matches.length)} of ${matches.length}` : '0 paragraphs'}</span>
                <button type="button" className="icon-button" aria-label="Next paragraphs" disabled={(page + 1) * pageSize >= matches.length} onClick={() => setSection(page + 1)}><ChevronRight size={17} /></button>
              </div>
            </div>
            {!matches.length && <p className="word-empty-text">{query.trim() ? 'No paragraphs match your search.' : 'There is no body text to edit.'}</p>}
            <div className="word-paragraphs">
          {matches.slice(page * pageSize, (page + 1) * pageSize).map(paragraph => <details key={paragraph.id} className="word-paragraph">
            <summary><span className="word-paragraph-label">Paragraph {paragraph.id}</span>
              <span className="word-paragraph-excerpt">{paragraph.runs.map(run => edits.get(run.id) ?? run.text).join('') || '(empty)'}</span><ChevronDown size={16} aria-hidden="true" /></summary>
            <div className="word-runs">
              <WordRunFields runs={paragraph.runs} edits={edits} disabled={!!busy} onChange={edit} />
              {paragraph.breakEditable && <fieldset className="word-break-fields" disabled={!!busy}>
                <legend>Breaks before this paragraph</legend>
                <label>Page break
                  <select value={breaks.get(paragraph.id)?.page ?? paragraph.pageBreak} onChange={event => {
                    const value = event.target.value as PageBreak
                    editBreak(paragraph.id, { page: value === paragraph.pageBreak ? undefined : value })
                  }}>
                    <option value="inherit">Use paragraph style</option>
                    <option value="always">Start on a new page</option>
                    <option value="never">Keep current page flow</option>
                  </select>
                </label>
                {paragraph.canSplit && <label>Insert section break
                  <select value={breaks.get(paragraph.id)?.section ?? ''} onChange={event =>
                    editBreak(paragraph.id, { section: (event.target.value as SectionStart) || undefined })}>
                    <option value="">No added section</option>
                    {Object.entries(sectionStarts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>}
              </fieldset>}
            </div>
          </details>)}
        </div>
          </div>
          <div className="word-pane" role="tabpanel" id="word-panel-layout" aria-labelledby="word-tab-layout" hidden={tab !== 'layout'}>
            <WordPageLayout sections={structure.sections} layouts={layouts} busy={!!busy} onChange={editLayout} />
          </div>
          <div className="word-pane" role="tabpanel" id="word-panel-stories" aria-labelledby="word-tab-stories" hidden={tab !== 'stories'}>
            <WordHeadersFooters stories={structure.stories} sections={structure.sections} edits={storyEdits}
              additions={newStories} busy={!!busy} onChange={editStory} onAdd={stageStory} />
          </div>
        </section>
        <aside className="word-preview-dock" id="word-preview-dock" ref={previewDock} data-open={previewRequested} aria-label="Preview panel">
          <div className="word-preview-heading"><FileText size={18} /><h2>Page preview</h2></div>
          {previewDirty && <div className="word-preview-refresh">
            <span role="status">Preview shows an earlier copy.</span>
            <button type="button" className="button outline" disabled={!!busy} onClick={() => prepare('preview')}>Update preview</button>
          </div>}
          {previewFile ? <WordDocumentPreview key={previewRevision} file={previewFile} /> : <div className="word-preview-empty">
            <div className="word-preview-paper" aria-hidden="true"><span /><span /><span /><span /></div>
            <p>{busy && previewRequested ? 'Preparing your preview…' : previewRequested ? 'Preview the latest edits.' : 'Preview the document before exporting.'}</p>
            {previewRequested && !busy && <button type="button" className="button outline" onClick={togglePreview}>Refresh preview</button>}
          </div>}
        </aside>
      </div>
    </>}
  </section>
}
