import { useState } from 'react'
import { Upload } from './Upload'
import Preview from './Preview'

export default function Viewer({ initialFile, onEdit }: { initialFile?: File; onEdit: (file: File) => void }) {
  const [file, setFile] = useState(initialFile)
  const [error, setError] = useState('')
  return <div className="work-panel">
    <Upload accept=".pdf" multiple={false} onFiles={files => {
      if (files.length !== 1) { setError('Choose one PDF to view.'); return }
      setError('')
      setFile(files[0])
    }} />
    {error && <p className="error" role="alert">{error}</p>}
    {file && <><p className="filename">{file.name}</p><Preview file={file} />
      <div className="result-actions">
        <button type="button" className="button primary" onClick={() => onEdit(file)}>Open in Editor</button>
        <button type="button" className="button outline" onClick={() => setFile(undefined)}>Close document</button>
      </div></>}
  </div>
}
