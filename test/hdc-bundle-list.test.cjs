// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const load = require('./helpers/load-automation.cjs')

const framed = "bm dump -a; printf '\\nSCRCPY_APP_EXIT:%s\\n' \"$?\""
const confirmed = text => text + '\nSCRCPY_APP_EXIT:0\n'

function service(shell) {
  return load('src/main/lib/hdc/bundleList.ts', { './base': { shell } })
}

test('the default list trims rows and preserves order, duplicate names and interior blanks', async () => {
  const calls = []
  const { getBundles } = service(async (...args) => {
    calls.push(args)
    return confirmed('  \r\n heading \r\n  example.second  \r\n \t\r\ncom.ohos.clock\r\nexample.second\n  ')
  })
  assert.deepEqual(await getBundles('desktop'), ['example.second', '', 'com.ohos.clock', 'example.second'])
  assert.deepEqual(calls, [['desktop', framed, undefined]])
})

test('only a confirmed header without bundle rows yields an empty inventory', async () => {
  for (const reply of ['', '\t\r\n', 'heading\nexample.trunc', 'heading\nSCRCPY_APP_EX',
    'heading\nSCRCPY_APP_EXIT:1\n', confirmed(''), confirmed('[Fail] unavailable')]) {
    const { getBundles } = service(async () => reply)
    await assert.rejects(getBundles('phone', true, { deviceKey: 'phone' }), /inventory was not confirmed/)
  }
  const { getBundles } = service(async () => confirmed('heading\r\n'))
  assert.deepEqual(await getBundles('phone', true, { deviceKey: 'phone' }), [])
})

test('the foreground predicate and filtered listing agree on prefix and exact-name cases', async () => {
  const system = [
    'com.huawei.hmos', 'com.huawei.hmos.clock', 'com.huawei.hmsExtra',
    'com.huawei.msdp.framework', 'com.ohos2',
    'ohos.global.systemres', 'com.huawei.associateassistant', 'com.huawei.batterycare',
    'com.huawei.shell_assistant', 'com.usb.right',
  ]
  const other = [
    'Com.huawei.hmos.clock', 'com.huawei.HmsExtra', 'example.com.ohos',
    'ohos.global.systemres.extra', 'com.huawei.associateassistant2', 'com.huawei.batterycareX',
    'com.huawei.shell_assistant.extra', 'com.usb.rights', 'COM.USB.RIGHT', 'example.application',
  ]
  const reply = ['heading', ...system, ...other].join('\n')
  const { isSystemBundle, getBundles } = service(async () => confirmed(reply))
  for (const name of system) assert.equal(isSystemBundle(name), true, name)
  for (const name of other) assert.equal(isSystemBundle(name), false, name)
  assert.deepEqual(await getBundles('desktop', false), other)
})

test('overlapping requests retain their target, context and filter when the second finishes first', async () => {
  const pending = new Map()
  const { getBundles } = service((key, command, context) => {
    assert.equal(command, framed)
    assert.equal(pending.has(key), false)
    return new Promise(resolve => pending.set(key, { resolve, context }))
  })
  const tablet = { deviceKey: 'tablet' }
  const phone = { deviceKey: 'phone' }
  const first = getBundles('tablet', false, tablet)
  const second = getBundles('phone', true, phone)
  assert.equal(pending.get('tablet').context, tablet)
  assert.equal(pending.get('phone').context, phone)
  pending.get('phone').resolve(confirmed('heading\ncom.ohos.phone'))
  assert.deepEqual(await second, ['com.ohos.phone'])
  pending.get('tablet').resolve(confirmed('heading\ncom.ohos.tablet\nexample.tablet'))
  assert.deepEqual(await first, ['example.tablet'])
})

test('a disconnected target surfaces the original shell error after one call', async () => {
  const error = new Error('target disconnected')
  const context = { deviceKey: 'disconnected' }
  const calls = []
  const { getBundles } = service(async (...args) => {
    calls.push(args)
    throw error
  })
  await assert.rejects(getBundles('disconnected', false, context), actual => actual === error)
  assert.deepEqual(calls, [['disconnected', framed, context]])
})
