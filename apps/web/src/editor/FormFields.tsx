import { useState } from 'react'
import type { PDFPageProxy } from 'pdfjs-dist'

export type FieldValue = string | boolean
/** A form field widget on a displayed page. Box is in fractions of the displayed page. */
export type Widget = {
  id: string; name: string; label: string; type: 'text' | 'checkbox' | 'radio' | 'choice'
  x: number; y: number; w: number; h: number
  initial: FieldValue; on: string; options: Array<{ value: string; label: string }>
  multiline: boolean; readOnly: boolean; combo: boolean; maxLength?: number; fontSize: number
}

type Annotation = {
  id: string; subtype?: string; fieldType?: string; fieldName?: string; alternativeText?: string; rect: number[]
  fieldValue?: unknown; exportValue?: string; buttonValue?: string; checkBox?: boolean; radioButton?: boolean; pushButton?: boolean
  options?: Array<{ exportValue: string; displayValue: string }>; multiLine?: boolean; readOnly?: boolean; combo?: boolean
  maxLen?: number; hidden?: boolean; defaultAppearanceData?: { fontSize?: number }
}

/** Reads the fillable fields of a page as shown with the given rotation. */
export async function readWidgets(page: PDFPageProxy, rotation: number): Promise<Widget[]> {
  const viewport = page.getViewport({ scale: 1, rotation })
  const annotations = await page.getAnnotations({ intent: 'display' }) as Annotation[]
  const widgets: Widget[] = []
  for (const a of annotations) {
    if (a.subtype !== 'Widget' || !a.fieldName || a.hidden || !Array.isArray(a.rect)) continue
    const type = a.fieldType === 'Tx' ? 'text' : a.fieldType === 'Ch' ? 'choice'
      : a.fieldType === 'Btn' && a.checkBox ? 'checkbox' : a.fieldType === 'Btn' && a.radioButton ? 'radio' : null
    if (!type) continue
    const [x1, y1] = viewport.convertToViewportPoint(a.rect[0], a.rect[1])
    const [x2, y2] = viewport.convertToViewportPoint(a.rect[2], a.rect[3])
    const value = a.fieldValue
    const initial: FieldValue = type === 'checkbox' ? !!value && value !== 'Off'
      : type === 'choice' ? String((Array.isArray(value) ? value[0] : value) ?? '')
      : String(value ?? '')
    widgets.push({
      id: a.id, name: a.fieldName, label: a.alternativeText || a.fieldName, type,
      x: Math.min(x1, x2) / viewport.width, y: Math.min(y1, y2) / viewport.height,
      w: Math.abs(x2 - x1) / viewport.width, h: Math.abs(y2 - y1) / viewport.height,
      initial, on: (type === 'checkbox' ? a.exportValue : a.buttonValue) ?? 'Yes',
      options: (a.options ?? []).map(option => ({ value: option.exportValue, label: option.displayValue })),
      multiline: !!a.multiLine, readOnly: !!a.readOnly, combo: !!a.combo, maxLength: a.maxLen || undefined,
      fontSize: a.defaultAppearanceData?.fontSize ?? 0,
    })
  }
  return widgets
}

/** The PDF's own form fields as live inputs over the page. */
export function FormLayer({ page, widgets, values, dims, scale, interactive, onChange }: {
  page: number; widgets: Widget[]; values: Record<string, FieldValue>; dims: { width: number; height: number }; scale: number
  interactive: boolean; onChange: (name: string, value: FieldValue) => void
}) {
  // Text is kept here while typing and saved to the document (and its undo history) when the field loses focus.
  const [draft, setDraft] = useState<Record<string, string>>({})
  if (!widgets.length) return null
  const valueOf = (widget: Widget) => values[widget.name] ?? widget.initial
  const commit = (name: string) => {
    if (!(name in draft)) return
    onChange(name, draft[name])
    setDraft(({ [name]: _, ...rest }) => rest)
  }
  return <div className={`ed-form${interactive ? '' : ' ed-form-passive'}`}>
    {widgets.map(widget => {
      const box = { left: `${widget.x * 100}%`, top: `${widget.y * 100}%`, width: `${widget.w * 100}%`, height: `${widget.h * 100}%` }
      const heightPt = widget.h * dims.height
      const fontSize = (widget.fontSize || Math.max(6, Math.min(12, heightPt * (widget.multiline ? 0.5 : 0.68)))) * scale
      const common = { 'aria-label': widget.label, title: widget.label, disabled: widget.readOnly, className: `ed-field ed-field-${widget.type}`, style: { ...box, fontSize } }
      const stop = (event: React.PointerEvent) => event.stopPropagation()
      if (widget.type === 'text') {
        const value = draft[widget.name] ?? String(valueOf(widget))
        const props = {
          ...common, value, maxLength: widget.maxLength, spellCheck: false, onPointerDown: stop,
          onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(current => ({ ...current, [widget.name]: event.target.value })),
          onBlur: () => commit(widget.name),
          onKeyDown: (event: React.KeyboardEvent) => { if (event.key === 'Enter' && !widget.multiline) (event.currentTarget as HTMLElement).blur() },
        }
        return widget.multiline ? <textarea key={widget.id} {...props} /> : <input key={widget.id} type="text" {...props} />
      }
      if (widget.type === 'checkbox') return <input key={widget.id} type="checkbox" {...common} onPointerDown={stop}
        checked={valueOf(widget) === true} onChange={event => onChange(widget.name, event.target.checked)} />
      if (widget.type === 'radio') return <input key={widget.id} type="radio" {...common} name={`p${page}-${widget.name}`} onPointerDown={stop}
        checked={valueOf(widget) === widget.on} onChange={() => onChange(widget.name, widget.on)} />
      return <select key={widget.id} {...common} onPointerDown={stop} value={String(valueOf(widget))} size={widget.combo ? undefined : Math.max(2, Math.min(6, widget.options.length))}
        onChange={event => onChange(widget.name, event.target.value)}>
        {widget.combo && <option value="">—</option>}
        {widget.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    })}
  </div>
}
