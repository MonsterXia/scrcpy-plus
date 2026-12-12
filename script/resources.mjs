// SPDX-License-Identifier: MIT
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import lockfile from 'proper-lockfile'
import { hostUsbInputs, installHostUsb } from './lib/host-libusb.mjs'
import { extractPinnedMembers } from './lib/pinned-zip.mjs'
import { prepareNativeResources } from './native-video-resources.mjs'
import sdk from '../vendor/harmony-host/sdk.json' with { type: 'json' }
import members from '../vendor/harmony-host/members.json' with { type: 'json' }
import video from '../vendor/native-video/manifest.json' with { type: 'json' }

const run = promisify(execFile)
// Retire only unmodified members of the old mirror ZIP during cache migration.
const legacyKit = {
  'README.md': '4a99a2b2c8d9ae9a28dc1fa46b077471b008a1ac517fe364f5365c6fdb0d7b7f',
  'minUiTestVersion.txt': '9b8c47136e702c03553d29f63429e309abf873363aa304f8dcf3ea7c7fe216da',
  'uitest_agent_v1.1.0.so': 'ab6ce651dea56af00cff98907856a6a640ab0f63f0c911ed1c67be957fa91c5b',
}

export function deviceArchives(platform, arch) {
  const target = `${platform === 'win32' ? 'win' : 'mac'}-${arch}`
  const archive = sdk.targets[target]
  if (!archive) throw new Error(`No HDC archive for ${platform} ${arch}`)
  return [
    {
      directory: 'hdc',
      target,
      version: sdk.version,
      members: members[archive.sha256],
      ...archive,
    },
    {
      directory: 'uitestkit_sdk',
      version: '1.1.3',
      url: video.wheel.url,
      sha256: video.wheel.sha256,
      size: video.wheel.size,
      sourcePaths: {
        'uitest_agent_v1.1.3.so': 'devicetest/res/prototype/native/uitest_agent_v1.1.3.so',
        'xdevice-devicetest-LICENSE': 'xdevice_devicetest-26.0.0.500.dist-info/licenses/LICENSE',
      },
      sizes: { 'uitest_agent_v1.1.3.so': 149685, 'xdevice-devicetest-LICENSE': 10174 },
    },
  ]
}

async function installDirectory(destination, previous, unpacked, retired = {}) {
  const existing = await fs.readdir(destination, { withFileTypes: true }).catch(missing)
  if (existing) {
    // Reserve the obsolete ZIP name during the overlay. Let the filesystem
    // resolve aliases (e.g. HDC.EXE on Windows) for every pinned member.
    const obsolete = path.join(unpacked, path.basename(destination) + '.zip')
    await fs.writeFile(obsolete, '', { flag: 'wx' })
    for (const entry of existing) {
      if (Object.hasOwn(retired, entry.name) &&
          await verifiedFiles(destination, { [entry.name]: retired[entry.name] })) continue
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

function extractHdc(archive, { target, members, sizes }) {
  const files = target === 'win-x64' ? ['hdc.exe', 'libusb_shared.dll'] : ['hdc', 'libusb_shared.dylib']
  const wanted = new Map(files.map(file => [
    'toolchains/' + file, { file, size: sizes[file], sha256: members[file] },
  ]))
  // Verify the complete official pair even when the packaged library will be replaced.
  return extractPinnedMembers(archive, wanted)
}

async function verifiedFiles(directory, pins, executable = false) {
  if (!pins || !(await fs.lstat(directory).catch(missing))?.isDirectory()) return
  const files = []
  for (const [file, digest] of Object.entries(pins)) {
    const input = path.join(directory, file)
    const stat = await fs.lstat(input).catch(missing)
    if (!stat?.isFile() || stat.size > 16 * 1024 * 1024) return
    if (executable && process.platform !== 'win32' && !(stat.mode & 0o100)) return
    const bytes = await fs.readFile(input)
    if (createHash('sha256').update(bytes).digest('hex') !== digest) return
    files.push({ file, bytes })
  }
  return files
}

async function prepareHdc(root, staging, output, descriptor, download) {
  const { target, members: pins } = descriptor
  const cacheRoot = path.join(root, 'hdc-cache')
  const cache = path.join(cacheRoot, target)
  for (const directory of [cacheRoot, cache]) {
    await fs.mkdir(directory, { recursive: true })
    if (!(await fs.lstat(directory)).isDirectory()) throw new Error('Invalid HDC cache: ' + directory)
  }
  let pair = await verifiedFiles(cache, pins)
  if (!pair) {
    pair = extractHdc(await download(), descriptor)
    // Cache only the original pair. A subsequent init rechecks both files
    // even after a partial write or an Actions cache restore.
    for (const { file, bytes } of pair) {
      const temporary = path.join(staging, file)
      await fs.writeFile(temporary, bytes, { flag: 'wx' })
      await fs.rename(temporary, path.join(cache, file))
    }
  }
  for (const { file, bytes } of pair) {
    await fs.writeFile(path.join(output, file), bytes, { flag: 'wx', mode: target === 'win-x64' ? 0o644 : 0o755 })
  }
  if (target === 'win-x64') await installHostUsb(output, target)
}

export async function prepareArchive(root, descriptor) {
  const { directory, url, sha256, target, size } = descriptor
  const timeoutSeconds = target ? 300 : 120
  await fs.mkdir(root, { recursive: true })
  const destination = path.join(root, directory)
  const previous = path.join(root, '.device-previous-' + directory)
  const release = await lockfile.lock(destination, {
    realpath: false,
    // A concurrent init must be able to wait through a full download and extraction.
    retries: { retries: timeoutSeconds + 30, factor: 1.3, minTimeout: 30, maxTimeout: 1000 },
  })
  const staging = path.join(root, '.device-staging-' + directory)
  try {
    // Recover a set left between the two renames before downloading.
    const stat = await fs.lstat(destination).catch(missing)
    if (stat && !stat.isDirectory()) throw new Error(`Invalid resource directory: ${destination}`)
    if (stat) await fs.rm(previous, { recursive: true, force: true })
    else await fs.rename(previous, destination).catch(missing)

    await fs.rm(staging, { recursive: true, force: true })
    const installed = { ...(descriptor.members ?? members[sha256]) }
    if (!target) {
      const names = Object.keys(descriptor.sizes ?? {})
      const paths = descriptor.sourcePaths
      if (!names.length || names.length !== Object.keys(installed).length ||
          (paths && (new Set(names.map(file => paths[file])).size !== names.length ||
            names.some(file => !paths[file]))) ||
          names.some(file => !/^[\w-][\w.-]*$/.test(file) || !Object.hasOwn(installed, file))) {
        throw new Error('Missing or invalid UITest kit member pins')
      }
    }
    if (target === 'win-x64') {
      for (const input of await hostUsbInputs(target)) installed[input.name] = input.sha256
    }
    if (Object.keys(installed).length && await verifiedFiles(destination, installed, target?.startsWith('mac-'))) {
      // An older checkout can overlay its ZIP on a valid wheel cache. Stay offline.
      if (directory === 'uitestkit_sdk') {
        for (const [file, hash] of Object.entries(legacyKit)) {
          if (await verifiedFiles(destination, { [file]: hash })) await fs.unlink(path.join(destination, file))
        }
      }
      return
    }

    await fs.mkdir(staging, { mode: 0o700 })
    const zip = path.join(staging, 'download.zip')
    async function download() {
      await run('curl', [
        '--fail', '--location', '--silent', '--show-error',
        '--max-time', String(timeoutSeconds), '--max-filesize', String(size ?? 4194304), '--output', zip, url,
      ])
      const archive = await fs.readFile(zip)
      if ((size !== undefined && archive.length !== size) ||
          createHash('sha256').update(archive).digest('hex') !== sha256) {
        throw new Error(`Device archive checksum mismatch: ${directory}`)
      }
      return archive
    }
    const unpacked = path.join(staging, 'files')
    await fs.mkdir(unpacked)
    let wheel
    if (target) await prepareHdc(root, staging, unpacked, descriptor, download)
    else {
      // The SDK JAR and the wheel contain different agents with the same version.
      // Select the exact ARM64 member and its accompanying wheel license.
      const wanted = new Map(Object.entries(installed).map(([file, sha256]) =>
        [descriptor.sourcePaths?.[file] ?? file, { file, sha256, size: descriptor.sizes[file] }]))
      wheel = await download()
      for (const { file, bytes } of extractPinnedMembers(wheel, wanted)) {
        await fs.writeFile(path.join(unpacked, file), bytes, { flag: 'wx', mode: 0o644 })
      }
    }
    await installDirectory(destination, previous, unpacked, directory === 'uitestkit_sdk' ? legacyKit : undefined)
    return wheel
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
  const [host, agent] = deviceArchives(process.platform, process.arch)
  await prepareArchive(root, host)
  const wheel = await prepareArchive(root, agent)
  await prepareNativeResources(undefined, undefined, { wheel })
}
