import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode, Ref } from 'react'
import { AnnotationMode, TextLayer } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist'
import './pdf-pages.css'

/** Page size in PDF points, in the orientation shown on screen. */
export type PageSize = { width: number; height: number }
export type FitMode = 'width' | 'page'
export type PdfPagesState = { page: number; numPages: number; scale: number; percent: number; fit: FitMode | null }
export type PageInfo = { width: number; height: number; scale: number }
/**
 * One displayed page: a page of the document (source, 1-based) or a blank page (source null, size in points),
 * turned clockwise by rotate degrees. key identifies the sheet across reordering.
 */
export type Sheet = { key: number; source: number | null; rotate: number; width?: number; height?: number }
export type PdfPagesHandle = {
  goToPage(page: number, fraction?: number): void
  zoomBy(factor: number, client?: { x: number; y: number }): void
  setZoom(mode: FitMode | number): void
  /** Scrolls so that a point given in page fractions is visible. */
  reveal(page: number, x: number, y: number): void
  /** The drawn canvas of the sheet with this key (the page number when no sheets are given). */
  pageCanvas(key: number): HTMLCanvasElement | undefined
  scroller(): HTMLDivElement | null
}

type Props = {
  document: PDFDocumentProxy
  /** Pages to show, in order. Defaults to every page of the document. */
  sheets?: Sheet[]
  rotation?: number
  /** Leave form fields off the drawn page, for an overlay that shows them as live inputs. */
  forms?: boolean
  textLayer?: boolean
  links?: boolean
  invert?: boolean
  doubleTapZoom?: boolean
  initialFit?: FitMode
  ref?: Ref<PdfPagesHandle>
  onState?: (state: PdfPagesState) => void
  onTap?: () => void
  /** Called with the layer once a page's text is ready, and with null when the page is released. */
  onTextLayer?: (page: number, layer: TextLayer | null) => void
  /** Content drawn over a page; receives the sheet key (the page number when no sheets are given). */
  overlay?: (key: number, info: PageInfo) => ReactNode
  className?: string
}

const GAP = 12
const PAD = 12
const CSS_PER_POINT = 96 / 72
const MIN_SCALE = 0.1 * CSS_PER_POINT
const MAX_SCALE = 8 * CSS_PER_POINT
const clampScale = (value: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, value))
const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4
/** Device pixels allowed for one page canvas. Detail tiles cover the visible part beyond this. */
const MAX_CANVAS = memory <= 2 ? 3_000_000 : coarse ? 5_000_000 : 12_000_000
const MAX_SIDE = 8192

type Slot = {
  failed?: boolean
  canvas?: HTMLCanvasElement
  resolution: number
  /** Which sheet and orientation the drawing shows. */
  sig: string
  source: number | null
  task?: RenderTask
  detail?: HTMLCanvasElement
  detailKey?: string
  text?: { layer: TextLayer; div: HTMLDivElement }
  links?: HTMLDivElement
}
type Gesture = { scale: number; originX: number; originY: number; dx: number; dy: number; startX: number; startY: number }
type Anchor = { page: number; rx: number; ry: number; fx: number; fy: number }

export default function PdfPages({
  document, sheets, rotation = 0, forms = false, textLayer = false, links = false, invert = false, doubleTapZoom = true,
  initialFit = 'width', ref, onState, onTap, onTextLayer, overlay, className = '',
}: Props) {
  const docPages = document.numPages
  const defaultSheets = useMemo<Sheet[]>(() => Array.from({ length: docPages }, (_, index) => ({ key: index + 1, source: index + 1, rotate: 0 })), [docPages])
  const list = sheets ?? defaultSheets
  const listRef = useRef(list)
  listRef.current = list
  const numPages = list.length
  const scrollerRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const hosts = useRef(new Map<number, HTMLDivElement>())
  const slots = useRef(new Map<number, Slot>())
  const proxies = useRef(new Map<number, Promise<PDFPageProxy>>())
  const [baseSizes, setBaseSizes] = useState<PageSize[]>()
  const [scale, setScale] = useState(0)
  const [fit, setFit] = useState<FitMode | null>(initialFit)
  const [viewport, setViewport] = useState({ width: 0, height: 0 })
  const [current, setCurrent] = useState(1)
  /** Pages that exist in the DOM: the visible ones plus a margin. Others are empty space. */
  const [mounted, setMounted] = useState({ from: 1, to: 6 })
  const anchor = useRef<Anchor | null>(null)
  const gesture = useRef<Gesture | null>(null)
  const settleTimer = useRef(0)
  const busy = useRef<object | null>(null)
  const pendingPump = useRef(false)
  const disposed = useRef(false)
  const pumpRef = useRef<() => void>(() => {})
  const callbacks = useRef({ onState, onTap, onTextLayer })
  callbacks.current = { onState, onTap, onTextLayer }

  const getPage = useCallback((number: number) => {
    let proxy = proxies.current.get(number)
    if (!proxy) { proxy = document.getPage(number); proxies.current.set(number, proxy) }
    return proxy
  }, [document])

  // Page sizes: use page 1 for all pages at first, then measure the rest in the background.
  useEffect(() => {
    let ended = false
    disposed.current = false
    void (async () => {
      const first = await getPage(1)
      const view = (page: PDFPageProxy) => { const { width, height } = page.getViewport({ scale: 1, rotation: page.rotate }); return { width, height } }
      const sizes = Array.from({ length: docPages }, () => view(first))
      if (ended) return
      setBaseSizes([...sizes])
      // Most documents use one page size: only lay out again when a page differs, in batches.
      let changed = false
      for (let number = 2; number <= docPages; number++) {
        const page = await getPage(number)
        if (ended) return
        const size = view(page)
        if (size.width !== sizes[number - 1].width || size.height !== sizes[number - 1].height) { sizes[number - 1] = size; changed = true }
        if (changed && (number % 40 === 0 || number === docPages)) {
          // Keep the page at the top of the screen still while earlier pages change height.
          if (!anchor.current && !gesture.current) anchor.current = anchorAt(0, 0)
          setBaseSizes([...sizes])
          changed = false
        }
      }
    })().catch(() => {})
    return () => { ended = true }
  }, [document, docPages, getPage])

  const sizes = useMemo(() => baseSizes && list.map(sheet => {
    const base = sheet.source ? baseSizes[sheet.source - 1] ?? baseSizes[0] : { width: sheet.width ?? 595, height: sheet.height ?? 842 }
    return (rotation + sheet.rotate) % 180 ? { width: base.height, height: base.width } : base
  }), [baseSizes, rotation, list])

  /** Rotation for drawing display page n: the page's own, the view's and the sheet's. */
  function turn(number: number, page: PDFPageProxy) {
    return (((page.rotate + rotation + (listRef.current[number - 1]?.rotate ?? 0)) % 360) + 360) % 360
  }
  function sigOf(number: number) {
    const sheet = listRef.current[number - 1]
    return sheet ? `${sheet.key}:${sheet.source}:${(rotation + sheet.rotate) % 360}` : ''
  }

  // Layout of every page in CSS pixels.
  const layout = useMemo(() => {
    if (!sizes || !scale) return undefined
    let top = PAD
    let widest = 0
    // Pages that fit are centred in the visible width; wider pages start at the left edge and scroll.
    const pages = sizes.map(size => {
      const width = Math.max(1, Math.round(size.width * scale))
      const height = Math.max(1, Math.round(size.height * scale))
      const box = { top, width, height, left: width + PAD * 2 <= viewport.width ? Math.round((viewport.width - width) / 2) : PAD }
      top += height + GAP
      widest = Math.max(widest, width)
      return box
    })
    const innerWidth = Math.max(viewport.width, widest + PAD * 2)
    return { pages, height: top - GAP + PAD, width: innerWidth }
  }, [sizes, scale, viewport.width])
  const layoutRef = useRef(layout)
  layoutRef.current = layout

  const fitScale = useCallback((mode: FitMode, page = current) => {
    const size = sizes?.[page - 1]
    if (!size || !viewport.width) return 0
    const available = viewport.width - PAD * 2
    const byWidth = available / size.width
    if (mode === 'width') return clampScale(coarse ? byWidth : Math.min(byWidth, 1.5 * CSS_PER_POINT))
    return clampScale(Math.min(byWidth, (viewport.height - PAD * 2) / size.height))
  }, [sizes, viewport, current])

  // Track the scroller size; keep fit modes applied on resize and rotation.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const measure = () => setViewport(previous => previous.width === scroller.clientWidth && previous.height === scroller.clientHeight
      ? previous : { width: scroller.clientWidth, height: scroller.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!fit || !sizes || !viewport.width) return
    const next = fitScale(fit)
    if (next && Math.abs(next - scale) > 0.001) {
      if (scale) anchor.current = anchorAt(viewport.width / 2, 0) ?? anchor.current
      setScale(next)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fit, sizes, viewport.width, viewport.height])

  /** Finds the page point under a position in the scroller's visible area. */
  function anchorAt(fx: number, fy: number): Anchor | null {
    const scroller = scrollerRef.current
    const current = layoutRef.current
    if (!scroller || !current) return null
    const x = scroller.scrollLeft + fx
    const y = scroller.scrollTop + fy
    let index = current.pages.findIndex(page => y < page.top + page.height + GAP / 2)
    if (index < 0) index = current.pages.length - 1
    const page = current.pages[index]
    return { page: index + 1, rx: (x - page.left) / page.width, ry: (y - page.top) / page.height, fx, fy }
  }

  // Restore the anchored point after a layout change, before paint.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    const inner = innerRef.current
    if (inner && gesture.current === null) inner.style.transform = ''
    const target = anchor.current
    if (!scroller || !layout || !target) return
    anchor.current = null
    const page = layout.pages[target.page - 1]
    if (!page) return
    scroller.scrollLeft = page.left + target.rx * page.width - target.fx
    scroller.scrollTop = page.top + target.ry * page.height - target.fy
  }, [layout])

  const zoomTo = useCallback((next: number, fx?: number, fy?: number) => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const value = clampScale(next)
    const x = fx ?? scroller.clientWidth / 2
    const y = fy ?? scroller.clientHeight / 2
    anchor.current = anchorAt(x, y)
    setFit(null)
    setScale(value)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useImperativeHandle(ref, () => ({
    goToPage(page, fraction = 0) {
      const scroller = scrollerRef.current
      const current = layoutRef.current
      if (!scroller || !current) return
      const box = current.pages[Math.min(numPages, Math.max(1, page)) - 1]
      scroller.scrollTop = box.top + fraction * box.height - (fraction ? scroller.clientHeight / 3 : PAD)
    },
    zoomBy(factor, client) {
      const scroller = scrollerRef.current
      if (!scroller) return
      const bounds = scroller.getBoundingClientRect()
      zoomTo(scale * factor, client ? client.x - bounds.left : undefined, client ? client.y - bounds.top : undefined)
    },
    setZoom(mode) {
      if (typeof mode === 'number') { zoomTo(mode * CSS_PER_POINT); return }
      anchor.current = anchorAt((scrollerRef.current?.clientWidth ?? 0) / 2, 0)
      setFit(mode)
      const next = fitScale(mode)
      if (next) setScale(next)
    },
    reveal(page, x, y) {
      const scroller = scrollerRef.current
      const current = layoutRef.current
      if (!scroller || !current) return
      const box = current.pages[page - 1]
      const left = box.left + x * box.width
      const top = box.top + y * box.height
      if (top < scroller.scrollTop + 40 || top > scroller.scrollTop + scroller.clientHeight - 60) scroller.scrollTop = top - scroller.clientHeight / 3
      if (left < scroller.scrollLeft || left > scroller.scrollLeft + scroller.clientWidth - 20) scroller.scrollLeft = left - scroller.clientWidth / 2
    },
    pageCanvas: key => slots.current.get(listRef.current.findIndex(sheet => sheet.key === key) + 1)?.canvas,
    scroller: () => scrollerRef.current,
  }), [numPages, scale, zoomTo, fitScale])

  // Report state to the toolbar.
  useEffect(() => {
    if (scale) callbacks.current.onState?.({ page: current, numPages, scale, percent: Math.round(scale / CSS_PER_POINT * 100), fit })
  }, [current, numPages, scale, fit])

  /* ---------- Rendering ---------- */

  /** Index of the first page whose bottom edge is at or below y (binary search). */
  function indexAt(pages: Array<{ top: number; height: number }>, y: number) {
    let low = 0
    let high = pages.length - 1
    while (low < high) {
      const middle = (low + high) >> 1
      if (pages[middle].top + pages[middle].height < y) low = middle + 1; else high = middle
    }
    return low
  }

  function visibleRange() {
    const scroller = scrollerRef.current
    const current = layoutRef.current
    if (!scroller || !current) return { first: 1, last: 0, center: 1, from: 1, to: 0 }
    const pages = current.pages
    const height = scroller.clientHeight
    const top = scroller.scrollTop
    const bottom = top + height
    const first = indexAt(pages, top)
    let last = indexAt(pages, bottom)
    if (last > first && pages[last].top >= bottom) last--
    // The page under the upper third of the screen counts as the current page.
    const center = Math.min(last, Math.max(first, indexAt(pages, top + height / 3 - GAP / 2)))
    // Keep a screen's worth of pages mounted above and below, so fast scrolls and pinch-out show page outlines.
    const from = Math.max(0, Math.min(first - 2, indexAt(pages, top - height)))
    const to = Math.min(pages.length - 1, Math.max(last + 2, indexAt(pages, bottom + height)))
    return { first: first + 1, last: last + 1, center: center + 1, from: from + 1, to: to + 1 }
  }

  function targetResolution(number: number) {
    const current = layoutRef.current
    if (!current) return 0
    const box = current.pages[number - 1]
    const ideal = devicePixelRatio || 1
    const limit = Math.min(Math.sqrt(MAX_CANVAS / (box.width * box.height)), MAX_SIDE / Math.max(box.width, box.height))
    return Math.min(ideal, limit)
  }

  function release(number: number) {
    const slot = slots.current.get(number)
    if (!slot) return
    slot.task?.cancel()
    if (slot.canvas) { slot.canvas.width = 0; slot.canvas.height = 0; slot.canvas.remove() }
    if (slot.detail) { slot.detail.width = 0; slot.detail.height = 0; slot.detail.remove() }
    if (slot.text) {
      slot.text.layer.cancel()
      slot.text.div.remove()
      callbacks.current.onTextLayer?.(number, null)
    }
    slot.links?.remove()
    hosts.current.get(number)?.classList.remove('pdf-failed')
    slots.current.delete(number)
    if (slot.source) void proxies.current.get(slot.source)?.then(page => page.cleanup()).catch(() => {})
  }

  async function renderMain(number: number, slot: Slot) {
    const host = hosts.current.get(number)
    const current = layoutRef.current
    const sheet = listRef.current[number - 1]
    if (!host || !current || !sheet) return
    const box = current.pages[number - 1]
    const resolution = targetResolution(number)
    if (!sheet.source) {
      // A blank page: a white surface, scaled by CSS.
      const blank = window.document.createElement('canvas')
      blank.className = 'pdf-canvas'
      blank.width = 1
      blank.height = 1
      const context = blank.getContext('2d')
      if (context) { context.fillStyle = '#ffffff'; context.fillRect(0, 0, 1, 1) }
      if (slot.canvas) { slot.canvas.width = 0; slot.canvas.replaceWith(blank) } else host.prepend(blank)
      slot.canvas = blank
      slot.resolution = resolution * box.width
      slot.sig = sigOf(number)
      return
    }
    const page = await getPage(sheet.source)
    if (slots.current.get(number) !== slot || disposed.current) return
    const signature = sigOf(number)
    const angle = turn(number, page)
    const view = page.getViewport({ scale: 1, rotation: angle })
    const viewport = page.getViewport({ scale: (box.width / view.width) * resolution, rotation: angle })
    const canvas = window.document.createElement('canvas')
    canvas.className = 'pdf-canvas'
    canvas.width = Math.max(1, Math.floor(viewport.width))
    canvas.height = Math.max(1, Math.floor(viewport.height))
    const task = page.render({ canvas, viewport, background: '#ffffff', annotationMode: forms ? AnnotationMode.ENABLE_FORMS : AnnotationMode.ENABLE })
    slot.task = task
    try {
      await task.promise
    } catch (error) {
      canvas.width = 0
      canvas.height = 0
      throw error
    } finally {
      if (slot.task === task) slot.task = undefined
    }
    if (slots.current.get(number) !== slot || disposed.current) { canvas.width = 0; return }
    // Swap only after drawing, so the previous image stays visible while the new one renders.
    if (slot.canvas) { slot.canvas.width = 0; slot.canvas.height = 0; slot.canvas.replaceWith(canvas) } else host.prepend(canvas)
    slot.canvas = canvas
    slot.resolution = resolution * box.width
    slot.sig = signature
  }

  async function renderDetail(number: number, slot: Slot) {
    const host = hosts.current.get(number)
    const scroller = scrollerRef.current
    const current = layoutRef.current
    if (!host || !scroller || !current) return
    const box = current.pages[number - 1]
    const ratio = devicePixelRatio || 1
    if (targetResolution(number) >= ratio * 0.98) { dropDetail(slot); return }
    const left = box.left
    const x0 = Math.max(0, scroller.scrollLeft - left)
    const y0 = Math.max(0, scroller.scrollTop - box.top)
    const x1 = Math.min(box.width, scroller.scrollLeft + scroller.clientWidth - left)
    const y1 = Math.min(box.height, scroller.scrollTop + scroller.clientHeight - box.top)
    if (x1 <= x0 || y1 <= y0) return
    const sheet = listRef.current[number - 1]
    if (!sheet?.source) return
    const key = `${box.width}:${sigOf(number)}:${Math.round(x0)}:${Math.round(y0)}:${Math.round(x1)}:${Math.round(y1)}`
    if (slot.detailKey === key) return
    let k = ratio
    const area = (x1 - x0) * (y1 - y0)
    if (area * k * k > MAX_CANVAS) k = Math.sqrt(MAX_CANVAS / area)
    const page = await getPage(sheet.source)
    if (slots.current.get(number) !== slot || disposed.current) return
    const angle = turn(number, page)
    const view = page.getViewport({ scale: 1, rotation: angle })
    const pageScale = (box.width / view.width) * k
    const viewport = page.getViewport({ scale: pageScale, rotation: angle, offsetX: -x0 * k, offsetY: -y0 * k })
    const canvas = window.document.createElement('canvas')
    canvas.className = 'pdf-detail'
    canvas.width = Math.max(1, Math.ceil((x1 - x0) * k))
    canvas.height = Math.max(1, Math.ceil((y1 - y0) * k))
    const task = page.render({ canvas, viewport, background: '#ffffff', annotationMode: forms ? AnnotationMode.ENABLE_FORMS : AnnotationMode.ENABLE })
    slot.task = task
    try { await task.promise } catch (error) { canvas.width = 0; throw error } finally { if (slot.task === task) slot.task = undefined }
    const now = layoutRef.current?.pages[number - 1]
    if (slots.current.get(number) !== slot || disposed.current || !now || now.width !== box.width || now.height !== box.height) { canvas.width = 0; return }
    Object.assign(canvas.style, { left: `${x0 / box.width * 100}%`, top: `${y0 / box.height * 100}%`, width: `${(x1 - x0) / box.width * 100}%`, height: `${(y1 - y0) / box.height * 100}%` })
    dropDetail(slot)
    host.append(canvas)
    slot.detail = canvas
    slot.detailKey = key
  }

  function dropDetail(slot: Slot) {
    if (slot.detail) { slot.detail.width = 0; slot.detail.height = 0; slot.detail.remove() }
    slot.detail = undefined
    slot.detailKey = undefined
  }

  async function addTextLayer(number: number, slot: Slot) {
    const host = hosts.current.get(number)?.parentElement
    if (!host || slot.text || !slot.source) return
    const page = await getPage(slot.source)
    if (slots.current.get(number) !== slot || disposed.current) return
    const div = window.document.createElement('div')
    div.className = 'textLayer'
    const layer = new TextLayer({
      textContentSource: page.streamTextContent({ includeMarkedContent: true, disableNormalization: true }),
      container: div, viewport: page.getViewport({ scale: 1, rotation: turn(number, page) }),
    })
    slot.text = { layer, div }
    host.append(div)
    try {
      await layer.render()
      if (slots.current.get(number) === slot) callbacks.current.onTextLayer?.(number, layer)
    } catch { /* cancelled */ }
  }

  async function addLinks(number: number, slot: Slot) {
    const host = hosts.current.get(number)?.parentElement
    if (!host || slot.links || !slot.source) return
    const div = window.document.createElement('div')
    div.className = 'pdf-links'
    slot.links = div
    const page = await getPage(slot.source)
    const view = page.getViewport({ scale: 1, rotation: turn(number, page) })
    const annotations = await page.getAnnotations({ intent: 'display' })
    for (const annotation of annotations) {
      if (annotation.subtype !== 'Link' || !Array.isArray(annotation.rect)) continue
      const [ax, ay, bx, by] = annotation.rect as number[]
      const [x1, y1] = view.convertToViewportPoint(ax, ay)
      const [x2, y2] = view.convertToViewportPoint(bx, by)
      const link = window.document.createElement('a')
      Object.assign(link.style, {
        left: `${Math.min(x1, x2) / view.width * 100}%`, top: `${Math.min(y1, y2) / view.height * 100}%`,
        width: `${Math.abs(x2 - x1) / view.width * 100}%`, height: `${Math.abs(y2 - y1) / view.height * 100}%`,
      })
      if (typeof annotation.url === 'string' && /^(https?:|mailto:|tel:)/i.test(annotation.url)) {
        link.href = annotation.url
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
        link.title = annotation.url
      } else if (annotation.dest) {
        link.href = '#'
        link.title = 'Go to linked page'
        link.addEventListener('click', event => {
          event.preventDefault()
          void (async () => {
            const dest = typeof annotation.dest === 'string' ? await document.getDestination(annotation.dest) : annotation.dest
            const target = Array.isArray(dest) ? dest[0] : null
            const index = typeof target === 'number' ? target : target && typeof target === 'object' ? await document.getPageIndex(target) : -1
            const shown = listRef.current.findIndex(sheet => sheet.source === index + 1)
            if (shown >= 0) jumpTo(shown + 1)
          })().catch(() => {})
        })
      } else continue
      div.append(link)
    }
    if (slots.current.get(number) === slot && !disposed.current) host.append(div)
  }

  function jumpTo(page: number) {
    const scroller = scrollerRef.current
    const current = layoutRef.current
    if (scroller && current?.pages[page - 1]) scroller.scrollTop = current.pages[page - 1].top - PAD
  }

  const pump = useCallback(async () => {
    if (gesture.current || disposed.current || !layoutRef.current) return
    const { first, last, center, from, to } = visibleRange()
    if (last < first) return
    setCurrent(center)
    setMounted(previous => previous.from === from && previous.to === to ? previous : { from, to })
    // Release pages far from view to bound memory.
    for (const number of [...slots.current.keys()]) if (number < first - 2 || number > last + 2) release(number)
    if (busy.current) { pendingPump.current = true; return }
    pendingPump.current = false
    const order: number[] = []
    for (let n = first; n <= last; n++) order.push(n)
    order.sort((a, b) => Math.abs(a - center) - Math.abs(b - center))
    for (const n of [last + 1, first - 1, last + 2]) if (n >= 1 && n <= numPages) order.push(n)
    for (const number of order) {
      // Not in the DOM yet: the mounted-range effect pumps again after React adds it.
      if (!hosts.current.has(number)) continue
      let slot = slots.current.get(number)
      // A page that was unmounted and mounted again lost its canvas and layers.
      if (slot && slot.canvas && !slot.canvas.isConnected) { release(number); slot = undefined }
      // The sheet shown at this position changed (pages reordered, rotated or replaced).
      const sig = sigOf(number)
      if (slot && slot.sig !== sig) { release(number); slot = undefined }
      if (!slot) { slot = { resolution: 0, sig: '', source: listRef.current[number - 1]?.source ?? null }; slots.current.set(number, slot) }
      if (slot.failed) continue
      const wanted = targetResolution(number) * layoutRef.current.pages[number - 1].width
      if (!slot.canvas || Math.abs(slot.resolution - wanted) > 1) {
        const token = {}
        busy.current = token
        let failed = false
        try { await renderMain(number, slot) } catch (error) {
          // Cancellation during a gesture, resize or scroll is expected and must be retried.
          failed = !(error instanceof Error && error.name === 'RenderingCancelledException')
        }
        if (busy.current !== token) return
        busy.current = null
        // A failed page keeps its placeholder; continue with the others.
        if (failed && slots.current.get(number) === slot) {
          slot.failed = true
          slot.sig = sig
          if (!slot.canvas) hosts.current.get(number)?.classList.add('pdf-failed')
        }
        pumpRef.current()
        return
      }
      if (textLayer && !slot.text && number >= first && number <= last) void addTextLayer(number, slot).catch(() => {})
      if (links && !slot.links && number >= first && number <= last) void addLinks(number, slot).catch(() => {})
    }
    // Everything visible is drawn at the base resolution; add sharper tiles once scrolling settles.
    window.clearTimeout(settleTimer.current)
    settleTimer.current = window.setTimeout(async () => {
      if (busy.current || gesture.current) return
      const token = {}
      busy.current = token
      try {
        const range = visibleRange()
        for (let n = range.first; n <= range.last && busy.current === token; n++) {
          const slot = slots.current.get(n)
          if (slot && !slot.failed) await renderDetail(n, slot)
        }
      } catch { /* superseded */ }
      if (busy.current === token) {
        busy.current = null
        if (pendingPump.current) pumpRef.current()
      }
    }, 180)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [numPages, rotation, textLayer, links])
  pumpRef.current = () => { void pump() }

  // On a layout change, redraw only pages whose size changed. Pages that only moved keep their drawing.
  const previousLayout = useRef<typeof layout>(undefined)
  useEffect(() => {
    if (!layout) return
    const before = previousLayout.current
    previousLayout.current = layout
    let cancelled = !before
    for (const [number, slot] of slots.current) {
      const a = before?.pages[number - 1]
      const b = layout.pages[number - 1]
      if (a && b && a.width === b.width && a.height === b.height) continue
      if (slot.task) { slot.task.cancel(); cancelled = true }
      dropDetail(slot)
    }
    if (cancelled) busy.current = null
    pumpRef.current()
  }, [layout])
  // Newly mounted pages need drawing.
  useEffect(() => { pumpRef.current() }, [mounted])

  // Rotation invalidates text and link layers.
  useEffect(() => () => {
    for (const number of [...slots.current.keys()]) release(number)
  }, [rotation, document])

  useEffect(() => () => {
    disposed.current = true
    window.clearTimeout(settleTimer.current)
    for (const number of [...slots.current.keys()]) release(number)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* ---------- Gestures ---------- */

  useEffect(() => {
    const scroller = scrollerRef.current
    const inner = innerRef.current
    if (!scroller || !inner) return
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => { frame = 0; pumpRef.current() })
    }
    let pinch: { distance: number; x: number; y: number; scale: number } | null = null
    let wheelTimer = 0
    let lastTap = { time: 0, x: 0, y: 0 }
    let tapTimer = 0
    let touchStart: { time: number; x: number; y: number; moved: boolean } | null = null

    function begin(clientX: number, clientY: number) {
      const bounds = scroller!.getBoundingClientRect()
      const fx = clientX - bounds.left
      const fy = clientY - bounds.top
      gesture.current = { scale: 1, originX: scroller!.scrollLeft + fx, originY: scroller!.scrollTop + fy, dx: 0, dy: 0, startX: fx, startY: fy }
      inner!.style.transformOrigin = `${gesture.current.originX}px ${gesture.current.originY}px`
      for (const slot of slots.current.values()) slot.task?.cancel()
    }
    function apply() {
      const g = gesture.current
      if (g) inner!.style.transform = `translate(${g.dx}px, ${g.dy}px) scale(${g.scale})`
    }
    function finish() {
      const g = gesture.current
      if (!g) return
      const base = currentScale.current
      const next = clampScale(base * g.scale)
      const start = anchorAt(g.startX, g.startY)
      gesture.current = null
      busy.current = null
      if (start && Math.abs(next - base) > 0.0005) {
        anchor.current = { ...start, fx: g.startX + g.dx, fy: g.startY + g.dy }
        setFit(null)
        setScale(next)
      } else {
        inner!.style.transform = ''
        scroller!.scrollLeft -= g.dx
        scroller!.scrollTop -= g.dy
        pumpRef.current()
      }
    }

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length === 2) {
        const [a, b] = [event.touches[0], event.touches[1]]
        pinch = { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, scale: currentScale.current }
        begin(pinch.x, pinch.y)
        touchStart = null
        window.clearTimeout(tapTimer)
      } else if (event.touches.length === 1) {
        touchStart = { time: event.timeStamp, x: event.touches[0].clientX, y: event.touches[0].clientY, moved: false }
      } else touchStart = null
    }
    const onTouchMove = (event: TouchEvent) => {
      if (touchStart && event.touches.length === 1 && Math.hypot(event.touches[0].clientX - touchStart.x, event.touches[0].clientY - touchStart.y) > 10) touchStart.moved = true
      if (!pinch || event.touches.length < 2 || !gesture.current) return
      event.preventDefault()
      const [a, b] = [event.touches[0], event.touches[1]]
      const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
      const ratio = clampScale(pinch.scale * distance / pinch.distance) / pinch.scale
      gesture.current.scale = ratio
      gesture.current.dx = (a.clientX + b.clientX) / 2 - pinch.x
      gesture.current.dy = (a.clientY + b.clientY) / 2 - pinch.y
      apply()
    }
    const onTouchEnd = (event: TouchEvent) => {
      if (pinch && event.touches.length < 2) { pinch = null; finish(); touchStart = null; return }
      if (!touchStart || touchStart.moved || event.touches.length || event.timeStamp - touchStart.time > 300) { touchStart = null; return }
      const { x, y } = touchStart
      touchStart = null
      const target = event.target as Element | null
      if (target?.closest('a, button, input, textarea, [contenteditable="true"], .pdf-no-tap')) return
      if (doubleTapZoom && event.timeStamp - lastTap.time < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 40) {
        window.clearTimeout(tapTimer)
        lastTap = { time: 0, x: 0, y: 0 }
        event.preventDefault()
        const width = fitScaleRef.current('width')
        const bounds = scroller.getBoundingClientRect()
        zoomTo(currentScale.current < width * 1.6 ? width * 2.5 : width, x - bounds.left, y - bounds.top)
        return
      }
      lastTap = { time: event.timeStamp, x, y }
      window.clearTimeout(tapTimer)
      tapTimer = window.setTimeout(() => callbacks.current.onTap?.(), doubleTapZoom ? 330 : 0)
    }
    const onTouchCancel = () => {
      pinch = null
      touchStart = null
      lastTap = { time: 0, x: 0, y: 0 }
      window.clearTimeout(tapTimer)
      finish()
    }
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      if (!gesture.current) begin(event.clientX, event.clientY)
      const g = gesture.current!
      const base = currentScale.current
      g.scale = clampScale(base * g.scale * Math.exp(-event.deltaY * (event.deltaMode ? 0.05 : 0.0025))) / base
      apply()
      window.clearTimeout(wheelTimer)
      wheelTimer = window.setTimeout(finish, 160)
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    scroller.addEventListener('touchstart', onTouchStart, { passive: true })
    scroller.addEventListener('touchmove', onTouchMove, { passive: false })
    scroller.addEventListener('touchend', onTouchEnd, { passive: false })
    scroller.addEventListener('touchcancel', onTouchCancel, { passive: true })
    scroller.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(wheelTimer)
      window.clearTimeout(tapTimer)
      scroller.removeEventListener('scroll', onScroll)
      scroller.removeEventListener('touchstart', onTouchStart)
      scroller.removeEventListener('touchmove', onTouchMove)
      scroller.removeEventListener('touchend', onTouchEnd)
      scroller.removeEventListener('touchcancel', onTouchCancel)
      scroller.removeEventListener('wheel', onWheel)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doubleTapZoom, zoomTo])
  const currentScale = useRef(scale)
  currentScale.current = scale
  const fitScaleRef = useRef(fitScale)
  fitScaleRef.current = fitScale

  return <div ref={scrollerRef} className={`pdf-scroller ${invert ? 'pdf-invert' : ''} ${className}`} tabIndex={0}
    aria-label={`Document, ${numPages} ${numPages === 1 ? 'page' : 'pages'}`}>
    <div ref={innerRef} className="pdf-inner" style={layout ? {
      width: layout.width, height: layout.height, '--total-scale-factor': scale, '--scale-round-x': '1px', '--scale-round-y': '1px',
    } as React.CSSProperties : undefined}>
      {layout && sizes?.slice(mounted.from - 1, Math.min(mounted.to, numPages)).map((size, offset) => {
        const index = mounted.from - 1 + offset
        const box = layout.pages[index]
        return <div key={index + 1} className="pdf-page" role="group" aria-label={`Preview of page ${index + 1}`} data-page={index + 1}
          style={{ top: box.top, left: box.left, width: box.width, height: box.height }}>
          <div className="pdf-canvas-host" ref={element => { if (element) hosts.current.set(index + 1, element); else hosts.current.delete(index + 1) }} />
          {overlay?.(list[index].key, { width: size.width, height: size.height, scale })}
        </div>
      })}
    </div>
    {!layout && <p className="pdf-loading" role="status">Opening pages…</p>}
  </div>
}

export { CSS_PER_POINT }
