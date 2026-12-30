// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { PNG } = require('pngjs')
const load = require('./helpers/load-automation.cjs')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const { variableTarget } = load('src/common/automation/workflowRetry.ts')
const { scriptVersion } = load('src/automation/baselineFile.ts')
// Replace browser image decoding with pngjs for these small, unmasked frames.
const { highlightChanges } = load('src/common/automation/visualPixels.ts')
const { runWorkflowSuite } = load('src/renderer/main/components/devices/runWorkflowSuite.ts', {
  './visualDiff': { async renderDifference(_canvas, saved, current, _width, _height, _signal, rules) {
    return highlightChanges(PNG.sync.read(Buffer.from(saved)), PNG.sync.read(Buffer.from(current)), rules)
  } },
})

const stale = { error: 'NOT_FOUND' }
const invalid = { error: 'INVALID_ARGUMENT' }
const device = 'android:fixture'
const harmony = 'harmony-fixture'
const platform = 'android'
const apps = android => ({ check: { android } })
const pause = ms => ({ version: 1, project: { apps: apps('org.demo.original') }, steps: [{ action: 'pause', ms }] })
const unbound = item => ({ item, platform, index: 1 })

async function setup(t, { ready = async () => true, smoke = pause(1), withHarmony = false } = {}) {
  const baselineDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'environment-suite-'))
  t.after(() => fs.rm(baselineDirectory, { recursive: true, force: true }))
  const store = new Map()
  const calls = []
  const captures = []
  const installed = { 'org.demo.dev': '1.2.3', 'org.demo.test': '2.0.1' }
  const capabilities = Object.fromEntries(['sessions.start', 'screen.capture', 'apps.list', 'apps.info']
    .map(op => [op, { available: true, supported: true }]))
  const inventory = [{ key: device, connectionId: 'fixture', platform, state: 'ready', transport: 'usb',
    capabilities, androidAttachment: 12 }]
  if (withHarmony) {
    inventory.push({ key: harmony, connectionId: harmony, platform: 'harmony', state: 'ready', transport: 'usb',
      capabilities, connectionGeneration: 1 })
    installed['org.demo.harmony'] = '3.0.0'
  }
  const devices = inventory.map(target => target.key)
  const targets = { devices, variableTargets: devices.map(key => variableTarget(inventory, key)) }
  const create = store => new DesktopWorkflow({
    store, baselineDirectory, ready, recorder: { refresh() {}, finish() {} },
    async call(op, params) {
      calls.push(op)
      switch (op) {
        case 'devices.list': return { devices: inventory }
        case 'apps.list': return params.device === harmony ? ['org.demo.harmony'] :
          { androidUserId: 10, bundles: Object.keys(installed) }
        case 'apps.info': return { bundleName: params.bundle, versionName: installed[params.bundle] }
        case 'sessions.start': {
          const { key, platform } = inventory.find(target => target.key === params.device)
          return { deviceKey: key, platform, sessionId: key, leaseId: key }
        }
        case 'sessions.get':
        case 'sessions.wait': return { state: 'running' }
        case 'sessions.release': return {}
        default: assert.fail(op)
      }
    },
    async readCheckpoint(session) {
      calls.push('checkpoint')
      captures.push(session)
      const metadata = { width: 2, height: 2, rotation: 0, sequence: 1, generation: 1, capturedAt: Date.now() }
      const image = new PNG(metadata)
      image.data.fill(255)
      return { metadata, png: PNG.sync.write(image) }
    },
  })
  let desktop = create(store)
  const handle = request => desktop.handle(structuredClone(request))
  const restart = () => { desktop = create(structuredClone(store)) }
  for (const [i, name] of ['Smoke', 'Login'].entries())
    assert.ok((await handle({ command: 'save', name, script: i === 0 ? smoke : pause(2) })).saved)
  const { saved, versions } = await handle({ command: 'suite-list' })
  const items = saved.map(({ name }, i) => ({ name, folder: '', version: versions[i] }))
  const suite = { id: randomUUID(), name: 'Regression', items }
  assert.deepEqual((await handle({ command: 'suite-save', suite })).suites, [suite])
  const profiles = ['dev', 'test'].map(name => ({ id: randomUUID(), name, suiteId: suite.id, apps: apps('org.demo.' + name) }))
  if (withHarmony) profiles[0].apps.check.harmony = 'org.demo.harmony'
  for (const environment of profiles) assert.ok((await handle({ command: 'environment-save', environment })).environments)
  const [dev, staging] = profiles
  const catalog = async environment => (await handle({ command: 'environment-suite', environment })).environmentSuite
  const review = (environment, choices = [unbound(items[0])], selected = [items[0]]) => handle({
    command: 'environment-review', ...targets, environment, suite, choices, items: selected,
  })
  const run = ({ token }, { item, script }, checkpoints) => ({
    command: 'run', ...targets, script, ...(checkpoints && { checkpoints }),
    suite: { id: suite.id, item, token: randomUUID(), review: token, acknowledge: true },
  })
  async function pin(environment, index = 1, position = 0) {
    const { item, script } = (await catalog(environment)).cases[position]
    const { checkpoint } = await handle({ command: 'run', devices: [device], variableTargets: [targets.variableTargets[0]],
      script, checkpoint: index })
    assert.equal(checkpoint.frames[0].shot.status, 'captured')
    const { baseline } = await handle({ command: 'baseline-save', runId: checkpoint.runId, frame: 0, note: 'Private note' })
    return { ...unbound(item), index, id: baseline.id, revision: baseline.revision }
  }
  return { handle, restart, store, calls, captures, targets, installed, inventory, suite, dev, staging, catalog, review, run, pin }
}

test('a later case cannot capture the landing page of a link in the same selection', async t => {
  const smoke = { ...pause(1), steps: [
    { action: 'open_link', app: 'check', url: 'notes://reader/open?item={item}', marker: 'Reader' },
  ] }
  const { suite, dev, review, pin, calls } = await setup(t, { smoke })
  const baseline = await pin(dev, 1, 1)
  calls.length = 0
  assert.deepEqual(await review(dev, [unbound(suite.items[0]), baseline], suite.items), invalid)
  assert.deepEqual(calls, [])
  assert.ok((await review(dev, [baseline], [suite.items[1]])).environmentReview)
  assert.ok((await review(dev, suite.items.map(unbound), suite.items)).environmentReview)
})

test('multiple checkpoints on one script and platform dispatch only bound indices in step order', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document')
  globalThis.document = { createElement: () => ({}) }
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'document', original)
    else delete globalThis.document
  })
  const smoke = { ...pause(1), steps: [1, 2, 3].map(ms => ({ action: 'pause', ms })) }
  const { handle, suite, dev, catalog, review, pin, targets, captures } = await setup(t, { smoke })
  const first = await pin(dev, 1)
  const third = await pin(dev, 3)
  const second = { ...unbound(first.item), index: 2 }
  const { cases } = await catalog(dev)
  const { environmentReview } = await review(dev, [third, first, second])
  assert.deepEqual(environmentReview.selections.slice().sort((a, b) => a.index - b.index),
    [first, second, third].map(choice => ({ ...choice, device })))
  captures.length = 0
  const commands = []
  const responses = []
  const [result] = await runWorkflowSuite({
    cases: [cases[0]], suiteId: suite.id, review: environmentReview, acknowledge: true, ...targets,
    bindings: { variables: {} }, parallelism: 1, requireAssertions: false, stopOnFailure: true,
    signal: new AbortController().signal, onChange() {},
    async request(command) {
      commands.push(command)
      const result = await handle(command)
      responses.push(result)
      return result
    },
  })
  assert.deepEqual(commands.map(c => c.command), ['run', 'baseline-read', 'baseline-read', 'checkpoint-discard'])
  assert.deepEqual(commands[0].checkpoints, [1, 3])
  assert.deepEqual(commands.slice(1, 3).map(c => c.id).sort(), [first.id, third.id].sort())
  assert.equal(commands.at(-1).runId, responses[0].runInfo.id)
  assert.deepEqual(responses.at(-1), {})
  assert.ok(responses[0].report.passed)
  assert.deepEqual(responses[0].checkpoints.map(group => [group.index, group.frames[0].shot.status]),
    [[1, 'captured'], [3, 'captured']])
  assert.deepEqual(captures, [device, device])
  assert.equal(result.status, 'incomplete')
  assert.deepEqual(result.visuals.map(v => [v.index, v.status]).sort(), [[1, 'passed'], [2, 'missing'], [3, 'passed']])
})

for (const change of ['deleted', 'edited']) {
  test('keeps the ' + change + ' baseline in scope beside a valid checkpoint and requires review', async t => {
    const smoke = { ...pause(1), steps: [1, 2, 3].map(ms => ({ action: 'pause', ms })) }
    const { dev, handle, catalog, pin, review, run, captures, restart } = await setup(t, { smoke })
    const first = await pin(dev, 1)
    const third = await pin(dev, 3)
    assert.ok((await review(dev, [first, third])).environmentReview)
    if (change === 'deleted') await handle({ command: 'baseline-delete', id: first.id })
    else await handle({ command: 'baseline-regions', id: first.id, revision: first.revision, regions: [] })
    restart()
    const { cases, choices } = await catalog(dev)
    assert.deepEqual(choices, [unbound(first.item), third])
    const { environmentReview } = await review(dev, choices)
    const silent = run(environmentReview, cases[0], [3])
    delete silent.suite.acknowledge
    captures.length = 0
    assert.deepEqual(await handle(silent), stale)
    assert.deepEqual(captures, [])
    assert.deepEqual((await catalog(dev)).choices, choices)
  })
}

test('a shared checkpoint captures only the device whose platform has a reviewed baseline', async t => {
  const { handle, dev, catalog, review, run, pin, captures } = await setup(t, { withHarmony: true })
  const android = await pin(dev)
  const other = { ...unbound(android.item), platform: 'harmony' }
  const { cases } = await catalog(dev)
  const { environmentReview } = await review(dev, [android, other])
  assert.deepEqual(environmentReview.selections, [{ ...android, device }, { ...other, device: harmony }])
  captures.length = 0
  const { report, checkpoints } = await handle(run(environmentReview, cases[0], [1]))
  assert.deepEqual(report.results.map(row => [row.device, row.passed]), [[device, true], [harmony, true]])
  assert.deepEqual(captures, [device])
  assert.deepEqual(checkpoints[0].frames.map(row => row.device), [device, harmony])
  assert.equal(checkpoints[0].frames[0].shot.status, 'captured')
  assert.notEqual(checkpoints[0].frames[1].shot.status, 'captured')
  assert.ok(!('png' in checkpoints[0].frames[1].shot))
})

test('two environments share the library suite but retain only their own reviewed image and resolved mapping', async t => {
  const { handle, restart, store, suite, dev, staging, catalog, review, run, pin } = await setup(t)
  const first = await pin(dev)
  const second = await pin(staging)
  assert.notEqual(first.id, second.id)
  assert.deepEqual(await review(dev, [second]), stale)
  assert.deepEqual(await review(staging, [first]), stale)
  const expected = [[dev, first, '1.2.3'], [staging, second, '2.0.1']]
  for (const [environment, choice, version] of expected) {
    const { cases, choices } = await catalog(environment)
    assert.deepEqual(choices, [])
    assert.deepEqual(cases.map(row => row.script.project.apps), [environment.apps, environment.apps])
    for (const { script, effectiveVersion, item } of cases) {
      assert.equal(effectiveVersion, scriptVersion(script))
      assert.notEqual(effectiveVersion, item.version)
    }
    assert.deepEqual(cases[0].candidates, [{ ...choice, note: 'Private note' }])
    assert.deepEqual(cases[1].candidates, [])
    const { environmentReview: receipt } = await review(environment, [choice])
    assert.deepEqual(receipt.apps, [{ device, platform, alias: 'check', bundle: environment.apps.check.android,
      version, androidUserId: 10 }])
    assert.deepEqual(receipt.selections, [{ ...choice, device }])
    const lastRun = run(receipt, cases[0], [1])
    delete lastRun.suite.acknowledge
    const { checkpoints, report } = await handle(lastRun)
    assert.ok(report.passed)
    assert.equal(checkpoints[0].frames[0].shot.status, 'captured')
    const { baseline } = await handle({ command: 'baseline-read', id: choice.id })
    assert.equal(checkpoints[0].identity, baseline.info.identity)
    assert.deepEqual(await handle(lastRun), stale)
  }
  const { saved, suites } = await handle({ command: 'suite-list' })
  assert.deepEqual(suites, [suite])
  assert.deepEqual(saved.map(row => row.script), [pause(1), pause(2)])
  assert.doesNotMatch(JSON.stringify([...store]), /android:fixture|Private note|androidUserId|1\.2\.3|2\.0\.1|token|png/)
  const { cases } = await catalog(dev)
  const { environmentReview } = await review(dev, [first])
  const pending = run(environmentReview, cases[0], [1])
  restart()
  assert.deepEqual(await handle(pending), stale)
  for (const [environment, choice] of expected) assert.deepEqual((await catalog(environment)).choices, [choice])
})

test('a subset review cannot overwrite image choices for an unselected script or platform', async t => {
  const { dev, suite, catalog, review, pin } = await setup(t)
  const choice = await pin(dev)
  assert.ok((await review(dev, [choice])).environmentReview)
  const [first, second] = suite.items.map(unbound)
  assert.deepEqual(await review(dev, [first, second], [second.item]), invalid)
  assert.deepEqual(await review(dev, [first, { ...first, platform: 'ios' }]), invalid)
  assert.deepEqual((await catalog(dev)).choices, [choice])
  assert.ok((await review(dev, [second], [second.item])).environmentReview)
  assert.deepEqual((await catalog(dev)).choices, [choice, second])
})

test('opening another environment invalidates a pending review even after switching back', async t => {
  const { dev, staging, catalog, review, run, handle, calls } = await setup(t)
  const { cases } = await catalog(dev)
  const { environmentReview } = await review(dev)
  const pending = run(environmentReview, cases[0])
  assert.ok(await catalog(staging))
  assert.deepEqual(await handle(pending), stale)
  assert.ok(await catalog(dev))
  assert.deepEqual(await handle(pending), stale)
  assert.ok(!calls.includes('sessions.start'))
})

test('closing a review revokes only its token, including unstarted scripts after the first result', async t => {
  const { dev, suite, catalog, review, run, handle, calls } = await setup(t)
  const { cases } = await catalog(dev)
  const cancel = token => handle({ command: 'environment-review-cancel', token })
  const { environmentReview: old } = await review(dev)
  assert.deepEqual(await cancel(old.token), {})
  assert.deepEqual(await handle(run(old, cases[0])), stale)
  assert.ok(!calls.includes('sessions.start'))
  const { environmentReview: current } = await review(dev, suite.items.map(unbound), suite.items)
  assert.deepEqual(await cancel(old.token), {})
  assert.deepEqual(await cancel(randomUUID()), {})
  assert.deepEqual(await cancel('malformed'), invalid)
  assert.ok((await handle(run(current, cases[0]))).report.passed)
  assert.deepEqual(await cancel(current.token), {})
  assert.deepEqual(await handle(run(current, cases[1])), stale)
  assert.equal(calls.filter(op => op === 'sessions.start').length, 1)
})

test('late service readiness cannot restore the previous environment review after a switch', async t => {
  const started = Promise.withResolvers()
  const ready = Promise.withResolvers()
  const { dev, staging, catalog, review, calls } = await setup(t, { ready: () => {
    started.resolve()
    return ready.promise
  } })
  const pending = review(dev)
  await started.promise
  assert.ok(await catalog(staging))
  ready.resolve(true)
  assert.deepEqual(await pending, stale)
  assert.deepEqual(calls, [])
  assert.deepEqual((await catalog(dev)).choices, [])
})

test('an unbound checkpoint needs explicit acknowledgement and never authorizes extra screenshots', async t => {
  const { calls, dev, catalog, review, run, handle, suite } = await setup(t)
  const { cases } = await catalog(dev)
  const choices = suite.items.map(unbound)
  for (const malformed of [[], [choices[0], choices[0]], [{ ...choices[0], index: 2 }], [{ ...choices[0], note: 'x' }]])
    assert.deepEqual(await review(dev, malformed), invalid)
  const preview = async () => (await review(dev, choices, suite.items)).environmentReview
  const receipt = await preview()
  assert.deepEqual(receipt.selections, choices.map(choice => ({ ...choice, device })))
  const silent = run(receipt, cases[0])
  delete silent.suite.acknowledge
  assert.deepEqual(await handle(silent), stale)
  assert.deepEqual(await handle(run(await preview(), cases[0], [1])), stale)
  assert.deepEqual(await handle(run(await preview(), cases[1])), stale)
  assert.ok(!calls.includes('sessions.start'))
  const fresh = await preview()
  for (const row of cases) {
    const request = run(fresh, row)
    const result = await handle(request)
    assert.ok(result.report.passed)
    assert.equal(result.checkpoints, undefined)
  }
  assert.deepEqual(await handle(run(fresh, cases[0])), stale)
  assert.deepEqual(await handle(run(fresh, cases[1])), stale)
  assert.equal(calls.filter(op => op === 'sessions.start').length, 2)
  assert.ok(!calls.includes('checkpoint'))
})

test('a newer review supersedes the previous grant and rejects tampered targets, scripts and image references', async t => {
  const { dev, staging, catalog, review, run, handle, pin, calls } = await setup(t)
  const choice = await pin(dev)
  calls.length = 0
  const [row] = (await catalog(dev)).cases
  const prepare = async () => run((await review(dev, [choice])).environmentReview, row, [1])
  const previous = await prepare()
  await review(staging)
  assert.deepEqual(await handle(previous), stale)
  for (const change of [{ id: randomUUID() }, { revision: 'a'.repeat(64) }, { revision: undefined }])
    assert.deepEqual(await review(dev, [{ ...choice, ...change }]), stale)
  for (const patch of [{ script: pause(1) }, { devices: ['android:other'] }, { variableTargets: ['changed'] },
    { checkpoints: undefined }]) assert.deepEqual(await handle({ ...await prepare(), ...patch }), stale)
  for (const patch of [{ id: randomUUID() }, { review: randomUUID() }, { item: { ...row.item, folder: 'other' } }]) {
    const request = await prepare()
    assert.deepEqual(await handle({ ...request, suite: { ...request.suite, ...patch } }), stale)
  }
  assert.ok(!calls.includes('sessions.start'))
})

test('unknown installation versions cannot authorize a run even if the package appears later', async t => {
  const { dev, installed, catalog, review, run, handle, calls } = await setup(t)
  const { cases } = await catalog(dev)
  delete installed['org.demo.dev']
  const { environmentReview } = await review(dev)
  assert.equal(environmentReview.apps[0].version, undefined)
  installed['org.demo.dev'] = '1.2.3'
  assert.deepEqual(await handle(run(environmentReview, cases[0])), stale)
  assert.deepEqual((await catalog(dev)).choices, [])
  assert.ok(!calls.includes('sessions.start'))
})

test('a failed installation recheck revokes all remaining scripts in the reviewed order', async t => {
  const { dev, suite, installed, catalog, review, run, handle, calls } = await setup(t)
  const { cases } = await catalog(dev)
  const { environmentReview } = await review(dev, suite.items.map(unbound), suite.items)
  installed['org.demo.dev'] = '1.2.4'
  assert.deepEqual(await handle(run(environmentReview, cases[0])), stale)
  installed['org.demo.dev'] = '1.2.3'
  assert.deepEqual(await handle(run(environmentReview, cases[1])), stale)
  assert.ok(!calls.includes('sessions.start'))
})

for (const change of ['library script', 'app mapping', 'installed version', 'attachment', 'baseline revision']) {
  test('invalidates a reviewed suite before leasing on a changed ' + change, async t => {
    const { dev, installed, inventory, catalog, review, run, pin, handle, calls } = await setup(t)
    const choice = await pin(dev)
    const { cases } = await catalog(dev)
    const { environmentReview } = await review(dev, [choice])
    const request = run(environmentReview, cases[0], [1])
    let updated
    calls.length = 0
    if (change === 'library script') {
      assert.ok((await handle({ command: 'save', name: 'Smoke', script: pause(9), replace: true })).saved)
    } else if (change === 'app mapping') {
      const environment = { ...dev, apps: apps('org.demo.test') }
      assert.ok((await handle({ command: 'environment-save', environment, previous: dev })).environments)
      updated = environment
    } else if (change === 'installed version') installed['org.demo.dev'] = '1.2.4'
    else if (change === 'attachment') inventory[0].androidAttachment++
    else {
      const { id, revision } = choice
      const { baseline } = await handle({ command: 'baseline-regions', id, revision, regions: [] })
      assert.notEqual(baseline.revision, revision)
      updated = dev
    }
    assert.deepEqual(await handle(request), stale)
    assert.deepEqual(await handle(request), stale)
    assert.ok(!calls.includes('sessions.start'))
    if (updated) assert.deepEqual((await catalog(updated)).choices, [unbound(choice.item)])
  })
}

test('editing another environment does not invalidate the selected mapping or installed version', async t => {
  const { dev, staging, installed, catalog, review, run, handle } = await setup(t)
  const { cases } = await catalog(dev)
  const { environmentReview } = await review(dev)
  installed['org.demo.test'] = '3.1.0'
  const environment = { ...staging, apps: apps('org.demo.updated') }
  assert.ok((await handle({ command: 'environment-save', environment, previous: staging })).environments)
  assert.ok((await handle(run(environmentReview, cases[0]))).report.passed)
})
