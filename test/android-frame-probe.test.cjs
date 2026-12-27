// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const load = require('./helpers/load-automation.cjs')
const { PerformanceHistory } = load('src/renderer/main/components/process/performanceHistory.ts')
const target = { pid: 123, user: '0', name: 'org.test.app:worker', uid: '10101', bundle: 'org.test.app' }
const baseline = { state: 'ok', start: '789', ticks: 10, hz: 100, uptime: 10, rss: 1024 }
const read = 'dumpsys gfxinfo 123 framestats'
const raw = (uptime, ...rows) => [
  'Applications Graphics Acceleration Info:', 'Uptime: ' + uptime + ' Realtime: 90000',
  '** Graphics info for pid 123 [org.test.app:worker] **',
  '---PROFILEDATA---', 'Flags,IntendedVsync,Vsync,FrameCompleted,',
  ...rows, '---PROFILEDATA---', '', 'SCRCPY_GFX_END', '',
].join('\n')

function fixture() {
  const state = { packages: 'package:org.test.app uid:10101', after: baseline, output: raw(10000), calls: [] }
  const controller = new AbortController()
  const { withFrameStats } = load('src/main/lib/devices/androidFrameProbe.ts', {
    './android': {}, './androidAppMetadata': {},
    './androidPerformance': { readProcessSample: async () => state.after },
    './androidShell': { readAndroidShell: async (_, command, limit, timeout, signal) => {
      state.calls.push(command)
      signal.throwIfAborted()
      if (command.startsWith('pm list packages -U --user 0;')) return state.packages + '\nSCRCPY_EXIT:0\n'
      return state.output
    } },
  })
  return Object.assign(state, { controller,
    sample: (overrides = {}) => withFrameStats({}, { ...target, ...overrides }, baseline, controller.signal) })
}

test('read-only probe verifies unique app ownership and process lifetime before accepting frames', async () => {
  const f = fixture()
  assert.equal((await f.sample()).frames.state, 'ok')
  assert.match(f.calls[1], /^dumpsys gfxinfo 123 framestats && printf /)
  assert.ok(f.calls.every(command => !/reset|settings|org.test|force-stop/.test(command)))
  f.packages += '\npackage:org.shared uid:10101'
  for (const selection of [{}, { bundle: 'org.unrelated' }, { pid: '123;exit' }, { uid: '9999' }])
    assert.equal((await f.sample(selection)).frames.state, 'unlinked')
  assert.equal(f.calls.filter(command => command.startsWith(read)).length, 1)
  f.packages = 'package:org.test.app uid:10101'
  f.after = { ...baseline, start: '790' }
  assert.deepEqual(await f.sample(), { state: 'changed' })
  for (const state of ['changed', 'gone']) {
    f.after = { state }
    assert.deepEqual(await f.sample(), { state })
  }
  f.after = { state: 'unavailable' }
  assert.equal((await f.sample()).frames.state, 'unavailable')
  f.controller.abort()
  await assert.rejects(f.sample(), { name: 'AbortError' })
})

test('permission and truncated responses preserve independent counters without app timing claims', async () => {
  const f = fixture()
  f.output = 'Permission Denial: requires android.permission.DUMP'
  assert.deepEqual(await f.sample(), { ...baseline, frames: { state: 'denied' } })
  f.output = raw(10000).split('SCRCPY_GFX_END')[0]
  assert.deepEqual(await f.sample(), { ...baseline, frames: { state: 'unavailable' } })
})

test('maps raw normal, long and mirror-only intervals without repeating cached frames', async () => {
  const f = fixture(), history = new PerformanceHistory()
  const rows = []
  let n = 0
  async function step(count, row) {
    if (row) rows.push(row)
    const time = 10000 + 2000*n++
    f.output = raw(time, ...rows)
    history.append(time, { ...await f.sample(), uptime: time/1000, draws: { stream: 'm', at: time, count } })
    return history.points[0]
  }
  assert.equal((await step(0, '0,9000000000,9000000000,9200000000,')).frames.state, 'baseline')
  const normal = await step(120, '0,11000000000,11000000000,11010000000,')
  assert.deepEqual(normal.frames, { state: 'ok', slow: 0, rows: [
    { start: '11000.0', end: '11010.0', duration: '10.0', slow: false },
  ] })
  assert.equal(normal.fps, 60)
  const slow = await step(240, '0,11995000000,11995000000,12121000000,')
  assert.deepEqual(slow.frames, { state: 'ok', slow: 1, rows: [
    { start: '11995.0', end: '12121.0', duration: '126.0', slow: true },
  ] })
  assert.equal(slow.fps, 60)
  const interrupted = await step(240, '0,15000000000,15000000000,15032000000,')
  assert.equal(interrupted.fps, 0)
  assert.equal(interrupted.frames.slow, 0, '32 ms is at the threshold')
  assert.equal((await step(240)).frames.state, 'idle')
  const independent = await step(240, '0,19000000000,19000000000,19032000001,')
  assert.equal(independent.frames.slow, 1)
  assert.equal(independent.frames.rows[0].duration, '32.000001')
})

test('a later window cannot hide a long frame from an earlier window in the same dump', () => {
  const history = new PerformanceHistory()
  const { parseFrameStats } = load('src/main/lib/devices/androidFrameStats.ts')
  const windowB = '0,10079000000,10079000000,10090000000,'
  const step = (time, ...rows) => {
    const dump = raw(time, ...rows).replace('SCRCPY_GFX_END', [
      'Window: B', '---PROFILEDATA---', 'Flags,IntendedVsync,Vsync,FrameCompleted,', windowB, '---PROFILEDATA---',
    ].join('\n'))
    history.append(time, { ...baseline, frames: parseFrameStats(dump, target) })
  }
  step(10000, '0,9980000000,9980000000,9990000000,')
  step(12000, '0,9990000000,9990000000,10080000000,', windowB)
  assert.deepEqual(history.points[0].frames, { state: 'ok', slow: 1, rows: [
    { start: '9990.0', end: '10080.0', duration: '90.0', slow: true },
    { start: '10079.0', end: '10090.0', duration: '11.0', slow: false },
  ] })
})

test('a stale frame from a previous dump, pauses, missing access and gaps cannot carry jank across intervals', () => {
  const history = new PerformanceHistory()
  const rows = [{ start: '9900000000', end: '10100000000' }]
  const step = (time, frames = { state: 'ok', uptime: time, rows }) => {
    history.append(time, { ...baseline, frames })
    return history.points[0].frames?.state
  }
  assert.equal(step(10000), 'baseline')
  assert.equal(step(12000), 'idle')
  assert.equal(step(14000, { state: 'denied' }), 'denied')
  assert.equal(step(16000), 'baseline')
  assert.equal(step(24000), 'gap')
  history.append(24500, { state: 'paused' })
  assert.equal(step(26000), 'baseline')
  assert.equal(step(28000, { state: 'ok', uptime: 22000, rows }), 'gap')
  assert.equal(history.append(30000, { ...baseline, start: '999', frames: { state: 'ok', uptime: 30000, rows } }), true)
  assert.equal(history.points[0].frames, undefined)
})
