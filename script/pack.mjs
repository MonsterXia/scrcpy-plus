import { installMacPackageUsb } from './lib/host-libusb.mjs'
import { harmonyMembers, verifyStagedHarmonyResources } from './lib/harmony-host-resources.mjs'
import { checkInstallerLicense } from './lib/installer-license.mjs'
import builder from 'electron-builder'
import { retainElectronNotices } from './lib/electron-runtime-notices.mjs'
import isMac from 'licia/isMac.js'
import path from 'node:path'
import os from 'node:os'
import { prepareShortcutTemplates } from './lib/nsis-shortcuts.mjs'
import { macReleaseConfig } from './lib/macos-release.mjs'

const releaseConfig = macReleaseConfig(process)

const outputOverride = process.env.SCRCPY_PLUS_PACK_OUTPUT
  ? path.resolve(process.env.SCRCPY_PLUS_PACK_OUTPUT) : undefined

const stagedDirectory = path.resolve('dist')
cd('dist')

const pkg = await fs.readJson('package.json')
const candidate = process.argv.includes('--mit-candidate')
if (candidate && process.argv.includes('--publish')) {
  throw new Error('MIT candidate packages cannot be published')
}
if (candidate || pkg.license === 'MIT') {
  await checkInstallerLicense(stagedDirectory)
}

await verifyStagedHarmonyResources(path.join(stagedDirectory, 'resources'), await harmonyMembers(path.dirname(stagedDirectory)))

let publishChannel = 'latest'
if (isMac && process.arch !== 'arm64') {
  publishChannel = 'latest-${arch}'
}

const config = {
  ...releaseConfig,
  appId: pkg.appId,
  afterExtract: retainElectronNotices,
  // The vendor-signed development helper requires the vendor library. In signed
  // packages electron-builder signs both the helper and its replacement together.
  ...(isMac && (process.argv.includes('--release') || process.argv.includes('--adhoc-sign'))
    ? { afterPack: installMacPackageUsb } : {}),
  directories: {
    output: outputOverride || `../release/${pkg.version}`,
  },
  asarUnpack: ['node_modules/**/*.node'],
  files: [
    'main', 'preload', 'renderer', 'LICENSE', 'THIRD_PARTY_NOTICES.txt',
    '!node_modules/usb/libusb/examples/{ezusb.c,ezusb.h,fxload.c}',
    '!node_modules/usb/{test,libusb/tests}/**',
  ],
  extraResources: {
    from: 'resources',
    to: './',
    filter: ['**/*', '!airplay', '!airplay/**', '!**/plus_airplay.node'],
  },
  artifactName: '${productName}-${version}-${os}-${arch}.${ext}',
  nsis: {
    allowToChangeInstallationDirectory: true,
    oneClick: false,
  },
  win: {
    extraFiles: [{ from: '../vendor/nsis', to: 'licenses/nsis' }],
    target: [
      {
        target: 'nsis',
      },
    ],
    files: ['!node_modules/usb/prebuilds/!(win32-${arch})/**'],
  },
  mac: {
    ...releaseConfig.mac,
    files: ['!node_modules/usb/prebuilds/!(darwin-x64+arm64)/**'],
    icon: 'mac-icon/icon.icns',
    extendInfo: { CFBundleIconName: 'Icon' },
    extraResources: [{ from: 'build/mac-icon/Assets.car', to: 'Assets.car' }],

    // TZif zoneinfo files are data, not native executables. Signing each of
    // these hundreds of files adds needless timestamp requests; the app seal
    // still covers them. Keep all helper executables and libraries signed.
    signIgnore: ['/ios-provisioning/device/_internal/tzdata/'],
    // Explicit development signing rebuilds the bundle seal after packaging.
    // Omit the flag when using a configured Developer ID identity.
    ...(process.argv.includes('--adhoc-sign') ? { identity: '-', notarize: false } : {}),
    electronLanguages: ['zh_CN', 'en'],
    target: [
      {
        target: 'dmg',
      },
    ],
  },
  publish: {
    ...pkg.publish,
    channel: publishChannel,
  },
}

const templateDir = process.platform === 'win32'
  ? await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-nsis-')) : null
try {
  if (templateDir) {
    config.nsis.include = await prepareShortcutTemplates(templateDir)
  }
  await builder.build({
    config,
    // Publishing is explicit; local and CI builds never upload by default.
    publish: process.argv.includes('--publish') && !process.argv.includes('--no-publish') ? 'always' : 'never',
  })
} finally {
  if (templateDir) await fs.remove(templateDir)
}
