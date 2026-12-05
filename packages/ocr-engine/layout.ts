import type { Block, Bbox } from 'tesseract.js'

export type LayoutWord = { text: string; confidence: number; bbox: Bbox }
export type LayoutLine = { text: string; bbox: Bbox; words: LayoutWord[] }

export function layoutLines(blocks: Block[] | null): LayoutLine[] {
  return (blocks ?? []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines.map(line => ({
    text: line.text, bbox: line.bbox,
    words: line.words.map(word => ({ text: word.text, confidence: word.confidence, bbox: word.bbox })),
  }))))
}

// A wide horizontal gap separates candidate cells. Adjacent lines need matching
// cell starts before they are reported as a table, to avoid labelling prose.
export function candidateTables(lines: LayoutLine[]): string[][][] {
  const tables: string[][][] = []
  let pending: { cells: string[]; starts: number[]; bottom: number; height: number } | undefined
  let active: string[][] | undefined
  for (const line of [...lines].sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0)) {
    const height = Math.max(1, line.bbox.y1 - line.bbox.y0)
    const cells: string[] = []
    const starts: number[] = []
    let edge = -Infinity
    for (const word of line.words) {
      if (!cells.length || word.bbox.x0 - edge > height * 1.5) {
        cells.push(word.text); starts.push(word.bbox.x0)
      } else cells[cells.length - 1] += ' ' + word.text
      edge = word.bbox.x1
    }
    const aligned = cells.length >= 2 && pending && pending.cells.length === cells.length &&
      line.bbox.y0 - pending.bottom < height * 3 &&
      starts.every((start, i) => Math.abs(start - pending!.starts[i]) < Math.max(height, pending!.height) * 1.5)
    if (aligned) {
      if (!active) { active = [pending!.cells]; tables.push(active) }
      active.push(cells)
    } else active = undefined
    pending = cells.length >= 2 ? { cells, starts, bottom: line.bbox.y1, height } : undefined
  }
  return tables
}

export function tableTsv(table: string[][]) {
  // Prefix spreadsheet formulas in exported cells so opening extracted content
  // in spreadsheet software cannot execute a scanned formula as a command.
  return table.map(row => row.map(cell => {
    const text = cell.replace(/[\t\r\n]/g, ' ')
    return /^\s*[=+@-]/.test(text) ? "'" + text : text
  }).join('\t')).join('\n') + '\n'
}
