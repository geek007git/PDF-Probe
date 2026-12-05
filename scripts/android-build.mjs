import { spawnSync } from 'node:child_process'
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { verifyAndroidAssets } from './verify-android.mjs'
import { existsSync, readdirSync } from 'node:fs'
import { resolve, delimiter } from 'node:path'

const mode = process.argv[2]
if (!['debug', 'release'].includes(mode)) throw new Error('Choose debug or release')
const windows = process.platform === 'win32'
const command = windows ? 'gradlew.bat' : './gradlew'
const env = { ...process.env }
// Reuse the isolated toolchain when present, without changing system settings.
if (!env.JAVA_HOME && existsSync('.android-tools/java')) {
  const jdk = readdirSync('.android-tools/java', { withFileTypes: true }).find(entry => entry.isDirectory() && existsSync(`.android-tools/java/${entry.name}/bin/java${windows ? '.exe' : ''}`))
  if (jdk) env.JAVA_HOME = resolve('.android-tools/java', jdk.name)
}
if (!env.ANDROID_HOME && existsSync('.android-tools/sdk')) env.ANDROID_HOME = resolve('.android-tools/sdk')
if (!env.GRADLE_USER_HOME && existsSync('.android-tools/gradle')) env.GRADLE_USER_HOME = resolve('.android-tools/gradle')
if (env.JAVA_HOME) {
  const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') ?? 'PATH'
  env[pathKey] = resolve(env.JAVA_HOME, 'bin') + delimiter + (env[pathKey] ?? '')
}
const result = spawnSync(command, [mode === 'debug' ? 'assembleDebug' : 'assembleRelease'], {
  cwd: 'android', stdio: 'inherit', shell: windows, env,
})
if (result.error) throw result.error
if (result.status !== 0) process.exit(result.status ?? 1)
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const signed = mode === 'release' && Boolean(process.env.ANDROID_KEYSTORE_PATH)
const source = `android/app/build/outputs/apk/${mode}/app-${mode}${mode === 'release' && !signed ? '-unsigned' : ''}.apk`
await verifyAndroidAssets(source)
const name = `PDF-Probe-${version}-android-${mode}${mode === 'release' && !signed ? '-unsigned' : ''}.apk`
await mkdir('releases', { recursive: true })
await cp(source, `releases/${name}`)
const hash = createHash('sha256').update(await readFile(`releases/${name}`)).digest('hex')
await writeFile(`releases/${name}.sha256`, `${hash}  ${name}\n`)
console.log(`Created releases/${name}`)
