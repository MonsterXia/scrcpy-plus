import { spawnSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { build } from 'vite'

const directory = path.resolve('.superpowers/context-menu-check')
await mkdir(directory, { recursive: true })
const run = await mkdtemp(path.join(directory, 'mirrors-'))
await mkdir(path.join(run, 'preload'))
await copyFile('dist/preload/index.js', path.join(run, 'preload/index.js'))
await build({
  configFile: 'vite.main.ts',
  build: { outDir: path.join(run, 'main'), lib: { entry: path.resolve('test/fixtures/context-menu-mirrors.ts') } },
})
const profile = path.join(run, 'profile')
await mkdir(path.join(profile, 'data'), { recursive: true })
const result = spawnSync(createRequire(import.meta.url)('electron'), [
  path.join(run, 'main/index.js'), '--user-data-dir=' + profile,
], { env: { ...process.env, SCRCPY_PLUS_PROFILE: profile }, stdio: 'inherit', timeout: 30000, windowsHide: true })
if (result.error) throw result.error
if (result.status !== 0) throw Error('Mirror window check exited with ' + result.status)
console.log(path.join(run, 'result.json'))
