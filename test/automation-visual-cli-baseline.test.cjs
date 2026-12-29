// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash, randomUUID } = require('node:crypto')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { PNG } = require('pngjs')
const load = require('./helpers/load-automation.cjs')
const { readLocalBaseline, checkpointIdentity, headerLimit } = load('src/automation/baselineFile.ts')
const desktop = load('src/main/automation/checkpointBaselines.ts')
const { scriptVersion } = load('src/main/automation/workflowHistory.ts')
const { MAX_IMAGE_BYTES } = load('src/common/automation/protocol.ts')
const unavailable = { code: 'INVALID_ARGUMENT', message: 'Baseline unavailable' }
const script = { version: 1, steps: [{ action: 'assert_app', name: 'example.app' }] }
const screen = { width: 4, height: 2, rotation: 90 }
const box = { x: 1, y: 0, width: 2, height: 1 }
const mask = { ...box, y: 1 }

function checkpoint(color) {
  const image = new PNG({ ...screen })
  image.data.fill(color)
  return {
    index: 1, identity: desktop.checkpointIdentity(script, 1), script: scriptVersion(script),
    frames: [{ platform: 'android', anchors: { submit: box },
      shot: { status: 'captured', metadata: { ...screen, capturedAt: 100 + color }, png: PNG.sync.write(image) } }],
  }
}

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'private-profile-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const profile = path.join(root, 'profile')
  const directory = path.join(profile, 'data', 'checkpoint-baselines')
  const store = new desktop.CheckpointBaselines(directory)
  const saved = await store.save(checkpoint(1), 0, 'Private build')
  const file = path.join(directory, saved.id + '.spb')
  return { root, profile, directory, file, store, saved }
}

test('the CLI reads exactly the pinned desktop checkpoint, including tracked rules and approvals', async t => {
  const { profile, store, saved, file } = await fixture(t)
  const reordered = { steps: [{ name: 'example.app', action: 'assert_app' }], version: 1 }
  assert.equal(checkpointIdentity(reordered, 1), saved.info.identity)
  assert.notEqual(checkpointIdentity(script, 2), saved.info.identity)
  assert.notEqual(checkpointIdentity({ ...script, steps: [] }, 1), saved.info.identity)
  const critical = [{ ...box, control: 'submit', name: 'Continue', threshold: '0' }]
  const ruled = await store.updateRegions(saved.id, saved.revision, [mask], critical)
  const current = checkpoint(2)
  const before = {
    id: randomUUID(), baselineId: saved.id, revision: ruled.revision, script: current.script,
    version: 'Build 2', note: saved.info.note, index: 1, platform: 'android', ...screen, capturedAt: 102,
    threshold: '0.1', changed: 6, total: 6, regions: [mask], critical,
    local: [{ changed: 2, total: 2, position: box }],
  }
  const approved = await store.approve(current, 0, before, 'Approved redesign', () => true)
  const bytes = await fs.readFile(file)
  assert.deepEqual(await readLocalBaseline(profile, saved.id, approved.revision), approved)
  for (const old of [saved, ruled]) await assert.rejects(readLocalBaseline(profile, saved.id, old.revision), unavailable)
  assert.deepEqual(await fs.readFile(file), bytes)
  const tampered = Buffer.from(bytes)
  tampered[tampered.indexOf('Approved redesign')] ^= 1
  await fs.writeFile(file, tampered)
  await assert.rejects(readLocalBaseline(profile, saved.id, approved.revision), unavailable)
})

test('legacy unstamped v1 files work and malformed, oversized or substituted content fails closed', async t => {
  const { profile, file, saved: { info, png, id } } = await fixture(t)
  const digest = createHash('sha256').update(JSON.stringify(info)).update(png).digest('hex')
  const revision = createHash('sha256').update(id).update(digest).digest('hex')
  const header = { version: 1, info, digest }
  const encode = record => Buffer.concat([Buffer.from(JSON.stringify(record) + '\n'), png])
  const read = () => readLocalBaseline(profile, id, revision)
  await fs.writeFile(file, encode(header))
  assert.deepEqual(await read(), { id, info, revision, png })
  const damaged = encode(header)
  damaged[damaged.length - 15] ^= 1
  for (const bytes of [
    damaged, encode({ ...header, version: 2 }), encode({ ...header, private: 'unknown' }),
    encode({ ...header, info: { ...info, rotation: 180 } }), encode({ ...header, approvals: [] }),
    Buffer.alloc(headerLimit + 1, 32), 'private-invalid-json\n' + 'x'.repeat(100),
  ]) {
    await fs.writeFile(file, bytes)
    await assert.rejects(read(), unavailable)
  }
  await fs.truncate(file, headerLimit + MAX_IMAGE_BYTES + 1)
  await assert.rejects(read(), unavailable)
})

test('no fallback, arbitrary filenames, profile creation or filesystem diagnostics', async t => {
  const { root, profile, file, saved: { id, revision } } = await fixture(t)
  const missing = path.join(root, 'not-created')
  await assert.rejects(readLocalBaseline(missing, id, revision), unavailable)
  await assert.rejects(fs.stat(missing), { code: 'ENOENT' })
  for (const bad of [randomUUID(), file, '../' + id, id + '.spb', id + ':stream', id + '\0', undefined])
    await assert.rejects(readLocalBaseline(profile, bad, revision), unavailable)
  for (const bad of [undefined, '', 'latest', '0'.repeat(64), revision + ' '])
    await assert.rejects(readLocalBaseline(profile, id, bad), unavailable)
})

test('directory links at every profile boundary and linked files cannot redirect the CLI', async t => {
  const { root, profile, file, directory, saved: { id, revision } } = await fixture(t)
  for (const part of [profile, path.join(profile, 'data'), directory]) {
    const target = path.join(root, 'outside')
    await fs.rename(part, target)
    await fs.symlink(target, part, process.platform === 'win32' ? 'junction' : 'dir')
    await assert.rejects(readLocalBaseline(profile, id, revision), unavailable)
    await fs.unlink(part)
    await fs.rename(target, part)
  }
  const other = path.join(root, 'elsewhere.spb')
  await fs.rename(file, other)
  await fs.link(other, file)
  await assert.rejects(readLocalBaseline(profile, id, revision), unavailable)
  if (process.platform !== 'win32') {
    await fs.unlink(file)
    await fs.symlink(other, file)
    await assert.rejects(readLocalBaseline(profile, id, revision), unavailable)
  }
})
