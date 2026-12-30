// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { suiteAppVersions } = load('src/main/automation/suiteAppVersions.ts')
const { variableTarget } = load('src/common/automation/workflowRetry.ts')
const { AutomationFault } = load('src/common/automation/protocol.ts')

const android = { platform: 'android', key: 'android:a', state: 'ready', transport: 'usb', connectionId: 'a', androidAttachment: 1 }
const ios = { platform: 'ios', key: 'ios:i', state: 'ready', transport: 'usb', connectionId: 'i', connectionGeneration: 2 }
const harmony = { platform: 'harmony', key: 'h', state: 'ready', connectionId: 'h', connectionGeneration: 3 }
const app = { android: 'demo.dev', ios: 'demo.ios', harmony: 'demo.hos' }
const script = { version: 1, project: { apps: { check: app } }, steps: [{ action: 'pause', ms: 10 }] }

function preview(inventory = [android], cases = [script]) {
  const devices = inventory.map(d => d.key)
  const targets = devices.map(device => variableTarget(inventory, device))
  const scripts = structuredClone(cases)
  const context = { signal: new AbortController().signal, deadline: Date.now() + 10000, clientId: 'test' }
  const seen = []
  const run = handler => suiteAppVersions(async (op, params) => {
    seen.push([op, params])
    if (op === 'devices.list') return { devices: inventory }
    if (op !== 'apps.list' && op !== 'apps.info') assert.fail(op)
    return handler(op, params)
  }, context, scripts, devices, targets)
  return { devices, targets, scripts, context, seen, run }
}

test('collect declared apps once per applicable device and alias, even for pause-only scripts', async () => {
  const extra = {
    version: 1, project: { apps: { second: app, absent: { ios: 'other.id' } } },
    steps: [{ action: 'open_app', platform: 'android', app: 'second' }],
  }
  const { run, seen } = preview([harmony, android, ios], [script, script, extra])
  const rows = await run((op, { device, bundle }) => {
    if (op === 'apps.info') return { bundleName: bundle, versionName: '1.2.3-rc+5', label: 'private' }
    if (device === android.key) return { bundles: [app.android], androidUserId: 0 }
    return [device === ios.key ? app.ios : app.harmony]
  })
  assert.deepEqual(rows, [
    { device: 'h', platform: 'harmony', alias: 'check', bundle: 'demo.hos', version: '1.2.3-rc+5' },
    { device: 'android:a', platform: 'android', alias: 'check', bundle: 'demo.dev', androidUserId: 0, version: '1.2.3-rc+5' },
    { device: 'android:a', platform: 'android', alias: 'second', bundle: 'demo.dev', androidUserId: 0, version: '1.2.3-rc+5' },
    { device: 'android:a', platform: 'android', alias: 'absent', bundle: '', androidUserId: 0 },
    { device: 'ios:i', platform: 'ios', alias: 'check', bundle: 'demo.ios', version: '1.2.3-rc+5' },
  ])
  assert.deepEqual(seen.filter(([op]) => op === 'apps.info'), [
    ['apps.info', { device: 'h', bundle: app.harmony }],
    ['apps.info', { device: 'android:a', bundle: app.android, androidUserId: 0 }],
    ['apps.info', { device: 'ios:i', bundle: app.ios }],
  ])
  assert.deepEqual(seen.filter(([op, p]) => op === 'apps.list' && p.device === android.key), [
    ['apps.list', { device: android.key, withAndroidUser: true }],
    ['apps.list', { device: android.key, withAndroidUser: true, androidUserId: 0 }],
  ])
})

test('skip unrelated platforms and never search labels, prefixes or fallback bundles', async () => {
  const only = { ...script, steps: [{ action: 'assert_app', platform: 'ios', app: 'check' }] }
  const rows = await preview([android, ios], [only]).run((op, params) => {
    assert.equal(op, 'apps.list')
    assert.deepEqual(params, { device: ios.key })
    return ['demo.ios2', 'Demo.ios']
  })
  assert.deepEqual(rows, [{ device: ios.key, platform: 'ios', alias: 'check', bundle: app.ios }])
  const missing = { ...only, steps: [{ action: 'assert_app', app: 'undeclared' }], project: { apps: {} } }
  assert.deepEqual(await preview([harmony], [missing]).run(assert.fail), [
    { device: 'h', platform: 'harmony', alias: 'undeclared', bundle: '' },
  ])
})

test('portable scripts without a project still require the reviewed connection but no inventory', async () => {
  const basic = { version: 1, steps: script.steps }
  const p = preview([android], [basic])
  assert.deepEqual(await p.run(assert.fail), [])
  assert.deepEqual(p.seen, [['devices.list', {}]])
  p.targets[0] = variableTarget([ios], ios.key)
  await assert.rejects(p.run(assert.fail), { code: 'NOT_FOUND' })
})

test('unavailable, mismatched and malformed metadata cannot supply a version', async () => {
  const unavailable = new AutomationFault('UNAVAILABLE', 'No application metadata')
  for (const info of [
    unavailable, { bundleName: 'other.app', versionName: '1' }, { bundleName: app.ios, version: '1', versionCode: 9 },
    ...['unknown', 'null', '', '1\n2', '1'.repeat(65), 42, undefined].map(versionName => ({ bundleName: app.ios, versionName })),
  ]) {
    const rows = await preview([ios]).run(op => {
      if (op === 'apps.list') return [app.ios]
      if (info === unavailable) throw unavailable
      return info
    })
    assert.deepEqual(rows, [{ device: ios.key, platform: 'ios', alias: 'check', bundle: app.ios }])
  }
})

test('pin the Android user, including when version lookup fails', async () => {
  for (const user of [-1, 1.5, 2147483648, '0', undefined]) {
    await assert.rejects(preview().run(() => ({ bundles: [app.android], androidUserId: user })), { code: 'INTERNAL' })
  }
  for (const failure of [false, true]) {
    await assert.rejects(preview().run((op, p) => {
      if (op === 'apps.list') return { bundles: [app.android], androidUserId: p.androidUserId === undefined ? 10 : 11 }
      assert.equal(p.androidUserId, 10)
      if (failure) throw new AutomationFault('UNAVAILABLE', 'Cannot read metadata')
      return { bundleName: app.android, versionName: '1' }
    }), { code: 'NOT_FOUND' })
  }
})

test('an app removed during the Android metadata read no longer supplies a version', async () => {
  const rows = await preview().run((op, p) => {
    if (op === 'apps.info') return { bundleName: app.android, versionName: '1.2' }
    return { androidUserId: 10, bundles: p.androidUserId === undefined ? [app.android] : [] }
  })
  assert.deepEqual(rows, [
    { device: android.key, platform: 'android', alias: 'check', bundle: app.android, androidUserId: 10 },
  ])
})

test('reject stale, duplicate or changed connections and never transfer a result to another selection', async () => {
  for (const change of [list => list.push(android), list => list.splice(0, 1), list => list[0].androidAttachment++]) {
    const inventory = [{ ...android }]
    const { run } = preview(inventory)
    change(inventory)
    await assert.rejects(run(assert.fail), { code: 'NOT_FOUND' })
  }
  const inventory = [{ ...ios }]
  await assert.rejects(preview(inventory).run(op => {
    if (op === 'apps.list') return [app.ios]
    inventory[0].connectionGeneration++
    return { bundleName: app.ios, versionName: '1.0' }
  }), { code: 'NOT_FOUND' })
})

test('reject invalid inputs before discovery and discard results if the reviewed scripts or devices change', async () => {
  for (const change of [
    p => p.devices.push(android.key), p => p.targets.pop(), p => p.targets[0] = '',
    p => p.scripts[0].project.apps.check.android = 'invalid name',
    p => p.scripts[0].steps = [{ action: 'open_app', name: 'Demo' }],
    p => p.scripts[0] = { version: 1, steps: [{ action: 'tap', platform: 'android', resourceId: 'other.app:id/go' }] },
    p => p.scripts.push({ ...script, project: { apps: { check: { android: 'other.dev' } } } }),
  ]) {
    const p = preview()
    change(p)
    await assert.rejects(p.run(assert.fail), { code: 'INVALID_ARGUMENT' })
    assert.deepEqual(p.seen, [])
  }
  for (const change of [p => p.scripts[0].steps[0].ms++, p => p.targets.pop(), p => p.devices.push('unexpected')]) {
    const p = preview([harmony])
    await assert.rejects(p.run(() => {
      change(p)
      return []
    }), { code: 'NOT_FOUND' })
  }
})

test('cancellation and permission failures are not missing versions', async () => {
  const p = preview([harmony])
  const abort = new AbortController()
  p.context.signal = abort.signal
  await assert.rejects(p.run(() => {
    abort.abort()
    return []
  }), { code: 'CANCELLED' })
  await assert.rejects(preview().run(() => {
    throw new AutomationFault('UNAUTHORIZED', 'Check phone')
  }), { code: 'UNAUTHORIZED' })
})
