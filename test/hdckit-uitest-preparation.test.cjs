// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { UiDriver } = require('hdckit')

const agent = '/data/local/tmp/agent.so'
const sdkPath = 'fixture agent 测试.so'
const current = 'UITEST_AGENT_LIBRARY@v1.1.1\nUITEST_AGENT_INSPECTED\n'
const old = 'UITEST_AGENT_LIBRARY@v1.1.0\nUITEST_AGENT_INSPECTED\n'
const cold = ['test mode', 'launch']
const install = ['test mode', 'remove agent', 'upload agent', 'launch']
const replace = ['test mode', 'stop daemon', 'remove agent', 'upload agent', 'launch']

function fixture({ pids = '', inspection = current, failAt, removalReply = '', transfer, route, afterInspection } = {}) {
  const calls = []
  const failure = new Error('simulated ' + failAt + ' failure')
  const commands = new Map([
    ['pidof uitest', ['inventory', pids]],
    ['param set persist.ace.testmode.enabled 1', ['test mode', '']],
    ['kill -9 42 51', ['stop daemon', '']],
    [`rm ${agent}`, ['remove agent', removalReply]],
    ['uitest start-daemon singleness', ['launch', '']],
  ])
  const mark = stage => {
    calls.push(stage)
    if (stage === failAt) throw failure
  }
  const target = {
    async shell(command) {
      const response = command.startsWith(`if [ -f ${agent} ]`) ? ['inspect', inspection] : commands.get(command)
      assert.ok(response, 'unexpected device command: ' + command)
      const [stage, reply] = response
      calls.push(stage)
      return { readAll: async () => {
        if (stage === failAt) throw failure
        if (stage === 'inspect') afterInspection?.(driver)
        return Buffer.from(reply)
      } }
    },
    async sendFile(from, to) {
      assert.equal(from, sdkPath)
      assert.equal(to, agent)
      mark('upload agent')
      await transfer?.()
    },
    async listForwards() {
      mark('route')
      await route?.()
      return [{ local: 'tcp:65001', remote: 'tcp:8012' }]
    },
  }
  const driver = new UiDriver(target, sdkPath, '1.1.1')
  return { driver, calls, failure }
}

for (const [label, pids, inspection, stages] of [
  ['reuses compatible running daemon', '42 51', current, []],
  ['starts with compatible installed agent', '', current, cold],
  ['installs missing agent before cold launch', '', 'UITEST_AGENT_MISSING\n', install],
  ['replaces an older compatible running daemon', '42\n51', old, replace],
]) {
  test(label, async () => {
    const { driver, calls } = fixture({ pids, inspection })
    assert.equal(await driver.start(), stages.length > 0)
    assert.deepEqual(calls, ['inventory', 'inspect', ...stages, 'route'])
    assert.equal(driver.port, 65001)
  })
}

test('restart permission is checked after inspection, before any device write', async () => {
  const { driver, calls } = fixture({
    pids: '42 51', inspection: old,
    afterInspection: value => { value.allowDaemonRestart = false },
  })
  await assert.rejects(driver.start(), { code: 'UITEST_SDK_UPDATE_REQUIRED' })
  assert.deepEqual(calls, ['inventory', 'inspect'])
})

for (const failAt of replace) {
  test('does not continue when ' + failAt + ' fails', async () => {
    const { driver, calls, failure } = fixture({ pids: '42 51', inspection: old, failAt })
    await assert.rejects(driver.start(), error => error === failure)
    assert.deepEqual(calls, ['inventory', 'inspect', ...replace.slice(0, replace.indexOf(failAt) + 1)])
    assert.equal(driver.port, 0)
  })
}

test('launch and route wait for the complete agent transfer', async () => {
  const entered = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const { driver, calls } = fixture({ inspection: 'UITEST_AGENT_MISSING\n', transfer: () => {
    entered.resolve()
    return finish.promise
  } })
  const preparing = driver.start()
  await Promise.race([entered.promise, preparing.then(() => assert.fail('preparation completed without transfer'))])
  try {
    assert.deepEqual(calls, ['inventory', 'inspect', ...install.slice(0, -1)])
    assert.equal(driver.port, 0)
  } finally {
    finish.resolve()
  }
  assert.equal(await preparing, true)
  assert.deepEqual(calls, ['inventory', 'inspect', ...install, 'route'])
})

test('a device failure reply to agent removal prevents upload and launch', async () => {
  const { driver, calls } = fixture({ inspection: 'UITEST_AGENT_MISSING\n', removalReply: '[Fail] cannot remove agent' })
  await assert.rejects(driver.start(), { message: 'UITest device command failed' })
  assert.deepEqual(calls, ['inventory', 'inspect', 'test mode', 'remove agent'])
})

test('waiting for a route and a failed route both leave the control port unpublished', async () => {
  const entered = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const failure = new Error('simulated route failure')
  const { driver, calls } = fixture({ pids: '42', route: () => {
    entered.resolve()
    return finish.promise
  } })
  const checked = assert.rejects(driver.start(), error => error === failure)
  await Promise.race([entered.promise, checked.then(() => assert.fail('preparation completed without routing'))])
  try {
    assert.equal(driver.port, 0)
  } finally {
    finish.reject(failure)
  }
  await checked
  assert.equal(driver.port, 0)
  assert.deepEqual(calls, ['inventory', 'inspect', 'route'])
})
