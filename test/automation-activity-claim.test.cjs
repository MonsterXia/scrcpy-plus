// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { request } = require('node:http')
const load = require('./helpers/load-automation.cjs')
const { parseActivityClaim } = load('src/common/automation/activityClaim.ts')
const policy = { mode: 'simple', allow: ['view', 'input'], platforms: ['android'] }
const claim = { tool: 'phone_tap', callId: randomUUID(), ...policy, purpose: 'verify', locator: 'id' }
const signal = new AbortController().signal

test('client statements accept only known tools, grants and fixed categories', () => {
  const copy = parseActivityClaim(claim)
  assert.deepEqual(copy, claim)
  assert.notEqual(copy.allow, claim.allow)
  assert.notEqual(copy.platforms, claim.platforms)
  for (const patch of [
    { tool: 'private' }, { tool: 'constructor' }, { tool: '__proto__' }, { tool: 'phone_list' },
    { callId: 'private' }, { purpose: 'private' }, { locator: 'private' }, { mode: 'private' },
    { allow: ['view'] }, { allow: ['input'] }, { allow: ['view', 'input', 'shell'] },
    { allow: ['view', 'input', 'input'] }, { platforms: ['private'] }, { platforms: [] },
    { platforms: ['ios', 'ios'] }, { note: 'private' }, { params: { token: 'private' } },
    JSON.parse('{"__proto__":{"body":"private"}}'),
  ]) assert.equal(parseActivityClaim({ ...claim, ...patch }), undefined)
  assert.equal(parseActivityClaim(Object.create(claim)), undefined)
})

// Exercise the local HTTP boundary using an isolated loopback fixture. No
// real profile, files, credentials or device backends are involved.
async function fixture(t) {
  const calls = []
  let discovery
  const { startAutomationServer } = load('src/main/automation/server.ts', {
    '../../automation/discovery': {
      discoveryDirectory: () => 'synthetic', secureDirectory() {}, acquireOwnership: () => () => {},
      publishDiscovery(_path, state) { discovery = state }, removeDiscovery() {},
    },
  })
  const server = await startAutomationServer({
    profilePath: 'synthetic',
    async dispatch(req, context) {
      calls.push({ req, claim: context.activityClaim })
      return { apiVersion: 1, requestId: req.requestId, ok: true, data: {} }
    },
  })
  t.after(() => server.close())
  const mock = {
    readDiscovery: () => discovery, secureDirectory() {}, readPrivateJson: () => ({ clientId: 'cli:' + randomUUID() }),
  }
  return { discovery, calls, mock }
}

test('malformed or duplicated annotations are ignored without changing the v1 request', async t => {
  const { discovery, calls } = await fixture(t)
  const body = { apiVersion: 1, requestId: 'private', clientId: 'fixture', operation: 'devices.list', params: {} }
  const valid = JSON.stringify(claim)
  const post = (value, data = body) => new Promise((resolve, reject) => {
    const req = request(discovery.endpoint + '/v1/call', { method: 'POST', headers: {
      'x-scrcpy-instance': discovery.instanceId, authorization: 'Bearer ' + discovery.token,
      'content-type': 'application/json', 'x-scrcpy-activity': value,
    } }, response => {
      response.resume()
      response.on('end', () => resolve(response.statusCode))
    })
    req.on('error', reject)
    req.end(JSON.stringify(data))
  })
  for (const value of ['{', 'a'.repeat(513), [valid, valid], '{"purpose":"private",' + valid.slice(1),
    JSON.stringify({ ...claim, script: 'private' })]) {
    assert.equal(await post(value), 200)
    assert.equal(calls.at(-1).claim, undefined)
  }
  assert.equal(await post(valid), 200)
  assert.deepEqual(calls.at(-1).claim, claim)
  assert.equal(await post(valid, { ...body, activityClaim: claim }), 400)
})

test('claims are per call and expire before deferred cleanup or after connection close', async t => {
  const { mock, calls } = await fixture(t)
  const { callAutomation, withActivityClaim } = load('src/automation/client.ts', { './discovery': mock })
  const run = () => callAutomation({
    apiVersion: 1, requestId: randomUUID(), clientId: 'fixture', operation: 'devices.list', params: {}, timeoutMs: 5000,
  }, { profilePath: 'synthetic', signal, deadline: Date.now() + 5000 })
  const closed = new AbortController()
  const later = Promise.withResolvers()
  let cleanup
  await withActivityClaim(claim, closed.signal, async () => {
    await run()
    cleanup = later.promise.then(run)
  })
  later.resolve()
  await cleanup
  await withActivityClaim(claim, closed.signal, () => { closed.abort(); return run() })
  await run()
  assert.deepEqual(calls.map(c => c.claim), [claim, undefined, undefined, undefined])
})

test('MCP tool scope keeps concurrent phone calls separate and forwards no raw values', async t => {
  const { mock, calls } = await fixture(t)
  class StubServer {
    setRequestHandler(name, handler) { this[name] = handler }
  }
  class StubPhone {
    constructor(call) { this.call = call }
    async run(_name, params, _timeout, signal) {
      const c = { deadline: Date.now() + 5000, signal, clientId: 'fixture' }
      await this.call('apps.top', { device: params.device }, c)
      return this.call('apps.top', { device: params.device }, c)
    }
    close() {}
  }
  const { createMcpServer } = load('src/mcp/index.ts', {
    '@modelcontextprotocol/server': { Server: StubServer }, '@modelcontextprotocol/server/stdio': {},
    'node:fs/promises': { async access() {}, async unlink() {} },
    '../automation/phone': { PhoneController: StubPhone }, './discovery': mock,
    './workflowTools': { PhoneAutomation: StubPhone, automationTools: () => ({}) },
  })
  const simple = createMcpServer('synthetic', 'fixture', policy)
  const automated = createMcpServer('synthetic', 'fixture', { ...policy, mode: 'automation' })
  const full = createMcpServer('synthetic', 'fixture')
  const call = (server, name, args, purpose) => server['tools/call']({
    params: { name, arguments: args, _meta: { 'scrcpy-plus/purpose': purpose, note: 'private' } },
  }, { mcpReq: { signal } })
  const responses = await Promise.all([
    call(simple, 'phone_tap', { device: 'private-a', id: 12345 }, 'navigate'),
    call(simple, 'phone_tap', { device: 'private-b', x: 666, y: 777 }, 'private'),
    call(automated, 'phone_test', { device: 'private-c' }, 'verify'),
  ])
  for (const response of responses) assert.equal(response.isError, false, JSON.stringify(response.structuredContent))
  assert.equal(calls.length, 6)
  assert.equal(new Set(calls.map(c => c.claim.callId)).size, 3)
  for (const [device, tool, locator, purpose] of [
    ['private-a', 'phone_tap', 'id', 'navigate'], ['private-b', 'phone_tap', 'coordinates', undefined],
    ['private-c', 'phone_test', undefined, 'verify'],
  ]) {
    const [a, b] = calls.filter(c => c.req.params.device === device)
    assert.deepEqual(a.claim, b.claim)
    assert.equal(a.claim.tool, tool)
    assert.equal(a.claim.locator, locator)
    assert.equal(a.claim.purpose, purpose)
    assert.notEqual(a.claim.callId, a.req.requestId)
    assert.doesNotMatch(JSON.stringify(a.claim), /private/)
  }
  const denial = await call(simple, 'phone_open_app', { name: 'private' }, 'inspect')
  assert.equal(denial.isError, true)
  assert.equal(calls.length, 6)
  const top = await call(full, 'apps_top', { device: 'private-d' }, 'inspect')
  assert.equal(top.isError, false)
  assert.equal(calls.length, 7)
  assert.equal(calls.at(-1).claim.mode, 'full')
  assert.equal(calls.at(-1).claim.tool, 'apps.top')
  assert.equal(calls.at(-1).claim.purpose, 'inspect')
  simple.onclose()
  automated.onclose()
  full.onclose()
})
