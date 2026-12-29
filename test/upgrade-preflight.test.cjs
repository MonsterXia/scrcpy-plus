// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const yaml = require('js-yaml')

const env = {
  GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted', GITHUB_WORKFLOW: 'CI',
  GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_JOB: 'windows-package',
  GITHUB_SHA: 'a'.repeat(40), WINDOWS_SIGNING: 'unsigned', CSC_IDENTITY_AUTO_DISCOVERY: 'false',
  EXPECTED_CHANNELS: '1.0.5 1.0.6-dev.1',
}

test('1.0.5 upgrade stays in manual packaging CI, after the same installer passed its fresh smoke test', async () => {
  const workflow = yaml.load(await fs.readFile('.github/workflows/ci.yml', 'utf8'))
  assert.equal(workflow.on.workflow_dispatch.inputs.verify_105_upgrade.default, '')
  assert.deepEqual(workflow.permissions, { contents: 'read' })
  assert.match(workflow.jobs['ios-wda'].if, /inputs\.verify_105_upgrade != ''/)
  for (const name of ['windows-package', 'macos-package']) {
    const { steps, environment } = workflow.jobs[name]
    assert.equal(environment, undefined)
    const prepare = steps.findIndex(step => step.run?.includes('--prepare-preflight'))
    const build = steps.findIndex(step => step.run === 'npm run build')
    const smoke = steps.findIndex(step => step.id === 'install')
    const upgrade = steps.findIndex(step => step.run?.includes('--ci-preflight'))
    assert.ok(prepare >= 0 && prepare < build && build < smoke && smoke < upgrade)
    assert.match(steps[smoke].run, /check-(windows|macos)-install/)
    assert.equal(steps[smoke].env.UPGRADE_PREFLIGHT, '${{ ' + steps[upgrade].if + ' }}')
    assert.equal(steps[prepare].env.DEV5_UPGRADE, '${{ inputs.verify_dev5_upgrade }}')
    for (const step of [steps[prepare], steps[upgrade]]) {
      assert.equal(step.if, "github.event_name == 'workflow_dispatch' && inputs.verify_105_upgrade != ''")
      assert.equal(step.env.EXPECTED_CHANNELS, '${{ inputs.verify_105_upgrade }}')
      assert.ok(!step.run.includes('${{'))
    }
    assert.equal(steps[upgrade].env.INSTALLER_SHA256, '${{ steps.install.outputs.installer_sha256 }}')
    assert.equal(steps[upgrade].env.CLIENT_SHA256, '${{ steps.install.outputs.client_sha256 }}')
  }
})

test('preflight requires an isolated non-release job and explicit channel expectations', async () => {
  const { preflightOptions } = await import('../script/lib/upgrade-preflight.mjs')
  const options = preflightOptions(env, 'win-x64')
  assert.deepEqual(options, { stable: '1.0.5', beta: '1.0.6-dev.1' })
  assert.deepEqual(preflightOptions({ ...env, GITHUB_JOB: 'macos-package' }, 'mac-arm64'), options)
  for (const change of [
    { GITHUB_ACTIONS: 'false' }, { RUNNER_ENVIRONMENT: 'self-hosted' }, { GITHUB_EVENT_NAME: 'pull_request' },
    { GITHUB_WORKFLOW: 'Release Build' }, { WINDOWS_SIGNING: 'required' }, { GITHUB_JOB: 'macos-package' },
    { DEV5_UPGRADE: 'true' },
    { GITHUB_SHA: 'invalid' }, { CSC_IDENTITY_AUTO_DISCOVERY: 'true' }, { EXPECTED_CHANNELS: '' },
    { EXPECTED_CHANNELS: '1.0.5 1.0.4' }, { EXPECTED_CHANNELS: '1.0.5-beta.1 1.0.5' },
    { EXPECTED_CHANNELS: '1.0.5 1.0.5 extra' }, { EXPECTED_CHANNELS: '1.0.5 1.0.5\nextra' },
  ]) assert.throws(() => preflightOptions({ ...env, ...change }, 'win-x64'))
  assert.throws(() => preflightOptions(env, 'linux-x64'))
})

test('the disposable checkout stages only the application and lock versions and preserves newer candidates', async t => {
  const { preparePreflight } = await import('../script/lib/upgrade-preflight.mjs')
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-ci-version-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const file = name => path.join(root, name + '.json')
  const manifest = { name: 'scrcpy-plus', version: '1.0.5', dependencies: { a: '1.2.3' } }
  const lock = { version: '1.0.5', packages: { '': { ...manifest }, 'node_modules/a': { version: '1.2.3' } } }
  const write = async () => {
    await fs.writeFile(file('package'), JSON.stringify(manifest))
    await fs.writeFile(file('package-lock'), JSON.stringify(lock))
  }
  const read = async name => JSON.parse(await fs.readFile(file(name), 'utf8'))
  await write()
  const version = await preparePreflight(root)
  assert.equal(version, '1.0.6-preflight.0')
  assert.deepEqual(await read('package'), { ...manifest, version })
  assert.deepEqual(await read('package-lock'), {
    ...lock, version, packages: { ...lock.packages, '': { ...manifest, version } },
  })
  manifest.version = '1.1.0'
  await write()
  await assert.rejects(preparePreflight(root), /lock/)
  lock.version = lock.packages[''].version = '1.1.0'
  await write()
  assert.equal(await preparePreflight(root), '1.1.0')
  assert.deepEqual(await read('package'), manifest)
  manifest.version = lock.version = lock.packages[''].version = '1.0.4'
  await write()
  await assert.rejects(preparePreflight(root), /1.0.5/)
})

test('preflight binds the current installer to the completed fresh install and pins the public baseline', async t => {
  const { baseline105, preflightCandidate } = await import('../script/lib/upgrade-preflight.mjs')
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-ci-candidate-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const version = '1.0.6-preflight.0'
  const bytes = Buffer.from('local smoke fixture')
  const hash = createHash('sha256').update(bytes).digest('hex')
  const receipt = { ...env, INSTALLER_SHA256: hash, CLIENT_SHA256: 'f'.repeat(64) }
  const published = await fs.readFile('docs/maintenance/release-1.0.5.md', 'utf8')
  await fs.mkdir(path.join(root, version))
  for (const [target, suffix] of [['win-x64', 'exe'], ['mac-arm64', 'dmg']]) {
    const baseline = baseline105(target)
    const row = published.split('\n').find(line => line.includes('/v1.0.5/' + baseline.file + ')'))
    assert.ok(row?.includes(baseline.sha256))
    assert.ok(published.includes(baseline.sourceCommit))
    const file = path.join(root, version, 'Scrcpy Plus-' + version + '-' + target + '.' + suffix)
    await fs.writeFile(file, bytes)
    const candidate = await preflightCandidate(root, target, version, receipt)
    assert.equal(candidate.installer, file)
    assert.equal(candidate.sha256, hash)
    assert.equal(candidate.sourceCommit, env.GITHUB_SHA)
    await assert.rejects(preflightCandidate(root, target, version, { ...receipt, CLIENT_SHA256: '' }))
    await fs.appendFile(file, 'changed')
    await assert.rejects(preflightCandidate(root, target, version, receipt), /SHA-256/)
    await assert.rejects(preflightCandidate(root, target, '1.0.5', receipt), /newer/)
  }
})

test('failed preflight logs preserve partial progress and cleanup without network details or private paths', async () => {
  const { preflightSummary } = await import('../script/lib/upgrade-preflight.mjs')
  const report = {
    target: 'win-x64', stable: '1.0.5', beta: '1.0.5', passed: false, failure: 'verification',
    baseline: {
      closed: true, runtime: { version: '1.0.5', installedPathsVerified: true, executable: 'private-path' },
      scenarios: [{ name: 'stable', requested: ['private-network-location'], completed: [] }],
    },
    candidate: { closed: false, scenarios: [] },
    cleanup: { uninstall: 'not-attempted', scratchRemoved: false },
    error: 'sensitive exception text', profile: 'private directory',
  }
  const summary = preflightSummary(report)
  assert.equal(summary.passed, false)
  assert.equal(summary.failure, 'verification')
  assert.deepEqual(summary.cleanup, report.cleanup)
  assert.equal(summary.stages[0].version, '1.0.5')
  assert.equal(summary.stages[0].installedPathsVerified, true)
  assert.deepEqual(summary.stages.map(({ stage, checks, closed }) => [stage, checks, closed]),
    [['baseline', ['stable'], true], ['candidate', [], false]])
  assert.doesNotMatch(JSON.stringify(summary), /private|sensitive/)
  assert.deepEqual(preflightSummary({ passed: false }).stages, [])
})

test('only a trusted click on the chosen update button may race the window closing', async () => {
  const { clickClosingButton } = await import('../script/check-plus-packaged-update.mjs')
  const closed = new Error('locator.click: Target page, context or browser has been closed\nCall log:')
  async function run({ clicks = [true], failure, crash, missingClose, wrongButton } = {}) {
    let listener, onCrash, record
    const button = {
      evaluate: (fn, token) => require('node:vm').runInNewContext('(' + fn + ')', {
        console: { debug: value => record({ text: () => value }) },
        window: {
          addEventListener(type, handler, options) {
            assert.equal(type, 'click')
            assert.equal(options.capture, true)
            listener = handler
          },
        },
      })(button, token),
      async click() {
        record({ text: () => 'unrelated log' })
        for (const isTrusted of clicks) listener({ isTrusted, composedPath: () => wrongButton ? [{}] : [{}, button] })
        if (crash) onCrash()
        if (failure) throw failure
      },
    }
    await clickClosingButton({
      on(name, fn) { assert.equal(name, 'console'); record = fn },
      once(name, fn) { assert.equal(name, 'crash'); onCrash = fn },
      getByRole(role, options) {
        assert.equal(role, 'button')
        assert.deepEqual(options, { name: 'OK', exact: true })
        return button
      },
      async waitForEvent(event, options) {
        assert.equal(event, 'close')
        assert.equal(options.timeout, 10_000)
        if (missingClose) throw new Error('Close timeout')
      },
    }, 'OK')
  }
  await run()
  await run({ failure: closed })
  for (const clicks of [[], [false], [true, true]]) {
    await assert.rejects(run({ clicks, failure: closed }), /trusted click/)
  }
  await assert.rejects(run({ wrongButton: true, failure: closed }), /trusted click/)
  await assert.rejects(run({ clicks: [] }), /trusted click/)
  await assert.rejects(run({ crash: true, failure: closed }), /crashed/)
  await assert.rejects(run({ missingClose: true, failure: closed }), /Close timeout/)
  await assert.rejects(run({ failure: new Error('locator.click: Timeout') }), /locator.click: Timeout/)
})
