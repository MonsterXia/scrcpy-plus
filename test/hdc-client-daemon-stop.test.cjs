// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { UiDriver } = require('@scrcpy-plus/hdc-client')

function fixture(inventory, kill = () => '') {
  const calls = []
  class Driver extends UiDriver {
    // Automatic startup may not replace a running daemon, but this is an
    // explicit stop. Exercise the same protected close hook as desktop code.
    allowDaemonRestart = false
    closeControlConnection() {
      calls.push('close control')
      super.closeControlConnection()
    }
  }
  const driver = new Driver({
    async shell(command) {
      calls.push(command)
      const reply = command === 'pidof uitest' ? inventory : kill
      return { readAll: async () => Buffer.from(await reply()) }
    },
  })
  return { driver, calls }
}

test('explicit stop closes the host connection before reading the inventory', async () => {
  const { driver, calls } = fixture(() => '\r\n \t')
  const stopping = driver.stop()
  assert.deepEqual(calls, ['close control', 'pidof uitest'])
  assert.equal(await stopping, undefined)
  assert.deepEqual(calls, ['close control', 'pidof uitest'])
})

test('explicit stop sends one kill for the confirmed PID list and waits for its reply', async () => {
  const entered = Promise.withResolvers()
  const reply = Promise.withResolvers()
  const { driver, calls } = fixture(() => '42\r\n51\t7', () => {
    entered.resolve()
    return reply.promise
  })
  const stopping = driver.stop()
  try {
    await Promise.race([entered.promise, stopping.then(() => assert.fail('stopped without a kill reply'))])
    assert.deepEqual(calls, ['close control', 'pidof uitest', 'kill -9 42 51 7'])
  } finally {
    reply.resolve('[Fail] operation rejected')
    await assert.rejects(stopping, { message: 'UITest device command failed' })
  }
})

test('an unconfirmed inventory cannot trigger a stop command', async () => {
  const { driver, calls } = fixture(() => '42\ninvalid')
  await assert.rejects(driver.stop(), { message: 'UITest process inventory unconfirmed' })
  assert.deepEqual(calls, ['close control', 'pidof uitest'])
})

for (const command of ['pidof uitest', 'kill -9 42']) {
  test(`stop propagates transport errors from ${command} without other device commands`, async () => {
    const transport = new Error('simulated read failure')
    const fail = () => { throw transport }
    const { driver, calls } = fixture(command === 'pidof uitest' ? fail : () => '42', fail)
    await assert.rejects(driver.stop(), error => error === transport)
    const expected = ['close control', 'pidof uitest']
    if (command !== 'pidof uitest') expected.push(command)
    assert.deepEqual(calls, expected)
  })
}
