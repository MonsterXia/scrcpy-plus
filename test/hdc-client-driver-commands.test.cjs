// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { UiDriver } = require('@scrcpy-plus/hdc-client')

function fixture(reply) {
  const driver = new UiDriver({})
  const calls = []
  driver.getConnection = async () => {
    driver.driverName = 'created-by-handshake'
    return {
      sendMessage(message, timeout) {
        calls.push({ message, timeout })
        return reply()
      },
    }
  }
  return { driver, calls }
}

const cases = [
  ['captureLayout', [], 'Captures', {}, true],
  ['getDisplaySize', [], 'CtrlCmd', {}, true],
  ['touchDown', [-1, 0], 'Gestures', { x: -1, y: 0 }],
  ['touchMove', [0.75, 1], 'Gestures', { x: 0.75, y: 1 }],
  ['touchUp', [11, -3], 'Gestures', { x: 11, y: -3 }],
  ['inputText', ['🎈\n测试'], 'callHypiumApi', [{ x: 0, y: 0 }, '🎈\n测试']],
  ['inputText', ['', undefined, 3], 'callHypiumApi', [{ x: 0, y: 3 }, '']],
  ['inputText', ['abc', -2, 4], 'callHypiumApi', [{ x: -2, y: 4 }, 'abc']],
]

for (const [api, parameters, method, args, returnsResult] of cases) {
  test(api + ' ' + JSON.stringify(parameters), async () => {
    const pending = Promise.withResolvers()
    const { driver, calls } = fixture(() => pending.promise)
    const output = driver[api](...parameters)
    const result = { sample: 1 }
    pending.resolve({ sessionId: 9, result })
    assert.equal(await output, returnsResult ? result : undefined)
    const params = method === 'callHypiumApi'
      ? { api: 'Driver.inputText', args, this: 'created-by-handshake', message_type: 'hypium' }
      : { api, args }
    assert.deepEqual(calls, [{
      timeout: 10000, message: { module: 'com.ohos.devicetest.hypiumApiHelper', method, params },
    }])
    const failure = new Error('unknown outcome')
    const failed = fixture(() => Promise.reject(failure))
    await assert.rejects(failed.driver[api](...parameters), error => error === failure)
    assert.equal(failed.calls.length, 1)
  })
}
