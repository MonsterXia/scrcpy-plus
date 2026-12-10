import { harmonyMembers, stageHarmonyResources } from './lib/harmony-host-resources.mjs'
import fs from 'fs-extra'
import { cp } from 'node:fs/promises'
import { verifyIconSet } from './lib/app-icon-manifest.mjs'
import { npmRunner, readDesktopManifest, stageBuildInputs, stageDesktopPackage } from './lib/desktop-distribution.mjs'
import { vendorNotices } from './lib/vendor-notices.mjs'
import path from 'node:path'
import { validatePlatformBackends } from './platform-backend-resources.mjs'
import { validateNativeResources } from './native-video-resources.mjs'
import { validateIosProvisioning } from './ios-provisioning-resources.mjs'

const npmCli = process.env.npm_execpath
if (!npmCli) {
  throw new Error('Run this script with npm run build')
}

const workspaceRoot = await fs.realpath(process.cwd())
const runNpm = npmRunner(npmCli, workspaceRoot)
const manifest = await readDesktopManifest(workspaceRoot)

const iconManifest = await fs.readJson('build/mac-icon/manifest.json')
await verifyIconSet(iconManifest)

runNpm('run', 'build:ios')
await validateIosProvisioning('resources/ios-provisioning')
runNpm('run', 'build:backends')
await validatePlatformBackends('resources')
for (const entry of ['main', 'preload', 'renderer', 'cli']) {
  runNpm('run', `build:${entry}`)
}

// Refresh generated assets so an earlier build cannot retain local WDA signing
// products. Only the dedicated unsigned WDA and self-contained helpers are shipped.
const distRoot = await fs.realpath('dist')
if (!distRoot.startsWith(workspaceRoot + path.sep)) throw new Error('Build output escaped workspace')
// Check the staging parent before cleaning retired or rebuilt resources.
const resourcesPath = path.join(distRoot, 'resources')
await fs.ensureDir(resourcesPath)
const outputRoot = await fs.realpath(resourcesPath)
if (outputRoot !== resourcesPath) throw new Error('Staged resources must not be redirected')
await stageBuildInputs(workspaceRoot, distRoot)
await fs.remove('dist/resources/ios-provisioning')
await cp('resources/ios-provisioning', 'dist/resources/ios-provisioning', { recursive: true, verbatimSymlinks: true })
await validateIosProvisioning('dist/resources/ios-provisioning')
await verifyIconSet(iconManifest, true)
await fs.copy('resources/android', 'dist/resources/android')
await fs.remove('dist/resources/airplay')
await fs.copyFile('resources/platform-backends.json', 'dist/resources/platform-backends.json')
await stageHarmonyResources('resources', outputRoot, await harmonyMembers(workspaceRoot))
const nativeManifest = await fs.readJson('vendor/native-video/manifest.json')
await validateNativeResources('resources/native-video', nativeManifest, path.resolve('vendor/native-video'))
// Replace only this generated resource folder, and copy an exact allowlist.
// Refuse output redirected outside this workspace before recursive removal.
const nativeOutput = path.join(outputRoot, 'native-video')
if (await fs.pathExists(nativeOutput) && (await fs.lstat(nativeOutput)).isSymbolicLink()) throw new Error('Native resource output must not be a symlink')
await fs.remove(nativeOutput)
await fs.ensureDir(nativeOutput)
for (const file of [...nativeManifest.libraries.map(entry => entry.file), 'LICENSE', 'README.md', 'manifest.json']) {
  await fs.copyFile(path.join('resources/native-video', file), path.join(nativeOutput, file))
}
await fs.copy('LICENSE', 'dist/LICENSE')
const nativeNotices = await fs.readFile('vendor/native-video/README.md', 'utf8') + '\n' + await fs.readFile('vendor/native-video/LICENSE', 'utf8')
await fs.writeFile('dist/THIRD_PARTY_NOTICES.txt', await vendorNotices(process.cwd()) + '\n' + nativeNotices)
await stageDesktopPackage(workspaceRoot, distRoot, manifest)
npmRunner(npmCli, distRoot)('ci', '--omit=dev', '--no-audit', '--no-fund')
