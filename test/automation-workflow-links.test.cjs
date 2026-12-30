// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const { automationTools, PhoneAutomation } = load('src/mcp/workflowTools.ts')
const { deviceCapabilities } = load('src/common/automation/capabilities.ts')
const { variableTarget } = load('src/common/automation/workflowRetry.ts')
const { parseWorkflow, variableNames } = load('src/common/automation/workflow.ts')
const { inspectDraft } = load('src/common/automation/workflowDraft.ts')
const { smokeMatches } = load('src/common/automation/smoke.ts')
const { operations, parseRequest } = load('src/common/automation/protocol.ts')
const { workflowJUnit } = load('src/cli/junit.ts')
const { reproductionScript } = load('src/common/automation/reproduction.ts')
const platforms = ['android', 'harmony', 'ios']
const devices = ['android:fixture', 'hdc-fixture', 'ios:01234567']
const app = { android: 'org.example.a', harmony: 'org.example.h', ios: 'org.example.i' }
const scheme = ['notes', 'https', 'reader']
const script = {
  version: 1, project: { apps: { reader: app } },
  steps: [...platforms.map((platform, i) => ({
    action: 'open_link', platform, app: 'reader',
    url: scheme[i] + '://example.test/page?item={item}&token={token}', marker: 'Chapter',
  })), { action: 'pause', ms: 2 }],
}
const variables = { token: 'synthetic-only&item=2#extra', item: 'A/B' }
const signal = new AbortController().signal

test('workflow link templates accept only whole variable values, exact platform starts and launch grants', () => {
  assert.deepEqual(parseWorkflow(script), script)
  assert.deepEqual(variableNames(script.steps), ['item', 'token'])
  const step = script.steps[0]
  for (const url of ['notes://reader?token=value', 'notes://reader?token=x{token}', 'notes://reader?{key}={token}',
    'notes://reader#private', 'notes://{host}', 'notes://reader/{token}', 'notes://reader?token={constructor}',
    'file://reader', 'https://user:secret@reader', 'notes://reader?token={token}&']) {
    assert.throws(() => parseWorkflow({ ...script, steps: [{ ...step, url }] }), { code: 'INVALID_ARGUMENT' })
  }
  for (const steps of [[step, step], [{ action: 'pause', ms: 1 }, step], [step, { ...step, platform: undefined }]]) {
    assert.throws(() => parseWorkflow({ ...script, steps }), { code: 'INVALID_ARGUMENT' })
    assert.equal(inspectDraft({ ...script, steps }, ['view', 'launch']).valid, false)
  }
  assert.throws(() => parseWorkflow(script, ['view', 'input']), { code: 'UNAUTHORIZED' })
  assert.equal(smokeMatches(script, 'reader', { platform: 'android', expected: app.android }), false)
  assert.ok(!operations['apps.link'] && !operations['apps.link-check'])
  const schema = allow => automationTools({ allow, platforms }).phone_test.parameters
  assert.doesNotMatch(JSON.stringify(schema(['view'])), /open_link|linkConfirmed/)
  assert.match(JSON.stringify(schema(['view', 'launch'])), /open_link/)
  assert.deepEqual(parseWorkflow({ version: 1, steps: [{ action: 'open_app', name: 'Notes' }] }).steps,
    [{ action: 'open_app', name: 'Notes' }])
})

test('a reproduction does not turn a typed variable into a query value with the same generated name', () => {
  const steps = [{ ...script.steps[0], url: 'notes://reader/open?item={input1}&id={id}' },
    { action: 'type', variable: 'message' }, { action: 'type', variable: 'id' }]
  const copied = reproductionScript({ ...script, steps }, { indices: [1, 2, 3], platform: 'android', total: 3 })
  assert.equal(copied.steps[0].url, 'notes://reader/open?item={input1}&id={input2}')
  assert.equal(copied.steps[1].variable, 'input3')
  assert.equal(copied.steps[2].variable, 'input2')
})

function fixture(t, options = {}) {
  const enabled = new Set(['sessions.start', 'apps.link', 'apps.link-check'])
  const inventory = platforms.map((platform, i) => ({
    key: devices[i], platform, state: 'ready', transport: 'usb', connectionId: devices[i].split(':').at(-1),
    connectionGeneration: i + 2, ...(i === 0 && { androidAttachment: 8 }),
  }))
  const trace = []
  const dispatched = []
  const call = async (operation, params, context) => {
    const request = { operation, params, apiVersion: 1, requestId: 'test', clientId: context.clientId }
    parseRequest(request)
    trace.push(operation)
    const index = devices.indexOf(params.device)
    const row = inventory[index]
    switch (operation) {
      case 'devices.list': return { devices: inventory.map((target, i) => ({
        ...target, capabilities: deviceCapabilities(target, options.noCapability === i ? new Set() : enabled),
      })) }
      case 'apps.link-check':
        assert.equal(context.clientRole, 'workflow')
        assert.equal(params.bundle, app[row.platform])
        assert.equal(params.web, index === 1)
        assert.ok(!('url' in params))
        return { available: options.unavailable !== index,
          connectionGeneration: options.stale === index ? 77 : row.androidAttachment ?? row.connectionGeneration,
          ...(index === 0 && { androidUserId: '10' }) }
      case 'sessions.start':
        assert.equal(params.existingOnly, index === 2 ? true : undefined)
        return { deviceKey: row.key, platform: row.platform, sessionId: 's' + index, leaseId: 'l' + index }
      case 'sessions.get':
      case 'sessions.wait': return { state: 'running' }
      case 'sessions.release': return {}
      case 'apps.link': {
        dispatched.push(index)
        assert.equal(context.clientRole, 'workflow')
        assert.equal(params.bundle, app[row.platform])
        assert.equal(params.androidUserId, index === 0 ? '10' : undefined)
        assert.equal(params.connectionGeneration, row.androidAttachment ?? row.connectionGeneration)
        assert.ok(params.url === scheme[index] + '://example.test/page?item=A%2FB&token=' + encodeURIComponent(variables.token))
        if (options.throwAt === index) throw Error(params.url)
        return { receipt: 'accepted', state: 'matched', foreground: params.bundle, detail: params.url,
          ...(options.response?.[index] ?? {}) }
      }
      default: throw Error('Unexpected service request')
    }
  }
  const disk = new Map([['history', { limit: 20, entries: [] }]])
  const store = { get: key => disk.get(key), getForUpdate: key => structuredClone(disk.get(key)),
    set: (key, value) => disk.set(key, structuredClone(value)) }
  const desktop = new DesktopWorkflow({ call, recorder: {}, ready: async () => true, store, historyStore: store })
  const automation = new PhoneAutomation(call, { mode: 'automation', platforms, allow: options.allow ?? ['view', 'launch'] },
    x => x, async () => {})
  t.after(() => automation.close())
  const args = { devices, variables, linkConfirmed: true, parallelism: 3, requireAssertions: true }
  const run = async (entry, patch = {}) => {
    if (entry === 'desktop') return desktop.handle({ command: 'run', script, ...args,
      variableTargets: devices.map(device => variableTarget(inventory, device)), ...patch })
    if (entry === 'CLI') {
      const { runCli } = load('src/cli/index.ts', { '../automation/phoneClient': { phoneClient: () => call } })
      const output = []
      const code = await runCli(['workflow', 'run', '--file', 'docs/scrcpy-plus/automation/app-links.json',
        '--json', '--variables-stdin', '--require-assertions', ...(patch.linkConfirmed === false ? [] : ['--allow-links']),
        ...devices.flatMap(key => ['--device', key])], {
        stdin: [JSON.stringify(variables)], stdout: s => output.push(s), stderr: () => {}, signal,
      })
      const result = JSON.parse(output.join(''))
      if (!result.ok) return { error: result.error.code }
      assert.equal(code, result.data.passed ? 0 : 1)
      return { report: result.data }
    }
    const input = entry === 'phone_test' ? { project: script.project, steps: script.steps } : { recording: script }
    return { report: await automation.run(entry, { ...args, ...input, ...patch }, 120000, signal) }
  }
  return { run, trace, dispatched, disk }
}

for (const entry of ['desktop', 'CLI', 'phone_test', 'phone_replay']) {
  for (const mode of ['success', 'wrongApp', 'unknown']) {
    test(entry + ' verifies the same three-platform batch and isolates ' + mode, async t => {
      const options = mode === 'success' ? {} : mode === 'wrongApp'
        ? { response: { 1: { state: 'wrongApp', foreground: 'org.example.other' } } }
        : { response: { 1: { receipt: 'unknown', state: 'unavailable' } } }
      const f = fixture(t, options)
      const result = await f.run(entry)
      const { report } = result
      assert.equal(report?.succeeded, mode === 'success' ? 3 : 2)
      assert.deepEqual(f.dispatched.sort(), [0, 1, 2])
      assert.ok(f.trace.lastIndexOf('apps.link-check') < f.trace.indexOf('sessions.start'))
      assert.equal(f.trace.filter(op => op === 'sessions.release').length, 3)
      const xml = workflowJUnit(report)
      for (const [index, row] of report.results.entries()) {
        const failed = index === 1 && mode !== 'success'
        const { link, code } = row.steps[0]
        assert.equal(row.steps[0].index, index + 1)
        assert.equal(row.steps.length, failed ? 1 : 2)
        assert.equal(code, !failed ? undefined : mode === 'unknown' ? 'OUTCOME_UNKNOWN' : 'ASSERTION_FAILED')
        assert.deepEqual(link, failed ? { receipt: mode === 'unknown' ? 'unknown' : 'accepted',
          state: mode === 'unknown' ? 'unavailable' : 'wrongApp' } : { receipt: 'accepted', state: 'matched' })
        assert.ok(xml.includes('receipt=' + link.receipt + ' page=' + link.state))
      }
      if (entry === 'desktop') {
        assert.equal(f.disk.get('history').entries[0].verified, report.succeeded)
        if (mode === 'unknown') assert.deepEqual(result.runInfo.eligible, [])
      }
      assert.doesNotMatch(JSON.stringify([result, [...f.disk], xml]), /synthetic-only|example\.test|Chapter|extra/)
    })
  }
  test(entry + ' blocks the entire batch before leasing when capability, service or attachment is missing', async t => {
    for (const options of [{ noCapability: 2 }, { unavailable: 1 }, { stale: 0 }]) {
      const f = fixture(t, options)
      const { report } = await f.run(entry)
      assert.equal(report.preflight[0].reason, 'unsupported')
      assert.ok(!f.trace.includes('sessions.start'))
      assert.equal(f.dispatched.length, 0)
    }
  })
  test(entry + ' needs explicit launch authorization before any service call', async t => {
    const f = fixture(t)
    if (entry.startsWith('phone')) await assert.rejects(f.run(entry, { linkConfirmed: false }), { code: 'UNAUTHORIZED' })
    else assert.ok((await f.run(entry, { linkConfirmed: false })).error)
    assert.deepEqual(f.trace, [])
  })
}

test('MCP launch permission, project mapping, oversized query, screen export and preview identity fail closed', async t => {
  const blocked = fixture(t, { allow: ['view', 'input'] })
  await assert.rejects(blocked.run('phone_test'), { code: 'UNAUTHORIZED' })
  const f = fixture(t)
  await assert.rejects(f.run('phone_test', { image: true }), { code: 'INVALID_ARGUMENT' })
  const missing = structuredClone(script)
  delete missing.project.apps.reader.ios
  const { report } = await f.run('desktop', { script: missing })
  assert.equal(report.preflight[0].reason, 'missing-app')
  const scoped = { ...script, steps: [script.steps[0], script.steps.at(-1)] }
  const incomplete = await f.run('desktop', { script: scoped, requireAssertions: false })
  assert.deepEqual(incomplete.report.preflight.map(issue => issue.device), devices.slice(1))
  assert.ok((await f.run('desktop', { variableTargets: devices })).error)
  assert.ok((await f.run('desktop', { captureFailures: true })).error)
  assert.ok((await f.run('desktop', { performance: [] })).error)
  assert.ok((await f.run('desktop', { variables: { ...variables, token: 'x'.repeat(4100) } })).error)
  assert.ok(!f.trace.includes('sessions.start'))
})

test('transport failures and untrusted foreground data never become successful page assertions', async t => {
  const f = fixture(t, { throwAt: 0, response: { 2: { foreground: 'org.example.other' } } })
  const result = await f.run('desktop')
  assert.equal(result.report.results[0].steps[0].link.receipt, 'unknown')
  assert.equal(result.report.results[2].steps[0].ok, false)
  assert.doesNotMatch(JSON.stringify(result), /synthetic-only|example\.test/)
})
