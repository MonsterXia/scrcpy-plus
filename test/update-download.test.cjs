const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { setTimeout: delay } = require('node:timers/promises')
const { CancellationToken } = require('builder-util-runtime')
const { transformSync } = require('esbuild')

async function load() {
  const source = await fs.readFile('src/main/lib/updateDownload.ts', 'utf8')
  const mod = { exports: {} }
  new Function('module', 'require', transformSync(source, { loader: 'ts', format: 'cjs' }).code)(mod, require)
  return mod.exports
}

const bytes = Buffer.from('abcdefghijklmnopqrstuvwxyz0123456789')
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'update-test-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const destination = path.join(root, 'pending', 'temp-update.zip')
  await fs.mkdir(path.dirname(destination))
  const progress = [], requests = []
  const options = {
    url: new URL('https://github.com/example/project/releases/download/v1/update.zip'),
    destination, size: bytes.length, sha512: createHash('sha512').update(bytes).digest('base64'),
    token: new CancellationToken(), partSize: 9, tickMs: 5, retryDelayMs: 5,
    onProgress: info => progress.push(info),
  }
  const run = async handler => (await load()).downloadSegments({ ...options, fetch: async (_, { headers, signal }) => {
    const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(headers.Range).map(Number)
    requests.push([start, end])
    const respond = (body = bytes.subarray(start, end + 1)) => new Response(body, {
      status: 206, headers: { 'Content-Range': `bytes ${start}-${end}/${bytes.length}` },
    })
    return handler ? handler({ start, end, signal, respond }) : respond()
  } })
  return { run, requests, options, progress, destination }
}

test('four concurrent ranges merge in order, retry a truncated part at its exact offset and verify the installer', async t => {
  const { run, requests, progress, destination } = await fixture(t)
  let active = 0, peak = 0
  await run(async ({ start, respond }) => {
    if (start === 0) return respond(bytes.subarray(0, 3))
    peak = Math.max(peak, ++active)
    await delay(30)
    active--
    return respond()
  })
  assert.equal(peak, 4)
  assert.deepEqual(requests.map(([s]) => s).sort((a, b) => a - b), [0, 3, 9, 18, 27])
  assert.deepEqual(await fs.readFile(destination), bytes)
  assert.ok(progress.some(p => p.bytesPerSecond > 0))
  assert.ok(progress.some(p => p.phase === 'retrying'))
  assert.equal(progress.at(-1).phase, 'verifying')
  assert.equal(progress.at(-1).transferred, bytes.length)
})

test('cancel drains requests, and a fresh downloader can resume after updater clears pending', async t => {
  const { run, requests, options, progress, destination } = await fixture(t)
  options.onProgress = p => { if (p.transferred >= 3) options.token.cancel() }
  await assert.rejects(run(({ start, respond, signal }) => respond(new ReadableStream({
    start(controller) {
      if (!start) controller.enqueue(bytes.subarray(0, 3))
      signal.addEventListener('abort', () => controller.error(signal.reason))
    },
  }))), /cancel/i)
  assert.equal(options.token.listenerCount('cancel'), 0)
  await fs.rm(path.dirname(destination), { recursive: true })
  await fs.mkdir(path.dirname(destination))
  options.token = new CancellationToken()
  options.onProgress = p => progress.push(p)
  requests.length = 0
  await run()
  assert.deepEqual(requests[0], [3, 8])
  assert.equal(progress[0].transferred, 3)
  assert.equal(progress[0].bytesPerSecond, 0)
  assert.deepEqual(await fs.readFile(destination), bytes)
})

test('waiting for a stalled connection is visible and triggers a bounded retry', async t => {
  const { run, requests, options, progress } = await fixture(t)
  options.idleMs = 60
  options.waitingMs = 10
  await assert.rejects(run(({ signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason))
  })), /timeout/i)
  assert.equal(requests.length, 4)
  assert.ok(progress.some(p => p.phase === 'waiting' && p.bytesPerSecond === 0))
  assert.ok(progress.some(p => p.phase === 'retrying'))
})

test('a server ignoring Range yields exactly one full verified download', async t => {
  const { run, requests, destination } = await fixture(t)
  await run(() => new Response(bytes))
  assert.equal(requests.length, 1)
  assert.deepEqual(await fs.readFile(destination), bytes)
})

test('invalid content ranges, oversized replies and corrupted caches cannot become installers', async t => {
  const { run, requests, destination } = await fixture(t)
  await assert.rejects(run(() => new Response(bytes, { status: 206, headers: { 'Content-Range': 'bytes 0-8/99' } })), /range/i)
  await assert.rejects(run(({ respond }) => respond(bytes)), /size|length/i)
  await assert.rejects(run(({ respond }) => respond(Buffer.alloc(9))), /SHA-512/)
  await assert.rejects(fs.access(destination))
  requests.length = 0
  await run()
  assert.equal(requests[0][0], 0)
  assert.deepEqual(await fs.readFile(destination), bytes)
})

test('the real NSIS updater keeps its cache and signature handoff and restores the original transport', async t => {
  const { NsisUpdater } = require('electron-updater/out/NsisUpdater')
  const { buildSync } = require('esbuild')
  const mod = { exports: {} }
  const bundle = buildSync({ entryPoints: ['src/main/lib/ReleaseProvider.ts'], platform: 'node', format: 'cjs', packages: 'external', bundle: true, write: false })
  new Function('module', 'require', bundle.outputFiles[0].text)(mod, require)
  const { ReleaseProvider, getReleaseExecutor } = mod.exports
  const { downloadInstaller } = await load()
  const { options, destination, progress } = await fixture(t)
  const root = path.dirname(path.dirname(destination))
  const appUpdateConfigPath = path.join(root, 'app-update.yml')
  await fs.writeFile(appUpdateConfigPath, 'updaterCacheDirName: test-cache\npublisherName: Example\n')
  const updater = new NsisUpdater(undefined, { version: '1.0.0', isPackaged: true, baseCachePath: root, appUpdateConfigPath })
  updater.logger = null
  updater.httpExecutor = { download: assert.fail }
  updater.disableWebInstaller = true
  updater.disableDifferentialDownload = true
  updater.autoInstallOnAppQuit = false
  updater.setFeedURL({ provider: 'custom', updateProvider: ReleaseProvider })
  const provider = await updater.clientPromise
  const installer = { url: 'test.exe', size: bytes.length, sha512: options.sha512 }
  updater.updateInfoAndProvider = { provider, info: { version: '1.1.0', tag: 'v1.1.0', files: [installer] } }
  let requests = 0, verified = 0
  updater.verifyUpdateCodeSignature = async (_, file) => {
    assert.deepEqual(await fs.readFile(file), bytes)
    verified++
    return null
  }
  Object.defineProperty(updater, 'netSession', { value: { async fetch(url, { headers }) {
    assert.match(url, /\/releases\/download\/v1.1.0\/test.exe$/)
    assert.equal(headers.Range, 'bytes=0-35')
    requests++
    return new Response(bytes)
  } } })
  updater.on('download-progress', options.onProgress)
  const executor = getReleaseExecutor(updater)
  const download = () => downloadInstaller(updater, executor, installer, new CancellationToken())
  const [file] = await download()
  assert.equal(verified, 1)
  assert.equal(progress.at(-1).phase, 'verifying')
  assert.equal(executor.download, assert.fail)
  assert.deepEqual(await fs.readFile(file), bytes)
  assert.deepEqual(await download(), [file])
  assert.equal(requests, 1)
  assert.equal(executor.download, assert.fail)
})

test('working connections pick up new parts while a slow range is still in flight', async t => {
  const { run, options, requests, destination } = await fixture(t)
  options.partSize = 3
  let active = 0, peak = 0, slowFinished = false, passedSlowPart = false
  await run(async ({ start, respond }) => {
    peak = Math.max(peak, ++active)
    if (!slowFinished && start >= 12) passedSlowPart = true
    await delay(start === 3 ? 70 : 5)
    if (start === 3) slowFinished = true
    active--
    return respond()
  })
  assert.equal(peak, 4)
  assert.equal(passedSlowPart, true)
  assert.equal(requests.length, 12)
  assert.deepEqual(await fs.readFile(destination), bytes)
})

test('cancelling a retry backoff stops new requests and removes the cancellation listener', async t => {
  const { run, options, requests, destination } = await fixture(t)
  options.retryDelayMs = 30000
  options.onProgress = p => { if (p.phase === 'retrying') options.token.cancel() }
  await assert.rejects(run(() => new Response(null, { status: 503 })), /cancel/i)
  assert.equal(requests.length, 1)
  assert.equal(options.token.listenerCount('cancel'), 0)
  await assert.rejects(fs.access(destination))
})

test('a full reply after an interrupted range replaces the checkpoint without appending it', async t => {
  const { run, options, requests, destination } = await fixture(t)
  options.partSize = bytes.length
  await run(({ start, respond }) => start === 0 ? respond(bytes.subarray(0, 7)) : new Response(bytes))
  assert.deepEqual(requests, [[0, 35], [7, 35]])
  assert.deepEqual(await fs.readFile(destination), bytes)
})

test('if the first range repeatedly stalls, another range can establish parallel downloads', async t => {
  const { run, requests, destination } = await fixture(t)
  await run(({ start, respond }) => {
    if (start === 0 && requests.length < 3) return new Response(null, { status: 503 })
    return respond()
  })
  assert.equal(requests[1][0], 9)
  assert.deepEqual(await fs.readFile(destination), bytes)
})

test('a failing large range is retried in smaller requests without gaps', async t => {
  const { run, options, requests, destination } = await fixture(t)
  const data = Buffer.alloc(1024 * 1024 + 1, 53)
  options.size = options.partSize = data.length
  options.sha512 = createHash('sha512').update(data).digest('base64')
  await run(({ start, end }) => {
    if (end - start + 1 > 524288) return new Response(null, { status: 503 })
    return new Response(data.subarray(start, end + 1), {
      status: 206, headers: { 'Content-Range': `bytes ${start}-${end}/${data.length}` },
    })
  })
  assert.deepEqual(requests, [[0, 1048576], [0, 524287], [524288, 1048575], [1048576, 1048576]])
  assert.deepEqual(await fs.readFile(destination), data)
})

test('a connection reset after the last byte proceeds to verification without an empty range request', async t => {
  for (const corrupt of [false, true]) {
    const { run, options, requests, destination } = await fixture(t)
    options.partSize = bytes.length
    const result = run(({ start, respond }) => {
      if (start >= bytes.length) return new Response(null, { status: 416 })
      return respond(new ReadableStream({
        start(controller) { controller.enqueue(corrupt ? Buffer.alloc(bytes.length) : bytes) },
        pull(controller) { controller.error(new Error('connection reset before EOF')) },
      }))
    })
    if (corrupt) {
      await assert.rejects(result, /SHA-512/)
      await assert.rejects(fs.access(destination))
    } else {
      await result
      assert.deepEqual(await fs.readFile(destination), bytes)
    }
    assert.deepEqual(requests, [[0, bytes.length - 1]])
  }
})
