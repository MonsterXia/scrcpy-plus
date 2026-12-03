// SPDX-License-Identifier: MIT
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import lockfile from 'proper-lockfile'
import { extract } from '@electron-internal/extract-zip'
import { installHostUsb } from './lib/host-libusb.mjs'
import { prepareNativeResources } from './native-video-resources.mjs'

const run = promisify(execFile)
const mirror = 'https://raw.githubusercontent.com/liriliri/electron-resources'
const hdcArchives = new Map([
  ['mac-arm64', 'be8538ac2f4982afb73517a0d2695916548df23db1fb8b75fa01385699deadcb'],
  ['mac-x64', 'aac3ac6c735f3b26fb324f70f3835f91f1619306d9167c543520800b707d0df4'],
  ['win-x64', '9b24e90859062e9f0d4231785a70dcb9ddf0798da061278b52b2ed510d4335a3'],
])

export function deviceArchives(platform, arch) {
  const target = `${platform === 'win32' ? 'win' : 'mac'}-${arch}`
  const sha256 = hdcArchives.get(target)
  if (!sha256) throw new Error(`No HDC archive for ${platform} ${arch}`)
  return [
    {
      directory: 'hdc',
      target,
      url: `${mirror}/442ef8604df6707cb7ddb5cb3f8dd63e5fd796b8/hdc/hdc-${target}.zip`,
      sha256,
    },
    {
      directory: 'uitestkit_sdk',
      url: `${mirror}/dfb80bfedac4b7cd05fd8fd5eca99a4acf38d0f7/echo/uitestkit_sdk-1.1.0.zip`,
      sha256: '6788c9859eab844adc70b80368fc45639aa73d3d551728913bf570d16f4b6187',
    },
  ]
}

async function installDirectory(destination, previous, unpacked) {
  const existing = await fs.readdir(destination, { withFileTypes: true }).catch(missing)
  if (existing) {
    // Reserve the obsolete ZIP name during the overlay. Let the filesystem
    // resolve aliases (e.g. HDC.EXE on Windows) for every pinned member.
    const obsolete = path.join(unpacked, path.basename(destination) + '.zip')
    await fs.writeFile(obsolete, '', { flag: 'wx' })
    for (const entry of existing) {
      const target = path.join(unpacked, entry.name)
      if (await fs.lstat(target).catch(missing)) {
        if (entry.isDirectory()) throw new Error(`Expected a resource file: ${entry.name}`)
        continue
      }
      await fs.cp(path.join(destination, entry.name), target, {
        recursive: true, verbatimSymlinks: true, preserveTimestamps: true,
      })
    }
    await fs.unlink(obsolete)
    await fs.rename(destination, previous)
  }
  try {
    await fs.rename(unpacked, destination)
  } catch (error) {
    if (existing) await fs.rename(previous, destination)
    throw error
  }
  if (existing) await fs.rm(previous, { recursive: true, force: true })
}

function missing(error) {
  if (error.code !== 'ENOENT') throw error
}

export async function prepareArchive(root, { directory, url, sha256, target }) {
  await fs.mkdir(root, { recursive: true })
  const destination = path.join(root, directory)
  const previous = path.join(root, '.device-previous-' + directory)
  const release = await lockfile.lock(destination, {
    realpath: false,
    retries: { retries: 140, factor: 1.3, minTimeout: 30, maxTimeout: 1000 },
  })
  const staging = path.join(root, '.device-staging-' + directory)
  try {
    // Recover a set left between the two renames before contacting the mirror.
    const stat = await fs.lstat(destination).catch(missing)
    if (stat && !stat.isDirectory()) throw new Error(`Invalid resource directory: ${destination}`)
    if (stat) await fs.rm(previous, { recursive: true, force: true })
    else await fs.rename(previous, destination).catch(missing)

    await fs.rm(staging, { recursive: true, force: true })
    await fs.mkdir(staging, { mode: 0o700 })
    const zip = path.join(staging, 'download.zip')
    await run('curl', [
      '--fail', '--location', '--silent', '--show-error',
      '--max-time', '120', '--max-filesize', '4194304', '--output', zip, url,
    ])
    if (createHash('sha256').update(await fs.readFile(zip)).digest('hex') !== sha256) {
      throw new Error(`Device archive checksum mismatch: ${directory}`)
    }
    const unpacked = path.join(staging, 'files')
    await fs.mkdir(unpacked)
    await extract(zip, { dir: unpacked })
    if (target === 'win-x64') await installHostUsb(unpacked, target)
    await installDirectory(destination, previous, unpacked)
  } finally {
    try {
      await fs.rm(staging, { recursive: true, force: true })
    } finally {
      await release()
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../resources', import.meta.url))
  for (const archive of deviceArchives(process.platform, process.arch)) {
    await prepareArchive(root, archive)
  }
  await prepareNativeResources()
}
