import { useEffect, useState } from 'react'
import { Download, RefreshCw, X } from 'lucide-react'
import { appVersion, automaticChecks, checkDue, checkForUpdate, installUpdate, setAutomaticChecks, skipVersion, skipped, updatePlatform } from './updates'
import type { Available } from './updates'

function size(bytes: number) { return bytes > 1048576 ? `${(bytes / 1048576).toFixed(0)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB` }

/** Shows the update and installs it. Shared by the start-up notice and the Install page. */
function UpdateCard({ update, onClose }: { update: Available; onClose?: () => void }) {
  const [progress, setProgress] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const android = updatePlatform()?.os === 'android'
  async function install() {
    setError(''); setProgress(0)
    try {
      const result = await installUpdate(update, setProgress)
      setMessage(result === 'installing' ? 'The installer is starting. PDF Probe will close.'
        : android ? 'The download has started. When it finishes, open it to install the update.' : 'The new version was saved. Open it to use the update.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The update could not be downloaded.')
    } finally { setProgress(null) }
  }
  const notes = update.release.notes.split('\n').map(line => line.trim()).filter(line => line && !/^#+\s*$/.test(line)).slice(0, 6)
  return <div className="update-card" role="region" aria-label="App update">
    <div className="update-head">
      <strong>PDF Probe {update.release.version} is available</strong>
      {onClose && <button type="button" className="icon-button" aria-label="Later" onClick={onClose}><X size={18} /></button>}
    </div>
    <p>You have {appVersion}. The update has bug fixes and improvements.</p>
    {!!notes.length && <ul className="update-notes">{notes.map((line, index) => <li key={index}>{line.replace(/^[-*#\s]+/, '').replace(/\*\*/g, '')}</li>)}</ul>}
    {message ? <p role="status">{message}</p> : <div className="update-actions">
      <button type="button" className="button primary" disabled={progress !== null} onClick={() => void install()}>
        <Download size={17} /> {progress !== null ? (progress ? `Downloading ${Math.round(progress * 100)}%` : 'Starting…') : `Update (${size(update.asset.size)})`}
      </button>
      {onClose && <button type="button" className="button" onClick={() => { skipVersion(update.release.version); onClose() }}>Skip this version</button>}
    </div>}
    {error && <p role="alert" className="update-error">{error}</p>}
  </div>
}

/** Checks for a new version when an installed app starts (at most twice a day) and offers it. */
export function UpdateNotice() {
  const [update, setUpdate] = useState<Available | null>(null)
  useEffect(() => {
    if (!updatePlatform() || !checkDue() || !navigator.onLine) return
    let ended = false
    const timer = setTimeout(() => {
      checkForUpdate().then(found => { if (!ended && found && !skipped(found.release.version)) setUpdate(found) }).catch(() => {})
    }, 4000)
    return () => { ended = true; clearTimeout(timer) }
  }, [])
  if (!update) return null
  return <div className="update-notice"><UpdateCard update={update} onClose={() => setUpdate(null)} /></div>
}

/** The Updates panel on the Install page. */
export function UpdatePanel() {
  const platform = updatePlatform()
  const [state, setState] = useState<'idle' | 'checking' | 'current' | 'error'>('idle')
  const [error, setError] = useState('')
  const [update, setUpdate] = useState<Available | null>(null)
  const [auto, setAuto] = useState(automaticChecks)
  async function check() {
    setState('checking'); setUpdate(null)
    try {
      const found = await checkForUpdate()
      setUpdate(found); setState(found ? 'idle' : 'current')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not check for updates.'); setState('error') }
  }
  return <section className="work-panel update-panel" aria-labelledby="updates-title">
    <h2 id="updates-title">App updates</h2>
    <p>Installed version: <strong>{appVersion}</strong></p>
    {!platform ? <p className="hint">The website always runs the newest version. Reload the page to get it.</p> : <>
      <div className="update-actions">
        <button type="button" className="button" disabled={state === 'checking' || !navigator.onLine} onClick={() => void check()}>
          <RefreshCw size={17} className={state === 'checking' ? 'spin' : undefined} /> {state === 'checking' ? 'Checking…' : 'Check for updates'}
        </button>
      </div>
      {!navigator.onLine && <p className="hint">Connect to the internet to check for updates.</p>}
      {state === 'current' && <p role="status">You have the newest version.</p>}
      {state === 'error' && <p role="alert" className="update-error">{error}</p>}
      {update && <UpdateCard update={update} />}
      <label className="compare-option"><input type="checkbox" checked={auto} onChange={event => { setAuto(event.target.checked); setAutomaticChecks(event.target.checked) }} /> Check for updates automatically</label>
      <p className="hint">Checking asks GitHub for the list of PDF Probe releases. No documents or personal details are sent.</p>
    </>}
  </section>
}
