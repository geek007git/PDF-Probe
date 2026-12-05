import { execute } from './execute.ts'
import { JobError } from '../pdf-engine/input.ts'
import type { Request, Response } from './protocol.ts'

let active = false
self.onmessage = async (event: MessageEvent<Request>) => {
  if (active) return
  active = true
  const send = (response: Response, transfers: Transferable[] = []) => self.postMessage(response, { transfer: transfers })
  try {
    const result = await execute(event.data, (stage, completed, total) => send({ type: 'progress', stage, completed, total }))
    send({ type: 'result', result }, [result.file.bytes.buffer])
  } catch (error) {
    const known = error instanceof JobError
    const resources = error instanceof RangeError
    send({
      type: 'error',
      code: known ? error.code : resources ? 'resource' : 'processing',
      message: known ? error.message : resources
        ? 'The browser ran out of resources. Try fewer files or a device with more memory.'
        : 'This file could not be processed. Try a different document.',
    })
  } finally { active = false }
}
