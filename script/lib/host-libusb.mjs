// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repository = fileURLToPath(new URL('../../', import.meta.url))

export async function hostUsbInputs(target, workspace = repository) {
  const directory = path.join(workspace, 'vendor/harmony-host/libusb')
  const manifest = JSON.parse(await fs.readFile(path.join(directory, 'manifest.json'), 'utf8'))
  const library = manifest.targets[target]
  if (!library) throw new Error(`No rebuilt libusb for ${target}`)
  return Object.entries({ ...library, ...manifest.materials }).map(([name, sha256]) => ({
    name, sha256, source: path.join(directory, Object.hasOwn(library, name) ? target : '', name),
  }))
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
