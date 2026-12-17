// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { lstat, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { inspectDesktopAsar } from './desktop-asar.mjs'
import { inspectAndroidUsbSources } from './android-usb-sources.mjs'
import { desktopInventory, digest, readJson } from './desktop-inventory.mjs'
import { desktopMaterials, materialPins, verifyMaterials } from './desktop-materials.mjs'
import { deviceArchives } from '../resources.mjs'
import { isReviewedHarmonyRelease } from './harmony-redistribution.mjs'

const separator = '\n\n' + '='.repeat(72) + '\n\n'

// Read the Vite evidence, deployed packages, reviewed text hashes and original
// files anew. Neither the notice writer nor its grouping is used as an oracle.
export function verifySections(notices, records) {
  const sections = notices.split(separator)
  const matched = new Set()
  for (const { pkg, texts } of records) {
    const heading = pkg.name + ' ' + pkg.version
    const label = heading + ' from ' + pkg.directory
    const matches = sections.filter(section => section.startsWith(heading + '\n') &&
      section.split('\n').some(line => line.startsWith('Inputs: ') && line.slice(8).split(', ').includes(pkg.directory)))
    assert.equal(matches.length, 1, 'Missing or duplicate desktop component: ' + label)
    const section = matches[0]
    matched.add(section)
    assert.ok(section.startsWith(heading + '\n' + pkg.source + '\n'), 'Wrong source: ' + label)
    assert.ok(section.includes('\nLicense: ' + pkg.license + '\n'), 'Wrong license: ' + label)
    const via = section.split('\n').find(line => line.startsWith('Delivered via: '))?.slice(15).split(', ')
    for (const entry of pkg.via) assert.ok(via?.includes(entry), 'Missing ' + entry + ' for ' + label)
    if (pkg.modifications) assert.ok(section.includes(pkg.modifications), 'Missing modifications: ' + label)
    for (const [file, text] of Object.entries(texts)) {
      assert.ok(section.includes(file) && section.includes(text), label + ': missing or changed original ' + file)
    }
  }
  for (const section of sections) {
    if (section.includes('\nDelivered via: ')) assert.ok(matched.has(section), 'Unexpected desktop notice: ' + section.split('\n')[0])
  }
}

async function verifyCredits(root, target, notices) {
  const original = file => readFile(path.join(root, file), 'utf8')
  const sections = notices.split(separator)
  assert.ok(sections[0].startsWith('Scrcpy Plus desktop application — MIT\n') &&
    sections[0].includes('The accompanying LICENSE covers original Scrcpy Plus work.') &&
    sections[0].includes('Third-party materials retain their own terms.') &&
    sections[0].includes('Earlier releases retain the licenses distributed with them.') &&
    !notices.includes('The desktop distribution remains under AGPL-3.0'), 'Desktop license notice missing or inconsistent')
  const implementation = sections.filter(part => part.includes('Scrcpy Plus shared Electron preload'))
  assert.equal(implementation.length, 1, 'Missing or duplicate implementation credits')
  const mit = await original('LICENSES/MIT.txt')
  for (const text of [mit, 'src/main/lib/updaterLazy.ts',
    'Original contributions by Zzzzzzzjk (MonsterXia/scrcpy-plus #87 and #109) are licensed under MIT.',
    'Third-party materials in these pull requests retain their own terms.']) {
    assert.ok(implementation[0].includes(text), 'Missing Scrcpy Plus MIT credit: ' + text.slice(0, 64))
  }
  const echo = sections.filter(part => part.startsWith('Historical attribution — Echo by surunzi (AGPL-3.0)\n'))
  const agpl = await original('LICENSES/AGPL-3.0.txt')
  assert.ok(echo.length === 1 && echo[0].includes('https://github.com/liriliri/echo/commit/2b1439ff9c97f7ae5e51b26fadac2ff7bfd7512b') &&
    agpl.trim() && echo[0].includes(agpl), 'Echo attribution or original license missing')
  for (const item of readJson(root, 'vendor/manifest.json').sharedSources) {
    assert.ok(notices.includes(item.path + '\n' + item.repository + '\nSource commit: ' + item.commit + '\n' + item.license),
      'Shared source attribution missing: ' + item.path)
  }
  assert.ok(notices.includes('Desktop delivery ' + target + '\n') && notices.includes('src/renderer/icon/LICENSE'), 'Missing desktop or icon credit')
  assert.equal((await original('src/renderer/icon/LICENSE')).replaceAll('\r\n', '\n'), mit, 'UI icon license no longer matches implementation MIT')
  const windows = target.startsWith('win32-')
  for (const file of ['scrcpy-server/LICENSE', 'scrcpy-server/ATTRIBUTION.txt',
    'harmony-host/libusb-AUTHORS', 'harmony-host/libusb-COPYING']) {
    const text = await original('vendor/' + file)
    assert.ok(text.trim() && notices.includes(text), 'Missing platform notice: ' + file)
  }
  const [hdc, agent] = deviceArchives(...target.split('-'))
  const sdk = readJson(root, 'vendor/harmony-host/sdk.json')
  const members = readJson(root, 'vendor/harmony-host/members.json')
  const video = readJson(root, 'vendor/native-video/manifest.json')
  const reviewed = await isReviewedHarmonyRelease(root, hdc, agent)
  // A digest elsewhere in the file cannot establish which component it covers.
  async function checkGroup(heading, permission, pending, files, inputs) {
    const matches = sections.filter(item => item.includes(heading))
    assert.equal(matches.length, 1, 'Missing or duplicate attribution for ' + heading)
    // Reject a stale confirmation even when the new pending statement is also present.
    const prefix = 'The Scrcpy Plus maintainer separately confirmed permission to '
    const statements = matches[0].split('\n').map(line => line.trim())
      .filter(line => line.startsWith(prefix) || line === pending)
    assert.deepEqual(statements, [reviewed ? prefix + permission : pending], 'Invalid distribution scope for ' + heading)
    for (const file of files) {
      const text = await original('vendor/' + file)
      assert.ok(text.trim() && matches[0].includes(text), 'Missing platform notice: ' + file)
    }
    for (const input of inputs) {
      assert.ok(matches[0].includes(input), 'Missing platform reference: ' + input)
    }
    return matches[0]
  }
  const host = await checkGroup('OpenHarmony Device Connector (HDC) — ' + hdc.target,
    'distribute the extracted HDC with its static components, replace libusb and re-sign HDC on macOS.',
    'Redistribution and re-signing rights remain unverified for the extracted SDK components.',
    ['harmony-host/sdk-notices.txt', 'harmony-host/hdc-sdk-reference-notices.txt', 'harmony-host/hdc-reference-notices.txt'],
    ['OpenHarmony SDK Toolchains ' + sdk.version, 'HDC ' + sdk.hdcVersion, hdc.url, hdc.sha256, hdc.noticeSha256,
      ...Object.entries(members[hdc.sha256]).map(([name, hash]) => 'toolchains/' + name +
        (name.startsWith('libusb') ? ' SDK' : '') + ' input SHA-256 ' + hash)])
  const threads = await original('vendor/harmony-host/hdc-winpthreads-reference.txt')
  assert.equal((windows ? host : notices).includes(threads), windows, 'Wrong Windows threading attribution for ' + target)
  await checkGroup(`Hypium UITest device agent ${agent.version} (ARM64)`,
    'extract and ship this agent with its embedded components, rename it, copy it to user devices and load it.',
    'Permission to redistribute this build and copy it to devices remains unverified.',
    ['harmony-host/hypium-cjson-LICENSE'], [agent.url, agent.sha256, '/data/local/tmp/agent.so',
      ...Object.entries(members[agent.sha256]).map(([name, hash]) => 'uitestkit_sdk/' + name + ' SHA-256 ' + hash)])
  await checkGroup('HOScrcpy project LICENSE',
    'extract and ship these six libraries with their embedded components, rename them, copy them to user devices and load them.',
    'Permission for the video libraries, embedded components and deployment to devices remains unverified.',
    ['native-video/LICENSE', 'native-video/README.md', 'native-video/xdevice-devicetest-LICENSE',
      'native-video/embedded-reference-notices.txt', 'native-video/hoscrcpy-musl-COPYRIGHT'],
    [video.url, video.sha256, video.wheel.url, video.wheel.sha256, '/data/local/tmp/scrcpy_harmony_<session>.so',
      'Hypium and the six video libraries: crti.s, crtn.s and crtbrand.s.',
      'crt/linux/crtplus.c — Copyright (c) 2022 Huawei Device Co., Ltd.',
      ...video.libraries.map(item => 'native-video/' + item.file + ' SHA-256 ' + item.sha256)])
}

// Native executables have dedicated installation audits (including post-sign
// checks). Bind the loose, unchanged distribution materials to this build.
async function copyInventory(root, stage, target, resources) {
  const base = path.join(stage, 'resources')
  const expected = ['android', 'android-usb-NOTICE.txt', 'android-usb-source.tar.gz', 'hdc', 'ios-provisioning',
    'native-video', 'platform-backends.json', 'uitestkit_sdk']
  assert.deepEqual((await readdir(base)).sort(), expected, 'Unknown or missing staged resources')
  const kit = await inspectAndroidUsbSources(base)
  if (resources) assert.deepEqual(await inspectAndroidUsbSources(resources), kit, 'Installed USB source kit differs')
  const copies = {
    'android-usb-NOTICE.txt': kit.noticeSha256,
    'android-usb-source.tar.gz': kit.archiveSha256,
  }
  async function compare(file, source, staged = path.join(base, file)) {
    const bytes = await readFile(path.join(source, file))
    assert.ok(bytes.length && (await lstat(staged)).isFile() && bytes.equals(await readFile(staged)), 'Invalid staged copy: ' + file)
    if (resources) {
      const installed = path.join(resources, file)
      assert.ok((await lstat(installed)).isFile() && bytes.equals(await readFile(installed)), 'Installed resource differs: ' + file)
    }
    copies[file] = digest(bytes)
  }
  for (const file of ['android/LICENSE', 'android/SOURCE.json', 'platform-backends.json',
    'uitestkit_sdk/xdevice-devicetest-LICENSE', 'ios-provisioning/THIRD_PARTY_NOTICES.txt']) {
    await compare(file, path.join(root, 'resources'))
  }
  for (const name of ['LICENSE', 'xdevice-devicetest-LICENSE', 'README.md', 'manifest.json']) {
    await compare('native-video/' + name, path.join(root, 'vendor'))
  }
  if (target.startsWith('darwin-')) {
    for (const name of ['Assets.car', 'icon.icns']) {
      await compare(name, path.join(root, 'build/mac-icon'), path.join(stage, 'build/mac-icon', name))
    }
  }
  return copies
}

export async function checkDesktopNotices({ root, stage, target, resources, isolated = false }) {
  const license = await readFile(path.join(root, 'LICENSES/MIT.txt'))
  assert.ok(license.length && (await readFile(path.join(stage, 'LICENSE'))).equals(license), 'Staged desktop LICENSE must match MIT')
  const inventory = await desktopInventory(root, stage, target)
  const records = desktopMaterials(root, stage, inventory)
  verifyMaterials(root, records)
  const packages = inventory.packages.filter(pkg => pkg.external).map(pkg => pkg.directory)
  const { notices, files, unpacked } = resources
    ? await inspectDesktopAsar({ root, stage, resources, target, packages })
    : { notices: await readFile(path.join(stage, 'THIRD_PARTY_NOTICES.txt')) }
  verifySections(notices.toString(), records)
  await verifyCredits(root, target, notices.toString())
  const copies = isolated ? undefined : await copyInventory(root, stage, target, resources)
  const summary = {
    target, vite: inventory.vite, packages: records.length, external: packages.length,
    outputs: inventory.outputs.length, dynamic: inventory.outputs.filter(item => item.dynamic).length,
    noticesSha256: digest(notices),
    ...(resources && {
      asarSha256: digest(await readFile(path.join(resources, 'app.asar'))),
      members: files.length, unpackedMembers: unpacked.length,
    }),
  }
  const report = { summary, inventory, materials: materialPins(records), files, unpacked, copies }
  const name = (resources ? (isolated ? 'isolated-' : 'installed-') : 'staged-') + target + '.json'
  await writeFile(path.join(stage, 'desktop-audit', name), JSON.stringify(report, null, 2) + '\n')
  return summary
}
