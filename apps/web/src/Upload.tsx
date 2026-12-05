import { useId, useRef, useState } from 'react'
import { UploadCloud } from 'lucide-react'

export function Upload({ accept, multiple, onFiles, hero = false, compact = false }: {
  accept: string; multiple: boolean; onFiles: (files: File[]) => void; hero?: boolean; compact?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const hint = useId()
  const [over, setOver] = useState(false)
  const formats = [...new Set(accept.split(',').map(value => value.trim().replace('.jpeg', '.jpg').replace('.', '').toUpperCase()))].join(' · ')
  return <div className={`drop-zone ${over ? 'drag-over' : ''} ${hero ? 'hero-drop' : ''} ${compact ? 'compact-upload' : ''}`}
    onDragOver={event => { event.preventDefault(); setOver(true) }}
    onDragLeave={() => setOver(false)}
    onDrop={event => {
      event.preventDefault()
      setOver(false)
      if (event.dataTransfer.files.length) onFiles(Array.from(event.dataTransfer.files))
    }}>
    <input hidden ref={input} type="file" accept={accept} multiple={multiple} onChange={event => {
      if (event.currentTarget.files?.length) onFiles(Array.from(event.currentTarget.files))
      event.currentTarget.value = ''
    }} />
    {!hero && !compact && <div className="upload-intro"><span className="upload-symbol"><UploadCloud size={26} strokeWidth={1.6} /></span><strong>{multiple ? 'Add your documents' : 'Add your document'}</strong><p>{formats}</p></div>}
    <button type="button" className={hero ? 'button white-button' : compact ? 'button outline' : 'button primary'} aria-describedby={hint} onClick={() => input.current?.click()}>
      <UploadCloud size={19} /> {compact ? multiple ? 'Add more files' : 'Replace file' : 'Choose files'}
    </button>
    <span id={hint}>{compact ? formats : <><span className="drop-desktop">{hero ? 'or drop PDF, JPG or PNG files here' : 'or drop files here'}</span><span className="drop-touch">{hero ? 'PDF · JPG · PNG' : 'Choose from Files or Downloads'}</span></>}</span>
  </div>
}
