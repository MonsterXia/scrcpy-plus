// SPDX-License-Identifier: MIT
// Opt-in probe for one connected HarmonyOS target with an existing UITest route.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { isDeepStrictEqual } = require('node:util')
const { Hdc } = require('@scrcpy-plus/hdc-client')
const UiTestConnection = require('@scrcpy-plus/hdc-client/dist/hdc/UiTestConnection').default

async function sampleLog(target) {
  const reader = await target.openHilog({ clear: false })
  let entries = 0
  let ends = 0
  let timer
  try {
    await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('HiLog sample timed out')), 8000)
      reader.on('error', () => reject(new Error('HiLog stream failed')))
      reader.on('end', () => {
        ends++
        resolve()
      })
      reader.on('entry', entry => {
        if (!Number.isFinite(entry.date.getTime()) || !Number.isInteger(entry.pid) ||
            !Number.isInteger(entry.tid) || typeof entry.message !== 'string') {
          reject(new Error('Invalid HiLog entry'))
          return
        }
        if (++entries === 50) reader.end()
      })
    })
  } finally {
    clearTimeout(timer)
    reader.end()
  }
  assert.equal(entries, 50)
  assert.equal(ends, 1)
  return { entries, ends }
}

async function readDisplaySize(port, expected) {
  const connection = new UiTestConnection()
  const module = 'com.ohos.devicetest.hypiumApiHelper'
  let closes = 0
  connection.setOnClose(() => { closes++ })
  try {
    await connection.connect(port)
    const driver = await connection.sendMessage({
      module, method: 'callHypiumApi',
      params: { api: 'Driver.create', this: null, args: [], message_type: 'hypium' },
    })
    assert.ok(driver.result)
    const command = { module, method: 'CtrlCmd', params: { api: 'getDisplaySize', args: {} } }
    const [first, second] = await Promise.all([
      connection.sendMessage(command), connection.sendMessage(command),
    ])
    assert.notEqual(first.sessionId, second.sessionId)
    assert.deepEqual(first.result, second.result)
    const { width, height } = first.result
    assert.deepEqual({ width, height }, expected)
    return { width, height }
  } finally {
    connection.end()
    assert.equal(closes, 1)
  }
}

let stage = 'HDC discovery'

async function run() {
  const bin = process.argv[2] || 'hdc'
  const client = Hdc.createClient({ bin })
  const { host, port } = client.options
  const native = (...args) => execFileSync(bin, args, {
    encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
  const keys = await client.listTargets()
  assert.equal(keys.length, 1, 'This probe expects one HarmonyOS target')
  const endpoint = host + ':' + port
  assert.ok(native('-s', endpoint, 'list', 'targets') === keys[0], 'Target lists differ')
  const target = client.getTarget(keys[0])
  stage = 'firmware comparison'
  const command = 'param get const.ohos.fullname'
  const firmware = (await (await target.shell(command)).readAll()).toString().trim()
  assert.ok(firmware && firmware === native('-s', endpoint, '-t', keys[0], 'shell', command))
  stage = 'physical display reference'
  const screen = native('-s', endpoint, '-t', keys[0], 'shell', 'hidumper -s RenderService -a screen')
  const size = screen.match(/physical (?:screen resolution: |resolution=)(\d+)x(\d+)/)
  assert.ok(size, 'RenderService did not report a physical display')
  const expected = { width: Number(size[1]), height: Number(size[2]) }
  assert.ok(expected.width > 0 && expected.height > 0)
  stage = 'UITest route discovery'
  const forwards = await target.listForwards()
  const reverses = await target.listReverses()
  const routes = forwards.filter(row => row.remote === 'tcp:8012' && /^tcp:\d+$/.test(row.local))
  assert.equal(routes.length, 1, 'An existing UITest TCP route is required')
  const localPort = Number(routes[0].local.slice(4))
  const runs = []
  for (let i = 0; i < 2; i++) {
    stage = 'HiLog subscription ' + (i + 1)
    const log = await sampleLog(target)
    stage = 'UITest display query ' + (i + 1)
    runs.push({ log, display: await readDisplaySize(localPort, expected) })
  }
  stage = 'final inventory'
  assert.ok(isDeepStrictEqual(await target.listForwards(), forwards), 'Forward inventory changed')
  assert.ok(isDeepStrictEqual(await target.listReverses(), reverses), 'Reverse inventory changed')
  assert.ok(isDeepStrictEqual(await client.listTargets(), keys), 'Target inventory changed')
  console.log(JSON.stringify({ hdc: native('-v'), firmware, runs }))
}

// HDC discovery, handshake and shell reads can stall before returning a handle.
const watchdog = setTimeout(() => {
  console.error('Probe timed out during ' + stage)
  process.exit(124)
}, 60_000)

run().catch(() => {
  // Native command failures may include device identifiers and stderr.
  console.error('Probe failed during ' + stage)
  process.exit(1)
}).finally(() => clearTimeout(watchdog))
