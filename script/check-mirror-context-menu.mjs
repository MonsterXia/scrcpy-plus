import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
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
const allDisplays = process.argv.includes('--macos-all-displays')
const nativeInput = allDisplays || process.argv.includes('--macos-native-input')
const helper = path.join(run, 'menu-input')
if (nativeInput) {
  if (process.platform !== 'darwin') throw Error('Native input requires macOS')
  execFileSync('swiftc', ['script/check-macos-menu-input.swift', '-o', helper])
}
const cases = []
let electron
// AppKit can suppress a second programmatic popup immediately after dismissal.
// Isolate those cases. Native input and Windows exercise the full sequence in one process.
const scenarios = process.platform === 'darwin' && !nativeInput ? ['independent', 'right tile', 'split'] : ['all']
for (const scenario of scenarios) {
  const profile = path.join(run, 'profile-' + scenario)
  await mkdir(path.join(profile, 'data'), { recursive: true })
  execFileSync(createRequire(import.meta.url)('electron'), [
    path.join(run, 'main/index.js'), '--user-data-dir=' + profile,
  ], {
    env: { ...process.env, SCRCPY_PLUS_PROFILE: profile, MIRROR_MENU_SCENARIO: scenario,
      MIRROR_MENU_ALL_DISPLAYS: allDisplays ? '1' : '', MIRROR_MENU_NATIVE_INPUT: nativeInput ? helper : '' },
    stdio: 'inherit', timeout: allDisplays ? 120000 : 30000, windowsHide: true,
  })
  const result = JSON.parse(await readFile(path.join(run, scenario + '.json'), 'utf8'))
  electron = result.electron
  cases.push(...result.cases)
}
const report = path.join(run, 'result.json')
await writeFile(report, JSON.stringify({ platform: process.platform, electron, sameDocumentAfterSplit: true, cases }, null, 2) + '\n')
console.log(report)
