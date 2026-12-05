import { execute } from '../packages/worker-runtime/execute.ts'
import { specimen } from '../tests/fixtures.mjs'

for (const pageCount of [25, 100, 250]) {
  const left = await specimen(Array.from({ length: pageCount }, (_, i) => 'Left ' + (i + 1)))
  const right = await specimen(Array.from({ length: pageCount }, (_, i) => 'Right ' + (i + 1)))
  const files = [new Blob([left]), new Blob([right])]
  const request = { id: 'merge-pdf', files, options: {} }
  await execute(request)
  const trials = []
  let outputBytes
  for (let count = 0; count < 5; count++) {
    const result = await execute(request)
    trials.push(result.elapsed)
    outputBytes = result.file.bytes.byteLength
  }
  trials.sort((a, b) => a - b)
  console.log(JSON.stringify({
    pages: pageCount * 2, inputBytes: left.byteLength + right.byteLength, outputBytes,
    medianMs: Math.round(trials[2]), minMs: Math.round(trials[0]), maxMs: Math.round(trials[4]),
  }))
}
