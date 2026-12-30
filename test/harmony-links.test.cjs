// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { format } = require('node:util')
const load = require('./helpers/load-automation.cjs')

const key = 'HDC_FIXTURE'
const app = 'com.example.notes'
const url = "notes://open/42?title=kids';$(echo)&token=fixture-only#today"
const web = 'https://example.test/open/42?token=fixture-only'
const uri = 'usage: aa start\n  -U, --uri <uri>'
const help = uri + '\n  -A, --action <action>'
const accepted = 'start ability successfully.\nSCRCPY_LINK_EXIT:0'
const packages = `ID:\n  ${app}\nSCRCPY_APP_EXIT:0`
const activity = `AppRunningRecord ID #8\n  process name [${app}]\n  pid #42 uid #20\n  state #FOREGROUND`
const xml = `<Text bundleName="${app}" visible="true" enabled="true" bounds="[2,2][50,20]" text="Hello"/>`

function fixture(t) {
  const calls = [], launches = [], logs = []
  const raw = { help, packages, start: accepted, activity, xml }
  const cancel = new AbortController()
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
    t.mock.method(console, method, (...args) => logs.push(format(...args)))
  }
  const log = load('src/share/common/log.ts', { './util': { isDev: () => true } }).default
  const effects = { 'share/main/lib/util': { handleEvent() {} }, 'share/common/log': log }
  const base = load('src/main/lib/hdc/base.ts', effects)
  const read = async name => {
    calls.push(name)
    now += 10
    return typeof raw[name] === 'function' ? raw[name]() : raw[name]
  }
  const client = {
    options: { host: '127.0.0.1', port: 8710 },
    async getTarget(device) {
      assert.equal(device, key)
      return { async shell(command, beforeDispatch, signal) {
        const name = command === 'aa start -h' ? 'help'
          : command.startsWith('bm dump -a; printf ') ? 'packages'
          : command.startsWith('aa start ') ? 'start'
          : command === 'aa dump -a' ? 'activity'
          : command === 'aa dump -r' ? 'processes' : undefined
        assert.ok(name, 'unexpected HDC command')
        if (name === 'start') raw.beforeStart?.()
        beforeDispatch()
        signal.throwIfAborted()
        if (name === 'start') launches.push(command)
        return { readAll: async () => Buffer.from(await read(name)) }
      } }
    },
  }
  base.init(client)
  const target = { key, platform: 'harmony', connectionGeneration: base.bindHdcRoute(key).generation }
  const api = load('src/main/lib/hdc/appLinks.ts', {
    ...effects, './base': base,
    '@xmldom/xmldom': require('@xmldom/xmldom'),
    'node:timers/promises': { setTimeout: async ms => { now += ms } },
    './uitest': { async dumpWindowHierarchy(device, context) {
      assert.equal(device, key)
      assert.equal(context.deviceKey, key)
      return context.wait(() => read('xml'))
    } },
  })
  t.after(() => assert.doesNotMatch(logs.join('\n'), /fixture-only|notes:\/\/open|example\.test\/open/))
  return {
    calls, launches, logs, raw, cancel,
    disconnect: () => base.invalidateHdcTarget(key),
    probe: () => api.checkHarmonyLink(target, cancel.signal),
    run: overrides => api.openHarmonyLink({ ...target, app, url, marker: 'Hello', ...overrides }, cancel.signal),
  }
}

test('HDC probes only the current shell help, distinguishing URI, viewData and missing support', async t => {
  const f = fixture(t)
  for (const [description, capability] of [
    [uri, 'uri'], [help, 'viewData'], ['-A, --action <action>', 'unavailable'], ['permission denied', 'unavailable'],
  ]) {
    f.raw.help = description
    assert.equal(await f.probe(), capability)
  }
  f.disconnect()
  assert.equal(await f.probe(), 'disconnected')
  assert.deepEqual(f.calls, ['help', 'help', 'help', 'help'])
  assert.deepEqual(f.launches, [])
})

test('URI and viewData dispatch once each, with scoped page evidence and no URI in debug logs', async t => {
  const f = fixture(t)
  f.raw.help = uri
  assert.deepEqual(await f.run(), { receipt: 'accepted', state: 'matched', foreground: app })
  assert.deepEqual(f.calls, ['help', 'packages', 'start', 'activity', 'xml', 'activity'])
  f.raw.help = help
  f.raw.activity = 'Mission ID #8\n  AbilityRecord ID #1'
  f.raw.processes = activity
  assert.deepEqual(await f.run({ url: web }), { receipt: 'accepted', state: 'matched', foreground: app })
  assert.deepEqual(f.calls.slice(6), ['help', 'packages', 'start', 'activity', 'processes', 'xml', 'activity', 'processes'])
  assert.equal(f.launches.length, 2)
  assert.ok(f.launches[0].startsWith("aa start -U 'notes://open/42?title=kids'\"'\"';$(echo)&token=fixture-only#today'; printf "))
  assert.ok(f.launches[1].startsWith(`aa start -A ohos.want.action.viewData -U '${web}'; printf `))
  for (const command of f.launches) assert.match(command, /SCRCPY_LINK_EXIT:%[sd]\\n' "\$\?"$/)
  assert.ok(f.logs.some(line => line.includes('hdcBase')), 'debug logging is active')
})

test('a stale connection, unavailable capability or missing exact package prevents opening', async t => {
  const f = fixture(t)
  f.raw.help = uri
  assert.equal((await f.run({ url: web })).receipt, 'unsent')
  f.raw.help = 'usage: aa start'
  assert.equal((await f.run()).receipt, 'unsent')
  f.raw.help = help
  f.raw.packages = packages.replace(app, app + '.other')
  assert.deepEqual(await f.run(), { receipt: 'unsent', state: 'unmatched' })
  f.raw.packages = packages.replace('EXIT:0', 'EXIT:1')
  assert.equal((await f.run()).receipt, 'unsent')
  f.raw.packages = packages
  f.raw.beforeStart = f.disconnect
  assert.deepEqual(await f.run(), { receipt: 'unsent', state: 'disconnected' })
  const calls = f.calls.length
  assert.deepEqual(await f.run(), { receipt: 'unsent', state: 'disconnected' })
  assert.equal(f.calls.length, calls)
  assert.deepEqual(f.launches, [])
})

test('unmatched, rejected and unconfirmed replies cannot trigger a retry, disclose a URI or verify an old page', async t => {
  const f = fixture(t)
  for (const [reply, receipt, state] of [
    ['error: no matching ability.\nSCRCPY_LINK_EXIT:1', 'unmatched', 'unmatched'],
    ['error: 10103101\nSCRCPY_LINK_EXIT:1', 'unmatched', 'unmatched'],
    ['error: 10106101\nSCRCPY_LINK_EXIT:1', 'unknown', 'unavailable'],
    ['error: permission denied.\nSCRCPY_LINK_EXIT:1', 'rejected', 'rejected'],
    ['start ability successfully.', 'unknown', 'unavailable'],
    [url + '\nSCRCPY_LINK_EXIT:0', 'unknown', 'unavailable'],
    [() => { throw Error('HDC response error ' + url) }, 'unknown', 'unavailable'],
  ]) {
    f.raw.start = reply
    const count = f.launches.length
    const { foreground, ...result } = await f.run()
    assert.equal(foreground, undefined)
    assert.deepEqual(result, { receipt, state })
    assert.equal(f.launches.length, count + 1)
  }
  assert.ok(!f.calls.includes('activity') && !f.calls.includes('xml'))
})

test('the previous foreground may outlast the receipt without reading its layout or resending the URI', async t => {
  const f = fixture(t)
  let reads = 0
  f.raw.activity = () => ++reads < 4 ? activity.replace(app, 'previous.app') : activity
  assert.deepEqual(await f.run(), { receipt: 'accepted', state: 'matched', foreground: app })
  assert.equal(f.launches.length, 1)
  assert.deepEqual(f.calls.slice(3), ['activity', 'activity', 'activity', 'activity', 'xml', 'activity'])
})

test('wrong app, unstable PID, hidden text and another bundle never satisfy the expected page', async t => {
  const f = fixture(t)
  f.raw.activity = activity.replace(app, 'another.app')
  assert.deepEqual(await f.run(), { receipt: 'accepted', state: 'wrongApp', foreground: 'another.app' })
  assert.ok(!f.calls.includes('xml'))
  let pid = 100
  for (const [front, content] of [
    [() => activity.replace('#42', '#' + ++pid), xml],
    [activity, xml.replace('visible="true"', 'visible="false"')],
    [activity, '<Row visible="false">' + xml + '</Row>'],
    [activity, '<Row truncated="true">' + xml + '</Row>'],
    [activity, xml.replace('enabled="true"', 'enabled="false"')],
    [activity, xml.replace('visible="true"', 'password="true"')],
    [activity, xml.replace('[50,20]', '[2,20]')],
    [activity, xml.replace('bundleName', 'label')],
    [activity, xml.replace(app, 'another.app')],
    [activity, xml.replace('Hello', 'Hello there')],
  ]) {
    f.raw.activity = front
    f.raw.xml = content
    const count = f.launches.length
    const result = await f.run()
    assert.equal(result.receipt, 'accepted')
    assert.equal(result.state, 'timeout')
    assert.equal(f.launches.length, count + 1)
  }
})

test('an owned parent permits an exact child text match only when both foreground samples agree', async t => {
  const f = fixture(t)
  f.raw.xml = '<Row bundleName="' + app + '">' + xml.replace('bundleName', 'label') + '</Row>'
  assert.deepEqual(await f.run(), { receipt: 'accepted', state: 'matched', foreground: app })
  f.raw.xml = () => { f.disconnect(); return xml }
  assert.deepEqual(await f.run(), { receipt: 'accepted', state: 'disconnected' })
  assert.equal(f.launches.length, 2)
})

test('a late success on a retired route remains unknown and cannot reopen the same device key', async t => {
  const f = fixture(t)
  f.raw.start = () => { f.disconnect(); return accepted }
  assert.deepEqual(await f.run(), { receipt: 'unknown', state: 'disconnected' })
  assert.deepEqual(f.calls, ['help', 'packages', 'start'])
  assert.equal(f.launches.length, 1)
})

test('cancellation during a page read discards the late match and does not send again', async t => {
  const f = fixture(t)
  f.raw.xml = () => { f.cancel.abort(); return xml }
  const result = await f.run()
  assert.equal(result.receipt, 'accepted')
  assert.equal(result.state, 'cancelled')
  assert.equal((await f.run()).receipt, 'unsent')
  assert.equal(f.launches.length, 1)
})
