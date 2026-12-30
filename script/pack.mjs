// SPDX-License-Identifier: MIT
import builder from 'electron-builder'
import fs from 'fs-extra'
import os from 'node:os'
import path from 'node:path'
import { inspectAndroidUsbSources } from './lib/android-usb-sources.mjs'
import { retainElectronNotices } from './lib/electron-runtime-notices.mjs'
import { checkEmbeddedMcp } from './check-cli-notices.mjs'
import { checkDesktopNotices } from './lib/desktop-notice-check.mjs'
import { desktopFiles } from './lib/desktop-files.mjs'
import { harmonyMembers, verifyStagedHarmonyResources } from './lib/harmony-host-resources.mjs'
import { installMacPackageUsb } from './lib/host-libusb.mjs'
import { checkInstallerLicense } from './lib/installer-license.mjs'
import { macReleaseConfig } from './lib/macos-release.mjs'
import { windowsReleaseConfig } from './lib/windows-release.mjs'
import { buildNsisExtractor, prepareShortcutTemplates, verifyNsisInstaller } from './lib/nsis-shortcuts.mjs'
import { validateIosProvisioning } from './ios-provisioning-resources.mjs'
import { validatePlatformBackends } from './platform-backend-resources.mjs'

function desktopConfiguration(manifest, { output, channel, release, adhoc, swapUsb, platform }) {
  const windows = windowsReleaseConfig(process, manifest)
  const mac = {
    ...release.mac,
    target: [{ target: 'dmg' }, ...(release.forceCodeSigning || adhoc ? [{ target: 'zip' }] : [])],
    icon: 'mac-icon/icon.icns',
    extendInfo: {
      CFBundleIconName: 'Icon',
      NSCameraUsageDescription: 'Send the selected mirror to the Scrcpy Plus virtual camera. 将所选投屏发送到 Scrcpy Plus 虚拟摄像头。',
    },
    electronLanguages: ['zh_CN', 'en'],
    extraResources: [{ from: 'build/mac-icon/Assets.car', to: 'Assets.car' }],
    // TZif data is covered by the bundle seal. Native helpers and libraries
    // still need individual signatures.
    signIgnore: ['/ios-provisioning/device/_internal/tzdata/'],
  }
  if (adhoc) {
    mac.identity = '-'
    mac.notarize = false
  }

  return {
    ...release,
    ...(windows.azureSignOptions ? { forceCodeSigning: true } : {}),
    appId: manifest.appId,
    directories: { output },
    artifactName: '${productName}-${version}-${os}-${arch}.${ext}',
    publish: { ...manifest.publish, channel },
    mac,
    win: {
      ...windows,
      target: [{ target: 'nsis' }],
      extraFiles: [{ from: '../vendor/nsis', to: 'licenses/nsis', filter: ['**/*', '!StdUtils-*'] }],
    },
    nsis: { oneClick: false, allowToChangeInstallationDirectory: true },
    // A separate platform files list of exclusions makes electron-builder
    // include every other file in dist, including old local diagnostics.
    files: desktopFiles(platform),
    asarUnpack: ['node_modules/**/*.node'],
    extraResources: {
      from: 'resources',
      to: './',
      filter: ['**/*', '!airplay', '!airplay/**', '!**/plus_airplay.node'],
    },
    afterExtract: retainElectronNotices,
    // The development helper keeps its vendor library. In an explicitly
    // signed package the helper and the replacement library are signed together.
    ...(swapUsb ? { afterPack: installMacPackageUsb } : {}),
  }
}

async function dispatch(options, platform) {
  if (platform !== 'win32') return builder.build(options)

  const templates = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-nsis-'))
  try {
    buildNsisExtractor(templates)
    options.config.nsis.include = await prepareShortcutTemplates(templates)
    options.config.artifactBuildCompleted = async ({ file }) => {
      if (file.toLowerCase().endsWith('.exe')) await verifyNsisInstaller(file, templates)
    }
    await builder.build(options)
  } finally {
    await fs.remove(templates)
  }
}

const { argv, env, platform, arch } = process
const flags = new Set(argv)
const release = macReleaseConfig(process)
const workspace = process.cwd()
const staged = path.join(workspace, 'dist')
const outputOverride = env.SCRCPY_PLUS_PACK_OUTPUT
const output = outputOverride ? path.resolve(outputOverride) : undefined

// electron-builder resolves its project and relative copy paths from the stage.
process.chdir(staged)
const manifest = await fs.readJson('package.json')
const candidate = flags.has('--mit-candidate')
const publishRequested = flags.has('--publish')
if (candidate && publishRequested) throw new Error('MIT candidate packages cannot be published')
// An old or incomplete dist must not be able to opt out of the checks.
await checkInstallerLicense(staged)
checkEmbeddedMcp(workspace, staged)

const members = await harmonyMembers(workspace)
await verifyStagedHarmonyResources(path.join(staged, 'resources'), members)
await validatePlatformBackends(path.join(staged, 'resources'), workspace)
await inspectAndroidUsbSources(path.join(staged, 'resources'))
await validateIosProvisioning(path.join(staged, 'resources/ios-provisioning'))
await checkDesktopNotices({ root: workspace, stage: staged, target: platform + '-' + arch })

const adhoc = flags.has('--adhoc-sign')
const mac = platform === 'darwin'
const config = desktopConfiguration(manifest, {
  platform,
  output: output ?? `../release/${manifest.version}`,
  channel: mac && arch !== 'arm64' ? 'latest-${arch}' : 'latest',
  release,
  adhoc,
  swapUsb: mac && (flags.has('--release') || adhoc),
})
await dispatch({
  config,
  publish: publishRequested && !flags.has('--no-publish') ? 'always' : 'never',
}, platform)
