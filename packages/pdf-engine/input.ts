import type { Format } from '../operation-registry/index.ts'

export class JobError extends Error {
  readonly code: 'input' | 'unsupported' | 'resource' | 'processing'
  constructor(code: JobError['code'], message: string) {
    super(message)
    this.name = 'JobError'
    this.code = code
  }
}
/** Works across bundle chunks, where a worker can hold its own copy of JobError. */
export function isJobError(error: unknown): error is JobError {
  return error instanceof JobError || (error instanceof Error && error.name === 'JobError' && typeof (error as JobError).code === 'string')
}

export function hasSignature(bytes: Uint8Array, format: Format) {
  const begins = (prefix: number[]) => prefix.every((byte, index) => bytes[index] === byte)
  switch (format) {
    case 'pdf': return /%PDF-[12]\.\d/.test(new TextDecoder().decode(bytes.subarray(0, 1024)))
    case 'jpg': return begins([255, 216, 255])
    case 'png': return begins([137, 80, 78, 71, 13, 10, 26, 10])
    case 'zip':
    case 'docx': return begins([80, 75, 3, 4])
    case 'txt':
      try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); return bytes.length > 0 }
      catch { return false }
  }
}

export function pageIndices(value: string, count: number) {
  const result: number[] = []
  for (const segment of value.split(',')) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(segment.trim())
    const start = Number(match?.[1])
    const end = Number(match?.[2] ?? start)
    if (!(start >= 1 && start <= end && end <= count)) {
      throw new JobError('input', `Enter page numbers or increasing ranges between 1 and ${count}.`)
    }
    if (result.length + end - start + 1 > count * 10) {
      throw new JobError('resource', 'This page selection repeats too many pages. Try a smaller selection.')
    }
    for (let page = start; page <= end; page++) result.push(page - 1)
  }
  return result
}
