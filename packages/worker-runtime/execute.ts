import { zipSync, unzipSync } from 'fflate'
import { isOperation, registry } from '../operation-registry/index.ts'
import { hasSignature, JobError } from '../pdf-engine/input.ts'
import type { Progress, Request, Result } from './protocol.ts'

export async function execute(request: Request, progress: Progress = () => {}): Promise<Result> {
  const start = performance.now()
  if (!isOperation(request.id)) throw new JobError('unsupported', 'This operation is unavailable.')
  const tool = registry[request.id]
  if (request.files.length < tool.minFiles || request.files.length > tool.maxFiles) {
    const detail = tool.maxFiles === 1 ? 'Choose one file.' : tool.minFiles === tool.maxFiles
      ? `Choose exactly ${tool.minFiles} files.` : `Choose at least ${tool.minFiles} files.`
    throw new JobError('input', detail)
  }
  const params = tool.schema.safeParse(request.options)
  if (!params.success) throw new JobError('input', params.error.issues[0]?.message ?? 'Check your settings.')
  progress('Checking files')
  for (const file of request.files) {
    const header = file instanceof Blob ? new Uint8Array(await file.slice(0, 1024).arrayBuffer()) : new Uint8Array()
    const valid = tool.input === 'scan' ? (['pdf', 'jpg', 'png'] as const).some(format => hasSignature(header, format)) : hasSignature(header, tool.input)
    if (!(file instanceof Blob) || !valid) {
      throw new JobError('input', `Choose a valid ${tool.input.toUpperCase()} file.`)
    }
  }
  progress('Processing locally')
  const options = params.data as Record<string, unknown>
  const payload = tool.engine === 'ocr'
    ? await (await import('../ocr-engine/recognize.ts')).recognizeScans(request.id, request.files, options, progress, !request.uncompressedOcrAssets)
    : tool.engine === 'pdfjs'
    ? await (await import('../pdf-engine/render.worker-engine.ts')).renderOperation(request.id, request.files, options, progress)
    : await (await import('../pdf-engine/mutate.ts')).mutate(request.id, request.files, options, progress)

  progress('Checking output')
  const { files, archive, ...summary } = payload
  if (!files.length || files.some(file => !hasSignature(file.bytes, file.format))) {
    throw new JobError('processing', 'The output could not be verified.')
  }
  if (!archive) return { ...summary, file: files[0], elapsed: performance.now() - start }

  progress('Packaging and verifying ZIP')
  const entries = Object.fromEntries(files.map(file => [file.name, file.bytes]))
  const bytes = zipSync(entries, { level: 0 })
  const decoded = unzipSync(bytes)
  if (Object.keys(decoded).length !== files.length || files.some(file => {
    const entry = decoded[file.name]
    return !entry || !sameBytes(entry, file.bytes)
  })) throw new JobError('processing', 'The download archive could not be verified.')
  return { ...summary, file: { name: `${request.id}.zip`, format: 'zip', bytes }, elapsed: performance.now() - start }
}

function sameBytes(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false
  return true
}
