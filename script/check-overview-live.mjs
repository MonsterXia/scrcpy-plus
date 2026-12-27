// Build first. One authorized phone on the existing HDC server is required.
// node script/check-overview-live.mjs <evidence-directory> [--all-stages]
// Real preload/IPC/handler/renderer; only an allowlisted transport proxy injects faults.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { runOverviewProbe, readOverview } from './lib/harmony-overview-session.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import zh from '../src/common/langs/zh-CN.json' with { type: 'json' }
import { overviewCommands } from './lib/harmony-discovery-proxy.mjs'
import { openDevicePicker } from './lib/harmony-target-probe.cjs'
import {
  readOverviewTarget, assertOverviewUi, overviewRefreshSelector,
} from './lib/harmony-overview-probe.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
assert.ok(process.argv[2], 'Pass an evidence directory')
assert.ok(!process.argv[3] || process.argv[3] === '--all-stages')
const output = path.resolve(process.argv[2])
const report = {
  startedAt: new Date().toISOString(),
  sourceCommit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim(),
  scope: 'Overview IPC and UI via the configured HDC server with synthetic errors and timeouts. Hardware not attested.',
  passed: false, successes: [], failures: [],
}

async function verify({ page, proxy, target }) {
  const requests = proxy.overviewRequests
  async function validateIpc() {
    const { details, evidence } = await readOverview(page, target, requests)
    report.successes.push(evidence)
    return details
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
}

try {
  await runOverviewProbe(report, { files: ['script/check-overview-live.mjs'] }, verify)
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
