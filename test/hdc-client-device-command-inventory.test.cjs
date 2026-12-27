// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { UiDriver } = require('@scrcpy-plus/hdc-client')

const inventoryCommand = 'pidof uitest'

function fixture(reply) {
  const commands = []
  const driver = new UiDriver({
    async shell(command) {
      commands.push(command)
      return { readAll: async () => Buffer.from(await reply(command), 'utf8') }
    },
  }, __filename)
  return { driver, commands }
}

test('successful device replies retain UTF-8, whitespace and empty output', async () => {
  for (const output of ['  界面\r\n进程 [E12345]\n', '']) {
    const { driver, commands } = fixture(() => output)
    assert.equal(await driver.shell('fixture'), output)
    assert.deepEqual(commands, ['fixture'])
  }
})

test('device failure replies are rejected without exposing the device output', async () => {
  for (const output of ['[fAiL] secret', 'partial\n[e012345] secret', 'tool: Permission Denied: secret']) {
    const { driver, commands } = fixture(() => output)
    await assert.rejects(driver.stop(), { message: 'UITest device command failed' })
    assert.deepEqual(commands, [inventoryCommand])
  }
})

test('device shell open and read failures propagate unchanged', async () => {
  const openFailure = new Error('fixture open failed')
  const readFailure = new Error('fixture read failed')
  const driver = new UiDriver({
    async shell() { throw openFailure },
  })
  await assert.rejects(driver.stop(), error => error === openFailure)
  await assert.rejects(fixture(() => { throw readFailure }).driver.stop(), error => error === readFailure)
})

test('stop skips signalling for a blank inventory and normalizes multi-line PID replies', async () => {
  for (const [reply, signals] of [
    [' \r\n\t', []],
    [' 42\r\n51\t93 ', ['kill -9 42 51 93']],
  ]) {
    const { driver, commands } = fixture(() => reply)
    await driver.stop()
    assert.deepEqual(commands, [inventoryCommand, ...signals])
  }
})

test('start and stop both reject unsafe or ambiguous process inventories before device changes', async () => {
  for (const operation of ['start', 'stop']) {
    for (const output of ['0', '51 000', '0042', '2147483648', '-42', '42; true', '42\nnot confirmed']) {
      const { driver, commands } = fixture(() => output)
      await assert.rejects(driver[operation](), { message: 'UITest process inventory unconfirmed' })
      assert.deepEqual(commands, [inventoryCommand])
    }
  }
})

test('restart uses the same normalized PID list and retains preparation order', async () => {
  const { driver, commands } = fixture(command => command === inventoryCommand ? '42\n51' : '')
  driver.shouldUpdateSdk = async active => {
    assert.equal(active, true)
    return true
  }
  driver.updateSdk = async () => { commands.push('fixture update') }
  driver.forwardTcp = async () => { commands.push('fixture forward'); return 8012 }
  assert.equal(await driver.start(), true)
  assert.deepEqual(commands, [
    inventoryCommand, 'param set persist.ace.testmode.enabled 1', 'kill -9 42 51',
    'fixture update', 'uitest start-daemon singleness', 'fixture forward',
  ])
})
