// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const load = require('./helpers/load-automation.cjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const { workflowConnection } = load('src/common/automation/workflowRetry.ts')

const keys = ['android:one', 'android:two']
const steps = [{ action: 'pause', ms: 5 }]

test('only the opted-in mirror at acquisition can show a frame at a real event', async () => {
  const seen = []
  const f = fixture(keys, async () => {}, undefined, undefined, undefined, undefined, undefined, device => {
    if (device !== keys[0]) return
    return {
      connection: workflowConnection(f.devices, device).connection,
      async show(at, signal) {
        seen.push({ at, signal })
        return { status: 'shown', delta: -25 }
      },
    }
  })
  const result = await f.run(steps)
  assert.equal(result.report.passed, true)
  assert.equal(seen.length, 0)
  const request = { command: 'show-run-rewind', row: 0, runId: result.runInfo.id, index: 1 }
  const calls = f.calls.length
  assert.equal((await f.handle({ ...request, row: 1 })).rewindFrame.status, 'off')
  for (const invalid of [{ runId: 0 }, { index: 2 }, { device: keys[0] }, { at: 0 }, { row: -1 }])
    assert.equal((await f.handle({ ...request, ...invalid })).error, 'INVALID_ARGUMENT')
  assert.deepEqual((await f.handle(request)).rewindFrame, { status: 'shown', delta: -25 })
  assert.equal(seen[0].at, result.timing.rows[0].steps[0].end)
  assert.ok(!seen[0].signal.aborted)
  await f.handle({ ...request, command: 'close-run-rewind' })
  assert.ok(seen[0].signal.aborted)
  await f.handle(request)
  assert.equal(f.calls.length, calls)
  await f.run(steps)
  assert.ok(seen[1].signal.aborted)
  assert.equal((await f.handle(request)).error, 'INVALID_ARGUMENT')
  assert.equal(seen.length, 2)
})

test('a replacement with the same key never inherits an earlier opt-in', async () => {
  const visits = []
  const f = fixture([keys[0]], async () => {}, undefined, undefined, undefined, undefined, undefined, device => ({
    connection: workflowConnection([{ ...f.devices[0], androidAttachment: 42 }], device).connection,
    async show() { visits.push(device) },
  }))
  const { runInfo } = await f.run(steps)
  const request = { command: 'show-run-rewind', row: 0, runId: runInfo.id, index: 1 }
  assert.equal((await f.handle(request)).rewindFrame.status, 'expired')
  assert.deepEqual(visits, [])
})

test('only the pinned live mirror main frame can answer, and only timing can return', async () => {
  const channels = new Map()
  const calls = []
  const frame = { send: (...args) => calls.push(args) }
  const sender = { mainFrame: frame, isDestroyed: () => false }
  const event = { sender, senderFrame: frame }
  let focus = 0
  const owner = { focusMirrorTile: async () => { focus++ } }
  const bridge = load('src/main/window/runRewind.ts', {
    electron: { ipcMain: { handle: (key, fn) => channels.set(key, fn) } },
    'share/main/lib/window': { mirrorOwner: value => value === sender ? owner : undefined },
  })
  bridge.registerRunRewind()
  const answer = channels.get('replyRunRewind')
  const target = { key: keys[1], state: 'ready', platform: 'android', connectionId: 'two', transport: 'usb', androidAttachment: 1 }
  const lease = new AbortController()
  bridge.offerRunRewind(sender, target, 'original', { valid: () => !lease.signal.aborted, signal: lease.signal })
  const link = bridge.pinRunRewind(keys[1])
  assert.equal(bridge.pinRunRewind(keys[0]), undefined)
  const user = new AbortController()
  const displayed = link.show(8000, user.signal)
  const [op, id, token, at] = calls[0]
  assert.deepEqual([op, token, at], ['showRunRewind', 'original', 8000])
  const reply = { status: 'shown', delta: 12, bytes: [1, 2] }
  assert.equal(await answer({ sender, senderFrame: {} }, id, reply), false)
  assert.equal(await answer({ sender: {}, senderFrame: frame }, id, reply), false)
  assert.equal(await answer(event, id, reply), true)
  assert.deepEqual(await displayed, { status: 'shown', delta: 12 })
  assert.equal(await answer(event, id, reply), false)
  assert.equal(focus, 1)
  user.abort()
  assert.deepEqual(calls.at(-1), ['dismissRunRewind', id])
  // An unresponsive sibling tile leaving fullscreen must not hold the preview open.
  let unblock
  owner.focusMirrorTile = () => new Promise(resolve => { unblock = resolve })
  const cancel = new AbortController()
  const focusing = link.show(8001, cancel.signal)
  const [, focusId] = calls.at(-1)
  assert.equal(await answer(event, focusId, reply), true)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(typeof unblock, 'function')
  cancel.abort()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(calls.at(-1), ['dismissRunRewind', focusId])
  assert.equal((await focusing).status, 'expired')
  unblock()
  const late = link.show(8010, new AbortController().signal)
  const [, oldId] = calls.at(-1)
  lease.abort()
  assert.equal((await late).status, 'expired')
  assert.equal(await answer(event, oldId, reply), false)
  assert.equal(bridge.pinRunRewind(target.key), undefined)
  const next = new AbortController()
  bridge.offerRunRewind(sender, target, 'next', { valid: () => true, signal: next.signal })
  assert.equal((await link.show(8010, new AbortController().signal)).status, 'expired')
  assert.equal(focus, 1)
  next.abort()
})

test('timeline and comparison distinguish a changed frame generation, capacity and disconnection', () => {
  const { missingShot } = load('src/renderer/main/components/devices/missingShot.ts', { 'common/util': { t: key => key } })
  assert.equal(missingShot({ status: 'unavailable', reason: 'generation' }, true), 'anchorGeneration')
  assert.equal(missingShot({ status: 'unavailable', reason: 'limit' }, true), 'checkpointLimit')
  assert.equal(missingShot({ status: 'unavailable' }, true), 'checkpointUnavailable')
  assert.equal(missingShot({ status: 'unavailable' }, false), 'compareFailed')
  assert.equal(missingShot({ status: 'disconnected' }, true), 'compareGone')
})
