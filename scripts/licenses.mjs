import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

export async function collectLicenses() {
  const { packages } = JSON.parse(await readFile('package-lock.json', 'utf8'))
  const permitted = new Set(['Apache-2.0', 'MIT', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'Zlib', '(MIT AND Zlib)'])
  const project = await readFile('LICENSE', 'utf8')
  const sections = ['PDF Probe\n' + project, await readFile('THIRD_PARTY_NOTICES.md', 'utf8')]
  const components = new Map()
  for (const [directory, locked] of Object.entries(packages)) {
    if (!directory || locked.dev) continue
    let manifest
    try { manifest = JSON.parse(await readFile(directory + '/package.json', 'utf8')) }
    catch (error) { if (locked.optional && error.code === 'ENOENT') continue; throw error }
    const { name, license, version } = manifest
    if (!permitted.has(license)) throw new Error(`Review licence for ${name} (${license}).`)
    const purl = `pkg:npm/${name.startsWith('@') ? '%40' + name.slice(1) : name}@${version}`
    if (components.has(purl)) continue
    components.set(purl, {
      type: 'library', name, version, purl,
      licenses: [license === '(MIT AND Zlib)' ? { expression: 'MIT AND Zlib' } : { license: { id: license } }],
    })
    const notices = (await readdir(directory)).filter(file => /^(licen[cs]e|notice|copying)([._-].*)?$/i.test(file))
    for (const file of notices) sections.push(`${name}@${version} (${license}) · ${file}\n` + await readFile(directory + '/' + file, 'utf8'))
    if (!notices.length) sections.push(`${name}@${version} (${license}) · See the linked upstream source and distribution.`)
  }
  for (const folder of ['standard_fonts', 'cmaps']) {
    const directory = 'node_modules/pdfjs-dist/' + folder
    for (const file of (await readdir(directory)).filter(file => /license|notice/i.test(file))) {
      sections.push(`PDF.js ${folder}/${file}\n` + await readFile(directory + '/' + file, 'utf8'))
    }
  }
  for (const file of await readdir('public/fonts/licenses')) {
    sections.push(`Bundled font: ${file}\n` + await readFile('public/fonts/licenses/' + file, 'utf8'))
  }
  await mkdir('.test-output', { recursive: true })
  await writeFile('.test-output/sbom.cdx.json', JSON.stringify({
    bomFormat: 'CycloneDX', specVersion: '1.6', version: 1,
    metadata: { component: { type: 'application', name: packages[''].name, version: packages[''].version } },
    components: Array.from(components.values()),
  }, null, 2))
  return sections.join('\n\n' + '='.repeat(60) + '\n\n')
}

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === process.argv[1].toLowerCase()) {
  await writeFile('.test-output/licenses.txt', await collectLicenses())
}
