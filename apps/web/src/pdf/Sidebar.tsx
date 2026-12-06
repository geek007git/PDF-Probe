import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'

type OutlineItem = { title: string; dest: unknown; items: OutlineItem[] }

function Thumbnail({ document, number, rotation, active, onSelect }: {
  document: PDFDocumentProxy; number: number; rotation: number; active: boolean; onSelect: (page: number) => void
}) {
  const ref = useRef<HTMLButtonElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [visible, setVisible] = useState(false)
  const [ratio, setRatio] = useState(1.294)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: '300px 0px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  useEffect(() => {
    if (!visible) return
    let task: { cancel(): void; promise: Promise<void> } | undefined
    let ended = false
    void (async () => {
      const page = await document.getPage(number)
      const target = canvas.current
      if (ended || !target) return
      const angle = (page.rotate + rotation) % 360
      const base = page.getViewport({ scale: 1, rotation: angle })
      setRatio(base.height / base.width)
      const width = 112 * Math.min(3, devicePixelRatio || 1)
      const viewport = page.getViewport({ scale: width / base.width, rotation: angle })
      target.width = Math.floor(viewport.width)
      target.height = Math.floor(viewport.height)
      task = page.render({ canvas: target, viewport, background: '#ffffff' })
      await task.promise
    })().catch(() => {})
    return () => { ended = true; task?.cancel() }
  }, [visible, document, number, rotation])
  return <button ref={ref} type="button" className="pdf-thumb" aria-current={active ? 'page' : undefined} aria-label={`Go to page ${number}`} onClick={() => onSelect(number)}>
    <span className="pdf-thumb-frame" style={{ aspectRatio: `1 / ${ratio}` }}><canvas ref={canvas} /></span>
    <span>{number}</span>
  </button>
}

function Outline({ items, onSelect }: { items: OutlineItem[]; onSelect: (item: OutlineItem) => void }) {
  return <ul>{items.map((item, index) => <li key={index}>
    <button type="button" onClick={() => onSelect(item)}>{item.title || 'Untitled'}</button>
    {item.items?.length > 0 && <Outline items={item.items} onSelect={onSelect} />}
  </li>)}</ul>
}

export default function Sidebar({ document, page, rotation, onSelect }: {
  document: PDFDocumentProxy; page: number; rotation: number; onSelect: (page: number) => void
}) {
  const [tab, setTab] = useState<'pages' | 'outline'>('pages')
  const [outline, setOutline] = useState<OutlineItem[]>([])
  useEffect(() => {
    let ended = false
    void document.getOutline().then(items => { if (!ended) setOutline((items ?? []) as OutlineItem[]) }).catch(() => {})
    return () => { ended = true }
  }, [document])
  async function openOutline(item: OutlineItem) {
    const dest = typeof item.dest === 'string' ? await document.getDestination(item.dest) : item.dest
    const target = Array.isArray(dest) ? dest[0] : null
    const index = typeof target === 'number' ? target : target && typeof target === 'object' ? await document.getPageIndex(target as never) : -1
    if (index >= 0) onSelect(index + 1)
  }
  return <aside className="pdf-sidebar" aria-label="Pages and outline">
    {outline.length > 0 && <div className="pdf-sidebar-tabs" role="tablist">
      <button type="button" role="tab" aria-selected={tab === 'pages'} onClick={() => setTab('pages')}>Pages</button>
      <button type="button" role="tab" aria-selected={tab === 'outline'} onClick={() => setTab('outline')}>Outline</button>
    </div>}
    {tab === 'pages' || !outline.length
      ? <div className="pdf-thumbs">{Array.from({ length: document.numPages }, (_, index) =>
        <Thumbnail key={index} document={document} number={index + 1} rotation={rotation} active={page === index + 1} onSelect={onSelect} />)}</div>
      : <nav className="pdf-outline" aria-label="Document outline"><Outline items={outline} onSelect={item => void openOutline(item).catch(() => {})} /></nav>}
  </aside>
}
