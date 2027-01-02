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
  assert.deepEqual(resolved.releaseSignature, { authenticodeStatus: 'not-recorded' })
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
  assert.deepEqual(downloads.map(step => step.with['run-id']), [
    '${{ inputs.baseline_run }}', '${{ inputs.candidate_run }}', '${{ inputs.candidate_run }}',
  ])
  assert.equal(downloads[2].if, "matrix.target == 'win-x64'")
  assert.equal(downloads[2].with.name, 'macos-release-arm64')
  assert.equal(downloads[2].with.path, 'release/plus-update-input/client')
  assert.match(steps.find(step => step.name === 'Validate Release Build inputs').run, /head_branch.*master/)
  const acceptance = steps.find(step => step.run?.includes('script/check-plus-packaged-update.mjs'))
  assert.ok(downloads.every(download => steps.indexOf(download) < steps.indexOf(acceptance)))
  assert.equal(workflow.on.workflow_dispatch.inputs.candidate_check_only.default, false)
  assert.ok(acceptance['timeout-minutes'] > 0 && acceptance['timeout-minutes'] < workflow.jobs.update['timeout-minutes'])
  assert.equal(acceptance.env.CANDIDATE_CHECK_ONLY, '${{ inputs.candidate_check_only }}')
  assert.equal(acceptance.env.CANDIDATE_RUN, '${{ inputs.candidate_run }}')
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

test('installed probe releases bundled HDC after clean exit only on disposable runners', async () => {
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
    ['darwin', {}], ['darwin', { ...hosted, RUNNER_ENVIRONMENT: 'self-hosted' }],
    ['win32', {}], ['win32', { ...hosted, RUNNER_ENVIRONMENT: 'self-hosted' }],
    ['win32', { RUNNER_ENVIRONMENT: 'github-hosted' }],
  ]) {
    child.exitCode = null
    await closeInstalledDesktop(application, executable, { platform, env, run })
    assert.equal(child.exitCode, 0)
    assert.equal(calls.length, 0)
  }
  const runner = { platform: 'win32', env: hosted, run }
  const mac = path.resolve('Installed Apps/Scrcpy Plus.app/Contents')
  await closeInstalledDesktop(application, path.join(mac, 'MacOS/Scrcpy Plus'), { ...runner, platform: 'darwin' })
  assert.deepEqual(calls.splice(0), [{ exe: path.join(mac, 'Resources/hdc/hdc'), args: ['kill'], timeout: 15_000 }])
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

test('upgrade reports include only the release signature status, including historical receipts', async () => {
  const { releaseSignature } = await import('../script/check-plus-packaged-update.mjs')
  const windows = receipt => releaseSignature(receipt, 'win-x64')
  assert.deepEqual(windows({ authenticodeStatus: 'NotSigned' }), { authenticodeStatus: 'NotSigned' })
  assert.deepEqual(releaseSignature({ developerIdSignature: 'passed', teamId: 'fixture' }, 'mac-arm64'),
    { developerIdSignature: 'passed' })
  for (const signing of ['required', 'unsigned']) {
    const entry = { authenticodeStatus: signing === 'required' ? 'Valid' : 'NotSigned', timestamped: signing === 'required' }
    const receipt = { signing, ...entry, application: entry, uninstaller: entry, signer: 'fixture' }
    assert.deepEqual(windows(receipt), { signing, ...entry })
    assert.throws(() => windows({ ...receipt, application: {} }), /signing status/)
    assert.throws(() => windows({ ...receipt, timestamped: !entry.timestamped }), /timestamp status/)
  }
  assert.throws(() => windows({ authenticodeStatus: 'HashMismatch' }), /Authenticode/)
})

test('upgraded and restarted profiles require both the saved preferences and the live store values', async t => {
  const { seedProfile, checkProfile } = await import('../script/check-plus-packaged-update.mjs')
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-profile-'))
  t.after(() => fs.rm(profile, { recursive: true, force: true }))
  const file = name => path.join(profile, 'data', name + '.json')
  const save = (name, value) => fs.writeFile(file(name), JSON.stringify(value))
  await seedProfile(profile)
  await assert.rejects(seedProfile(profile), { code: 'EEXIST' })
  const live = {
    language: 'en-US', theme: 'dark', betaUpdate: true,
    deviceProfiles: [{ id: 'android/android:fixture', alias: 'Fixture', favorite: true }],
  }
  const page = { waitForFunction: async () => {}, evaluate: async () => live }
  await checkProfile(profile, false)
  await assert.rejects(checkProfile(profile, true), /betaUpdate/)
  const settings = { language: live.language, theme: live.theme, betaUpdate: true }
  await save('settings', settings)
  assert.equal((await checkProfile(profile, true, page)).syntheticDeviceProfiles, 1)
  await assert.rejects(checkProfile(profile, true, { ...page, evaluate: async () => ({ ...live, theme: 'light' }) }),
    /reload/)
  for (const [name, values] of [
    ['settings', [{ ...settings, language: 'system' }, { ...settings, theme: 'light' }]],
    ['main', [{ deviceProfiles: [] }]],
    ['screencast', [{ scale: 1, alwaysOnTop: true }, { scale: 0.5, alwaysOnTop: false }]],
  ]) {
    const original = await fs.readFile(file(name))
    for (const wrong of values) {
      await save(name, wrong)
      await assert.rejects(checkProfile(profile, true, page), /Changed/)
    }
    await fs.writeFile(file(name), original)
  }
})

test('installation cleanup rejects incomplete exits and requires the NSIS uninstaller to actually remove files', async t => {
  const { cleanInstallation } = await import('../script/check-plus-packaged-update.mjs')
  const temp = await fs.realpath(os.tmpdir())
  const root = await fs.mkdtemp(path.join(temp, 'plus-update-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const location = path.join(root, 'Installed Apps')
  await fs.mkdir(location)
  const uninstaller = path.join(location, 'Uninstall Scrcpy Plus.exe')
  const executable = path.join(location, 'Scrcpy Plus.exe')
  for (const file of [executable, uninstaller]) await fs.writeFile(file, 'fixture')
  const env = { RUNNER_TEMP: temp, GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' }
  const report = { installation: 'installed', cleanup: {}, restart: { closed: false } }
  const calls = []
  const options = { platform: 'win32', env, run: (...args) => calls.push(args) }
  await assert.rejects(cleanInstallation(root, report, { ...options, env: {} }), /GitHub-hosted/)
  await assert.rejects(cleanInstallation(root, report, options), /Unconfirmed desktop/)
  report.restart.closed = true
  await assert.rejects(cleanInstallation(root, { ...report, installation: 'in-progress' }, options), /did not finish/)
  assert.equal(calls.length, 0)
  await assert.rejects(cleanInstallation(root, report, options), /Removal left/)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][2].env.PLUS_UNINSTALLER, uninstaller)
  assert.match(calls[0][1].at(-1), /\/S \/currentuser.*-Wait/)
  assert.equal(report.cleanup.uninstall, 'failed')
  await fs.access(executable)
  const leftover = path.join(location, 'resources', 'hdc', 'hdc.exe')
  await fs.mkdir(path.dirname(leftover), { recursive: true })
  await fs.writeFile(leftover, 'fixture')
  await assert.rejects(cleanInstallation(root, report, { ...options, run() {
    require('node:fs').unlinkSync(executable)
    require('node:fs').unlinkSync(uninstaller)
  } }), /Removal left Installed Apps/)
  assert.equal(report.cleanup.uninstall, 'failed')
  assert.notEqual(report.cleanup.scratchRemoved, true)
  await fs.access(leftover)
  await fs.writeFile(uninstaller, 'fixture')
  await cleanInstallation(root, report, { ...options, run() {
    require('node:fs').rmSync(location, { recursive: true })
  } })
  assert.deepEqual(report.cleanup, { uninstall: 'NSIS currentuser', scratchRemoved: true })
  await assert.rejects(fs.lstat(root), { code: 'ENOENT' })
})

test('DMG cleanup removes only the temporary bundle and rejects other roots', async t => {
  const { cleanInstallation } = await import('../script/check-plus-packaged-update.mjs')
  const temp = await fs.realpath(os.tmpdir())
  const root = await fs.mkdtemp(path.join(temp, 'plus-update-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const location = path.join(root, 'Installed Apps')
  await fs.mkdir(path.join(location, 'Scrcpy Plus.app'), { recursive: true })
  const report = { installation: 'installed', cleanup: {}, candidate: { closed: true } }
  const env = { RUNNER_TEMP: temp, GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' }
  const options = { platform: 'darwin', env, run: () => assert.fail('Unexpected command') }
  await assert.rejects(cleanInstallation(location, report, options), /Unexpected temporary root/)
  await cleanInstallation(root, report, options)
  assert.deepEqual(report.cleanup, { uninstall: 'DMG copy removed', scratchRemoved: true })
  await assert.rejects(fs.lstat(root), { code: 'ENOENT' })
})
