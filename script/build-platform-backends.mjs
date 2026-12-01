import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { createHash } from 'node:crypto'
import { buildAndroidServer } from './lib/android-server-build.mjs'

if (process.argv.includes('--airplay')) throw new Error('AirPlay is unavailable in this build')
const root = process.cwd()
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT ||
  path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Android/sdk' : 'Android/Sdk')
const source = JSON.parse(await fs.readFile('vendor/scrcpy-server/SOURCE.json', 'utf8'))
const serverScript = await fs.readFile('vendor/scrcpy-server/server/build_without_gradle.sh', 'utf8')
if (source.version !== '3.3.3' || !serverScript.includes('SCRCPY_VERSION_NAME=3.3.3')) throw new Error('Android server source version mismatch')
const tools = process.env.ANDROID_BUILD_TOOLS || '35.0.0'
const platform = process.env.ANDROID_PLATFORM || '35'
const build = path.join(root, 'build/android-server')
await buildAndroidServer({ root, sdk, tools, platform })
await fs.mkdir('resources/android', { recursive: true })
await fs.copyFile(path.join(build, 'scrcpy-server'), 'resources/android/scrcpy-server')
await fs.copyFile('vendor/scrcpy-server/SOURCE.json', 'resources/android/SOURCE.json')
await fs.copyFile('vendor/scrcpy-server/LICENSE', 'resources/android/LICENSE')
const bytes = await fs.readFile('resources/android/scrcpy-server')
const android = { version: source.version, sourceCommit: source.commit, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
await fs.writeFile('resources/platform-backends.json', JSON.stringify({ android }, null, 2) + '\n')
console.log('Android server ready')
