const blocks = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'BLOCKQUOTE', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH'])
const inline = new Set(['BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SUB', 'SUP'])
const ignored = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'HEAD'])

/** Rebuild an inert fragment with text and a fixed set of markup, without importing attributes. */
export function cleanContent(source: string) {
  const input = document.createElement('template')
  input.innerHTML = source
  const output = document.createElement('div')
  const stack = Array.from(input.content.childNodes).reverse().map(node => ({ node, parent: output as HTMLElement, depth: 0 }))
  while (stack.length) {
    const { node, parent, depth } = stack.pop()!
    if (node.nodeType === Node.TEXT_NODE) {
      parent.append(document.createTextNode(node.textContent ?? ''))
    } else if (node instanceof Element && !ignored.has(node.tagName) && node.namespaceURI === 'http://www.w3.org/1999/xhtml') {
      let next = parent
      if (depth < 60 && (blocks.has(node.tagName) || inline.has(node.tagName))) {
        next = document.createElement(node.tagName.toLowerCase())
        parent.append(next)
      }
      const nextDepth = next === parent ? depth : depth + 1
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push({ node: node.childNodes[i], parent: next, depth: nextDepth })
    }
  }
  return output
}

export function textContent(source: string) {
  const output = document.createElement('div')
  for (const line of source.split(/\r\n|\n|\r/)) {
    const paragraph = document.createElement('p')
    paragraph.textContent = line
    if (!line) paragraph.append(document.createElement('br'))
    output.append(paragraph)
  }
  return output
}

export function plainText(root: HTMLElement): string {
  const visit = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
    if (!(node instanceof Element)) return ''
    if (node.tagName === 'BR') return '\n'
    const children = Array.from(node.childNodes).map(visit)
    const content = children.join(node.tagName === 'TR' ? '\t' : '')
    return !blocks.has(node.tagName) || ['TD', 'TH', 'TABLE', 'TBODY', 'UL', 'OL'].includes(node.tagName) ? content : content.replace(/\n$/, '') + '\n'
  }
  return Array.from(root.childNodes).map(visit).join('').replace(/\n$/, '')
}
