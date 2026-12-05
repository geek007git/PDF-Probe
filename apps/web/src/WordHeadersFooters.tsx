import { useState } from 'react'
import { PanelBottom, PanelTop, Plus } from 'lucide-react'
import type { inspectWord, WordStoryEdit } from '../../../packages/writer-engine/ooxml-edit'
import type { NewWordStory } from '../../../packages/writer-engine/word-stories'
import { WordRunFields } from './WordRunFields'

const captions = { header: 'Header', footer: 'Footer' }

type Props = {
  stories: ReturnType<typeof inspectWord>['stories']
  sections: ReturnType<typeof inspectWord>['sections']
  edits: ReadonlyMap<string, WordStoryEdit>
  additions: ReadonlyMap<string, NewWordStory>
  busy: boolean
  onChange: (name: string, change: WordStoryEdit) => void
  onAdd: (key: string, entry?: NewWordStory) => void
}

export function WordHeadersFooters({ stories, sections, edits, additions, busy, onChange, onAdd }: Props) {
  const [index, setIndex] = useState(0)
  const [selection, setSelection] = useState('')
  const story = stories[index]
  const edit = story && edits.get(story.name)
  const choices = sections.flatMap(({ availableStories }, section) =>
    availableStories.map(kind => ({ key: `${section}:${kind}`, section, kind })))
  const target = choices.find(item => item.key === selection) ?? choices[0]
  const added = target && additions.get(target.key)

  function changeText(id: number, value: string, before: string) {
    const text = new Map(edit?.text)
    if (value === before) text.delete(id)
    else text.set(id, value)
    onChange(story.name, { text, addPageNumber: edit?.addPageNumber ?? false })
  }

  return <div className="word-settings-stack">
    <div className="word-pane-title"><div><h2>Headers and footers</h2><p>Manage text, new headers and footers, and page number fields.</p></div></div>
    {story && <div className="word-settings-card">
      <fieldset disabled={busy}>
        <legend><PanelTop size={18} /> Existing header or footer</legend>
        <label>Header or footer<select value={index} onChange={event => setIndex(Number(event.target.value))}>
          {stories.map((item, position) => {
            const number = stories.slice(0, position + 1).filter(previous => previous.kind === item.kind).length
            return <option key={item.name} value={position}>{captions[item.kind]} {number}{edits.has(item.name) ? ' (edited)' : ''}</option>
          })}
        </select></label>
        <p className="hint">Edits apply wherever this header or footer is used.</p>
        {story.lockReason && <p className="hint">{story.lockReason}</p>}
        {story.paragraphs.map(({ id, runs }) => <fieldset key={id} className="word-story-paragraph">
          <legend>Paragraph {id}</legend>
          <WordRunFields runs={runs} edits={edit?.text} disabled={busy} onChange={changeText} />
        </fieldset>)}
        {!story.hasPageNumber && <label className="word-number-field">
          <input type="checkbox" disabled={!!story.lockReason} checked={edit?.addPageNumber ?? false}
            onChange={event => onChange(story.name, { text: edit?.text ?? new Map(), addPageNumber: event.target.checked })} />
          Add a page number at the end
        </label>}
      </fieldset>
    </div>}
    {target && <form className="word-settings-card" onSubmit={event => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      onAdd(target.key, { section: target.section, kind: target.kind,
        text: String(form.get('storyText') ?? ''), addPageNumber: form.has('storyNumber') })
    }}>
      <fieldset disabled={busy}>
        <legend><PanelBottom size={18} /> New header or footer</legend>
        <label>Add to section<select value={target.key} onChange={event => setSelection(event.target.value)}>
          {choices.map(item => <option key={item.key} value={item.key}>
            Section {item.section + 1} · {captions[item.kind]}{additions.has(item.key) ? ' (staged)' : ''}
          </option>)}
        </select></label>
        <div className="word-new-story-fields" key={JSON.stringify([target.key, added])}>
          <label>{captions[target.kind]} text<input type="text" name="storyText" defaultValue={added?.text ?? ''} /></label>
          <label className="word-number-field"><input type="checkbox" name="storyNumber" defaultChecked={added?.addPageNumber ?? false} />
            Include a page number
          </label>
        </div>
        <p className="hint">Later sections linked to this one will use the new {target.kind}.</p>
        <div className="word-form-actions">
          {added && <button type="button" className="button outline" onClick={() => onAdd(target.key)}>Discard new {target.kind}</button>}
          <button type="submit" className="button primary"><Plus size={17} />{added ? 'Update' : 'Add'} {target.kind}</button>
        </div>
      </fieldset>
    </form>}
    {!story && !target && <p className="hint">This document has no editable headers or footers.</p>}
  </div>
}
