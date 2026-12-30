// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const load = require('./helpers/load-automation.cjs')
const operations = load('src/main/lib/devices/deviceFileOperations.ts')
const { runDeviceFileBatch } = load('src/main/lib/devices/deviceFileBatch.ts', { './deviceFileOperations': operations })

const request = { op: 'batchUpload', path: "/sdcard/O'Neil" }
const digest = createHash('sha256').update('media').digest('hex')
async function fixture(t, options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-media-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const paths = ["照片'$(false);.jpg", 'clip.mp4'].map(name => path.join(root, name))
  for (const file of paths) await fs.writeFile(file, 'media')
  const controller = new AbortController()
  const commands = [], sent = [], progress = [], recoveries = [], previews = []
  let stopped = false
  const context = {
    media: true, target: { key: 'android:fixture', platform: 'android' },
    signal: controller.signal, current: () => true, stopping: () => stopped,
    confirm: async batch => { previews.push(structuredClone(batch)) },
    update: ({ item }) => {
      progress.push(item.status)
      if (options.cancel === item.status) stopped = true
    },
    recover: error => recoveries.push(error),
    connection: {
      backend: ({ signal }) => operations.createDeviceFileBackend({
        signal,
        async shell(command) {
          commands.push(command)
          let reply = 'ok'
          if (command.includes('[ -w ')) reply = options.check?.(command) ?? 'ok'
          if (command.includes('publish()')) reply = options.publish ?? 'ok'
          if (command.includes('sha256sum')) {
            reply = command.includes("/upload'") ? digest : options.published?.() ?? digest
          }
          return 'SCRCPY_FILES:' + reply
        },
        async send(local, remote) {
          sent.push({ local, remote })
          if (options.cancel === 'send') {
            stopped = true
            controller.abort()
          }
        },
      }),
    },
  }
  const run = (files = paths) => runDeviceFileBatch(request, files, context)
  return { run, paths, context, commands, sent, progress, recoveries, previews }
}

test('media preflight quotes names, detects conflicts and verifies the exact published destination before cleanup', async t => {
  const f = await fixture(t, { check: command => command.includes('clip.mp4') ? 'exists' : 'ok' })
  const { batch } = await f.run([...f.paths, f.paths[0]])
  const [first, ...conflicts] = f.previews[0].items
  assert.equal(first.status, 'queued')
  assert.deepEqual(conflicts.map(item => [item.status, item.error]), [['skipped', 'exists'], ['skipped', 'exists']])
  assert.equal(f.sent.length, 1)
  assert.equal(f.sent[0].local, f.paths[0])
  const folder = `'/sdcard/O'"'"'Neil'`
  const file = `'/sdcard/O'"'"'Neil/照片'"'"'$(false);.jpg'`
  const [check, other, stage, stagedDigest, publish, finalDigest, cleanup] = f.commands
  assert.ok(check.includes(`[ -e ${folder} ]`) && check.includes(`[ -d ${folder} ]`))
  assert.ok(check.includes(`[ -w ${folder} ] && [ -x ${folder} ]`))
  assert.ok(check.includes(`[ -e ${file} ] || [ -L ${file} ]`))
  assert.doesNotMatch(check + other, /mkdir|\brm\b|publish|sha256sum/)
  assert.match(stage, /mkdir /)
  assert.match(stagedDigest, /sha256sum < .*\/upload'/)
  assert.ok(publish.includes('reply=$(publish ') && publish.includes(file))
  assert.ok(finalDigest.includes(`sha256sum < ${file}`))
  assert.match(cleanup, /rmdir /)
  assert.deepEqual(f.progress, ['transfer', 'committing', 'done'])
  assert.deepEqual(batch.items.map(item => item.status), ['done', 'skipped', 'skipped'])
})

test('all-conflict media drops still preview, and a late conflict never overwrites the target', async t => {
  const f = await fixture(t, { check: () => 'exists' })
  await f.run()
  assert.deepEqual(f.previews[0].items.map(item => item.error), ['exists', 'exists'])
  assert.deepEqual(f.sent, [])
  assert.equal(f.commands.length, 2)
  const late = await fixture(t, { publish: 'exists' })
  const { batch } = await late.run()
  assert.ok(batch.items.every(item => item.status === 'failed' && item.error === 'exists'))
  assert.match(late.commands.at(-1), /rmdir /)
})

test('an unavailable or protected destination stops before confirmation and staging', async t => {
  for (const code of ['directoryMissing', 'notDirectory', 'permission']) {
    const f = await fixture(t, { check: () => code })
    await assert.rejects(f.run(), { code })
    assert.equal(f.commands.length, 1)
    assert.deepEqual(f.previews, [])
    assert.deepEqual(f.sent, [])
  }
})

test('each media preflight has a fresh deadline and rejects a late reply', async t => {
  const deadlines = []
  t.mock.method(AbortSignal, 'timeout', milliseconds => {
    assert.equal(milliseconds, 15000)
    const timer = new AbortController()
    deadlines.push(timer)
    return timer.signal
  })
  const f = await fixture(t, { check: command => {
    if (command.includes('clip.mp4')) deadlines.at(-1).abort()
    return 'ok'
  } })
  await assert.rejects(f.run(), { code: 'timeout' })
  assert.equal(deadlines.length, 2)
  assert.deepEqual(f.previews, [])
  assert.deepEqual(f.sent, [])
})

test('a changed mirror connection stops the preview and never starts staging', async t => {
  const f = await fixture(t)
  f.context.current = () => f.commands.length === 0
  await assert.rejects(f.run(), { code: 'unavailable' })
  assert.equal(f.commands.length, 1)
  assert.deepEqual(f.previews, [])
  assert.deepEqual(f.sent, [])
})

test('an unverified published file keeps staging and a recovery notice even if the next file succeeds', async t => {
  for (const failure of [() => '0'.repeat(64), () => { throw new Error('disconnected') }]) {
    let first = true
    const f = await fixture(t, { published: () => {
      if (!first) return digest
      first = false
      return failure()
    } })
    const { batch } = await f.run()
    assert.deepEqual(batch.items.map(item => item.status), ['recovery', 'done'])
    const recoveryPath = path.posix.dirname(f.sent[0].remote)
    assert.deepEqual(f.recoveries, [{ status: 'error', error: 'publishRecovery', recoveryPath }])
    assert.equal(batch.items[0].recoveryPath, recoveryPath)
    assert.equal(f.commands.filter(command => command.includes('rmdir ')).length, 1)
  }
})

test('media cancellation interrupts a send, but waits for verification once publication has started', async t => {
  for (const cancel of ['send', 'committing']) {
    const f = await fixture(t, { cancel })
    const { batch } = await f.run()
    assert.equal(f.sent.length, 1)
    assert.equal(batch.items[0].status, cancel === 'send' ? 'skipped' : 'done')
    assert.equal(batch.items[1].error, 'cancelled')
    assert.equal(f.commands.filter(command => command.includes('sha256sum')).length, cancel === 'send' ? 0 : 2)
    assert.match(f.commands.at(-1), /rmdir /)
  }
})

test('ordinary batch uploads retain the existing staging-only check', async t => {
  const f = await fixture(t)
  delete f.context.media
  const { batch } = await f.run()
  assert.ok(batch.items.every(item => item.status === 'done'))
  assert.equal(f.commands.some(command => command.includes('[ -w ')), false)
  assert.equal(f.commands.filter(command => command.includes('sha256sum')).length, 2)
})
