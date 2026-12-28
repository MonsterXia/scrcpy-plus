// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')

const target = key => ({ key: 'android:' + key, platform: 'android', state: 'ready', androidAttachment: 41 })
const read = (id, key = id, attachment = 41) => ({ command: 'read', id, key: 'android:' + key, attachment })
const stop = id => ({ command: 'stop', id })
const tick = () => new Promise(resolve => setImmediate(resolve))

// Use the actual ActivityManager parser and /proc checks. Only the transport,
// shell responses and existing mirror's draw counter are simulated.
function fixture(t) {
  const devices = new Map(['a', 'b'].map(key => [target(key).key, target(key)]))
  const leases = []
  const { AndroidLab } = load('src/main/lib/devices/androidLab.ts', {
    './android': {
      async acquireAndroidAdb({ key, androidAttachment }, signal) {
        const device = devices.get(key)
        assert.equal(device.androidAttachment, androidAttachment)
        if (device.denied) throw Error('denied')
        const lost = Promise.withResolvers()
        const lease = {
          signal, lost, adb: { disconnected: lost.promise, device }, generation: 101 + leases.length,
          releases: 0, current: () => !lease.stale,
          async release() { lease.releases++ },
        }
        leases.push(lease)
        await device.opening
        return lease
      },
    },
    './androidShell': {
      async readAndroidShellOutput({ device }, command, limit, timeout, signal) {
        signal.throwIfAborted()
        const bundle = device.app ?? 'test.app'
        if (command.startsWith('dumpsys activity activities |'))
          return Buffer.from(`topResumedActivity=ActivityRecord{abc u10 ${bundle}/.Main t1}`)
        assert.ok(command.startsWith('dumpsys activity processes ' + bundle + ' |'))
        if (device.noProcesses) throw Error('permission denied')
        return Buffer.from(device.rows ?? [
          `*APP* UID 10000 ProcessRecord{a 8:${bundle}/u0a0}`,
          `*APP* UID 1010000 ProcessRecord{b 10:${bundle}/u10a0}`,
          `- ActivityRecord{abc u10 ${bundle}/.Main t1} flags=host`,
          '*APP* UID 1010000 ProcessRecord{c 12:custom.main/u10a0}',
          `- ActivityRecord{abc u10 ${bundle}/.Main t1}`,
        ].join('\n'))
      },
      async readAndroidShell({ device }, command, limit, timeout, signal) {
        signal.throwIfAborted()
        assert.match(command, /cat \/proc\/12\/stat/)
        assert.doesNotMatch(command, /install|scrcpy|input|am start/)
        device.reads = (device.reads ?? 0) + 1
        await device.sample?.(signal)
        const stat = '12 (worker) S 1 0 0 0 0 0 0 0 0 0 45 5 0 0 0 0 0 0 123456789 0 0 0'
        return ['10', '100', '33.25 12.30', stat, 'Uid: 1010000\nVmRSS: 24576 kB',
          'custom.main', stat, device.user ?? '10'].join('\n#\n')
      },
    },
  })
  const lab = new AndroidLab(key => devices.get(key), async (key, adb, signal) => {
    assert.equal(adb.device.key, key)
    if (adb.device.draws) return adb.device.draws(signal)
    if (adb.device.noDraw) throw Error('no reply')
    return { stream: key, count: 0, at: 100 }
  })
  t.after(async () => {
    await lab.close()
    for (const lease of leases) assert.equal(lease.releases, 1)
  })
  return { devices, leases, request: input => lab.request(input), lab, a: devices.get('android:a'), b: devices.get('android:b') }
}

test('each column pins its own transport and samples the activity owner for the current user', async t => {
  const { request, leases, a, b } = fixture(t)
  b.noDraw = true
  const [first, duplicate, other] = await Promise.all([request(read('a')), request(read('a')), request(read('b'))])
  assert.deepEqual(first.target, { generation: 101, pid: 12, uid: '1010000', user: '10', name: 'custom.main' })
  assert.equal(first.bundle, 'test.app')
  assert.equal(first.sample.rss, 24576)
  assert.equal(first.sample.draws.count, 0)
  assert.deepEqual(first, duplicate)
  assert.equal(a.reads, 1)
  assert.equal(other.target.generation, 102)
  assert.equal(other.sample.state, 'ok')
  assert.equal(other.sample.draws, undefined)
  a.app = 'next.app'
  assert.equal((await request(read('a'))).bundle, a.app)
  assert.equal(leases.length, 2)
  assert.equal((await request(read('a', 'b'))).sample.state, 'changed')
  assert.equal((await request(read('a', 'a', 42))).sample.state, 'changed')
  await request(stop('a'))
  assert.equal(leases[0].releases, 1)
  assert.equal((await request(read('b'))).target.generation, 102)
  assert.equal(leases[1].releases, 0)
})

test('loss during a read releases one column, rejects the late sample and requires a fresh attachment', async t => {
  const { request, leases, a, devices } = fixture(t)
  const started = Promise.withResolvers()
  a.sample = signal => new Promise(resolve => {
    started.resolve(signal)
    signal.addEventListener('abort', resolve, { once: true })
  })
  const pending = request(read('a'))
  const signal = await started.promise
  await request(read('b'))
  devices.delete(a.key)
  leases[0].lost.resolve()
  assert.equal((await pending).sample.state, 'changed')
  assert.ok(signal.aborted)
  assert.equal(leases[0].releases, 1)
  assert.equal((await request(read('b'))).target.generation, 102)
  devices.set(a.key, { ...target('a'), androidAttachment: 42 })
  assert.equal((await request(read('old', 'a'))).sample.state, 'changed')
  assert.equal((await request(read('new', 'a', 42))).target.generation, 103)
  assert.equal(leases[1].releases, 0)
})

test('stop and teardown wait for late acquisition, release once and never sample a cancelled column', async t => {
  const { request, lab, leases, a } = fixture(t)
  const opening = Promise.withResolvers()
  a.opening = opening.promise
  const pending = request(read('a'))
  await request(read('b'))
  const cleanup = Promise.all([request(stop('a')), lab.close(), lab.close()])
  await tick()
  assert.equal(leases[0].signal.aborted, true)
  assert.equal(leases[1].releases, 1)
  opening.resolve()
  await cleanup
  assert.equal((await pending).sample.state, 'changed')
  assert.equal(a.reads, undefined)
  assert.equal(leases[0].releases, 1)
  assert.equal((await request(read('a'))).target.generation, 103)
})

test('permission errors, missing ownership and stale process or connection data stay local', async t => {
  const { request, leases, a } = fixture(t)
  a.denied = true
  const denied = await Promise.all([request(read('a')), request(read('a'))])
  assert.deepEqual(denied.map(row => row.sample.state), ['unavailable', 'unavailable'])
  a.denied = false
  a.noProcesses = true
  assert.deepEqual(await request(read('a')), { bundle: 'test.app', sample: { state: 'unavailable' } })
  delete a.noProcesses
  a.rows = '*APP* UID 1010000 ProcessRecord{c 12:unrelated.worker/u10a0}'
  assert.deepEqual(await request(read('a')), { bundle: 'test.app', sample: { state: 'unavailable' } })
  a.rows = [12, 13].map(pid => `*APP* UID 1010000 ProcessRecord{c ${pid}:test.app/u10a0}`).join('\n')
  assert.equal((await request(read('a'))).sample.state, 'unavailable')
  assert.equal(a.reads, undefined)
  delete a.rows
  a.user = '11'
  assert.equal((await request(read('a'))).sample.state, 'changed')
  assert.equal(leases[0].releases, 1)
  a.user = '10'
  a.sample = () => { leases[1].stale = true }
  assert.deepEqual(await request(read('a')), { sample: { state: 'changed' } })
  assert.equal(leases[1].releases, 1)
  a.sample = () => { a.ambiguousIdentity = true }
  assert.equal((await request(read('a'))).sample.state, 'changed')
  assert.equal(leases[2].releases, 1)
  assert.equal((await request(read('b'))).sample.state, 'ok')
})

test('a failed process read cancels only its own draw and leaves both leases usable', async t => {
  const { request, a, b, leases } = fixture(t)
  let cancelled = 0
  a.draws = signal => new Promise(resolve => {
    signal.addEventListener('abort', () => { cancelled++; resolve() }, { once: true })
  })
  a.sample = () => { throw Error('permission denied') }
  const [denied, ok] = await Promise.all([request(read('a')), request(read('b'))])
  assert.equal(denied.sample.state, 'unavailable')
  assert.equal(denied.bundle, 'test.app')
  assert.equal(denied.target.pid, 12)
  assert.equal(ok.sample.draws.stream, b.key)
  assert.equal(cancelled, 1)
  delete a.draws
  delete a.sample
  assert.equal((await request(read('a'))).target.generation, 101)
  assert.equal((await request(read('b'))).target.generation, 102)
  assert.equal(leases.length, 2)
})

test('malformed, unsupported, conflicting or excess requests cannot open new transports', async t => {
  const { request, devices, leases, a } = fixture(t)
  for (const bad of [null, {}, { ...read('a'), command: 'open' }, read(''), read('x'.repeat(129), 'a'),
    { ...read('a'), key: 'other' }, read('a', 'a', 0), read('a', 'a', 1.5)])
    assert.equal((await request(bad)).sample.state, 'unavailable')
  for (const change of [{ state: 'offline' }, { ambiguousIdentity: true }, { transientIdentity: true },
    { platform: 'ios' }, { key: 'android:b' }, { androidAttachment: undefined }]) {
    devices.set(a.key, { ...a, ...change })
    assert.equal((await request(read('a'))).sample.state, 'changed')
  }
  assert.equal(leases.length, 0)
  for (let i = 0; i < 8; i++) await request(read('column-' + i, 'b'))
  assert.equal((await request(read('extra', 'b'))).sample.state, 'unavailable')
  assert.equal(leases.length, 8)
  await request(stop('column-2'))
  assert.equal((await request(read('extra', 'b'))).sample.state, 'ok')
})
