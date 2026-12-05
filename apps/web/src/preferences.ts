export function readPreference(key: string) {
  try { return localStorage.getItem('pdf-probe:' + key) } catch { return null }
}
export function writePreference(key: string, value: string) {
  try { localStorage.setItem('pdf-probe:' + key, value) } catch { /* Optional browser preference. */ }
}
