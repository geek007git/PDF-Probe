import { defineConfig } from 'vite'
import { readFile } from 'node:fs/promises'

const headers = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; worker-src 'self' blob:; connect-src 'self' blob: https://fonts.gstatic.com; img-src 'self' blob: data:; font-src 'self' blob: data:; manifest-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}

const { version } = JSON.parse(await readFile('package.json', 'utf8')) as { version: string }

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [{
    name: 'local-ocr-development-assets',
    configureServer(server) {
      server.middlewares.use('/ocr-assets', async (request, response, next) => {
        const path = new URL(request.url ?? '/', 'http://localhost').pathname
        const language = /^\/languages\/([a-z_]+)\.traineddata\.gz$/.exec(path)?.[1]
        const core = /^\/core\/(tesseract-core[a-z.-]+\.(?:js|wasm))$/.exec(path)?.[1]
        const source = path === '/worker.min.js' ? 'node_modules/tesseract.js/dist/worker.min.js'
          : core ? 'node_modules/tesseract.js-core/' + core
          : language ? `node_modules/@tesseract.js-data/${language}/4.0.0/${language}.traineddata.gz` : undefined
        if (!source) { next(); return }
        try {
          response.setHeader('Content-Type', path.endsWith('.js') ? 'text/javascript' : path.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream')
          response.end(await readFile(source))
        } catch { next() }
      })
    },
  }],
  build: { target: 'es2022', assetsInlineLimit: 0 },
  worker: { format: 'es' },
  preview: { headers },
})
