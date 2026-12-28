// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import yaml from 'js-yaml'
import { verifyUpdateArtifact } from './update-artifact.mjs'

export function windowsReleaseConfig({ argv, env, platform, arch }, { productName, version }) {
  const requested = argv.includes('--windows-release')
  if (platform !== 'win32') {
    if (requested) throw new Error('Windows release signing requires Windows')
    return {}
  }
  const mode = env.WINDOWS_SIGNING ?? 'unsigned'
  if (mode !== (requested ? 'required' : 'unsigned')) throw new Error('Inconsistent Windows signing request')
  if (!requested) {
    // Even the update publisher discovery can open an ambient developer certificate.
    for (const key of ['CSC_LINK', 'WIN_CSC_LINK', 'CSC_KEY_PASSWORD', 'WIN_CSC_KEY_PASSWORD']) delete env[key]
    console.log('Windows signing: UNSIGNED (application and installer)')
    return { signExecutable: false }
  }
  assert.ok(arch === 'x64' && argv.includes('--no-publish') &&
    !['--publish', '--adhoc-sign', '--mit-candidate'].some(flag => argv.includes(flag)) &&
    env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted' &&
    env.GITHUB_REPOSITORY === 'MonsterXia/scrcpy-plus' && env.GITHUB_REF === 'refs/heads/master' && env.GITHUB_REF_PROTECTED === 'true' &&
    env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_JOB === 'windows-signed-release',
    'Windows signing is restricted to the protected release job')
  for (const key of ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET', 'WINDOWS_PUBLISHER',
    'WINDOWS_SIGNING_ENDPOINT', 'WINDOWS_SIGNING_ACCOUNT', 'WINDOWS_SIGNING_PROFILE']) {
    if (!env[key]?.trim()) throw new Error('Missing Windows signing configuration: ' + key)
  }
  if (!/^https:\/\/[a-z0-9-]+\.(?:codesigning|artifactsigning)\.azure\.net\/?$/.test(env.WINDOWS_SIGNING_ENDPOINT) ||
      !/^CN=[^\r\n]+$/.test(env.WINDOWS_PUBLISHER)) throw new Error('Invalid signing endpoint or certificate subject')

  const installer = productName + '-' + version + '-win-x64'
  return {
    // electron-builder checks positive suffixes before exclusions. Preserve pinned
    // third-party executables in extraResources (notably HDC and the iOS helpers).
    signExts: [path.sep + productName + '.exe', path.sep + installer + '.exe', path.sep + installer + '.__uninstaller.exe', '!.exe'],
    azureSignOptions: {
      publisherName: env.WINDOWS_PUBLISHER,
      endpoint: env.WINDOWS_SIGNING_ENDPOINT,
      codeSigningAccountName: env.WINDOWS_SIGNING_ACCOUNT,
      certificateProfileName: env.WINDOWS_SIGNING_PROFILE,
      fileDigest: 'SHA256',
      timestampDigest: 'SHA256',
      timestampRfc3161: 'http://timestamp.acs.microsoft.com',
    },
  }
}

export async function verifyWindowsRelease(file, version, env) {
  const read = name => readFile(path.join(path.dirname(file), name), 'utf8')
  const report = JSON.parse(await read('verification-win-x64.json'))
  const mode = env.WINDOWS_SIGNING
  assert.ok(mode === 'required' || mode === 'unsigned', 'Missing Windows signing policy')
  assert.equal(report.signing, mode)
  assert.equal(report.version, version)
  assert.equal(report.installer, path.basename(file))
  assert.equal(report.sourceCommit, env.GITHUB_SHA)
  assert.equal(report.installationAndStartup, 'passed')
  for (const entry of [report, report.application, report.uninstaller]) {
    assert.match(entry.sha256, /^[a-f0-9]{64}$/)
    assert.equal(entry.authenticodeStatus, mode === 'required' ? 'Valid' : 'NotSigned')
    assert.equal(entry.timestamped, mode === 'required')
    if (mode === 'required') {
      assert.ok(env.WINDOWS_PUBLISHER?.trim() && entry.signer === env.WINDOWS_PUBLISHER, 'Unexpected Windows publisher')
    } else assert.equal(entry.signer, null)
  }
  const artifact = await verifyUpdateArtifact(file)
  assert.equal(report.sha256, artifact.sha256, 'Windows installer changed after verification')
  const metadata = yaml.load(await read('latest.yml'))
  const name = path.basename(file).replaceAll(' ', '-')
  assert.equal(metadata.version, version)
  assert.equal(metadata.files.length, 1)
  assert.equal(metadata.files[0].url, name)
  assert.equal(metadata.files[0].size, artifact.size)
  assert.equal(metadata.files[0].sha512, artifact.sha512)
  assert.equal(metadata.path, name)
  assert.equal(metadata.sha512, artifact.sha512)
}
