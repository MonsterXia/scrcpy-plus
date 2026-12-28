// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const load = require('./helpers/load-automation.cjs')

async function fixture(t, overrides = {}) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'merged-video-'))
  const destination = path.join(folder, 'result.webm')
  if (!overrides.absent) await fs.writeFile(destination, 'previous')
  let closes = 0
  const { MergedVideoFile } = load('src/main/lib/mergedVideoFile.ts', {
    'node:fs/promises': {
      ...fs,
      async open(file, flags, mode) {
        assert.equal(path.dirname(file), folder)
        assert.equal(flags, 'wx')
        assert.equal(mode, 0o600)
        const handle = await fs.open(file, flags, mode)
        return {
          writeFile: handle.writeFile.bind(handle), write: handle.write.bind(handle), sync: handle.sync.bind(handle),
          close() { closes++; return handle.close() },
          ...overrides.handle?.(handle),
        }
      },
      ...overrides.fs,
    },
  })
  const video = await MergedVideoFile.open(destination)
  t.after(async () => {
    await video.cancel().catch(() => {})
    await fs.rm(folder, { recursive: true, force: true })
  })
  const read = () => fs.readFile(destination, 'utf8')
  return { video, read, destination, async check(expected = 'previous') {
    assert.equal(closes, 1)
    assert.deepEqual(await fs.readdir(folder), ['result.webm'])
    assert.equal(await read(), expected)
  } }
}

test('publish only after writing all chunks and patching the duration in place', async t => {
  const { video, read, check } = await fixture(t)
  await video.append(Buffer.from('header:00'))
  assert.equal(await read(), 'previous')
  const last = video.append(Uint8Array.from([65, 66]))
  await Promise.all([last, video.finish({ offset: 7, bytes: Buffer.from('12') }), video.finish()])
  await video.cancel()
  await assert.rejects(video.append(Buffer.of(1)), /closed/)
  await check('header:12AB')
})

test('a stalled write cannot queue another chunk and cancellation wins over a pending finish', async t => {
  const gate = Promise.withResolvers()
  const { video, check } = await fixture(t, {
    handle: handle => ({ async writeFile(chunk) { await gate.promise; await handle.writeFile(chunk) } }),
  })
  const writing = video.append(Buffer.of(1))
  try {
    await assert.rejects(video.append(Buffer.of(2)), /busy/)
    const finishing = assert.rejects(video.finish(), /cancelled/)
    const cancelling = video.cancel()
    gate.resolve()
    await Promise.all([writing, finishing, cancelling, video.cancel()])
  } finally { gate.resolve() }
  await check()
})

test('do not overwrite a destination created or modified during recording', async t => {
  for (const absent of [true, false]) {
    const { video, destination, check } = await fixture(t, { absent })
    await video.append(Buffer.of(1))
    await fs.writeFile(destination, 'external change')
    await assert.rejects(video.finish(), /destination changed/)
    await check('external change')
  }
})

test('a partial disk write never replaces the previous movie even if finish is racing', async t => {
  const { video, check } = await fixture(t, {
    handle: handle => ({ async writeFile(bytes) {
      await handle.writeFile(bytes.subarray(0, 1))
      if (bytes.length > 1) throw Object.assign(Error('disk full'), { code: 'ENOSPC' })
    } }),
  })
  await video.append(Buffer.of(1))
  await Promise.all([
    assert.rejects(video.append(Buffer.of(2, 3)), { code: 'ENOSPC' }),
    assert.rejects(video.finish(), /cancelled/),
  ])
  await check()
})

test('reject empty recordings, oversized backing buffers and patches outside written bytes', async t => {
  for (const chunk of [null, new Uint8Array(), new Uint8Array(8 * 1024 * 1024 + 1).subarray(0, 1)]) {
    const { video, check } = await fixture(t)
    if (chunk) await assert.rejects(video.append(chunk), /chunk/)
    else await assert.rejects(video.finish(), /empty/)
    await check()
  }
  for (const offset of [-1, 0.5, 1]) {
    const { video, check } = await fixture(t)
    await video.append(Buffer.of(1))
    await assert.rejects(video.finish({ offset, bytes: Buffer.of(0) }), /patch/)
    await check()
  }
})

test('short patches, flush errors and rename failures close and remove the temporary file', async t => {
  for (const overrides of [
    { handle: () => ({ write: async () => ({ bytesWritten: 0 }) }) },
    { handle: () => ({ sync: async () => { throw Error('flush failed') } }) },
    { fs: { rename: async () => { throw Error('rename failed') } } },
  ]) {
    const { video, check } = await fixture(t, overrides)
    await video.append(Buffer.of(1))
    await assert.rejects(video.finish({ offset: 0, bytes: Buffer.of(2) }), /Incomplete|failed/)
    await check()
  }
})
