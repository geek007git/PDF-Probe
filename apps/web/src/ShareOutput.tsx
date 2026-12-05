import { useState } from 'react'
import { Share2 } from 'lucide-react'
import { isAndroid, shareAndroidFile } from './native'

export function ShareOutput({ file }: { file?: File }) {
  const [error, setError] = useState('')
  if (!file || (!isAndroid && (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function' || !navigator.canShare({ files: [file] })))) return null
  return <>
    <button className="button outline" type="button" onClick={async () => {
      setError('')
      try { if (isAndroid) await shareAndroidFile(file); else await navigator.share({ files: [file] }) }
      catch (cause) {
        if (!(cause instanceof Error && cause.name === 'AbortError')) setError('The share sheet could not open. Use Download to save your file.')
      }
    }}><Share2 size={18} /> Share file</button>
    {error && <span role="alert" className="error">{error}</span>}
  </>
}
