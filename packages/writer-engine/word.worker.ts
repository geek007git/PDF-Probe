import { readWordPackage, writeWordPackage } from './word-package.ts'
import type { WordPackageHeader } from './ooxml-edit.ts'

export type WordOutput = 'download' | 'preview'
export type WordRequest = { type: 'open'; file: File } | { type: 'export'; changes: Record<string, string>; purpose: WordOutput }
export type WordResponse = { type: 'opened'; header: WordPackageHeader }
  | { type: 'exported'; bytes: Uint8Array<ArrayBuffer>; preserved: number; purpose: WordOutput }
  | { type: 'error'; message: string }

let source: ReturnType<typeof readWordPackage> | undefined
self.onmessage = async ({ data }: MessageEvent<WordRequest>) => {
  function send(value: WordResponse, transfers: Transferable[] = []) {
    self.postMessage(value, { transfer: transfers })
  }
  try {
    if (data.type === 'open') {
      if (data.file.size > 64 * 1024 * 1024) throw new Error('This document exceeds the input memory budget for Word editing.')
      source = readWordPackage(new Uint8Array(await data.file.arrayBuffer()))
      send({ type: 'opened', header: source.header })
    } else {
      if (!source) throw new Error('Open a Word document first.')
      const output = writeWordPackage(source, data.changes)
      send({ type: 'exported', ...output, purpose: data.purpose }, [output.bytes.buffer])
    }
  } catch (cause) {
    send({ type: 'error', message: cause instanceof Error ? cause.message : 'The Word package could not be read.' })
  }
}
