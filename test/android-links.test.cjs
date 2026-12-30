// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')

const app = 'com.example.notes'
const key = 'android:fixture'
const url = "notes://open/42?title=kids';$(echo)&token=example-only#today"
const request = {
  key, platform: 'android', connectionGeneration: 7, androidUserId: '12', app, url, marker: 'Read & edit',
}
const accepted = `Starting: Intent { act=android.intent.action.VIEW dat=${url} }\nStatus: ok\nComplete`
const activity = `topResumedActivity=ActivityRecord{6cbb u12 ${app}/.Main t8}`
const xml = `<hierarchy><node package="${app}" text="Read &amp; edit" enabled="true" bounds="[4,10][108,70]"/></hierarchy>`

function fixture(t) {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const cancel = new AbortController()
  const calls = []
  const commands = []
  const raw = { activity, xml, user: '12', packages: 'package:' + app, start: accepted, exit: 0 }
  class AndroidConnectionChanged extends Error {}
  const lease = { generation: 7, assertCurrent() { if (raw.lost) throw new AndroidConnectionChanged() } }
  const adb = { subprocess: { noneProtocol: { async spawn(script) {
    const command = script.startsWith('trap ') && script.includes('uiautomator dump ') ? 'xml'
      : script.startsWith('dumpsys activity activities |') ? 'activity'
      : script.startsWith('am start ') ? 'start'
      : script.startsWith('am get-current-user;') ? 'user'
      : script.startsWith('pm list packages --user 12 com.example.notes;') ? 'packages' : undefined
    if (!command) throw Error('Unexpected ADB command')
    calls.push(command)
    if (command === 'start') commands.push(script)
    now += command === 'xml' ? 500 : 10
    let output = typeof raw[command] === 'function' ? raw[command](script) : raw[command]
    if (script.includes('SCRCPY_EXIT') && !(command === 'start' && raw.missingExit)) {
      output += `\nSCRCPY_EXIT:${command === 'start' ? raw.exit : 0}\n`
    }
    return { output: new ReadableStream({ start(c) { c.enqueue(Buffer.from(output)); c.close() } }),
      exited: Promise.resolve(), kill() {} }
  } } } }
  const api = load('src/main/lib/devices/androidLinks.ts', {
    '@xmldom/xmldom': require('@xmldom/xmldom'),
    './android': { AndroidConnectionChanged, withAndroidAdb: (target, fn) => {
      assert.deepEqual(target, { key, connectionGeneration: 7 })
      return fn(adb, lease)
    } },
    './androidAppMetadata': {},
    'node:timers/promises': { setTimeout: async ms => { now += ms } },
  })
  return { calls, commands, lease, raw, cancel, run: overrides => api.openAndroidLink({ ...request, ...overrides }, cancel.signal) }
}

test('dispatches one quoted browsable VIEW, then verifies the same foreground user, activity and exact text', async t => {
  const f = fixture(t)
  let dumps = 0
  f.raw.xml = script => {
    if (++dumps === 1) return `cat: ${script.match(/uiautomator dump (\S+)/)[1]}: No such file or directory\n`
    return dumps === 2 ? xml.replace('edit', 'editing') : xml
  }
  assert.deepEqual(await f.run(), { receipt: 'accepted', state: 'matched', foreground: app })
  assert.equal(dumps, 3)
  assert.deepEqual(f.commands, [
    'am start -W --user 12 -a android.intent.action.VIEW -c android.intent.category.BROWSABLE ' +
    "-p com.example.notes -d 'notes://open/42?title=kids'\"'\"';$(echo)&token=example-only#today'; " +
    "printf '\\nSCRCPY_EXIT:%d\\n' \"$?\"",
  ])
  assert.deepEqual(f.calls.slice(0, 4), ['user', 'packages', 'user', 'start'])
  assert.deepEqual(f.calls.slice(-4), ['activity', 'xml', 'activity', 'user'])
})

test('invalid scope and changes to the selected package, user or ADB generation block delivery', async t => {
  const f = fixture(t)
  for (const overrides of [{ androidUserId: undefined }, { androidUserId: '12;echo' }, { app: app + ';echo' },
    { marker: ' ' }, { url: 'file:///page' }, { platform: 'ios' }, { connectionGeneration: 0 }]) {
    assert.equal((await f.run(overrides)).receipt, 'unsent')
  }
  assert.deepEqual(f.calls, [])
  f.raw.packages = 'package:' + app + '.other'
  assert.deepEqual(await f.run(), { receipt: 'unsent', state: 'unmatched' })
  for (const change of [() => { f.raw.user = '0' }, () => { f.lease.generation++ }, () => { f.raw.lost = true }]) {
    f.raw.user = '12'
    f.lease.generation = 7
    f.raw.packages = () => { change(); return 'package:' + app }
    assert.deepEqual(await f.run(), { receipt: 'unsent', state: 'disconnected' })
  }
  assert.deepEqual(f.commands, [])
})

test('a launch echo alone, rejection, no match and missing exit status never verify a stale page or leak URI data', async t => {
  const f = fixture(t)
  for (const [reply, exit, receipt, state] of [
    ['Error: Activity not started, unable to resolve Intent ' + url, 1, 'unmatched', 'unmatched'],
    ['java.lang.SecurityException: Permission Denial ' + url, 1, 'rejected', 'rejected'],
    ['Error: Activity not started', 0, 'rejected', 'rejected'],
    ['Status: timeout\nComplete', 0, 'unknown', 'timeout'],
    ['Status: ok', 0, 'unknown', 'unavailable'],
    ['Warning: Activity not started because the current activity is being kept for the user.\nStatus: ok\nComplete',
      0, 'unknown', 'unavailable'],
  ]) {
    f.raw.start = 'Starting: Intent ' + url + '\n' + reply
    f.raw.exit = exit
    assert.deepEqual(await f.run(), { receipt, state })
  }
  f.raw.start = accepted
  f.raw.missingExit = true
  assert.deepEqual(await f.run(), { receipt: 'unknown', state: 'unavailable' })
  f.raw.start = () => { throw Error('ADB failure ' + url) }
  assert.deepEqual(await f.run(), { receipt: 'unknown', state: 'unavailable', foreground: undefined })
  assert.equal(f.commands.length, 8)
  assert.ok(!f.calls.includes('activity') && !f.calls.includes('xml'))
})

test('system chooser, ordinary system activity and unrelated app are distinct without reading their content', async t => {
  const f = fixture(t)
  for (const [component, state] of [
    ['android/com.android.internal.app.ResolverActivity', 'chooser'],
    ['com.android.intentresolver/.ChooserActivity', 'chooser'],
    ['android/.Other', 'wrongApp'],
    ['other.app/.ResolverActivity', 'wrongApp'],
    [app + '.other/.Main', 'wrongApp'],
  ]) {
    f.raw.activity = activity.replace(app + '/.Main', component)
    assert.deepEqual(await f.run(), { receipt: 'accepted', state, foreground: component.split('/')[0] })
  }
  assert.ok(!f.calls.includes('xml'))
})

test('a changed activity, another profile, hidden or other-package marker cannot satisfy the page check', async t => {
  const f = fixture(t)
  let token = 0
  for (const [front, content] of [
    [() => activity.replace('6cbb', String(++token)), xml],
    [activity.replace('u12', 'u0'), xml],
    [activity, xml.replace('enabled', 'visible-to-user="false" enabled')],
    [activity, xml.replace(app, 'other.app')],
  ]) {
    f.raw.activity = front
    f.raw.xml = content
    assert.equal((await f.run()).state, 'timeout')
  }
  assert.equal(f.commands.length, 4)
})

test('user change, disconnect and cancellation do not resend a request or accept a late match', async t => {
  const f = fixture(t)
  f.raw.xml = () => { f.raw.user = '0'; return xml }
  assert.deepEqual(await f.run(), { receipt: 'accepted', state: 'disconnected' })
  f.raw.user = '12'
  f.raw.xml = () => { f.raw.lost = true; return xml }
  assert.deepEqual(await f.run(), { receipt: 'accepted', state: 'disconnected' })
  f.raw.lost = false
  f.raw.xml = () => { f.cancel.abort(); return xml }
  assert.equal((await f.run()).state, 'cancelled')
  assert.equal((await f.run()).receipt, 'unsent')
  assert.equal(f.commands.length, 3)
})
