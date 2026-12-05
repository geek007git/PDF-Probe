export type TextSnapshot = { pages: readonly string[]; sha256: string }

const normalize = (text: string) => text.normalize('NFC').replace(/\s+/gu, ' ').trim()

export function compareText(original: TextSnapshot, revised: TextSnapshot, includeText = false) {
  const count = { changed: 0, added: 0, removed: 0, matching: 0, unassessed: 0 }
  const lines: string[] = []
  for (let index = 0; index < Math.max(original.pages.length, revised.pages.length); index++) {
    const prior = original.pages[index]
    const next = revised.pages[index]
    const before = normalize(prior ?? '')
    const after = normalize(next ?? '')
    const page = 'Page ' + (index + 1)
    if (prior === undefined || next === undefined) {
      const added = prior === undefined
      count[added ? 'added' : 'removed']++
      lines.push(`${page}  ${added ? 'Present only in revised PDF' : 'Present only in original PDF'}`)
      if (includeText && (before || after)) lines.push('  Extracted text  ' + JSON.stringify(added ? after : before))
    } else if (!before && !after) {
      count.unassessed++
      lines.push(`${page}  No selectable text in either PDF`)
    } else if (before === after) {
      count.matching++
      lines.push(`${page}  Selectable text matches`)
    } else {
      count.changed++
      lines.push(`${page}  Selectable text differs`)
      if (includeText) lines.push('  Original  ' + JSON.stringify(before), '  Revised   ' + JSON.stringify(after))
    }
  }
  const report = [
    'PDF Probe • PDF text comparison',
    '',
    'Scope  Selectable text compared by page number, preserving case and normalizing whitespace. Scanned pages need OCR. A page inserted in the middle can shift the remaining comparisons.',
    includeText ? 'This report includes extracted text on changed pages.' : 'The report omits document text and filenames.',
    '',
    `Original PDF  ${original.pages.length} pages`,
    `SHA-256  ${original.sha256}`,
    `Revised PDF   ${revised.pages.length} pages`,
    `SHA-256  ${revised.sha256}`,
    '',
    `${count.changed} changed, ${count.added} extra revised, ${count.removed} extra original, ${count.matching} matching, ${count.unassessed} without selectable text`,
    '',
    ...lines,
  ].join('\n') + '\n'
  return { report, count }
}
