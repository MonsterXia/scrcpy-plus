// Run only on an exclusively owned disposable DevEco Phone emulator at Settings.
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, mkdtempSync, writeFileSync, rmSync } = require('node:fs')
const { execFileSync } = require('node:child_process')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { Client, UiDriver } = require('hdckit')

const [key, agent, bin] = process.argv.slice(2)
const digest = '6a76d6047b367b0e00be627daf212d3baa5b20566131cbe298abe7cdf6639b53'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const deviceFile = '/data/local/tmp/agent.so'

function find(node, predicate) {
  if (predicate(node.attributes)) return node.attributes
  for (const child of node.children) {
    const match = find(child, predicate)
    if (match) return match
  }
}

async function until(read, label) {
  const deadline = Date.now() + 8000
  do {
    const result = await read()
    if (result) return result
    await delay(150)
  } while (Date.now() < deadline)
  throw new Error('Timed out waiting for ' + label)
}

async function run() {
  assert.match(key, /^127\.0\.0\.1:\d+$/)
  assert.equal(sha(readFileSync(agent)), digest)
  const target = new Client({ host: '127.0.0.1', port: 8710, bin }).getTarget(key)
  const shell = async command => (await (await target.shell(command)).readAll()).toString().trim()
  assert.equal(await shell('param get const.product.model'), 'emulator')
  assert.equal(await shell('uname -m'), 'aarch64')
  assert.equal(await shell('uitest --version'), '6.0.2.3')
  assert.equal(await shell('pidof uitest'), '')
  assert.equal(await shell('test ! -e ' + deviceFile + ' && echo absent'), 'absent')
  const forwards = async () => (await target.listForwards()).filter(row => row.remote === 'tcp:8012')
  assert.deepEqual(await forwards(), [])
  const started = await shell('aa start -b com.huawei.hmos.settings -a com.huawei.hmos.settings.MainAbility')
  assert.match(started, /start ability successfully/)
  const driver = new UiDriver(target, agent, '1.1.3', digest)
  const node = (predicate, label) => until(async () => find(await driver.captureLayout(), predicate), label)
  const byKey = key => node(a => a.key === key, key)
  const tap = async ({ bounds }) => {
    const [left, top, right, bottom] = bounds.match(/\d+/g).map(Number)
    const x = Math.floor((left + right) / 2), y = Math.floor((top + bottom) / 2)
    await driver.touchDown(x, y)
    await delay(80)
    await driver.touchUp(x, y)
  }
  const temp = mkdtempSync(path.join(tmpdir(), 'hypium-jpeg-'))
  let count = 0
  const samples = new Map()
  function onFrame(bytes) {
    count++
    if (samples.size < 2) samples.set(sha(bytes), bytes)
  }
  function decodeSamples() {
    for (const bytes of samples.values()) {
      assert.equal(bytes.readUInt16BE(0), 0xffd8)
      const jpg = path.join(temp, 'frame.jpg'), png = path.join(temp, 'frame.png')
      writeFileSync(jpg, bytes)
      execFileSync('/usr/bin/sips', ['-s', 'format', 'png', jpg, '--out', png])
      const image = readFileSync(png)
      assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [672, 1428])
    }
  }
  const errors = []
  try {
    const size = await driver.getDisplaySize()
    assert.deepEqual(size, { width: 1320, height: 2856 })
    assert.equal((await shell('sha256sum ' + deviceFile)).split(/\s+/)[0], digest)
    const pid = await shell('pidof uitest')
    assert.match(pid, /^\d+$/)
    assert.match(await shell('cat /proc/' + pid + '/maps'), /r-xp[^\n]* \/data\/local\/tmp\/agent\.so$/m)
    const wifiKey = 'wifi_entry.title'
    const initial = await byKey(wifiKey)
    await driver.startCaptureScreen(onFrame, { scale: 0.5 })
    await driver.touchDown(660, 2300)
    for (let y = 2250; y >= 1750; y -= 50) {
      await delay(50)
      await driver.touchMove(660, y)
    }
    await driver.touchUp(660, 1750)
    const moved = await node(a => a.key === wifiKey && a.bounds !== initial.bounds, 'scroll')
    await until(() => samples.size >= 2, 'distinct JPEGs')
    await driver.stopCaptureScreen()
    const firstCount = count
    await delay(250)
    assert.equal(count, firstCount)
    decodeSamples()
    samples.clear()
    count = 0
    await driver.startCaptureScreen(onFrame, { scale: 0.5 })
    await delay(500)
    await tap(await byKey(wifiKey))
    const add = 'Setting.Wlan.AddOtherWlan.add_other_wifi_entry.title'
    await byKey(add)
    await until(() => samples.size >= 2, 'restarted JPEGs')
    await driver.stopCaptureScreen()
    decodeSamples()
    console.log(JSON.stringify({ size, before: initial.bounds, after: moved.bounds,
      firstFrames: firstCount, restartedFrames: count }))

    const securityKey = 'Setting.add_other_wlan_config.key_security_group.key_security_selector.title'
    function networkName(layout) {
      if (find(layout, a => a.key === 'Paf.Permission.appName' && a.text === 'Celia Keyboard') &&
          find(layout, a => a.key === 'Paf.Permission.button_confirm')) {
        throw new Error('Celia Keyboard first-use notice covers the input field')
      }
      if (find(layout, a => a.key === securityKey)) {
        return find(layout, a => a.type === 'TextInput' && a.hint === 'Network name')
      }
    }
    // The WLAN list can move during its first scan. Re-locate the row before each tap.
    await until(async () => {
      const layout = await driver.captureLayout()
      if (networkName(layout)) return true
      const entry = find(layout, a => a.key === add)
      if (entry) await tap(entry)
      await delay(800)
    }, 'add network name field')
    await delay(1000)
    const field = await until(async () => networkName(await driver.captureLayout()), 'settled network name field')
    const [left, top, right, bottom] = field.bounds.match(/\d+/g).map(Number)
    await driver.inputText('scrcpy-audit', Math.floor((left + right) / 2), Math.floor((top + bottom) / 2))
    await until(async () => networkName(await driver.captureLayout())?.text === 'scrcpy-audit',
      'network name readback')
    console.log('Network name readback passed')
  } catch (error) {
    errors.push(error)
  }
  async function attempt(operation) {
    try { return await operation() } catch (error) { errors.push(error) }
  }
  const protocolErrors = errors.length
  await attempt(() => rmSync(temp, { recursive: true, force: true }))
  await attempt(() => driver.stop())
  for (const row of await attempt(forwards) ?? []) {
    await attempt(() => target.removeForward(row.local, row.remote))
  }
  await attempt(async () => {
    assert.equal(await shell('pidof uitest'), '', 'UITest still running; retaining agent')
    if ((await shell('sha256sum ' + deviceFile)).split(/\s+/)[0] === digest) await shell('rm ' + deviceFile)
    assert.equal(await shell('test ! -e ' + deviceFile + ' && echo absent'), 'absent')
  })
  await attempt(async () => assert.deepEqual(await forwards(), []))
  if (errors.length === protocolErrors) console.log('Cleanup verified')
  if (errors.length) throw new AggregateError(errors, 'Hypium emulator probe failed')
}

run().catch(error => { console.error(error); process.exitCode = 1 })
