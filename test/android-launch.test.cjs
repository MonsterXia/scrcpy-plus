// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')

const key = 'android:fixture'
const name = 'com.example.notes'
const scope = { platform: 'android', androidUserId: '12', connectionGeneration: 7 }
const request = { name, activity: name + '/.Main', scope, field: 'text', value: 'Read & edit' }
const launch = "am start --user 12 -n 'com.example.notes/.Main'"
const packages = 'package:com.example.notes uid:1210123\npackage:android uid:1201000'
const ps = '  PID   UID\n    1     0\n 2323 1201000'
const foreground = 'topResumedActivity=ActivityRecord{6cbb u12 com.example.notes/.Main t8}'
const node = '<node package="com.example.notes" text="Read &amp; edit" resource-id="com.example.notes:id/open" enabled="true" bounds="[4,10][108,70]"/>'
const hierarchy = content => '<?xml version="1.0"?><hierarchy rotation="0">' + content + '</hierarchy>'

function fixture(t) {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const cancel = new AbortController()
  const calls = []
  const raw = {
    'am get-current-user': '12',
    'getprop ro.build.version.release': '16',
    'pm list packages -U --user 12': packages,
    'ps -A -o PID,UID': ps,
    'cmd activity get-uid-state 1210123': '20 (NONEXISTENT)',
    [launch]: 'Starting: Intent { cmp=com.example.notes/.Main }',
    activity: foreground,
    xml: hierarchy(node),
  }
  const adb = { subprocess: { noneProtocol: { async spawn(script) {
    const command = script.startsWith('trap ') && script.includes('uiautomator dump ') ? 'xml'
      : script.startsWith('dumpsys activity activities |') ? 'activity' : script.split(';')[0]
    calls.push(command)
    const output = typeof raw[command] === 'function' ? raw[command]() : raw[command]
    if (output == null) throw Error('Unexpected command ' + script)
    now += command === 'xml' ? 900 : 10
    const bytes = output + (script.includes('SCRCPY_EXIT') ? '\nSCRCPY_EXIT:0\n' : '')
    return { output: new ReadableStream({ start(c) { c.enqueue(Buffer.from(bytes)); c.close() } }),
      exited: Promise.resolve(), kill() {} }
  } } } }
  const api = load('src/main/lib/devices/androidLaunch.ts', {
    '@xmldom/xmldom': require('@xmldom/xmldom'),
    './android': { withAndroidAdb: (target, fn) => {
      assert.deepEqual(target, { key, connectionGeneration: 7 })
      return fn(adb, { assertCurrent: () => { if (raw.lost) throw Error('Disconnected') } })
    } },
    './androidAppMetadata': {},
    'node:timers/promises': { setTimeout: async ms => { now += ms } },
  })
  return { calls, raw, cancel, run: overrides => api.measureLaunch(key, { ...request, ...overrides }, cancel.signal) }
}

test('stopped app: time starts at am start and ends at the first verified page, not a mirror frame', async t => {
  const f = fixture(t)
  let reads = 0
  f.raw.xml = () => hierarchy(++reads === 1 ? node.replace('edit', 'loading') : node)
  assert.deepEqual(await f.run(), { state: 'ready', before: 'stopped', release: '16', elapsedMs: 2140 })
  assert.equal(reads, 2)
  assert.equal(f.calls.filter(c => c === launch).length, 1)
  assert.ok(!f.calls.some(c => /force-stop|settings|screencap/.test(c)))
})

test('running app with a custom process: UID match means regular open, matches the exact resource ID', async t => {
  const f = fixture(t)
  f.raw['ps -A -o PID,UID'] += '\n3123 1210123'
  assert.deepEqual(await f.run({ field: 'resource-id', value: name + ':id/open' }),
    { state: 'ready', before: 'running', release: '16', elapsedMs: 950 })
  assert.ok(!f.calls.some(c => c.includes('get-uid-state')))
})

test('missing, conflicting, cross-user or shared UID evidence never proves cold start', async t => {
  const f = fixture(t)
  for (const [command, output] of [
    ['pm list packages -U --user 12', packages + '\npackage:shared uid:1210123'],
    ['pm list packages -U --user 12', 'package:com.example.notes uid:1201000\n' + packages],
    ['pm list packages -U --user 12', packages.replace('1210123', '10123')],
    ['ps -A -o PID,UID', 'PID UID'], ['ps -A -o PID,UID', ps + '\nmalformed'],
    ['cmd activity get-uid-state 1210123', '2 (TOP)'],
    ['cmd activity get-uid-state 1210123', 'Permission Denial'],
  ]) {
    const saved = f.raw[command]
    f.raw[command] = output
    const result = await f.run()
    assert.equal(result.before, 'unknown')
    assert.equal(result.state, 'ready')
    f.raw[command] = saved
  }
})

test('hidden, disabled, empty, other-package, password or partial matches time out without a duration', async t => {
  const f = fixture(t)
  f.raw.xml = hierarchy([
    '<node enabled="true" visible-to-user="false">' + node + '</node>',
    node.replace('enabled="true"', 'enabled="false"'), node.replace('[108,70]', '[4,10]'),
    node.replace(name, 'another.app'), node.replace('enabled', 'password="true" enabled'),
    node.replace('edit', 'edit more'),
  ].join(''))
  assert.deepEqual(await f.run(), { state: 'timeout', before: 'stopped', release: '16' })
  f.raw.xml = hierarchy(node)
  f.raw.activity = foreground.replace('u12', 'u0')
  assert.equal((await f.run()).state, 'timeout')
  let token = 0
  f.raw.activity = () => foreground.replace('6cbb', String(++token))
  assert.equal((await f.run()).state, 'timeout')
})

test('a missing resumed record during launch can recover, persistent absence is unavailable', async t => {
  const f = fixture(t)
  let reads = 0
  f.raw.activity = () => ++reads === 1 ? 'mResumedActivity=null' : foreground
  assert.equal((await f.run()).elapsedMs, 1220)
  f.raw.activity = 'mResumedActivity=null'
  assert.equal((await f.run()).state, 'unavailable')
})

test('page access errors and lost connections cannot produce timing claims', async t => {
  const f = fixture(t)
  for (const xml of ['Permission denied', hierarchy(''), hierarchy('<node>'), hierarchy('<!ENTITY x "value">')]) {
    f.raw.xml = xml
    assert.equal((await f.run()).state, 'unavailable')
  }
  f.raw.xml = () => { f.raw.lost = true; return hierarchy(node) }
  assert.equal((await f.run()).state, 'unavailable')
})

test('launch failure, cancellation, changed user and invalid input stop the operation', async t => {
  const f = fixture(t)
  f.raw[launch] = 'Error: Activity class does not exist'
  assert.equal((await f.run()).state, 'failed')
  assert.ok(!f.calls.includes('xml'))
  f.calls.length = 0
  await assert.rejects(f.run({ activity: 'other.app/.Main' }), /Invalid/)
  await assert.rejects(f.run({ field: 'package' }), /Invalid/)
  await assert.rejects(f.run({ value: ' ' }), /Invalid/)
  let userChecks = 0
  f.raw['am get-current-user'] = () => ++userChecks === 1 ? '12' : '0'
  assert.equal((await f.run()).state, 'failed')
  f.raw['am get-current-user'] = '12'
  f.raw['ps -A -o PID,UID'] = () => { f.cancel.abort(); return ps }
  await assert.rejects(f.run(), { name: 'AbortError' })
  assert.ok(!f.calls.includes(launch))
})
