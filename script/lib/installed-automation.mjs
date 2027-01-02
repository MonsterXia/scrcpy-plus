// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstat, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { list } from 'tar'
import { checkServiceStatus } from './automation-package-check.mjs'
import { cliArchivePath, sha256 } from './cli-archive.mjs'
import { desktopProbeOptions } from './desktop-probe-profile.cjs'

export function validateInstalledExample(runtime, profile, example, env, run = execFileSync) {
  assert.deepEqual(JSON.parse(example), { version: 1, steps: [{ action: 'assert_text', text: 'SPProof' }] })
  const cli = path.join(runtime.appPath, 'cli', 'index.cjs')
  const result = JSON.parse(run(runtime.executable,
    [cli, 'workflow', 'validate', '--file', '-', '--profile', profile, '--json'], {
      input: example, encoding: 'utf8', timeout: 20_000, windowsHide: true,
      cwd: path.dirname(runtime.executable),
      env: { ...desktopProbeOptions(profile, { env }).env, ELECTRON_RUN_AS_NODE: '1' },
    }))
  assert.equal(result.ok, true, 'Installed workflow validation failed')
  assert.deepEqual(result.data, { version: 1, steps: 1, variables: [] })
}

// Use the existing offline npm pack/install check while the installed desktop is
// running. Only this independent client uses the runner's Node and npm.
export function checkStandaloneClient(runtime, profile, run = execFileSync, platform = process.platform) {
  const options = { encoding: 'utf8', timeout: 60_000, windowsHide: true }
  const output = platform === 'win32'
    ? run('pwsh', ['-NoProfile', '-NonInteractive', '-Command',
      'npm run --silent check:automation-package -- --desktop-profile $env:CHECK_PROFILE; exit $LASTEXITCODE'],
      { ...options, env: { ...process.env, CHECK_PROFILE: profile } })
    : run('npm', ['run', '--silent', 'check:automation-package', '--', '--desktop-profile', profile], options)
  const report = JSON.parse(output.trim().split(/\r?\n/).at(-1))
  assert.equal(report.status, 'passed')
  assert.equal(report.clientVersion, runtime.version, 'Independent package version mismatch')
  assert.equal(report.desktopVersion, runtime.version, 'Desktop service version mismatch')
  assert.equal(report.desktopPid, runtime.pid, 'Independent clients reached a different desktop')
  assert.equal(report.cliAndMcpStatusMatch, true)
  assert.match(report.sha256, /^[a-f0-9]{64}$/)
  return { clientVersion: report.clientVersion, cliSha256: report.sha256, cliAndMcpStatusMatch: true }
}

// The release workspace may be newer than the installed app. Exercise the
// actual universal archive from the candidate run without rebuilding it.
export async function checkReleaseClient(runtime, profile, directory, sourceCommit, env) {
  const { version } = runtime
  const name = path.basename(cliArchivePath(version))
  const root = path.join(directory, version)
  const report = JSON.parse(await readFile(path.join(root, 'verification-mac-arm64.json'), 'utf8'))
  assert.match(env.CANDIDATE_RUN ?? '', /^[1-9][0-9]{0,19}$/)
  assert.ok(env.GITHUB_REPOSITORY, 'Missing candidate repository')
  assert.equal(report.runUrl, `https://github.com/${env.GITHUB_REPOSITORY}/actions/runs/${env.CANDIDATE_RUN}`)
  assert.equal(report.sourceCommit, sourceCommit)
  assert.equal(report.version, version)
  assert.equal(report.architecture, 'arm64')
  assert.equal(report.installationAndStartup, 'passed')
  const archive = path.join(root, name)
  assert.ok((await lstat(archive)).isFile(), 'Expected a regular CLI archive')
  const bytes = await readFile(archive)
  assert.equal(sha256(bytes), report.cliSha256, 'Candidate CLI SHA-256 mismatch or missing receipt')

  // Only materialize the two self-contained bins and their manifest. No
  // dependency installation or lifecycle scripts are needed for service status.
  const client = await mkdtemp(path.join(path.dirname(profile), 'client-'))
  try {
    const required = ['index.cjs', 'mcp.cjs', 'package.json']
    await list({ input: [bytes], strict: true, async onEntry(entry) {
      const file = required.find(file => entry.path === 'package/' + file)
      if (!file) return
      assert.equal(entry.type, 'File')
      await writeFile(path.join(client, file), await entry.bytes(), { flag: 'wx' })
    } })
    const pkg = JSON.parse(await readFile(path.join(client, 'package.json'), 'utf8'))
    assert.equal(pkg.name, 'scrcpy-plus-cli')
    assert.equal(pkg.version, version, 'Independent package version mismatch')
    assert.deepEqual(pkg.bin, { 'scrcpy-plus': 'index.cjs', 'scrcpy-plus-mcp': 'mcp.cjs' })
    const status = await checkServiceStatus(client, profile)
    assert.equal(status.version, version, 'Desktop service version mismatch')
    assert.equal(status.pid, runtime.pid, 'Independent clients reached a different desktop')
    return { clientVersion: pkg.version, cliSha256: report.cliSha256, clientRunUrl: report.runUrl, cliAndMcpStatusMatch: true }
  } finally {
    await rm(client, { recursive: true, force: true, maxRetries: 5 })
  }
}

export async function checkInstalledAutomation(page, runtime, profile, env) {
  const workspace = page.locator('#panel-devices[aria-hidden="false"] [data-mirror-workspace]')
  await workspace.waitFor({ state: 'visible', timeout: 20_000 })
  await workspace.locator('[data-action="automation"]').click()
  await workspace.locator('[data-action="flow-example"]').click()
  await page.getByRole('dialog').locator('[data-action="flow-example-load"]').click()
  await workspace.locator('[data-action="flow-json"]').click()
  const example = await workspace.locator('[data-flow="json"]').inputValue()
  validateInstalledExample(runtime, profile, example, env)
  await page.locator('aside [data-action="settings"]').click()
  const panel = page.locator('#panel-settings[aria-hidden="false"] [data-mcp]')
  await panel.locator('[data-ready="true"]').waitFor({ timeout: 15_000 })
  await panel.locator('[data-action="mcp-test"]').click()
  const verified = panel.getByRole('status').filter({ hasText: /(?:Verified |验证了 )9 (?:tools|个工具)/ })
  await verified.waitFor({ timeout: 15_000 })
  await verified.scrollIntoViewIfNeeded()
  return { workspace: true, exampleValidated: true, embeddedMcpTools: 9 }
}
