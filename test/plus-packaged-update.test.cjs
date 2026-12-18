const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const yaml = require('js-yaml')

test('current packaged update acceptance matches installer evidence and version ordering', async t => {
  const { installerFromRelease, expectedUpdate } = await import('../script/check-plus-packaged-update.mjs')
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-update-artifact-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const version = '1.0.5-dev.6'
  const installer = 'Scrcpy Plus-' + version + '-win-x64.exe'
  const sourceCommit = 'a'.repeat(40)
  const bytes = Buffer.from('synthetic installer')
  await fs.mkdir(path.join(root, version))
  await fs.writeFile(path.join(root, version, installer), bytes)
  await fs.writeFile(path.join(root, version, 'verification-win-x64.json'), JSON.stringify({
    installer, sourceCommit, sha256: createHash('sha256').update(bytes).digest('hex'), installationAndStartup: 'passed',
  }))
  const resolved = await installerFromRelease(root, 'win-x64', sourceCommit)
  assert.equal(resolved.version, version)
  assert.equal(resolved.installer, path.join(root, version, installer))
  await assert.rejects(installerFromRelease(root, 'win-x64', 'b'.repeat(40)), /source commit/)
  await fs.writeFile(resolved.installer, 'wrong installer')
  await assert.rejects(installerFromRelease(root, 'win-x64', sourceCommit), /hash/)

  assert.equal(expectedUpdate(version, '1.0.4'), false)
  assert.equal(expectedUpdate(version, version), false)
  assert.equal(expectedUpdate(version, '1.0.5-dev.10'), true)
  assert.throws(() => expectedUpdate(version, 'latest'), /version/)
})

test('current packaged update workflow uses CI artifacts and keeps the historical acceptance', async () => {
  const workflow = yaml.load(await fs.readFile('.github/workflows/plus-update-acceptance.yml', 'utf8'))
  assert.deepEqual(workflow.permissions, { actions: 'read', contents: 'read' })
  assert.deepEqual(Object.keys(workflow.on.workflow_dispatch.inputs), [
    'baseline_run', 'candidate_run', 'stable_version', 'beta_version', 'candidate_check_only',
  ])
  const { strategy, steps } = workflow.jobs.update
  assert.deepEqual(strategy.matrix.include.map(row => row.target), ['win-x64', 'mac-arm64'])
  const downloads = steps.filter(step => step.uses?.startsWith('actions/download-artifact@'))
  assert.deepEqual(downloads.map(step => step.with['run-id']), ['${{ inputs.baseline_run }}', '${{ inputs.candidate_run }}'])
  assert.match(steps.find(step => step.name === 'Validate Release Build inputs').run, /head_branch.*master/)
  const acceptance = steps.find(step => step.run?.includes('script/check-plus-packaged-update.mjs'))
  assert.equal(workflow.on.workflow_dispatch.inputs.candidate_check_only.default, false)
  assert.ok(acceptance['timeout-minutes'] > 0 && acceptance['timeout-minutes'] < workflow.jobs.update['timeout-minutes'])
  assert.equal(acceptance.env.CANDIDATE_CHECK_ONLY, '${{ inputs.candidate_check_only }}')
  assert.ok((await fs.readFile('.github/workflows/update-acceptance.yml', 'utf8')).includes('1.0.1'))
})

test('installed update probe switches Beta exactly once and verifies persisted values', async t => {
  const { setInstalledBeta } = await import('../script/check-plus-packaged-update.mjs')
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-update-beta-'))
  t.after(() => fs.rm(profile, { recursive: true, force: true }))
  await fs.mkdir(path.join(profile, 'data'))
  const config = path.join(profile, 'data/settings.json')
  await fs.writeFile(config, '{"betaUpdate":false}')
  let save = true
  let clicks = 0
  const item = {
    id: 'beta-update',
    checked: false,
    click() {
      clicks++
      this.checked = !this.checked
      if (save) require('node:fs').writeFileSync(config, JSON.stringify({ betaUpdate: this.checked }))
    },
  }
  globalThis.plusUpdateAcceptance = { menu: () => [item] }
  t.after(() => { delete globalThis.plusUpdateAcceptance })
  const application = { evaluate: async (callback, options) => callback({ BrowserWindow: { getFocusedWindow: () => null } }, options) }
  await setInstalledBeta(application, profile, true)
  await setInstalledBeta(application, profile, true)
  await setInstalledBeta(application, profile, false)
  assert.equal(clicks, 2)
  save = false
  await assert.rejects(setInstalledBeta(application, profile, true), /persist/i)
})

test('installed probe releases bundled HDC after clean exit only on disposable Windows runners', async () => {
  const { closeInstalledDesktop } = await import('../script/check-plus-packaged-update.mjs')
  const executable = path.resolve('Installed Apps', 'Scrcpy Plus.exe')
  const child = { exitCode: null }
  const calls = []
  const application = {
    process: () => child,
    async close() { await Promise.resolve(); child.exitCode = 0 },
  }
  const hosted = { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' }
  const run = (exe, args, options) => {
    assert.equal(child.exitCode, 0)
    calls.push({ exe, args, timeout: options.timeout })
  }
  for (const [platform, env] of [
    ['darwin', hosted], ['win32', {}], ['win32', { ...hosted, RUNNER_ENVIRONMENT: 'self-hosted' }],
    ['win32', { RUNNER_ENVIRONMENT: 'github-hosted' }],
  ]) {
    child.exitCode = null
    await closeInstalledDesktop(application, executable, { platform, env, run })
    assert.equal(child.exitCode, 0)
    assert.equal(calls.length, 0)
  }
  const runner = { platform: 'win32', env: hosted, run }
  child.exitCode = null
  await closeInstalledDesktop(application, executable, runner)
  assert.deepEqual(calls, [{
    exe: path.resolve('Installed Apps/resources/hdc/hdc.exe'), args: ['kill'], timeout: 15_000,
  }])
  await assert.rejects(closeInstalledDesktop(application, executable, {
    ...runner, run() { throw new Error('HDC still running') },
  }), /HDC still running/)
  application.close = async () => { child.exitCode = 1 }
  await assert.rejects(closeInstalledDesktop(application, executable, runner), /exit/)
  assert.equal(calls.length, 1)
})
