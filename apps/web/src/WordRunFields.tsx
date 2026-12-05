import { RotateCcw } from 'lucide-react'
import type { WordRun } from '../../../packages/writer-engine/ooxml-edit'

type Props = {
  runs: WordRun[]
  edits?: ReadonlyMap<number, string>
  disabled: boolean
  onChange: (id: number, value: string, before: string) => void
}

export function WordRunFields({ runs, edits, disabled, onChange }: Props) {
  return runs.map((run, index) => {
    const label = `Text ${index + 1}${run.editable ? '' : ' (read-only)'}`
    return <div key={run.id} className="word-run">
      <label>{label}
        <textarea aria-label={label} rows={2} value={edits?.get(run.id) ?? run.text} readOnly={!run.editable} disabled={disabled}
          onChange={event => onChange(run.id, event.target.value.replace(/[\r\n\t]+/g, ' '), run.text)} />
      </label>
      {edits?.has(run.id) && <button type="button" className="icon-button" aria-label={`Reset text ${index + 1}`}
        title="Restore original text" disabled={disabled} onClick={() => onChange(run.id, run.text, run.text)}><RotateCcw size={17} /></button>}
    </div>
  })
}
