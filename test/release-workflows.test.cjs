const assert = require('node:assert/strict')
const { execFileSync, execSync, spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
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

test('native input checks are opt-in on both desktop architectures without packaging', () => {
  const ci = workflow('ci')
  const input = ci.on.workflow_dispatch.inputs.verify_native_input
  assert.equal(input.type, 'boolean')
  assert.equal(input.default, false)
  const job = ci.jobs['native-input']
  assert.equal(job.if, "github.event_name == 'workflow_dispatch' && inputs.verify_native_input")
  assert.equal(job.needs, undefined)
  assert.equal(job.environment, undefined)
  assert.deepEqual(job.permissions ?? ci.permissions, { contents: 'read' })
  assert.equal(job.strategy['fail-fast'], false)
  assert.deepEqual(job.strategy.matrix.include.map(({ target }) => target).sort(), ['darwin-arm64', 'win32-x64'])
  assert.equal(uses(job.steps, 'actions/checkout').with['persist-credentials'], false)
  for (const step of job.steps.filter(step => step.uses)) assert.match(step.uses, /^actions\/[\w-]+@[a-f0-9]{40}$/)
  assert.equal(job.steps.at(-1).run, 'node script/check-native-ime.cjs')
  assert.equal(job.steps.at(-1).env.SCRCPY_PLUS_INPUT_TARGET, '${{ matrix.target }}')
  assert.equal(job.steps.at(-1).env.SCRCPY_PLUS_HOSTED_PASTE, '1')
  for (const [name, other] of Object.entries(ci.jobs)) {
    if (name !== 'native-input') assert.doesNotMatch(JSON.stringify(other), /verify_native_input/)
  }
})

test('only the manual native-input job can use a disposable runner clipboard', async () => {
  const { withHostedPaste } = require('../script/lib/hosted-paste.cjs')
  const env = {
    SCRCPY_PLUS_HOSTED_PASTE: '1', SCRCPY_PLUS_INPUT_TARGET: 'win32-x64',
    GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted', GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_WORKFLOW: 'CI', GITHUB_JOB: 'native-input',
  }
  const calls = []
  const clipboard = { writeText: text => calls.push(text), clear: () => calls.push('clear') }
  const check = async route => {
    const text = calls.at(-1)
    calls.push('check')
    return { inputs: [{ type: 'text', paste: true, text }], trusted: route === 'menu' ? 0 : 1, otherCount: 0 }
  }
  await withHostedPaste({}, 'win32-x64', clipboard, 'fixture', check)
  for (const override of [
    { SCRCPY_PLUS_HOSTED_PASTE: 'true' }, { SCRCPY_PLUS_INPUT_TARGET: 'darwin-arm64' },
    { GITHUB_ACTIONS: 'false' }, { RUNNER_ENVIRONMENT: 'self-hosted' }, { GITHUB_EVENT_NAME: 'push' },
    { GITHUB_WORKFLOW: 'Release' }, { GITHUB_JOB: 'test' },
  ]) {
    await assert.rejects(withHostedPaste({ ...env, ...override }, 'win32-x64', clipboard, 'fixture', check))
  }
  assert.deepEqual(calls, [])
  await withHostedPaste(env, 'win32-x64', clipboard, 'fixture', check)
  assert.deepEqual(calls, ['fixture shortcut', 'check', 'fixture edit', 'check', 'fixture menu', 'check', 'clear'])
  calls.length = 0
  await assert.rejects(withHostedPaste({ ...env, SCRCPY_PLUS_INPUT_TARGET: 'darwin-arm64' },
    'darwin-arm64', clipboard, 'fixture', async () => { throw Error('probe failed') }), /probe failed/)
  assert.deepEqual(calls, ['fixture shortcut', 'clear'])
  for (const issue of ['delayed duplicate', 'extra input', 'event mismatch', 'wrong pane']) {
    calls.length = 0
    await assert.rejects(withHostedPaste(env, 'win32-x64', clipboard, 'fixture', async route => {
      const result = await check(route)
      if (route === 'edit') {
        if (issue === 'delayed duplicate') result.inputs[0].text = 'fixture shortcut'
        if (issue === 'extra input') result.inputs.push(result.inputs[0])
        if (issue === 'event mismatch') result.trusted++
        if (issue === 'wrong pane') result.otherCount++
      }
      return result
    }), assert.AssertionError)
    assert.deepEqual(calls, ['fixture shortcut', 'check', 'fixture edit', 'check', 'clear'])
  }
})

test('PR installers use the non-publishing MIT preflight and verify the CLI tarball', () => {
  const jobs = workflow('ci').jobs
  const win = jobs['windows-package'].steps
  const mac = jobs['macos-package'].steps
  assert.equal(byName(win, 'Package Windows installer').run, 'npm run pack:mit -- --no-publish')
  assert.equal(jobs['windows-package'].env.WINDOWS_SIGNING, 'unsigned')
  assert.equal(win.find(step => step.name === 'Check unsigned Windows receipt and update metadata').run,
    'node script/check-release-attachments.mjs win-x64')
  assert.equal(byName(mac, 'Package macOS disk image').run, 'npm run pack:mit -- --no-publish --adhoc-sign')
  assert.equal(byName(mac, 'Verify standalone CLI and MCP tarball').run, 'npm run check:automation-package -- --keep-archive')
  assert.ok(!uses(mac, 'actions/upload-artifact'))
  assert.ok(!mac.some(step => /npm (pack|publish)\b/.test(step.run)))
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
  assert.deepEqual(Object.keys(release.on), ['workflow_dispatch'])
  assert.equal(release.on.workflow_dispatch.inputs.sign_windows.type, 'boolean')
  assert.equal(release.on.workflow_dispatch.inputs.sign_windows.default, false)
  assert.deepEqual(release.permissions, { contents: 'read' })
  assert.deepEqual(release.concurrency, { group: 'release-build-${{ github.ref }}', 'cancel-in-progress': false })
  const jobs = release.jobs
  assert.deepEqual(jobs['release-source'].steps[0].env, { RELEASE_REF: '${{ github.ref }}' })
  assert.equal(jobs['release-source'].steps[0].run, 'test "$RELEASE_REF" = refs/heads/master')
  const ready = jobs['release-source'].steps[1]
  assert.equal(ready.if, 'inputs.sign_windows')
  assert.equal(ready.env.READY, '${{ vars.WINDOWS_SIGNING_READY }}')
  assert.equal(ready.run, 'test "$READY" = true')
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
    ['windows-signed-release', 'windows-latest', 'x64', 'npm run pack -- --no-publish --windows-release',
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
  const signed = jobs['windows-signed-release']
  assert.equal(windows.if, '${{ !inputs.sign_windows }}')
  assert.equal(windows.env.WINDOWS_SIGNING, 'unsigned')
  assert.equal(windows.environment, undefined)
  assert.equal(signed.if, 'inputs.sign_windows')
  assert.equal(signed.environment, 'windows-release')
  assert.equal(signed.env.WINDOWS_SIGNING, 'required')
  assert.equal(signed.env.WINDOWS_PUBLISHER, '${{ vars.WINDOWS_PUBLISHER }}')
  const sign = byName(signed.steps, 'Sign Windows application and installer')
  for (const key of ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET']) {
    assert.equal(sign.env[key], '${{ secrets.' + key + ' }}')
  }
  assert.doesNotMatch(JSON.stringify([windows, workflow('ci'), signed.env, signed.steps.filter(s => s !== sign)]), /secrets\.AZURE_/)
  assert.equal(mac.environment, 'macos-release')
  assert.match(byName(mac.steps, 'Prepare temporary notarization keychain').run, /notarytool store-credentials/)
  const cli = byName(mac.steps, 'Verify and package standalone CLI and MCP client')
  assert.equal(cli.run, 'npm run check:automation-package -- --keep-archive')
  assert.equal(cli.id, 'cli')
  assert.ok(!mac.steps.some(step => /npm pack\b/.test(step.run)))
  const upload = uses(mac.steps, 'actions/upload-artifact')
  const attachments = mac.steps[mac.steps.indexOf(upload) - 1]
  assert.equal(attachments.id, 'attachments')
  assert.equal(attachments.env.CLI_ARCHIVE_SHA256, '${{ steps.cli.outputs.sha256 }}')
  assert.ok(mac.steps.indexOf(cli) < mac.steps.indexOf(attachments))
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
  test(target + ' upload lists only the current version and requires every attachment', async t => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'release-attachments-'))
    t.after(() => fs.rmSync(workspace, { recursive: true, force: true }))
    const release = path.join(workspace, 'release', '1.2.3-dev.4')
    const output = path.join(workspace, 'github-output')
    fs.mkdirSync(release, { recursive: true })
    fs.writeFileSync(path.join(workspace, 'package.json'), JSON.stringify({
      productName: 'Fixture App', version: '1.2.3-dev.4',
    }))
    for (const name of [...files, 'builder-debug.yml', 'scrcpy-plus-cli-old.tgz']) fs.writeFileSync(path.join(release, name), 'fixture')
    fs.mkdirSync(path.join(workspace, 'release', '1.2.2'), { recursive: true })
    fs.writeFileSync(path.join(workspace, 'release', '1.2.2', 'latest.yml'), 'previous build')
    const digest = createHash('sha256').update('fixture').digest('hex')
    const { buildBlockMap } = await import('app-builder-lib/out/targets/blockmap/blockmap.js')
    const runUrl = 'https://github.com/fixture/project/actions/runs/123'
    const macReport = path.join(release, 'verification-mac-arm64.json')
    if (target === 'win-x64') {
      const name = files[0].replaceAll(' ', '-')
      const { sha512, size } = await buildBlockMap(path.join(release, files[0]), 'gzip', path.join(release, files[1]))
      fs.writeFileSync(path.join(release, 'latest.yml'), yaml.dump({
        version: '1.2.3-dev.4', path: name, sha512, files: [{ url: name, sha512, size }],
      }))
      const entry = { sha256: digest, signer: null, timestamped: false, authenticodeStatus: 'NotSigned' }
      fs.writeFileSync(path.join(release, 'verification-win-x64.json'), JSON.stringify({
        version: '1.2.3-dev.4', installer: files[0], signing: 'unsigned', sourceCommit: '1'.repeat(40),
        installationAndStartup: 'passed', ...entry, application: entry, uninstaller: entry,
      }))
    } else {
      const artifact = async file => {
        const { sha512, size } = await buildBlockMap(file, 'gzip', file + '.blockmap')
        return { file: path.basename(file), sha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex'), sha512, size }
      }
      const dmg = await artifact(path.join(release, files[0]))
      fs.writeFileSync(path.join(release, files[5]), 'zip data')
      const zip = await artifact(path.join(release, files[5]))
      const entries = [zip, dmg].map(({ file, size, sha512 }) => ({ url: file.replaceAll(' ', '-'), size, sha512 }))
      const latest = yaml.dump({ version: '1.2.3-dev.4', path: entries[0].url, sha512: zip.sha512, files: entries })
      const notary = JSON.stringify({ id: 'submission', status: 'Accepted' })
      fs.writeFileSync(path.join(release, 'latest-mac.yml'), latest)
      fs.writeFileSync(path.join(release, 'verification-notary-mac-arm64.json'), notary)
      fs.writeFileSync(macReport, JSON.stringify({
        version: '1.2.3-dev.4', architecture: 'arm64', installer: files[0], sourceCommit: '1'.repeat(40), runUrl, teamId: 'FIXTURE001',
        developerIdSignature: 'passed', appNotarization: 'passed', dmgNotarization: 'passed',
        gatekeeper: 'passed', installationAndStartup: 'passed', cleanup: 'passed',
        sha256: dmg.sha256, sha512: dmg.sha512, size: dmg.size, updateArchive: zip, metadata: ['latest-mac.yml'],
        cliSha256: digest, notarySha256: createHash('sha256').update(notary).digest('hex'),
        latestMacSha256: createHash('sha256').update(latest).digest('hex'),
      }))
    }
    const receiptDigest = () => createHash('sha256').update(fs.readFileSync(macReport)).digest('hex')
    const originalDigest = target === 'mac-arm64' ? receiptDigest() : undefined
    const check = (sha256 = digest) => spawnSync(process.execPath, [path.join(root, 'script/check-release-attachments.mjs'), target], {
      cwd: workspace, encoding: 'utf8',
      env: { ...process.env, GITHUB_OUTPUT: output, GITHUB_SHA: '1'.repeat(40), WINDOWS_SIGNING: 'unsigned',
        GITHUB_RUN_ID: '123', GITHUB_REPOSITORY: 'fixture/project',
        MAC_INSTALL_RECEIPT_SHA256: originalDigest,
        CLI_ARCHIVE_SHA256: target === 'mac-arm64' ? sha256 : undefined },
    })
    const good = check()
    assert.equal(good.status, 0, good.stderr)
    const lines = fs.readFileSync(output, 'utf8').trimEnd().split('\n')
    assert.deepEqual(lines, ['paths<<ATTACHMENTS', ...files.map(name => 'release/[1-1].2.3-dev.4/' + name), 'ATTACHMENTS'])
    if (target === 'win-x64') {
      const installer = path.join(release, files[0])
      fs.rmSync(output)
      const { verifyWindowsRelease } = await import('../script/lib/windows-release.mjs')
      const reportFile = path.join(release, 'verification-win-x64.json')
      const report = JSON.parse(fs.readFileSync(reportFile))
      const env = { GITHUB_SHA: report.sourceCommit, WINDOWS_SIGNING: 'required', WINDOWS_PUBLISHER: 'CN=Test' }
      await assert.rejects(verifyWindowsRelease(installer, report.version, env))
      for (const entry of [report, report.application, report.uninstaller]) {
        Object.assign(entry, { authenticodeStatus: 'Valid', signer: 'CN=Test', timestamped: true })
      }
      report.signing = 'required'
      fs.writeFileSync(reportFile, JSON.stringify(report))
      await verifyWindowsRelease(installer, report.version, env)
      for (const change of [{ signer: 'CN=Other' }, { timestamped: false }, { authenticodeStatus: 'HashMismatch' }]) {
        fs.writeFileSync(reportFile, JSON.stringify({ ...report, application: { ...report.application, ...change } }))
        await assert.rejects(verifyWindowsRelease(installer, report.version, env))
      }
      fs.writeFileSync(reportFile, JSON.stringify(report))
      fs.writeFileSync(installer, 'different bytes')
      await assert.rejects(verifyWindowsRelease(installer, report.version, env), /blockmap/)
      assert.equal(check().status, 1)
      assert.equal(fs.existsSync(output), false)
      fs.writeFileSync(installer, 'fixture')
    } else {
      fs.rmSync(output)
      const report = JSON.parse(fs.readFileSync(macReport))
      const { verifyMacRelease } = await import('../script/lib/macos-release.mjs')
      const env = { GITHUB_SHA: report.sourceCommit, GITHUB_RUN_ID: '123', GITHUB_REPOSITORY: 'fixture/project' }
      const verify = (hash = receiptDigest()) => verifyMacRelease(path.join(release, files[0]), report.version,
        { ...env, MAC_INSTALL_RECEIPT_SHA256: hash })
      await verify()
      await assert.rejects(verify(''), /receipt SHA-256/)
      for (const mismatch of [
        { sourceCommit: 'a'.repeat(40) }, { runUrl: runUrl + '4' }, { architecture: 'x64' }, { version: '1.2.2' },
        { developerIdSignature: 'failed' }, { dmgNotarization: 'failed' }, { gatekeeper: 'failed' },
        { sha256: 'a'.repeat(64) }, { updateArchive: { ...report.updateArchive, sha256: digest } }, { cliSha256: '' },
      ]) {
        fs.writeFileSync(macReport, JSON.stringify({ ...report, ...mismatch }))
        await assert.rejects(verify())
      }
      fs.writeFileSync(macReport, JSON.stringify(report))
      for (const [name, replacement] of [
        ['verification-mac-arm64.json', JSON.stringify({ ...report, teamId: 'OTHERTEAM1' })],
        [files[0], 'changed'], [files[5], 'bad data'], [files[6], 'bad map'],
        ['latest-mac.yml', fs.readFileSync(path.join(release, 'latest-mac.yml'), 'utf8') + 'stagingPercentage: 0\n'],
        ['verification-notary-mac-arm64.json', JSON.stringify({ id: 'other', status: 'Accepted' })],
        ['verification-mac-arm64.json', JSON.stringify({ ...report, cleanup: 'failed' })],
      ]) {
        const file = path.join(release, name)
        const original = fs.readFileSync(file)
        fs.writeFileSync(file, replacement)
        assert.equal(check().status, 1, 'Replaced ' + name + ' must block upload')
        assert.equal(fs.existsSync(output), false)
        fs.writeFileSync(file, original)
      }
    }
    for (let i = 0; i < files.length; i++) {
      const name = files[i]
      const file = path.join(release, name)
      const original = fs.readFileSync(file)
      if (i % 2) fs.writeFileSync(file, '')
      else fs.unlinkSync(file)
      fs.rmSync(output, { force: true })
      const bad = check()
      assert.equal(bad.status, 1, bad.stderr)
      assert.ok(bad.stderr.includes('Missing or empty release attachment: ' + path.join('release', '1.2.3-dev.4', name)))
      assert.equal(fs.existsSync(output), false)
      fs.writeFileSync(file, original)
    }
    if (target === 'mac-arm64') {
      const archive = path.join(release, 'scrcpy-plus-cli-1.2.3-dev.4.tgz')
      fs.writeFileSync(archive, 'changed')
      for (const sha256 of [digest, '', 'not-a-digest']) {
        const replaced = check(sha256)
        assert.equal(replaced.status, 1, 'Replaced CLI archive must block the upload')
        assert.match(replaced.stderr, /SHA-256/)
        assert.equal(fs.existsSync(output), false)
      }
    }
  })
}

test('offline CLI and MCP acceptance keeps only the installed archive and exports its digest', t => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'cli 测试-'))
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }))
  for (const name of ['script', 'LICENSES', '.agents', 'node_modules', 'vendor']) {
    fs.symlinkSync(path.join(root, name), path.join(workspace, name), 'junction')
  }
  fs.copyFileSync(path.join(root, 'package-lock.json'), path.join(workspace, 'package-lock.json'))
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  const { version } = pkg
  // Observe the real npm calls. The second run changes only the gzip header after installation.
  pkg.scripts['check:automation-package'] = 'node --require ./trace.cjs script/check-automation-package.mjs'
  fs.writeFileSync(path.join(workspace, 'package.json'), JSON.stringify(pkg))
  fs.writeFileSync(path.join(workspace, 'trace.cjs'), `
    if (require.main === module) {
      const fs = require('node:fs')
      const args = process.argv.slice(2)
      fs.appendFileSync(process.env.CLI_TRACE, JSON.stringify(args) + '\\n')
      require('node:child_process').execFileSync(process.execPath, [process.env.REAL_NPM, ...args], { stdio: 'inherit' })
      if (args[0] === 'install' && process.env.REPLACE_CLI === '1') {
        const file = args.find(arg => arg.endsWith('.tgz'))
        const bytes = fs.readFileSync(file)
        bytes[4] ^= 1
        fs.writeFileSync(file, bytes)
      }
    } else {
      process.env.REAL_NPM = process.env.npm_execpath
      process.env.npm_execpath = __filename
    }
  `)
  const release = path.join(workspace, 'release', version)
  const output = path.join(workspace, 'github-output')
  const trace = path.join(workspace, 'npm.jsonl')
  execFileSync(process.execPath, ['script/build-cli.mjs', '--out', 'dist/cli'], { cwd: workspace })
  const run = replace => execSync('npm run --silent check:automation-package -- --keep-archive', {
    cwd: workspace, encoding: 'utf8', stdio: 'pipe',
    env: { ...process.env, GITHUB_OUTPUT: output, CLI_TRACE: trace, REPLACE_CLI: replace ? '1' : '0',
      npm_config_cache: path.join(workspace, 'empty-cache'), npm_config_offline: 'true' },
  })
  const result = JSON.parse(run(false))
  assert.equal(result.status, 'passed')
  assert.equal(result.tools, 44)
  assert.equal(result.cliOffline, true)
  assert.equal(result.mcpInstalled, true)
  const filename = 'scrcpy-plus-cli-' + version + '.tgz'
  assert.deepEqual(fs.readdirSync(release), [filename])
  const digest = createHash('sha256').update(fs.readFileSync(path.join(release, filename))).digest('hex')
  assert.equal(result.sha256, digest)
  assert.equal(fs.readFileSync(output, 'utf8').trim(), 'sha256=' + digest)
  fs.unlinkSync(output)
  fs.unlinkSync(path.join(release, filename))
  assert.throws(() => run(true), /SHA-256 mismatch/)
  assert.deepEqual(fs.readdirSync(release), [])
  assert.equal(fs.existsSync(output), false)
  const elsewhere = fs.mkdtempSync(path.join(workspace, 'elsewhere-'))
  fs.rmdirSync(release)
  fs.symlinkSync(elsewhere, release, 'junction')
  assert.throws(() => run(false), /Expected release directory/)
  assert.deepEqual(fs.readdirSync(elsewhere), [])
  assert.equal(fs.existsSync(output), false)
  const calls = fs.readFileSync(trace, 'utf8').trim().split('\n').map(JSON.parse)
  assert.deepEqual(calls.map(args => args[0]), ['pack', 'install', 'pack', 'install'])
  for (const [pack, install] of [calls.slice(0, 2), calls.slice(2)]) {
    const staging = pack[pack.indexOf('--pack-destination') + 1]
    assert.ok(install.includes(path.join(staging, filename)))
    assert.ok(install.includes('--offline') && install.includes('--ignore-scripts'))
    assert.equal(fs.existsSync(staging), false)
    assert.equal(fs.existsSync(install[install.indexOf('--prefix') + 1]), false)
  }
})
