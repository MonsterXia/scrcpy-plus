// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const path = require('node:path')
const { Hdc, UiDriver } = require('@scrcpy-plus/hdc-client')

test('Target constructs a distinct driver for each call and forwards SDK overrides', async () => {
  const target = Hdc.createClient().getTarget('fixture')
  const driver = await target.createUiDriver('fixture.so', '1.1.42')
  assert.ok(driver instanceof UiDriver)
  assert.equal(driver.target, target)
  assert.equal(driver.sdkPath, 'fixture.so')
  assert.equal(driver.sdkVersion, '1.1.42')
  assert.equal(driver.sdkSha256, undefined)
  const defaultDriver = await target.createUiDriver('', '')
  assert.notEqual(driver, defaultDriver)
  assert.equal(defaultDriver.sdkPath, path.resolve(__dirname, '../resources/uitestkit_sdk/uitest_agent_v1.1.3.so'))
  assert.equal(defaultDriver.sdkVersion, '1.1.3')
  assert.equal(defaultDriver.sdkSha256, '6a76d6047b367b0e00be627daf212d3baa5b20566131cbe298abe7cdf6639b53')
  const pins = require('../vendor/harmony-host/members.json')
  const { deviceArchives } = await import('../script/resources.mjs')
  const [, kit] = deviceArchives('win32', 'x64')
  assert.equal(kit.sourcePaths[path.basename(defaultDriver.sdkPath)], 'devicetest/res/prototype/native/uitest_agent_v1.1.3.so')
  assert.equal(defaultDriver.sdkSha256, pins[kit.sha256][path.basename(defaultDriver.sdkPath)])
})

test('reuse an existing compatible control process and the first matching forward', async () => {
  const commands = []
  const target = {
    async shell(command) {
      commands.push(command)
      const text = command === 'pidof uitest' ? '44' : 'UITEST_AGENT_LIBRARY@v1.1.5\nUITEST_AGENT_INSPECTED'
      return { readAll: async () => Buffer.from(text) }
    },
    async listForwards() {
      return [{ remote: 'tcp:8013', local: 'tcp:8' }, { remote: 'tcp:8012', local: 'tcp:65001' }, { remote: 'tcp:8012', local: 'tcp:65002' }]
    },
  }
  const d = new UiDriver(target)
  assert.equal(await d.start(), false)
  assert.equal(d.port, 65001)
  assert.equal(commands.length, 2)
  assert.equal(commands[0], 'pidof uitest')
})

test('new TCP route uses an available local port and publishes it only after success', async () => {
  const d = new UiDriver({})
  const mapping = []
  d.shell = async () => ''
  d.shouldUpdateSdk = async () => false
  d.target.listForwards = async () => []
  d.target.forward = async (local, remote) => { mapping.push([local, remote]) }
  assert.equal(await d.start(), true)
  assert.ok(d.port > 0 && d.port <= 65535)
  assert.deepEqual(mapping, [['tcp:' + d.port, 'tcp:8012']])
  const fail = new Error('refused')
  d.target.forward = async () => { throw fail }
  const oldPort = d.port
  await assert.rejects(d.start(), e => e === fail)
  assert.equal(d.port, oldPort)
})

test('an invalid existing route cannot create or publish another mapping', async () => {
  for (const local of ['tcp:0', 'tcp:65536', 'tcp:5x', '123', 'localabstract:ctl']) {
    const d = new UiDriver({ listForwards: async () => [{ local, remote: 'tcp:8012' }] })
    await assert.rejects(d.forwardTcp(8012), /Invalid UITest host port mapping/)
    assert.equal(d.port, 0)
  }
})
