import type { PDFDocumentProxy, TextLayer } from 'pdfjs-dist'

export type Match = { page: number; start: [number, number]; end: [number, number]; x: number; y: number }
type PageText = { items: string[]; offsets: number[]; text: string; points: Array<[number, number]> }

const cache = new WeakMap<PDFDocumentProxy, Map<number, Promise<PageText>>>()

function pageText(document: PDFDocumentProxy, number: number) {
  let pages = cache.get(document)
  if (!pages) { pages = new Map(); cache.set(document, pages) }
  let entry = pages.get(number)
  if (!entry) {
    entry = (async () => {
      const page = await document.getPage(number)
      const viewport = page.getViewport({ scale: 1 })
      const content = await page.getTextContent({ disableNormalization: true })
      const items: string[] = []
      const offsets: number[] = []
      const points: Array<[number, number]> = []
      let text = ''
      for (const item of content.items) {
        if (!('str' in item)) continue
        offsets.push(text.length)
        items.push(item.str)
        const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5])
        points.push([x / viewport.width, y / viewport.height])
        text += item.str
        if (item.hasEOL && !/\s$/.test(item.str)) text += ' '
      }
      return { items, offsets, text, points }
    })()
    pages.set(number, entry)
  }
  return entry
}

function locate(page: PageText, offset: number): [number, number] {
  let low = 0
  let high = page.offsets.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (page.offsets[middle] <= offset) low = middle; else high = middle - 1
  }
  return [low, Math.min(offset - page.offsets[low], page.items[low]?.length ?? 0)]
}

export function queryPattern(query: string) {
  const words = query.trim().split(/\s+/).filter(Boolean).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return words.length ? new RegExp(words.join('\\s*'), 'giu') : undefined
}

/** Finds matches page by page. Stops when the signal aborts. */
export async function searchDocument(document: PDFDocumentProxy, query: string, signal: AbortSignal, onProgress: (matches: Match[], scanned: number) => void) {
  const pattern = queryPattern(query)
  const matches: Match[] = []
  if (!pattern) { onProgress(matches, document.numPages); return }
  for (let number = 1; number <= document.numPages; number++) {
    const page = await pageText(document, number)
    if (signal.aborted) return
    for (const found of page.text.matchAll(pattern)) {
      if (!found[0].length) continue
      const start = locate(page, found.index)
      const end = locate(page, found.index + found[0].length)
      const [x, y] = page.points[start[0]] ?? [0, 0]
      matches.push({ page: number, start, end, x, y })
    }
    if (number % 8 === 0 || number === document.numPages) onProgress([...matches], number)
  }
}

/** Wraps matched text in a rendered text layer with <mark> elements. */
export function highlight(layer: TextLayer, matches: Match[], current?: Match) {
  const divs = layer.textDivs
  const strings = layer.textContentItemsStr
  divs.forEach((div, index) => {
    if (div.dataset.marked) { div.textContent = strings[index] ?? div.textContent; delete div.dataset.marked }
  })
  const ranges = new Map<number, Array<{ from: number; to: number; current: boolean }>>()
  for (const match of matches) {
    for (let item = match.start[0]; item <= match.end[0]; item++) {
      const from = item === match.start[0] ? match.start[1] : 0
      const to = item === match.end[0] ? match.end[1] : strings[item]?.length ?? 0
      if (to <= from) continue
      const list = ranges.get(item) ?? []
      list.push({ from, to, current: match === current })
      ranges.set(item, list)
    }
  }
  let currentMark: HTMLElement | undefined
  for (const [item, list] of ranges) {
    const div = divs[item]
    const text = strings[item]
    if (!div || text === undefined) continue
    div.dataset.marked = '1'
    div.textContent = ''
    let cursor = 0
    for (const range of list.sort((a, b) => a.from - b.from)) {
      if (range.from > cursor) div.append(text.slice(cursor, range.from))
      const mark = window.document.createElement('mark')
      mark.className = range.current ? 'pdf-hit pdf-hit-current' : 'pdf-hit'
      mark.textContent = text.slice(Math.max(cursor, range.from), range.to)
      div.append(mark)
      if (range.current && !currentMark) currentMark = mark
      cursor = Math.max(cursor, range.to)
    }
    if (cursor < text.length) div.append(text.slice(cursor))
  }
  return currentMark
}
