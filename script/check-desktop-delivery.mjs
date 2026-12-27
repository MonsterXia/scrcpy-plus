// SPDX-License-Identifier: MIT
// Exercise electron-builder's real selection, metadata transforms and ASAR
// writer without downloading Electron, native helpers or building installers.
import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { build } from 'vite'
import { AsarPackager } from 'app-builder-lib/out/asar/asarUtil.js'
import { getMainFileMatchers, getNodeModuleFileMatcher } from 'app-builder-lib/out/fileMatcher.js'
import { createTransformer } from 'app-builder-lib/out/fileTransformer.js'
import { Platform } from 'app-builder-lib/out/core.js'
import { doMergeConfigs } from 'app-builder-lib/out/util/config/config.js'
import { computeFileSets, computeNodeModuleFileSets, transformFiles } from 'app-builder-lib/out/util/appFileCopier.js'
import { desktopFiles } from './lib/desktop-files.mjs'
import { inspectAndroidUsbNotices } from './lib/android-usb-sources.mjs'
import { npmRunner, readDesktopManifest, stageDesktopPackage } from './lib/desktop-distribution.mjs'
import { writeDesktopNotices } from './lib/desktop-notices.mjs'
import { checkDesktopNotices } from './lib/desktop-notice-check.mjs'
import { desktopInventory } from './lib/desktop-inventory.mjs'
import { desktopMaterials, materialPins } from './lib/desktop-materials.mjs'

const root = process.cwd()
if (!process.env.npm_execpath) throw new Error('Run npm run check:desktop-notices')

async function assemble(stage, resources, target, manifest) {
  const [os, arch] = target.split('-')
  const config = doMergeConfigs([{ files: desktopFiles(os) }])
  const info = {
    config, projectDir: stage, appDir: stage, buildResourcesDir: 'build',
    debugLogger: {}, appInfo: {}, getWorkspaceRoot: () => stage,
    getPackageManager: () => 'traversal', nodePackageName: manifest.name,
  }
  const packager = { config, info, platform: os === 'win32' ? Platform.WINDOWS : Platform.MAC }
  const destination = path.join(resources, 'app')
  const args = [stage, destination, pattern => pattern.replaceAll('${arch}', arch), {}]
  const main = getMainFileMatchers(...args, packager, resources, false)
  const modules = getNodeModuleFileMatcher(...args, info)
  const transform = createTransformer(stage, config)
  const sets = [
    ...await computeFileSets(main, transform, packager, false),
    ...await computeNodeModuleFileSets(packager, modules),
  ]
  for (const set of sets) await transformFiles(transform, set)
  await new AsarPackager(packager, {
    defaultDestination: destination, resourcePath: resources, options: {},
    unpackPattern: file => file.endsWith('.node'),
  }).pack(sets)
}

const manifest = await readDesktopManifest(root)
const base = path.resolve('dist/desktop-check')
await mkdir(base, { recursive: true })
const session = await mkdtemp(path.join(base, 'build-'))
const stage = path.join(session, 'win32-x64')
console.log('Isolated desktop stages', session)
for (const [entry, configFile] of [['main', 'vite.main.ts'], ['preload', 'vite.preload.ts'], ['renderer', 'vite.config.ts']]) {
  await build({ configFile, logLevel: 'warn', build: { outDir: path.join(stage, entry) } })
}
npmRunner(process.env.npm_execpath, root)('run', 'build:cli', '--', '--out', path.join(stage, 'cli'))
await stageDesktopPackage(root, stage, manifest)
npmRunner(process.env.npm_execpath, stage)('ci', '--omit=dev', '--no-audit', '--no-fund')
if (process.argv.includes('--review-inputs')) {
  const records = desktopMaterials(root, stage, await desktopInventory(root, stage, 'win32-x64'))
  const candidate = path.join(stage, 'review-candidate.json')
  await writeFile(candidate, JSON.stringify(materialPins(records), null, 2) + '\n')
  console.log('Unapproved inputs for manual review only', candidate)
} else {
  // Snapshot the same production install before generating either target's
  // notices. Keep each stage intact for standalone checks after this run.
  await cp(stage, path.join(session, 'darwin-arm64'), { recursive: true, verbatimSymlinks: true })
  for (const target of ['win32-x64', 'darwin-arm64']) {
    const stage = path.join(session, target)
    await writeDesktopNotices(root, stage, target, { isolated: true })
    const resources = path.join(stage, 'desktop-audit/isolated')
    await mkdir(resources)
    await assemble(stage, resources, target, manifest)
    inspectAndroidUsbNotices(path.join(resources, 'app.asar'))
    const ui = JSON.parse(execFileSync(process.execPath,
      ['script/check-ui-package.mjs', resources, stage], { encoding: 'utf8' }))
    console.log('UI package check', target, ui.historicalPackages, 'components,', ui.originalUiFonts, 'original icon fonts')
    console.log('Isolated ASAR', await checkDesktopNotices({ root, stage, target, resources, isolated: true }))
  }
}
