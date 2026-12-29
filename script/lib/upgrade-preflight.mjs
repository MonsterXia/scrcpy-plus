// SPDX-License-Identifier: MIT
// Only the manual packaging CI uses these inputs. Release Build receipts
// and protected update acceptance are deliberately kept separate.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import semver from 'semver'
import { assertFileDigest } from './cli-archive.mjs'

const baselineVersion = '1.0.5'

export function preflightOptions(env, target) {
  assert.equal(env.GITHUB_ACTIONS, 'true')
  assert.equal(env.RUNNER_ENVIRONMENT, 'github-hosted')
  assert.equal(env.GITHUB_WORKFLOW, 'CI')
  assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch')
  assert.notEqual(env.DEV5_UPGRADE, 'true', 'Run dev.5 and 1.0.5 upgrades in separate CI runs')
  assert.ok(['win-x64', 'mac-arm64'].includes(target))
  assert.equal(env.GITHUB_JOB, target === 'win-x64' ? 'windows-package' : 'macos-package')
  assert.equal(env.CSC_IDENTITY_AUTO_DISCOVERY, 'false')
  if (target === 'win-x64') assert.equal(env.WINDOWS_SIGNING, 'unsigned')
  assert.match(env.GITHUB_SHA, /^[a-f0-9]{40}$/)
  const channels = (env.EXPECTED_CHANNELS ?? '').trim().split(/\s+/)
  const [stable, beta] = channels
  assert.ok(channels.length === 2 && semver.valid(stable) === stable && !semver.prerelease(stable) &&
    semver.valid(beta) === beta && semver.gte(beta, stable), 'Enter expected stable and Beta versions, e.g. 1.0.5 1.0.5')
  return { stable, beta }
}

// Set the version before compiling both the app and the standalone client.
// Keep every locked dependency intact. Never rewrite an actual newer version.
export async function preparePreflight(root) {
  const manifest = path.join(root, 'package.json')
  const lockfile = path.join(root, 'package-lock.json')
  const pkg = JSON.parse(await readFile(manifest, 'utf8'))
  const lock = JSON.parse(await readFile(lockfile, 'utf8'))
  assert.equal(pkg.name, 'scrcpy-plus')
  assert.ok(semver.valid(pkg.version) === pkg.version && semver.gte(pkg.version, baselineVersion),
    'Expected Scrcpy Plus 1.0.5 or newer')
  assert.ok(lock.version === pkg.version && lock.packages?.['']?.version === pkg.version, 'Mismatched lock version')
  if (pkg.version === baselineVersion) {
    pkg.version = lock.version = lock.packages[''].version = '1.0.6-preflight.0'
    await writeFile(manifest, JSON.stringify(pkg, null, 2) + '\n')
    await writeFile(lockfile, JSON.stringify(lock, null, 2) + '\n')
  }
  return pkg.version
}

// Published v1.0.5 files and source, recorded in docs/maintenance/release-1.0.5.md.
export function baseline105(target) {
  assert.ok(['win-x64', 'mac-arm64'].includes(target))
  const windows = target === 'win-x64'
  return {
    file: 'Scrcpy-Plus-1.0.5-' + target + (windows ? '.exe' : '.dmg'),
    version: baselineVersion,
    sourceCommit: 'eed06e2d473c0bb18cb47a994081af766b90887e',
    sha256: windows ? '81eb535cbbd592267a71a42d078f90d8e6ea97b77da24f9d010cafc1411d536c'
      : '2692c439317c1e4a82e088e3bec07f5dcb2ae700883fb8d8391d4096b5571aa8',
  }
}

export async function preflightCandidate(directory, target, version, env) {
  assert.ok(['win-x64', 'mac-arm64'].includes(target))
  assert.ok(semver.valid(version) === version && semver.gt(version, baselineVersion), 'Candidate must be newer than 1.0.5')
  assert.match(env.CLIENT_SHA256, /^[0-9a-f]{64}$/, 'Missing fresh install client digest')
  const file = 'Scrcpy Plus-' + version + '-' + target + (target === 'win-x64' ? '.exe' : '.dmg')
  const installer = path.resolve(directory, version, file)
  await assertFileDigest(installer, env.INSTALLER_SHA256)
  return {
    installer, version, sourceCommit: env.GITHUB_SHA, sha256: env.INSTALLER_SHA256,
    freshInstallSignature: target === 'win-x64' ? 'NotSigned' : 'ad-hoc',
  }
}

export async function preflightInstallers(root, target) {
  const { version } = JSON.parse(await readFile('package.json', 'utf8'))
  const candidate = await preflightCandidate('release', target, version, process.env)
  const { file, ...baseline } = baseline105(target)
  const installer = path.join(root, file)
  execFileSync('curl', [
    '--fail', '--location', '--proto', '=https', '--retry', '3', '--output', installer,
    'https://github.com/MonsterXia/scrcpy-plus/releases/download/v1.0.5/' + file,
  ], { stdio: 'inherit', timeout: 240_000 })
  await assertFileDigest(installer, baseline.sha256)
  return [{ ...baseline, installer }, candidate]
}

// The hosted checkout is discarded, including report.json. Keep the cleanup
// outcome even on failure, without logging URLs, local paths or raw exceptions.
export function preflightSummary(report) {
  const { target, stable, beta, installers, cleanup, failure, passed } = report
  const stages = []
  for (const stage of ['baseline', 'candidate', 'restart']) {
    if (!report[stage]) continue
    const { runtime, scenarios, closed } = report[stage]
    const { version, arch, beta, installedPathsVerified, persisted } = runtime ?? {}
    stages.push({
      stage, version, arch, beta, installedPathsVerified, persisted, closed,
      checks: scenarios.map(scenario => scenario.name),
    })
  }
  return { target, stable, beta, installers, automation: report.candidate?.automation, stages, cleanup, failure, passed }
}
