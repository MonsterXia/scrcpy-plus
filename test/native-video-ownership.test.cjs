const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const Module = require('node:module')
const { execFile, spawn } = require('node:child_process')
const runNode = require('node:util').promisify(execFile)
const { build } = require('esbuild')
const name = 'scrcpy_harmony_0123456789abcdef.so'
async function fixture(t) {
  const file = path.resolve('src/main/lib/hdc/nativeVideoOwnership.ts')
  const out = await build({ entryPoints: [file], bundle: true, platform: 'node', format: 'cjs', write: false })
  const mod = new Module(file, module); mod._compile(out.outputFiles[0].text, file)
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'native-ownership-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const child = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' })
  await new Promise(resolve => child.once('exit', resolve))
  const record = { name, hostPid: child.pid, devicePid: '123', started: '456', port: 30000 }
  const journal = new mod.exports.NativeVideoOwnership(dir)
  const put = (value = record, pid = value.hostPid) => fs.writeFile(path.join(dir, `${name}.${pid}.json`), JSON.stringify(value))
  return { journal, put, record, dir, compiled: out.outputFiles[0].text }
}
test('a dead desktop owner can be recovered and its durable record is cleared only after cleanup', async t => {
  const f = await fixture(t); await f.put()
  const cleanups = []
  await f.journal.recover(async record => { cleanups.push(record) })
  assert.deepEqual(cleanups, [f.record]); assert.deepEqual(await fs.readdir(f.dir), [])
})
test('a live desktop owner is never reclaimed', async t => {
  const f = await fixture(t); await f.put({ ...f.record, hostPid: process.pid })
  await f.journal.recover(() => { throw Error('must not reclaim live owner') })
  assert.equal((await fs.readdir(f.dir)).length, 1)
})
test('failed cleanup retains a claimed record and can be retried by the same desktop process', async t => {
  const f = await fixture(t); await f.put()
  await assert.rejects(f.journal.recover(async () => { throw Error('device offline') }), /offline/)
  assert.equal((await fs.readdir(f.dir)).length, 1)
  let recovered = false
  await f.journal.recover(async () => { recovered = true })
  assert.equal(recovered, true); assert.deepEqual(await fs.readdir(f.dir), [])
})
test('concurrent callers in one desktop process share one recovery', async t => {
  const f = await fixture(t); await f.put()
  let calls = 0
  await Promise.all([f.journal.recover(async () => { calls++ }), f.journal.recover(async () => { calls++ })])
  assert.equal(calls, 1)
})
for (const changes of [{ name: '../other.so' }, { devicePid: '123; killall uitest' }, { started: '' }, { port: 70000 }]) {
  test(`malformed ownership cannot authorize cleanup ${JSON.stringify(changes)}`, async t => {
    const f = await fixture(t); await f.put({ ...f.record, ...changes })
    await f.journal.recover(() => { throw Error('unsafe cleanup invoked') })
    const files = await fs.readdir(f.dir)
    assert.equal(files.length, 1); assert.match(files[0], /\.invalid$/)
  })
}
test('normal sessions persist their exact identity and remove it after confirmed stop', async t => {
  const f = await fixture(t)
  await f.journal.save({ name, devicePid: '123', started: '456' })
  const files = await fs.readdir(f.dir); assert.equal(files.length, 1)
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.dir, files[0]), 'utf8')), { name, devicePid: '123', started: '456', hostPid: process.pid })
  await f.journal.clear(name); assert.deepEqual(await fs.readdir(f.dir), [])
})

test('two real desktop processes cannot both recover the same old record', async t => {
  const f = await fixture(t); await f.put()
  const modulePath = path.join(f.dir, 'ownership.cjs')
  const logPath = path.join(f.dir, 'cleanup.log')
  await fs.writeFile(modulePath, f.compiled)
  const worker = `const { NativeVideoOwnership } = require(process.argv[1]);
    new NativeVideoOwnership(process.argv[2]).recover(async () => {
      require('fs').appendFileSync(process.argv[3], 'cleanup\\n');
      await new Promise(resolve => setTimeout(resolve, 100));
    }).catch(error => { console.error(error); process.exitCode = 1 });`
  const run = () => runNode(process.execPath, ['-e', worker, modulePath, f.dir, logPath])
  const workers = await Promise.allSettled([run(), run()])
  for (const worker of workers) if (worker.status === 'rejected') throw worker.reason
  assert.equal(await fs.readFile(logPath, 'utf8'), 'cleanup\n')
  assert.deepEqual((await fs.readdir(f.dir)).filter(file => file.endsWith('.json')), [])
})

test('Windows excludes a competing recovery before rename but still allows another session', {
  skip: process.platform !== 'win32',
}, async t => {
  const f = await fixture(t); await f.put()
  const modulePath = path.join(f.dir, 'ownership.cjs')
  await fs.writeFile(modulePath, f.compiled)
  const other = { ...f.record, name: 'scrcpy_harmony_fedcba9876543210.so' }
  const rename = fs.rename
  const peers = []
  // Pause the first claim right before the OS call. The other desktop must
  // finish without even trying to move that source, or both moves can succeed.
  t.mock.method(fs, 'rename', async (source, target) => {
    await fs.writeFile(path.join(f.dir, `${other.name}.${other.hostPid}.json`), JSON.stringify(other))
    const worker = `const fs = require('node:fs/promises')
      const rename = fs.rename
      fs.rename = (from, to) => {
        if (from === process.argv[3]) throw Error('Competing rename')
        return rename(from, to)
      }
      const { NativeVideoOwnership } = require(process.argv[1])
      new NativeVideoOwnership(process.argv[2]).recover(async owner => console.log(owner.name))
        .catch(error => { console.error(error); process.exitCode = 1 })`
    const { stdout } = await runNode(process.execPath, ['-e', worker, modulePath, f.dir, source])
    peers.push(stdout.trim())
    return rename(source, target)
  })
  const recovered = []
  await f.journal.recover(async owner => { recovered.push(owner) })
  assert.deepEqual(peers, [other.name])
  assert.deepEqual(recovered, [f.record])
  assert.deepEqual((await fs.readdir(f.dir)).filter(file => file.endsWith('.json')), [])
})

test('a Windows claimant exiting before rename leaves the original record available for retry', {
  skip: process.platform !== 'win32',
}, async t => {
  const f = await fixture(t); await f.put()
  const modulePath = path.join(f.dir, 'ownership.cjs')
  await fs.writeFile(modulePath, f.compiled)
  const worker = `require('node:fs/promises').rename = () => process.exit(23)
    const { NativeVideoOwnership } = require(process.argv[1])
    new NativeVideoOwnership(process.argv[2]).recover(async () => process.exit(24))`
  await assert.rejects(runNode(process.execPath, ['-e', worker, modulePath, f.dir]), { code: 23 })
  const recovered = []
  await f.journal.recover(async owner => { recovered.push(owner) })
  assert.deepEqual(recovered, [f.record])
  assert.deepEqual((await fs.readdir(f.dir)).filter(file => file.endsWith('.json')), [])
})
test('Windows rejects unexpected claim errors and keeps the source for retry', {
  skip: process.platform !== 'win32',
}, async t => {
  const f = await fixture(t); await f.put()
  const initial = await fs.readdir(f.dir)
  const cleanup = t.mock.fn()
  const listen = t.mock.method(require('node:net').Server.prototype, 'listen', function () {
    process.nextTick(() => this.emit('error', Object.assign(Error('denied'), { code: 'EACCES' })))
    return this
  })
  await assert.rejects(f.journal.recover(cleanup), { code: 'EACCES' })
  assert.equal(cleanup.mock.callCount(), 0)
  assert.deepEqual(await fs.readdir(f.dir), initial)
  listen.mock.restore()
  await f.journal.recover(cleanup)
  assert.equal(cleanup.mock.callCount(), 1)
  assert.deepEqual(await fs.readdir(f.dir), [])
})

test('a live or unverifiable claimant protects the record of a dead owner', async t => {
  const f = await fixture(t)
  const claimant = Math.max(process.pid, f.record.hostPid) + 1
  await f.put(f.record, claimant)
  const initial = await fs.readdir(f.dir)
  const checks = []
  let denied = false
  t.mock.method(process, 'kill', (pid, value) => {
    checks.push([pid, value])
    if (denied) throw Object.assign(Error('denied'), { code: 'EPERM' })
    return true
  })
  const cleanup = t.mock.fn()
  await f.journal.recover(cleanup)
  denied = true
  await f.journal.recover(cleanup)
  assert.deepEqual(checks, [[claimant, 0], [claimant, 0]])
  assert.equal(cleanup.mock.callCount(), 0)
  assert.deepEqual(await fs.readdir(f.dir), initial)
})

test('recovery rechecks a prior claimant when its PID becomes active during acquisition', async t => {
  const f = await fixture(t)
  const claimant = Math.max(process.pid, f.record.hostPid) + 1
  await f.put(f.record, claimant)
  const initial = await fs.readdir(f.dir)
  let probes = 0
  t.mock.method(process, 'kill', pid => {
    if (pid === claimant && ++probes > 1) return true
    throw Object.assign(Error('exited'), { code: 'ESRCH' })
  })
  const cleanup = t.mock.fn()
  await f.journal.recover(cleanup)
  assert.equal(cleanup.mock.callCount(), 0)
  assert.deepEqual(await fs.readdir(f.dir), initial)
})

test('a new process can retry after a recovery claimant crashes', async t => {
  const f = await fixture(t); await f.put()
  const modulePath = path.join(f.dir, 'ownership.cjs')
  await fs.writeFile(modulePath, f.compiled)
  const worker = `const { NativeVideoOwnership } = require(process.argv[1]);
    new NativeVideoOwnership(process.argv[2]).recover(async () => { process.exit(23) });`
  const child = spawn(process.execPath, ['-e', worker, modulePath, f.dir], { stdio: 'ignore' })
  assert.equal(await new Promise(resolve => child.once('exit', resolve)), 23)
  let retried = false
  await f.journal.recover(async () => { retried = true })
  assert.equal(retried, true)
  assert.equal((await fs.readdir(f.dir)).filter(name => name.endsWith('.json')).length, 0)
})

test('corrupt JSON is preserved in quarantine without blocking a later valid session', async t => {
  const f = await fixture(t); await f.put()
  const invalid = path.join(f.dir, `scrcpy_harmony_0000000000000000.so.${f.record.hostPid}.json`)
  await fs.writeFile(invalid, '{truncated')
  const cleanups = []
  await f.journal.recover(async record => cleanups.push(record))
  assert.deepEqual(cleanups, [f.record])
  const files = await fs.readdir(f.dir)
  assert.equal(files.length, 1); assert.match(files[0], /\.invalid$/)
  assert.equal(await fs.readFile(path.join(f.dir, files[0]), 'utf8'), '{truncated')
})
test('background preparation defers for foreign records, even malformed ones', async t => {
  const f = await fixture(t)
  assert.equal(await f.journal.hasRecords(), false)
  assert.equal(await f.journal.hasRecords({ excludeLocal: true }), false)
  await f.journal.save({ name, devicePid: '123', started: '456' })
  assert.equal(await f.journal.hasRecords(), true)
  assert.equal(await f.journal.hasRecords({ excludeLocal: true }), false)
  await f.put()
  assert.equal(await f.journal.hasRecords({ excludeLocal: true }), true)
})

test('background preparation also defers for a failed recovery claimed by this process', async t => {
  const f = await fixture(t)
  await f.put(f.record, process.pid)
  assert.equal(await f.journal.hasRecords({ excludeLocal: true }), true)
})
