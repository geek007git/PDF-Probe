import { mkdir, writeFile, readFile } from 'node:fs/promises'

const root = 'public/fonts'
await mkdir(root, { recursive: true })
const bundled = new Set(['roboto', 'open-sans', 'lato', 'montserrat', 'inter', 'source-sans-3', 'source-serif-4',
  'noto-sans', 'noto-serif', 'noto-sans-devanagari', 'noto-sans-tamil', 'noto-sans-telugu', 'noto-sans-bengali',
  'noto-naskh-arabic', 'carlito', 'caladea', 'arimo', 'tinos', 'cousine', 'liberation-sans', 'liberation-serif', 'liberation-mono'])
async function get(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, { headers: { 'User-Agent': 'PDF-Probe-Font-Catalogue/1.0' }, signal: AbortSignal.timeout(45000) })
      if (!response.ok) throw new Error(`${response.status}: ${url}`)
      return response
    } catch (error) { if (attempt === 2) throw error }
  }
}
let catalogue
if (process.argv.includes('--download-all')) {
  catalogue = JSON.parse(await readFile(root + '/catalog.json', 'utf8'))
} else {
  const fonts = (await (await get('https://api.fontsource.org/v1/fonts')).json())
    .filter(font => font.type === 'google' && ['OFL-1.1', 'Apache-2.0', 'UFL-1.0'].includes(font.license))
  const families = []
  const rejected = []
  async function batch(group) {
    const query = group.map(font => `${font.family}:${font.weights.flatMap(weight => font.styles.map(style => `${weight}${style === 'italic' ? 'italic' : ''}`)).join(',')}`).join('|')
    try {
      const css = await (await get('https://fonts.googleapis.com/css?family=' + encodeURIComponent(query) + '&subset=all')).text()
      for (const font of group) {
        const variants = []
        for (const rule of css.matchAll(/@font-face\s*\{([^}]+)\}/g)) {
          const body = rule[1]
          if (/font-family:\s*['"]([^'"]+)/.exec(body)?.[1] !== font.family) continue
          const url = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.ttf)\)/.exec(body)?.[1]
          const weight = Number(/font-weight:\s*(\d+)/.exec(body)?.[1])
          if (url && weight) variants.push({ weight, italic: /font-style:\s*italic/.test(body), url })
        }
        if (variants.length) families.push({ id: font.id, family: font.family, category: font.category, license: font.license, variants })
        else rejected.push(font.family)
      }
    } catch (error) {
      if (group.length > 1) for (const font of group) await batch([font])
      else { rejected.push(group[0].family); console.warn('Unavailable:', group[0].family) }
    }
  }
  let index = 0
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (index < fonts.length) {
      const start = index; index += 8
      await batch(fonts.slice(start, start + 8))
      if (start % 160 === 0) console.log(`Indexed ${Math.min(index, fonts.length)}/${fonts.length} families`)
    }
  }))
  catalogue = { version: 1, generated: new Date().toISOString(), source: 'Google Fonts / Fontsource',
    families: families.sort((a, b) => a.family.localeCompare(b.family)), unavailable: rejected }
}
const all = process.argv.includes('--download-all')
const downloads = catalogue.families.flatMap(family => (all || bundled.has(family.id))
  ? family.variants.filter(variant => all || [400, 700].includes(variant.weight)).map(variant => ({ family, variant })) : [])
let index = 0, totalBytes = 0
await Promise.all(Array.from({ length: 6 }, async () => {
  while (index < downloads.length) {
    const { family, variant } = downloads[index++]
    const path = `${family.id}-${variant.weight}${variant.italic ? 'i' : ''}.ttf`
    let bytes
    try { if (process.argv.includes('--refresh')) throw new Error('refresh'); bytes = await readFile(root + '/' + path) }
    catch { bytes = new Uint8Array(await (await get(variant.url)).arrayBuffer()); await writeFile(root + '/' + path, bytes) }
    totalBytes += bytes.length
    variant.local = '/fonts/' + path
  }
}))
await mkdir(root + '/licenses', { recursive: true })
await writeFile(root + '/catalog.json', JSON.stringify(catalogue))
for (const family of catalogue.families.filter(f => all || bundled.has(f.id))) {
  const folder = family.license === 'Apache-2.0' ? 'apache' : family.license === 'UFL-1.0' ? 'ufl' : 'ofl'
  const file = folder === 'apache' ? 'LICENSE.txt' : folder === 'ufl' ? 'UFL.txt' : 'OFL.txt'
  const url = `https://raw.githubusercontent.com/google/fonts/main/${folder}/${family.id.replaceAll('-', '')}/${file}`
  try { await writeFile(`${root}/licenses/${family.id}.txt`, await (await get(url)).text()) }
  catch {
    const upstream = `https://raw.githubusercontent.com/googlefonts/${family.id.replaceAll('-', '')}/main/${file}`
    await writeFile(`${root}/licenses/${family.id}.txt`, await (await get(upstream)).text())
  }
}
await writeFile(root + '/catalog.json', JSON.stringify(catalogue))
await writeFile(root + '/README.txt', `Font catalogue: ${catalogue.families.length} families, ${catalogue.families.reduce((n, f) => n + f.variants.length, 0)} faces.\nSource: https://github.com/google/fonts\nMetadata: https://api.fontsource.org\nFont files are unmodified. Individual family copyright and licensing: https://github.com/google/fonts/tree/main/ofl and /apache and /ufl.\n`)
console.log(`Saved ${catalogue.families.length} families, ${downloads.length} local faces (${(totalBytes / 1048576).toFixed(1)} MB).`)
