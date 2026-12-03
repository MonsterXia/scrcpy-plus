// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { hostUsbInputs } from './host-libusb.mjs'
import { deviceArchives } from '../resources.mjs'

export async function harmonyMembers(workspace, platform = process.platform, arch = process.arch) {
  const manifest = JSON.parse(await fs.readFile(path.join(workspace, 'vendor/harmony-host/members.json'), 'utf8'))
  const groups = {}
  for (const archive of deviceArchives(platform, arch)) {
    const members = manifest[archive.sha256]
    if (!members) throw new Error(`Missing pinned members for ${archive.url}`)
    groups[archive.directory] = { ...members }
    if (archive.target === 'win-x64') {
      for (const { name, sha256 } of await hostUsbInputs(archive.target, workspace)) groups.hdc[name] = sha256
    }
  }
  return groups
}

async function readMembers(root, groups, exact) {
  if (!(await fs.lstat(root)).isDirectory()) throw new Error(`Invalid Harmony resource root: ${root}`)
  const rootNames = exact ? await fs.readdir(root) : []
  const files = []
  for (const [group, members] of Object.entries(groups)) {
    const directory = path.join(root, group)
    if (exact) {
      const spellings = rootNames.filter(name => name.toLowerCase() === group)
      if (spellings.length !== 1 || spellings[0] !== group) throw new Error(`Unexpected staged directory name: ${directory}`)
    }
    if (!(await fs.lstat(directory)).isDirectory()) throw new Error(`Invalid resource directory: ${directory}`)
    if (exact) {
      const names = await fs.readdir(directory)
      if (names.length !== Object.keys(members).length || names.some(name => !Object.hasOwn(members, name))) {
        throw new Error(`Unexpected staged members in ${directory}`)
      }
    }
    for (const [name, digest] of Object.entries(members)) {
      const file = path.join(directory, name)
      const stat = await fs.lstat(file)
      if (!stat.isFile()) throw new Error(`Expected a regular file: ${file}`)
      const bytes = await fs.readFile(file)
      if (createHash('sha256').update(bytes).digest('hex') !== digest) {
        throw new Error(`Harmony resource checksum mismatch: ${file}`)
      }
      const mode = group === 'hdc' && !name.endsWith('.exe') && !name.endsWith('.dll') ? 0o755 : 0o644
      if (exact && process.platform !== 'win32' && (mode & 0o111) && !(stat.mode & 0o100)) {
        throw new Error(`Missing execute permission: ${file}`)
      }
      files.push({ group, name, bytes, mode })
    }
  }
  return files
}

export async function stageHarmonyResources(source, output, groups) {
  // Validate both sets before replacing either generated directory. Write the exact bytes checked.
  const files = await readMembers(source, groups, false)
  for (const group of Object.keys(groups)) {
    const directory = path.join(output, group)
    await fs.rm(directory, { recursive: true, force: true })
    await fs.mkdir(directory)
  }
  for (const { group, name, bytes, mode } of files) {
    const file = path.join(output, group, name)
    await fs.writeFile(file, bytes, { flag: 'wx', mode })
    if (process.platform !== 'win32') await fs.chmod(file, mode)
  }
}

export async function verifyStagedHarmonyResources(root, groups) {
  await readMembers(root, groups, true)
}
