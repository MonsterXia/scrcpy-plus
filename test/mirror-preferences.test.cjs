// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')

function fixture() {
  const saved = new Map(), live = new Map()
  const prefs = load('src/main/window/mirrorPreferences.ts', {
    '../lib/store': { getMirrorPreferenceStore: () => saved },
  })
  prefs.initMirrorPreferences(key => live.get(key))
  return { saved, live, read: prefs.readMirrorPreference, write: prefs.writeMirrorPreference }
}

const raw = 'abcdef01'
const identity = { name: 'Test', state: 'ready', transport: 'usb', connectionId: raw }
const devices = [
  [{ ...identity, platform: 'android', key: 'android:' + raw, androidAttachment: 1 }, 'detail'],
  [{ ...identity, platform: 'ios', key: 'ios:' + raw, connectionGeneration: 2 }, 'screenshot'],
  [{ ...identity, platform: 'harmony', key: raw, connectionGeneration: 3 }, 0.5],
]

test('the same serial across platforms cannot import another platform’s setting', () => {
  const { saved, live, read, write } = fixture()
  for (const [target, value] of devices) {
    live.set(target.key, target)
    assert.equal(read(target), undefined)
    for (const invalid of ['__proto__', 'auto', {}, ...devices.map(d => d[1]).filter(other => other !== value)]) {
      assert.throws(() => write(target, invalid), /Invalid mirror preference/)
      saved.set(target.platform + '/' + target.key, invalid)
      assert.equal(read(target), undefined)
    }
    assert.equal(write(target, value), 'saved')
  }
  assert.equal(saved.size, 3)
  for (const [target, value] of devices) assert.equal(read(target), value)
})

for (const [device, value] of devices) test(device.platform + ' rechecks discovery at every read, write and reset', () => {
  const { saved, live, read, write } = fixture()
  live.set(device.key, device)
  write(device, value)
  const changed = device.platform === 'android' ? { androidAttachment: 4 } : { connectionGeneration: 4 }
  for (const change of [changed, { state: 'offline' }, { ambiguousIdentity: true }, { transientIdentity: true },
    { connectionId: 'other' }, { transport: 'network' }, { connectionGeneration: undefined, androidAttachment: undefined }]) {
    live.set(device.key, { ...device, ...change })
    assert.equal(read(device), undefined)
    assert.equal(write(device, null), 'temporary')
  }
  live.delete(device.key)
  assert.equal(read(device), undefined)
  assert.equal(write(device, null), 'temporary')
  live.set(device.key, device)
  assert.equal(read(device), value)
  saved.set = () => { throw Error('read only') }
  assert.equal(write(device, null), 'failed')
  assert.equal(read(device), value)
})
