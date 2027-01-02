import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { access, appendFile, lstat, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import path from 'node:path'
import { validateIosProvisioning } from './ios-provisioning-resources.mjs'
import { sha256 } from './lib/cli-archive.mjs'
import { runSigningCommand, verifyTrustedMacArtifact, verifyMacReleaseFiles } from './lib/macos-release.mjs'

assert.ok(
  process.platform === 'darwin' && process.env.GITHUB_ACTIONS === 'true' &&
  process.env.RUNNER_ENVIRONMENT === 'github-hosted',
  'DMG installation checks require a disposable GitHub-hosted macOS runner'
)
assert.equal(process.arch, process.env.EXPECTED_ARCH, 'Unexpected runner architecture')
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url)))
const dmg = path.resolve('release', pkg.version,
  `${pkg.productName}-${pkg.version}-mac-${process.arch}.dmg`)
assert.ok((await stat(dmg)).size > 0, 'DMG is empty')
const temporaryRoot = await realpath(process.env.RUNNER_TEMP)
const root = await mkdtemp(path.join(temporaryRoot, 'scrcpy-harmony-dmg-'))
const mountPoint = path.join(root, 'volume')
const application = path.join(root, 'Installed Apps', `${pkg.productName}.app`)
const resources = path.join(application, 'Contents/Resources')
const executable = path.join(application, 'Contents/MacOS', pkg.productName)
const hdc = path.join(resources, 'hdc/hdc')
await mkdir(mountPoint)
let mounted = false
let verifiedHdc = false
let releaseMetadata

function run(command, args, timeout = 60_000) {
  return execFileSync(command, args, { stdio: 'inherit', timeout })
}

try {
  function copyFromDmg(image, destination) {
    run('hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', mountPoint, image])
    mounted = true
    run('ditto', [path.join(mountPoint, `${pkg.productName}.app`), destination])
    run('hdiutil', ['detach', mountPoint])
    mounted = false
  }
  // A DMG upgrade replaces the entire app bundle in the existing directory.
  if (process.env.SCRCPY_PLUS_UPGRADE_BASELINE) {
    copyFromDmg(process.env.SCRCPY_PLUS_UPGRADE_BASELINE, application)
    assert.ok((await stat(path.join(resources, 'airplay/plus_airplay.node'))).size > 0)
    const replacement = path.join(root, `${pkg.productName}.app`)
    copyFromDmg(dmg, replacement)
    run('swift', ['-e', `
      import Foundation
      let urls = CommandLine.arguments.dropFirst().map { URL(fileURLWithPath: $0) }
      _ = try FileManager.default.replaceItemAt(urls.first!, withItemAt: urls.last!)
    `, application, replacement])
  } else {
    copyFromDmg(dmg, application)
  }
  for (const file of [executable, path.join(application, 'Contents/Info.plist'),
    path.join(resources, 'app.asar'), hdc,
    path.join(resources, 'uitestkit_sdk/uitest_agent_v1.1.3.so'),
    path.join(resources, 'uitestkit_sdk/xdevice-devicetest-LICENSE')]) {
    assert.ok((await stat(file)).size > 0, `Missing or empty installed file: ${file}`)
  }
  for (const name of ['Assets.car', 'icon.icns']) {
    assert.ok((await readFile(path.join(resources, name))).equals(await readFile(path.join('build/mac-icon', name))),
      `Installed icon differs from the verified resource: ${name}`)
  }
  assert.equal(execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleIconName',
    path.join(application, 'Contents/Info.plist')], { encoding: 'utf8' }).trim(), 'Icon')
  await access(executable, constants.X_OK)
  await access(hdc, constants.X_OK)
  const helpers = path.join(resources, 'ios-provisioning')
  await validateIosProvisioning(helpers, { verifyNative: false })
  run('build/ios-provisioning/venv/bin/python', [
    '-IB', 'script/inventory-ios-helper.py', '--fail-on-drift', '--fail-on-blockers', helpers, dmg,
  ])
  const iosDevice = path.join(helpers, 'device/ios-device')
  await access(iosDevice, constants.X_OK)
  await access(path.join(helpers, 'ios-sign'), constants.X_OK)
  run(process.execPath, ['script/audit-harmony-native.mjs', resources, 'darwin-' + process.arch,
    '--signed-hdc', 'resources/hdc/hdc'])
  run(process.execPath, ['script/check-host-libusb.mjs', path.dirname(hdc)])
  verifiedHdc = true
  run(process.execPath, ['script/check-desktop-notices.mjs', resources, 'darwin-' + process.arch])
  run(process.execPath, ['script/check-android-usb-package.mjs', resources, 'darwin-' + process.arch, dmg])
  run(process.execPath, ['script/check-ui-package.mjs', resources])
  if (process.env.IOS_SIGN_RELEASE_DIR) {
    run(process.env.IOS_PYTHON, ['script/ios-sign/kit.py', 'seal', process.env.IOS_SIGN_RELEASE_DIR,
      path.join(resources, 'ios-provisioning'), dmg], 180_000)
  }
  if (process.env.SCRCPY_PLUS_CHECK_USB_RELINK === '1') {
    run(process.execPath, ['script/check-android-usb-relink.cjs', resources, executable], 8 * 60_000)
  }
  // Verify the copied DMG payload, not just the staging bundle. Ad-hoc is
  // acceptable here; Developer ID/Gatekeeper/notarization are separate checks.
  run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', application])
  if (process.argv.includes('--release')) {
    const options = { teamId: process.env.APPLE_TEAM_ID }
    assert.match(options.teamId || '', /^[A-Z0-9]{10}$/, 'APPLE_TEAM_ID required for release verification')
    await verifyTrustedMacArtifact(application, options)
    await verifyTrustedMacArtifact(dmg, { ...options, kind: 'dmg' })
    releaseMetadata = await verifyMacReleaseFiles(dmg, pkg.version)
    const unzipped = path.join(root, 'update-archive')
    const updateApp = path.join(unzipped, `${pkg.productName}.app`)
    run('ditto', ['-x', '-k', path.join(path.dirname(dmg), releaseMetadata.updateArchive.file), unzipped], 120_000)
    run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', updateApp])
    const codeHash = file => runSigningCommand('codesign', ['-dv', '--verbose=4', file]).match(/^CDHash=(\w+)$/m)?.[1]
    const installedHash = codeHash(application)
    assert.ok(installedHash && codeHash(updateApp) === installedHash, 'ZIP and DMG contain different signed apps')
  } else {
    assert.match(runSigningCommand('codesign', ['-dv', '--verbose=4', application]), /^Signature=adhoc$/m)
  }
  run(iosDevice, ['--check-usb-stream'])
  run(process.execPath, ['script/smoke-app.mjs', executable], 120_000)
} finally {
  try {
    // The hosted runner is disposable and has no user's HDC sessions.
    if (verifiedHdc) {
      await access(hdc, constants.X_OK)
      run(hdc, ['kill'], 10_000)
    }
  } finally {
    if (mounted) run('hdiutil', ['detach', mountPoint], 30_000)
  }
}

// Only delete our private copy after the smoke process and HDC have both exited.
assert.equal(path.dirname(root), temporaryRoot)
assert.equal(await realpath(root), root)
await rm(root, { recursive: true, maxRetries: 5 })
await assert.rejects(lstat(root), { code: 'ENOENT' })
if (releaseMetadata) {
  const receipt = JSON.stringify({
    sourceCommit: process.env.GITHUB_SHA,
    runUrl: `https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`,
    installer: path.basename(dmg), version: pkg.version, architecture: process.arch,
    teamId: process.env.APPLE_TEAM_ID, ...releaseMetadata,
    developerIdSignature: 'passed', appNotarization: 'passed', dmgNotarization: 'passed',
    gatekeeper: 'passed', installationAndStartup: 'passed', cleanup: 'passed',
  }, null, 2) + '\n'
  await writeFile(path.join(path.dirname(dmg), `verification-mac-${process.arch}.json`), receipt)
  // Bind all fields, including the verified team, without passing signing
  // credentials to the attachment step.
  await appendFile(process.env.GITHUB_ENV, 'MAC_INSTALL_RECEIPT_SHA256=' + sha256(receipt) + '\n')
}
console.log('macOS install verified:', JSON.stringify({
  sourceCommit: process.env.GITHUB_SHA, version: pkg.version,
  signature: releaseMetadata ? 'Developer ID' : 'ad-hoc', cleanup: 'passed',
}))
