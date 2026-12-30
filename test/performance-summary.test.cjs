// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { summarize, readSummaries, checkedSummaries, compare } = load('src/renderer/main/components/process/performanceSummary.ts')

const app = { id: 'A', version: '1.0', model: 'Pixel', scenario: 'Scroll', bundle: 'org.test', process: 'org.test:ui' }
const other = { ...app, id: 'B', version: '2.0' }
function samples(values) {
  return [
    { time: 0, state: 'baseline', memory: 0 },
    ...values.map((cpu, i) => ({ state: 'ok', time: 2000 * (i + 1), cpu, memory: i + 1, fps: 0 })),
  ].reverse()
}

test('summaries use chronological halves, median and nearest-rank p95 without retaining raw samples', () => {
  const input = samples([10, 40, 20, 30])
  const report = summarize({ ...app, serial: 'private' }, input)
  assert.equal(report.count, 5)
  assert.equal(report.duration, 8000)
  assert.deepEqual(report.metrics.cpu, { n: 4, min: 10, median: 25, peak: 40, p95: 40, mean: 25,
    firstHalf: 25, secondHalf: 25 })
  assert.deepEqual(report.metrics.memory, { n: 5, min: 0, median: 2, peak: 4, p95: 4, mean: 2,
    firstHalf: 1, secondHalf: 3.5 })
  assert.equal(report.metrics.fps.n, 4)
  assert.equal(report.metrics.fps.mean, 0)
  assert.equal(input[0].time, 8000)
  assert.equal('serial' in report, false)
  assert.equal('points' in report, false)
  const long = summarize(app, samples(Array.from({ length: 20 }, (_, i) => 20 - i)))
  assert.equal(long.metrics.cpu.p95, 19)
  assert.equal(long.metrics.cpu.peak, 20)
  assert.equal(long.metrics.cpu.firstHalf, 15.5)
  assert.equal(long.metrics.cpu.secondHalf, 5.5)
})

test('signed differences use the first version as denominator and never divide by zero', () => {
  const a = summarize(app, samples([10, 20]))
  const b = summarize(other, samples([20, 40]))
  assert.deepEqual(compare(a, b, 'cpu'), { delta: 15, percent: 100 })
  assert.deepEqual(compare(b, a, 'cpu'), { delta: -15, percent: -50 })
  assert.deepEqual(compare(a, b, 'fps'), { delta: 0 })
  const zero = summarize(app, samples([0, 0]))
  assert.deepEqual(compare(zero, b, 'cpu'), { delta: 30 })
  assert.deepEqual(compare(b, zero, 'cpu'), { delta: -30, percent: -100 })
})

test('comparison requires equivalent conditions, sample counts and elapsed time', () => {
  const a = summarize(app, samples([10, 20]))
  const b = summarize(other, samples([20, 40]))
  for (const [reason, change] of [
    ['version', { version: a.version }], ['platform', { platform: 'ios' }], ['app', { bundle: 'different' }],
    ['app', { process: 'org.test:other' }], ['model', { model: 'Other' }], ['scenario', { scenario: 'Idle' }],
    ['method', { method: 'other' }], ['interval', { count: 4 }], ['interval', { duration: 4401 }],
  ]) assert.deepEqual(compare(a, { ...b, ...change }, 'cpu'), { reason })
  assert.equal(compare(a, { ...b, duration: 4400 }, 'cpu').delta, 15)
  assert.equal(compare({ ...b, duration: 4400 }, a, 'cpu').delta, -15)
})

test('holes are metric-specific, with no trend or difference across interrupted readings', () => {
  const points = samples([2, 4, 6])
  const a = summarize(app, points)
  const partial = summarize(other, samples([2, undefined, 6]))
  assert.deepEqual(partial.metrics.cpu, { n: 2, min: 2, median: 4, peak: 6, p95: 6, mean: 4 })
  assert.deepEqual(compare(a, partial, 'cpu'), { reason: 'samples' })
  assert.equal(compare(a, partial, 'memory').delta, 0)
  assert.deepEqual(compare(a, summarize(other, [{ time: 6200, state: 'paused' }, ...points]), 'cpu'),
    { delta: 0, percent: 0 })
  for (const change of [
    { state: 'paused' }, { state: 'unavailable' }, { state: 'gap' }, { time: 1500 }, { time: 5900, state: 'baseline' },
  ]) {
    const interrupted = summarize(other, points.with(1, { ...points[1], ...change }))
    assert.deepEqual(compare(a, interrupted, 'memory'), { reason: 'samples' })
  }
  for (const time of [9000, 9001]) {
    const later = points.with(0, { ...points[0], time })
    const result = compare(summarize(app, later), summarize(other, later), 'cpu')
    assert.deepEqual(result, time === 9000 ? { delta: 0, percent: 0 } : { reason: 'samples' })
  }
  const one = summarize(app, samples([4]))
  assert.deepEqual(compare(one, summarize(other, samples([10])), 'cpu'), { reason: 'samples' })
  assert.deepEqual(summarize(app, samples([NaN, Infinity, -2])).metrics.cpu, { n: 0 })
  assert.deepEqual(readSummaries([a, partial]), [a, partial])
})

test('history restores a bounded whitelist, preserving decimals, deletions and detached snapshots', () => {
  const a = summarize(app, samples(Array(119).fill(0.1)))
  const b = summarize(other, samples([0, 0.1, 0.2]))
  const raw = JSON.parse(JSON.stringify([a, b]))
  raw[0].secret = 'discard'
  raw[0].metrics.memory.raw = [3]
  raw[0].metrics.other = {}
  const restored = readSummaries(raw)
  assert.deepEqual(restored, [a, b])
  const mixed = summarize(other, samples(Array.from({ length: 119 }, (_, i) => (i * 7 % 19) / 13)))
  assert.deepEqual(readSummaries(JSON.parse(JSON.stringify([mixed]))), [mixed])
  raw[0].metrics.cpu.n = 1
  assert.deepEqual(restored[0], a)
  assert.deepEqual(readSummaries(JSON.parse(JSON.stringify(restored.filter(item => item.id !== 'A')))), [b])
  const many = Array.from({ length: 23 }, (_, i) => ({ ...a, id: 'saved-' + i }))
  assert.deepEqual(readSummaries([a, a, ...many]), [a, ...many.slice(0, 19)])
})

test('invalid persisted conditions, counters and distributions cannot produce comparisons', () => {
  const saved = summarize(app, samples([1, 2, 3]))
  const bad = [
    { version: '  ' }, { model: 'm'.repeat(81) }, { scenario: 1 }, { bundle: 'b'.repeat(513) }, { process: '' },
    { id: null }, { platform: 'ios' }, { method: 'v2' }, { count: 121 }, { duration: -1 }, { metrics: null },
  ].map(change => ({ ...saved, ...change }))
  for (const change of [
    { n: 0 }, { n: -1 }, { n: 5 }, { n: 1.5 }, { min: -1 }, { peak: 1 }, { median: 99 },
    { mean: null }, { mean: 2.5 }, { p95: Infinity }, { secondHalf: NaN }, { firstHalf: undefined },
  ]) bad.push({ ...saved, metrics: { ...saved.metrics, cpu: { ...saved.metrics.cpu, ...change } } })
  assert.deepEqual(readSummaries({ bogus: true }), [])
  assert.deepEqual(readSummaries([null, 'bogus', [], ...bad]), [])
  assert.deepEqual(readSummaries([...bad, saved]), [saved])
  assert.deepEqual(checkedSummaries([saved]), [saved])
  assert.deepEqual(checkedSummaries(undefined), [])
  assert.equal(checkedSummaries([saved, ...bad]), undefined)
  assert.equal(checkedSummaries([saved, saved]), undefined)
})
