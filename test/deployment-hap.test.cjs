// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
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
  const devices = { first: { generation: 101 }, second: { generation: 102 } }
  class HdcConnectionChanged extends Error {}
  const base = {
    HdcConnectionChanged,
    bindHdcRoute(key, generation) {
      const device = devices[key]
      function assertCurrent() {
        if (!generation || generation !== device.generation) throw new HdcConnectionChanged()
      }
      assertCurrent()
      return {
        assertCurrent,
        async shell(command) {
          assert.equal(command, 'bm dump -n ' + app.bundleName)
          return JSON.stringify({ applicationInfo: device.report ?? app })
        },
      }
    },
  }
  const bundle = load('src/main/lib/hdc/bundle.ts', {
    './base': base, './onlineBundleInfo': {}, 'share/main/lib/util': { handleEvent() {} },
    'share/common/log': () => ({}), 'share/main/lib/window': { sendAll() {} },
  })
  bundle.init({
    getTarget(key) {
      const device = devices[key]
      return { async install(source, beforeDispatch) {
        assert.deepEqual(await fs.readFile(source), hap(app))
        await device.before?.()
        beforeDispatch()
        writes.push([key, path.extname(source)])
        await device.after?.()
      } }
    },
  })
  const { harmonyDeployment } = load('src/main/lib/deployment/harmony.ts', {
    '../hdc/base': base, '../hdc/bundle': bundle,
  })
  const deployment = new ProjectDeployment({
    current: key => targets.find(t => t.key === key), choose: async platform => files[platform],
    adapters: { harmony: harmonyDeployment, android: {
      extension: '.apk', read: readApkMetadata, inspect: async () => ({ user: '12' }),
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
  return { deployment, choose, run, writes, devices, files }
}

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
  devices.first.after = () => { throw Error('install failed: signature verification failed') }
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
  devices.first.after = () => { throw Error('Install bundle failed: permission denied') }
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
