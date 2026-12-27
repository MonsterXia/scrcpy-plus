// Build first. Requires a human USB unplug/replug and one authorized device.
// node script/check-overview-physical-idle.mjs <evidence-directory> [idle-seconds]
// No synthetic transport faults, device writes, application queries or raw logs.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { performance } from 'node:perf_hooks'
import { overviewCommands } from './lib/harmony-discovery-proxy.mjs'
import { createOverviewActivity, idleActivity } from './lib/harmony-overview-idle.mjs'
import { runOverviewProbe, readOverview } from './lib/harmony-overview-session.mjs'
import { readOverviewTarget, overviewRefreshSelector, assertOverviewUi } from './lib/harmony-overview-probe.mjs'
import {
  openDevicePicker, waitForSelection, isReady, isDisconnected, isReconnected, assertConnected,
} from './lib/harmony-target-probe.cjs'

assert.ok(process.argv[2], 'Pass an evidence directory')
const idleSeconds = Number(process.argv[3] || 600)
assert.ok(Number.isInteger(idleSeconds) && idleSeconds >= 60 && idleSeconds <= 3600)
const root = fileURLToPath(new URL('..', import.meta.url))
const output = path.resolve(process.argv[2])
const report = { startedAt: new Date().toISOString(), idleRequestedSeconds: idleSeconds,
  sourceCommit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim(),
  scope: 'Reconnect, overview and measured idle via the configured HDC server. Physical USB activity not attested.',
  passed: false, reads: [], resources: [], observedErrorCategories: [], phaseTimeline: [] }
const traceStart = performance.now()
const activity = createOverviewActivity(report, traceStart)

async function phase(name) {
  report.phase = name
  report.phaseTimeline.push({ phase: name, elapsedMs: Math.round(performance.now() - traceStart) })
  await writeFile(path.join(output, 'progress.json'), JSON.stringify({ phase: name, at: new Date().toISOString() }) + '\n')
  console.log(name)
}

const classifyOutput = chunk => {
  // Classify in memory only; never retain a raw log line or IPC argument.
  const text = chunk.toString()
  for (const match of text.matchAll(/HDC (?:parameter|device information|memory|screen) command failed|HDC_COMMAND_(?:TIMEOUT|ABORTED|PROTOCOL) during (?:connect|handshake|ready|send|read)/g)) {
    report.observedErrorCategories.push({ phase: report.phase || 'startup', category: match[0] })
  }
}

async function verify({ application, page, proxy, target }) {
  assert.ok(!target.key.includes(':') && (!target.transport || target.transport === 'usb'))
  const requests = proxy.overviewRequests
  page.setDefaultTimeout(65_000)
  await page.evaluate(() => {
    window.targetChangeCount = 0
    main.on('changeTarget', () => window.targetChangeCount++)
  })

  async function read(phaseName, current) {
    const start = performance.now()
    try {
      const { details, evidence } = await readOverview(page, current, requests)
      assert.ok(current.key === target.key)
      report.reads.push({ phase: phaseName, ok: true, sameDevice: true,
        descriptiveValid: evidence.descriptiveFields, ...evidence })
      return details
    } catch (error) {
      const category = String(error?.message || '').match(/HDC (?:parameter|device information|memory|screen) command failed|HDC_COMMAND_(?:TIMEOUT|ABORTED|PROTOCOL) during (?:connect|handshake|ready|send|read)|ECONNRESET|ECONNREFUSED|EPIPE/)?.[0]
      report.reads.push({ phase: phaseName, ok: false, elapsedMs: Math.round(performance.now() - start),
        category: category || 'unknown-read-error' })
      throw error
    }
  }

  // Reject a stale generation before sending any detail command, including
  // after the same device has returned on a different connection.
  async function rejectOriginal(reason) {
    const before = requests.length
    const rejected = await page.evaluate(async ({ key, connectionGeneration, reason }) => {
      try { await main.getDeviceOverview(key, connectionGeneration); return false }
      catch (error) { return String(error?.message).includes(reason) }
    }, { key: target.key, connectionGeneration: target.connectionGeneration, reason })
    assert.ok(rejected)
    assert.equal(requests.length, before)
  }

  let details = await read('before-unplug', target)
  const initialRead = requests.length
  const { overview: panel, picker } = await openDevicePicker(page)
  const refresh = panel.locator(overviewRefreshSelector)
  async function refreshUi(current) {
    const before = requests.length
    await refresh.click()
    // A quick response can finish before Playwright observes a disabled button.
    // Use the five real requests to distinguish a refresh from the old view.
    const until = performance.now() + 65_000
    while (requests.length === before && performance.now() < until) await delay(25)
    await assertOverviewUi(panel, current, details)
    assert.deepEqual(requests.slice(before), overviewCommands)
  }

  await assertOverviewUi(panel, target, details)
  assert.deepEqual(requests.slice(initialRead), overviewCommands)
  const initial = await waitForSelection(picker, isReady)
  initial.ipcTargets = await page.evaluate(() => main.getHarmonyTargets())
  assertConnected(initial)
  assert.equal(initial.select.deviceCount, 1)
  await readOverviewTarget(page, target)
  await phase('READY_UNPLUG_USB')

  const disconnected = await waitForSelection(picker, isDisconnected, 300_000)
  assert.equal(await page.evaluate(async () => (await main.getHarmonyTargets()).length), 0)
  await panel.locator('[data-overview-field]').first().waitFor({ state: 'detached' })
  report.disconnected = { selectionCleared: true, oldDetailsRemoved: true,
    ipcTargetsEmpty: true, changeEvents: disconnected.events - initial.events }
  await rejectOriginal('Device unavailable')
  const rejected = await page.evaluate(async key => {
    const start = performance.now()
    try { await main.getHarmonyOverview(key); return { rejected: false } }
    catch { return { rejected: true, elapsedMs: Math.round(performance.now() - start) } }
  }, target.key)
  report.disconnectedOverview = rejected
  assert.ok(rejected.rejected && rejected.elapsedMs < 12_500)

  const reconnectRead = requests.length
  await phase('DISCONNECTED_VERIFIED_RECONNECT_USB')
  const reconnected = await waitForSelection(picker, state => isReconnected(state, initial), 300_000)
  reconnected.ipcTargets = await page.evaluate(() => main.getHarmonyTargets())
  assertConnected(reconnected, initial)
  assert.equal(reconnected.select.deviceCount, 1)
  const current = await readOverviewTarget(page, reconnected.ipcTargets[0])
  await phase('RECONNECTED_VERIFYING_AUTOMATIC_UI')
  // Let the remounted summary finish before starting another overview read.
  // Only an explicit load failure can be recovered by a manual retry.
  const failed = panel.getByRole('alert')
  await panel.locator(overviewRefreshSelector + ':enabled').waitFor()
  await panel.locator('section[aria-busy="false"] [data-overview-field="memory"]').waitFor()
  const manualRefreshUsed = await failed.isVisible()
  if (manualRefreshUsed) {
    report.automaticUiState = await assertOverviewUi(panel, current)
    await phase('RECONNECTED_MANUAL_REFRESH')
    await refreshUi(current)
  } else {
    await assertOverviewUi(panel, current, details)
    assert.deepEqual(requests.slice(reconnectRead), overviewCommands)
  }
  await rejectOriginal('Device connection changed')
  details = await read('after-reconnect', current)
  await assertOverviewUi(panel, current, details)
  report.reconnected = { sameDevice: true, newGeneration: true, oldGenerationRejected: true,
    changeEvents: reconnected.events - disconnected.events,
    automaticUiRecovered: !manualRefreshUsed, manualRefreshUsed }

  await delay(5000)
  await readOverviewTarget(page, current)
  await assertOverviewUi(panel, current, details)
  const before = activity.sample()
  const idleStart = performance.now()
  await phase('IDLE_STARTED')
  const sample = async () => {
    const metrics = await application.evaluate(({ app }) => app.getAppMetrics().map(({ type, cpu, memory }) => ({
      type, cpuPercent: cpu.percentCPUUsage, workingSetKiB: memory.workingSetSize,
      ...(typeof memory.privateBytes === 'number' ? { privateKiB: memory.privateBytes } : {}),
    })))
    const now = activity.sample()
    report.resources.push({ elapsedMs: Math.round(performance.now() - idleStart),
      trackerPollCount: now.trackerPolls - before.trackerPolls,
      proxySocketCount: now.sockets, processes: metrics })
  }
  await sample()
  const end = idleStart + idleSeconds * 1000
  while (performance.now() < end) {
    await delay(Math.max(1, Math.min(30_000, Math.ceil(end - performance.now()))))
    await sample()
  }
  report.idleElapsedMs = Math.round(performance.now() - idleStart)
  assert.ok(report.idleElapsedMs >= idleSeconds * 1000)
  Object.assign(report, idleActivity(before, activity.sample()))
  assert.ok(report.idleTrackerPolls > 0)
  assert.equal(report.idleTrackerRestarts, 0)
  assert.equal(report.idleOperationCountsUnchanged, true)

  await phase('IDLE_FINISHED_VERIFYING')
  await readOverviewTarget(page, current)
  details = await read('after-idle', current)
  await refreshUi(current)
  details = await read('after-idle-refresh', current)
  await assertOverviewUi(panel, current, details)
  await readOverviewTarget(page, current)
  report.afterIdleUiRecovered = true
}

try {
  await mkdir(output, { recursive: true })
  await runOverviewProbe(report, {
    files: ['script/check-overview-physical-idle.mjs', 'script/lib/harmony-overview-idle.mjs',
      'script/lib/hdc-response-summary.mjs', 'script/lib/hdc-response-trace.mjs'],
    timeoutMs: (idleSeconds + 900) * 1000, observe: activity.observe, onOutput: classifyOutput,
  }, verify)
  assert.equal(activity.sample().sockets, 0)
  await phase('PASSED')
  report.passed = true
} catch (error) {
  report.errorClass = ['AssertionError', 'TimeoutError', 'TypeError'].includes(error?.name) ? error.name : 'Error'
  report.failureLine = error?.stack?.match(/check-overview-physical-idle\.mjs:(\d+):/)?.[1]
  report.failure = 'Verification assertion or runtime operation failed. Private values and raw errors omitted.'
  process.exitCode = 1
} finally {
  await mkdir(output, { recursive: true })
  await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify({ passed: report.passed, phase: report.phase, reads: report.reads,
    disconnected: report.disconnected, disconnectedOverview: report.disconnectedOverview,
    reconnected: report.reconnected, idleElapsedMs: report.idleElapsedMs,
    idleOperationCountsUnchanged: report.idleOperationCountsUnchanged,
    idleTrackerPolls: report.idleTrackerPolls, idleTrackerRestarts: report.idleTrackerRestarts,
    idleDiscoveryReads: report.idleDiscoveryReads, errorClass: report.errorClass,
    failureLine: report.failureLine, pageErrorCount: report.pageErrorCount, blockedCommandCount: report.blockedCommandCount }))
}
