const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const yaml = require('js-yaml')

const root = path.join(__dirname, '..')
const config = name => yaml.load(fs.readFileSync(path.join(root, '.github', name), 'utf8'))
const action = name => config('actions/' + name + '/action.yml').runs.steps
const workflow = name => config('workflows/' + name + '.yml')
const byName = (steps, name) => steps.find(step => step.name === name)
const uses = (steps, name) => steps.find(step => step.uses?.startsWith(name + '@'))

test('HDC host checks cover SDK and rebuilt USB inputs but skip standalone notices and legacy pins', () => {
  const { paths } = workflow('hdc-libusb').on.pull_request
  const triggers = file => paths.some(pattern => path.posix.matchesGlob('vendor/harmony-host/' + file, pattern))
  for (const file of [
    'sdk.json', 'members.json', 'libusb/manifest.json', 'libusb/libusb-README.md',
    'libusb/win-x64/libusb_shared.dll', 'libusb/mac-arm64/libusb_shared.dylib',
  ]) assert.ok(triggers(file), file)
  for (const file of [
    'notice-inputs.json', 'sdk-notices.txt', 'hdc-sdk-reference-notices.txt',
    'libusb-AUTHORS', 'libusb-COPYING', 'hypium-cjson-LICENSE', 'mirror-members.json',
  ]) assert.ok(!triggers(file), file)
})

test('desktop builds restore only the optional HDC cache before verified initialization', () => {
  const [cache] = action('hdc-cache')
  assert.match(cache.uses, /^actions\/cache@[a-f0-9]{40}$/)
  assert.equal(cache.if, "env.CACHE_OPENHARMONY_HDC == 'true'")
  for (const name of ['ci', 'build', 'hdc-libusb']) {
    assert.equal(workflow(name).env.CACHE_OPENHARMONY_HDC, '${{ vars.CACHE_OPENHARMONY_HDC }}')
  }
  assert.equal(cache.with.path, 'resources/hdc-cache')
  for (const key of ['runner.os', 'runner.arch', 'vendor/harmony-host/sdk.json', 'vendor/harmony-host/members.json']) {
    assert.ok(cache.with.key.includes(key))
  }
  const jobs = [...Object.values(workflow('ci').jobs), ...Object.values(workflow('hdc-libusb').jobs)]
  const builds = jobs.filter(job => job.steps?.some(step => step.run?.includes('npm run init') || step.run?.includes('await prepareArchive(')))
  assert.equal(builds.length, 4)
  for (const { steps } of builds) {
    const restore = steps.findIndex(step => step.uses === './.github/actions/hdc-cache')
    assert.ok(restore >= 0 && /npm run init|await prepareArchive\(/.test(steps[restore + 1].run))
  }
})

test('PR installers use the non-publishing MIT preflight and verify the CLI tarball', () => {
  const jobs = workflow('ci').jobs
  const win = jobs['windows-package'].steps
  const mac = jobs['macos-package'].steps
  assert.equal(byName(win, 'Package Windows installer').run, 'npm run pack:mit -- --no-publish')
  assert.equal(byName(mac, 'Package macOS disk image').run, 'npm run pack:mit -- --no-publish --adhoc-sign')
  const cli = byName(mac, 'Verify standalone CLI and MCP tarball').run
  assert.match(cli, /npm run check:automation-package[\s\S]+npm pack .\/dist\/cli[\s\S]+node script\/check-cli-notices\.mjs/)
})

test('CI and release share the Xcode 27.2 Runner and check the IPA before upload', () => {
  for (const name of ['ci', 'build']) {
    assert.equal(workflow(name).jobs['ios-wda'].uses, './.github/workflows/ios-wda-artifact.yml')
  }
  const job = workflow('ios-wda-artifact').jobs.wda
  assert.equal(job['runs-on'], 'xcode-27')
  assert.equal(job.env.DEVELOPER_DIR, '/Applications/Xcode_27.2.app/Contents/Developer')
  const upload = uses(job.steps, 'actions/upload-artifact')
  assert.equal(upload.with.name, 'unsigned-wda')
  assert.equal(upload.with.path, 'build/ios-wda/WDA.ipa')
  const commands = job.steps.slice(0, job.steps.indexOf(upload)).flatMap(step => step.run?.trim().split('\n') || [])
  const build = commands.indexOf('node script/ios-wda.mjs build --unsigned --xcode "$DEVELOPER_DIR"')
  const pack = commands.findIndex(line => line.startsWith('python3 native/ios-device/package_wda.py '))
  const validate = commands.indexOf(`python3 native/ios-device/validate_ipa.py ${upload.with.path} --require-branding`)
  const audit = commands.indexOf(`python3 script/audit-wda-materials.py ${upload.with.path} --ipa-only --no-bundled-testing`)
  assert.ok(build >= 0 && build < pack && pack < validate && validate < audit)
  assert.ok(commands[pack].endsWith(' ' + upload.with.path))
})

test('desktop release preserves its protected runner and platform verification sequence', () => {
  const release = workflow('build')
  assert.equal(release.name, 'Release Build')
  assert.deepEqual(release.on, { workflow_dispatch: null })
  assert.deepEqual(release.permissions, { contents: 'read' })
  assert.deepEqual(release.concurrency, { group: 'release-build-${{ github.ref }}', 'cancel-in-progress': false })
  const jobs = release.jobs
  assert.deepEqual(jobs['release-source'].steps[0].env, { RELEASE_REF: '${{ github.ref }}' })
  assert.equal(jobs['release-source'].steps[0].run, 'test "$RELEASE_REF" = refs/heads/master')
  assert.deepEqual(jobs['ios-wda'], { needs: 'release-source', uses: './.github/workflows/ios-wda-artifact.yml' })

  for (const name of ['build-desktop-release', 'release-node']) {
    assert.equal(config('actions/' + name + '/action.yml').inputs.shell.default, 'bash')
  }
  const prepare = action('build-desktop-release')
  assert.deepEqual(prepare.map(step => step.uses || step.run), [
    './.github/actions/release-node', './.github/actions/hdc-cache', 'npm run init', './.github/actions/platform-toolchain',
    './.github/actions/ios-toolchain', 'npm run build',
  ])
  const runtime = action('release-node')
  assert.deepEqual(runtime[0].with, { 'node-version': '22', cache: 'npm' })
  assert.match(runtime[0].uses, /^actions\/setup-node@[a-f0-9]{40}$/)
  assert.match(runtime[1].run, /equal\(process\.arch, process\.env\.EXPECTED_ARCH\)/)
  assert.equal(runtime[2].run, 'npm ci --no-audit --no-fund')

  for (const [name, runner, arch, pack, verify, target, artifact] of [
    ['windows-release', 'windows-latest', 'x64', 'npm run pack -- --no-publish',
      './script/check-windows-install.ps1', 'win-x64', 'windows-release-x64'],
    ['macos-release', 'macos-15', 'arm64', 'npm run pack -- --no-publish --release',
      'node script/check-macos-install.mjs --release', 'mac-arm64', 'macos-release-arm64'],
  ]) {
    const job = jobs[name]
    assert.deepEqual(job.needs, ['release-source', 'ios-wda'])
    assert.equal(job['runs-on'], runner)
    assert.equal(job.env.EXPECTED_ARCH, arch)
    const steps = job.steps
    const prepareDesktop = steps.find(step => step.uses === './.github/actions/build-desktop-release')
    assert.equal(prepareDesktop?.with?.shell, target === 'win-x64' ? 'pwsh' : undefined)
    assert.equal(uses(steps, 'actions/checkout').with['persist-credentials'], false)
    const upload = uses(steps, 'actions/upload-artifact')
    const indices = [
      steps.findIndex(step => step.uses === './.github/actions/build-desktop-release'),
      steps.findIndex(step => step.run === pack),
      steps.findIndex(step => step.run === verify),
      steps.findIndex(step => step.run?.startsWith('python script/ios-sign/kit.py verify ')),
      steps.findIndex(step => step.id === 'attachments' && step.run === 'node script/check-release-attachments.mjs ' + target),
      steps.indexOf(upload),
    ]
    assert.ok(indices[0] >= 0 && indices.every((index, i) => i === 0 || index > indices[i - 1]), name)
    assert.deepEqual(upload.with, { name: artifact, 'if-no-files-found': 'error', path: '${{ steps.attachments.outputs.paths }}' })
  }
  const windows = jobs['windows-release']
  const mac = jobs['macos-release']
  assert.match(byName(windows.steps, 'Record Windows signature and hash').run, /Get-AuthenticodeSignature[\s\S]+Get-FileHash/)
  assert.equal(mac.environment, 'macos-release')
  assert.match(byName(mac.steps, 'Prepare temporary notarization keychain').run, /notarytool store-credentials/)
  const cli = byName(mac.steps, 'Verify and package standalone CLI and MCP client').run
  assert.match(cli, /check:automation-package[\s\S]+npm pack .\/dist\/cli/)
  assert.ok(cli.trimEnd().endsWith('node script/check-cli-notices.mjs "release/$version/scrcpy-plus-cli-$version.tgz"'))
  assert.equal(mac.steps.at(-1).if, 'always()')
  assert.match(mac.steps.at(-1).run, /security delete-keychain/)
})

function installedInventory(script, invocation) {
  const source = fs.readFileSync(path.join(root, 'script', script), 'utf8').replaceAll('\r\n', '\n')
  const checks = source.match(/^\s*try\s*\{([\s\S]*?)^\s*\}\s*finally\s*\{/m)?.[1]
  assert.ok(checks, script + ' must check the installation before cleanup')
  const call = checks.match(invocation)
  assert.ok(call, script + ' must inventory the installed helper and current installer with the build venv')
  // Both scripts put optional upgrade, signing and relink checks in nested blocks.
  const before = checks.slice(0, call.index).replace(/^\s*(?:#|\/\/).*$/gm, '')
  assert.equal(before.split('{').length, before.split('}').length, script + ' inventory must be unconditional')
  assert.doesNotMatch(checks, /\}\s*catch\b/i)
  return { source, before, call, after: checks.slice(call.index + call[0].length) }
}

test('macOS inventories the installed iOS helper against the current DMG and propagates failure', () => {
  const { source, before, call } = installedInventory('check-macos-install.mjs',
    /^\s*run\s*\(\s*['"]([^'"]+)['"]\s*,\s*\[([^\]]*inventory-ios-helper\.py[^\]]*)\]\s*\)\s*;?\s*$/m)
  assert.equal(call[1], 'build/ios-provisioning/venv/bin/python')
  assert.deepEqual(call[2].replace(/,\s*$/, '').split(',').map(arg => arg.trim().replaceAll('"', "'")), [
    "'-IB'", "'script/inventory-ios-helper.py'", "'--fail-on-drift'", "'--fail-on-blockers'", 'helpers', 'dmg',
  ])
  assert.match(source, /const\s+resources\s*=\s*path\.join\s*\(\s*application\s*,\s*['"]Contents\/Resources['"]\s*\)/)
  assert.match(before, /const\s+helpers\s*=\s*path\.join\s*\(\s*resources\s*,\s*['"]ios-provisioning['"]\s*\)/)
  assert.doesNotMatch(before, /\bif\s*\([^\n]*\)\s*$/)
  assert.match(source, /function\s+run\s*\([^)]*\)\s*\{\s*return\s+execFileSync\s*\(\s*command\s*,\s*args\b/)
})

test('Windows inventories the installed iOS helper against the current NSIS installer and checks its exit code', () => {
  const { call, after } = installedInventory('check-windows-install.ps1', /^\s*&[ \t]+(.*inventory-ios-helper\.py.*)$/m)
  assert.deepEqual(call[1].replaceAll('"', "'").replace(/[()]/g, ' $& ').trim().split(/\s+/), [
    './build/ios-provisioning/venv/Scripts/python.exe', '-IB', 'script/inventory-ios-helper.py', '--fail-on-drift', '--fail-on-blockers',
    '(', 'Join-Path', '$installDir', "'resources/ios-provisioning'", ')', '$installer',
  ])
  assert.match(after, /^\s*if\s*\(\s*\$LASTEXITCODE\s+-ne\s+0\s*\)\s*\{\s*throw\b/i)
})

test('update acceptance keeps both historical installers and retains evidence after either check fails', () => {
  const update = workflow('update-acceptance')
  assert.equal(update.name, 'Packaged update acceptance')
  assert.deepEqual(update.on, { workflow_dispatch: null })
  assert.deepEqual(update.permissions, { contents: 'read' })
  const { strategy, steps, env } = update.jobs.update
  assert.equal(strategy['fail-fast'], false)
  assert.deepEqual(strategy.matrix.include.map(row => [row.os, row.platform, row.arch, row.extension, row.sha256]), [
    ['windows-latest', 'win', 'x64', 'exe', 'f9f2bac1bf6731c55851d4e22bd62f242b1145061fef2570ee603d34f97be4e8'],
    ['macos-15', 'mac', 'arm64', 'dmg', '5e9a04cad17fdd827bb4ab52b9679022ae6fae83f6e9b15f75690c49af1aefb2'],
    ['macos-15-intel', 'mac', 'x64', 'dmg', '57a1fa3ea0de284aeb103afeff49a0c37127131101ac287ebd98692c1da32ab4'],
  ])
  assert.equal(env.CSC_IDENTITY_AUTO_DISCOVERY, 'false')
  assert.ok(steps.some(step => step.uses === './.github/actions/release-node'))
  const previous = steps.find(step => step.with?.path === 'previous')
  assert.deepEqual(previous.with, {
    ref: 'b81c6563e7502819142d651aad15a6b4d45f33bf', path: 'previous',
    submodules: 'recursive', 'persist-credentials': false,
  })
  assert.match(byName(steps, 'Prepare Windows resources').run, /Git\/bin\/bash.exe.*script\/resources.mjs/)
  assert.equal(byName(steps, 'Prepare macOS resources').run, 'npm run init')
  assert.equal(byName(steps, 'Package genuine 1.0.1 installer').run, 'npm run pack -- --no-publish')
  assert.match(byName(steps, 'Download published 1.0.2 installer').run, /releases\/download\/v1\.0\.2\/\$\{PUBLISHED_INSTALLER##\*\/\}/)
  assert.match(byName(steps, 'Check available update, network error and recovery in 1.0.1').run, /"\$BUILT_INSTALLER" 1\.0\.1/)
  const installed = byName(steps, 'Check no update, network error and recovery in published 1.0.2')
  assert.equal(installed.if, "${{ !cancelled() && hashFiles(env.PUBLISHED_INSTALLER) != '' }}")
  assert.equal(installed.env.EXPECTED_HASH, '${{ matrix.sha256 }}')
  assert.match(installed.run, /"\$PUBLISHED_INSTALLER" 1\.0\.2 .* "\$EXPECTED_HASH"/)
  const upload = uses(steps, 'actions/upload-artifact')
  assert.equal(upload.if, '${{ !cancelled() }}')
  assert.equal(upload.with.name, 'update-${{ matrix.platform }}-${{ matrix.arch }}')
  assert.match(upload.with.path, /report\.json[\s\S]+installer\.json[\s\S]+\.log[\s\S]+\.png[\s\S]+1\.0\.1\/\*\.exe[\s\S]+1\.0\.1\/\*\.dmg/)
})

for (const [target, files] of [
  ['win-x64', [
    'Fixture App-1.2.3-dev.4-win-x64.exe', 'Fixture App-1.2.3-dev.4-win-x64.exe.blockmap',
    'latest.yml', 'verification-win-x64.json', 'ios-sign-relink-x86_64-pc-windows-msvc.tar.gz',
  ]],
  ['mac-arm64', [
    'Fixture App-1.2.3-dev.4-mac-arm64.dmg', 'Fixture App-1.2.3-dev.4-mac-arm64.dmg.blockmap',
    'latest-mac.yml', 'verification-mac-arm64.json', 'ios-sign-relink-aarch64-apple-darwin.tar.gz',
    'Fixture App-1.2.3-dev.4-mac-arm64.zip', 'Fixture App-1.2.3-dev.4-mac-arm64.zip.blockmap',
    'verification-notary-mac-arm64.json', 'scrcpy-plus-cli-1.2.3-dev.4.tgz',
  ]],
]) {
  test(target + ' upload lists only the current version and requires every attachment', t => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'release-attachments-'))
    t.after(() => fs.rmSync(workspace, { recursive: true, force: true }))
    const release = path.join(workspace, 'release', '1.2.3-dev.4')
    const output = path.join(workspace, 'github-output')
    fs.mkdirSync(release, { recursive: true })
    fs.writeFileSync(path.join(workspace, 'package.json'), JSON.stringify({
      productName: 'Fixture App', version: '1.2.3-dev.4',
    }))
    for (const name of [...files, 'builder-debug.yml']) fs.writeFileSync(path.join(release, name), 'fixture')
    fs.mkdirSync(path.join(workspace, 'release', '1.2.2'), { recursive: true })
    fs.writeFileSync(path.join(workspace, 'release', '1.2.2', 'latest.yml'), 'previous build')
    const check = () => spawnSync(process.execPath, [path.join(root, 'script/check-release-attachments.mjs'), target], {
      cwd: workspace, encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: output },
    })
    const good = check()
    assert.equal(good.status, 0, good.stderr)
    const lines = fs.readFileSync(output, 'utf8').trimEnd().split('\n')
    assert.deepEqual(lines, ['paths<<ATTACHMENTS', ...files.map(name => 'release/[1-1].2.3-dev.4/' + name), 'ATTACHMENTS'])
    for (let i = 0; i < files.length; i++) {
      const name = files[i]
      const file = path.join(release, name)
      if (i % 2) fs.writeFileSync(file, '')
      else fs.unlinkSync(file)
      fs.rmSync(output, { force: true })
      const bad = check()
      assert.equal(bad.status, 1, bad.stderr)
      assert.ok(bad.stderr.includes('Missing or empty release attachment: ' + path.join('release', '1.2.3-dev.4', name)))
      assert.equal(fs.existsSync(output), false)
      fs.writeFileSync(file, 'fixture')
    }
  })
}
