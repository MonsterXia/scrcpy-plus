// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const test = require('node:test')

const read = file => readFileSync(join(__dirname, '../native/virtual-camera/macos', file), 'utf8')
const host = 'com.monsterxia.scrcpyplus.camera'
const team = 'EXAMPLE123'

test('the camera PR runs synthetic frames on native Apple Silicon and Intel runners', () => {
  const { load } = require('js-yaml')
  const file = '.github/workflows/virtual-camera-macos.yml'
  const workflow = load(readFileSync(join(__dirname, '..', file), 'utf8'))
  assert.deepEqual(workflow.on.pull_request.paths, ['native/virtual-camera/macos/**', file])
  assert.deepEqual(workflow.permissions, { contents: 'read' })
  const job = workflow.jobs.camera
  assert.equal(job['runs-on'], '${{ matrix.os }}')
  assert.equal(job.strategy['fail-fast'], false)
  assert.deepEqual(job.strategy.matrix.include, [
    { os: 'macos-15', arch: 'arm64' }, { os: 'macos-15-intel', arch: 'x86_64' },
  ])
  const step = job.steps.at(-1)
  assert.equal(step.env.EXPECTED_ARCH, '${{ matrix.arch }}')
  const commands = step.run.split(/\r?\n/).map(line => line.trim())
    .filter(line => line && !line.startsWith('#'))
  assert.deepEqual(commands, [
    'echo "Native camera tests on $(uname -m)"',
    'test "$(uname -m)" = "$EXPECTED_ARCH"',
    'bash native/virtual-camera/macos/build.sh "$RUNNER_TEMP/camera-build" --universal',
  ])
})

test('camera bundles use a shared team, separate sandbox entitlements and the exact host identifier', async () => {
  const { parse } = await import('plist')
  const load = file => parse(read(file).replaceAll('@TEAM@', team))
  const app = load('Host/Info.plist')
  const ext = load('Extension/Info.plist')
  assert.equal(app.CFBundleIdentifier, host)
  assert.equal(app.CFBundleExecutable, 'CameraHost')
  assert.equal(ext.CFBundleIdentifier, host + '.extension')
  assert.equal(ext.CFBundleExecutable, 'CameraExtension')
  assert.equal(ext.CFBundlePackageType, 'SYSX')
  assert.equal(ext.CameraTeamIdentifier, team)
  const service = ext.CMIOExtension.CMIOExtensionMachServiceName
  assert.equal(service, team + '.' + ext.CFBundleIdentifier)
  assert.ok(app.NSCameraUsageDescription)
  for (const info of [app, ext]) {
    assert.equal(info.LSMinimumSystemVersion, '13.0')
    assert.ok(info.NSSystemExtensionUsageDescription)
  }
  const sandbox = {
    'com.apple.security.app-sandbox': true,
    'com.apple.security.application-groups': [service],
  }
  assert.deepEqual(load('Extension/Extension.entitlements'), sandbox)
  assert.deepEqual(load('Host/Host.entitlements'), {
    ...sandbox,
    'com.apple.developer.system-extension.install': true,
    'com.apple.security.device.camera': true,
  })
})

test('the camera manager, approval and removal prompts have English and Chinese translations', async () => {
  const { parseOpenStep } = await import('plist')
  const strings = file => parseOpenStep('{' + read(file) + '}')
  const en = strings('Host/en.lproj/Localizable.strings')
  const zh = strings('Host/zh-Hans.lproj/Localizable.strings')
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  for (const key of Object.keys(en)) {
    assert.ok(en[key].trim())
    assert.match(zh[key], /\p{Script=Han}/u)
  }
  for (const bundle of ['Host', 'Extension']) {
    const prompts = strings(bundle + '/zh-Hans.lproj/InfoPlist.strings')
    assert.match(prompts.NSSystemExtensionUsageDescription, /\p{Script=Han}/u)
    if (bundle === 'Host') assert.match(prompts.NSCameraUsageDescription, /\p{Script=Han}/u)
  }
})
