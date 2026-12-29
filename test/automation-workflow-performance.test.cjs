// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fixture = require('./helpers/workflow-fixture.cjs')

const a = 'android:one', b = 'android:two'
const step = { action: 'assert_app', name: 'org.example' }
const target = { generation: 2, name: 'worker', pid: 7, uid: '10010', user: '0' }
const select = device => ({ device, attachment: 1, bundle: 'org.sample', start: '120', target })
const ok = (ticks = 25, generation = 3) => ({
  bundle: 'org.sample', target: { ...target, generation },
  sample: { state: 'ok', start: '120', ticks, rss: 4500 },
})
const flush = () => new Promise(resolve => setImmediate(resolve))

function setup(keys, read, observe = () => step.name) {
  const runs = []
  let saved
  const f = fixture(keys, async (op, key) => {
    if (op === 'apps.top') return { name: await observe(key) }
  }, undefined, {
    getForUpdate: () => saved, set: (_, data) => { saved = data },
  }, undefined, undefined, () => {
    const run = { reads: [], stops: [], closed: 0 }
    runs.push(run)
    return {
      async request(input) {
        if (input.command === 'stop') run.stops.push(input.id)
        else {
          run.reads.push(input)
          return read(input, runs.length)
        }
      },
      async close() { run.closed++ },
    }
  })
  return { ...f, runs, history: () => saved }
}

test('parallel devices keep separate steps and samples, retry replaces only its own run and history contains no counters', async () => {
  let attempt = 0
  const f = setup([a, b], ({ key }, n) => ok(key === a ? 20 : n), key =>
    key === b && ++attempt === 2 ? 'org.other' : step.name)
  await f.handle({ command: 'set-history-limit', limit: 20 })
  const first = await f.run([step, step, step], { performance: [select(a), select(b)] })
  const { runInfo, performance: [one, two] } = first
  for (const series of [one, two]) assert.deepEqual(series.process, { pid: target.pid, name: target.name })
  assert.deepEqual(first.report.results.map(r => r.passed), [true, false])
  assert.deepEqual([one, two].map(r => [r.device, r.runId, r.samples[0].sample.ticks]),
    [[a, runInfo.id, 20], [b, runInfo.id, 1]])
  assert.deepEqual(one.steps.map(s => s.state), ['ok', 'ok', 'ok'])
  assert.deepEqual(two.steps.map(s => [s.index, s.state]), [[1, 'ok'], [2, 'failed']])
  assert.ok(two.steps.every(s => s.start <= s.end))
  const retry = await f.run([step, step, step], { retryOf: runInfo.id, devices: [b], performance: [select(b)] })
  assert.equal(retry.report.passed, true)
  assert.equal(retry.performance.length, 1)
  assert.equal(retry.performance[0].runId, retry.runInfo.id)
  assert.notEqual(retry.runInfo.id, runInfo.id)
  assert.equal(retry.performance[0].samples[0].sample.ticks, 2)
  assert.equal(two.samples[0].sample.ticks, 1)
  assert.equal(f.history().entries.length, 2)
  assert.doesNotMatch(JSON.stringify([f.history(), first.report, retry.report]), /org.sample|performance|ticks|rss/)
  assert.deepEqual(f.runs.map(r => r.reads.map(q => [q.key, q.attachment])), [[[a, 1], [b, 1]], [[b, 1]]])
  assert.equal(new Set(f.runs.flatMap(r => r.stops)).size, 3)
  for (const r of f.runs) {
    assert.deepEqual(r.stops.sort(), r.reads.map(q => q.id).sort())
    assert.equal(r.closed, 1)
  }
})

test('disconnect and permission gaps do not interrupt the other sampler or change any step verdict', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  const finish = Promise.withResolvers()
  let n = 0
  const f = setup([a, b], ({ key }) => {
    if (key === a) return { sample: { state: 'changed' } }
    if (++n === 2) throw Error('permission denied')
    return ok(n)
  }, () => finish.promise)
  const pending = f.run([step], { performance: [select(a), select(b)] })
  await flush()
  assert.deepEqual(f.runs[0].stops, [f.runs[0].reads[0].id])
  t.mock.timers.tick(2000)
  await flush()
  t.mock.timers.tick(2000)
  await flush()
  finish.resolve(step.name)
  const result = await pending
  assert.equal(result.report.passed, true)
  const [one, two] = result.performance
  assert.deepEqual(one.samples.map(s => s.sample.state), ['changed'])
  assert.deepEqual(two.samples.map(s => [s.time, s.end, s.sample.state]), [
    [1000, 1000, 'ok'], [3000, 3000, 'unavailable'], [5000, 5000, 'ok'],
  ])
  assert.deepEqual(two.steps, [{ index: 1, start: 1000, end: 5000, state: 'ok' }])
  t.mock.timers.tick(5000)
  assert.equal(f.runs[0].reads.length, 4)
  assert.equal(f.runs[0].stops.length, 2)
})

test('a different app, process, PID start time or in-run lease ends the series even if access is lost', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  for (const replacement of [
    { bundle: 'org.other', sample: { state: 'unavailable' } },
    { ...ok(), target: { ...target, generation: 3, pid: 77 } },
    { ...ok(), sample: { ...ok().sample, start: '123' } },
    ok(99, 4),
  ]) {
    const finish = Promise.withResolvers()
    let n = 0
    const f = setup([a], () => ++n === 1 ? ok() : replacement, () => finish.promise)
    const pending = f.run([step], { performance: [select(a)] })
    await flush()
    t.mock.timers.tick(2000)
    await flush()
    assert.equal(f.runs[0].stops.length, 1)
    t.mock.timers.tick(2000)
    await flush()
    finish.resolve(step.name)
    const result = await pending
    assert.equal(result.report.passed, true)
    assert.deepEqual(result.performance[0].samples.map(s => s.sample), [ok().sample, { state: 'changed' }])
    assert.equal(!!result.performance[0].foregroundChanged, replacement.bundle === 'org.other')
    assert.equal(n, 2)
  }
})

test('cancellation stops only active reads immediately and ignores late replies and queued devices', async () => {
  const reading = Promise.withResolvers(), finish = Promise.withResolvers()
  const f = setup([a, b], () => reading.promise, () => finish.promise)
  const pending = f.run([step], { parallelism: 1, performance: [select(a), select(b)] })
  await flush()
  await f.cancel()
  const [run] = f.runs
  assert.deepEqual(run.stops, [run.reads[0].id])
  finish.resolve(step.name)
  const result = await pending
  assert.deepEqual(result.performance.map(r => r.steps[0].state), ['cancelled', 'cancelled'])
  assert.deepEqual(result.report.results.map(r => r.steps[0].code), ['CANCELLED', 'CANCELLED'])
  assert.equal(run.reads.length, 1)
  assert.equal(run.closed, 1)
  const saved = structuredClone(result.performance)
  reading.resolve({ bundle: 'another.app', sample: { state: 'unavailable' } })
  await flush()
  assert.deepEqual(result.performance, saved)
  assert.deepEqual(result.performance.map(r => r.samples), [[], []])
  assert.equal(run.stops.length, 1)
})

test('no sampling by default, on unselected devices or for platform-excluded steps', async () => {
  const f = setup([a, b], () => ok())
  const plain = await f.run([step])
  assert.equal(plain.performance, undefined)
  assert.equal(f.runs.length, 0)
  const scoped = await f.run([{ ...step, platform: 'ios' }], { performance: [select(a)] })
  assert.deepEqual(scoped.performance, [])
  assert.deepEqual(f.runs[0].reads, [])
  const selected = await f.run([{ ...step, platform: 'ios' }, step], { performance: [select(b)] })
  assert.deepEqual(selected.performance.map(r => r.steps.map(s => s.index)), [[2]])
  assert.deepEqual(f.runs[1].reads.map(q => q.key), [b])
})

test('invalid or unrelated selections cannot start a workflow, sample a device or open an extra handle', async () => {
  const f = setup([a, b, 'ios:three'], () => ok())
  const one = select(a)
  for (const performance of [
    null, {}, [{}], [one, one], [select('android:other')], [select('ios:three')], [{ ...one, attachment: 0 }],
    [{ ...one, target: { ...target, uid: '100010' } }], [{ ...one, start: '-1' }],
    [{ ...one, id: 'another-monitor' }], [{ ...one, target: { ...target, pid: 1.5 } }],
  ]) assert.equal((await f.run([step], { performance })).error, 'INVALID_ARGUMENT')
  assert.deepEqual(f.calls, [])
  assert.deepEqual(f.runs, [])
})
