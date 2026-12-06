import test from 'node:test'
import assert from 'node:assert/strict'
import { assetFor, compareVersions, pickUpdate, readReleases } from '../../apps/web/src/updates-core.ts'

test('versions order like semantic versions', () => {
  assert.equal(compareVersions('0.2.0-rc.4', '0.2.0-rc.3'), 1)
  assert.equal(compareVersions('0.2.0-rc.10', '0.2.0-rc.9'), 1)
  assert.equal(compareVersions('0.2.0', '0.2.0-rc.9'), 1)
  assert.equal(compareVersions('v0.2.0', '0.2.0'), 0)
  assert.equal(compareVersions('0.1.2', '0.2.0-rc.1'), -1)
  assert.equal(compareVersions('1.0.0', '0.9.9'), 1)
})

const download = (tag: string, name: string) => ({ name, browser_download_url: `https://github.com/geek007git/PDF-Probe/releases/download/${tag}/${name}`, size: 100, digest: 'sha256:ab' })
const releases = readReleases([
  { tag_name: 'v0.3.0', draft: true, prerelease: false, assets: [download('v0.3.0', 'PDF-Probe-0.3.0-windows-x64-Setup.exe')] },
  { tag_name: 'v0.2.0-rc.5', prerelease: true, html_url: 'https://github.com/geek007git/PDF-Probe/releases/tag/v0.2.0-rc.5', body: 'Fixes', assets: [download('v0.2.0-rc.5', 'PDF-Probe-0.2.0-rc.5-windows-x64-Setup.exe')] },
  { tag_name: 'v0.2.0-rc.4', prerelease: true, assets: [
    download('v0.2.0-rc.4', 'PDF-Probe-0.2.0-rc.4-android-debug.apk'), download('v0.2.0-rc.4', 'PDF-Probe-0.2.0-rc.4-windows-x64-Portable.exe'),
    download('v0.2.0-rc.4', 'PDF-Probe-0.2.0-rc.4-mac-arm64.dmg'), download('v0.2.0-rc.4', 'PDF-Probe-0.2.0-rc.4-linux-x86_64.AppImage'),
    { name: 'PDF-Probe-0.2.0-rc.4-android-debug.apk', browser_download_url: 'https://example.com/evil.apk', size: 1 }] },
  { tag_name: 'v0.1.2', prerelease: false, assets: [download('v0.1.2', 'PDF-Probe-0.1.2-windows-x64-Setup.exe')] },
])

test('updates skip drafts and pick the newest release with a download for this device', () => {
  assert.equal(releases.length, 3)
  const windows = { os: 'windows' as const, arch: 'x64', portable: false }
  assert.equal(pickUpdate(releases, '0.2.0-rc.3', windows)?.release.version, '0.2.0-rc.5')
  assert.equal(pickUpdate(releases, '0.2.0-rc.5', windows), null)
  // An Android release is found even when a newer release has only desktop files.
  const android = pickUpdate(releases, '0.2.0-rc.3', { os: 'android', arch: 'arm64', portable: false })
  assert.equal(android?.asset.url, 'https://github.com/geek007git/PDF-Probe/releases/download/v0.2.0-rc.4/PDF-Probe-0.2.0-rc.4-android-debug.apk')
  assert.equal(pickUpdate(releases, '0.2.0-rc.3', { os: 'windows', arch: 'x64', portable: true })?.asset.name, 'PDF-Probe-0.2.0-rc.4-windows-x64-Portable.exe')
  assert.equal(assetFor(releases[1], { os: 'mac', arch: 'arm64', portable: false })?.name, 'PDF-Probe-0.2.0-rc.4-mac-arm64.dmg')
  assert.equal(assetFor(releases[1], { os: 'linux', arch: 'x64', portable: false })?.name, 'PDF-Probe-0.2.0-rc.4-linux-x86_64.AppImage')
  // Stable versions are not offered test builds.
  assert.equal(pickUpdate(releases, '0.1.1', windows)?.release.version, '0.1.2')
})
