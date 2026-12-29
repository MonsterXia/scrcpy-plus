// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const load = require('./helpers/load-automation.cjs')

function fixture() {
  const handlers = {}, requests = []
  const frame = { send(channel, id, key, includeTraces) {
    assert.equal(channel, 'requestReportLogs')
    requests.push({ id, key, includeTraces })
  } }
  const workspace = { isDestroyed: () => false, mainFrame: frame }
  const mirror = { isDestroyed: () => false, mainFrame: {} }
  const owner = { webContents: workspace }
  const device = { device: 'android:A', generation: 1, platform: 'android', model: 'Phone' }
  const streams = { first: { ...device }, second: { ...device, device: 'android:B' },
    hilog: { device: 'A', generation: 3, platform: 'harmony' } }
  const match = platform => (id, key, generation) => streams[id]?.platform === platform &&
    streams[id].device === key && streams[id].generation === generation
  class AndroidMirror {}
  const backend = new AndroidMirror()
  const api = load('src/main/window/reportLogs.ts', {
    electron: { ipcMain: { handle: (name, handler) => { handlers[name] = handler } } },
    'share/main/lib/window': { getWin: name => name === 'main' && owner },
    '../lib/devices/android': { AndroidMirror },
    '../lib/devices/androidStreams': {
      matchesWorkflowLogcat: match('android'),
      matchesLogcat: (id, key, mirror) => mirror === backend && streams[id]?.device === key,
    },
    '../lib/hdc/hilog': { matchesHilog: match('harmony') },
  })
  api.registerReportLogs(() => ({ connected: () => true, target: { key: device.device }, backend }))
  const reply = (index, stream, senderFrame = frame, sender = workspace) =>
    handlers.replyReportLogs({ sender, senderFrame }, requests[index].id, {
      stream, conditions: 'Error', rows: [{ time: 250, text: 'crash\n  at frame' }],
      traces: [{ kind: 'crash', time: 250, end: 250, processName: 'com.example', lines: ['crash', '  at frame'] }],
    })
  const logs = api.workflowLogSource(workspace)
  return { api, logs, device, owner, workspace, mirror, streams, requests, reply, handlers }
}

test('workflow log replies require the same target, live connection and workspace document', async () => {
  const { logs, device, workspace, mirror, streams, requests, reply, api, owner } = fixture()
  assert.equal(await api.workflowLogSource(mirror).read(device), 'unavailable')
  assert.equal(await logs.read({ ...device, platform: 'ios' }), 'unavailable')
  assert.equal(requests.length, 0)
  const wrong = logs.read(device)
  reply(0, 'second') // Same model, different target.
  assert.equal(await wrong, 'unavailable')
  const valid = logs.read(device)
  assert.equal(requests[1].key, 'android:A')
  reply(1, 'second', {})
  reply(1, 'second', workspace.mainFrame, mirror)
  reply(1, 'first')
  const snapshot = await valid
  assert.equal(snapshot.source, 'Logcat')
  assert.deepEqual(snapshot.rows, [{ time: 250, text: 'crash\n  at frame' }])
  assert.ok(logs.current(snapshot.token))
  streams.first.generation++
  assert.ok(!logs.current(snapshot.token))
  const stale = logs.read(device)
  reply(2, 'first')
  assert.equal(await stale, 'unavailable')
  const next = logs.read(streams.hilog)
  reply(3, 'hilog')
  const replacement = await next
  assert.equal(replacement.source, 'HiLog')
  assert.ok(logs.current(replacement.token))
  owner.webContents = mirror
  assert.ok(!logs.current(replacement.token))
})

test('only the newest workflow snapshot survives, independently of mirror report logs', async () => {
  const { logs, device, workspace, mirror, streams, reply, api, handlers, requests } = fixture()
  const stale = logs.read(device)
  const latest = logs.read(streams.hilog)
  const other = handlers.reportLogs({ sender: mirror, senderFrame: mirror.mainFrame })
  reply(2, 'first')
  reply(1, 'hilog')
  reply(0, 'first')
  assert.equal(await stale, 'unavailable')
  const { token, traces } = await latest
  const mirrorSnapshot = await other
  assert.deepEqual(requests.map(request => request.includeTraces), [true, true, false])
  assert.equal(traces[0].processName, 'com.example')
  assert.equal(Object.hasOwn(mirrorSnapshot, 'traces'), false)
  assert.ok(logs.current(token))
  assert.ok(!logs.current(mirrorSnapshot.token))
  assert.ok(api.logsCurrent(mirror, mirrorSnapshot.token))
  const pending = logs.read(streams.hilog)
  assert.ok(!logs.current(token))
  assert.ok(api.logsCurrent(mirror, mirrorSnapshot.token))
  reply(3, 'hilog')
  streams.hilog.generation++
  assert.equal(await pending, 'unavailable')
  const reloading = logs.read(device)
  reply(4, 'first')
  workspace.mainFrame = {}
  assert.equal(await reloading, 'unavailable')
  assert.ok(!api.logsCurrent(mirror, mirrorSnapshot.token))
})

test('timeline inspection has its own connection token and cannot replace issue draft authorization', async () => {
  const { logs, device, reply, streams } = fixture()
  const issue = logs.read(device)
  const timeline = logs.read(device, 'timeline')
  reply(1, 'first')
  reply(0, 'first')
  const a = await issue
  const b = await timeline
  assert.ok(logs.current(a.token))
  assert.ok(logs.current(b.token, 'timeline'))
  assert.equal(logs.current(a.token, 'timeline'), false)
  assert.equal(logs.current(b.token), false)
  const next = logs.read(device, 'timeline')
  reply(2, 'second')
  assert.equal(await next, 'unavailable')
  assert.equal(logs.current(b.token, 'timeline'), false)
  assert.ok(logs.current(a.token))
  streams.first.generation++
  assert.equal(logs.current(a.token), false)
})
