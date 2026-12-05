import type { Format, OperationId } from '../operation-registry/index.ts'

export type Progress = (stage: string, completed?: number, total?: number) => void
export type Request = { id: OperationId; files: Blob[]; options: Record<string, unknown>; uncompressedOcrAssets?: boolean }
export type Output = { name: string; format: Format; bytes: Uint8Array }
export type Payload = {
  files: Output[]
  detail?: string
  archive?: boolean
  compression?: { input: number; output: number }
}
export type Result = Omit<Payload, 'files' | 'archive'> & { file: Output; elapsed: number }
export type Response =
  | { type: 'progress'; stage: string; completed?: number; total?: number }
  | { type: 'result'; result: Result }
  | { type: 'error'; code: string; message: string }
