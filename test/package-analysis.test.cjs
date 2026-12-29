// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { randomUUID } = require('node:crypto')
const { zip } = require('./helpers/package-archive.cjs')
const { apkManifest } = require('./helpers/package-apk.cjs')
const load = require('./helpers/load-automation.cjs')
const { analyzePackage } = load('src/main/lib/packageAnalysis/analyze.ts')
const { summarize } = load('src/renderer/main/components/packages/summary.ts')

test('offline analysis reports exact sizes, ABI and actual duplicate content without extracting files', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'offline-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'private.APK')
  const payload = 'synthetic-only'.repeat(80)
  const archive = zip([
    ['AndroidManifest.xml', apkManifest()], ['lib/arm64-v8a/test.so', 'test'], ['classes.dex', 'code'],
    ['assets/a', payload], ['res/raw/b', payload, { deflate: true }], ['assets/c', 'b'.repeat(payload.length)],
    ['empty', ''], ['empty2', ''],
  ])
  await writeFile(file, archive)
  const { report } = await analyzePackage(file, new AbortController().signal)
  assert.equal(report.size, archive.length)
  assert.deepEqual(report.architectures, ['arm64-v8a'])
  assert.equal(report.metadata.identifier, 'org.example.offline')
  assert.doesNotMatch(JSON.stringify(report), /private|synthetic-only|bytes|offline-test-/)
  const { categories, libraries, largest, duplicates } = summarize(report.files)
  assert.equal(largest.length, 8)
  assert.equal(largest[0].size, payload.length)
  assert.deepEqual(duplicates.map(r => [r.number, r.file.path]), [[1, 'assets/a'], [1, 'res/raw/b']])
  assert.equal(libraries[0].path, 'lib/arm64-v8a/test.so')
  const totals = new Map(categories)
  assert.deepEqual(totals.get('assets'), { size: 2 * payload.length, compressed: 2 * payload.length, count: 2 })
  assert.ok(totals.get('resources').compressed < payload.length)
  assert.deepEqual(await readFile(file), archive)
  assert.deepEqual(await require('node:fs/promises').readdir(dir), ['private.APK'])
})

test('unreadable, corrupt, duplicate, unsupported and oversized packages do not return partial or private data', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'offline-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'secret.apk')
  const read = (source = file) => analyzePackage(source, new AbortController().signal)
  for (const path of ['file:///secret.apk', '//remote/share/secret.apk', 'relative.apk', 'https://example.com/test.apk', file + '.zip'])
    assert.deepEqual(await read(path), { error: 'unsupported' })
  assert.deepEqual(await read(), { error: 'invalid' })
  for (const bad of ['bad', zip([['wrong', 'raw']]), zip([['AndroidManifest.xml', 'not xml']]),
    zip([['AndroidManifest.xml', apkManifest()], ['assets/a', 'a'], ['assets/a', 'b']])]) {
    await writeFile(file, bad)
    assert.deepEqual(await read(), { error: 'invalid' })
  }
  await writeFile(file, zip([['AndroidManifest.xml', Buffer.alloc(4194305), { deflate: true }]]))
  assert.deepEqual(await read(), { error: 'limit' })
  assert.deepEqual(await analyzePackage(file, AbortSignal.abort()), { error: 'cancelled' })
})

test('only the initiating main document controls the scan and disposal waits for cancellation', async () => {
  const contents = Object.assign(new EventEmitter(), { mainFrame: { url: 'http://localhost:8080/' } })
  const event = { sender: contents, senderFrame: contents.mainFrame }
  const handlers = {}
  const tasks = []
  const { initPackageAnalysis } = load('src/main/lib/packageAnalysis/ipc.ts', {
    electron: { ipcMain: { handle: (key, fn) => { handlers[key] = fn } } },
    'share/common/util': { isDev: () => true }, 'share/main/lib/util': {},
    './analyze': { analyzePackage(_, signal) {
      const task = { ...Promise.withResolvers(), signal }
      tasks.push(task)
      return task.promise
    } },
  })
  const dispose = initPackageAnalysis(contents)
  const id = randomUUID()
  const run = e => handlers.analyzePackage(e, id, 'synthetic.apk')
  const other = { ...event, senderFrame: { ...contents.mainFrame } }
  assert.equal((await run(other)).error, 'invalid')
  const first = run(event)
  assert.equal((await run(event)).error, 'busy')
  handlers.cancelPackageAnalysis(other, id)
  handlers.cancelPackageAnalysis(event, randomUUID())
  assert.equal(tasks[0].signal.aborted, false)
  handlers.cancelPackageAnalysis(event, id)
  assert.equal(tasks[0].signal.aborted, true)
  tasks[0].resolve({ report: {} })
  assert.equal((await first).error, 'cancelled')
  const second = run(event)
  contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  assert.ok(tasks[1].signal.aborted)
  tasks[1].resolve({ report: {} })
  assert.equal((await second).error, 'cancelled')
  const last = run(event)
  let finished = false
  const stopping = dispose().then(() => { finished = true })
  await new Promise(setImmediate)
  assert.ok(tasks[2].signal.aborted)
  assert.equal(finished, false)
  tasks[2].resolve({ report: {} })
  assert.equal((await last).error, 'cancelled')
  await stopping
  assert.equal((await run(event)).error, 'invalid')
})
