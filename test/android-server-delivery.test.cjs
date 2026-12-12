const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const asar = require('@electron/asar')

const vendor = 'vendor/scrcpy-server'
const license = fs.readFileSync(path.join(vendor, 'LICENSE'), 'utf8')
const source = require('../vendor/scrcpy-server/SOURCE.json')
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const bytes = Buffer.from('synthetic D8 output')

function temporary(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'android audit '))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

function write(root, file, content) {
  const target = path.join(root, file)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, content)
}

async function fixture(t, { commit = source.commit, metadata, text = license, notices } = {}) {
  const root = temporary(t)
  const resources = path.join(root, 'Resources')
  for (const dir of [path.join(root, vendor), path.join(resources, 'android')]) {
    write(dir, 'LICENSE', text)
    write(dir, 'SOURCE.json', metadata ? JSON.stringify(metadata) : fs.readFileSync(path.join(vendor, 'SOURCE.json')))
  }
  write(resources, 'android/scrcpy-server', bytes)
  write(resources, 'platform-backends.json', JSON.stringify({
    android: { version: source.version, sourceCommit: commit, size: bytes.length, sha256: hash(bytes) },
  }))
  const app = path.join(root, 'app')
  write(app, 'THIRD_PARTY_NOTICES.txt', notices ?? (vendor + '/LICENSE\n\n' + text + '\n'))
  await asar.createPackage(app, path.join(resources, 'app.asar'))
  const { inspectAndroidServer } = await import('../script/lib/android-server-delivery.mjs')
  return { inspect: () => inspectAndroidServer(resources, root), resources }
}

test('installed Android evidence binds the binary, source, license and ASAR notice', async t => {
  const { inspect } = await fixture(t)
  const result = await inspect()
  assert.deepEqual(result.source, source)
  assert.equal(result.licenseSha256, hash(license))
  assert.equal(result.android.sha256, hash(bytes))
  assert.match(result.noticesSha256, /^[a-f0-9]{64}$/)
})

test('a matching manifest and binary alone cannot attest to a source rebuild', async t => {
  const { inspect } = await fixture(t)
  const result = await inspect()
  const { verifyRebuild } = await import('../script/lib/android-server-delivery.mjs')
  assert.equal(verifyRebuild(result.android, bytes), hash(bytes))
  assert.throws(() => verifyRebuild(result.android, Buffer.alloc(bytes.length)), /rebuild/)
})

for (const [label, options, error] of [
  ['missing manifest revision', { commit: null }, /sourceCommit/],
  ['wrong manifest revision', { commit: '1'.repeat(40) }, /sourceCommit/],
  ['coordinated revision change', { metadata: { ...source, commit: '0'.repeat(40) }, commit: '0'.repeat(40) }, /SOURCE/],
  ['wrong repository', { metadata: { ...source, repository: 'https://example.invalid' } }, /SOURCE/],
  ['coordinated license change', { text: license.replace('2018-2026', '2018-2027') }, /LICENSE/],
  ['unattributed license', { notices: 'different/LICENSE\n\n' + license }, /notice/],
  ['different notice', { notices: vendor + '/LICENSE\n\n' + license.replace('2018-2026', '2018-2025') }, /notice/],
  ['ambiguous notices', { notices: [license, 'other'].map(text => vendor + '/LICENSE\n\n' + text)
    .join('\n\n' + '='.repeat(72) + '\n\n') }, /notice/],
]) {
  test('installed Android evidence rejects ' + label, async t => {
    const { inspect } = await fixture(t, options)
    await assert.rejects(inspect, error)
  })
}

test('an offline patch reconstructs edits, additions and removals in a clean tree', async t => {
  const { replayServerPatch } = await import('../script/check-android-server-delivery.mjs')
  const root = temporary(t)
  for (const [file, data] of [['src/Main.java', 'before\n'], ['deleted', 'old'], ['keep', 'unchanged']])
    write(root, 'upstream/server/' + file, data)
  for (const [file, data] of [['src/Main.java', 'after\n'], ['new file', 'added'], ['keep', 'unchanged']])
    write(root, 'candidate/server/' + file, data)
  const result = replayServerPatch(root)
  assert.deepEqual(result.changed, ['deleted', 'new file', 'src/Main.java'])
  assert.equal(result.patchSha256, hash(fs.readFileSync(path.join(root, 'server.patch'))))
  const staged = path.join(root, 'rebuild', vendor, 'server')
  assert.equal(fs.readFileSync(path.join(staged, 'src/Main.java'), 'utf8'), 'after\n')
  assert.equal(fs.existsSync(path.join(staged, 'deleted')), false)
  assert.equal(fs.readFileSync(path.join(staged, 'new file'), 'utf8'), 'added')
  assert.equal(fs.readFileSync(path.join(staged, 'keep'), 'utf8'), 'unchanged')
})

test('inventory rejects redirected inputs before diffing or compiling', async t => {
  const { inventory } = await import('../script/check-android-server-delivery.mjs')
  const root = temporary(t)
  write(root, 'external/Extra.java', 'not in the server')
  fs.mkdirSync(path.join(root, 'server'))
  fs.symlinkSync(path.join(root, 'external'), path.join(root, 'server/link'), 'junction')
  assert.throws(() => inventory(path.join(root, 'server')), /regular/)
})

test('the vendored tree matches its pin, including resources and non-Java files', async () => {
  const { inventory, checkVendorTree } = await import('../script/check-android-server-delivery.mjs')
  const files = inventory(path.join(vendor, 'server'))
  checkVendorTree(files)
  assert.throws(() => checkVendorTree({ ...files, 'src/main/java/Extra.java': hash(bytes) }), /patched server/)
  delete files['build_without_gradle.sh']
  assert.throws(() => checkVendorTree(files), /patched server/)
})

test('the CLI refuses a missing upstream commit and leaves no success evidence', async t => {
  const { resources } = await fixture(t)
  const repo = temporary(t)
  const output = temporary(t)
  execFileSync('git', ['init', '-q', '--bare', repo])
  const result = spawnSync(process.execPath,
    ['script/check-android-server-delivery.mjs', resources, repo, output], { encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.ok(result.stderr.includes(source.commit), result.stderr)
  assert.deepEqual(fs.readdirSync(output), [])
})
