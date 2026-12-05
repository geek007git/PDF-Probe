import { useId, useRef, useState } from 'react'
import { UploadCloud } from 'lucide-react'

export function Upload({ accept, multiple, onFiles, hero = false }: {
  accept: string; multiple: boolean; onFiles: (files: File[]) => void; hero?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const hint = useId()
  const [over, setOver] = useState(false)
  return <div className={`drop-zone ${over ? 'drag-over' : ''} ${hero ? 'hero-drop' : ''}`}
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
    <button type="button" className={hero ? 'button white-button' : 'button primary'} aria-describedby={hint} onClick={() => input.current?.click()}>
      <UploadCloud size={19} /> Choose files
    </button>
    <span id={hint}>{hero ? 'or drop PDF, JPG or PNG files here' : 'or drop files here'}</span>
  </div>
}
