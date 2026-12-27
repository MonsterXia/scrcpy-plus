const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { buildSync } = require('esbuild')
const load = require('./helpers/load-automation.cjs')
let buildRoot, cli
before(async () => {
  buildRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-cli-build-'))
  cli = path.join(buildRoot, 'cli.cjs')
  buildSync({ entryPoints: ['src/cli/index.ts'], bundle: true, platform: 'node', format: 'cjs', outfile: cli })
})
after(async () => { if (buildRoot) await fs.rm(buildRoot, { recursive: true, force: true }) })
function run(args, onSpawn, binary = false, preload) {
  return new Promise((resolve, reject) => {
    const nodeArgs = preload ? ['--require', preload, cli, ...args] : [cli, ...args]
    const stdio = preload ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe']
    const child = spawn(process.execPath, nodeArgs, { stdio })
    const chunks = []; let stderr = ''
    child.stdout.on('data', data => chunks.push(data)); child.stderr.on('data', data => { stderr += data })
    child.on('error', reject); child.on('close', (code, signal) => resolve({ code, signal, stdout: binary ? Buffer.concat(chunks) : Buffer.concat(chunks).toString(), stderr }))
    onSpawn?.(child)
  })
}
async function service(t, dispatch) {
  const { startAutomationServer } = load('src/main/automation/server.ts')
  const profilePath = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-cli-测试 ')); t.after(() => fs.rm(profilePath, { recursive: true, force: true }))
  const server = await startAutomationServer({ profilePath, instanceId: 'cli-fixture', dispatch }); t.after(() => server.close())
  return { profilePath, ...server }
}
test('CLI help and schema work offline; invalid and duplicate arguments fail with structured exit 2', async () => {
  assert.match((await run(['--help'])).stdout, /devices list/)
  const schema = await run(['schema', '--json']); assert.equal(schema.code, 0)
  assert.equal(JSON.parse(schema.stdout).data.apiVersion, 1)
  for (const args of [['devices','list','--wat','--json'], ['devices','capabilities','--json'], ['devices','list','--timeout-ms','0','--json'], ['devices','list','--json','--json']]) {
    const result = await run(args); assert.equal(result.code, 2); assert.equal(JSON.parse(result.stdout).ok, false)
  }
})
test('missing service is a structured unavailable result without launching an app', async t => {
  const profilePath = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-cli-empty-')); t.after(() => fs.rm(profilePath, { recursive: true, force: true }))
  const result = await run(['devices','list','--profile',profilePath,'--json'])
  assert.equal(result.code, 4); assert.equal(JSON.parse(result.stdout).error.code, 'UNAVAILABLE')
  assert.equal(result.stderr, '')
})
test('CLI calls the real local transport and preserves named client identity across commands', async t => {
  const identities = []
  const f = await service(t, async r => { identities.push(r.clientId); return { apiVersion: 1, requestId: r.requestId, ok: true, data: { devices: [] } } })
  for (const client of ['agent-a', 'agent-a', 'agent-b']) {
    const result = await run(['devices','list','--profile',f.profilePath,'--client',client,'--json'])
    assert.equal(result.code, 0); assert.deepEqual(JSON.parse(result.stdout).data, { devices: [] }); assert.equal(result.stderr, '')
  }
  assert.equal(identities[0], identities[1]); assert.notEqual(identities[0], identities[2])
})
test('CLI validates service result version and request identity', async t => {
  const f = await service(t, async r => ({ apiVersion: 2, requestId: r.requestId, ok: true, data: {} }))
  const result = await run(['service','status','--profile',f.profilePath,'--json'])
  assert.equal(result.code, 2); assert.equal(JSON.parse(result.stdout).error.code, 'VERSION_MISMATCH')
})
test('CLI deadline aborts pending work and never retries the operation', { timeout: 10000 }, async t => {
  let calls = 0, abort
  const aborted = new Promise(resolve => { abort = resolve })
  const f = await service(t, async (_request, { signal }) => {
    calls++
    signal.addEventListener('abort', abort, { once: true })
    return new Promise(() => {})
  })
  // The deadline includes starting Windows PowerShell to secure CLI metadata.
  const timeout = process.platform === 'win32' ? '3000' : '150'
  const result = await run(['devices','list','--profile',f.profilePath,'--timeout-ms',timeout,'--json'])
  assert.equal(result.code, 6); assert.equal(calls, 1)
  await aborted
})
test('CLI interrupt exits 130 and closes an active HTTP request', { timeout: 10000 }, async t => {
  let child, began, abort, preload
  const started = new Promise(resolve => { began = resolve })
  const aborted = new Promise(resolve => { abort = resolve })
  const f = await service(t, async (_request, { signal }) => {
    signal.addEventListener('abort', abort, { once: true })
    began()
    return new Promise(() => {})
  })
  if (process.platform === 'win32') {
    // child.kill('SIGINT') terminates the Windows process. Drive the bundled CLI's
    // registered signal handler in the child without relying on a console event.
    preload = path.join(buildRoot, 'interrupt.cjs')
    await fs.writeFile(preload, `
      process.once('message', () => process.emit('SIGINT'))
      process.channel.unref()
    `)
  }
  const running = run(['devices','list','--profile',f.profilePath,'--json'], value => { child = value }, false, preload)
  await Promise.race([started, running.then(result => { throw Error('CLI exited before dispatch: ' + result.code) })])
  if (preload) child.send('interrupt')
  else child.kill('SIGINT')
  const result = await running
  assert.equal(result.code, 130); assert.equal(JSON.parse(result.stdout).error.code, 'CANCELLED')
  await aborted
})
test('stale bearer credentials produce authorization exit 5, not an invalid-result error', async t => {
  const f = await service(t, async r => ({ apiVersion: 1, requestId: r.requestId, ok: true, data: {} }))
  const file = path.join(f.profilePath, 'automation', 'discovery.json')
  const discovery = JSON.parse(await fs.readFile(file, 'utf8')); discovery.token = '0'.repeat(64)
  await fs.writeFile(file, JSON.stringify(discovery))
  const result = await run(['service','status','--profile',f.profilePath,'--json'])
  assert.equal(result.code, 5); assert.equal(JSON.parse(result.stdout).error.code, 'UNAUTHORIZED')
})
test('unknown options cannot be hidden by help', async () => {
  const result = await run(['--help','--unrecognized','value','--json'])
  assert.equal(result.code, 2)
})
test('service start passes argument boundaries including option arguments and reuses a live service', async t => {
  const profilePath = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-start-测试 ')); t.after(() => fs.rm(profilePath, { recursive: true, force: true }))
  const serverBundle = path.join(profilePath, 'server.cjs')
  buildSync({ entryPoints: ['src/main/automation/server.ts'], bundle: true, platform: 'node', format: 'cjs', outfile: serverBundle })
  const app = path.join(profilePath, 'fixture app.cjs')
  await fs.writeFile(app, `const { startAutomationServer } = require('./server.cjs');\nconst fs = require('node:fs');\n(async () => {\n const s = await startAutomationServer({ profilePath: process.env.SCRCPY_PLUS_PROFILE, instanceId: 'fixture-start', dispatch: async r => ({ apiVersion: 1, requestId: r.requestId, ok: true, data: { args: process.argv.slice(2), pid: process.pid } }) });\n process.on('SIGTERM', () => s.close().then(() => process.exit(0)));\n})().catch(() => process.exit(0));\n`)
  let startedPid
  t.after(async () => { if (startedPid) { try { process.kill(startedPid, 'SIGTERM') } catch {} } })
  const args = ['service','start','--app',process.execPath,'--app-arg',app,'--app-arg','--fixture-flag','--profile',profilePath,'--timeout-ms','10000','--json']
  const [result, concurrent] = await Promise.all([run(args), run(args)])
  assert.equal(result.code, 0, result.stdout)
  const data = JSON.parse(result.stdout).data; startedPid = data.pid
  assert.equal(concurrent.code, 0, concurrent.stdout)
  assert.equal(JSON.parse(concurrent.stdout).data.pid, startedPid)
  assert.deepEqual(data.args, ['--fixture-flag'])
  const existing = await run(['service','start','--app','/not/a/real/app','--profile',profilePath,'--json'])
  assert.equal(existing.code, 0); assert.equal(JSON.parse(existing.stdout).data.pid, startedPid)
})
test('shell command file keeps script contents out of argv and conflicting sources fail before dispatch',async t=>{
 let received,calls=0;const f=await service(t,async r=>{calls++;received=r.params.command;return {apiVersion:1,requestId:r.requestId,ok:true,data:{exitCode:0,output:'ok',truncated:false}}})
 const file=path.join(f.profilePath,'script 文件.txt'),script="printf '%s' 'quoted;中文'\nexit 0";await fs.writeFile(file,script)
 const result=await run(['shell','run','--device','h','--command-file',file,'--profile',f.profilePath,'--json']);assert.equal(result.code,0);assert.equal(received,script)
 const bad=await run(['shell','run','--device','h','--command','read','--command-file',file,'--profile',f.profilePath,'--json']);assert.equal(bad.code,2);assert.equal(calls,1)
})
test('CLI exports finite artifacts through real binary transport and requires an output path',async t=>{
 let calls=0;const f=await service(t,async r=>{calls++;const bytes=Buffer.from(r.operation==='layout.dump'?'<Hierarchy/>':'');return {apiVersion:1,requestId:r.requestId,ok:true,data:{artifact:{artifactId:'fixture',mimeType:'text/plain',byteLength:bytes.length},bytes}}})
 for(const words of [['logs','capture'],['layout','dump']]){
  const output=path.join(f.profilePath,words[0]+'.txt')
  const invalid=await run([...words,'--device','h','--profile',f.profilePath,'--json']);assert.equal(invalid.code,2)
  const result=await run([...words,'--device','h','--output',output,'--profile',f.profilePath,'--json']);assert.equal(result.code,0,result.stdout);assert.equal(JSON.parse(result.stdout).data.path,output)
  assert.equal(await fs.readFile(output,'utf8'),words[0]==='logs'?'':'<Hierarchy/>')
 }
 assert.equal(calls,2)
})
test('command help exposes schema flags and file input/output options offline',async()=>{
 const capture=await run(['screen','capture','--help']);assert.match(capture.stdout,/--after-action/);assert.match(capture.stdout,/--output/);assert.match(capture.stdout,/--session/)
 const shell=await run(['shell','run','--help']);assert.match(shell.stdout,/--command-file/);assert.match(shell.stdout,/--max-bytes/)
})

test('device snapshot saves image blobs above the text limit without a session or frame ID', async t => {
  const bytes = Buffer.alloc(1024 * 1024 + 20, 42)
  const f = await service(t, async request => {
    assert.equal(request.operation, 'screen.snapshot')
    assert.deepEqual(request.params, { device: 'android:test' })
    return { apiVersion: 1, requestId: request.requestId, ok: true,
      data: { artifact: { artifactId: 'image', mimeType: 'image/png', byteLength: bytes.length }, bytes } }
  })
  const output = path.join(f.profilePath, 'device.png')
  const args = ['screen', 'snapshot', '--device', 'android:test', '--profile', f.profilePath, '--json']
  assert.equal((await run(args)).code, 2)
  const result = await run([...args, '--output', output])
  assert.equal(result.code, 0)
  assert.equal(JSON.parse(result.stdout).data.frameId, undefined)
  assert.deepEqual(await fs.readFile(output), bytes)
})

test('CLI snapshot deadline reports unknown once and creates no output file', { timeout: 10000 }, async t => {
  let calls = 0
  const f = await service(t, async (request, context) => {
    assert.equal(request.operation, 'screen.snapshot')
    calls++
    context.reportSnapshotTransfer(true)
    return new Promise(() => {})
  })
  const output = path.join(f.profilePath, 'device.jpeg')
  const timeout = process.platform === 'win32' ? '3000' : '150'
  const result = await run(['screen', 'snapshot', '--device', 'fixture', '--profile', f.profilePath,
    '--timeout-ms', timeout, '--output', output, '--json'])
  assert.equal(result.code, 7)
  assert.equal(calls, 1)
  const { code, outcome, retryable } = JSON.parse(result.stdout).error
  assert.deepEqual({ code, outcome, retryable }, { code: 'OUTCOME_UNKNOWN', outcome: 'unknown', retryable: false })
  await assert.rejects(fs.access(output), { code: 'ENOENT' })
})

test('merged capture writes the PNG to a file or directly to stdout without a device or lease', async t => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS6kAAAAASUVORK5CYII=', 'base64')
  const f = await service(t, async request => {
    assert.equal(request.operation, 'mirrors.capture')
    assert.deepEqual(request.params, {})
    return { apiVersion: 1, requestId: request.requestId, ok: true,
      data: { artifact: { artifactId: 'merged', mimeType: 'image/png', byteLength: png.length, width: 1, height: 1 }, bytes: png } }
  })
  const args = ['mirrors', 'capture', '--profile', f.profilePath, '--output']
  const file = path.join(f.profilePath, '窗口.png')
  const saved = await run([...args, file, '--json'])
  assert.equal(JSON.parse(saved.stdout).data.width, 1)
  assert.deepEqual(await fs.readFile(file), png)
  assert.equal((await run([...args, file])).code, 2)
  const stream = await run([...args, '-'], undefined, true)
  assert.equal(stream.code, 0)
  assert.deepEqual(stream.stdout, png)
  assert.equal(stream.stderr, '')
  assert.equal((await run([...args, '-', '--json'])).code, 2)
})

test('CLI exports an inspected DOM and preserves HTML bytes and truncation metadata', async t => {
  const bytes = Buffer.from('<html>跨端对比</html>')
  const f = await service(t, async request => {
    assert.equal(request.operation, 'webviews.dom')
    assert.deepEqual(request.params, {device:'ios:phone', targetId:'page-1'})
    return {apiVersion:1,requestId:request.requestId,ok:true,data:{bytes,artifact:{
      mimeType:'text/html',byteLength:bytes.length,artifactId:'page',truncated:true,
    }}}
  })
  const file = path.join(f.profilePath,'页面.html')
  const args = ['webviews','dom','--profile',f.profilePath,'--device','ios:phone','--target-id','page-1','--json']
  assert.equal((await run(args)).code,2)
  const result = await run([...args,'--output',file])
  assert.equal(result.code,0,result.stdout)
  assert.deepEqual(await fs.readFile(file),bytes)
  assert.equal(JSON.parse(result.stdout).data.truncated,true)
})

test('CLI preserves dash-prefixed text, scopes passthrough and rejects reserved unknown options', async t => {
  let received
  const f = await service(t, async request => {
    received = request.params.text
    return { apiVersion: 1, requestId: request.requestId, ok: true, data: {} }
  })
  const text = await run(['input', 'text', '--session', 'session', '--text=--hello', '--profile', f.profilePath, '--json'])
  assert.equal(text.code, 0, text.stdout + text.stderr)
  assert.equal(received, '--hello')
  const invalid = await run(['schema', '--__proto__', 'value', '--json'])
  assert.equal(JSON.parse(invalid.stdout).error.code, 'INVALID_ARGUMENT')
  const passthrough = await run(['service', 'start', '--app-arg', '--json', '--profile', 'relative'])
  assert.equal(passthrough.stdout, '')
  assert.match(passthrough.stderr, /Profile path must be absolute/)
})

test('named identity is shared by concurrent clients on a volume that rejects hard links', async t => {
  const identities = []
  const f = await service(t, async request => {
    identities.push(request.clientId)
    return { apiVersion: 1, requestId: request.requestId, ok: true, data: {} }
  })
  const preload = path.join(f.profilePath, 'mock-links.cjs')
  await fs.writeFile(preload, "require('node:fs/promises').link = async () => { throw Object.assign(new Error('no links'), {code:'ENOTSUP'}) }")
  const args = ['service', 'status', '--profile', f.profilePath, '--client', 'shared', '--json']
  const clients = await Promise.all([run(args, undefined, false, preload), run(args, undefined, false, preload)])
  for (const client of clients) assert.equal(client.code, 0, client.stdout + client.stderr)
  assert.equal(identities.length, 2)
  assert.equal(new Set(identities).size, 1)
})

test('an empty coordinate never becomes a tap at zero', async () => {
  const result = await run(['input', 'tap', '--session', 's', '--frame', 'f', '--x=', '--y', '0', '--json'])
  assert.equal(JSON.parse(result.stdout).error.code, 'INVALID_ARGUMENT')
})

test('service start never spawns after the deadline expired during executable lookup', async () => {
  const protocol = load('src/common/automation/protocol.ts')
  const options = { profilePath: process.cwd(), deadline: Date.now() + 5000, signal: new AbortController().signal }
  const { startService } = load('src/automation/start.ts', {
    '../common/automation/protocol': protocol,
    './client': { async callAutomation() { throw new protocol.AutomationFault('UNAVAILABLE', 'offline') } },
    'node:fs/promises': { async access() { options.deadline = Date.now() - 1 } },
    'node:child_process': { spawn() { assert.fail('spawned after timeout') } },
  })
  await assert.rejects(startService(process.execPath, [], 'client', options), { code: 'TIMEOUT', outcome: 'not-started' })
})
