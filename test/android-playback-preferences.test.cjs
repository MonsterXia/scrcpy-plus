// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')

function fixture() {
  const data = new Map(), live = new Map()
  const device = key => ({ name: 'Same model', key: 'android:' + key, platform: 'android',
    transport: 'usb', connectionId: key, androidAttachment: 5, state: 'ready' })
  const first = device('one'), second = device('two')
  for (const item of [first, second]) live.set(item.key, { ...item })
  let invoke
  const { initAndroidPlaybackPreferences } = load('src/main/window/androidPlaybackPreferences.ts', {
    electron: { ipcMain: { handle(name, callback) {
      assert.equal(name, 'androidPlaybackPreferences')
      invoke = callback
    } } },
    './nativeMirror': { nativeMirrors: { reportSource(target) {
      if (!target) throw Error('Wrong document')
      return { target, connected: () => !target.disconnected }
    } } },
    '../lib/store': { getAndroidPlaybackStore: () => data },
  })
  initAndroidPlaybackPreferences(key => live.get(key))
  return { invoke, first, second, live, data }
}

const defaults = { volume: 100, muted: false }
const saved = { volume: 0, muted: true }
test('playback preferences only use the owner and keep two identically named devices independent', () => {
  const { invoke, first, second, data } = fixture()
  assert.throws(() => invoke(undefined, saved), /Wrong document/)
  assert.deepEqual(invoke(first), defaults)
  invoke(first, { ...saved, device: second.key, recording: true, enabled: true })
  assert.deepEqual([...data.values()], [saved])
  assert.deepEqual(invoke(second), defaults)
  invoke(second, { volume: 76, muted: false })
  assert.deepEqual(invoke(first), saved)
  assert.deepEqual(invoke(first, null), defaults)
  assert.deepEqual(invoke(first), defaults)
  assert.deepEqual(invoke(second), { volume: 76, muted: false })
})

test('conflicts, transient identity, disconnected and replaced owners cannot read, change or reset stored levels', () => {
  const { invoke, first, live } = fixture()
  invoke(first, saved)
  for (const overrides of [
    { ambiguousIdentity: true }, { transientIdentity: true }, { transport: 'network' },
    { connectionId: 'other' }, { platform: 'ios' }, { androidAttachment: 6 },
  ]) {
    for (const next of [undefined, defaults, null]) {
      assert.equal(invoke({ ...first, ...overrides }, next), null)
      live.set(first.key, { ...first, ...overrides })
      assert.equal(invoke(first, next), null)
      live.set(first.key, first)
    }
  }
  assert.equal(invoke({ ...first, disconnected: true }, null), null)
  live.set(first.key, { ...first, androidAttachment: undefined })
  assert.equal(invoke(live.get(first.key), null), null)
  live.delete(first.key)
  assert.equal(invoke(first, null), null)
  live.set(first.key, { ...first, state: 'offline' })
  assert.equal(invoke(first, null), null)
  live.set(first.key, { ...first, androidAttachment: 9 })
  assert.deepEqual(invoke(live.get(first.key)), saved)
})

test('malformed storage falls back to defaults and invalid writes never replace saved levels', () => {
  const { invoke, first, data } = fixture()
  invoke(first, saved)
  for (const value of [false, {}, { volume: 50, muted: 1 },
    ...[-1, 101, 2.5, NaN, '35'].map(volume => ({ volume, muted: false }))]) {
    assert.throws(() => invoke(first, value), TypeError)
    assert.deepEqual(invoke(first), saved)
  }
  data.set([...data.keys()][0], { volume: 101, muted: true })
  assert.deepEqual(invoke(first), defaults)
})
