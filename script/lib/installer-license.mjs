// SPDX-License-Identifier: MIT
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

// Frozen payloads observed in the v1.0.5-dev.5 installers. A replacement
// dependency still needs its own source and binary review.
const restrictedPython = new Set([
  'developer_disk_image', 'ioregistry', 'ipsw_parser', 'opack2', 'pmd_net_addr',
  'pmd_net_proto', 'pmd_pytcp', 'pycrashreport', 'pygnuutils', 'pyiosbackup', 'pymobiledevice3',
])

// Conflicting declarations in these exact wheel releases remain unresolved.
const unresolvedMetadata = new Set([
  'remotezip2-0.0.2.dist-info', 'pytun_pmd3-3.0.3.dist-info',
])

export async function checkInstallerLicense(directory) {
  const readJson = async file => JSON.parse(await readFile(path.join(directory, file), 'utf8'))
  const pkg = await readJson('package.json')
  const backends = await readJson('resources/platform-backends.json')
  const usb = await readJson('resources/ios-provisioning/manifest.json')
  const blockers = new Set()
  if (pkg.license !== 'MIT') blockers.add(`desktop (${pkg.license})`)
  const resources = await readdir(path.join(directory, 'resources'))
  if ('airplay' in backends || resources.some(name => name.toLowerCase() === 'airplay')) blockers.add('UxPlay / PlayFair')
  for (const { file } of usb.files) {
    for (const component of file.toLowerCase().split(/[\\/]/)) {
      const distribution = component.replace(/-[\d.]+\.dist-info$/, '').replaceAll('-', '_')
      if (unresolvedMetadata.has(component)) blockers.add(component)
      if (restrictedPython.has(distribution)) blockers.add(distribution)
      if (/^libx26[45](?:[-.]|$)/.test(component)) blockers.add(component)
    }
  }
  if (blockers.size) throw new Error('Installer license migration pending: ' + [...blockers].join(', '))
}
