type TextFragment = {
  str: string
  hasEOL?: boolean
  width: number
  height: number
  transform: number[]
  dir?: string
}

// Keep the parser's reading order (including RTL); infer missing separators
// from baselines and glyph gaps instead of inserting spaces inside words.
export function decodedPageText(items: readonly (TextFragment | { type: string })[]) {
  let text = ''
  let previous: TextFragment | undefined
  for (const item of items) {
    if (!('str' in item)) continue
    if (previous && !/\s$/.test(text) && !/^\s/.test(item.str)) {
      const [a, b, , , x, y] = previous.transform
      const length = Math.hypot(a, b) || 1
      const dx = item.transform[4] - x
      const dy = item.transform[5] - y
      const baseline = Math.abs((-b * dx + a * dy) / length)
      const advance = (a * dx + b * dy) / length
      const size = Math.max(previous.height, item.height, 1)
      if (baseline > size * 0.5) text += '\n'
      else {
        const gap = previous.dir === 'rtl' ? -advance - item.width : advance - previous.width
        if (gap > size * 0.12) text += ' '
      }
    }
    text += item.str
    if (item.hasEOL && !text.endsWith('\n')) text += '\n'
    previous = item
  }
  return text.trim()
}
