// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { PerformanceHistory } = load('src/renderer/main/components/process/performanceHistory.ts')
const { timeAxis, trend } = load('src/renderer/main/components/process/performanceTrend.ts')
const target = { pid: 123, name: 'app.sample:worker', user: '10', uid: '1010020', generation: 1 }
const stat = '123 (worker ) thread) S 1 0 0 0 0 0 0 0 0 0 45 5 0 0 0 0 0 0 123456789 0 0 0'
const output = ['10', '100', '33.25 12.30', stat, 'Name: app.sample\nUid:\t1010020 1010020\nVmRSS:\t24576 kB\n',
  target.name, stat, '10']

function sample(parts, selection = target) {
  const adb = {}, controller = new AbortController()
  const { readProcessSample } = load('src/main/lib/devices/androidPerformance.ts', {
    './androidShell': { readAndroidShell: async (device, command, limit, timeout, signal) => {
      assert.equal(device, adb)
      assert.equal(signal, controller.signal)
      assert.equal(limit, 65536)
      assert.equal(timeout, 3000)
      assert.ok(!command.includes(selection.name))
      assert.equal(command.split('/proc/123/stat;').length, 3)
      assert.doesNotMatch(command, /am start|force-stop|scrcpy-server/)
      return parts.join('\n#\n')
    } },
  })
  return readProcessSample(adb, selection, controller.signal)
}

test('process counters require matching stat identities, UID, cmdline and current user', async () => {
  assert.deepEqual(await sample(output), {
    state: 'ok', start: '123456789', ticks: 50, hz: 100, uptime: 33.25, rss: 24576,
  })
  for (const [index, value, state] of [
    [0, '11', 'changed'], [7, '11', 'changed'], [6, stat.replace('123456789', '23456'), 'changed'],
    [3, stat.replace(' S ', ' Z '), 'gone'], [4, 'Uid: 10020', 'changed'], [5, 'app.sample', 'changed'],
    [4, 'Permission denied', 'unavailable'], [6, 'No such file or directory', 'gone'],
    [3, 'malformed', 'unavailable'], [5, '', 'unavailable'],
  ]) assert.equal((await sample(output.with(index, value))).state, state)
  assert.equal((await sample([])).state, 'unavailable')
  for (const pid of ['123', 0, 2 ** 32, 1.2, '123; pwd']) await assert.rejects(sample(output, { ...target, pid }), /Invalid/)
  const missing = await sample(output.with(4, 'Uid: 1010020').with(1, '').with(2, 'Permission denied'))
  assert.equal(missing.state, 'ok')
  assert.equal(missing.hz, undefined)
  assert.equal(missing.rss, undefined)
  assert.equal(missing.uptime, undefined)
})

function counters(n) {
  return { state: 'ok', start: '100', uptime: 10 + 2*n, ticks: 200 + n*250, hz: 100, rss: 24576,
    draws: { stream: 'mirror/1', at: 2000*n, count: 1 + n*48 } }
}

test('the time axis uses single-core CPU, resident MiB and real mirror draws independently', () => {
  const history = new PerformanceHistory()
  history.append(1000, counters(0))
  history.append(3000, counters(1))
  assert.deepEqual(history.points, [
    { time: 3000, state: 'ok', cpu: 125, memory: 24, fps: 24 },
    { time: 1000, state: 'baseline', memory: 24 },
  ])
  const still = counters(2)
  still.draws.count = 49
  history.append(5000, still)
  assert.equal(history.points[0].fps, 0)
  history.append(7000, { ...counters(3), draws: undefined })
  assert.equal(history.points[0].fps, undefined)
  assert.equal(history.points[0].cpu, 125)
  history.append(9000, counters(4))
  assert.equal(history.points[0].fps, undefined)
  const resumed = counters(5)
  resumed.draws.stream = 'mirror/2'
  history.append(11000, resumed)
  assert.equal(history.points[0].fps, undefined)
})

test('pause and missing data break deltas, PID reuse is terminal even after a pause', () => {
  const history = new PerformanceHistory()
  history.append(0, counters(0))
  for (const state of ['paused', 'unavailable']) {
    history.append(1000, { state })
    history.append(2000, counters(1))
    assert.equal(history.points[0].cpu, undefined)
    assert.equal(history.points[0].fps, undefined)
  }
  history.append(12000, counters(6))
  assert.deepEqual(history.points[0], { time: 12000, state: 'gap', memory: 24 })
  history.append(12500, { state: 'paused' })
  assert.equal(history.append(13000, { ...counters(7), start: '201' }), true)
  assert.deepEqual(history.points[0], { time: 13000, state: 'changed' })
  assert.equal(new PerformanceHistory().append(0, { state: 'gone' }), true)
})

test('a full day remains bounded and preserves missing CPU and RSS as gaps', () => {
  const history = new PerformanceHistory()
  for (let n = 0; n < 43200; n++) history.append(n*2000, counters(n))
  assert.equal(history.points.length, 120)
  assert.equal(history.points.at(-1).time, 43080*2000)
  history.append(86400000, { ...counters(43200), rss: undefined, hz: undefined })
  assert.deepEqual(history.points[0], { time: 86400000, state: 'ok', fps: 24 })
})

test('trends follow elapsed time, retain isolated zeros and break each missing series separately', () => {
  const points = [
    { time: 100, state: 'baseline', memory: 20 },
    { time: 1100, state: 'ok', cpu: 0, memory: 25, fps: 0 },
    { time: 3100, state: 'ok', cpu: 150, fps: 0 },
    { time: 4100, state: 'ok', memory: 0 },
    { time: 10100, state: 'gap', memory: 10 },
  ]
  const axis = timeAxis(points)
  assert.deepEqual(axis, [0, 10, 30, 40, 100])
  const cpu = trend(points, axis, 'cpu')
  assert.equal(cpu.peak, 150)
  assert.deepEqual(cpu.heights, [undefined, 95, 5, undefined, undefined])
  assert.equal(trend(points, axis, 'fps').peak, 0)
  const rss = trend(points, axis, 'memory')
  assert.equal(rss.peak, 25)
  assert.equal(rss.path, 'M0,23l0,0L10,5M40,95l0,0M100,59l0,0')
  assert.deepEqual(timeAxis([{ time: 1 }]), [50])
  assert.deepEqual(timeAxis([{ time: 2 }, { time: 1 }, { time: 4 }]), [0, 0, 100])
})

test('old peaks expire and a restarted run has independent baselines and no stale FPS', () => {
  const history = new PerformanceHistory()
  history.append(0, { ...counters(0), rss: 102400 })
  for (let n = 1; n <= 120; n++) history.append(n * 2000, counters(n))
  const points = history.points.slice().reverse()
  assert.equal(trend(points, timeAxis(points), 'memory').peak, 24)
  const restarted = new PerformanceHistory()
  restarted.append(250000, { ...counters(0), start: '202' })
  assert.deepEqual(trend(restarted.points, [50], 'fps'), { peak: undefined, heights: [undefined], path: '' })
})
