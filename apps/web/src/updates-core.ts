/** Picks the newest published release that is newer than this app and has a download for this device. */
export type ReleaseAsset = { name: string; url: string; size: number; digest?: string }
export type Release = { version: string; name: string; notes: string; page: string; prerelease: boolean; assets: ReleaseAsset[] }
export type Platform = { os: 'android' | 'windows' | 'mac' | 'linux'; arch: string; portable: boolean }

export const repository = 'geek007git/PDF-Probe'
export const releasesApi = `https://api.github.com/repos/${repository}/releases?per_page=15`
export const downloadPrefix = `https://github.com/${repository}/releases/download/`

type Parsed = { core: number[]; pre: Array<string | number> }
function parse(version: string): Parsed | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(version.trim())
  if (!match) return null
  return { core: [+match[1], +match[2], +match[3]], pre: match[4] ? match[4].split('.').map(part => /^\d+$/.test(part) ? +part : part) : [] }
}
/** Semantic version order: 1.2.0-rc.2 < 1.2.0-rc.10 < 1.2.0. Unparsable versions sort first. */
export function compareVersions(a: string, b: string) {
  const x = parse(a); const y = parse(b)
  if (!x || !y) return x ? 1 : y ? -1 : 0
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] < y.core[i] ? -1 : 1
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i]; const q = y.pre[i]
    if (p === undefined) return -1
    if (q === undefined) return 1
    if (p === q) continue
    if (typeof p === 'number' && typeof q === 'number') return p < q ? -1 : 1
    if (typeof p === 'number') return -1
    if (typeof q === 'number') return 1
    return p < q ? -1 : 1
  }
  return 0
}

/** The download that suits this device, if the release has one. */
export function assetFor(release: Release, platform: Platform) {
  const named = (pattern: RegExp) => release.assets.find(asset => pattern.test(asset.name) && asset.url.startsWith(downloadPrefix))
  switch (platform.os) {
    case 'android': return named(/-android-(release|debug)\.apk$/i)
    case 'windows': return platform.portable ? named(/-windows-x64-Portable\.exe$/i) : named(/-windows-x64-Setup\.exe$/i)
    case 'mac': return named(new RegExp(`-mac-${platform.arch === 'arm64' ? 'arm64' : 'x64'}\\.dmg$`, 'i')) ?? named(/-mac-.*\.dmg$/i)
    case 'linux': return named(/-linux-x86_64\.AppImage$/i)
  }
}

/** The newest release after `current` with a download for this device. Test versions are offered only to test versions. */
export function pickUpdate(releases: Release[], current: string, platform: Platform) {
  const testing = current.includes('-')
  const candidates = releases.filter(release => (testing || !release.prerelease) && compareVersions(release.version, current) > 0)
    .sort((a, b) => compareVersions(b.version, a.version))
  for (const release of candidates) {
    const asset = assetFor(release, platform)
    if (asset) return { release, asset }
  }
  return null
}

/** Keeps only what the app needs from GitHub's release list. */
export function readReleases(data: unknown): Release[] {
  if (!Array.isArray(data)) return []
  return data.flatMap(entry => {
    const item = entry as Record<string, unknown>
    if (item.draft || typeof item.tag_name !== 'string') return []
    const assets = Array.isArray(item.assets) ? item.assets.flatMap(raw => {
      const asset = raw as Record<string, unknown>
      return typeof asset.name === 'string' && typeof asset.browser_download_url === 'string'
        ? [{ name: asset.name, url: asset.browser_download_url, size: Number(asset.size) || 0, digest: typeof asset.digest === 'string' ? asset.digest : undefined }] : []
    }) : []
    return [{
      version: item.tag_name.replace(/^v/, ''), name: String(item.name || item.tag_name), notes: String(item.body ?? '').slice(0, 4000),
      page: typeof item.html_url === 'string' && item.html_url.startsWith(`https://github.com/${repository}/`) ? item.html_url : `https://github.com/${repository}/releases`,
      prerelease: !!item.prerelease, assets,
    }]
  })
}
