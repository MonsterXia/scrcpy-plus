// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { harmonyMembers } from './lib/harmony-host-resources.mjs'
import { isReviewedHarmonyRelease } from './lib/harmony-redistribution.mjs'
import { hostUsbInputs } from './lib/host-libusb.mjs'
import { deviceArchives } from './resources.mjs'

const repository = fileURLToPath(new URL('../', import.meta.url))
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const usage = 'Usage: node script/audit-harmony-native.mjs <resources> <darwin-arm64|darwin-x64|win32-x64> [--signed-hdc <original-hdc>]'

// Only the pinned original determines the offsets. Reconstruct the prefix
// expected after signing, including the entire non-signature part of __LINKEDIT.
export function compareSignedHdc(original, installed) {
  assert.equal(original.readUInt32LE(0), 0xfeedfacf, 'Expected thin 64-bit Mach-O')
  let linkedit, signature
  let offset = 32
  for (let i = 0; i < original.readUInt32LE(16); i++) {
    const cmd = original.readUInt32LE(offset)
    const size = original.readUInt32LE(offset + 4)
    assert.ok(size >= 8 && offset + size <= original.length, 'Invalid load command')
    if (cmd === 0x19 && original.toString('latin1', offset + 8, offset + 24).replace(/\0+$/, '') === '__LINKEDIT') {
      assert.ok(!linkedit && size >= 72, 'Invalid __LINKEDIT')
      linkedit = offset
    }
    if (cmd === 0x1d) {
      assert.ok(!signature && size === 16, 'Invalid LC_CODE_SIGNATURE')
      signature = offset
    }
    offset += size
  }
  assert.ok(linkedit && signature && offset === 32 + original.readUInt32LE(20), 'Missing Mach-O signing metadata')
  const start = Number(original.readBigUInt64LE(linkedit + 40))
  const end = original.readUInt32LE(signature + 8)
  assert.ok(offset <= start && start < end && installed.length > end, 'Invalid signature extent')
  assert.equal(start + Number(original.readBigUInt64LE(linkedit + 48)), original.length)
  assert.equal(end + original.readUInt32LE(signature + 12), original.length)

  const expected = Buffer.from(original.subarray(0, end))
  const length = installed.length - start
  const aligned = (size, page) => BigInt(Math.ceil(size / page) * page)
  // The Intel SDK also uses 16 KiB pages. Re-signing it can switch to 4 KiB.
  const intel = original.readUInt32LE(4) === 0x01000007
  const sdkWide = original.readBigUInt64LE(linkedit + 32) === aligned(original.length - start, 16384)
  const keptWide = sdkWide && installed.readBigUInt64LE(linkedit + 32) === aligned(length, 16384)
  expected.writeBigUInt64LE(aligned(length, intel && !keptWide ? 4096 : 16384), linkedit + 32)
  expected.writeBigUInt64LE(BigInt(length), linkedit + 48)
  expected.writeUInt32LE(installed.length - end, signature + 12)
  assert.ok(expected.equals(installed.subarray(0, end)), 'HDC differs outside its signature')
  return end
}

async function readRegular(file) {
  const stat = await lstat(file)
  assert.ok(stat.isFile(), 'Expected a regular file')
  assert.ok(stat.size <= 16 * 1024 * 1024, 'Resource exceeds 16 MiB')
  return readFile(file)
}

async function loadPins(workspace, target, signed) {
  const [platform, arch] = target.split('-')
  const [hdc, sdk] = deviceArchives(platform, arch)
  const groups = await harmonyMembers(workspace, platform, arch)
  assert.ok(groups.hdc[platform === 'win32' ? 'hdc.exe' : 'hdc'], 'Missing HDC pin')
  assert.ok(Object.keys(groups.uitestkit_sdk).some(name => name.endsWith('.so')), 'Missing Hypium pin')
  const video = path.join(workspace, 'vendor/native-video')
  const manifest = JSON.parse(await readFile(path.join(video, 'manifest.json'), 'utf8'))
  const archivePins = {
    hdc, uitestkit_sdk: sdk,
    'native-video': manifest.wheel,
    'native-video-sdk': { url: manifest.url, sha256: manifest.sha256, size: manifest.size },
  }
  const separateLibusbCheck = []
  // Rebuilt libusb and its materials have their own installed-package check.
  // Account for their names and types without attributing them to the HDC ZIP.
  if (signed || platform === 'win32') {
    for (const { name, sha256 } of await hostUsbInputs(hdc.target, workspace)) {
      // The expected layout changes after the macOS afterPack hook.
      groups.hdc[name] = sha256
      separateLibusbCheck.push('hdc/' + name)
    }
  }
  const libraries = new Map(manifest.libraries.map(item => [item.file, item]))
  assert.ok(libraries.size && libraries.size === manifest.libraries.length, 'Missing or duplicate video pins')
  return { groups, libraries, archivePins, separateLibusbCheck }
}

export async function auditHarmonyNative(resources, target, { originalHdc, workspace = repository } = {}) {
  assert.ok(resources && ['darwin-arm64', 'darwin-x64', 'win32-x64'].includes(target), usage)
  assert.ok(!originalHdc || target.startsWith('darwin-'), usage)
  const { groups, libraries, archivePins, separateLibusbCheck } = await loadPins(workspace, target, !!originalHdc)
  const original = originalHdc ? await readRegular(originalHdc) : undefined
  const files = []
  const problems = []
  const root = path.resolve(resources)
  assert.ok((await lstat(root)).isDirectory(), 'Expected a resource directory')
  const roots = await readdir(root, { withFileTypes: true })
  for (const [group, pins] of Object.entries(groups)) {
    const matches = roots.filter(entry => entry.name.toLowerCase() === group)
    if (matches.length !== 1 || matches[0].name !== group || !matches[0].isDirectory()) {
      problems.push({ path: group, reason: 'Missing, redirected or ambiguous directory' })
      continue
    }
    let names
    try {
      names = await readdir(path.join(root, group))
    } catch (error) {
      problems.push({ path: group, reason: error.message })
      continue
    }
    for (const name of names.sort()) {
      if (!Object.hasOwn(pins, name)) problems.push({ path: group + '/' + name, reason: 'Unexpected member' })
    }
    for (const [name, expectedSha256] of Object.entries(pins)) {
      const relative = group + '/' + name
      const file = path.join(root, relative)
      try {
        assert.ok(names.includes(name), 'Missing member')
        if (separateLibusbCheck.includes(relative)) {
          assert.ok((await lstat(file)).isFile(), 'Expected a regular file')
          continue
        }
        const library = group === 'native-video' && libraries.get(name)
        const source = group === 'hdc' ? 'toolchains/' + name :
          group === 'uitestkit_sdk' ? archivePins[group].sourcePaths[name] :
          library ? archivePins['native-video'].prefix + name : 'vendor/' + relative
        const bytes = await readRegular(file)
        const record = { path: relative, source, expectedSha256, size: bytes.length, sha256: sha256(bytes) }
        if (library) record.sdkSource = library.entry
        files.push(record)
        if (library) assert.equal(bytes.length, library.size, 'Video library size mismatch')
        if (relative === 'hdc/hdc' && original) {
          assert.equal(sha256(original), expectedSha256, 'Original HDC does not match the pinned archive member')
          record.signatureOffset = compareSignedHdc(original, bytes)
          assert.equal(process.platform, 'darwin', 'Signed HDC verification requires macOS')
          execFileSync('/usr/bin/codesign', ['--verify', '--strict', file], { timeout: 30000, stdio: 'pipe' })
          record.match = 'signed-content'
        } else {
          assert.equal(record.sha256, expectedSha256, 'SHA-256 mismatch')
          record.match = 'exact'
        }
      } catch (error) {
        problems.push({ path: relative, reason: error.message })
      }
    }
  }
  // Unsigned macOS staging still has SDK libusb 1.0.28. Only the delivery
  // layout with the separate rebuild qualifies for the project confirmation.
  const confirmed = !problems.length && separateLibusbCheck.length > 0 &&
    await isReviewedHarmonyRelease(workspace, archivePins.hdc, archivePins.uitestkit_sdk)
  return {
    target, archivePins, files, separateLibusbCheck,
    redistribution: confirmed ? 'maintainer-confirmed' : 'unverified',
    redistributionScope: 'HDC including static components, Hypium and six video libraries including embedded components. Check rebuilt libusb separately.',
    problems, ok: !problems.length,
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [resources, target, ...args] = process.argv.slice(2)
    assert.ok(!args.length || (args.length === 2 && args[0] === '--signed-hdc' && args[1]), usage)
    const report = await auditHarmonyNative(resources, target, { originalHdc: args[1] })
    console.log(JSON.stringify(report, null, 2))
    if (!report.ok) process.exitCode = 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = 2
  }
}
