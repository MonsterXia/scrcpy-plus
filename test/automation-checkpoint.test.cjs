// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setTimeout: delay } = require('node:timers/promises')
const { PNG } = require('pngjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const keys = ['ios:first', 'android:second', 'harmony:third']
const steps = Array.from({ length: 3 }, () => ({ action: 'assert_app', name: 'org.demo' }))

function setup(mode) {
  const reads = [], progress = new Map(), started = Promise.withResolvers()
  const desk = fixture(keys, async (op, key) => {
    if (op !== 'apps.top') return
    const i = keys.indexOf(key)
    const index = (progress.get(key) || 0) + 1
    progress.set(key, index)
    await delay([25, 1, 10][i])
    const fail = (mode === 'earlier' && i === 1 && index === 1) || (mode === 'failure' && i === 2 && index === 2)
    return { name: fail ? 'other' : 'org.demo' }
  }, async (id, context) => {
    const index = keys.indexOf(id)
    reads.push([id, progress.get(id)])
    started.resolve()
    if (mode === 'cancel') await new Promise(resolve => context.signal.addEventListener('abort', resolve, { once: true }))
    if (mode === 'error' && index === 1) throw Error('No image')
    if (mode === 'timeout' && index === 1) context.deadline = Date.now() - 1
    const metadata = { width: index + 1, height: 4, sequence: 2, rotation: 0, generation: 1, capturedAt: Date.now() }
    const image = new PNG({ ...metadata })
    image.data.fill(index + 1)
    return { metadata, png: PNG.sync.write(image) }
  })
  return { ...desk, reads, started }
}

for (const mode of ['normal', 'earlier', 'failure', 'error', 'timeout', 'cancel']) {
  test('three asynchronous devices capture only their successful checkpoint: ' + mode, async () => {
    const { run, reads, started, calls, cancel } = setup(mode)
    const start = Date.now()
    const task = run(steps, { checkpoint: 2, parallelism: 3 })
    if (mode === 'cancel') {
      await started.promise
      await cancel()
    }
    const { report, checkpoint } = await task
    assert.deepEqual(structuredClone(checkpoint), checkpoint)
    assert.equal(checkpoint.index, 2)
    assert.deepEqual(checkpoint.frames.map(f => f.device), keys)
    assert.ok(checkpoint.runId)
    assert.equal(report.passed, ['normal', 'error', 'timeout'].includes(mode))
    assert.doesNotMatch(JSON.stringify(report), /png|checkpoint|metadata|variables/)
    for (const [i, { device, shot }] of checkpoint.frames.entries()) {
      const status = mode === 'cancel' ? 'cancelled' : mode === 'earlier' && i === 1 ? 'missed' :
        mode === 'failure' && i === 2 ? 'failed' : mode === 'error' && i === 1 ? 'unavailable' :
        mode === 'timeout' && i === 1 ? 'timeout' : 'captured'
      assert.equal(shot.status, status)
      if (status === 'captured') {
        assert.equal(PNG.sync.read(Buffer.from(shot.png)).data[0], i + 1)
        assert.ok(shot.metadata.capturedAt >= start)
        assert.deepEqual(reads.filter(([key]) => key === device), [[device, 2]])
      }
      if (['missed', 'failed'].includes(status)) assert.ok(!reads.some(([key]) => key === device))
      assert.equal(calls.filter(([op, key]) => key === device && op === 'sessions.release').length, 1)
    }
    assert.ok(!calls.some(([op]) => op.startsWith('input.')))
  })
}

for (const index of [1, 2]) {
  test('stopping failure diagnostics preserves the earlier verdict at checkpoint ' + index, async () => {
    const started = Promise.withResolvers()
    const { run, cancel } = fixture([keys[1]], async (op, _key, _params, c) => {
      if (op === 'apps.top') return { name: 'wrong' }
      if (op === 'screen.capture') {
        started.resolve()
        await new Promise(resolve => c.signal.addEventListener('abort', resolve, { once: true }))
      }
    }, assert.fail)
    const task = run(steps, { checkpoint: index, captureFailures: true })
    await started.promise
    await cancel()
    const { report, checkpoint } = await task
    assert.equal(report.results[0].steps[0].code, 'ASSERTION_FAILED')
    assert.equal(checkpoint.frames[0].shot.status, index === 1 ? 'failed' : 'missed')
  })
}

test('checkpoint is opt-in, validated independently, and scoped to one run', async () => {
  const { run, calls, reads } = setup('normal')
  for (const checkpoint of [0, 4, 1.5, '1', null]) {
    assert.equal((await run(steps, { checkpoint })).error, 'INVALID_ARGUMENT')
  }
  assert.deepEqual(calls, [])
  assert.equal((await run(steps)).checkpoint, undefined)
  assert.deepEqual(reads, [])
  const a = await run(steps, { checkpoint: 1 })
  const b = await run(steps, { checkpoint: 3 })
  assert.notEqual(a.checkpoint.runId, b.checkpoint.runId)
  assert.equal(a.checkpoint.index, 1)
  assert.equal(b.checkpoint.index, 3)
})

test('an explicit retry has the new run ID and only captures that attempt’s failed subset', async () => {
  const { run, reads } = setup('earlier')
  const first = await run(steps, { checkpoint: 2 })
  assert.equal(first.checkpoint.runId, first.runInfo.id)
  reads.length = 0
  const retry = await run(steps, { retryOf: first.runInfo.id, devices: [keys[1]], checkpoint: 1 })
  assert.equal(retry.runInfo.retryOf, first.checkpoint.runId)
  assert.equal(retry.checkpoint.runId, retry.runInfo.id)
  assert.notEqual(retry.checkpoint.runId, first.checkpoint.runId)
  assert.deepEqual(retry.checkpoint.frames.map(row => [row.device, row.shot.status]), [[keys[1], 'captured']])
  assert.deepEqual(reads.map(([device]) => device), [keys[1]])
})

test('checkpoint and assertion images share 32 MiB per run without changing the failing verdict', async () => {
  const bytes = new Uint8Array(8 * 1024 * 1024)
  const devices = ['android:first', 'android:second', 'android:third']
  const { run, calls } = fixture(devices, async (op, key) => {
    if (op === 'apps.top') return { name: 'org.demo' }
    if (op === 'screen.capture') return {
      frame: { sessionId: key, frameId: 'latest', width: 1, height: 1, stale: false }, bytes,
    }
  }, async () => ({ metadata: { width: 1, height: 1 }, png: bytes }))
  const script = [steps[0], { action: 'assert_app', name: 'missing' }, steps[0]]
  const options = { checkpoint: 1, captureFailures: true, parallelism: 1 }
  const { checkpoint, failureImages, report } = await run(script, options)
  assert.deepEqual(checkpoint.frames.map(row => row.shot.status), ['captured', 'captured', 'unavailable'])
  assert.deepEqual(failureImages.map(row => row.device), devices.slice(0, 2))
  const captured = checkpoint.frames.flatMap(({ shot }) => shot.png ? [shot] : [])
  assert.equal([...failureImages, ...captured].reduce((n, row) => n + row.png.byteLength, 0), 32 * 1024 * 1024)
  for (const row of report.results) {
    assert.equal(row.steps[1].code, 'ASSERTION_FAILED')
    assert.equal(row.skipped, 1)
  }
  assert.deepEqual(calls.filter(([op]) => op === 'sessions.release').map(([, key]) => key), devices)
  const next = await run(script, { ...options, devices: devices.slice(2) })
  assert.equal(next.checkpoint.frames[0].shot.status, 'captured')
  assert.equal(next.failureImages.length, 1)
})
