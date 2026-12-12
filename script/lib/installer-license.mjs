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

const streamLibraries = new Map([
  ['libios_usb_stream.dylib', { platform: 'darwin', arch: 'arm64', target: 'aarch64-apple-darwin' }],
  ['ios_usb_stream.dll', { platform: 'win32', arch: 'x64', target: 'x86_64-pc-windows-msvc' }],
])

function recordStreamLibrary(name, streams) {
  const stream = streamLibraries.get(name.toLowerCase())
  if (stream) streams.add(stream)
}

function checkPayloadName(name, blockers) {
  const component = name.toLowerCase()
  const distribution = component.replace(/-[\d.]+\.dist-info$/, '').replaceAll('-', '_')
  if (unresolvedMetadata.has(component)) blockers.add(component)
  if (restrictedPython.has(distribution)) blockers.add(distribution)
  if (/^libx26[45](?:[-.]|$)/.test(component)) blockers.add(component)
}

async function checkStagedPayload(directory, entries, blockers, streams) {
  for (const entry of entries) {
    checkPayloadName(entry.name, blockers)
    // extraResources copies links as links, including directory junctions.
    if (entry.isDirectory()) {
      const child = path.join(directory, entry.name)
      await checkStagedPayload(child, await readdir(child, { withFileTypes: true }), blockers, streams)
    } else recordStreamLibrary(entry.name, streams)
  }
}

async function readNotices(helperDirectory) {
  try {
    const text = await readFile(path.join(helperDirectory, 'THIRD_PARTY_NOTICES.txt'), 'utf8')
    return text.replaceAll('\r\n', '\n')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return ''
  }
}

function checkUsbStream(notices, streams, manifest, blockers) {
  // A stale declaration anywhere in the file conflicts with the shipped root.
  // Count even malformed entries, then require the exact reviewed line.
  const roots = [...notices.matchAll(/^[^\S\r\n]*scrcpy-plus-ios-usb-stream(?![\w-]).*$/gmi)]
  const sections = [...notices.matchAll(/^[^\S\r\n]*Rust USB stream dependencies\b.*$/gmi)]
  const [stream] = streams
  if (streams.size === 1 && (manifest.platform === undefined || manifest.platform === stream.platform) &&
      (manifest.arch === undefined || manifest.arch === stream.arch) &&
      roots.length === 1 && roots[0][0] === 'scrcpy-plus-ios-usb-stream 0.1.0 — MIT' &&
      sections.length === 1 && sections[0][0] === `Rust USB stream dependencies (${stream.target})` &&
      roots[0].index < sections[0].index) return

  blockers.add('iOS USB stream license declaration missing, ambiguous or mismatched')
  for (const [line] of roots) {
    const old = line.trim().match(/^scrcpy-plus-ios-usb-stream ([\w.+-]+) — (A?GPL-[\w.+-]+)$/i)
    if (old) blockers.add(`scrcpy-plus-ios-usb-stream ${old[1]} (${old[2]})`)
  }
}

function checkSigner(notices, blockers) {
  // build-ios-provisioning writes one Cargo metadata header per crate here.
  const rust = notices.split('\nRust signing component dependencies\n')[1]?.split('\nWDA\n')[0]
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
  const streams = new Set()
  for (const { file, type } of usb.files) {
    const components = file.split(/[\\/]/)
    for (const component of components) checkPayloadName(component, blockers)
    if (type !== 'directory') recordStreamLibrary(components.at(-1), streams)
  }
  await checkStagedPayload(helper, staged, blockers, streams)
  const isSigner = name => /^ios-sign(?:\.exe)?$/i.test(name)
  const signer = staged.some(entry => isSigner(entry.name)) || usb.files.some(({ file }) => isSigner(file))
  if (signer || streams.size) {
    const notices = await readNotices(helper)
    if (signer) checkSigner(notices, blockers)
    if (streams.size) checkUsbStream(notices, streams, usb, blockers)
  }
  if (blockers.size) throw new Error('Installer license migration pending: ' + [...blockers].join(', '))
}
