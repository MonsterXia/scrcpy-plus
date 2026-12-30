// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const load = require('./helpers/load-automation.cjs')

// Keep package flags, active-user parsing and ActivityRecord handling real.
// The fake lease has no connection to ADB or a device registry.
const target = { key: 'android:fixture', androidAttachment: 7, packageName: 'example.test.shop' }
const mocks = {
  './android': {},
  './androidAppMetadata': {},
  './androidShell': {
    async readAndroidShell(adb, command, _limit, timeout, signal) {
      signal.throwIfAborted()
      const operation = command.split(';')[0]
      assert.equal(command, operation + "; printf '\\nSCRCPY_EXIT:%d\\n' \"$?\"")
      const result = adb.run(operation, timeout)
      return result + '\nSCRCPY_EXIT:0\n'
    },
    async readAndroidShellOutput(adb, command, _limit, _timeout, signal) {
      signal.throwIfAborted()
      assert.match(command, /^dumpsys activity activities \| grep /)
      return Buffer.from(adb.activity)
    },
  },
}
const apps = load('src/main/lib/devices/androidApps.ts', mocks)
const inspection = load('src/main/lib/devices/androidInspection.ts', mocks)
const metadata = (flags = 'DEBUGGABLE', installed = true) =>
  'Packages:\n  Package [example.test.shop] (ab):\n    flags=[' + flags + ']\n    User 11: installed=' + installed
const activity = (token = 'abc', name = target.packageName, user = 11) =>
  'topResumedActivity=ActivityRecord{' + token + ' u' + user + ' ' + name + '/.MainActivity t1}'
const scope = 'am broadcast --user 11 --receiver-registered-only -a io.scrcpyplus.EXPLORE_V1 -p example.test.shop '
const request = /^--es request ([a-f0-9-]{36}) --es target (read|home|catalog|detail) --es expected (none|[a-f0-9-]{36})$/

function fixture() {
  const lifetime = new AbortController()
  const row = { ...target, platform: 'android', transport: 'usb', state: 'ready' }
  const sent = []
  const adb = {
    user: '11', activity: activity(), metadata: metadata(), connected: true,
    page: 'home', revision: randomUUID(), checks: 0, acquisitions: 0, releases: 0, dispatches: 0,
    run(command, timeout) {
      if (command === 'am get-current-user') return adb.user
      if (command === 'dumpsys package example.test.shop') return adb.metadata
      assert.ok(command.startsWith(scope), command)
      assert.equal(timeout, 5000)
      const [, id, action, expected] = command.slice(scope.length).match(request)
      assert.ok(!sent.some(call => call.id === id))
      assert.equal(expected, action === 'read' ? 'none' : adb.revision)
      sent.push({ id, action, expected })
      if (action !== 'read') {
        assert.equal(adb.dispatches, sent.filter(call => call.action !== 'read').length)
        adb.page = action
        adb.revision = randomUUID()
      }
      const line = 'Broadcast completed: result=-1, data="sp1:' + id + ':' + adb.page + ':' + adb.revision + '"'
      return adb.reply ? adb.reply(line, action) : 'Broadcasting: Intent { ... }\r\n' + line
    },
  }
  const { openAndroidShop } = load('src/main/automation/androidExploration.ts', {
    '../lib/devices/androidApps': apps,
    '../lib/devices/androidInspection': inspection,
    '../lib/devices/android': {
      async acquireAndroidAdb(selected, signal) {
        assert.deepEqual(selected, { key: target.key, androidAttachment: 7 })
        signal.throwIfAborted()
        adb.acquisitions++
        return {
          adb,
          current: () => adb.connected && !adb.releases,
          async verifyAttachment() { adb.checks++ },
          async release() { adb.releases++ },
        }
      },
    },
  })
  const open = (selected = target) => openAndroidShop(selected, key => key === row.key ? row : undefined, lifetime.signal)
  return { adb, row, lifetime, sent, open, dispatch: () => adb.dispatches++ }
}

test('Android exploration pins user, app and attachment and verifies the page before and after each dispatch', async () => {
  const { adb, sent, open, dispatch } = fixture()
  const shop = await open()
  assert.equal(shop.live(), true)
  for (const [from, to] of [['home', 'catalog'], ['catalog', 'detail'], ['detail', 'home']])
    await shop.visit(from, to, dispatch)
  assert.equal(adb.dispatches, 3)
  assert.deepEqual(sent.map(call => call.action), [
    'read', 'read', 'catalog', 'read', 'read', 'detail', 'read', 'read', 'home', 'read',
  ])
  assert.equal(adb.acquisitions, 1)
  assert.ok(adb.checks >= 3)
  await shop.release()
  assert.equal(adb.releases, 1)
  assert.equal(shop.live(), false)
})

test('Android exploration refuses untrusted targets before requesting an ADB lease', async () => {
  const { row, adb, open } = fixture()
  await assert.rejects(open({ ...target, packageName: 'example.test.shop --user 0' }), /package name/)
  row.transport = 'tcp'
  await assert.rejects(open(), /Device unavailable/)
  row.transport = 'usb'
  row.ambiguousIdentity = true
  await assert.rejects(open(), /Device unavailable/)
  assert.equal(adb.acquisitions, 0)
})

for (const [label, change] of [
  ['missing foreground', adb => { adb.activity = '' }],
  ['different app', adb => { adb.activity = activity('abc', 'example.other') }],
  ['different foreground user', adb => { adb.activity = activity('abc', target.packageName, 0) }],
  ['release package', adb => { adb.metadata = metadata('HAS_CODE') }],
  ['system debug package', adb => { adb.metadata = metadata('SYSTEM DEBUGGABLE') }],
  ['updated system package', adb => { adb.metadata = metadata('UPDATED_SYSTEM_APP DEBUGGABLE') }],
  ['uninstalled package', adb => { adb.metadata = metadata('DEBUGGABLE', false) }],
  ['ambiguous package', adb => { adb.metadata += '\n' + metadata() }],
  ['no receiver', adb => { adb.reply = () => 'Broadcast completed: result=0' }],
  ['wrong starting page', adb => { adb.page = 'detail' }],
]) test('Android exploration releases a rejected lease on ' + label, async () => {
  const { adb, open, sent } = fixture()
  change(adb)
  await assert.rejects(open(), /App unavailable|debug build|not installed|Ambiguous|receipt/)
  assert.equal(adb.releases, 1)
  assert.ok(sent.every(call => call.action === 'read'))
})

for (const [label, change] of [
  ['Activity replacement', ({ adb }) => { adb.activity = activity('def') }],
  ['app exit during preflight', ({ adb }) => { adb.reply = line => { adb.activity = ''; return line } }],
  ['user switch', ({ adb }) => { adb.user = '0' }],
  ['release build replacement', ({ adb }) => { adb.metadata = metadata('HAS_CODE') }],
  ['USB reattachment', ({ row }) => { row.androidAttachment++ }],
  ['lease invalidation', ({ adb }) => { adb.connected = false }],
  ['manual takeover', ({ lifetime }) => lifetime.abort()],
  ['changed page revision', ({ adb }) => { adb.revision = randomUUID() }],
]) test('Android exploration prevents dispatch on ' + label, async () => {
  const f = fixture()
  const shop = await f.open()
  change(f)
  await assert.rejects(shop.visit('home', 'catalog', f.dispatch))
  assert.equal(f.adb.dispatches, 0)
  assert.ok(f.sent.every(call => call.action === 'read'))
  await shop.release()
  assert.equal(f.adb.releases, 1)
})

test('Android exploration rejects unsafe links and stale origin before dispatch', async () => {
  const { adb, open, dispatch } = fixture()
  const shop = await open()
  await assert.rejects(shop.visit('home', 'detail', dispatch), /Page changed/)
  await assert.rejects(shop.visit('home', 'pay', dispatch), /Page changed/)
  await shop.visit('home', 'catalog', dispatch)
  await assert.rejects(shop.visit('home', 'catalog', dispatch), /Page changed/)
  assert.equal(adb.dispatches, 1)
  await shop.release()
})

for (const [label, alter] of [
  ['missing', () => ''],
  ['duplicated', line => line + '\n' + line],
  ['replayed request', (line, f) => line.replace(f.sent.at(-1).id, f.sent[0].id)],
  ['wrong destination', line => line.replace(':catalog:', ':home:')],
  ['invalid revision', (line, f) => line.replace(f.adb.revision, '-'.repeat(36))],
  ['unchanged revision', (line, f) => line.replace(f.adb.revision, f.sent.at(-1).expected)],
  ['activity lost after dispatch', (line, f) => { f.adb.activity = ''; return line }],
  ['unconfirmed new page', (line, f) => { f.adb.revision = randomUUID(); return line }],
]) test('Android exploration rejects ' + label + ' receipt without resending', async () => {
  const f = fixture()
  const shop = await f.open()
  f.adb.reply = (line, action) => action === 'read' ? line : alter(line, f)
  await assert.rejects(shop.visit('home', 'catalog', f.dispatch), /receipt|Activity changed|Unverified destination/)
  assert.equal(f.adb.dispatches, 1)
  assert.equal(f.sent.filter(call => call.action === 'catalog').length, 1)
  await shop.release()
  assert.equal(f.adb.releases, 1)
})
