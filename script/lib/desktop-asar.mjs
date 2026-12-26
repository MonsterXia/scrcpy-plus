// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import asar from '@electron/asar'
import { excludedExts, FileMatcher } from 'app-builder-lib/out/fileMatcher.js'
import { createTransformer } from 'app-builder-lib/out/fileTransformer.js'
import { NodeModuleCopyHelper } from 'app-builder-lib/out/util/NodeModuleCopyHelper.js'

const notice = 'THIRD_PARTY_NOTICES.txt'
const usb = 'node_modules/usb'
const prebuild = { 'win32-x64': 'win32-x64', 'darwin-arm64': 'darwin-x64+arm64', 'darwin-x64': 'darwin-x64+arm64' }

async function filesUnder(directory) {
  assert.ok((await lstat(directory)).isDirectory(), 'Expected a directory: ' + directory)
  const entries = await readdir(directory, { recursive: true, withFileTypes: true })
  const files = []
  for (const entry of entries) {
    if (entry.isDirectory()) continue
    const file = path.join(entry.parentPath, entry.name)
    assert.ok(entry.isFile(), 'Unexpected link or special file: ' + file)
    files.push(path.relative(directory, file).split(path.sep).join('/'))
  }
  return files.sort()
}

// Use the locked packager's default file selection for each independently
// identified package. Check our product-specific exclusions separately.
export async function externalFiles(stage, directory, name, target) {
  const source = path.join(stage, directory)
  assert.ok((await lstat(source)).isDirectory(), 'Invalid external package: ' + directory)
  const helper = new NodeModuleCopyHelper(new FileMatcher(source, source, value => value), {
    appInfo: {}, config: {}, getWorkspaceRoot: () => stage,
  })
  const ignored = ['.o', '.obj', '.pdb', ...excludedExts.split(',').map(ext => '.' + ext)]
  if (target.startsWith('darwin-')) ignored.push('.dll', '.exe')
  const files = await helper.collectNodeModules({ name, dir: source }, ignored, path.normalize(directory))
  return files.map(file => path.relative(stage, file).split(path.sep).join('/')).filter(file => {
    if (directory !== usb) return true
    const member = file.slice(usb.length + 1)
    if (/^(test\/|libusb\/tests\/|libusb\/examples\/(ezusb\.[ch]|fxload\.c)$)/.test(member)) return false
    return !member.startsWith('prebuilds/') || member.startsWith('prebuilds/' + prebuild[target] + '/')
  })
}

// A dropped transitive package must still be detected if the deployment
// inventory and the installed ASAR both omit it. Account for npm hoisting.
function checkDependencies(lock, pin, directory, packages) {
  for (const name of Object.keys(pin.dependencies ?? {})) {
    if (Object.hasOwn(pin.optionalDependencies ?? {}, name)) continue
    let parent = directory
    let key = path.posix.join(parent, 'node_modules', name)
    while (!lock[key] && parent) {
      parent = parent.slice(0, Math.max(0, parent.lastIndexOf('/node_modules/')))
      key = path.posix.join(parent, 'node_modules', name)
    }
    assert.ok(lock[key] && packages.has(key),
      `Missing external dependency ${key}@${lock[key]?.version ?? pin.dependencies[name]} required by ${directory || 'desktop'}`)
  }
}

async function stagedFiles({ root, stage, target, packages }) {
  const expected = new Set(['package.json', 'LICENSE', notice, 'main/index.js', 'preload/index.js', 'renderer/index.html',
    'cli/index.cjs', 'cli/mcp.cjs', 'cli/THIRD_PARTY_LICENSES.txt'])
  for (const entry of ['main', 'preload', 'renderer']) {
    for (const file of await filesUnder(path.join(stage, entry))) expected.add(entry + '/' + file)
  }
  const lock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8')).packages
  const external = new Set(packages)
  assert.equal(external.size, packages.length, 'Duplicate external package')
  for (const directory of ['', ...packages]) {
    if (directory) assert.match(directory + '/', /^(?:node_modules\/(?:@[\w.-]+\/)?[\w-][\w.-]*\/)+$/)
    const metadata = path.join(stage, directory, 'package.json')
    const pkg = JSON.parse(await readFile(metadata, 'utf8'))
    const pin = lock[directory]?.link ? lock[lock[directory].resolved] : lock[directory]
    const name = pin?.name ?? directory.split('node_modules/').at(-1)
    assert.ok(pin?.version && pkg.version === pin.version && pkg.name === name,
      `Unexpected staged ${pkg.name}@${pkg.version} at ${metadata}, expected ${pin?.version ?? 'lock entry'}`)
    checkDependencies(lock, pin, directory, external)
    if (!directory) {
      assert.ok(pkg.license === 'MIT' && pin.license === 'MIT', 'Desktop package license must match the MIT lock entry')
      continue
    }
    expected.add(directory + '/package.json')
    for (const file of await externalFiles(stage, directory, pkg.name, target)) expected.add(file)
    if (directory === usb) expected.add(usb + '/prebuilds/' + prebuild[target] + '/node.napi.node')
  }
  return expected
}

// electron-builder signs unpacked Mach-O bindings after creating the archive.
// Its ASAR header retains the input digest. Compare the actual signed file
// against the app produced by that build as well as verifying the signature.
async function verifySignedBinding({ root, stage, resources, target }, file, installed) {
  assert.equal(process.platform, 'darwin', 'Cannot verify a changed macOS binding: ' + file)
  const pkg = JSON.parse(await readFile(path.join(stage, 'package.json'), 'utf8'))
  const output = process.env.SCRCPY_PLUS_PACK_OUTPUT || path.join(root, 'release', pkg.version)
  const app = path.join(output, target === 'darwin-arm64' ? 'mac-arm64' : 'mac', pkg.productName + '.app')
  const relative = path.join('app.asar.unpacked', file)
  const signed = await readFile(path.join(app, 'Contents/Resources', relative))
  assert.ok(signed.equals(installed), 'Installed signed binding differs from build: ' + file)
  execFileSync('/usr/bin/codesign', ['--verify', '--strict', '--all-architectures', path.join(resources, relative)], { timeout: 30000 })
}

function compareMembers(expected, actual, label) {
  for (const file of expected) assert.ok(actual.has(file), 'Missing ' + label + ' file: ' + file)
  for (const file of actual) assert.ok(expected.has(file), 'Unexpected ' + label + ' file: ' + file)
}

export async function inspectDesktopAsar(options) {
  const { root, stage, resources, target } = options
  assert.ok(Object.hasOwn(prebuild, target), 'Unsupported desktop target: ' + target)
  const expected = await stagedFiles(options)
  const archive = path.join(resources, 'app.asar')
  const loose = archive + '.unpacked'
  assert.ok((await lstat(archive)).isFile(), 'Expected a regular app.asar')
  asar.uncache(archive)
  const members = new Map()
  const unpacked = []
  for (const entry of asar.listPackage(archive)) {
    const file = entry.slice(1).split(path.sep).join('/')
    const stat = asar.statFile(archive, entry.slice(1), false)
    assert.ok(!('link' in stat), 'Unexpected ASAR link: ' + file)
    if ('files' in stat) continue
    assert.ok(!members.has(file), 'Duplicate ASAR member: ' + file)
    members.set(file, stat)
    if (stat.unpacked) {
      assert.ok(file.startsWith('node_modules/'), 'Expected inside app.asar: ' + file)
      unpacked.push(file)
    }
    if (file.endsWith('.node')) assert.ok(stat.unpacked, 'Expected unpacked binding: ' + file)
  }
  compareMembers(expected, new Set(members.keys()), 'ASAR')
  const physical = await filesUnder(loose).catch(error => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  compareMembers(new Set(unpacked), new Set(physical), 'app.asar.unpacked')

  const transform = createTransformer(stage, {})
  let notices
  for (const [file, header] of members) {
    const input = path.join(stage, file)
    assert.ok((await lstat(input)).isFile(), 'Expected regular staged file: ' + file)
    const before = await readFile(input)
    const installed = header.unpacked ? await readFile(path.join(loose, file))
      : asar.extractFile(archive, path.normalize(file), false)
    const signed = target.startsWith('darwin-') && file.endsWith('.node')
    const archived = signed ? before : installed
    assert.equal(header.size, archived.length, 'Wrong ASAR size: ' + file)
    assert.equal(header.integrity?.hash, createHash('sha256').update(archived).digest('hex'), 'Wrong ASAR digest: ' + file)
    if (file === notice) notices = installed
    if (file === 'LICENSE') {
      const original = await readFile(path.join(root, 'LICENSES/MIT.txt'))
      assert.ok(installed.equals(original), 'Desktop LICENSE differs from original')
    }
    if (installed.equals(before)) continue
    if (file === 'package.json' || file.endsWith('/package.json')) {
      const cleaned = await transform(input)
      if (cleaned && installed.equals(Buffer.from(cleaned))) continue
    }
    if (signed) {
      await verifySignedBinding(options, file, installed)
      continue
    }
    assert.fail('Installed file differs from staging: ' + file)
  }
  return { notices, files: [...members.keys()].sort(), unpacked: unpacked.sort() }
}
