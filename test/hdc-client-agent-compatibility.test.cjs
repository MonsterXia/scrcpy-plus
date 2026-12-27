// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { UiDriver } = require('@scrcpy-plus/hdc-client')

test('agent inspection distinguishes missing library, empty inspected file, and unreadable state', async () => {
  const driver = new UiDriver({})
  for (const inspection of ['UITEST_AGENT_MISSING', 'UITEST_AGENT_INSPECTED']) {
    driver.shell = async () => inspection
    assert.equal(await driver.shouldUpdateSdk(false), true)
  }
  driver.shell = async () => 'unexpected diagnostic\nUITEST_AGENT_INSPECTED'
  await assert.rejects(driver.shouldUpdateSdk(false), /version unconfirmed/)
  for (const inspection of ['', 'UITEST_AGENT_LIBRARY@v1.1.0', 'UITEST_AGENT_INSPECTED\ntrailing', 'interruptedUITEST_AGENT_INSPECTED']) {
    driver.shell = async () => inspection
    await assert.rejects(driver.shouldUpdateSdk(false), /inspection unconfirmed/)
  }
})

test('comparison uses the effective agent family and compares patch components numerically', async () => {
  for (const [marker, required, update] of [
    ['1.1.9', '1.1.10', true],
    ['1.1.10', '1.1.9', false],
    ['0.0.0#1.1.10', '1.1.10', false],
    ['1.1.0', '1.1', false],
    ['1.1.0', '1.1.0.1', true],
  ]) {
    const driver = new UiDriver({}, undefined, required)
    driver.shell = async () => 'UITEST_AGENT_LIBRARY@v' + marker + '\nUITEST_AGENT_INSPECTED\n'
    assert.equal(await driver.shouldUpdateSdk(true), update)
  }
})

test('a dangling link or inaccessible parent cannot authorize replacing the daemon or library', {
  skip: process.platform === 'win32',
}, async t => {
  const fs = require('node:fs')
  const path = require('node:path')
  const os = require('node:os')
  const { execFileSync } = require('node:child_process')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdcClient-agent-path-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const targetPath = path.join(dir, 'agent.so')
  fs.symlinkSync('absent', targetPath)
  let inspections = 0
  const driver = new UiDriver({})
  driver.shell = async command => {
    if (command === 'pidof uitest') return '42'
    if (!command.startsWith('if [ -f ')) assert.fail('unexpected device write')
    inspections++
    const localCommand = command.replaceAll('/data/local/tmp', '"$1"')
    return execFileSync('/bin/sh', ['-c', localCommand, 'probe', dir], { encoding: 'utf8' })
  }
  await assert.rejects(driver.start(), /inspection unconfirmed/)
  assert.ok(fs.lstatSync(targetPath).isSymbolicLink())
  fs.unlinkSync(targetPath)
  assert.equal(await driver.shouldUpdateSdk(), true)
  if (process.getuid() !== 0) {
    fs.chmodSync(dir, 0o600)
    try { await assert.rejects(driver.start(), /inspection unconfirmed/) }
    finally { fs.chmodSync(dir, 0o700) }
  }
  assert.equal(inspections, process.getuid() === 0 ? 2 : 3)
})
