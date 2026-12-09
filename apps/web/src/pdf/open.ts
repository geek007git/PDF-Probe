import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { pdfAssets } from '../../../../packages/pdf-engine/assets'

GlobalWorkerOptions.workerSrc = workerUrl

export type OpenedPdf = { document: PDFDocumentProxy; close: () => void }

/** Opens a PDF for on-screen display. Call close() to release the worker-side document. */
export async function openPdf(file: Blob, password?: string, editing = false): Promise<OpenedPdf> {
  const data = await file.arrayBuffer()
  const task = getDocument({
    data, password, enableXfa: false, useWasm: false, fontExtraProperties: editing,
    ...(editing ? { useSystemFonts: false } : {}),
    standardFontDataUrl: pdfAssets + 'standard_fonts/', cMapUrl: pdfAssets + 'cmaps/', cMapPacked: true,
    // Rendering limits are handled by the page engine; this only bounds image decoding.
    canvasMaxAreaInBytes: 128_000_000,
  })
  try {
    const document = await task.promise
    return { document, close: () => { void task.destroy().catch(() => {}) } }
  } catch (error) {
    void task.destroy().catch(() => {})
    throw error
  }
}

export function pdfErrorMessage(cause: unknown) {
  if (cause instanceof Error && cause.name === 'PasswordException') {
    return (cause as Error & { code?: number }).code === 2 ? 'That password is incorrect.' : 'This PDF is password protected.'
  }
  return 'The PDF could not be opened. It may be damaged or not a PDF.'
}
