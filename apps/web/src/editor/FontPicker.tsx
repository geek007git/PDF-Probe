import { useEffect, useRef, useState } from 'react'
import { fontCatalogue, importFont, loadLibraryFont } from './font-library'
import type { LibraryFont } from './font-library'
import type { FontFamily } from '../../../../packages/pdf-engine/font-catalog'

export default function FontPicker({ onChoose, onClose }: { onChoose: (font: LibraryFont) => void; onClose: () => void }) {
  const [families, setFamilies] = useState<FontFamily[]>([])
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<FontFamily>()
  const [variant, setVariant] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    const previous = document.activeElement as HTMLElement | null
    search.current?.focus()
    void fontCatalogue().then(catalogue => { if (active.current) setFamilies(catalogue.families) })
      .catch(cause => { if (active.current) setError(cause.message) })
    return () => { active.current = false; previous?.focus() }
  }, [])
  const filtered = families.filter(font => `${font.family} ${font.category}`.toLowerCase().includes(query.trim().toLowerCase()))
  async function useFont() {
    if (!selected) return
    setBusy(true); setError('')
    try {
      const font = await loadLibraryFont({ font: selected, variant: selected.variants[variant], kind: 'family' })
      if (active.current) onChoose(font)
    } catch (cause) { if (active.current) setError(cause instanceof Error ? cause.message : 'Could not load font.') }
    finally { if (active.current) setBusy(false) }
  }
  return <div className="ed-modal-backdrop" onKeyDown={event => {
    event.stopPropagation()
    if (event.key === 'Escape') onClose()
    if (event.key === 'Tab') {
      const focusable = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not([hidden]), select')]
      const first = focusable[0], last = focusable.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
  }}>
    <section className="ed-modal ed-font-picker" role="dialog" aria-modal="true" aria-labelledby="font-picker-title">
      <div className="ed-modal-head"><h2 id="font-picker-title">Font library</h2><button type="button" className="button outline" onClick={onClose}>Close</button></div>
      <p>{families.length.toLocaleString()} families · {families.reduce((n, font) => n + font.variants.length, 0).toLocaleString()} styles. Fonts download when selected and stay cached for offline use. Your document text stays on this device.</p>
      <input ref={search} aria-label="Search font families" placeholder="Search fonts, e.g. Roboto, Noto, Montserrat…" value={query} onChange={event => setQuery(event.target.value)} />
      <div className="ed-font-list" role="listbox" aria-label="Font families">
        {filtered.slice(0, 100).map(font => <button key={font.id} type="button" role="option" aria-selected={selected?.id === font.id}
          onClick={() => { setSelected(font); setVariant(Math.max(0, font.variants.findIndex(v => v.weight === 400 && !v.italic))) }}>
          <strong>{font.family}</strong><span>{font.variants.length} styles · {font.category}{font.variants.some(v => v.local) ? ' · available offline' : ''}</span>
        </button>)}
        {!filtered.length && <p>No matching family. You can import a .ttf or .otf font below.</p>}
      </div>
      {filtered.length > 100 && <p>Showing 100 of {filtered.length.toLocaleString()}. Search to narrow the list.</p>}
      {selected && <label>Style for {selected.family}<select aria-label="Font variant" value={variant} onChange={event => setVariant(Number(event.target.value))}>
        {selected.variants.map((value, index) => <option value={index} key={`${value.weight}-${value.italic}`}>{value.weight}{value.italic ? ' Italic' : ' Regular'}</option>)}
      </select></label>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="ed-modal-actions">
        <input ref={input} type="file" accept=".ttf,.otf" hidden onChange={event => {
          const file = event.currentTarget.files?.[0]; if (!file) return
          setBusy(true); setError('')
          void importFont(file).then(font => { if (active.current) onChoose(font) })
            .catch(cause => { if (active.current) setError(cause.message) }).finally(() => { if (active.current) setBusy(false) })
        }} />
        <button type="button" className="button outline" disabled={busy} onClick={() => input.current?.click()}>Import font</button>
        <button type="button" className="button primary" disabled={!selected || busy} onClick={() => void useFont()}>{busy ? 'Loading font…' : 'Use font'}</button>
      </div>
    </section>
  </div>
}
