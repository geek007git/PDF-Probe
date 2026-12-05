import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { DocxLayout } from 'ooxml-pages/docx'

export default function WordDocumentPreview({ file }: { file: File }) {
  const [documentLayout, setDocumentLayout] = useState<DocxLayout>()
  const [index, setIndex] = useState(0)
  const [actualSize, setActualSize] = useState(false)
  const [viewportWidth, setViewportWidth] = useState(0)
  const [rendering, setRendering] = useState(true)
  const [error, setError] = useState('')
  const viewport = useRef<HTMLDivElement>(null)
  const pageHost = useRef<HTMLDivElement>(null)
  const page = documentLayout?.pages[index]
  const scale = page && viewportWidth && !actualSize ? Math.min(1, viewportWidth / page.width) : 1

  useEffect(() => {
    let disposed = false
    let activeLayout: DocxLayout | undefined
    async function open() {
      let engine
      try {
        [engine] = await Promise.all([import('ooxml-pages/docx'), import('ooxml-pages/docx.css')])
      } catch {
        if (!disposed) setError('The page renderer could not load. Try opening the preview while online.')
        return
      }
      if (disposed) return
      const result = await engine.layoutDocx(file)
      if (disposed) {
        result.close()
        return
      }
      activeLayout = result
      if (result.pages.length) setDocumentLayout(result)
      else setError('The Word document has no pages to preview.')
    }
    void open().catch(() => {
      if (!disposed) setError('This Word document could not be laid out in the browser.')
    })
    return () => {
      disposed = true
      activeLayout?.close()
    }
  }, [file])

  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const observer = new ResizeObserver(() => setViewportWidth(element.clientWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const host = pageHost.current
    if (!documentLayout || !host) return
    let disposed = false
    const sheet = document.createElement('div')
    host.replaceChildren()
    viewport.current?.scrollTo(0, 0)
    setError('')
    setRendering(true)
    void documentLayout.renderPage(index, sheet).then(() => {
      if (disposed) return
      for (const anchor of sheet.querySelectorAll('a')) {
        anchor.removeAttribute('href')
        anchor.removeAttribute('xlink:href')
      }
      host.replaceChildren(sheet)
      setRendering(false)
    }, () => {
      if (disposed) return
      setError('This page could not be drawn.')
      setRendering(false)
    })
    return () => { disposed = true }
  }, [documentLayout, index])

  return <section className="word-doc-preview" aria-label="Word page preview">
    {documentLayout && <div className="word-actions">
      <button type="button" className="icon-button" aria-label="Previous Word page"
        disabled={index === 0} onClick={() => setIndex(index - 1)}><ChevronLeft size={17} /></button>
      <span aria-live="polite">Page {index + 1} of {documentLayout.pages.length}</span>
      <button type="button" className="icon-button" aria-label="Next Word page"
        disabled={index + 1 === documentLayout.pages.length} onClick={() => setIndex(index + 1)}><ChevronRight size={17} /></button>
      <button type="button" className="button outline" onClick={() => setActualSize(!actualSize)}>
        {actualSize ? 'Fit width' : 'Actual size'}
      </button>
    </div>}
    {error ? <p className="error" role="alert">{error}</p> : rendering && <p role="status">
      {documentLayout ? 'Drawing Word page…' : 'Laying out Word pages…'}
    </p>}
    <div className="word-doc-viewport" ref={viewport} tabIndex={page && !rendering ? 0 : undefined} aria-label="Word page content">
      <div className="word-doc-page" ref={pageHost} style={{ zoom: scale }} />
    </div>
    <p className="hint">Fonts on this device can affect line breaks and page count.</p>
  </section>
}
