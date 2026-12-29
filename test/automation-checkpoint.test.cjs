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

test('one replay collects the selected steps in original step and device order, even with different device speeds', async () => {
  for (const mode of ['normal', 'earlier', 'failure', 'error', 'timeout']) {
    const { run, reads, calls } = setup(mode)
    const selection = [3, 1, 2]
    const { checkpoints, checkpoint, runInfo, report } = await run(steps, { checkpoints: selection, parallelism: 3 })
    assert.equal(checkpoint, undefined)
    assert.deepEqual(selection, [3, 1, 2])
    assert.deepEqual(checkpoints.map(c => c.index), [1, 2, 3])
    assert.equal(new Set(checkpoints.map(c => c.identity)).size, 3)
    assert.deepEqual(structuredClone(checkpoints), checkpoints)
    assert.doesNotMatch(JSON.stringify(report), /png|checkpoint|metadata/)
    assert.equal(report.passed, !['earlier', 'failure'].includes(mode))
    for (const group of checkpoints) {
      assert.equal(group.runId, runInfo.id)
      assert.deepEqual(group.frames.map(f => f.device), keys)
      for (const [i, { shot }] of group.frames.entries()) {
        const failure = mode === 'earlier' && i === 1 ? 1 : mode === 'failure' && i === 2 ? 2 : Infinity
        const expected = failure === group.index ? 'failed' : failure < group.index ? 'missed' :
          mode === 'error' && i === 1 ? 'unavailable' : mode === 'timeout' && i === 1 ? 'timeout' : 'captured'
        assert.equal(shot.status, expected)
        if (expected === 'captured') assert.equal(PNG.sync.read(Buffer.from(shot.png)).data[0], i + 1)
      }
    }
    for (const [i, key] of keys.entries()) {
      const expected = mode === 'earlier' && i === 1 ? [] : mode === 'failure' && i === 2 ? [1] : [1, 2, 3]
      assert.deepEqual(reads.filter(([device]) => device === key).map(([, index]) => index), expected)
      assert.equal(calls.filter(([op, device]) => device === key && op === 'sessions.release').length, 1)
    }
  }
})

test('checkpoint selections reject duplicates, sparse and invalid indices before any device access', async () => {
  const { run, calls } = setup('normal')
  for (const checkpoints of [null, 2, [], [1, 1], [1, 4], [1, 0], [1, 2.5], [1, '2'], [1, , 3], [1, NaN], [1, {}]]) {
    assert.equal((await run(steps, { checkpoints })).error, 'INVALID_ARGUMENT')
  }
  assert.equal((await run(steps, { checkpoints: [1, 2], checkpoint: 1 })).error, 'INVALID_ARGUMENT')
  assert.deepEqual(calls, [])
  const desk = fixture(keys, assert.fail)
  assert.equal((await desk.run(steps, { checkpoints: [1] })).error, 'INVALID_ARGUMENT')
  assert.deepEqual(desk.calls, [])
})

test('cancellation preserves earlier frames and prevents later captures on active and queued devices', async () => {
  const started = Promise.withResolvers()
  let reads = 0
  const { run, cancel, calls } = fixture(keys, async op => {
    if (op === 'apps.top') return { name: 'org.demo' }
  }, async (_id, context) => {
    if (++reads === 2) {
      started.resolve()
      await new Promise(resolve => context.signal.addEventListener('abort', resolve, { once: true }))
    }
    return { metadata: { width: 1, height: 1 }, png: Uint8Array.of(reads) }
  })
  const task = run(steps, { checkpoints: [1, 2, 3], parallelism: 1 })
  await started.promise
  await cancel()
  const { checkpoints, report } = await task
  assert.equal(reads, 2)
  assert.equal(report.passed, false)
  assert.deepEqual(checkpoints.map(group => group.frames.map(row => row.shot.status)), [
    ['captured', 'cancelled', 'cancelled'],
    ['cancelled', 'cancelled', 'cancelled'],
    ['cancelled', 'cancelled', 'cancelled'],
  ])
  assert.deepEqual(calls.filter(([op]) => op === 'sessions.release'), [['sessions.release', keys[0]]])
})

test('multiple checkpoints and failure diagnostics use one budget, with no extra reads when full', async () => {
  const bytes = new Uint8Array(8 * 1024 * 1024)
  const devices = ['android:first', 'android:second', 'android:third']
  const reads = []
  const { run } = fixture(devices, async (op, key) => {
    if (op === 'apps.top') return { name: 'org.demo' }
    if (op === 'screen.capture') return {
      frame: { sessionId: key, frameId: 'latest', width: 1, height: 1, stale: false }, bytes,
    }
  }, async id => {
    reads.push(id)
    return { metadata: { width: 1, height: 1 }, png: bytes }
  })
  const script = [steps[0], steps[1], { action: 'assert_app', name: 'missing' }]
  const options = { checkpoints: [1, 2, 3], parallelism: 1, captureFailures: true }
  const { checkpoints, failureImages, runInfo, report } = await run(script, options)
  assert.deepEqual(reads, [devices[0], devices[0], devices[1]])
  assert.deepEqual(checkpoints.map(c => c.frames.map(({ shot }) => shot.reason ?? shot.status)), [
    ['captured', 'captured', 'limit'], ['captured', 'limit', 'limit'], ['failed', 'failed', 'failed'],
  ])
  assert.deepEqual(failureImages.map(row => row.device), devices.slice(0, 1))
  assert.deepEqual(runInfo.missingImages, { 1: 'limit', 2: 'limit' })
  const retained = checkpoints.flatMap(c => c.frames.map(row => row.shot.png?.byteLength ?? 0))
  assert.equal(retained.reduce((sum, n) => sum + n, failureImages[0].png.byteLength), 32 * 1024 * 1024)
  assert.ok(report.results.every(row => row.steps[2].code === 'ASSERTION_FAILED'))
  const next = await run(script, { ...options, devices: devices.slice(-1) })
  assert.equal(next.checkpoints[1].frames[0].shot.status, 'captured')
  assert.equal(next.failureImages.length, 1)
})

test('parallel checkpoints can reuse the remaining bytes after one image was too large', async () => {
  const devices = ['android:first', 'android:second', 'android:third']
  const unit = 1024 * 1024
  const sizes = [new Uint8Array(11 * unit), new Uint8Array(3 * unit)]
  const barriers = sizes.map(() => ({ count: 0, ready: Promise.withResolvers() }))
  const reads = new Map()
  const { run } = fixture(devices, async (op, key) => {
    if (op === 'apps.top') return { name: 'org.demo' }
    if (op === 'screen.capture') return {
      frame: { sessionId: key, frameId: 'latest', width: 1, height: 1, stale: false }, bytes: new Uint8Array(unit),
    }
  }, async key => {
    const index = reads.get(key) ?? 0
    reads.set(key, index + 1)
    const barrier = barriers[index]
    if (++barrier.count === devices.length) barrier.ready.resolve()
    await barrier.ready.promise
    return { metadata: { width: 1, height: 1 }, png: sizes[index] }
  })
  const script = [steps[0], steps[1], { action: 'assert_app', name: 'missing' }]
  const { checkpoints, report, failureImages } = await run(script, {
    checkpoints: [2, 1], parallelism: 3, captureFailures: true,
  })
  const states = checkpoints.map(group => group.frames.map(({ shot }) => shot.reason ?? shot.status).sort())
  assert.deepEqual(states, [['captured', 'captured', 'limit'], ['captured', 'captured', 'captured']])
  assert.equal(failureImages.length, 1)
  const retained = checkpoints.flatMap(group => group.frames.map(row => row.shot.png?.byteLength ?? 0))
  assert.equal(retained.reduce((sum, n) => sum + n, failureImages[0].png.byteLength), 32 * unit)
  assert.ok(report.results.every(row => row.steps[2].code === 'ASSERTION_FAILED'))
})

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
