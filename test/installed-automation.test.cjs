// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs/promises')
const os = require('node:os')
const { createHash } = require('node:crypto')
const { execFileSync } = require('node:child_process')

const runtime = {
  executable: path.resolve('Installed App', 'Scrcpy Plus.exe'),
  appPath: path.resolve('Installed App', 'resources', 'app.asar'),
  version: '1.2.3', pid: 789,
}
const profile = path.resolve('Temporary Profile')
const example = JSON.stringify({ version: 1, steps: [{ action: 'assert_text', text: 'SPProof' }] })

test('both upgrade targets use the CLI and MCP shipped in the same release artifact', async t => {
  const { checkReleaseClient } = await import('../script/lib/installed-automation.mjs')
  const { verifyMacReleaseFiles } = await import('../script/lib/macos-release.mjs')
  const { buildBlockMap } = await import('app-builder-lib/out/targets/blockmap/blockmap.js')
  const { create } = await import('tar')
  const load = require('./helpers/load-automation.cjs')
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'upgrade-client-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const profile = path.join(root, 'profile')
  const { version } = require('../package.json')
  const directory = path.join(root, 'artifacts', version)
  await fs.mkdir(directory, { recursive: true })
  const client = path.join(root, 'build')
  execFileSync(process.execPath, ['script/build-cli.mjs', '--out', client])
  const file = path.join(directory, 'scrcpy-plus-cli-' + version + '.tgz')
  const pack = () => create({ cwd: client, file, gzip: true, prefix: 'package' }, ['index.cjs', 'mcp.cjs', 'package.json', 'LICENSE'])
  await pack()
  const sourceCommit = 'a'.repeat(40)
  const cliSha256 = createHash('sha256').update(await fs.readFile(file)).digest('hex')
  // Use the release job's receipt fields with small synthetic desktop files.
  const files = []
  for (const extension of ['zip', 'dmg']) {
    const url = 'Fixture.' + extension
    const item = path.join(directory, url)
    await fs.writeFile(item, 'fixture ' + extension)
    const { sha512, size } = await buildBlockMap(item, 'gzip', item + '.blockmap')
    files.push({ url, sha512, size })
  }
  await fs.writeFile(path.join(directory, 'latest-mac.yml'), JSON.stringify({
    version, files, path: files[0].url, sha512: files[0].sha512,
  }))
  await fs.writeFile(path.join(directory, 'verification-notary-mac-arm64.json'), '{"status":"Accepted"}')
  const env = { GITHUB_REPOSITORY: 'fixture/project', CANDIDATE_RUN: '123' }
  const report = {
    version, architecture: 'arm64', sourceCommit, installationAndStartup: 'passed',
    runUrl: 'https://github.com/fixture/project/actions/runs/123',
    ...await verifyMacReleaseFiles(path.join(directory, 'Fixture.dmg'), version),
  }
  const write = patch => fs.writeFile(path.join(directory, 'verification-mac-arm64.json'), JSON.stringify({ ...report, ...patch }))
  const instanceId = 'upgrade-package'
  const service = load('src/main/automation/service.ts').createAutomationService({
    instanceId, version, discover: () => assert.fail('Unexpected device discovery'),
  })
  const server = await load('src/main/automation/server.ts').startAutomationServer({
    profilePath: profile, instanceId, dispatch: service.dispatch,
  })
  t.after(() => server.close())
  const check = (pid = process.pid) => checkReleaseClient({ version, pid }, profile, path.dirname(directory), sourceCommit, env)
  await write({})
  assert.deepEqual(await check(), { clientVersion: version, cliSha256, clientRunUrl: report.runUrl, cliAndMcpStatusMatch: true })
  await assert.rejects(check(process.pid + 1), /different desktop/)
  for (const change of [{ version: '1.2.3-dev.6' }, { sourceCommit: 'b'.repeat(40) }, { runUrl: report.runUrl + '4' },
    { runUrl: report.runUrl.replace('fixture/project', 'other/project') },
    { installationAndStartup: 'failed' }, { cliSha256: undefined }, { cliSha256: 'f'.repeat(64) }]) {
    await write(change)
    await assert.rejects(check())
  }
  await write({})
  await fs.appendFile(file, 'replaced')
  await assert.rejects(check(), /SHA-256/)
  await fs.writeFile(path.join(client, 'package.json'), JSON.stringify({ name: 'scrcpy-plus-cli', version: '0.0.1' }))
  await pack()
  await write({ cliSha256: createHash('sha256').update(await fs.readFile(file)).digest('hex') })
  await assert.rejects(check(), /package version mismatch/)
  assert.deepEqual((await fs.readdir(root)).sort(), ['artifacts', 'build', 'profile'])
})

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
