// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const load = require('./helpers/load-automation.cjs')
const { createApk } = require('./fixtures/deployment-apk.cjs')
const { ProjectDeployment } = load('src/main/lib/deployment/deployment.ts')
const { readApkMetadata } = load('src/main/lib/deployment/apk.ts')
const { default: JsonFileStore } = load('src/main/lib/JsonFileStore.ts')

const android = 'org.example.check'
const check = { apps: { check: { android }, other: { android } } }
const phone = {
  key: 'android:alpha', name: 'Fixture', platform: 'android', transport: 'usb',
  connectionId: 'alpha', state: 'ready', androidAttachment: 11,
}

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'deployment-environments-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'original.apk')
  await fs.writeFile(file, createApk(android, '1'))
  const installed = []
  const inspected = []
  const start = (choose = assert.fail) => new ProjectDeployment({
    packages: new JsonFileStore(path.join(dir, 'packages.json')),
    choose,
    current: () => phone,
    adapters: {
      android: {
        extension: '.apk',
        read: readApkMetadata,
        async inspect(_target, metadata) { inspected.push(metadata.version); return { user: '0' } },
        async install({ source }) { installed.push(await readApkMetadata(source)); return 'success' },
        async readInstalled() { return { installed: installed.at(-1) } },
      },
    },
  })
  const request = { command: 'restore', environment: randomUUID(), targets: [phone], project: check, app: 'check' }
  const choose = (service, id) => service.handle({ command: 'choose', platform: 'android', id })
  return { file, installed, inspected, start, request, choose }
}

test('local references follow the environment, alias and identifier, and expire previous confirmations', async t => {
  const { file, installed, inspected, start, request, choose } = await fixture(t)
  const second = path.join(path.dirname(file), 'second.apk')
  await fs.writeFile(second, createApk(android, '2'))
  const paths = [file, second]
  const service = start(async () => paths.shift())
  const missing = await service.handle({ ...request, path: file })
  assert.equal(missing.preview.rows[0].status, 'missing')
  const first = await choose(service, missing.preview.id)
  assert.equal(first.preview.rows[0].status, 'ready')
  assert.equal(JSON.stringify(first).includes(path.dirname(file)), false)
  const testing = { ...request, environment: randomUUID() }
  const empty = await service.handle(testing)
  assert.equal(empty.preview.rows[0].status, 'missing')
  assert.equal((await service.handle({ command: 'confirm', id: first.preview.id })).error, 'expired')
  assert.equal((await choose(service, empty.preview.id)).preview.rows[0].metadata.version, '2')
  assert.deepEqual(installed, [])

  const restarted = start()
  for (const changes of [
    { app: 'other' },
    { project: { apps: { check: { android: 'org.example.other' } } } },
    { project: { apps: { check: { ios: android } } } },
    { environment: randomUUID() },
  ]) assert.equal((await restarted.handle({ ...request, ...changes })).preview.rows[0].status, 'missing')
  for (const environment of [undefined, file, {}, '']) {
    assert.equal((await restarted.handle({ ...request, environment })).error, 'invalid')
  }
  for (const [selection, version] of [[testing, '2'], [request, '1']]) {
    const { preview } = await restarted.handle({ ...selection, path: 'ignored.apk' })
    assert.equal(preview.rows[0].metadata.version, version)
    assert.equal(preview.rows[0].status, 'ready')
    assert.equal((await restarted.handle({ command: 'confirm', id: preview.id })).preview.rows[0].status, 'success')
  }
  assert.deepEqual(inspected, ['1', '2', '2', '1'])
  assert.deepEqual(installed.map(item => item.version), ['2', '1'])
})

test('saved APKs must match their digest again before inspection, and invalid replacements fail closed', async t => {
  const { file, installed, inspected, start, request, choose } = await fixture(t)
  const service = start(async () => file)
  const initial = await service.handle(request)
  await choose(service, initial.preview.id)
  await fs.writeFile(file, createApk(android, '3'))
  const changed = await service.handle(request)
  assert.equal(changed.preview.rows[0].status, 'changed')
  assert.equal((await service.handle({ command: 'confirm', id: changed.preview.id })).error, 'expired')
  assert.deepEqual(inspected, ['1'])
  const fresh = await choose(service, changed.preview.id)
  assert.equal(fresh.preview.rows[0].metadata.version, '3')
  await fs.unlink(file)
  assert.equal((await service.handle(request)).preview.rows[0].status, 'changed')
  const wrong = path.join(path.dirname(file), 'wrong.apk')
  await fs.writeFile(wrong, createApk('org.example.other', '3'))
  const replacing = start(async () => wrong)
  const rejected = await replacing.handle({ ...request, command: 'choose', platform: 'android' })
  assert.equal(rejected.preview.rows[0].status, 'mismatch')
  assert.equal((await start().handle(request)).preview.rows[0].status, 'missing')
  assert.deepEqual(installed, [])
})
