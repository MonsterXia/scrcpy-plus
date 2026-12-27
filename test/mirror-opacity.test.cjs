// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')

function fixture() {
  let invoke
  const owners = new Map()
  const makeWindow = id => ({
    id, alpha: 1, isDestroyed: () => false,
    getOpacity() { return this.alpha },
    setOpacity(value) { this.alpha = Math.floor(value * 255) / 255 },
  })
  const api = load('src/main/window/mirrorOpacity.ts', {
    electron: { ipcMain: { handle(channel, handler) {
      assert.equal(channel, 'mirrorOpacity')
      invoke = handler
    } } },
    'share/main/lib/window': {
      mirrorOwner: sender => owners.get(sender),
      sendToMirrors(host, channel, state) {
        for (const [sender, owner] of owners) {
          if ((owner.mirrorHost ?? owner) === host) sender.send(channel, state)
        }
      },
    },
  })
  api.initMirrorOpacity()
  const source = id => {
    const owner = makeWindow(id)
    const sender = { mainFrame: {}, send(channel, state) {
      assert.equal(channel, 'mirrorOpacityChanged')
      this.state = state
    } }
    owners.set(sender, owner)
    const event = { sender, senderFrame: sender.mainFrame }
    return { event, owner, sender, set: (percent, windowId = id) =>
      invoke(event, percent === undefined ? undefined : { windowId, percent }) }
  }
  return { invoke, source, makeWindow }
}

test('opacity validates the caller, minimum, maximum and current host at dispatch', () => {
  const { source, invoke, makeWindow } = fixture()
  const a = source(1), b = source(2), c = source(3)
  assert.throws(() => invoke({ ...a.event, senderFrame: {} }), /Invalid mirror document/)
  assert.throws(() => invoke({ ...a.event, sender: {} }), /Invalid mirror document/)
  for (const percent of [0, 39, 101, NaN, Infinity, null, 42.5, '65']) {
    assert.throws(() => a.set(percent), /Invalid mirror opacity/)
  }
  a.set(55)
  assert.equal(a.sender.state.percent, 55)
  assert.equal(b.owner.alpha, 1)
  const merged = makeWindow(4)
  a.owner.mirrorHost = b.owner.mirrorHost = merged
  a.set(40)
  assert.equal(merged.alpha, 1)
  assert.equal(a.sender.state.windowId, 4)
  b.set(40, 4)
  assert.equal(merged.alpha, 0.4)
  assert.equal(a.sender.state.percent, 40)
  assert.equal(b.sender.state.percent, 40)
  assert.equal(c.sender.state, undefined)
  a.owner.mirrorHost = undefined
  a.set(100, 4)
  assert.equal(a.sender.state.percent, 55)
  assert.equal(merged.alpha, 0.4)
  a.set(100)
  assert.equal(a.owner.alpha, 1)
  assert.equal(b.owner.alpha, 1)
})

test('unsupported opacity is explicit and a failed preview attempts to restore visibility', () => {
  const { source } = fixture()
  for (const mode of ['throws', 'ignored']) {
    const a = source(1)
    a.owner.setOpacity = function(value) {
      if (value === 1) this.alpha = value
      else if (mode === 'throws') throw new Error('unsupported')
    }
    a.owner.alpha = 0.5
    a.set(60)
    assert.equal(a.sender.state.percent, null)
    assert.equal(a.owner.alpha, 1)
    a.set()
    assert.equal(a.sender.state.percent, null)
  }
})

test('changing window opacity while recording keeps the MKV byte-identical', async t => {
  const fs = require('node:fs/promises')
  const path = require('node:path')
  const { AndroidRecording } = load('src/main/lib/devices/androidRecording.ts')
  const folder = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'mirror-opacity-'))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  const { source } = fixture()
  const mirror = source(1)
  async function record(name, change) {
    const file = path.join(folder, name + '.mkv')
    const recorder = new AndroidRecording(() => {}, undefined, () => 0)
    recorder.frame({ config: true, geometryEpoch: 1, data: Buffer.from('000000016742001fce000000016811', 'hex') })
    await recorder.start(async () => file)
    try {
      for (const [i, percent] of [100, 40, 65, 100].entries()) {
        if (change) {
          mirror.set(percent)
          assert.equal(mirror.sender.state.percent, percent)
        }
        recorder.frame({ geometryEpoch: 1, width: 320, height: 180, timestamp: i * 40000,
          data: Buffer.from([0, 0, 1, i ? 0x41 : 0x65, 0x88, 0x99, i]) })
      }
    } finally {
      await recorder.stop('stop')
    }
    return fs.readFile(file)
  }
  const original = await record('opaque', false)
  assert.ok(original.includes(Buffer.from('V_MPEG4/ISO/AVC')))
  assert.deepEqual(await record('preview', true), original)
})
