// SPDX-License-Identifier: MIT
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import fs from 'fs-extra'

const entry = 'main/index.js'
const excludedBuildInputs = new Set([
  'android-server',
  'ios-provisioning',
  'ios-wda',
  'ios-wda-input',
  'loading-preview',
  'native-airplay',
])

export function npmRunner(npmCli, directory) {
  return (...args) => {
    execFileSync(process.execPath, [npmCli, ...args], { cwd: directory, stdio: 'inherit' })
  }
}

export async function readDesktopManifest(projectDirectory) {
  // The repository overrides resolve build tools, including a local glob
  // adapter. These references have no corresponding dependency in dist.
  const { devDependencies, overrides, scripts, ...metadata } = await fs.readJson(path.join(projectDirectory, 'package.json'))
  return {
    ...metadata,
    main: entry,
    devDependencies: { electron: devDependencies.electron },
    scripts: { start: `electron ${entry}` },
  }
}

export async function stageDesktopPackage(projectDirectory, distributionDirectory, manifest) {
  const lock = await fs.readJson(path.join(projectDirectory, 'package-lock.json'))
  const root = lock.packages?.['']
  if (manifest.license !== 'MIT' || root?.license !== 'MIT') {
    throw new Error('Desktop package license must be MIT in both the manifest and the lock')
  }
  if (!root || root.name !== manifest.name || root.version !== manifest.version ||
      !isDeepStrictEqual(root.dependencies, manifest.dependencies) ||
      root.devDependencies?.electron !== manifest.devDependencies.electron) {
    throw new Error('Desktop package dependencies do not match the repository lock')
  }
  // Keep the reviewed package resolutions and describe the staged entry point
  // with only the development dependency that electron-builder reads.
  root.devDependencies = manifest.devDependencies
  // Both the full build and the isolated ASAR audit use this stage.
  await fs.copyFile(path.join(projectDirectory, 'LICENSES/MIT.txt'), path.join(distributionDirectory, 'LICENSE'))
  await fs.writeJson(path.join(distributionDirectory, 'package.json'), manifest, { spaces: 2 })
  await fs.writeJson(path.join(distributionDirectory, 'package-lock.json'), lock, { spaces: 2 })
}

function containsPath(parent, child) {
  const relative = path.relative(parent, child)
  return relative === '' || (
    relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
  )
}

export async function stageBuildInputs(projectDirectory, distributionDirectory) {
  const source = await fs.realpath(path.join(projectDirectory, 'build'))
  const destination = path.join(distributionDirectory, 'build')
  if (containsPath(source, destination) || containsPath(destination, source)) {
    throw new Error('Build inputs and staging directory overlap')
  }
  const entries = await fs.readdir(source)
  await fs.remove(destination)
  await fs.ensureDir(destination)
  for (const name of entries) {
    if (!excludedBuildInputs.has(name)) {
      await fs.copy(path.join(source, name), path.join(destination, name))
    }
  }
}
