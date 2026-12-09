import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { baseline, bounds, cssFont, fieldBaseline, hitTest, inkPath, LINE_HEIGHT, matchingFont, matchingLibraryFont, newId, resize, textSize, textFontFamily, translate } from './model'
import type { EditorObject, FontName, PageDims, Rect, TextObject } from './model'
import type { LibraryFont } from './font-library'

export type Tool = 'select' | 'edit-text' | 'text' | 'pen' | 'marker' | 'highlight' | 'whiteout' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'check' | 'cross'
export type Style = {
  color: string; fill: string | null; strokeWidth: number; opacity: number
  font: FontName; size: number; bold: boolean; italic: boolean; highlight: string; libraryFont?: LibraryFont
}
type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'p1' | 'p2'
type Drag =
  | { type: 'draw'; kind: 'box' | 'line'; start: [number, number]; end: [number, number] }
  | { type: 'ink'; points: number[] }
  | { type: 'move'; object: EditorObject; start: [number, number]; moved: boolean; touch: boolean }
  | { type: 'resize'; object: EditorObject; box: Rect; handle: Handle; start: [number, number] }
  | { type: 'pending'; id: string; start: [number, number] }

export type OverlayProps = {
  page: number; dims: PageDims; scale: number; objects: EditorObject[]; tool: Tool; style: Style
  selectedId: string | null; editingId: string | null
  onSelect: (id: string | null) => void
  onCreate: (object: EditorObject, how: 'select' | 'edit' | 'ink' | 'stay') => void
  onUpdate: (object: EditorObject, final: boolean) => void
  onEdit: (id: string) => void
  onFinishEdit: () => void
  onEditTextAt: (page: number, x: number, y: number) => void
}

const handles: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

export function stamp(kind: 'check' | 'cross', page: number, x: number, y: number, dims: PageDims, style: Style): EditorObject {
  const size = Math.max(10, style.size * 1.1)
  const [w, h] = [size / dims.width, size / dims.height]
  const [left, top] = [x - w / 2, y - h / 2]
  const at = (u: number, v: number) => [left + u * w, top + v * h]
  const strokes = kind === 'check' ? [[...at(0.05, 0.55), ...at(0.38, 0.88), ...at(0.95, 0.12)]] : [[...at(0.1, 0.1), ...at(0.9, 0.9)], [...at(0.9, 0.1), ...at(0.1, 0.9)]]
  return { id: newId(), kind: 'ink', page, strokes, color: style.color, strokeWidth: Math.max(1.5, size / 9), opacity: 1, marker: false }
}

function ObjectView({ object, dims, hidden }: { object: EditorObject; dims: PageDims; hidden: boolean }) {
  if (hidden) return null
  const [W, H] = [dims.width, dims.height]
  switch (object.kind) {
    case 'text': {
      const lines = object.text.split('\n')
      const source = matchingFont(object) ?? matchingLibraryFont(object)
      return <text x={object.x * W} y={object.y * H + baseline[object.font] * object.size} fontFamily={textFontFamily(object)} fontSize={object.size}
        transform={`translate(${object.x * W * (1 - (object.horizontalScale ?? 1))} 0) scale(${object.horizontalScale ?? 1} 1)`}
        style={{ fontKerning: 'none', fontVariantLigatures: 'none' }}
        fontWeight={!source && object.bold ? 700 : 400} fontStyle={!source && object.italic ? 'italic' : 'normal'} fill={object.color} xmlSpace="preserve">
        {lines.map((line, index) => <tspan key={index} x={object.x * W} dy={index ? LINE_HEIGHT * object.size : 0}>{line || ' '}</tspan>)}
      </text>
    }
    case 'rect': case 'whiteout': case 'highlight':
      return <rect x={object.x * W} y={object.y * H} width={object.w * W} height={object.h * H} fill={object.fill ?? 'none'} stroke={object.stroke ?? 'none'}
        strokeWidth={object.strokeWidth} opacity={object.opacity} className={object.kind === 'highlight' ? 'ed-multiply' : undefined} />
    case 'ellipse':
      return <ellipse cx={(object.x + object.w / 2) * W} cy={(object.y + object.h / 2) * H} rx={object.w * W / 2} ry={object.h * H / 2}
        fill={object.fill ?? 'none'} stroke={object.stroke ?? 'none'} strokeWidth={object.strokeWidth} opacity={object.opacity} />
    case 'line': case 'arrow': {
      const [x1, y1, x2, y2] = [object.x1 * W, object.y1 * H, object.x2 * W, object.y2 * H]
      const length = Math.hypot(x2 - x1, y2 - y1) || 1
      const head = object.kind === 'arrow' ? Math.min(length * 0.6, Math.max(7, object.strokeWidth * 4)) : 0
      const [dx, dy] = [(x2 - x1) / length, (y2 - y1) / length]
      const [bx, by] = [x2 - dx * head, y2 - dy * head]
      const [nx, ny] = [-dy * head * 0.5, dx * head * 0.5]
      return <g opacity={object.opacity}>
        <line x1={x1} y1={y1} x2={x2 - dx * head * 0.7} y2={y2 - dy * head * 0.7} stroke={object.color} strokeWidth={object.strokeWidth} strokeLinecap="round" />
        {head > 0 && <polygon points={`${x2},${y2} ${bx + nx},${by + ny} ${bx - nx},${by - ny}`} fill={object.color} />}
      </g>
    }
    case 'ink':
      return <g opacity={object.opacity} className={object.marker ? 'ed-multiply' : undefined}>{object.strokes.map((stroke, index) =>
        <path key={index} d={inkPath(stroke, dims)} fill="none" stroke={object.color} strokeWidth={object.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />)}</g>
    case 'image':
      return <image href={object.src} x={object.x * W} y={object.y * H} width={object.w * W} height={object.h * H} preserveAspectRatio="none" />
  }
}

function TextField({ object, scale, onUpdate, onDone }: {
  object: TextObject; scale: number; onUpdate: (object: EditorObject, final: boolean) => void; onDone: () => void
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const field = ref.current
    if (!field) return
    field.focus({ preventScroll: true })
    field.setSelectionRange(field.value.length, field.value.length)
    // Keep the field visible after the on-screen keyboard opens.
    const timer = window.setTimeout(() => field.scrollIntoView({ block: 'center', inline: 'nearest' }), 350)
    return () => window.clearTimeout(timer)
  }, [])
  const size = textSize(object)
  return <textarea ref={ref} className="ed-text-field" aria-label="Text" value={object.text} spellCheck={false} rows={1}
    style={{
      left: `${object.x * 100}%`, top: `${object.y * 100}%`,
      width: `${Math.max(size.width / (object.horizontalScale ?? 1) + object.size * 1.5, 40 / scale) * scale}px`, height: `${(size.height + object.size * 0.3) * scale}px`,
      transform: `scaleX(${object.horizontalScale ?? 1})`, transformOrigin: 'top left',
      font: cssFont(object, object.size * scale), fontKerning: 'none', fontVariantLigatures: 'none', lineHeight: LINE_HEIGHT, color: object.color,
      marginTop: `${(baseline[object.font] - fieldBaseline(object)) * object.size * scale}px`,
    }}
    onChange={event => onUpdate({ ...object, text: event.target.value }, false)}
    onKeyDown={event => {
      if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) { event.preventDefault(); onDone() }
      event.stopPropagation()
    }}
    onBlur={onDone}
    onPointerDown={event => event.stopPropagation()} />
}

export default function Overlay(props: OverlayProps) {
  const { page, dims, scale, objects, tool, style, selectedId, editingId } = props
  const root = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const rect = useRef<DOMRect | null>(null)
  const pointers = useRef(new Set<number>())
  const [draft, setDraft] = useState<EditorObject | null>(null)
  const selected = objects.find(object => object.id === selectedId)
  const editing = objects.find(object => object.id === editingId)

  function local(event: { clientX: number; clientY: number }): [number, number] {
    const box = rect.current ?? root.current!.getBoundingClientRect()
    return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height]
  }

  function draftFor(state: Drag & { type: 'draw' }): EditorObject | null {
    const [x0, y0] = state.start
    const [x1, y1] = state.end
    const id = 'draft'
    if (state.kind === 'line') return { id, kind: tool === 'arrow' ? 'arrow' : 'line', page, x1: x0, y1: y0, x2: x1, y2: y1, color: style.color, strokeWidth: style.strokeWidth, opacity: style.opacity }
    const box = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }
    if (tool === 'highlight') return { id, kind: 'highlight', page, ...box, fill: style.highlight, stroke: null, strokeWidth: 0, opacity: 0.4 }
    if (tool === 'whiteout') return { id, kind: 'whiteout', page, ...box, fill: '#ffffff', stroke: null, strokeWidth: 0, opacity: 1 }
    return { id, kind: tool === 'ellipse' ? 'ellipse' : 'rect', page, ...box, fill: style.fill, stroke: style.color, strokeWidth: style.strokeWidth, opacity: style.opacity }
  }

  function cancel() {
    drag.current = null
    rect.current = null
    setDraft(null)
  }

  function down(event: ReactPointerEvent<HTMLDivElement>) {
    pointers.current.add(event.pointerId)
    // A second finger means pinch or two-finger scroll: abandon the current stroke or shape.
    if (pointers.current.size > 1) {
      if (drag.current?.type === 'move' || drag.current?.type === 'resize') props.onUpdate(drag.current.object, true)
      cancel()
      return
    }
    if (event.button > 0 || editingId) { if (editingId) props.onFinishEdit(); return }
    rect.current = root.current!.getBoundingClientRect()
    const point = local(event)
    const touch = event.pointerType === 'touch'
    if (tool === 'select') {
      const hit = hitTest(objects, dims, point[0], point[1], (touch ? 14 : 6) / (dims.width * scale))
      if (!hit) { props.onSelect(null); return }
      if (touch && hit.id !== selectedId) { drag.current = { type: 'pending', id: hit.id, start: point }; return }
      if (hit.id === selectedId && hit.kind === 'text' && event.detail >= 2) { props.onEdit(hit.id); cancel(); return }
      props.onSelect(hit.id)
      drag.current = { type: 'move', object: hit, start: point, moved: false, touch }
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    if (tool === 'edit-text') { props.onEditTextAt(page, point[0], point[1]); cancel(); return }
    if (tool === 'text') {
      const object: TextObject = {
        id: newId(), kind: 'text', page, x: clamp(point[0], 0, 0.98), y: clamp(point[1] - style.size * 0.6 / dims.height, 0, 0.98),
        text: '', size: style.size, font: style.font, bold: style.bold, italic: style.italic, color: style.color, libraryFont: style.libraryFont,
      }
      props.onCreate(object, 'edit')
      cancel()
      return
    }
    if (tool === 'check' || tool === 'cross') { props.onCreate(stamp(tool, page, point[0], point[1], dims, style), 'stay'); cancel(); return }
    if (tool === 'pen' || tool === 'marker') { drag.current = { type: 'ink', points: [...point] }; setDraft(inkDraft([...point])); return }
    const kind = tool === 'line' || tool === 'arrow' ? 'line' : 'box'
    drag.current = { type: 'draw', kind, start: point, end: point }
  }

  function inkDraft(points: number[]): EditorObject {
    const marker = tool === 'marker'
    return { id: 'draft', kind: 'ink', page, strokes: [points], color: marker ? style.highlight : style.color, strokeWidth: marker ? Math.max(8, style.strokeWidth * 5) : style.strokeWidth, opacity: marker ? 0.45 : style.opacity, marker }
  }

  function move(event: ReactPointerEvent<HTMLDivElement>) {
    const state = drag.current
    if (!state || pointers.current.size > 1) return
    const point = local(event)
    if (state.type === 'ink') {
      const events = typeof event.nativeEvent.getCoalescedEvents === 'function' ? event.nativeEvent.getCoalescedEvents() : [event.nativeEvent]
      for (const item of events.length ? events : [event.nativeEvent]) {
        const [x, y] = local(item)
        const [lx, ly] = state.points.slice(-2)
        if (Math.hypot((x - lx) * dims.width, (y - ly) * dims.height) * scale >= 1.5) state.points.push(x, y)
      }
      setDraft(inkDraft([...state.points]))
    } else if (state.type === 'draw') {
      state.end = point
      setDraft(draftFor(state))
    } else if (state.type === 'pending') {
      return
    } else if (state.type === 'move') {
      const [dx, dy] = [point[0] - state.start[0], point[1] - state.start[1]]
      if (!state.moved && Math.hypot(dx * dims.width, dy * dims.height) * scale < 3) return
      state.moved = true
      const box = bounds(state.object, dims)
      const cx = clamp(dx, -box.x, 1 - box.x - box.w)
      const cy = clamp(dy, -box.y, 1 - box.y - box.h)
      props.onUpdate(translate(state.object, cx, cy), false)
    } else if (state.type === 'resize') {
      props.onUpdate(resized(state, point, event.shiftKey), false)
    }
  }

  function resized(state: Drag & { type: 'resize' }, point: [number, number], free: boolean) {
    const { object, box, handle } = state
    if (handle === 'p1' || handle === 'p2') {
      if (object.kind !== 'line' && object.kind !== 'arrow') return object
      return handle === 'p1' ? { ...object, x1: point[0], y1: point[1] } : { ...object, x2: point[0], y2: point[1] }
    }
    let [x0, y0, x1, y1] = [box.x, box.y, box.x + box.w, box.y + box.h]
    if (handle.includes('w')) x0 = Math.min(point[0], x1 - 0.005)
    if (handle.includes('e')) x1 = Math.max(point[0], x0 + 0.005)
    if (handle.includes('n')) y0 = Math.min(point[1], y1 - 0.005)
    if (handle.includes('s')) y1 = Math.max(point[1], y0 + 0.005)
    // Corner handles keep proportions for text, images and drawings unless Shift is held.
    const proportional = handle.length === 2 && (object.kind === 'text' || object.kind === 'image' || object.kind === 'ink') !== free
    if (proportional || object.kind === 'text') {
      const ratio = Math.max((x1 - x0) / (box.w || 1e-6), (y1 - y0) / (box.h || 1e-6))
      const [w, h] = [box.w * ratio, box.h * ratio]
      if (handle.includes('w')) x0 = x1 - w; else x1 = x0 + w
      if (handle.includes('n')) y0 = y1 - h; else y1 = y0 + h
    }
    return resize(object, box, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
  }

  function up(event: ReactPointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId)
    const state = drag.current
    if (!state) return
    const point = local(event)
    if (state.type === 'pending') {
      props.onSelect(state.id)
    } else if (state.type === 'ink') {
      const ink = inkDraft(state.points)
      props.onCreate({ ...ink, id: newId() }, 'ink')
    } else if (state.type === 'draw') {
      state.end = point
      const tiny = Math.hypot((state.end[0] - state.start[0]) * dims.width, (state.end[1] - state.start[1]) * dims.height) * scale < 8
      if (tiny) {
        // A tap places a default-sized shape centred on the tap.
        const [w, h] = state.kind === 'line' ? [0.25, 0] : tool === 'highlight' ? [0.3, 18 / dims.height] : [0.25, 0.08]
        const x = clamp(point[0] - w / 2, 0, 1 - w)
        const y = clamp(point[1] - h / 2, 0, 1 - h)
        state.start = [x, y]
        state.end = [x + w, y + h]
      }
      const object = draftFor(state)
      if (object) props.onCreate({ ...object, id: newId() }, tool === 'highlight' || tool === 'whiteout' ? 'stay' : 'select')
    } else if (state.type === 'move') {
      if (state.moved) props.onUpdate(translate(state.object, ...clampDelta(state, point)), true)
      else if (state.object.kind === 'text' && state.object.id === selectedId && !state.touch && event.detail >= 2) props.onEdit(state.object.id)
    } else if (state.type === 'resize') {
      props.onUpdate(resized(state, point, event.shiftKey), true)
    }
    cancel()
  }

  function clampDelta(state: Drag & { type: 'move' }, point: [number, number]): [number, number] {
    const box = bounds(state.object, dims)
    return [clamp(point[0] - state.start[0], -box.x, 1 - box.x - box.w), clamp(point[1] - state.start[1], -box.y, 1 - box.y - box.h)]
  }

  function abort(event: ReactPointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId)
    const state = drag.current
    if (state?.type === 'move' && state.moved) props.onUpdate(translate(state.object, 0, 0), true)
    cancel()
  }

  // Frame interactions for the selected object (always draggable, also on touch).
  function frameDown(event: ReactPointerEvent<HTMLElement>, handle?: Handle) {
    if (!selected || editingId) return
    event.stopPropagation()
    event.preventDefault()
    pointers.current.add(event.pointerId)
    rect.current = root.current!.getBoundingClientRect()
    root.current!.setPointerCapture(event.pointerId)
    const point = local(event)
    if (handle) drag.current = { type: 'resize', object: selected, box: bounds(selected, dims), handle, start: point }
    else {
      if (selected.kind === 'text' && event.detail >= 2) { props.onEdit(selected.id); return }
      drag.current = { type: 'move', object: selected, start: point, moved: false, touch: event.pointerType === 'touch' }
    }
  }

  const frame = selected && !editingId ? bounds(selected, dims) : null
  const line = selected && (selected.kind === 'line' || selected.kind === 'arrow') ? selected : null
  const [W, H] = [dims.width, dims.height]

  return <div ref={root} className={`ed-overlay ed-tool-${tool}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={abort}
    onContextMenu={event => event.preventDefault()}>
    <svg className="ed-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      {objects.map(object => <ObjectView key={object.id} object={object} dims={dims} hidden={object.id === editingId} />)}
      {draft && <ObjectView object={draft} dims={dims} hidden={false} />}
    </svg>
    {frame && !line && <div className={`ed-frame${selected?.kind === 'text' ? ' ed-frame-text' : ''}`} onPointerDown={event => frameDown(event)}
      onDoubleClick={() => selected?.kind === 'text' && props.onEdit(selected.id)}
      style={{ left: `${frame.x * 100}%`, top: `${frame.y * 100}%`, width: `${frame.w * 100}%`, height: `${frame.h * 100}%` }}>
      {handles.filter(handle => selected?.kind !== 'text' || handle.length === 2).map(handle =>
        <span key={handle} className={`ed-handle ed-handle-${handle}`} onPointerDown={event => frameDown(event, handle)} />)}
    </div>}
    {line && !editingId && <>
      <svg className="ed-svg ed-line-hit" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <line x1={line.x1 * W} y1={line.y1 * H} x2={line.x2 * W} y2={line.y2 * H} strokeWidth={22 / scale} onPointerDown={event => frameDown(event as unknown as ReactPointerEvent<HTMLElement>)} />
      </svg>
      <span className="ed-handle ed-point" style={{ left: `${line.x1 * 100}%`, top: `${line.y1 * 100}%` }} onPointerDown={event => frameDown(event, 'p1')} />
      <span className="ed-handle ed-point" style={{ left: `${line.x2 * 100}%`, top: `${line.y2 * 100}%` }} onPointerDown={event => frameDown(event, 'p2')} />
    </>}
    {editing?.kind === 'text' && <TextField object={editing} scale={scale} onUpdate={props.onUpdate} onDone={props.onFinishEdit} />}
  </div>
}
