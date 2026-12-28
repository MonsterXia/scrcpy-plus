// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

const runtime = {
  executable: path.resolve('Installed App', 'Scrcpy Plus.exe'),
  appPath: path.resolve('Installed App', 'resources', 'app.asar'),
  version: '1.2.3', pid: 789,
}
const profile = path.resolve('Temporary Profile')
const example = JSON.stringify({ version: 1, steps: [{ action: 'assert_text', text: 'SPProof' }] })

test('installed CLI validates the actual example with its own runtime and isolated profile', async () => {
  const { validateInstalledExample } = await import('../script/lib/installed-automation.mjs')
  const env = { Path: 'filtered', Scrcpy_Plus_Profile: 'unrelated' }
  const result = { ok: true, data: { version: 1, steps: 1, variables: [] } }
  validateInstalledExample(runtime, profile, example, env, (bin, args, options) => {
    assert.equal(bin, runtime.executable)
    assert.deepEqual(args, [path.join(runtime.appPath, 'cli', 'index.cjs'), 'workflow', 'validate', '--file', '-', '--profile', profile, '--json'])
    assert.equal(options.input, example)
    assert.deepEqual(options.env, { Path: env.Path, SCRCPY_PLUS_PROFILE: profile, ELECTRON_RUN_AS_NODE: '1' })
    assert.equal(options.cwd, path.dirname(runtime.executable))
    return JSON.stringify(result)
  })
  assert.equal(env.ELECTRON_RUN_AS_NODE, undefined)
  for (const invalid of [{ ok: false }, { ...result, data: { ...result.data, steps: 2 } }]) {
    assert.throws(() => validateInstalledExample(runtime, profile, example, env, () => JSON.stringify(invalid)))
  }
  let called = false
  assert.throws(() => validateInstalledExample(runtime, profile, '{}', env, () => { called = true }))
  assert.equal(called, false)
})

test('standalone npm clients must reach this installed process with matching versions and a digest', async () => {
  const { checkStandaloneClient } = await import('../script/lib/installed-automation.mjs')
  const report = { status: 'passed', desktopPid: runtime.pid, desktopVersion: runtime.version,
    clientVersion: runtime.version, cliAndMcpStatusMatch: true, sha256: 'b'.repeat(64) }
  for (const platform of ['win32', 'darwin']) {
    const checked = checkStandaloneClient(runtime, profile, (bin, args, options) => {
      if (platform === 'win32') {
        assert.equal(bin, 'pwsh')
        assert.equal(options.env.CHECK_PROFILE, profile)
        assert.match(args.at(-1), /--desktop-profile \$env:CHECK_PROFILE/)
      } else {
        assert.equal(bin, 'npm')
        assert.deepEqual(args.slice(-2), ['--desktop-profile', profile])
      }
      return JSON.stringify(report)
    }, platform)
    assert.deepEqual(checked, { clientVersion: runtime.version, cliSha256: report.sha256, cliAndMcpStatusMatch: true })
    for (const mismatch of [{ status: 'failed' }, { desktopPid: 77 }, { desktopVersion: '1.0.0' },
      { clientVersion: '1.0.0' }, { cliAndMcpStatusMatch: false }, { sha256: 'bad' }]) {
      assert.throws(() => checkStandaloneClient(runtime, profile, () => JSON.stringify({ ...report, ...mismatch }), platform))
    }
  }
})
