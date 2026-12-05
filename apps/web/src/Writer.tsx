import { useEffect, useRef, useState } from 'react'
import type { FormEvent, MouseEvent } from 'react'
import { Bold, Download, FilePlus, Italic, List, ListOrdered, Printer, Redo, Table2, Underline, Undo, UploadCloud } from 'lucide-react'
import { cleanContent, plainText, textContent } from '../../../packages/writer-engine/content'
import { createDocx, openDocx } from '../../../packages/writer-engine/docx'
import { readDraft, removeDraft, saveDraft } from '../../../packages/writer-engine/drafts'
import type { Draft } from '../../../packages/writer-engine/drafts'
import { readPreference, writePreference } from './preferences'
import { ShareOutput } from './ShareOutput'
import { isAndroid, printDocument, saveAndroidFile } from './native'
import './writer.css'

const defaultTitle = 'Untitled document'
const fileFormats = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  html: 'text/html;charset=utf-8',
  txt: 'text/plain;charset=utf-8',
} as const

const preserveSelection = (event: MouseEvent) => event.preventDefault()

export default function Writer() {
  const editor = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const selection = useRef<Range | null>(null)
  const writes = useRef(Promise.resolve())
  const operation = useRef(0)
  const [title, setTitle] = useState(defaultTitle)
  const [text, setText] = useState('')
  const [format, setFormat] = useState<keyof typeof fileFormats>('docx')
  const [draft, setDraft] = useState<Draft>()
  const [saving, setSaving] = useState(() => readPreference('writer-autosave') === 'true')
  const [opening, setOpening] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [status, setStatus] = useState('')
  const [marks, setMarks] = useState<string[]>([])
  const [exportedFile, setExportedFile] = useState<File>()

  useEffect(() => {
    let mounted = true
    if (readPreference('writer-autosave') === 'true') {
      void readDraft().then(draft => { if (mounted) setDraft(draft) }).catch(() => {
        if (mounted) setError('The local draft could not be read.')
      })
    }
    return () => { mounted = false; operation.current++ }
  }, [])

  useEffect(() => {
    function remember() {
      const current = document.getSelection()
      const root = editor.current
      if (!current?.rangeCount || !root?.contains(current.getRangeAt(0).commonAncestorContainer)) return
      selection.current = current.getRangeAt(0).cloneRange()
      setMarks(['bold', 'italic', 'underline', 'insertUnorderedList', 'insertOrderedList'].filter(command => document.queryCommandState(command)))
    }
    document.addEventListener('selectionchange', remember)
    return () => document.removeEventListener('selectionchange', remember)
  }, [])

  function queueDraft(content: Draft | undefined) {
    writes.current = writes.current.then(async () => {
      if (content) await saveDraft(content)
      else await removeDraft()
    }).catch(() => setError('The browser could not update the local draft. Download a copy to keep your changes.'))
  }

  function update(nextTitle = title, autosave = saving) {
    const root = editor.current
    if (!root) return
    const canonical = cleanContent(root.innerHTML)
    setExportedFile(undefined)
    setText(plainText(canonical))
    setDraft(undefined)
    if (autosave) queueDraft({ title: nextTitle, html: canonical.innerHTML })
  }

  function replace(nextTitle: string, content: HTMLElement) {
    if (!editor.current) return
    selection.current = null
    editor.current.replaceChildren(...content.childNodes)
    setTitle(nextTitle)
    setMarks([])
    update(nextTitle)
  }

  async function open(file: File) {
    setError('')
    setStatus('')
    const id = ++operation.current
    setOpening(true)
    try {
      if (!/\.(docx|html?|txt)$/i.test(file.name)) throw new Error('Choose a DOCX, TXT or HTML document.')
      if (file.size > 64 * 1024 * 1024) throw new Error('This Writer build cannot open a document that needs this much input memory.')
      const parsed = /\.docx$/i.test(file.name) ? openDocx(new Uint8Array(await file.arrayBuffer()))
        : /\.html?$/i.test(file.name) ? { output: cleanContent(await file.text()), omitted: [] }
          : { output: textContent(await file.text()), omitted: [] }
      if (operation.current !== id) return
      const name = file.name.replace(/\.[^.]+$/, '').slice(0, 180) || defaultTitle
      replace(name, parsed.output)
      setNotice(parsed.omitted.length ? 'Some Word features were omitted, including ' + parsed.omitted.join(', ') + '.' : '')
      setStatus('Document opened.')
    } catch (cause) {
      if (operation.current === id) setError(cause instanceof Error ? cause.message : 'The document could not be opened.')
    } finally { if (operation.current === id) setOpening(false) }
  }

  function command(action: string, value?: string) {
    const root = editor.current
    if (!root) return
    const current = document.getSelection()
    const range = selection.current
    root.focus()
    if (current && range && root.contains(range.commonAncestorContainer)) {
      current.removeAllRanges()
      current.addRange(range)
    }
    document.execCommand(action, false, value)
    setMarks(['bold', 'italic', 'underline', 'insertUnorderedList', 'insertOrderedList'].filter(name => document.queryCommandState(name)))
    update()
  }

  async function exportFile(event: FormEvent) {
    event.preventDefault()
    if (exporting) return
    const root = editor.current
    if (!root) return
    setError('')
    setExporting(true)
    try {
      const canonical = cleanContent(root.innerHTML)
      const docx = format === 'docx' ? createDocx(canonical.innerHTML) : undefined
      const documentTitle = document.createElement('span')
      documentTitle.textContent = title
      const payload = docx ? Uint8Array.from(docx).buffer
        : format === 'txt' ? plainText(canonical)
          : '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + documentTitle.innerHTML + '</title></head><body>' + canonical.innerHTML + '</body></html>'
      const name = (title.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_').trim() || defaultTitle) + '.' + format
      const file = new File([payload], name, { type: fileFormats[format] })
      if (isAndroid) await saveAndroidFile(file)
      else {
        const url = URL.createObjectURL(file)
        const link = document.createElement('a')
        link.href = url
        link.download = name
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 30_000)
      }
      setExportedFile(file)
      setStatus(format.toUpperCase() + ' exported.')
    } catch (cause) {
      if (!(cause && typeof cause === 'object' && 'code' in cause && cause.code === 'CANCELLED')) setError('The document could not be exported.')
    } finally { setExporting(false) }
  }

  function newDocument() {
    if ((text.trim() || title !== defaultTitle) && !confirm('Start a new document? Export first to keep a copy of this document.')) return
    replace(defaultTitle, textContent(''))
    setNotice('')
    setError('')
    setStatus('New document.')
  }

  function handleOpen() {
    if ((text.trim() || title !== defaultTitle) && !confirm('Open another document? Export first to keep a copy of this document.')) return
    fileInput.current?.click()
  }

  const tools = [
    ['undo', 'Undo', Undo], ['redo', 'Redo', Redo], ['bold', 'Bold', Bold], ['italic', 'Italic', Italic],
    ['underline', 'Underline', Underline], ['insertUnorderedList', 'Bulleted list', List], ['insertOrderedList', 'Numbered list', ListOrdered],
  ] as const

  return <section className="wrap writer" aria-labelledby="writer-title">
    <div className="writer-heading">
      <div><h1 id="writer-title">PDF Probe Writer</h1><p>Write, format and export a document in your browser.</p></div>
      <div className="writer-actions">
        <input ref={fileInput} hidden type="file" accept=".docx,.txt,.html,.htm" onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void open(file)
        }} />
        <button type="button" className="button outline" disabled={opening} onClick={newDocument}><FilePlus size={18} /> New</button>
        <button type="button" className="button outline" disabled={opening} onClick={handleOpen}><UploadCloud size={18} /> Open</button>
        <a className="button outline" href="/word-fidelity">Edit Word text and page layout</a>
        <button type="button" className="button outline" disabled={opening} onClick={() => void printDocument(title).catch(() => setError('The print dialog could not open.'))}><Printer size={18} /> Print / PDF</button>
      </div>
    </div>
    {draft && <div className="writer-recover">
      <span>A local draft is available.</span>
      <button type="button" className="button outline" onClick={() => { replace(draft.title, cleanContent(draft.html)); setStatus('Draft restored.') }}>Restore draft</button>
      <button type="button" className="button outline" onClick={() => { setDraft(undefined); queueDraft(undefined) }}>Discard draft</button>
    </div>}
    <div className="writer-container">
      <div className="writer-top">
        <label>Document name<input maxLength={180} value={title} disabled={opening} onChange={event => { setTitle(event.target.value); update(event.target.value) }} /></label>
        <form className="writer-export" onSubmit={exportFile}>
          <select value={format} aria-label="Export format" onChange={event => setFormat(event.target.value as keyof typeof fileFormats)}><option value="docx">Word (.docx)</option><option value="html">HTML</option><option value="txt">Plain text</option></select>
          <button className="button primary" disabled={opening || exporting}><Download size={18} /> {exporting ? 'Exporting…' : 'Export'}</button>
          <ShareOutput key={exportedFile?.lastModified} file={exportedFile} />
        </form>
      </div>
      <div className="writer-toolbar" role="group" aria-label="Formatting">
        {tools.map(([name, label, Icon]) => <button type="button" key={name} className="icon-button" aria-label={label} title={label}
          aria-pressed={name === 'undo' || name === 'redo' ? undefined : marks.includes(name)} disabled={opening}
          onMouseDown={preserveSelection} onClick={() => command(name)}><Icon size={18} /></button>)}
        <select aria-label="Paragraph style" value="" disabled={opening} onChange={event => command('formatBlock', event.target.value)}>
          <option value="" disabled>Paragraph style</option><option value="p">Normal text</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option>
        </select>
        <button type="button" className="icon-button" title="Insert 2 × 2 table" aria-label="Insert 2 by 2 table" disabled={opening} onMouseDown={preserveSelection}
          onClick={() => command('insertHTML', '<table><tbody><tr><td><p><br></p></td><td><p><br></p></td></tr><tr><td><p><br></p></td><td><p><br></p></td></tr></tbody></table><p><br></p>')}><Table2 size={18} /></button>
      </div>
      <div className="writer-canvas">
        <div ref={editor} className="writer-sheet" role="textbox" aria-label="Document body" aria-multiline="true" aria-readonly={opening}
          contentEditable={!opening} suppressContentEditableWarning spellCheck tabIndex={0} onInput={() => update()}
          onDrop={event => event.preventDefault()}
          onPaste={event => { event.preventDefault(); command('insertText', event.clipboardData.getData('text/plain')) }}>
        </div>
      </div>
      <div className="writer-footer">
        <span>{text.trim() ? text.trim().split(/\s+/u).length : 0} words · {Array.from(text).length} characters</span>
        <label><input type="checkbox" checked={saving} onChange={event => {
          const enabled = event.target.checked
          setSaving(enabled)
          writePreference('writer-autosave', String(enabled))
          if (enabled) update(title, true)
          else { setDraft(undefined); queueDraft(undefined) }
        }} /> Save a draft on this device</label>
      </div>
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    <p role="status" className="writer-status">{opening ? 'Opening document…' : status}</p>
    {notice && <p className="hint">{notice}</p>}
    <p className="hint">Word import supports basic text, inline formatting and simple tables. Print / PDF uses your browser’s print dialog.</p>
  </section>
}
