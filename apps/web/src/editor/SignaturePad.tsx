import { useEffect, useRef, useState } from 'react'
import { Eraser, Upload as UploadIcon, X } from 'lucide-react'
import { loadImage } from './model'

export type Signature = { src: string; width: number; height: number }
const inks = ['#111111', '#1a3fb8', '#b3261e']
const styles = [
  { label: 'Script', font: '"Segoe Script", "Brush Script MT", "Dancing Script", cursive' },
  { label: 'Classic', font: 'italic 400 1em "Times New Roman", Times, "Noto Serif", serif' },
  { label: 'Hand', font: '"Segoe Print", "Bradley Hand", "Comic Sans MS", "Coming Soon", cursive' },
]

/** Crops transparent margins and returns a PNG. */
function trimmed(canvas: HTMLCanvasElement): Signature | null {
  const context = canvas.getContext('2d')!
  const { width, height } = canvas
  const data = context.getImageData(0, 0, width, height).data
  let [x0, y0, x1, y1] = [width, height, -1, -1]
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3] > 8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  }
  if (x1 < 0) return null
  const pad = 6
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad)
  const out = document.createElement('canvas')
  out.width = x1 - x0 + 1
  out.height = y1 - y0 + 1
  out.getContext('2d')!.drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height)
  return { src: out.toDataURL('image/png'), width: out.width, height: out.height }
}

function DrawPad({ color, onChange }: { color: string; onChange: (canvas: HTMLCanvasElement | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const last = useRef<{ x: number; y: number; mx: number; my: number } | null>(null)
  const inked = useRef(false)
  const [empty, setEmpty] = useState(true)
  useEffect(() => {
    const canvas = ref.current!
    const ratio = Math.min(3, devicePixelRatio || 1)
    canvas.width = Math.round(canvas.clientWidth * ratio)
    canvas.height = Math.round(canvas.clientHeight * ratio)
    const context = canvas.getContext('2d')!
    context.scale(ratio, ratio)
    context.lineCap = 'round'
    context.lineJoin = 'round'
  }, [])
  function point(event: React.PointerEvent<HTMLCanvasElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  return <div className="sig-pad">
    <canvas ref={ref} aria-label="Signature drawing area"
      onPointerDown={event => {
        event.currentTarget.setPointerCapture(event.pointerId)
        const p = point(event)
        last.current = { ...p, mx: p.x, my: p.y }
        const context = event.currentTarget.getContext('2d')!
        context.fillStyle = color
        context.beginPath()
        context.arc(p.x, p.y, 1.3, 0, Math.PI * 2)
        context.fill()
      }}
      onPointerMove={event => {
        if (!last.current) return
        const context = event.currentTarget.getContext('2d')!
        const events = typeof event.nativeEvent.getCoalescedEvents === 'function' ? event.nativeEvent.getCoalescedEvents() : []
        for (const item of events.length ? events : [event.nativeEvent]) {
          const box = event.currentTarget.getBoundingClientRect()
          const p = { x: item.clientX - box.left, y: item.clientY - box.top }
          const middle: { x: number; y: number } = { x: (last.current.x + p.x) / 2, y: (last.current.y + p.y) / 2 }
          context.strokeStyle = color
          context.lineWidth = 2.6
          context.beginPath()
          context.moveTo(last.current.mx, last.current.my)
          context.quadraticCurveTo(last.current.x, last.current.y, middle.x, middle.y)
          context.stroke()
          last.current = { ...p, mx: middle.x, my: middle.y }
        }
        inked.current = true
        if (empty) setEmpty(false)
      }}
      onPointerUp={event => { last.current = null; inked.current = true; setEmpty(false); onChange(event.currentTarget) }}
      onPointerCancel={() => { last.current = null }} />
    {empty && <span className="sig-hint">Sign here with your finger, pen or mouse</span>}
    <button type="button" className="button outline sig-clear" onClick={() => {
      const canvas = ref.current!
      canvas.getContext('2d')!.clearRect(0, 0, canvas.width, canvas.height)
      inked.current = false
      setEmpty(true)
      onChange(null)
    }}><Eraser size={16} /> Clear</button>
  </div>
}

export default function SignaturePad({ onDone, onCancel }: { onDone: (signature: Signature) => void; onCancel: () => void }) {
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw')
  const [color, setColor] = useState(inks[0])
  const [drawn, setDrawn] = useState<HTMLCanvasElement | null>(null)
  const [name, setName] = useState('')
  const [style, setStyle] = useState(0)
  const [uploaded, setUploaded] = useState<Signature | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDivElement>(null)
  useEffect(() => {
    dialog.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onCancel() }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onCancel])

  function typed(): Signature | null {
    if (!name.trim()) return null
    const canvas = document.createElement('canvas')
    const size = 120
    const context = canvas.getContext('2d')!
    const font = styles[style].font.includes('1em') ? styles[style].font.replace('1em', `${size}px`) : `${size}px ${styles[style].font}`
    context.font = font
    canvas.width = Math.ceil(context.measureText(name).width + size * 0.6)
    canvas.height = Math.ceil(size * 1.6)
    context.font = font
    context.fillStyle = color
    context.textBaseline = 'middle'
    context.fillText(name.trim(), size * 0.3, canvas.height / 2)
    return trimmed(canvas)
  }

  async function upload(file: File) {
    setError('')
    try {
      const image = await loadImage(file, 1600)
      const element = new Image()
      element.src = image.src
      await element.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d', { willReadFrequently: true })!
      context.drawImage(element, 0, 0, image.width, image.height)
      // Make a paper background transparent so the signature sits on the page naturally.
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
      const data = pixels.data
      for (let i = 0; i < data.length; i += 4) {
        const light = (data[i] + data[i + 1] + data[i + 2]) / 3
        if (light > 215) data[i + 3] = 0
        else if (light > 170) data[i + 3] = Math.round(data[i + 3] * (215 - light) / 45)
      }
      context.putImageData(pixels, 0, 0)
      const result = trimmed(canvas)
      if (!result) throw new Error('empty')
      setUploaded(result)
    } catch { setError('That image could not be used. Choose a PNG or JPEG photo of your signature.') }
  }

  const result = tab === 'draw' ? (drawn ? 'ready' : null) : tab === 'type' ? (name.trim() ? 'ready' : null) : uploaded
  return <div className="ed-modal-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onCancel() }}>
    <div ref={dialog} className="ed-modal sig-modal" role="dialog" aria-modal="true" aria-labelledby="sig-title">
      <div className="ed-modal-head"><h2 id="sig-title">Add signature</h2>
        <button type="button" className="viewer-tool" aria-label="Close" onClick={onCancel}><X size={20} /></button></div>
      <div className="sig-tabs" role="tablist">
        {(['draw', 'type', 'upload'] as const).map(id => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
          {id === 'draw' ? 'Draw' : id === 'type' ? 'Type' : 'Upload'}</button>)}
      </div>
      {tab !== 'upload' && <div className="sig-colors" role="radiogroup" aria-label="Ink colour">
        {inks.map(ink => <button key={ink} type="button" role="radio" aria-checked={color === ink} aria-label={ink === inks[0] ? 'Black' : ink === inks[1] ? 'Blue' : 'Red'}
          style={{ background: ink }} onClick={() => setColor(ink)} />)}
      </div>}
      {tab === 'draw' && <DrawPad color={color} onChange={setDrawn} />}
      {tab === 'type' && <div className="sig-type">
        <label>Your name<input value={name} maxLength={80} autoComplete="name" onChange={event => setName(event.target.value)} /></label>
        <div className="sig-styles" role="radiogroup" aria-label="Signature style">
          {styles.map((option, index) => <button key={option.label} type="button" role="radio" aria-checked={style === index} onClick={() => setStyle(index)}
            style={{ font: option.font.includes('1em') ? option.font.replace('1em', '28px') : `28px ${option.font}`, color }}>{name.trim() || 'Your name'}</button>)}
        </div>
      </div>}
      {tab === 'upload' && <div className="sig-upload">
        <label className="button outline"><UploadIcon size={17} /> Choose image<input type="file" accept="image/*" hidden onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void upload(file)
        }} /></label>
        <p className="hint">A photo of your signature on white paper works best. The background is removed automatically.</p>
        {uploaded && <img src={uploaded.src} alt="Uploaded signature preview" />}
      </div>}
      <label className="sig-agree"><input type="checkbox" checked={agreed} onChange={event => setAgreed(event.target.checked)} />
        I intend this as my electronic signature. It is a visible mark and carries no digital certificate.</label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="ed-modal-actions">
        <button type="button" className="button outline" onClick={onCancel}>Cancel</button>
        <button type="button" className="button primary" disabled={!result || !agreed} onClick={() => {
          const signature = tab === 'draw' ? (drawn ? trimmed(drawn) : null) : tab === 'type' ? typed() : uploaded
          if (signature) onDone(signature)
        }}>Place signature</button>
      </div>
    </div>
  </div>
}
