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

function checkPayloadName(name, blockers) {
  const component = name.toLowerCase()
  const distribution = component.replace(/-[\d.]+\.dist-info$/, '').replaceAll('-', '_')
  if (unresolvedMetadata.has(component)) blockers.add(component)
  if (restrictedPython.has(distribution)) blockers.add(distribution)
  if (/^libx26[45](?:[-.]|$)/.test(component)) blockers.add(component)
}

async function checkStagedPayload(directory, entries, blockers) {
  for (const entry of entries) {
    checkPayloadName(entry.name, blockers)
    // extraResources copies links as links, including directory junctions.
    if (entry.isDirectory()) {
      const child = path.join(directory, entry.name)
      await checkStagedPayload(child, await readdir(child, { withFileTypes: true }), blockers)
    }
  }
}

async function checkSigner(helperDirectory, staged, manifest, blockers) {
  const isSigner = name => /^ios-sign(?:\.exe)?$/i.test(name)
  if (!staged.some(entry => isSigner(entry.name)) && !manifest.files.some(({ file }) => isSigner(file))) return

  let notices
  try {
    notices = await readFile(path.join(helperDirectory, 'THIRD_PARTY_NOTICES.txt'), 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  // build-ios-provisioning writes one Cargo metadata header per crate here.
  const rust = notices?.replaceAll('\r\n', '\n').split('\nRust signing component dependencies\n')[1]?.split('\nWDA\n')[0]
  const entries = [...(rust || '').matchAll(/^scrcpy-plus-ios-sign ([\w.+-]+) — ([^\n]*)$/gm)]
  let license = entries[0]?.[2].trim()
  while (license?.startsWith('(') && license.endsWith(')')) license = license.slice(1, -1).trim()
  if (entries.length !== 1 || !license || license === 'see included license') {
    blockers.add('iOS signer license declaration missing or ambiguous')
    return
  }
  const [, version] = entries[0]
  // This preflight reports the confirmed signer blocker. Review alternate terms
  // and any replacement signer with the release's other provenance evidence.
  if (/^(?:A?GPL)-[123]\.0(?:-only|-or-later|\+)?$/.test(license)) {
    blockers.add(`scrcpy-plus-ios-sign ${version} (${license})`)
  }
}

export async function checkInstallerLicense(directory) {
  const readJson = async file => JSON.parse(await readFile(path.join(directory, file), 'utf8'))
  const pkg = await readJson('package.json')
  const backends = await readJson('resources/platform-backends.json')
  const usb = await readJson('resources/ios-provisioning/manifest.json')
  const blockers = new Set()
  if (pkg.license !== 'MIT') blockers.add(`desktop (${pkg.license})`)
  const resources = await readdir(path.join(directory, 'resources'))
  if ('airplay' in backends || resources.some(name => name.toLowerCase() === 'airplay')) blockers.add('UxPlay / PlayFair')
  const helper = path.join(directory, 'resources/ios-provisioning')
  const staged = await readdir(helper, { withFileTypes: true })
  await checkSigner(helper, staged, usb, blockers)
  for (const { file } of usb.files) {
    for (const component of file.split(/[\\/]/)) checkPayloadName(component, blockers)
  }
  await checkStagedPayload(helper, staged, blockers)
  if (blockers.size) throw new Error('Installer license migration pending: ' + [...blockers].join(', '))
}
