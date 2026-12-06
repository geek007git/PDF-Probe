// Publishes the local release files (Windows installers, Android APK, checksums) on the GitHub release for package.json's version.
// The APK must come from the machine that signed earlier APKs, so in-app updates install over the old version.
// Uses GITHUB_TOKEN, or the GitHub login saved in Git's credential manager. The token is never printed.
import { readFile, stat } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { basename } from 'node:path'

const repository = 'geek007git/PDF-Probe'
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const tag = `v${version}`
const files = [
  `releases/PDF-Probe-${version}-windows-x64-Setup.exe`,
  `releases/PDF-Probe-${version}-windows-x64-Portable.exe`,
  `releases/PDF-Probe-${version}-android-debug.apk`,
  `releases/PDF-Probe-${version}-android-debug.apk.sha256`,
  `releases/SHA256SUMS-${version}.txt`,
]
for (const file of files) await stat(file)

let token = process.env.GITHUB_TOKEN
if (!token) {
  const result = spawnSync('git', ['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8' })
  token = /^password=(.*)$/m.exec(result.stdout ?? '')?.[1]
}
if (!token) throw new Error('No GitHub login found. Set GITHUB_TOKEN.')
const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'PDF-Probe-release', 'X-GitHub-Api-Version': '2022-11-28' }
async function api(path, init = {}) {
  const response = await fetch(path.startsWith('https:') ? path : `https://api.github.com/repos/${repository}${path}`, { ...init, headers: { ...headers, ...init.headers } })
  if (!response.ok && response.status !== 404) throw new Error(`${init.method ?? 'GET'} ${path}: ${response.status} ${(await response.text()).slice(0, 300)}`)
  return response.status === 404 ? null : response.json()
}

const notes = (await readFile(process.argv[2] ?? 'RELEASE_NOTES.md', 'utf8').catch(() => '')).trim()
let release = await api(`/releases/tags/${tag}`)
if (!release) {
  release = await api('/releases', { method: 'POST', body: JSON.stringify({ tag_name: tag, name: `PDF Probe ${version}`, body: notes, prerelease: version.includes('-'), draft: false }) })
  console.log(`Created release ${tag}`)
} else if (notes && !release.body) await api(`/releases/${release.id}`, { method: 'PATCH', body: JSON.stringify({ body: notes }) })
const existing = new Map(release.assets.map(asset => [asset.name, asset]))
for (const file of files) {
  const name = basename(file)
  const old = existing.get(name)
  if (old) await api(`/releases/assets/${old.id}`, { method: 'DELETE' })
  const bytes = await readFile(file)
  const uploadUrl = release.upload_url.replace(/\{.*\}$/, '') + `?name=${encodeURIComponent(name)}`
  const uploaded = await api(uploadUrl, { method: 'POST', body: bytes, headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(bytes.length) } })
  console.log(`Uploaded ${name} (${(bytes.length / 1048576).toFixed(1)} MB) ${uploaded.digest ?? ''}`)
}
console.log(release.html_url)
