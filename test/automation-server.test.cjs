const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { execFileSync } = require('node:child_process')
const load = require('./helpers/load-automation.cjs')
const req = { apiVersion: 1, requestId: 'request-1', clientId: 'test-client', operation: 'service.status', params: {} }
async function fixture(t, dispatch) {
  const { startAutomationServer } = load('src/main/automation/server.ts')
  const profilePath = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-api-'))
  t.after(() => fs.rm(profilePath, { recursive: true, force: true }))
  const server = await startAutomationServer({ profilePath, instanceId: 'instance-1', dispatch: dispatch || (async () => ({ apiVersion: 1, requestId: req.requestId, ok: true, data: { instanceId: 'instance-1' } })) })
  t.after(() => server.close())
  const discovery = JSON.parse(await fs.readFile(path.join(profilePath, 'automation', 'discovery.json'), 'utf8'))
  return { ...server, profilePath, discovery, startAutomationServer }
}
function post(url, headers = {}, body = JSON.stringify(req)) {
  return new Promise((resolve, reject) => {
    const request = http.request(url + '/v1/call', { method: 'POST', headers: { 'content-type': 'application/json', ...headers } }, response => {
      const chunks = []; response.on('data', chunk => chunks.push(chunk)); response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: JSON.parse(Buffer.concat(chunks).toString()) }))
    })
    request.on('error', reject); request.end(body)
  })
}
test('local API authenticates before dispatch and rejects browser and wrong-instance requests', async t => {
  let calls = 0
  const f = await fixture(t, async () => { calls++; return { apiVersion: 1, requestId: 'request-1', ok: true, data: {} } })
  assert.match(f.endpoint, /^http:\/\/127\.0\.0\.1:\d+$/)
  for (const headers of [{}, { authorization: 'Bearer invalid' }, { authorization: `Bearer ${f.discovery.token}`, origin: 'https://example.com' }, { authorization: `Bearer ${f.discovery.token}`, host: 'attacker.invalid' }, { authorization: `Bearer ${f.discovery.token}`, 'x-scrcpy-instance': 'old-instance' }]) {
    const r = await post(f.endpoint, headers)
    assert.equal(r.status, 403)
    assert.equal(r.body.error.code, 'UNAUTHORIZED')
  }
  assert.equal(calls, 0)
  const r = await post(f.endpoint, { authorization: `Bearer ${f.discovery.token}`, 'x-scrcpy-instance': f.discovery.instanceId })
  assert.equal(r.body.ok, true); assert.equal(calls, 1)
  assert.equal(r.headers['access-control-allow-origin'], undefined)
  assert.equal(JSON.stringify(r).includes(f.discovery.token), false)
})
test('request limits and invalid payloads never reach handlers', async t => {
  let calls = 0
  const f = await fixture(t, async () => { calls++; throw Error('not called') })
  const headers = { authorization: `Bearer ${f.discovery.token}`, 'x-scrcpy-instance': f.discovery.instanceId }
  for (const body of ['{', JSON.stringify({ ...req, params: { unrecognized: 1 } }), ' '.repeat(1024 * 1024 + 1)]) {
    const r = await post(f.endpoint, headers, body)
    assert.equal(r.body.ok, false); assert.equal(r.body.error.code, 'INVALID_ARGUMENT')
  }
  assert.equal(calls, 0)
})
test('oversized uploads get a structured rejection without closing the connection mid-body', async t => {
  const finished = []
  const createServer = http.createServer
  t.mock.method(http, 'createServer', (...args) => {
    const server = createServer(...args)
    server.prependListener('request', (request, response) => {
      const { promise, resolve } = Promise.withResolvers()
      finished.push(promise)
      response.once('finish', () => resolve(request.complete))
      response.once('close', () => resolve(false))
    })
    return server
  })
  let calls = 0
  const f = await fixture(t, async () => { calls++; return { apiVersion: 1, requestId: req.requestId, ok: true, data: {} } })
  const headers = { authorization: `Bearer ${f.discovery.token}`, 'x-scrcpy-instance': f.discovery.instanceId }
  const atLimit = JSON.stringify(req).padEnd(1024 * 1024)
  for (const extra of [{}, { 'transfer-encoding': 'chunked' }]) {
    const result = await post(f.endpoint, { ...headers, ...extra }, atLimit + ' '.repeat(128 * 1024))
    assert.equal(result.status, 400)
    assert.equal(result.body.ok, false)
    assert.equal(result.body.error.code, 'INVALID_ARGUMENT')
    assert.equal(result.body.error.message, 'Request exceeds 1 MiB')
  }
  assert.equal(calls, 0)
  assert.deepEqual(await Promise.all(finished), [true, true])
  assert.equal((await post(f.endpoint, headers, atLimit)).body.ok, true)
  assert.equal(calls, 1)
})
test('v1 resolves legacy phone identities only after authorization and rejects internal workflow metadata', async t => {
  const seen = []
  const f = await fixture(t, async (request, context) => {
    seen.push([request.clientId, context.clientRole])
    return { apiVersion: 1, requestId: request.requestId, ok: true, data: {} }
  })
  const headers = { authorization: `Bearer ${f.discovery.token}`, 'x-scrcpy-instance': f.discovery.instanceId }
  const uuid = '00000000-0000-4000-8000-000000000001'
  const cases = [
    ['phone.' + uuid, 'interactive'],
    ['phone.workflow.' + uuid, 'workflow'],
    ['cli:' + uuid, 'persistent'],
    ['phone.workflow.incomplete', 'persistent'],
    ['desktop-check', 'persistent'],
  ]
  for (const [clientId] of cases) {
    const body = JSON.stringify({ ...req, clientId })
    assert.equal((await post(f.endpoint, {}, body)).status, 403)
    for (const extra of [{ clientRole: 'workflow' }, { checkWorkflowTarget: true }]) {
      const forged = JSON.stringify({ ...req, clientId, ...extra })
      assert.equal((await post(f.endpoint, headers, forged)).body.error.code, 'INVALID_ARGUMENT')
    }
    assert.equal((await post(f.endpoint, headers, body)).body.ok, true)
  }
  assert.deepEqual(seen, cases)
})
test('deadline aborts a hung handler and returns bounded structured timeout', async t => {
  let aborted = false
  const f = await fixture(t, async (_r, context) => {
    context.signal.addEventListener('abort', () => { aborted = true })
    return new Promise(() => {})
  })
  const r = await post(f.endpoint, { authorization: `Bearer ${f.discovery.token}`, 'x-scrcpy-instance': f.discovery.instanceId }, JSON.stringify({ ...req, timeoutMs: 25 }))
  assert.equal(r.body.error.code, 'TIMEOUT'); assert.equal(aborted, true)
})

test('HTTP deadline reports unknown only while a snapshot transfer may still be live', { timeout: 5000 }, async t => {
  const ended = Promise.withResolvers()
  const { trackAutomation } = load('src/main/automation/phoneClients.ts')
  const tracked = trackAutomation(async (request, context) => {
    if (request.params.device === 'active') {
      context.reportSnapshotTransfer?.(true)
      await new Promise(resolve => context.signal.addEventListener('abort', resolve, { once: true }))
      await new Promise(resolve => setTimeout(resolve, 80))
      const error = { code: 'OUTCOME_UNKNOWN', message: 'Wrapper cleanup was not confirmed', outcome: 'unknown', retryable: false }
      ended.resolve(error)
      return { apiVersion: 1, requestId: request.requestId, ok: false, error }
    }
    if (request.params.device === 'closed') {
      context.reportSnapshotTransfer?.(true)
      context.reportSnapshotTransfer?.(false)
    }
    return new Promise(() => {})
  }, { leases: () => [] })
  const f = await fixture(t, tracked.dispatch)
  const headers = { authorization: `Bearer ${f.discovery.token}`, 'x-scrcpy-instance': f.discovery.instanceId }
  const request = (operation, params) => post(f.endpoint, headers,
    JSON.stringify({ ...req, operation, params, timeoutMs: 40 }))
  const active = await request('screen.snapshot', { device: 'active' })
  const receipt = () => {
    const [row] = tracked.activity
    return [row.operation, row.receipt, row.code]
  }
  assert.deepEqual(receipt(), ['screen.snapshot', 'unknown', 'OUTCOME_UNKNOWN'])
  const settled = await ended.promise
  function outcome(error) {
    return [error.code, error.outcome, error.retryable]
  }
  assert.deepEqual(outcome(active.body.error), outcome(settled))
  assert.equal(tracked.activity.length, 1)
  for (const device of ['before-transfer', 'closed']) {
    const result = await request('screen.snapshot', { device })
    assert.deepEqual(outcome(result.body.error), ['TIMEOUT', 'not-started', true])
    assert.deepEqual(receipt(), ['screen.snapshot', 'failed', 'TIMEOUT'])
  }
  const read = await request('service.status', {})
  assert.deepEqual(outcome(read.body.error), ['TIMEOUT', 'not-started', true])
  assert.equal(tracked.activity.length, 3)
  const list = await request('sessions.list', {})
  assert.deepEqual(outcome(list.body.error), ['TIMEOUT', 'not-started', true])
  assert.deepEqual(receipt(), ['sessions.list', 'failed', 'TIMEOUT'])
  const write = await request('input.text', { session: 'fixture', text: 'hello' })
  assert.deepEqual(outcome(write.body.error), ['TIMEOUT', 'unknown', false])
  assert.deepEqual(receipt(), ['input.text', 'unknown', 'TIMEOUT'])
  assert.equal(tracked.activity.length, 5)
})
test('activity reports the final HTTP failure when the handler result cannot be sent', async t => {
  const { trackAutomation } = load('src/main/automation/phoneClients.ts')
  const tracked = trackAutomation(async request => ({
    apiVersion: 1, requestId: request.requestId, ok: true, data: 'X'.repeat(1024 * 1024),
  }), { leases: () => [] })
  const f = await fixture(t, tracked.dispatch)
  const headers = { authorization: `Bearer ${f.discovery.token}`, 'x-scrcpy-instance': f.discovery.instanceId }
  const result = await post(f.endpoint, headers, JSON.stringify({ ...req, operation: 'sessions.list' }))
  assert.equal(result.body.error.code, 'INTERNAL')
  assert.equal(tracked.activity.length, 1)
  assert.equal(tracked.activity[0].receipt, 'failed')
  assert.equal(tracked.activity[0].code, 'INTERNAL')
})
test('client disconnect and server shutdown abort active operations', async t => {
  let started, aborted
  const began = new Promise(resolve => { started = resolve })
  const ended = new Promise(resolve => { aborted = resolve })
  const f = await fixture(t, async (_r, context) => { started(); context.signal.addEventListener('abort', aborted); return new Promise(() => {}) })
  const r = http.request(f.endpoint + '/v1/call', { method: 'POST', headers: { authorization: `Bearer ${f.discovery.token}`, 'x-scrcpy-instance': f.discovery.instanceId, 'content-type': 'application/json' } })
  r.on('error', () => {}); r.end(JSON.stringify(req)); await began; r.destroy(); await ended
  await f.close()
  await assert.rejects(fs.access(path.join(f.profilePath, 'automation', 'discovery.json')))
  await assert.rejects(post(f.endpoint))
})
test('profile ownership is exclusive and credentials are private; restart rotates identity', async t => {
  const f = await fixture(t)
  await assert.rejects(f.startAutomationServer({ profilePath: f.profilePath, instanceId: 'second', dispatch: async () => ({}) }), { code: 'BUSY' })
  const directory = path.join(f.profilePath, 'automation')
  if (process.platform === 'win32') {
    const acl = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
      $ErrorActionPreference = 'Stop'
      $sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
      $directory = [System.IO.Directory]::GetAccessControl($env:SCRCPY_TEST_ACL_PATH)
      $file = [System.IO.File]::GetAccessControl([System.IO.Path]::Combine($env:SCRCPY_TEST_ACL_PATH, 'discovery.json'))
      [Console]::WriteLine(($directory.GetOwner([System.Security.Principal.SecurityIdentifier]) -eq $sid))
      [Console]::WriteLine($directory.AreAccessRulesProtected)
      foreach ($acl in @($directory, $file)) {
        $rules = $acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])
        [Console]::WriteLine(($rules.Count -eq 1 -and $rules[0].IdentityReference -eq $sid -and
          $rules[0].AccessControlType -eq 'Allow' -and $rules[0].FileSystemRights -eq 'FullControl'))
      }
      [Console]::WriteLine($rules[0].IsInherited)
    `], { env: { ...process.env, SCRCPY_TEST_ACL_PATH: directory }, encoding: 'utf8', timeout: 10000, windowsHide: true })
    assert.deepEqual(acl.trim().split(/\r?\n/), ['True', 'True', 'True', 'True', 'True'])
  } else {
    assert.equal((await fs.stat(directory)).mode & 0o077, 0)
    assert.equal((await fs.stat(path.join(directory, 'discovery.json'))).mode & 0o077, 0)
  }
  await f.close()
  const next = await f.startAutomationServer({ profilePath: f.profilePath, instanceId: 'next', dispatch: async () => ({}) }); t.after(() => next.close())
  const discovery = JSON.parse(await fs.readFile(path.join(f.profilePath, 'automation', 'discovery.json'), 'utf8'))
  assert.notEqual(discovery.token, f.discovery.token)
  assert.equal(discovery.instanceId, 'next')
})
test('symlinked credential directory is rejected without changing its target permissions', async t => {
  if (process.platform === 'win32') return t.skip('POSIX symlink permission boundary')
  const { startAutomationServer } = load('src/main/automation/server.ts')
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-symlink-')); t.after(() => fs.rm(base, { recursive: true, force: true }))
  await fs.mkdir(path.join(base, 'profile')); await fs.mkdir(path.join(base, 'public'), { mode: 0o755 })
  await fs.symlink(path.join(base, 'public'), path.join(base, 'profile', 'automation'))
  await assert.rejects(startAutomationServer({ profilePath: path.join(base, 'profile'), instanceId: 'test', dispatch: async () => ({}) }), { code: 'UNAUTHORIZED' })
  assert.equal((await fs.stat(path.join(base, 'public'))).mode & 0o777, 0o755)
})
test('failed discovery publication releases socket ownership so startup can be retried', async t => {
  const { startAutomationServer } = load('src/main/automation/server.ts')
  const profilePath = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-failed-start-')); t.after(() => fs.rm(profilePath, { recursive: true, force: true }))
  await fs.mkdir(path.join(profilePath, 'automation', 'discovery.json'), { recursive: true })
  await assert.rejects(startAutomationServer({ profilePath, instanceId: 'failed', dispatch: async () => ({}) }))
  await assert.rejects(fs.access(path.join(profilePath, 'automation', 'server.lock')))
  await fs.rmdir(path.join(profilePath, 'automation', 'discovery.json'))
  const server = await startAutomationServer({ profilePath, instanceId: 'recovered', dispatch: async () => ({}) }); t.after(() => server.close())
})
test('native single-instance ownership can recover a partial legacy lock', async t => {
  const { acquireOwnership } = load('src/automation/discovery.ts')
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-partial-lock-'))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  const file = path.join(directory, 'server.lock')
  for (const incomplete of ['', '{"pid":']) {
    await fs.writeFile(file, incomplete, { mode: 0o600 })
    await assert.rejects(acquireOwnership(directory, 'standalone', false), { code: 'BUSY' })
    const release = await acquireOwnership(directory, 'desktop', true)
    assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), { instanceId: 'desktop', pid: process.pid })
    await assert.rejects(acquireOwnership(directory, 'other', true), { code: 'BUSY' })
    await release()
  }
})
test('discovery rejects non-loopback endpoints and stopped process records', async t => {
  const { readDiscovery } = load('src/automation/discovery.ts')
  const f = await fixture(t)
  const file = path.join(f.profilePath, 'automation', 'discovery.json')
  await fs.writeFile(file, JSON.stringify({ ...f.discovery, endpoint: 'http://example.com:9000' }))
  await assert.rejects(readDiscovery(f.profilePath), { code: 'UNAVAILABLE' })
  await fs.writeFile(file, JSON.stringify({ ...f.discovery, pid: 2147483647 }))
  await assert.rejects(readDiscovery(f.profilePath), { code: 'UNAVAILABLE' })
})
test('unsafe configured bind hosts fail closed instead of being silently ignored', async t => {
  const { startAutomationServer } = load('src/main/automation/server.ts')
  const profilePath = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-host-')); t.after(() => fs.rm(profilePath, { recursive: true, force: true }))
  await assert.rejects(startAutomationServer({ profilePath, instanceId: 'test', host: '0.0.0.0', dispatch: async () => ({}) }).then(async value => { await value.close() }), { code: 'INVALID_ARGUMENT' })
})
