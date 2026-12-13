// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractPinnedMembers } from './pinned-zip.mjs'

const repository = fileURLToPath(new URL('../../', import.meta.url))

export async function hostUsbInputs(target, workspace = repository) {
  const directory = path.join(workspace, 'vendor/harmony-host/libusb')
  const manifest = JSON.parse(await fs.readFile(path.join(directory, 'manifest.json'), 'utf8'))
  const library = manifest.targets[target]
  if (!library) throw new Error(`No rebuilt libusb for ${target}`)
  // Only the SDK library may be replaced. Never let a material name move HDC
  // itself out of the native audit and into the separate USB check.
  const filename = target === 'win-x64' ? 'libusb_shared.dll' : 'libusb_shared.dylib'
  const materials = ['libusb-README.md', 'libusb-source.zip', 'rebuild-libusb.py']
  if (Object.keys(library).length !== 1 || !Object.hasOwn(library, filename) ||
      Object.keys(manifest.materials).length !== materials.length ||
      !materials.every(name => Object.hasOwn(manifest.materials, name))) {
    throw new Error(`Unexpected rebuilt libusb inputs for ${target}`)
  }
  return Object.entries({ ...library, ...manifest.materials }).map(([name, sha256]) => ({
    name, sha256, source: path.join(directory, Object.hasOwn(library, name) ? target : '', name),
  }))
}

// Both host libraries use the same COPYING. Check the HDC section separately
// and tie its contents to the source ZIP delivered with the rebuilt library.
export async function inspectHostUsbNotices(directory, notices) {
  const source = await fs.readFile(path.join(directory, 'libusb-source.zip'))
  const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
  const wanted = new Map()
  for (const name of ['AUTHORS', 'COPYING']) {
    const bytes = await fs.readFile(path.join(repository, 'vendor/harmony-host/libusb-' + name))
    wanted.set(name, { file: name, size: bytes.length, sha256: sha256(bytes) })
  }
  const [authors, license] = extractPinnedMembers(source, wanted)
  const sections = notices.split('\n\n' + '='.repeat(72) + '\n\n')
    .filter(part => part.startsWith('HDC host USB library (hdc/libusb_shared.dll or hdc/libusb_shared.dylib)\n'))
  if (sections.length !== 1 || !sections[0].includes('libusb 1.0.26 — LGPL-2.1-or-later\n') ||
      !sections[0].endsWith('\n\n' + authors.bytes + '\n' + license.bytes)) {
    throw new Error('Missing, duplicate or different HDC libusb notice')
  }
  return { sourceSha256: sha256(source), authorsSha256: sha256(authors.bytes), licenseSha256: sha256(license.bytes) }
}

export async function installHostUsb(directory, target) {
  for (const { name, sha256, source } of await hostUsbInputs(target)) {
    const bytes = await fs.readFile(source)
    if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
      throw new Error(`Rebuilt libusb input checksum mismatch: ${source}`)
    }
    // Both callers operate on a private staging directory. Replace any old inode.
    const output = path.join(directory, name)
    await fs.rm(output, { force: true })
    await fs.writeFile(output, bytes, { flag: 'wx', mode: name.endsWith('.dylib') ? 0o755 : 0o644 })
  }
}

export async function installMacPackageUsb({ appOutDir, electronPlatformName, packager, arch }) {
  if (electronPlatformName !== 'darwin') return
  // electron-builder supplies builder-util's Arch enum (not the Node.js architecture string).
  const { Arch } = await import('builder-util')
  const target = 'mac-' + Arch[arch]
  const directory = path.join(appOutDir, packager.appInfo.productFilename + '.app', 'Contents/Resources/hdc')
  await installHostUsb(directory, target)
}
