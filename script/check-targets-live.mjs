// Build first. Optional --reconnect waits for a human to unplug/replug USB.
// node script/check-targets-live.mjs <evidence-directory> [--reconnect]
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron } from 'playwright-core'
import { openDevicePicker, createTargetEvidence, waitForSelection, isReady, assertConnected } from './lib/harmony-target-probe.cjs'

assert.ok(process.argv[2], 'Pass an evidence directory')
const outputDir = path.resolve(process.argv[2])
await mkdir(outputDir, { recursive: true })
const profile = await mkdtemp(path.join(await realpath(os.tmpdir()), 'scrcpy-targets-'))
const require = createRequire(import.meta.url)
const evidence = createTargetEvidence()
const report = { startedAt: new Date().toISOString(), platform: process.platform,
  os: os.release(), arch: process.arch, reconnect: process.argv.includes('--reconnect'),
  sourceSha256: createHash('sha256').update(await readFile('src/main/lib/hdc.ts')).digest('hex'),
  passed: false }
let application
let output = ''
let snapshot
try {
  application = await electron.launch({ executablePath: require('electron'),
    args: [path.resolve('dist'), `--user-data-dir=${profile}`, '--enable-logging'],
    env: { ...process.env, SCRCPY_PLUS_PROFILE: profile }, chromiumSandbox: true, timeout: 30_000 })
  const child = application.process()
  const append = (chunk) => { output = (output + chunk.toString()).slice(-64_000) }
  child.stdout?.on('data', append)
  child.stderr?.on('data', append)
  const page = await application.firstWindow({ timeout: 30_000 })
  page.setDefaultTimeout(20_000)
  await page.locator('[data-workspace]').waitFor({ state: 'visible' })
  report.runtime = await application.evaluate(({ app }) => ({
    version: app.getVersion(), packaged: app.isPackaged, electron: process.versions.electron,
  }))
  await page.evaluate(() => {
    window.targetChangeCount = 0
    main.on('changeTarget', () => window.targetChangeCount++)
  })
  const { picker } = await openDevicePicker(page)
  snapshot = phase => evidence.snapshot(phase, picker, page)
  const waitFor = (matches, timeout) => waitForSelection(picker, state => {
    evidence.observe(state)
    return matches(state)
  }, timeout)
  console.log('WAITING: connect and authorize a Harmony device')
  await waitFor(isReady, report.reconnect ? 240_000 : 20_000)
  const initial = await snapshot('connected')
  const keys = initial.ipcTargets.map(target => target.key)
  assert.ok(keys.length > 0, 'Connect and authorize a Harmony device first')
  assertConnected(initial)
  const hdc = await page.evaluate(() => main.resolveResources(
    navigator.platform.startsWith('Win') ? 'hdc/hdc.exe' : 'hdc/hdc'))
  const param = (name) => execFileSync(hdc, ['-t', keys[0], 'shell', 'param', 'get', name],
    { encoding: 'utf8', timeout: 15_000, stdio: 'pipe' }).trim()
  report.device = { name: param('const.product.name'), model: param('const.product.model'),
    software: param('const.product.software.version'), api: param('const.ohos.apiversion') }
  assert.equal(initial.ipcTargets[0].name, report.device.name)
  assert.equal(initial.ipcTargets[0].sdkVersion, report.device.api)
  assert.ok(initial.ipcTargets[0].ohosVersion)
  assert.ok(report.device.software.includes(initial.ipcTargets[0].ohosVersion))
  console.log('Connected device verified')
  if (report.reconnect) {
    assert.equal(keys.length, 1, 'Disconnect/reconnect check expects one device')
    assert.equal(initial.select.deviceCount, 1, 'Disconnect other selectable devices before checking reconnect')
    console.log('READY: unplug USB and leave it disconnected until DISCONNECTED is printed')
    // A periodic discovery can update the picker before the tracker notifies the window.
    await waitFor(({ rendererTargets, selected, overview, select, events }) =>
      events > initial.events && rendererTargets.length === 0 && selected === null &&
      overview === null && select.disabled, 240_000)
    const disconnected = await snapshot('disconnected')
    assert.deepEqual(disconnected.ipcTargets, [])
    assert.deepEqual(disconnected.rendererTargets, [])
    assert.equal(disconnected.select.deviceCount, 0)
    assert.equal(disconnected.select.value, '')
    assert.ok(disconnected.events > initial.events)
    console.log('DISCONNECTED verified: reconnect USB now')
    await waitFor(state => state.events > disconnected.events && isReady(state, keys[0]), 240_000)
    const reconnected = await snapshot('reconnected')
    assertConnected(reconnected, initial)
    assert.ok(reconnected.events > disconnected.events)
  }
  assert.deepEqual((await page.pageErrors()).map((error) => error.message), [])
  await application.close()
  assert.equal(child.exitCode, 0)
  report.passed = true
} catch (error) {
  // IPC, assertion and child-process errors can include identifiers and raw command output.
  report.error = error instanceof assert.AssertionError ? 'Verification assertion failed' : 'Live target check failed'
  report.failureLine = error?.stack?.match(/check-targets-live\.mjs:(\d+):/)?.[1]
  if (snapshot) await snapshot('failure').catch(() => {})
  console.error(report.error)
  process.exitCode = 1
} finally {
  if (application) await application.close().catch(() => {})
  const { json, log } = evidence.render(report, output)
  await writeFile(path.join(outputDir, 'report.json'), json)
  await writeFile(path.join(outputDir, 'application.log'), log)
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
if (report.passed) console.log('Live target check passed')
