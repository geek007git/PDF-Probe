import { useState } from 'react'
import type { CSSProperties, FormEvent } from 'react'
import { Columns2, FileText, RotateCcw } from 'lucide-react'
import {
  layoutFields, numberFormats, sameSectionSetting, sectionFields, sectionStarts, validWordColumns, validWordLayout, wordBodyWidth,
} from '../../../packages/writer-engine/word-layout'
import type { WordLayout, WordLayoutEdit, WordSectionSettings } from '../../../packages/writer-engine/word-layout'
import type { inspectWord } from '../../../packages/writer-engine/ooxml-edit'

const labels = {
  width: 'Page width', height: 'Page height', top: 'Top margin',
  right: 'Right margin', bottom: 'Bottom margin', left: 'Left margin',
}
const twipsPerInch = 1440
const inches = (twips: number) => Number((twips / twipsPerInch).toFixed(4))
const twips = (value: FormDataEntryValue | null) => Math.round(Number(value) * twipsPerInch)
const percent = (part: number, whole: number) => 100 * Math.abs(part) / whole + '%'

type Props = {
  sections: ReturnType<typeof inspectWord>['sections']
  layouts: ReadonlyMap<number, WordLayoutEdit>
  busy: boolean
  onChange: (index: number, edit: WordLayoutEdit) => void
}

function ColumnFields({ settings, availableWidth }: { settings: WordSectionSettings; availableWidth: number }) {
  const [mode, setMode] = useState(settings.customColumns ? 'custom' : 'equal')
  const [count, setCount] = useState(String(settings.columns ?? 1))
  const number = Number(count)
  const validCount = Number.isInteger(number) && number > 0 && number <= 45
  const gap = Math.min(settings.columnGap, Math.floor(availableWidth / Math.max(1, number * 2)))
  const initialWidth = Math.floor((availableWidth - (number - 1) * gap) / number)
  return <>
    <div className="word-field-grid">
      <label>Column layout<select name="columnMode" value={mode} onChange={event => setMode(event.target.value)}>
        <option value="equal">Equal widths</option>
        <option value="custom">Custom widths</option>
      </select></label>
      <label>Columns<input type="number" name="columns" value={count} onChange={event => setCount(event.target.value)} min="1" max="45" required /></label>
      {mode === 'equal' && <label>Column gap in inches<input type="number" name="columnGap" defaultValue={inches(settings.columnGap)}
        min="0" max="22" step="any" required /></label>}
    </div>
    {mode === 'custom' && validCount && <div className="word-column-editor" key={count}>
      <p className="hint">Available text width {inches(availableWidth)} in</p>
      {Array.from({ length: number }, (_, index) => {
        const existing = settings.customColumns?.length === number ? settings.customColumns[index] : undefined
        return <div className="word-field-grid" key={index}>
          <label>Column {index + 1} width in inches<input type="number" name={`width-${index}`}
            defaultValue={inches(existing?.width ?? initialWidth)} min="0.0007" max="22" step="any" required /></label>
          {index + 1 < number && <label>Gap after column {index + 1} in inches<input type="number" name={`gap-${index}`}
            defaultValue={inches(existing?.gap ?? gap)} min="0" max="22" step="any" required /></label>}
        </div>
      })}
    </div>}
  </>
}

export function WordPageLayout({ sections, layouts, busy, onChange }: Props) {
  const [index, setIndex] = useState(0)
  const [error, setError] = useState('')
  const { layout: original, editable, gutter, settings: originalSettings } = sections[index]
  const staged = layouts.get(index)
  const layout = original && { ...original, ...staged }
  const settings = { ...originalSettings, ...staged }
  const availableWidth = layout ? wordBodyWidth(layout, gutter) : 0

  function applyGeometry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!original) return
    const form = new FormData(event.currentTarget)
    const next = Object.fromEntries(layoutFields.map(field => [field, twips(form.get(field))])) as WordLayout
    const orientation = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value')
    if ((orientation === 'landscape' && next.width < next.height) || (orientation === 'portrait' && next.width > next.height)) {
      [next.width, next.height] = [next.height, next.width]
    }
    if (!validWordLayout(next, gutter) || !validWordColumns(next, gutter, settings)) {
      setError('Use a paper size up to 22 inches and leave enough room for the margins and columns.')
      return
    }
    setError('')
    onChange(index, Object.fromEntries(layoutFields.map(field => [field, next[field] !== original[field] ? next[field] : undefined])))
  }

  function applySettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const columns = form.has('columns') ? Number(form.get('columns')) : settings.columns
    const customColumns = form.get('columnMode') === 'custom' && columns !== null ?
      Array.from({ length: columns }, (_, i) => ({
        width: twips(form.get(`width-${i}`)),
        gap: form.has(`gap-${i}`) ? twips(form.get(`gap-${i}`)) :
          settings.customColumns?.length === columns ? settings.customColumns[i].gap : 0,
      })) :
      form.has('columnMode') ? null : settings.customColumns
    const next: WordSectionSettings = {
      start: String(form.get('start') ?? settings.start), columns, customColumns,
      columnGap: form.has('columnGap') ? twips(form.get('columnGap')) : settings.columnGap,
      numberStart: form.get('numberStart') === '' ? null : Number(form.get('numberStart')),
      numberFormat: String(form.get('numberFormat')),
    }
    if (layout && !validWordColumns(layout, gutter, next)) {
      setError('The columns and gaps must fit inside the available text width.')
      return
    }
    setError('')
    onChange(index, Object.fromEntries(sectionFields.map(field => [
      field, sameSectionSetting(next[field], originalSettings[field]) ? undefined : next[field],
    ])))
  }

  return <div className="word-settings-stack">
    <div className="word-pane-title">
      <div><h2>Page layout</h2><p>{sections.length === 1 ? 'This document has one section.' : 'Settings apply to the selected section.'}</p></div>
      {sections.length > 1 && <label>Word section<select value={index} onChange={event => {
        setIndex(Number(event.target.value))
        setError('')
      }}>
        {sections.map((_, section) => <option key={section} value={section}>Section {section + 1}{layouts.has(section) ? ' (edited)' : ''}</option>)}
      </select></label>}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {layout && <form className="word-settings-card" key={[index, ...layoutFields.map(field => layout[field])].join('/')} onSubmit={applyGeometry}>
      <fieldset disabled={busy || !editable}>
        <legend><FileText size={18} /> Paper size and margins</legend>
        <div className="word-paper-settings">
          <div className="word-field-grid">
            {layoutFields.map(field => <label key={field}>{labels[field]}<span className="word-unit-field">
              <input type="number" name={field} defaultValue={inches(layout[field])} required step="any" />
              <span aria-hidden="true">in</span>
            </span></label>)}
          </div>
          <div className="word-geometry" role="img" aria-label={`${inches(layout.width)} by ${inches(layout.height)} inch page and margin diagram`}>
            <div className="word-geometry-sheet" style={{ '--paper-ratio': layout.width / layout.height } as CSSProperties}>
              <div className="word-geometry-body" style={{
                inset: [percent(layout.top, layout.height), percent(layout.right, layout.width),
                  percent(layout.bottom, layout.height), percent(layout.left, layout.width)].join(' '),
              }}>
                {(settings.customColumns ?? Array.from({ length: settings.columns ?? 1 }, () => ({ width: 1, gap: settings.columnGap })))
                  .map((column, i, columns) => <span key={i} style={{
                    flexGrow: column.width, marginInlineEnd: i + 1 < columns.length ? percent(column.gap, availableWidth) : undefined,
                  }} />)}
              </div>
            </div>
          </div>
        </div>
        <div className="word-form-actions">
          <button type="submit" className="button primary">Apply page layout</button>
          <button type="submit" className="button outline" value={layout.width > layout.height ? 'portrait' : 'landscape'}>
            {layout.width > layout.height ? 'Use portrait' : 'Use landscape'}
          </button>
        </div>
      </fieldset>
    </form>}
    {(!layout || !editable) && <p className="hint">{layout ? 'Page layout is read-only for this section.' : 'Paper controls require explicit page dimensions and margins.'}</p>}
    <form className="word-settings-card" key={JSON.stringify([index, settings, availableWidth])} onSubmit={applySettings}>
      <fieldset disabled={busy || !editable}>
        <legend><Columns2 size={18} /> Columns and page numbering</legend>
        {layout && <ColumnFields settings={settings} availableWidth={availableWidth} />}
        <div className="word-field-grid">
          {index > 0 && <label>Section starts on<select name="start" defaultValue={settings.start}>
            {!Object.hasOwn(sectionStarts, settings.start) && <option value={settings.start}>Existing break</option>}
            {Object.entries(sectionStarts).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>}
          <label>Page number format<select name="numberFormat" defaultValue={settings.numberFormat}>
            {!Object.hasOwn(numberFormats, settings.numberFormat) && <option value={settings.numberFormat}>Existing format</option>}
            {Object.entries(numberFormats).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label>Start page number<input type="number" name="numberStart" defaultValue={settings.numberStart ?? ''}
            min="0" max="32767" placeholder="Continue" /></label>
        </div>
        <div className="word-form-actions">
          {staged && <button type="button" className="button outline" onClick={() => {
            setError('')
            onChange(index, Object.fromEntries([...layoutFields, ...sectionFields].map(field => [field, undefined])))
          }}><RotateCcw size={16} /> Reset page layout</button>}
          <button type="submit" className="button primary">Apply section settings</button>
        </div>
      </fieldset>
    </form>
  </div>
}
