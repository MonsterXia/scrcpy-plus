// Build first. One authorized phone on the existing HDC server is required.
// node script/check-overview-live.mjs <evidence-directory> [--all-stages]
// Real preload/IPC/handler/renderer; only an allowlisted transport proxy injects faults.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron as electron } from 'playwright-core'
import zh from '../src/common/langs/zh-CN.json' with { type: 'json' }
import { overviewCommands, runDiscoveryProbe } from './lib/harmony-discovery-proxy.mjs'
import { openDevicePicker } from './lib/harmony-target-probe.cjs'
import {
  routeOverviewRequests, readOverviewTarget, validateOverview, assertOverviewUi, overviewRefreshSelector,
} from './lib/harmony-overview-probe.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
assert.ok(process.argv[2], 'Pass an evidence directory')
assert.ok(!process.argv[3] || process.argv[3] === '--all-stages')
const output = path.resolve(process.argv[2])
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const report = {
  startedAt: new Date().toISOString(),
  sourceCommit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim(),
  scope: 'Real phone, full overview preload/IPC and UI; synthetic transport errors/stalls; no physical disconnection or device writes',
  passed: false, successes: [], failures: [],
}

async function verify(application, proxy) {
  const child = application.process()
  child.stdout?.resume()
  child.stderr?.resume()
  const page = await application.firstWindow({ timeout: 20_000 })
  page.setDefaultTimeout(25_000)
  await page.waitForURL('**/renderer/index.html')
  assert.ok(await realpath(fileURLToPath(page.url())) === await realpath(path.join(root, 'dist/renderer/index.html')))
  await page.locator('#panel-settings[aria-hidden="false"]').waitFor()
  const profile = await application.evaluate(({ app }) => app.getPath('userData'))
  assert.ok(await realpath(profile) === proxy.env.SCRCPY_PLUS_PROFILE)
  report.runtime = await application.evaluate(({ app }) => ({ packaged: app.isPackaged,
    electron: process.versions.electron, platform: process.platform, arch: process.arch }))
  await application.evaluate(routeOverviewRequests, {
    discoveryPort: Number(proxy.env.OHOS_HDC_SERVER_PORT), overviewPort: proxy.overviewPort,
  })
  await page.waitForFunction(async () => {
    const selected = await main.getMainStore('overviewTarget')
    const targets = await main.getMemStore('targets')
    return selected && targets?.some(device => device.key === selected.key && device.state === 'ready')
  }, null, { polling: 150, timeout: 20_000 })
  const target = await readOverviewTarget(page)
  const requests = proxy.overviewRequests
  async function validateIpc() {
    const start = Date.now()
    const before = requests.length
    const { direct, combined } = await page.evaluate(async ({ key, connectionGeneration }) => ({
      direct: await main.getHarmonyOverview(key),
      combined: await main.getDeviceOverview(key, connectionGeneration),
    }), target)
    assert.ok(combined)
    const checks = validateOverview(direct, combined)
    assert.deepEqual(requests.slice(before), [...overviewCommands, ...overviewCommands])
    report.successes.push({ elapsedMs: Date.now() - start, ...checks })
    return combined
  }
  let expected
  for (let i = 0; i < 3; i++) expected = await validateIpc()
  const initial = requests.length
  const { overview: panel } = await openDevicePicker(page)
  const refresh = panel.locator(overviewRefreshSelector)
  const alert = panel.getByRole('alert').getByText(zh.workspaceOverviewFailed, { exact: true })
  const toast = page.locator('.ui-notification-item:has(.ui-notification-error)').getByText(zh.commonErr, { exact: true })
  await assertOverviewUi(panel, target, expected)
  assert.deepEqual(requests.slice(initial), overviewCommands)
  await readOverviewTarget(page, target)
  report.initialUiValid = true
  for (const command of process.argv[3] ? overviewCommands : overviewCommands.slice(-2)) {
    for (const mode of ['error', 'stall']) {
      await toast.waitFor({ state: 'hidden' })
      const fault = { command, mode, hits: 0, closed: 0 }
      const before = requests.length
      proxy.inject(fault)
      const start = Date.now()
      await refresh.click()
      await toast.waitFor()
      const elapsedMs = Date.now() - start
      await alert.waitFor()
      report.lastClearedFields = await assertOverviewUi(panel, target)
      assert.ok(Object.values(report.lastClearedFields).every(Boolean))
      const until = Date.now() + 2000
      while (!fault.closed && Date.now() < until) await delay(20)
      assert.equal(fault.hits, 1)
      assert.equal(fault.closed, 1)
      if (mode === 'stall') assert.ok(elapsedMs >= (command.includes('hidumper') || command.includes('SP_daemon') ? 14_500 : 9_500))
      // A fault must stop exactly this overview read at the requested command.
      assert.deepEqual(requests.slice(before), overviewCommands.slice(0, overviewCommands.indexOf(command) + 1))
      proxy.inject()
      await readOverviewTarget(page, target)
      const retry = requests.length
      await refresh.click()
      await alert.waitFor({ state: 'hidden' })
      await assertOverviewUi(panel, target, expected)
      assert.deepEqual(requests.slice(retry), overviewCommands)
      expected = await validateIpc()
      await readOverviewTarget(page, target)
      report.failures.push({ stage: command.slice(6), mode, elapsedMs, cleared: true, closed: true, recovered: true, requestCount: fault.hits })
    }
  }
  report.pageErrorCount = (await page.pageErrors()).length
  assert.equal(report.pageErrorCount, 0)
}

try {
  report.hashes = {}
  for (const file of ['src/main/lib/hdc.ts', 'src/main/lib/hdc/finiteShell.ts',
    'src/main/lib/hdc/parameters.ts', 'src/renderer/main/components/overview/Overview.tsx',
    'src/main/lib/devices/index.ts', 'src/renderer/main/components/devices/deviceBrands.ts',
    'src/renderer/main/store/index.ts', 'src/preload/main.ts', 'script/lib/harmony-overview-probe.mjs',
    'script/lib/harmony-discovery-proxy.mjs', 'script/lib/harmony-target-probe.cjs', 'script/lib/live-probe-lifecycle.mjs',
    'dist/main/index.js', 'dist/preload/index.js', 'script/check-overview-live.mjs']) {
    report.hashes[file] = hash(await readFile(path.join(root, file)))
  }
  const rendererRoot = path.join(root, 'dist/renderer')
  for (const entry of await readdir(rendererRoot, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const file = path.join(entry.parentPath, entry.name)
    report.hashes[path.relative(root, file).replaceAll('\\', '/')] = hash(await readFile(file))
  }
  await runDiscoveryProbe(report, (profile, env) => electron.launch({
    executablePath: createRequire(import.meta.url)('electron'), env, timeout: 30_000,
    args: [path.join(root, 'dist'), `--user-data-dir=${profile}`],
  }), verify, 180_000, { overview: true })
  report.passed = true
} catch (error) {
  report.errorClass = ['AssertionError', 'TimeoutError', 'TypeError'].includes(error?.name) ? error.name : 'Error'
  report.failureLine = error?.stack?.match(/check-overview-live\.mjs:(\d+):/)?.[1]
  report.failure = 'Verification assertion or runtime operation failed; raw IPC and logs intentionally omitted'
  process.exitCode = 1
} finally {
  await mkdir(output, { recursive: true })
  await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report))
}
