// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const folder = 'src/renderer/main/components/devices/'
const { runSeries, sampleTrack } = load(folder + 'runPerformance.ts')
const axis = { start: 1000, end: 11000 }
const item = (index, start, end) => ({ index, start, end, state: 'ok' })
const steps = [item(1, 1200, 2100), item(3, 2500, 4999), item(4, 6000, 7600), item(5, 7601, 10100)]
const event = ({ index, start, end }) => ({
  step: { index, action: 'pause', ok: true }, span: { start, end }, state: 'wait', kind: 'step',
})
const events = [
  { kind: 'queue', span: { start: 1000, end: 1200 } }, event(steps[0]),
  { kind: 'step', state: 'skipped', step: { index: 2, reason: 'platform-mismatch' }, span: { start: 2500, end: 2500 } },
  ...steps.slice(1).map(event), { kind: 'finish' },
]
const ok = (time, end, rss, ticks, uptime, start = '9') => ({
  time, end, sample: { state: 'ok', start, rss: 1024 * rss, ticks, hz: 100, uptime },
})
const stop = (state, time) => ({ time, end: time + 100, sample: { state } })
const row = {
  runId: 42, device: 'android:a', bundle: 'org.app', process: { name: 'org.app:ui', pid: 71 }, steps,
  samples: [ok(1200, 1300, 10, 0, 1), ok(3200, 4000, 40, 80, 3), stop('unavailable', 6100), ok(8500, 8800, 12, 400, 9)],
}

test('only the same run and unambiguous device can contribute to the selected track', () => {
  const other = { ...row, device: 'android:b' }
  assert.equal(runSeries([row, other], 42, other.device), other)
  assert.equal(runSeries([row, other], 42, row.device), row)
  assert.equal(runSeries([row], 43, row.device), undefined)
  assert.equal(runSeries([row, row], 42, row.device), undefined)
  assert.equal(runSeries([row, other], 42, 'ios:a'), undefined)
})

test('the joint axis uses read midpoints, retains explicit gaps and links a peak to its original step', () => {
  const track = sampleTrack(row, events, axis)
  assert.deepEqual(track.axis, [2.5, 26, 51.5, 76.5])
  assert.deepEqual(events.map((_, index) => track.cursor(index)), [-1, 0, -1, 1, 2, 3, -1])
  assert.equal(track.event(1), 3)
  assert.equal(track.event(2), undefined)
  const ordered = [...track.points].reverse()
  assert.deepEqual(ordered.map(p => p.cpu), [undefined, 40, undefined, undefined])
  assert.deepEqual(ordered.map(p => p.memory), [10, 40, undefined, 12])
  assert.equal(track.event(3), 5)
  assert.equal(sampleTrack({ ...row, samples: [] }, events, axis).cursor(3), -1)
})

test('exit, foreground switch or PID reuse permanently cuts attribution, even with a late result', () => {
  for (const final of [stop('gone', 3200), stop('changed', 3200), ok(3200, 3400, 1000, 30, 3, 'new')]) {
    const track = sampleTrack({ ...row, samples: [row.samples[0], final, row.samples[3]] }, events, axis)
    assert.equal(track.points.length, 2)
    assert.ok(['changed', 'gone'].includes(track.points[0].state))
    assert.equal(track.points[0].memory, undefined)
    assert.equal(track.event(1), undefined)
    assert.equal(track.cursor(5), -1)
  }
})

test('a midpoint shared by adjacent steps is visible but not attributed', () => {
  const pair = [item(1, 1200, 2200), item(2, 2200, 4000)]
  const track = sampleTrack({ ...row, steps: pair, samples: [ok(2000, 2400, 123, 1, 1)] }, pair.map(event), axis)
  assert.equal(track.points[0].memory, 123)
  assert.equal(track.event(0), undefined)
  assert.equal(track.cursor(0), -1)
  assert.equal(track.cursor(1), -1)
})

test('a foreground change during the same step does not hide its earlier valid reading', () => {
  const track = sampleTrack({ ...row, samples: [row.samples[0], row.samples[1], stop('changed', 4200)] }, events, axis)
  assert.equal(track.event(2), undefined)
  assert.equal(track.cursor(3), 1)
})

test('step selection moves the read window and the peak button returns to the right event without device IPC', async t => {
  const { React, setup, load } = require('./helpers/workspace-renderer.cjs')
  const createRoot = setup()
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  t.after(() => React.act(async () => root.unmount()))
  const language = { 'common/util': { t: (key, args) => key + (args ? JSON.stringify(args) : '') } }
  const { RunMetrics } = load(folder + 'RunMetrics.tsx', language)
  const calls = []
  const select = (cursor, event) => calls.push([cursor, event])
  const render = (index, cursor, series = row) => React.act(async () => root.render(
    React.createElement(RunMetrics, { series, events, index, cursor, axis, select })))
  const find = selector => document.querySelector(selector)
  const read = metric => find('[data-reading="' + metric + '"]').textContent
  await render(1)
  assert.equal(read('memory'), '10.0')
  assert.equal(read('cpu'), '—')
  assert.match(document.body.textContent, /org.app:ui/)
  assert.match(document.body.textContent, /71/)
  assert.equal(document.querySelectorAll('svg [data-step-marker="1"]').length, 3)
  await React.act(async () => find('button[data-peak="memory"]').click())
  assert.deepEqual(calls, [[1, 3]])
  await render(3, 1)
  assert.equal(read('memory'), '40.0')
  assert.equal(read('cpu'), '40.0')
  assert.equal(read('fps'), '—')
  assert.match(document.body.textContent, /"error":400/)
  assert.match(document.body.textContent, /"offset":"-1399"/)
  assert.equal(document.querySelectorAll('svg [data-step-marker="3"]').length, 3)
  await render(4)
  assert.equal(read('memory'), '—')
  assert.match(document.body.textContent, /processSampleUnavailable/)
  await render(2)
  assert.equal(read('memory'), '—')
  assert.equal(find('[data-step-marker]'), null)
  await render(5, undefined, { ...row, samples: [row.samples[0], stop('changed', 3200)], foregroundChanged: true })
  assert.match(document.body.textContent, /runPerfSwitch/)
  assert.equal(read('memory'), '—')
  assert.equal(calls.length, 1)
})

test('a delayed read in a step gap cannot be assigned by proximity, and clocks must agree', () => {
  const series = samples => sampleTrack({ ...row, samples }, events, axis)
  const gap = series([ok(4800, 6100, 99, 0, 5)])
  assert.equal(gap.event(0), undefined)
  assert.equal(gap.cursor(3), -1)
  assert.equal(gap.cursor(4), -1)
  const shifted = sampleTrack({ ...row, steps: [item(1, 1200, 2101)] }, events, axis)
  assert.equal(shifted.event(0), undefined)
  assert.equal(shifted.cursor(1), -1)
  for (const bad of [ok(0, 1000, 99), ok(1700, 1550, 99), ok(10200, 11200, 99), ok(1230, 1260, 99)]) {
    const track = series([row.samples[0], bad, row.samples[3]])
    assert.ok(track.invalid)
    assert.equal(track.points.length, 1)
    assert.equal(track.cursor(5), -1)
  }
})
