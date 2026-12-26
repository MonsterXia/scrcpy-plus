// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { load, setup } = require('./helpers/workspace-renderer.cjs')
setup()
const phone = (id, extra) => ({
  key: 'android:' + id, connectionId: id, name: 'Twins', platform: 'android', state: 'ready', transport: 'usb', ...extra,
})

test('generated labels cannot collide with a literal numbered alias or collapsed spaces', async () => {
  const f = fixture()
  const devices = ['a', 'b', 'c', 'd'].map(id => phone(id))
  const aliases = ['Lab', 'Lab', 'Lab · 1', 'Lab   · 1']
  for (const [i, device] of devices.entries()) {
    await f.saveProfile({ id: f.deviceId(device, devices), alias: aliases[i], favorite: false })
  }
  function labels(list) {
    return Array.from(f.deviceLabels(list).values(), item => item.detail.replace(/\s+/g, ' '))
  }
  assert.equal(new Set(labels(devices.slice(0, 3))).size, 3)
  assert.equal(new Set(labels(devices)).size, 4)
  assert.deepEqual(labels([...devices].reverse()), labels(devices))
})
function fixture(saved = []) {
  const main = {
    getMainStore: async section => { assert.equal(section, 'deviceProfiles'); return saved },
    async setMainStore(section, value) {
      assert.equal(section, 'deviceProfiles')
      saved = structuredClone(value)
    },
  }
  const api = load('src/renderer/main/components/devices/deviceProfiles.ts', {
    'common/util': { t: key => key },
  }, { main })
  return { ...api, saved: () => saved, main }
}

test('local device profiles preserve identity through reorder and reconnect and never copy credentials or sessions', async () => {
  const a = phone('a'), b = phone('b')
  const f = fixture()
  const id = f.deviceId(b, [a, b])
  await f.saveProfile({ id, alias: ' Work ', favorite: true })
  assert.deepEqual(f.saved(), [{ id, alias: 'Work', favorite: true }])
  const restored = fixture(f.saved())
  await restored.loadProfiles()
  const labels = restored.deviceLabels([{ ...b, name: 'Updated', connectionGeneration: 9 }, a])
  assert.equal(labels.get(b.key).detail, 'Work — Updated')
  assert.equal(labels.get(a.key).favorite, false)
  assert.equal(restored.deviceLabels([phone('other')]).get('android:other').alias, '')
  assert.equal(restored.deviceLabels([b, { ...b }]).get(b.key).alias, '')
  assert.equal(restored.deviceLabels([{ ...b, ambiguousIdentity: true }]).get(b.key).alias, '')
  await restored.saveProfile({ id, alias: '', favorite: false })
  assert.deepEqual(restored.saved(), [])
})

test('profiles reject unstable IDs and do not publish failed or excessive edits', async () => {
  const f = fixture()
  for (const d of [phone('usb:1234x5678:1:2'), phone('1234x5678'), phone('unknown'), phone('00000'),
    phone('abc', { transport: 'network' }), { platform: 'harmony', key: '192.0.2.1:5555' },
    { key: 'ios:airplay-receiver', platform: 'ios', transport: 'receiver' }]) {
    assert.equal(f.deviceId(d, [d]), undefined, d.key)
  }
  const device = phone('a')
  const id = f.deviceId(device, [device])
  await assert.rejects(f.saveProfile({ id, alias: 'X'.repeat(41), favorite: false }))
  f.main.setMainStore = async () => { throw Error('disk') }
  await assert.rejects(f.saveProfile({ id, alias: 'Work', favorite: true }))
  assert.equal(f.deviceLabels([device]).get(device.key).alias, '')
})
