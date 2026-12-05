import { createRoot } from 'react-dom/client'
import { App } from './App'
import './style.css'
import './mobile.css'
import { clearAndroidExports, isAndroid } from './native'

void clearAndroidExports().finally(() => createRoot(document.getElementById('root')!).render(<App />))
if (import.meta.env.PROD && !isAndroid && location.protocol !== 'app:' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {})
  }, { once: true })
}
