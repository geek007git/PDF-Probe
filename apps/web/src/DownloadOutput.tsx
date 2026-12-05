import { useState } from 'react'
import type { ComponentProps } from 'react'
import { isAndroid, saveAndroidFile } from './native'

export function DownloadOutput({ file, onClick, children, ...props }: ComponentProps<'a'> & { file?: File }) {
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  return <>
    <a {...props} aria-disabled={saving || undefined} onClick={event => {
      if (!isAndroid) { onClick?.(event); return }
      event.preventDefault()
      if (!file || saving) return
      setError('')
      setSaving(true)
      void saveAndroidFile(file).catch(cause => {
        if (cause?.code !== 'CANCELLED') setError('The file could not be saved. Try again or use Share file.')
      }).finally(() => setSaving(false))
    }}>{saving ? 'Saving…' : children}</a>
    {error && <span className="error" role="alert">{error}</span>}
  </>
}
