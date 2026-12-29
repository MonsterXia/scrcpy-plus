// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const os = require('node:os')
const fs = require('node:fs/promises')
const load = require('./helpers/load-automation.cjs')
const { ProjectDeployment } = load('src/main/lib/deployment/deployment.ts')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const { smokeEvidence } = load('src/common/automation/smoke.ts')
const identifier = 'com.example.private'
const project = { apps: { demo: { android: identifier } } }
const script = { version: 1, project, steps: [
  { action: 'assert_app', app: 'demo' },
  { action: 'assert_text', text: 'Private success' },
  { action: 'assert_text', platform: 'ios', text: 'Skipped' },
] }
const metadata = { identifier, version: '2.0', versionCode: '20' }
const old = { identifier, version: '1.0', versionCode: '10' }

async function setup(t, count = 3) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'smoke-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'private.apk')
  await fs.writeFile(file, Buffer.from([0x50, 0x4b, 3, 4, 2]))
  const phones = Array.from({ length: count }, (_, i) => ({
    key: 'android:private' + i, connectionId: 'private' + i, platform: 'android', transport: 'usb', state: 'ready',
    androidAttachment: i + 1, capabilities: Object.fromEntries(['sessions.start', 'apps.top', 'layout.dump']
      .map(op => [op, { supported: true, available: true }])),
  }))
  const keys = phones.map(p => p.key)
  const state = phones.map(() => ({ installed: { ...metadata }, user: '0', status: 'success', top: identifier }))
  const find = key => state[keys.indexOf(key)]
  const reads = [], leases = [], writes = []
  const deployment = new ProjectDeployment({
    current: key => phones.find(p => p.key === key), choose: async () => file,
    adapters: { android: {
      extension: '.apk', read: async () => metadata, inspect: async () => ({ user: '0' }),
      install: async ({ target }) => find(target.key).status,
      async readInstalled({ key }, expected, user) {
        reads.push(key)
        assert.equal(expected.identifier, identifier)
        return find(key).user !== user ? { userChanged: true } : { installed: find(key).installed }
      },
    } },
  })
  let saved
  const desktop = new DesktopWorkflow({
    deployment, ready: async () => true, recorder: {}, readCheckpoint: assert.fail,
    historyStore: { getForUpdate: () => structuredClone(saved), set: (_, next) => { saved = structuredClone(next) } },
    async call(op, params) {
      const key = params.device ?? params.session
      if (op === 'devices.list') return { devices: phones.map((p, i) => ({ ...p, ...state[i].service })) }
      if (op === 'sessions.start') {
        leases.push(key)
        return { deviceKey: key, platform: 'android', sessionId: key, leaseId: key }
      }
      if (op === 'sessions.get' || op === 'sessions.wait') return { state: 'running' }
      if (op === 'sessions.release') return {}
      if (op === 'apps.list') {
        const bundles = [find(key).bundle ?? identifier]
        return params.matchLabel ? bundles : { bundles, androidUserId: find(key).launchUser ?? 0 }
      }
      if (op === 'apps.info') return { bundleName: params.bundle, mainAbility: params.bundle + '/.Main' }
      if (op === 'apps.start' || op.startsWith('input.')) writes.push(params)
      if (op === 'apps.top') return { name: find(key).top }
      if (op === 'layout.dump') {
        find(key).during?.()
        return {
          artifact: { mimeType: 'application/xml', width: 16, height: 24 },
          bytes: Buffer.from('<hierarchy><node text="Private success" bounds="[0,0][16,24]"/></hierarchy>'),
        }
      }
      throw Error(op)
    },
  })
  await desktop.handle({ command: 'set-history-limit', limit: 20 })
  const deploy = async () => {
    const { preview } = await deployment.handle({ command: 'choose', project, app: 'demo', targets: phones, platform: 'android' })
    return (await deployment.handle({ command: 'confirm', id: preview.id })).preview
  }
  const run = (deploymentId, devices = keys, options = {}) =>
    desktop.handle({ command: 'run', script, devices, deploymentId, ...options })
  return { keys, phones, state, deploy, reads, leases, writes, desktop, run, entries: () => saved.entries }
}

test('checkpoint selections cannot consume a pending deployment or its eligible smoke retry', async t => {
  const { keys, state, deploy, run, leases } = await setup(t)
  const { id } = await deploy()
  for (const request of [{ checkpoint: 1 }, { checkpoints: [1, 2] }])
    assert.equal((await run(id, keys, request)).error, 'INVALID_ARGUMENT')
  assert.deepEqual(leases, [])
  state[0].top = 'org.other'
  const { runInfo } = await run(id)
  assert.deepEqual(runInfo.eligible.map(row => row.device), [keys[0]])
  const retry = fields => run(undefined, [keys[0]], { retryOf: runInfo.id, ...fields })
  assert.equal((await retry({ checkpoints: [1, 2] })).error, 'INVALID_ARGUMENT')
  assert.deepEqual(leases, keys)
  state[0].top = identifier
  assert.equal((await retry({})).report.succeeded, 1)
  assert.deepEqual(leases, [...keys, keys[0]])
})

test('only verified upgrades execute, despite identical success text on an old build', async t => {
  const { keys, state, deploy, reads, leases, run, desktop, entries } = await setup(t)
  Object.assign(state[2], { status: 'unknown', installed: old })
  const { rows, id } = await deploy()
  assert.deepEqual(rows.map(r => smokeEvidence(r).reason), [undefined, undefined, 'version'])
  assert.deepEqual(leases, [])
  rows[2].installed = metadata
  rows[2].status = 'success'
  assert.ok((await run(id)).error)
  assert.ok((await run(id, [keys[0]], { script: { ...script, steps: [{ action: 'open_app', name: 'org.other' }] } })).error)
  assert.ok((await run(id, [keys[0]], { deploymentId: 'stale' })).error)
  assert.deepEqual(leases, [])
  const { report, runInfo } = await run(id, keys.slice(0, 2))
  assert.equal(report.succeeded, 2)
  assert.equal(report.total, 3)
  assert.equal(report.passed, false)
  assert.deepEqual(leases, keys.slice(0, 2))
  assert.deepEqual(reads, [...keys, keys[0], keys[0], keys[1], keys[1]])
  assert.ok((await run(id, [keys[0]])).error)
  const [entry] = entries()
  assert.deepEqual([entry.verified, entry.unrun, entry.failed], [2, 1, 0])
  assert.deepEqual(entry.smoke[0].steps, ['passed', 'passed', 'skipped'])
  assert.deepEqual(entry.smoke[2].steps, ['unrun', 'unrun', 'skipped'])
  assert.equal(entry.smoke[2].reason, 'version')
  const { preview } = await desktop.handle({ command: 'preview-report', runId: runInfo.id })
  assert.match(JSON.stringify(preview.devices[2]), /1\.0/)
  assert.doesNotMatch(JSON.stringify([entry, preview]), /private|\.apk|android:|demo/i)
})

test('preflight independently rejects a replaced phone, user, app, build, missing evidence and exclusion', async t => {
  const { keys, phones, state, deploy, leases, run, entries } = await setup(t, 8)
  state[6].status = 'rejected'
  const { id } = await deploy()
  phones[0].androidAttachment++
  state[1].user = '10'
  state[2].installed = { ...metadata, identifier: 'org.other' }
  state[3].installed = { ...metadata, versionCode: '19' }
  state[4].installed = { identifier, version: '2.0' }
  state[5].service = { androidAttachment: 99 }
  const { report } = await run(id, keys.slice(0, 6))
  assert.deepEqual(leases, [])
  assert.deepEqual(report.results.map(r => r.smoke.reason),
    ['connection', 'user', 'identity', 'version', 'evidence', 'preflight', 'install', 'excluded'])
  assert.equal(entries()[0].unrun, 8)
})

test('changed version after observation invalidates the pass and retry rechecks the original deployment', async t => {
  const { keys, state, deploy, run, entries, leases } = await setup(t)
  const { id } = await deploy()
  state[0].during = () => { state[0].installed = old }
  state[1].top = state[2].top = 'org.other'
  const { report, runInfo } = await run(id)
  assert.equal(report.succeeded, 0)
  assert.equal(report.results[0].smoke.reason, 'version')
  assert.deepEqual(runInfo.eligible.map(r => r.device), keys.slice(1))
  state[1].installed = old
  state[2].top = identifier
  const retry = await run(undefined, keys.slice(1), { retryOf: runInfo.id })
  assert.equal(retry.report.succeeded, 1)
  assert.deepEqual(leases, [...keys, keys[2]])
  const [original, retried] = entries()
  assert.equal(retried.retryOf, original.id)
  assert.deepEqual(original.smoke[1].steps, ['failed', 'unrun', 'skipped'])
  assert.deepEqual(retried.smoke.map(r => r.verdict), ['untested', 'verified'])
})

test('a matching label or newly enumerated Android user cannot redirect an app launch', async t => {
  const { keys, state, deploy, run, writes } = await setup(t, 2)
  const { id } = await deploy()
  state[0].bundle = 'org.unrelated'
  state[1].launchUser = 10
  const { report } = await run(id, keys, { script: { ...script, steps: [{ action: 'open_app', name: identifier }] } })
  assert.deepEqual(report.results.map(row => row.smoke.reason), ['identity', 'user'])
  assert.deepEqual(writes, [])
})

test('a change of Android user after a successful step stops the next write', async t => {
  const { keys, state, deploy, run, writes } = await setup(t, 1)
  const { id } = await deploy()
  state[0].during = () => { state[0].user = '10' }
  const { report } = await run(id, keys, { script: { ...script, steps: [script.steps[1], { action: 'home' }] } })
  const [row] = report.results
  assert.equal(row.smoke.reason, 'user')
  assert.equal(row.steps[0].ok, true)
  assert.equal(row.steps[1].code, 'UNAVAILABLE')
  assert.deepEqual(writes, [])
})

test('text in an unrelated foreground application cannot pass the smoke test', async t => {
  const { keys, state, deploy, run } = await setup(t, 1)
  const { id } = await deploy()
  state[0].top = 'org.other'
  const { report } = await run(id, keys, { script: { ...script, steps: [script.steps[1]] } })
  assert.equal(report.succeeded, 0)
  assert.equal(report.results[0].smoke.reason, 'foreground')
})

test('strict mode blocks uncovered smoke targets before the first lease', async t => {
  const { keys, deploy, run, leases } = await setup(t, 2)
  const { id } = await deploy()
  const { report } = await run(id, keys, { requireAssertions: true, script: { ...script, steps: [script.steps[2]] } })
  assert.deepEqual(report.preflight.map(item => item.reason), ['missing-assertion', 'missing-assertion'])
  assert.deepEqual(leases, [])
})

test('all platform exclusions stay not applicable, missing builds and uncertain installs never authorize a run', async t => {
  const { keys, state, deploy, run, entries, leases } = await setup(t)
  delete state[1].installed.versionCode
  state[2].status = 'unknown'
  const { id } = await deploy()
  for (const key of keys.slice(1)) assert.ok((await run(id, [key])).error)
  await run(id, [keys[0]], { script: { ...script, steps: [script.steps[2]] } })
  assert.deepEqual(entries()[0].smoke.map(r => r.verdict), ['notApplicable', 'untested', 'untested'])
  assert.equal(entries()[0].verified, 0)
  assert.deepEqual(leases, [])
})
