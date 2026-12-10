const assert = require('node:assert/strict')
const { test } = require('node:test')

function usbFixture(AdbDaemonWebUsbConnection) {
  const endpoint = { endpointNumber: 1, packetSize: 512 }
  const events = new EventTarget()
  const failure = new DOMException('USB read failed', 'NetworkError')
  let closes = 0
  const raw = {
    async transferIn() { throw failure },
    async close() { closes++ },
  }
  const open = () => new AdbDaemonWebUsbConnection({ raw }, endpoint, endpoint, events)
  const disconnect = () => events.dispatchEvent(Object.assign(new Event('disconnect'), { device: raw }))
  return { open, failure, disconnect, closes: () => closes }
}

test('direct Android USB preserves a NetworkError without a disconnect event', async () => {
  const { AdbDaemonWebUsbConnection } = await import('@yume-chan/adb-daemon-webusb')
  const { open, failure } = usbFixture(AdbDaemonWebUsbConnection)
  await assert.rejects(open().readable.getReader().read(), error => error === failure)
})

test('direct Android USB ends after a delayed disconnect and uses fresh state when reopened', async () => {
  const { AdbDaemonWebUsbConnection } = await import('@yume-chan/adb-daemon-webusb')
  const { open, failure, disconnect, closes } = usbFixture(AdbDaemonWebUsbConnection)
  const result = open().readable.getReader().read()
  await new Promise(resolve => setImmediate(resolve))
  disconnect()
  assert.deepEqual(await result, { done: true, value: undefined })

  const reopened = open()
  await assert.rejects(reopened.readable.getReader().read(), error => error === failure)
  await reopened.writable.close()
  assert.equal(closes(), 1)
})
