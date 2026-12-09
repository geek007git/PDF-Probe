import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { operationIds, registry } from '../packages/operation-registry/index.ts'
import { collectLicenses } from './licenses.mjs'
import { copyOcrAssets } from './ocr-assets.mjs'

const prefix = 'dist'
const source = await readFile(prefix + '/index.html', 'utf8')
const origin = process.env.PDF_PROBE_ORIGIN ? new URL(process.env.PDF_PROBE_ORIGIN).origin : ''
const routes = operationIds.map(id => ['/' + id, registry[id].name, registry[id].description])
routes.push(['/viewer', 'PDF viewer', 'Open and read a PDF privately in your browser.'])
routes.push(['/writer', 'PDF Probe Writer', 'Write, format and export a document in your browser.'])
routes.push(['/word-fidelity', 'Edit Word text and page layout', 'Edit DOCX text, page size and margins while preserving the other document parts.'])
routes.push(['/install', 'Install PDF Probe', 'Add PDF Probe to your home screen on iPhone, iPad or Android.'])
const escape = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
function page(path, title, description) {
  const name = path === '/' ? 'PDF Probe | Free, private PDF tools' : title + ' | PDF Probe'
  return source
    .replace(/<title>.*?<\/title>/, '<title>' + escape(name) + '</title>')
    .replace(/(<meta (?:name|property)="(?:description|og:description)" content=")[^"]+/, '$1' + escape(description))
    .replace(/(<meta property="og:description" content=")[^"]+/, '$1' + escape(description))
    .replace(/(<meta property="og:title" content=")[^"]+/, '$1' + escape(name))
    .replace('</head>', (origin ? `    <link rel="canonical" href="${escape(origin + path)}" />\n` : '') + '  </head>')
    .replace('<div id="root"></div>', `<div id="root"><header><a href="/">PDF Probe</a></header><main><h1>${escape(title)}</h1><p>${escape(description)}</p>${path === '/' ? '<ul>' + routes.map(([url, label]) => `<li><a href="${url}">${escape(label)}</a></li>`).join('') + '</ul>' : '<a href="/">All PDF tools</a>'}<noscript><p>Enable JavaScript to process files locally.</p></noscript></main></div>`)
}
await writeFile(prefix + '/index.html', page('/', 'Free, private PDF tools', 'Merge, split, convert and organise PDFs free in your browser. Your files stay on your device.'))
await writeFile(prefix + '/404.html', source.replace('</head>', '<meta name="robots" content="noindex" /></head>'))
for (const [path, title, description] of routes) {
  await mkdir(prefix + path, { recursive: true })
  await writeFile(prefix + path + '/index.html', page(path, title, description))
}
if (origin) {
  await writeFile(prefix + '/sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + ['/', ...routes.map(([path]) => path)].map(path => '<url><loc>' + escape(origin + path) + '</loc></url>').join('') + '</urlset>')
}
await mkdir(prefix + '/pdf-assets', { recursive: true })
await copyOcrAssets(prefix + '/ocr-assets')
for (const folder of ['standard_fonts', 'cmaps']) {
  await cp('node_modules/pdfjs-dist/' + folder, prefix + '/pdf-assets/' + folder, { recursive: true })
}
const notices = await collectLicenses()
await writeFile(prefix + '/licenses.txt', notices)
await writeFile(prefix + '/sbom.cdx.json', (await readFile('.test-output/sbom.cdx.json', 'utf8')))
const assetFiles = await readdir(prefix + '/assets')
const core = assetFiles.filter(name => /^index-/.test(name)).map(name => '/assets/' + name)
const version = createHash('sha256').update(source + assetFiles.sort().join(',') + origin + await readFile('public/fonts/catalog.json', 'utf8')).digest('hex').slice(0, 16)
const shell = ['/', ...routes.map(([path]) => path + '/'), '/fonts/catalog.json', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/icon-512.png', ...core]
await writeFile(prefix + '/sw.js', `const cacheName = 'pdf-probe-${version}'
const shell = ${JSON.stringify(shell)}
self.addEventListener('install', event => event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell))))
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('pdf-probe-') && key !== cacheName && key !== 'pdf-probe-fonts-v1') await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  const navigation = event.request.mode === 'navigate'
  if (!navigation && !/^\\/(assets|pdf-assets|ocr-assets|fonts)\\//.test(url.pathname)) return
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    if (navigation) {
      const target = url.pathname.replace(/\\/?$/, '/')
      if (shell.includes(target)) {
        const saved = await cache.match(target)
        if (saved) return saved
      }
      return fetch(event.request)
    }
    const saved = await cache.match(event.request)
    if (saved) return saved
    const response = await fetch(event.request)
    if (response.ok) {
      try { await cache.put(event.request, response.clone()) } catch { /* Storage may be full. */ }
    }
    return response
  })())
})
`)
