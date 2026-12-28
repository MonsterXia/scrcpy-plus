// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright-core'
import { build } from 'vite'

const root = process.cwd()
const executablePath = createRequire(import.meta.url)('electron')
const temp = await mkdtemp(path.join(tmpdir(), 'desktop-window-check-'))
const profile = path.join(temp, 'profile')
const env = { ...process.env, SCRCPY_PLUS_PROFILE: profile }
delete env.ELECTRON_RUN_AS_NODE
let application
try {
  await mkdir(path.join(profile, 'data'), { recursive: true })
  const seed = async (name, data) => writeFile(path.join(profile, 'data', name + '.json'), JSON.stringify(data))
  await seed('settings', { language: 'en-US', theme: 'light', killHdcWhenExit: false })
  await seed('main', { windowProbe: 'from disk' })
  await seed('screencast', { scale: 0.75, alwaysOnTop: true })
  await seed('window', {
    main: { bounds: { x: 0, y: 0, width: 980, height: 650 } },
    'screencast-fixture-one': { bounds: { x: 40, y: 80, width: 440, height: 430 } },
    ['screencast-' + encodeURIComponent('fixture/二')]: { bounds: { x: 40, y: 80, width: 440, height: 430 } },
  })

  // Exercise the regular root package, its production page and its shutdown handlers.
  application = await _electron.launch({ executablePath, args: [root], env, timeout: 30000 })
  const page = await application.firstWindow()
  await page.waitForSelector('#app > *', { timeout: 30000 })
  assert.equal(await page.evaluate(() => main.getMainStore('windowProbe')), 'from disk')
  assert.equal(await page.evaluate(() => main.getSettingsStore('theme')), 'light')
  await application.close()
  application = undefined

  // The fixture drives the same production windows directly, with an inert local
  // mirror page so no device capture starts during lifecycle checks.
  await mkdir(path.join(temp, 'preload'))
  await mkdir(path.join(temp, 'renderer'))
  await copyFile('dist/preload/index.js', path.join(temp, 'preload/index.js'))
  await writeFile(path.join(temp, 'renderer/index.html'), '<!doctype html><title>Window check</title>')
  await build({ configFile: 'vite.main.ts', logLevel: 'warn', build: {
    outDir: path.join(temp, 'main'), lib: { entry: path.resolve('test/fixtures/desktop-windows/main.ts') },
  } })
  const report = execFileSync(executablePath, [path.join(temp, 'main/index.js'), '--user-data-dir=' + profile], {
    env, timeout: 30000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
  })
  assert.match(report, /"mirrorCloseCycles":2,"quit":true/)
  console.log(report.trimEnd())
} finally {
  try { await application?.close() }
  finally { await rm(temp, { recursive: true, force: true }) }
}
