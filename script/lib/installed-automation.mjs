// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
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
