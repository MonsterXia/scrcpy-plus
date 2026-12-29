// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { desktopProbeOptions } = require('../script/lib/desktop-probe-profile.cjs')

test('a probe pins the Electron switch and the actual startup store to its own profile', t => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'plus-probe-profile-'))
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }))
  const external = path.join(temporary, 'external')
  const profile = path.join(temporary, '临时 profile')
  const env = Object.freeze({
    ...process.env, SCRCPY_PLUS_PROFILE: external, Scrcpy_Plus_Profile: 'relative-profile',
  })
  const args = Object.freeze(['dist', '--enable-logging'])
  const options = desktopProbeOptions(profile, { args, env, chromiumSandbox: true })
  assert.equal(options.chromiumSandbox, true)
  assert.deepEqual(options.args, [...args, '--user-data-dir=' + profile])
  assert.deepEqual(Object.keys(options.env).filter(k => k.toUpperCase() === 'SCRCPY_PLUS_PROFILE'), ['SCRCPY_PLUS_PROFILE'])
  const startup = spawnSync(process.execPath, ['-e', `
    const app = { setName() {}, setPath(name, value) {
      if (name === 'userData') process.stdout.write(value)
    } }
    require('./test/helpers/load-automation.cjs')('src/main/automation/profile.ts', { electron: { app } })
  `], { env: options.env, encoding: 'utf8', windowsHide: true })
  assert.equal(startup.status, 0, startup.stderr)
  assert.equal(startup.stdout, profile)
  assert.ok(fs.statSync(profile).isDirectory())
  assert.equal(fs.existsSync(external), false)
  assert.equal(env.SCRCPY_PLUS_PROFILE, external)
})

test('the IME probe passes the same physical profile through a temporary directory alias', t => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ime-profile-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const directory = path.join(root, 'directory'), alias = path.join(root, 'alias')
  fs.mkdirSync(directory)
  fs.symlinkSync(directory, alias, process.platform === 'win32' ? 'junction' : 'dir')
  // Inspect the real launcher without starting a GUI in the unit suite.
  const result = spawnSync(process.execPath, ['-e', `
    require.cache[require.resolve('electron')] = { exports: 'electron-stub' }
    require('node:child_process').execFileSync = (_, args, { env }) => {
      process.stdout.write(JSON.stringify([args.at(-1), env.SCRCPY_PLUS_PROFILE]))
    }
    require('./script/check-native-ime.cjs')
  `], { env: { ...process.env, TMPDIR: alias, TMP: alias, TEMP: alias }, encoding: 'utf8', windowsHide: true })
  assert.equal(result.status, 0, result.stderr)
  const [option, profile] = JSON.parse(result.stdout)
  assert.equal(path.dirname(profile), directory)
  assert.equal(option, '--user-data-dir=' + profile)
  assert.deepEqual(fs.readdirSync(directory), [])
})

test('offline, HDC and installed application options survive profile isolation', () => {
  const env = {
    PATH: 'filtered', HTTPS_PROXY: 'http://127.0.0.1:9', no_proxy: 'localhost',
    OHOS_HDC_SERVER_PORT: '27182', SCRCPY_PLUS_PROFILE: 'inherited',
  }
  const args = ['--proxy-server=http://127.0.0.1:9', '--force-device-scale-factor=1.25']
  const profile = path.resolve('isolated')
  const options = desktopProbeOptions(profile, { args, env, timeout: 30000, executablePath: 'app' })
  assert.deepEqual(options, {
    args: [...args, '--user-data-dir=' + profile], env: { ...env, SCRCPY_PLUS_PROFILE: profile },
    timeout: 30000, executablePath: 'app',
  })
  const inherited = desktopProbeOptions(profile, {})
  assert.equal(inherited.env.SCRCPY_PLUS_PROFILE, profile)
  assert.notEqual(inherited.env, process.env)
  assert.deepEqual(inherited.args, ['--user-data-dir=' + profile])
})

test('a relative or competing profile cannot reach the application', () => {
  assert.throws(() => desktopProbeOptions('relative', {}), /absolute/)
  for (const args of [['--user-data-dir=other'], ['--USER-DATA-DIR', 'other']]) {
    assert.throws(() => desktopProbeOptions(path.resolve('profile'), { args }), /only once/)
  }
})
