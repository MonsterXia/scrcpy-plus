import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import yaml from 'js-yaml'
import { cliArchivePath, sha256 } from './cli-archive.mjs'
import { verifyUpdateArtifact } from './update-artifact.mjs'
import { buildBlockMap } from 'app-builder-lib/out/targets/blockmap/blockmap.js'

export function runSigningCommand(command, args, timeout = 120_000) {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout, maxBuffer: 8 * 1024 * 1024 })
  const output = (result.stdout || '') + (result.stderr || '')
  if (result.error || result.status !== 0) {
    throw new Error(`${command} failed: ${result.error?.message || output}`)
  }
  return output
}

function verifyIdentity(details, teamId, app) {
  assert.match(details, /^Authority=Developer ID Application:/m, 'Developer ID Application signature required')
  assert.ok(details.split(/\r?\n/).includes(`TeamIdentifier=${teamId}`), 'Unexpected signing team')
  assert.match(details, /^Timestamp=.+/m, 'Secure signing timestamp required')
  if (app) assert.match(details, /flags=.*\bruntime\b/, 'Hardened Runtime required')
}

export async function verifyTrustedMacArtifact(file, { teamId, run = runSigningCommand, kind = 'app' }) {
  const app = kind === 'app'
  await run('codesign', ['--verify', ...(app ? ['--deep'] : []), '--strict', '--verbose=2', file])
  verifyIdentity(await run('codesign', ['-dvvv', file]), teamId, app)
  await run('xcrun', ['stapler', 'validate', file])
  await run('spctl', ['--assess', '--type', app ? 'execute' : 'open',
    ...(app ? [] : ['--context', 'context:primary-signature']), '--verbose=4', file])
}

export async function finalizeMacArtifact(event, { profile, keychain, teamId, run = runSigningCommand }) {
  if (!event.file?.endsWith('.dmg')) return
  const file = event.file
  verifyIdentity(await run('codesign', ['-dvvv', file]), teamId, false)
  const output = await run('xcrun', ['notarytool', 'submit', file,
    '--keychain-profile', profile, ...(keychain ? ['--keychain', keychain] : []),
    '--wait', '--timeout', '45m', '--output-format', 'json'], 50 * 60_000)
  const submission = JSON.parse(output)
  await writeFile(path.join(path.dirname(file), `verification-notary-mac-${process.arch}.json`),
    JSON.stringify(submission, null, 2) + '\n')
  assert.equal(submission.status, 'Accepted', `DMG notarization not accepted: ${submission.status}`)
  await run('xcrun', ['stapler', 'staple', file])
  await verifyTrustedMacArtifact(file, { teamId, run, kind: 'dmg' })
  // DmgTarget generated an initial blockmap before this hook. Stapling changes
  // the DMG bytes: replace both it and the event consumed by PublishManager.
  // Release mode never publishes during packaging, so no stale blockmap uploads.
  event.updateInfo = await buildBlockMap(file, 'gzip', `${file}.blockmap`)
}

export async function verifyMacUpdateMetadata(file, version) {
  const directory = path.dirname(file)
  const names = (await readdir(directory)).filter(name => name.endsWith('-mac.yml')).sort()
  assert.ok(names.length > 0, 'Missing macOS update metadata')
  const diskImage = { file: path.basename(file), ...await verifyUpdateArtifact(file) }
  const archive = file.replace(/\.dmg$/, '.zip')
  const updateArchive = { file: path.basename(archive), ...await verifyUpdateArtifact(archive) }
  for (const name of names) {
    const metadata = yaml.load(await readFile(path.join(directory, name), 'utf8'))
    assert.equal(metadata.version, version, 'Update metadata version mismatch')
    // The in-app updater requires a single matching ZIP. Extra archives
    // can leave a valid release without a download button.
    assert.ok(Array.isArray(metadata.files) && metadata.files.length === 2, 'Expected exactly one ZIP and one DMG')
    for (const artifact of [diskImage, updateArchive]) {
      const assetName = artifact.file.replaceAll(' ', '-')
      const entries = metadata.files?.filter(item => item.url === assetName)
      assert.equal(entries?.length, 1, `Expected one entry for ${assetName} in ${name}`)
      assert.equal(entries[0].sha512, artifact.sha512, `Update metadata hash mismatch for ${assetName}`)
      assert.equal(entries[0].size, artifact.size, `Update metadata size mismatch for ${assetName}`)
    }
    assert.equal(metadata.path, updateArchive.file.replaceAll(' ', '-'), 'Legacy update metadata path mismatch')
    assert.equal(metadata.sha512, updateArchive.sha512, 'Legacy update metadata hash mismatch')
  }
  return { sha256: diskImage.sha256, sha512: diskImage.sha512, size: diskImage.size, metadata: names, updateArchive }
}

// Capture the release inputs at installation and recompute them immediately
// before the upload list is emitted. Only the installation job checks trust.
export async function verifyMacReleaseFiles(file, version) {
  const read = name => readFile(path.join(path.dirname(file), name))
  const notary = await read('verification-notary-mac-arm64.json')
  assert.equal(JSON.parse(notary.toString('utf8')).status, 'Accepted', 'Missing accepted DMG notarization')
  return {
    ...await verifyMacUpdateMetadata(file, version),
    latestMacSha256: sha256(await read('latest-mac.yml')),
    notarySha256: sha256(notary),
    cliSha256: sha256(await read(path.basename(cliArchivePath(version)))),
  }
}

export async function verifyMacRelease(file, version, env) {
  const receipt = path.join(path.dirname(file), 'verification-mac-arm64.json')
  const bytes = await readFile(receipt)
  assert.equal(sha256(bytes), env.MAC_INSTALL_RECEIPT_SHA256, 'macOS receipt SHA-256 mismatch or missing digest')
  const report = JSON.parse(bytes.toString('utf8'))
  assert.equal(report.version, version)
  assert.equal(report.architecture, 'arm64')
  assert.equal(report.installer, path.basename(file))
  assert.match(env.GITHUB_SHA ?? '', /^[a-f0-9]{40}$/)
  assert.equal(report.sourceCommit, env.GITHUB_SHA)
  assert.equal(report.runUrl, `https://github.com/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`)
  for (const key of ['developerIdSignature', 'appNotarization', 'dmgNotarization', 'gatekeeper', 'installationAndStartup', 'cleanup']) {
    assert.equal(report[key], 'passed', 'Missing macOS verification: ' + key)
  }
  const artifacts = await verifyMacReleaseFiles(file, version)
  for (const [key, value] of Object.entries(artifacts)) {
    assert.deepEqual(report[key], value, 'macOS release changed after installation: ' + key)
  }
}

export function macReleaseConfig({ argv, env, platform }) {
  if (!argv.includes('--release')) return {}
  assert.ok(!argv.includes('--adhoc-sign') && !argv.includes('--publish'), 'incompatible release flags')
  assert.equal(platform, 'darwin', 'Release signing requires macOS')
  assert.ok(env.APPLE_KEYCHAIN_PROFILE?.trim(), 'APPLE_KEYCHAIN_PROFILE is required')
  assert.match(env.APPLE_TEAM_ID || '', /^[A-Z0-9]{10}$/, 'APPLE_TEAM_ID is required')
  assert.ok(env.CSC_LINK?.trim() || env.CSC_NAME?.trim(), 'CSC_LINK or CSC_NAME is required')
  assert.notEqual(env.CSC_NAME, '-', 'Ad-hoc identity is incompatible with release signing')
  const options = { profile: env.APPLE_KEYCHAIN_PROFILE, keychain: env.APPLE_KEYCHAIN, teamId: env.APPLE_TEAM_ID }
  return {
    forceCodeSigning: true,
    mac: { type: 'distribution', hardenedRuntime: true, notarize: true },
    dmg: { sign: true },
    afterSign: async context => verifyTrustedMacArtifact(
      path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`), options),
    artifactBuildCompleted: event => finalizeMacArtifact(event, options),
  }
}
