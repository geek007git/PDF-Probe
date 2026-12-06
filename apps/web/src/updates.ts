import { registerPlugin } from '@capacitor/core'
import { isAndroid } from './native'
import { readPreference, writePreference } from './preferences'
import { pickUpdate, readReleases, releasesApi } from './updates-core'
import type { Platform, Release, ReleaseAsset } from './updates-core'

export const appVersion: string = __APP_VERSION__

/** Provided by the desktop app's preload script. The check and download run in the desktop app, outside the page. */
type DesktopUpdates = {
  platform(): Platform
  check(): Promise<unknown>
  install(asset: ReleaseAsset): Promise<'installing' | 'saved'>
  onProgress(listener: (fraction: number) => void): () => void
}
declare global { interface Window { pdfProbeUpdates?: DesktopUpdates } }

const AndroidUpdates = registerPlugin<{ openDownload(options: { url: string }): Promise<void> }>('DocumentSave')

/** Only installed apps update themselves this way; the website is always current. */
export function updatePlatform(): Platform | null {
  if (window.pdfProbeUpdates) return window.pdfProbeUpdates.platform()
  if (isAndroid) return { os: 'android', arch: 'arm64', portable: false }
  return null
}

export type Available = { release: Release; asset: ReleaseAsset }

export async function checkForUpdate(): Promise<Available | null> {
  const platform = updatePlatform()
  if (!platform) return null
  let data: unknown
  if (window.pdfProbeUpdates) data = await window.pdfProbeUpdates.check()
  else {
    const response = await fetch(releasesApi, { headers: { Accept: 'application/vnd.github+json' }, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
    if (!response.ok) throw new Error(response.status === 403 ? 'GitHub is limiting update checks. Try again later.' : 'Could not reach GitHub to check for updates.')
    data = await response.json()
  }
  writePreference('updates:last-check', String(Date.now()))
  return pickUpdate(readReleases(data), appVersion, platform)
}

export const automaticChecks = () => readPreference('updates:auto') !== 'off'
export const setAutomaticChecks = (on: boolean) => writePreference('updates:auto', on ? 'on' : 'off')
/** Automatic checks happen at most twice a day. */
export const checkDue = () => automaticChecks() && Date.now() - Number(readPreference('updates:last-check') ?? 0) > 12 * 3600_000
export const skipVersion = (version: string) => writePreference('updates:skip', version)
export const skipped = (version: string) => readPreference('updates:skip') === version

/** Downloads and starts the installer (desktop), or opens the APK download so Android can install it. */
export async function installUpdate(update: Available, onProgress: (fraction: number) => void) {
  if (window.pdfProbeUpdates) {
    const stop = window.pdfProbeUpdates.onProgress(onProgress)
    try { return await window.pdfProbeUpdates.install(update.asset) } finally { stop() }
  }
  await AndroidUpdates.openDownload({ url: update.asset.url })
  return 'saved' as const
}
