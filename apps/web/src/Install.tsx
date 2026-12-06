import { UpdatePanel } from './UpdatePrompt'

export default function Install() {
  return <section className="wrap tool-page" aria-labelledby="install-title">
    <h1 id="install-title">Install PDF Probe</h1>
    <p>Keep PDF Probe on your home screen. You can also use every supported tool directly in your browser.</p>
    <div className="install-grid">
      <section className="work-panel" aria-labelledby="install-iphone">
        <h2 id="install-iphone">iPhone and iPad</h2>
        <ol>
          <li>Open PDF Probe in Safari.</li>
          <li>Open Share and choose Add to Home Screen.</li>
          <li>Turn on Open as Web App when offered and tap Add.</li>
        </ol>
      </section>
      <section className="work-panel" aria-labelledby="install-android">
        <h2 id="install-android">Android</h2>
        <ol>
          <li>Open PDF Probe in Chrome.</li>
          <li>Open Chrome’s More menu and choose Install and create shortcut.</li>
          <li>Tap Install and follow the browser prompt.</li>
        </ol>
      </section>
    </div>
    <UpdatePanel />
    <p className="hint">Open and use a tool online once before using it offline. The browser may remove cached files when storage runs low.</p>
  </section>
}
