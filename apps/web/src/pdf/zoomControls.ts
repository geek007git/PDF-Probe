import { useEffect } from 'react'
import type { RefObject } from 'react'
import type { PdfPagesHandle } from './PdfPages'

/**
 * While a document is open, Ctrl/⌘ + wheel, Ctrl/⌘ + plus/minus/0, trackpad pinch and the desktop app's zoom
 * commands zoom the PDF pages. The interface itself never scales, wherever the pointer or focus is.
 */
export function useZoomControls(active: boolean, pages: RefObject<PdfPagesHandle | null>) {
  useEffect(() => {
    if (!active) return
    const zoom = (direction: 1 | -1 | 0) => {
      const handle = pages.current
      if (!handle) return
      if (direction === 0) handle.setZoom('width')
      else handle.zoomBy(direction > 0 ? 1.25 : 0.8)
    }
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      const { key, code } = event
      let direction: 1 | -1 | 0
      if (key === '+' || key === '=' || code === 'Equal' || code === 'NumpadAdd') direction = 1
      else if (key === '-' || key === '_' || code === 'Minus' || code === 'NumpadSubtract') direction = -1
      else if (key === '0' || code === 'Digit0' || code === 'Numpad0') direction = 0
      else return
      event.preventDefault()
      event.stopPropagation()
      zoom(direction)
    }
    let last = 0
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      // Always stop the browser from zooming the interface.
      event.preventDefault()
      // Over the pages, the page view zooms smoothly around the pointer by itself.
      const scroller = pages.current?.scroller()
      if (scroller && event.target instanceof Node && scroller.contains(event.target)) return
      const now = performance.now()
      if (now - last < 120 || !event.deltaY) return
      last = now
      zoom(event.deltaY < 0 ? 1 : -1)
    }
    // Sent by the desktop app's View menu and zoom shortcuts.
    const onAppZoom = (event: Event) => {
      event.preventDefault()
      const detail = (event as CustomEvent<string>).detail
      zoom(detail === 'in' ? 1 : detail === 'out' ? -1 : 0)
    }
    // Safari trackpad pinch.
    const onGesture = (event: Event) => event.preventDefault()
    window.addEventListener('keydown', onKey, { capture: true })
    window.addEventListener('wheel', onWheel, { capture: true, passive: false })
    window.addEventListener('pdfprobe:zoom', onAppZoom)
    document.addEventListener('gesturestart', onGesture)
    document.addEventListener('gesturechange', onGesture)
    return () => {
      window.removeEventListener('keydown', onKey, { capture: true })
      window.removeEventListener('wheel', onWheel, { capture: true })
      window.removeEventListener('pdfprobe:zoom', onAppZoom)
      document.removeEventListener('gesturestart', onGesture)
      document.removeEventListener('gesturechange', onGesture)
    }
  }, [active, pages])
}
