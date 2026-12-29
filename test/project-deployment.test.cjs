// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const load = require('./helpers/load-automation.cjs')
const { createApk } = require('./fixtures/deployment-apk.cjs')

const { ProjectDeployment } = load('src/main/lib/deployment/deployment.ts')
const identifier = 'org.example.check'
const apk = createApk(identifier, '3.2.1', { code: 37 })
const target = (serial, androidAttachment) => ({
  key: 'android:' + serial, name: 'Test', platform: 'android', transport: 'usb',
  connectionId: serial, state: 'ready', androidAttachment,
})

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'project-apk-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, '应用.APK')
  await fs.writeFile(file, apk)
  const targets = [target('alpha', 11), target('bravo', 22)]
  const phones = targets.map((target, index) => ({
    target, user: index ? '12' : '0', installed: true, identifier, version: '3.2.1', code: 37,
  }))
  const writes = []
  const sources = []
  class AndroidUserChanged extends Error {}
  const service = {
    AndroidUserChanged,
    async withAndroidAdb(pinned, run) {
      const phone = phones.find(item => item.target?.key === pinned.key)
      const assertCurrent = () => {
        if (!pinned.androidAttachment || phone?.target?.androidAttachment !== pinned.androidAttachment)
          throw Error('detached')
      }
      assertCurrent()
      return run(phone, {
        assertCurrent,
        installUser: async () => phone.user,
        async installApk(source, dispatch, signal, expectedUser, beforeUpload) {
          assert.notEqual(source, file)
          sources.push(source)
          assert.deepEqual(await fs.readFile(source), apk)
          await phone.before?.()
          if (expectedUser !== phone.user) throw new AndroidUserChanged()
          beforeUpload()
          dispatch()
          writes.push([pinned.key, expectedUser])
          await phone.after?.()
        },
      })
    },
  }
  const { androidDeployment } = load('src/main/lib/deployment/android.ts', {
    '../devices/android': service, './android': service,
    'share/main/lib/window': { sendAll() {} }, './androidAppMetadata': {},
    './androidShell': {
      async readAndroidShell(phone, command) {
        if (command.startsWith('am get-current-user;')) return phone.user + '\nSCRCPY_EXIT:0\n'
        assert.ok(command.startsWith('dumpsys package ' + identifier + ';'))
        phone.duringRead?.()
        return [
          'Packages:', '  Package [' + phone.identifier + '] (abc):',
          '    versionCode=' + phone.code + ' minSdk=29', '    versionName=' + phone.version,
          '    User ' + phone.user + ': installed=' + phone.installed,
          '    User 91: installed=true', 'SCRCPY_EXIT:0',
        ].join('\n')
      },
    },
  })
  const deployment = new ProjectDeployment({
    current: key => phones.find(p => p.target?.key === key)?.target,
    choose: async () => file, adapters: { android: androidDeployment },
  })
  const request = { command: 'choose', platform: 'android', targets: structuredClone(targets),
    project: { apps: { check: { android: identifier } } }, app: 'check' }
  const choose = async () => (await deployment.handle(request)).preview
  const send = (id, command = 'confirm') => deployment.handle({ command, id })
  const run = async id => {
    const { preview } = await send(id)
    assert.equal(preview.state, 'finished')
    return preview.rows.map(row => row.status)
  }
  return { file, phones, writes, sources, deployment, request, choose, send, run, androidDeployment }
}

test('APK readback preserves actual build and fails closed on changed user or attachment', async t => {
  const { androidDeployment, phones: [phone], request, writes } = await fixture(t)
  const read = () => androidDeployment.readInstalled(request.targets[0], { identifier }, '0')
  phone.code = 36
  assert.deepEqual((await read()).installed, { identifier, version: '3.2.1', versionCode: '36' })
  phone.version = '3.2.1\n    versionCode=37'
  await assert.rejects(read())
  phone.version = '3.2.1'
  phone.installed = false
  await assert.rejects(read())
  phone.installed = true
  phone.duringRead = () => { phone.user = '12' }
  assert.deepEqual(await read(), { userChanged: true })
  phone.user = '0'
  phone.duringRead = () => { phone.target.androidAttachment++ }
  await assert.rejects(read(), /detached/)
  assert.deepEqual(writes, [])
})

test('project APK preview is read-only, installation verifies each pinned user once and cleans copies', async t => {
  const { choose, writes, run, send, sources, file } = await fixture(t)
  const preview = await choose()
  assert.equal(JSON.stringify(preview).includes(path.dirname(file)), false)
  assert.deepEqual(preview.rows.map(r => [r.file, r.metadata, r.status, r.user]), ['0', '12'].map(user => [
    '应用.APK', { identifier, version: '3.2.1', versionCode: '37' }, 'ready', user,
  ]))
  assert.deepEqual(writes, [])
  preview.rows[0].user = '19'
  preview.rows[1].expected = 'org.example.other'
  assert.deepEqual(await run(preview.id), ['success', 'success'])
  assert.equal((await send(preview.id)).error, 'expired')
  assert.deepEqual(writes, [['android:alpha', '0'], ['android:bravo', '12']])
  for (const source of sources) await assert.rejects(fs.stat(source), { code: 'ENOENT' })
})

test('project APK rejects duplicate targets, wrong app, bad file, obsolete token and replaced input', async t => {
  const { request, deployment, choose, send, run, file, writes } = await fixture(t)
  assert.ok((await deployment.handle({ ...request, targets: [request.targets[0], request.targets[0]] })).error)
  const initial = await choose()
  await fs.writeFile(file, createApk('org.example.other', '1'))
  const { preview } = await deployment.handle({ command: 'choose', id: initial.id, platform: 'android' })
  assert.ok(preview.rows.every(row => row.status === 'mismatch'))
  assert.ok((await send(preview.id)).error)
  assert.ok((await send(initial.id)).error)
  await fs.writeFile(file, 'invalid')
  assert.ok((await choose()).rows.every(row => row.status === 'invalid'))
  await fs.writeFile(file, apk)
  const { id } = await choose()
  await fs.writeFile(file, createApk(identifier, '3.2.1', { code: 37, utf8: false }))
  assert.deepEqual(await run(id), ['changed', 'changed'])
  assert.deepEqual(writes, [])
})

test('project APK refuses missing attachment or duplicate identity without a key-only fallback', async t => {
  const { phones, choose, request, writes } = await fixture(t)
  delete phones[0].target.androidAttachment
  delete request.targets[0].androidAttachment
  phones[1].target.ambiguousIdentity = true
  assert.ok((await choose()).rows.every(row => row.status === 'disconnected'))
  assert.deepEqual(writes, [])
})

test('project APK blocks a reconnected device and changed active user at dispatch', async t => {
  const { phones, choose, run, writes } = await fixture(t)
  const { id } = await choose()
  phones[0].before = () => { phones[0].target.androidAttachment++ }
  phones[1].before = () => { phones[1].user = '15' }
  assert.deepEqual(await run(id), ['disconnected', 'user-changed'])
  assert.deepEqual(writes, [])
})

test('project APK rejection is isolated and the second device still runs', async t => {
  const { phones, choose, run, writes } = await fixture(t)
  phones[0].after = () => { throw Error('Failure [INSTALL_FAILED_VERSION_DOWNGRADE]') }
  assert.deepEqual(await run((await choose()).id), ['rejected', 'success'])
  assert.equal(writes.length, 2)
})

test('project APK does not report success on uncertain dispatch, wrong app, user or version', async t => {
  const { phones, choose, run, writes } = await fixture(t)
  phones[0].after = () => { throw Error('timeout') }
  phones[1].identifier = 'org.example.unrelated'
  assert.deepEqual(await run((await choose()).id), ['unknown', 'unknown'])
  delete phones[0].after
  phones[0].installed = false
  phones[1].identifier = identifier
  phones[1].code = 36
  assert.deepEqual(await run((await choose()).id), ['unknown', 'unknown'])
  phones[0].installed = true
  phones[0].version = '3.2.0'
  phones[1].after = () => { phones[1].user = '9' }
  assert.deepEqual(await run((await choose()).id), ['unknown', 'unknown'])
  assert.equal(writes.length, 6)
})

for (const stage of ['before', 'after']) test('project cancellation ' + stage + ' dispatch never repeats a write', async t => {
  const { phones, choose, send, run, writes } = await fixture(t)
  const { id } = await choose()
  const entered = Promise.withResolvers()
  const release = Promise.withResolvers()
  phones[0][stage] = async () => { entered.resolve(); await release.promise }
  const pending = run(id)
  await entered.promise
  assert.equal((await send(id, 'status')).preview.rows[0].status, 'installing')
  assert.ok((await send(id)).error)
  await send(id, 'cancel')
  release.resolve()
  assert.deepEqual(await pending, [stage === 'before' ? 'cancelled' : 'success', 'cancelled'])
  assert.deepEqual(writes, stage === 'before' ? [] : [['android:alpha', '0']])
})
