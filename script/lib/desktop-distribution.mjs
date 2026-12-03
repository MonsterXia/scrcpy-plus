// SPDX-License-Identifier: MIT
import { execFileSync } from 'node:child_process'
import path from 'node:path'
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
  const { devDependencies, scripts, ...metadata } = await fs.readJson(path.join(projectDirectory, 'package.json'))
  return {
    ...metadata,
    main: entry,
    devDependencies: { electron: devDependencies.electron },
    scripts: { start: `electron ${entry}` },
  }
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
