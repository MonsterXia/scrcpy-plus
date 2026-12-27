// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { UiDriver } = require('@scrcpy-plus/hdc-client')

const agent = '/data/local/tmp/agent.so'
const sdkPath = __filename
const current = 'UITEST_AGENT_LIBRARY@v1.1.3\nUITEST_AGENT_INSPECTED\n'
const old = 'UITEST_AGENT_LIBRARY@v1.1.0\nUITEST_AGENT_INSPECTED\n'
const cold = ['test mode', 'launch']
const writing = ['snapshot', 'inspect again', 'stage agent', 'upload agent', 'publish agent', 'cleanup']
const install = ['test mode', ...writing, 'launch']
const replace = ['test mode', 'stop daemon', ...writing, 'launch']

function fixture({ pids = '', inspection = current, failAt, stagingReply = 'UITEST_INSTALL_OK', transfer, route, afterInspection } = {}) {
  const calls = []
  const failure = new Error('simulated ' + failAt + ' failure')
  const commands = new Map([
    ['pidof uitest', ['inventory', pids]],
    ['param set persist.ace.testmode.enabled 1', ['test mode', '']],
    ['kill -9 42 51', ['stop daemon', '']],
    ['uitest start-daemon singleness', ['launch', '']],
  ])
  const mark = stage => {
    calls.push(stage)
    if (stage === failAt) throw failure
  }
  let staged
  function installCommand(command) {
    if (command.startsWith(`if [ -L ${agent} `)) return ['snapshot', inspection.includes('MISSING') ? 'absent' : '0'.repeat(64)]
    if (command.startsWith(`if [ -f ${agent} ]`)) return [calls.includes('snapshot') ? 'inspect again' : 'inspect', inspection]
    if (command.startsWith('umask 077 && mkdir ')) {
      const dir = command.match(/mkdir (\/data\/local\/tmp\/\.scrcpy-plus-agent-[a-f0-9-]{36}) &&/)
      assert.ok(dir)
      staged = dir[1] + '/agent.so'
      return ['stage agent', stagingReply]
    }
    if (command.startsWith('mkdir /data/local/tmp/.scrcpy-plus-agent-publish')) {
      assert.ok(command.includes(`mv -f ${staged} ${agent}`))
      return ['publish agent', 'UITEST_INSTALL_OK']
    }
    if (staged && command.startsWith(`rm -f ${staged} && rmdir `)) return ['cleanup', 'UITEST_INSTALL_OK']
    return commands.get(command)
  }
  const target = {
    async shell(command) {
      const response = installCommand(command)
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
      assert.equal(to, staged)
      mark('upload agent')
      await transfer?.()
    },
    async listForwards() {
      mark('route')
      await route?.()
      return [{ local: 'tcp:65001', remote: 'tcp:8012' }]
    },
  }
  const driver = new UiDriver(target, sdkPath)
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
    const expected = ['inventory', 'inspect', ...replace.slice(0, replace.indexOf(failAt) + 1)]
    if (['upload agent', 'publish agent'].includes(failAt)) expected.push('cleanup')
    assert.deepEqual(calls, expected)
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
    assert.deepEqual(calls, ['inventory', 'inspect', ...install.slice(0, install.indexOf('upload agent') + 1)])
    assert.equal(driver.port, 0)
  } finally {
    finish.resolve()
  }
  assert.equal(await preparing, true)
  assert.deepEqual(calls, ['inventory', 'inspect', ...install, 'route'])
})

test('a device failure reply to staging prevents upload and launch', async () => {
  const { driver, calls } = fixture({ inspection: 'UITEST_AGENT_MISSING\n', stagingReply: '[Fail] cannot create staging directory' })
  await assert.rejects(driver.start(), { message: 'UITest device command failed' })
  assert.deepEqual(calls, ['inventory', 'inspect', 'test mode', 'snapshot', 'inspect again', 'stage agent'])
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

test('a cancelled guarded bootstrap cleans staging after an already dispatched transfer', async () => {
  const entered = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const { driver, calls } = fixture({ inspection: 'UITEST_AGENT_MISSING\n', transfer: () => {
    entered.resolve()
    return finish.promise
  } })
  let cancelled = false
  const started = driver.start({
    check() { if (cancelled) throw Error('Bootstrap cancelled') },
    shell(command, onDispatch) {
      onDispatch?.()
      return driver.shell(command)
    },
  })
  const rejected = assert.rejects(started, /Bootstrap cancelled/)
  await entered.promise
  cancelled = true
  finish.resolve()
  await rejected
  assert.deepEqual(calls, ['inventory', 'inspect', 'test mode', 'snapshot', 'inspect again',
    'stage agent', 'upload agent', 'cleanup'])
})
