import type { Progress, Request, Response, Result } from './protocol.ts'
import { Capacitor } from '@capacitor/core'

type Entry = {
  request: Request
  progress: Progress
  resolve: (result: Result) => void
  reject: (error: Error) => void
  worker?: Worker
}

const pending: Entry[] = []
let active: Entry | undefined

function finish(entry: Entry) {
  entry.worker?.terminate()
  if (active === entry) active = undefined
  advance()
}

function advance() {
  if (active || !pending.length) return
  const entry = pending.shift()!
  active = entry
  try {
    const worker = new Worker(new URL('./job.worker.ts', import.meta.url), { type: 'module' })
    entry.worker = worker
    function failed() {
      entry.reject(new Error('The processing engine could not start or ran out of resources.'))
      finish(entry)
    }
    worker.onerror = failed
    worker.onmessageerror = failed
    worker.onmessage = ({ data }: MessageEvent<Response>) => {
      if (data.type === 'progress') { entry.progress(data.stage, data.completed, data.total); return }
      if (data.type !== 'result' && data.type !== 'error') return
      if (data.type === 'result') entry.resolve(data.result)
      else entry.reject(new Error(data.message))
      finish(entry)
    }
    // Android's asset packager expands .gz files and removes their suffix.
    worker.postMessage({ ...entry.request, uncompressedOcrAssets: Capacitor.getPlatform() === 'android' })
  } catch {
    entry.reject(new Error('This browser could not start the processing engine.'))
    finish(entry)
  }
}

export function submit(request: Request, progress: Progress) {
  let entry!: Entry
  const result = new Promise<Result>((resolve, reject) => {
    entry = { request, progress, resolve, reject }
    pending.push(entry)
    progress('Waiting to process')
    advance()
  })
  return {
    result,
    cancel() {
      if (active === entry) {
        entry.reject(new DOMException('Processing cancelled.', 'AbortError'))
        finish(entry)
      } else {
        const index = pending.indexOf(entry)
        if (index < 0) return
        pending.splice(index, 1)
        entry.reject(new DOMException('Processing cancelled.', 'AbortError'))
      }
    },
  }
}
