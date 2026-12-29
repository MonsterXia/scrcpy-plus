// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const { PassThrough } = require('node:stream')
const load = require('./helpers/load-automation.cjs')
const { createZip, createApk } = require('./fixtures/deployment-apk.cjs')
const { ProjectDeployment } = load('src/main/lib/deployment/deployment.ts')
const { readApkMetadata } = load('src/main/lib/deployment/apk.ts')
const app = { bundleName: 'org.example.harmony', versionName: '2.4', versionCode: 24 }
const hap = data => createZip([['module.json', Buffer.from(JSON.stringify({ app: data }))]])
const android = 'org.example.android'
const phone = (key, generation) => ({
  key, name: 'Phone', connectionId: key, connectionGeneration: generation,
  platform: 'harmony', transport: 'usb', state: 'ready',
})

async function setup(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'project-hap-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const files = { android: path.join(dir, 'app.apk'), harmony: path.join(dir, 'app.hap') }
  await fs.writeFile(files.android, createApk(android, '1.1'))
  await fs.writeFile(files.harmony, hap(app))
  const targets = [phone('first', 101), {
    key: 'android:pixel', name: 'Pixel', platform: 'android', state: 'ready',
    transport: 'usb', connectionId: 'pixel', androidAttachment: 21,
  }, phone('second', 102)]
  const writes = []
  const devices = { first: { generation: 101, port: 8711 }, second: { generation: 102, port: 8712 } }
  class HdcConnectionChanged extends Error {}
  const base = {
    HdcConnectionChanged,
    bindHdcRoute(key, generation) {
      const device = devices[key]
      device.routes = (device.routes || 0) + 1
      if (device.routes === 2) device.before?.()
      function assertCurrent() {
        if (!generation || generation !== device.generation) throw new HdcConnectionChanged()
      }
      assertCurrent()
      return {
        assertCurrent,
        endpoint: { host: '127.0.0.1', port: device.port, bin: 'fixture' },
        signal: new AbortController().signal,
        async shell(command) {
          assert.equal(command, 'bm dump -n ' + app.bundleName)
          device.duringRead?.()
          return device.raw ?? JSON.stringify({ applicationInfo: device.report ?? app })
        },
      }
    },
  }
  const bundle = load('src/main/lib/hdc/bundle.ts', {
    './base': base, './onlineBundleInfo': {}, 'share/main/lib/util': { handleEvent() {} },
    'share/common/log': () => ({}), 'share/main/lib/window': { sendAll() {} },
  })
  const host = load('src/main/lib/hdc/hostCommand.ts', {
    'node:child_process': { spawn(bin, args) {
      const key = args[3]
      const device = devices[key]
      assert.equal(bin, 'fixture')
      assert.deepEqual(args.slice(0, 6), ['-s', '127.0.0.1:' + device.port, '-t', key, 'install', '-r'])
      assert.deepEqual(require('node:fs').readFileSync(args[6]), hap(app))
      writes.push([key, path.extname(args[6])])
      const child = Object.assign(new EventEmitter(), {
        stdout: new PassThrough(), stderr: new PassThrough(), pid: 123,
        exitCode: null, signalCode: null,
        kill(signal) { device.killed = signal; queueMicrotask(() => child.emit('close', null)) },
      })
      if (!device.hang) queueMicrotask(() => {
        device.after?.()
        child.stdout.end(device.output || 'install bundle successfully')
        child.emit('close', 0)
      })
      return child
    } },
  })
  const { harmonyDeployment } = load('src/main/lib/deployment/harmony.ts', {
    '../hdc/base': base, '../hdc/bundle': bundle,
    '../hdc/hostCommand': { runHostCommand(endpoint, key, args, context) {
      const device = devices[key]
      device.timeout = context.deadline - Date.now()
      if (device.hang) context.deadline = Date.now() + 30
      return host.runHostCommand(endpoint, key, args, context)
    } },
  })
  const deployment = new ProjectDeployment({
    current: key => targets.find(t => t.key === key), choose: async platform => files[platform],
    adapters: { harmony: harmonyDeployment, android: {
      extension: '.apk', read: readApkMetadata, inspect: async () => ({ user: '12' }),
      readInstalled: async () => ({ installed: { identifier: android, version: '1.1' } }),
      async install({ target, source, check, metadata }) {
        check()
        assert.equal(metadata.identifier, android)
        writes.push([target.key, path.extname(source)])
        return 'success'
      },
    } },
  })
  const choose = async () => {
    const initial = await deployment.handle({ command: 'choose', project: { apps: { check: {
      android, harmony: app.bundleName,
    } } }, app: 'check', targets, platform: 'android' })
    assert.deepEqual(initial.preview.rows.map(row => row.status), ['missing', 'ready', 'missing'])
    return (await deployment.handle({ command: 'choose', platform: 'harmony', id: initial.preview.id })).preview
  }
  const run = async id => (await deployment.handle({ command: 'confirm', id })).preview.rows.map(row => row.status)
  return { deployment, choose, run, writes, devices, files, harmonyDeployment, targets }
}

test('HAP readback checks the original route and rejects ambiguous version or identity evidence', async t => {
  const { harmonyDeployment, targets, devices: { first }, writes } = await setup(t)
  const read = () => harmonyDeployment.readInstalled(targets[0], { identifier: app.bundleName })
  first.report = { ...app, versionCode: 23 }
  assert.deepEqual((await read()).installed, { identifier: app.bundleName, version: '2.4', versionCode: '23' })
  first.raw = JSON.stringify({ name: app.bundleName, versionCode: 24, applicationInfo: { versionName: '2.4' } })
  assert.equal((await read()).installed.versionCode, '24')
  for (const raw of [
    JSON.stringify({ versionCode: 23, applicationInfo: app }),
    JSON.stringify({ applicationInfo: { ...app, bundleName: undefined } }),
    JSON.stringify({ applicationInfo: app }).replace('"versionCode":24', '"versionCode":23,"versionCode":24'),
  ]) {
    first.raw = raw
    await assert.rejects(read())
  }
  delete first.raw
  first.duringRead = () => first.generation++
  await assert.rejects(read())
  assert.deepEqual(writes, [])
})

test('project HAPs and APKs use their own mappings, package contents and connections', async t => {
  const { choose, run, writes } = await setup(t)
  const { rows, id } = await choose()
  assert.deepEqual(rows.map(r => [r.file, r.metadata.identifier]), [
    ['app.hap', app.bundleName], ['app.apk', android], ['app.hap', app.bundleName],
  ])
  assert.deepEqual(await run(id), ['success', 'success', 'success'])
  assert.deepEqual(writes, [['first', '.hap'], ['android:pixel', '.apk'], ['second', '.hap']])
})

test('a signature rejection and an HDC reconnect do not block the APK', async t => {
  const { choose, run, writes, devices } = await setup(t)
  devices.first.output = 'install failed: signature verification failed'
  devices.second.before = () => { devices.second.generation++ }
  assert.deepEqual(await run((await choose()).id), ['signature', 'success', 'disconnected'])
  assert.deepEqual(writes, [['first', '.hap'], ['android:pixel', '.apk']])
})

test('a mismatched HAP or ambiguous module is never sent to either HDC target', async t => {
  const { choose, run, writes, files } = await setup(t)
  await fs.writeFile(files.harmony, hap({ ...app, bundleName: 'org.example.other' }))
  assert.deepEqual(await run((await choose()).id), ['mismatch', 'success', 'mismatch'])
  const entry = ['module.json', Buffer.from(JSON.stringify({ app }))]
  await fs.writeFile(files.harmony, createZip([entry, entry]))
  assert.deepEqual(await run((await choose()).id), ['invalid', 'success', 'invalid'])
  const duplicate = '{"app":{},"\\u0061pp":' + JSON.stringify(app) + '}'
  await fs.writeFile(files.harmony, createZip([['module.json', Buffer.from(duplicate)]]))
  assert.deepEqual(await run((await choose()).id), ['invalid', 'success', 'invalid'])
  assert.deepEqual(writes, Array(3).fill(['android:pixel', '.apk']))
})

test('HAP verification cannot pass with wrong app or lost connection after install', async t => {
  const { choose, run, devices } = await setup(t)
  devices.first.report = { ...app, bundleName: android }
  devices.second.after = () => { devices.second.generation++ }
  assert.deepEqual(await run((await choose()).id), ['unknown', 'success', 'unknown'])
})

test('cancel after a HAP dispatch preserves the result and skips pending APK and HAP', async t => {
  const { deployment, choose, run, devices, writes } = await setup(t)
  const { id } = await choose()
  devices.first.after = () => deployment.handle({ command: 'cancel', id })
  assert.deepEqual(await run(id), ['success', 'cancelled', 'cancelled'])
  assert.deepEqual(writes, [['first', '.hap']])
})

test('a rejected install and a different installed version stay local to each HDC row', async t => {
  const { choose, run, devices } = await setup(t)
  devices.first.output = 'Install bundle failed: permission denied'
  devices.second.report = { ...app, versionCode: 23 }
  assert.deepEqual(await run((await choose()).id), ['rejected', 'success', 'unknown'])
})

test('cancelling while resolving the HDC target prevents the install command', async t => {
  const { deployment, choose, run, devices, writes } = await setup(t)
  const { id } = await choose()
  devices.first.before = () => deployment.handle({ command: 'cancel', id })
  assert.deepEqual(await run(id), ['cancelled', 'cancelled', 'cancelled'])
  assert.deepEqual(writes, [])
})

test('a stalled HDC client is stopped before the remaining APK and HAP proceed', async t => {
  const { choose, run, devices, writes } = await setup(t)
  devices.first.hang = true
  assert.deepEqual(await run((await choose()).id), ['unknown', 'success', 'success'])
  assert.ok(devices.first.timeout > 0 && devices.first.timeout <= 150000)
  assert.equal(devices.first.killed, 'SIGTERM')
  assert.deepEqual(writes, [['first', '.hap'], ['android:pixel', '.apk'], ['second', '.hap']])
})

test('a wrong or missing HDC acknowledgement cannot verify a pre-existing app', async t => {
  const { choose, run, devices } = await setup(t)
  devices.first.output = 'uninstall bundle successfully'
  devices.second.output = 'AppMod finish'
  assert.deepEqual(await run((await choose()).id), ['unknown', 'success', 'unknown'])
})
