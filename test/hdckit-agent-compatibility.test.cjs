// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { UiDriver } = require('hdckit')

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
