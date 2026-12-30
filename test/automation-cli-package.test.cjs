const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const requiredMcpInputs = [
  'src/common/automation/wireReader.ts', 'src/common/hostFilePublish.ts',
  'src/mcp/base64-format.mjs', 'src/mcp/iso-formats.mjs', 'src/mcp/tools-only-shim.mjs',
]

test('standalone notices include CLI-only and shared MIT inputs once and omit zero-byte re-exports', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plus-cli-notices-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const file of ['script/build-cli.mjs', 'script/lib/cli-zod-formats.mjs',
    'LICENSES/MIT.txt', '.agents/skills/scrcpy-plus-automation']) {
    fs.cpSync(file, path.join(root, file), { recursive: true })
  }
  fs.symlinkSync(path.resolve('node_modules'), path.join(root, 'node_modules'), 'junction')
  function write(file, source) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), source)
  }
  // Keep this fixture independent of any future change to the desktop license.
  write('package.json', JSON.stringify({ version: '1.2.3', license: 'AGPL-3.0' }))
  write('LICENSE', 'Desktop-only license')
  const marker = '// SPDX-License-Identifier: MIT\n'
  const shared = 'src/common/shared.ts'
  const cliOnly = 'src/cli/only.ts'
  const mcpOnly = 'src/mcp/extra.ts'
  const zero = 'src/cli/reexport.ts'
  const mcpSources = [...requiredMcpInputs, shared, mcpOnly]
  for (const file of mcpSources) write(file, marker + 'console.log("included")')
  write(cliOnly, '// SPDX-License-Identifier: MIT\r\nexport const value = 42')
  write(zero, marker + "export { value } from './only'\nexport function unused() {}")
  const entry = `
    import '../common/shared'
    import { value } from './reexport'
    console.log(value)`
  write('src/cli/index.ts', entry)
  const imports = mcpSources.map(file => `import '../${file.slice(4)}'`)
  write('src/mcp/index.ts', imports.join('\n') + "\nimport pkg from '../../package.json'\nconsole.log(pkg)")
  const build = () => execFileSync(process.execPath, ['script/build-cli.mjs', '--metafile-dir', 'audit'],
    { cwd: root, stdio: 'pipe' })
  build()

  function inputs(bin) {
    const graph = JSON.parse(fs.readFileSync(path.join(root, 'audit', bin + '.json'), 'utf8'))
    return Object.values(graph.outputs)[0].inputs
  }
  const cli = inputs('index.cjs'), mcp = inputs('mcp.cjs')
  assert.ok(cli[cliOnly].bytesInOutput > 0 && !mcp[cliOnly])
  assert.ok(mcp[mcpOnly].bytesInOutput > 0 && !cli[mcpOnly])
  assert.ok(cli[shared].bytesInOutput > 0 && mcp[shared].bytesInOutput > 0)
  assert.equal(cli[zero].bytesInOutput, 0)
  const notices = fs.readFileSync(path.join(root, 'dist/cli/THIRD_PARTY_LICENSES.txt'), 'utf8')
  const license = fs.readFileSync('LICENSES/MIT.txt', 'utf8')
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'dist/cli/package.json'), 'utf8'))
  assert.equal(pkg.license, 'MIT')
  assert.equal(pkg.version, '1.2.3')
  assert.equal(fs.readFileSync(path.join(root, 'dist/cli/LICENSE'), 'utf8'), license)
  const bundled = fs.readFileSync(path.join(root, 'dist/cli/mcp.cjs'), 'utf8')
  assert.match(bundled, /1\.2\.3/)
  assert.doesNotMatch(bundled, /AGPL/)
  const listed = notices.split(license)[0].trimEnd().split('\n')
  assert.deepEqual(listed, [...requiredMcpInputs, cliOnly, mcpOnly, shared, 'src/cli/index.ts', 'src/mcp/index.ts'].sort())
  for (const id of ['MIT-0', 'AGPL-3.0-only']) {
    write('src/cli/index.ts', `// SPDX-License-Identifier: ${id}\n${entry}`)
    assert.throws(build, /Review standalone CLI license: src\/cli\/index\.ts/)
  }
  write('src/cli/index.ts', entry)
  write(shared, 'console.log("unreviewed")')
  assert.throws(build, /Review standalone CLI license: src\/common\/shared\.ts/)
  write(shared, marker + 'console.log("included")')
  write(requiredMcpInputs[0], 'console.log("unmarked")')
  assert.throws(build, /Missing standalone MCP MIT marker: src\/common\/automation\/wireReader\.ts/)
  // A required input in the CLI alone must not satisfy the MCP guard.
  write(requiredMcpInputs[0], marker + 'console.log("included")')
  write('src/cli/index.ts', imports[0])
  write('src/mcp/index.ts', imports.slice(1).join('\n'))
  assert.throws(build, /Missing standalone MCP input: src\/common\/automation\/wireReader\.ts/)
})

test('built CLI package runs outside repository with no application or native dependencies', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'plus-cli-package-')); t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const audit = path.join(directory, 'audit')
  execFileSync(process.execPath, ['script/build-cli.mjs', '--out', directory, '--metafile-dir', audit], { stdio: 'pipe' })
  const notices = fs.readFileSync(path.join(directory, 'THIRD_PARTY_LICENSES.txt'), 'utf8')
  const { auditCliInputs, checkArchive } = await import('../script/check-cli-notices.mjs')
  const report = auditCliInputs(audit, notices)
  assert.deepEqual(Object.keys(report.dependencies).sort(), [
    '@modelcontextprotocol/core', '@modelcontextprotocol/server', '@xmldom/xmldom', 'esbuild', 'pngjs', 'zod',
  ])
  const save = 'src/common/hostFilePublish.ts'
  const reader = 'src/common/automation/wireReader.ts'
  const encoder = 'src/common/automation/wire.ts'
  for (const bin of ['index.cjs', 'mcp.cjs']) {
    assert.ok(report.local[reader][bin] > 0)
    assert.ok(report.local[save][bin] > 0)
    for (const name of ['client', 'phone', 'phoneSession', 'phoneWait', 'workflowRunner', 'workflowLink', 'clientIdentity', 'projectPreflight', 'checkpointControls']) {
      assert.ok(report.local['src/automation/' + name + '.ts'][bin] > 0, name + ' in ' + bin)
    }
    assert.ok(report.local['src/common/automation/workflowProject.ts'][bin] > 0)
    assert.ok(report.local['src/common/automation/workflowVariables.ts'][bin] > 0)
    assert.ok(report.local['src/common/automation/workflowLink.ts'][bin] > 0)
    assert.ok(report.local['src/common/appLinks.ts'][bin] > 0)
    assert.ok(report.local['src/common/automation/reproduction.ts'][bin] > 0)
  }
  for (const [file, bins] of Object.entries(report.local)) {
    assert.ok(!file.startsWith('src/main/'), file)
    if (file.startsWith('src/mcp/')) assert.equal(bins['index.cjs'], undefined, file)
    if (file.startsWith('src/cli/')) assert.equal(bins['mcp.cjs'], undefined, file)
  }
  assert.equal(report.local[encoder], undefined)
  assert.deepEqual(report.mit.sort(), [...requiredMcpInputs,
    'src/automation/checkpointControls.ts',
    'src/common/automation/activityClaim.ts',
    'src/automation/baselineFile.ts', 'src/cli/visualWorkflow.ts', 'src/cli/visualCapture.ts', 'src/cli/visualPixels.ts',
    'src/common/automation/checkpointBaseline.ts', 'src/common/automation/checkpointAnchors.ts',
    'src/common/automation/visualHistory.ts', 'src/common/automation/visualPixels.ts',
    'src/automation/clientIdentity.ts', 'src/common/automation/phone.ts',
    'src/automation/client.ts', 'src/cli/files.ts', 'src/cli/index.ts', 'src/cli/output.ts',
    'src/automation/profile.ts', 'src/automation/start.ts', 'src/common/automation/descriptions.json',
    'src/common/automation/protocol.ts', 'src/automation/discovery.ts', 'src/mcp/index.ts',
    'src/common/automation/mcp.ts', 'src/mcp/options.ts', 'src/automation/phone.ts', 'src/mcp/phoneImage.ts',
    'src/automation/phoneHit.ts', 'src/automation/phoneLayout.ts', 'src/automation/phoneSession.ts', 'src/mcp/phoneTools.ts',
    'src/cli/workflow.ts', 'src/cli/junit.ts', 'src/common/automation/recording.ts', 'src/common/automation/workflow.ts',
    'src/common/automation/workflowDraft.ts', 'src/common/automation/reproduction.ts',
    'src/automation/workflowLink.ts', 'src/common/automation/workflowLink.ts', 'src/common/appLinks.ts',
    'src/common/automation/checkpointReview.ts', 'src/common/automation/reviewFindings.ts',
    'src/common/automation/failureAnalysis.ts',
    'src/automation/phoneClient.ts', 'src/automation/phoneSteps.ts', 'src/automation/workflowRunner.ts', 'src/mcp/workflowTools.ts',
    'src/automation/phoneWait.ts', 'src/automation/projectPreflight.ts', 'src/common/automation/workflowProject.ts',
    'src/common/automation/workflowRetry.ts', 'src/common/automation/workflowEmulator.ts', 'src/common/automation/workflowVariables.ts',
    'src/common/deviceIdentity.ts', 'src/common/automation/workflowVerdict.ts',
  ].sort())
  assert.deepEqual(report.stale, [])
  assert.deepEqual(report.missing, [], 'Unlisted MIT inputs in the current build')
  await t.test('notice audit detects missing shared inputs, stale paths and duplicate entries', () => {
    for (const file of requiredMcpInputs) assert.ok(report.mit.includes(file), file)
    const drift = auditCliInputs(audit, notices.replace(save, encoder) + '\n' + save)
    assert.deepEqual(drift.missing, [save])
    assert.deepEqual(drift.stale, [encoder])
    assert.throws(() => auditCliInputs(audit, save + '\n' + notices), /Duplicate local notice/)
    assert.throws(() => auditCliInputs(audit, notices.replace('content-type@1.0.5', '')), /Missing nested notices/)
  })
  await t.test('standalone audit rejects extra packed files before reading their contents', async () => {
    const { create } = await import('tar')
    const file = path.join(directory, 'extra.tgz')
    await create({ cwd: directory, file, gzip: true, prefix: 'package' }, ['audit/index.cjs.json'])
    assert.throws(() => execFileSync(process.execPath, ['script/check-cli-notices.mjs', file], { stdio: 'pipe' }),
      /Unexpected member package\/audit\/index\.cjs\.json/)
  })
  await t.test('archive audit rejects altered license text and non-MIT metadata of the same size', async () => {
    const { create } = await import('tar')
    const cwd = fs.mkdtempSync(path.join(directory, 'changed-'))
    for (const [name, error] of [
      ['LICENSE', /Different from clean build: LICENSE/],
      ['package.json', /Expected standalone MIT metadata/],
    ]) {
      const original = fs.readFileSync(path.join(directory, name), 'utf8')
      fs.writeFileSync(path.join(cwd, name), original.replace('MIT', 'ISC'))
      const file = path.join(cwd, name + '.tgz')
      await create({ cwd, file, gzip: true, prefix: 'package' }, [name])
      await assert.rejects(checkArchive(file), error)
    }
  })
  const { base64 } = await import('../src/mcp/base64-format.mjs')
  const { regexes } = await import('zod/v4/core')
  const mcp = fs.readFileSync(path.join(directory, 'mcp.cjs'), 'utf8')
  assert.ok(mcp.includes(base64.toString()))
  assert.ok(!mcp.includes(regexes.base64.toString()))
  const nested = fs.readFileSync('vendor/cli-notices/mcp-server-2.4.0.txt', 'utf8')
  assert.match(nested, /content-type@1\.0\.5[\s\S]+Douglas Christopher Wilson/)
  assert.match(nested, /rolldown@1\.0\.0-beta\.57[\s\S]+VoidZero/)
  const pkg = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'))
  assert.equal(pkg.license, 'MIT')
  assert.equal(pkg.bin['scrcpy-plus'], 'index.cjs')
  assert.equal(pkg.dependencies, undefined)
  const result = execFileSync(process.execPath, [path.join(directory, pkg.bin['scrcpy-plus']), 'schema', '--json'], { cwd: os.tmpdir(), encoding: 'utf8' })
  assert.equal(JSON.parse(result).data.apiVersion, 1)
  assert.deepEqual(fs.readFileSync(path.join(directory, 'LICENSE')), fs.readFileSync('LICENSES/MIT.txt'))

  const load = require('./helpers/load-automation.cjs')
  const { checkServiceStatus } = await import('../script/lib/automation-package-check.mjs')
  const profilePath = path.join(directory, 'service-profile')
  const instanceId = 'package-interop'
  const version = require('../package.json').version
  const service = load('src/main/automation/service.ts').createAutomationService({
    instanceId, version, discover: () => { throw Error('service.status requested device discovery') },
  })
  const server = await load('src/main/automation/server.ts').startAutomationServer({
    profilePath, instanceId, dispatch: service.dispatch,
  })
  try {
    const expected = { instanceId, version, apiVersion: 1, pid: process.pid }
    const previous = process.env.SCRCPY_PLUS_TEST_CLIENT_PACKAGE
    if (previous) assert.deepEqual(await checkServiceStatus(path.resolve(previous), profilePath), expected)
    assert.deepEqual(await checkServiceStatus(directory, profilePath), expected)
    await t.test('standalone CLI verifies a desktop baseline over the binary frame transport and writes JUnit', async () => {
      const { execFile } = require('node:child_process')
      const { promisify } = require('node:util')
      const { PNG } = require('pngjs')
      const { CheckpointBaselines, checkpointIdentity } = load('src/main/automation/checkpointBaselines.ts')
      const device = { key: 'android:fixture', connectionId: 'fixture', state: 'ready',
        platform: 'android', transport: 'usb', androidAttachment: 1 }
      const session = { sessionId: 'fixture-session', deviceKey: device.key, platform: device.platform,
        state: 'running', revision: 1 }
      const script = { version: 1, steps: [{ action: 'assert_app', name: 'org.example.fixture' }] }
      const file = path.join(profilePath, 'workflow.json')
      const junit = path.join(profilePath, 'check.xml')
      fs.writeFileSync(file, JSON.stringify(script))
      const size = { width: 4, height: 3, rotation: 0 }
      const sample = new PNG({ ...size })
      sample.data.fill(255)
      const png = PNG.sync.write(sample)
      const store = new CheckpointBaselines(path.join(profilePath, 'data', 'checkpoint-baselines'))
      const saved = await store.save({
        index: 1, identity: checkpointIdentity(script, 1),
        frames: [{ platform: device.platform, shot: { status: 'captured', metadata: { ...size, capturedAt: Date.now() }, png } }],
      }, 0, 'Private fixture note')
      let sequence = 0
      const released = []
      service.register('devices.list', async () => ({ devices: [device] }))
      service.register('sessions.start', async () => ({ ...session, leaseId: 'fixture-lease' }))
      service.register('sessions.wait', async () => session)
      service.register('sessions.get', async () => session)
      service.register('apps.top', async () => ({ name: script.steps[0].name }))
      service.register('screen.capture', async ({ session }) => ({
        frame: { ...size, sessionId: session, frameId: 'sample-' + ++sequence, sequence, generation: 1,
          geometryEpoch: 1, displayRevision: 1, capturedAt: Date.now(), stale: false, clock: 'host', mimeType: 'image/png' },
        bytes: png,
      }))
      service.register('sessions.release', async ({ lease }) => { released.push(lease); return {} })
      const run = promisify(execFile)(process.execPath, [
        path.join(directory, pkg.bin['scrcpy-plus']), 'workflow', 'run', '--profile', profilePath,
        '--file', file, '--device', device.key, '--visual-checkpoint', '1', '--visual-baseline', saved.id,
        '--visual-revision', saved.revision, '--visual-limit', '0.1', '--visual-tolerance', '0,0,0',
        '--require-visual', '--json', '--junit', junit,
      ], { cwd: profilePath, env: { ...process.env, NODE_PATH: '' }, encoding: 'utf8', timeout: 30000 })
      const { stdout } = await run
      assert.equal(run.child.exitCode, 0)
      const { data } = JSON.parse(stdout)
      assert.equal(data.passed, true)
      assert.equal(data.visual.revision, saved.revision)
      assert.equal(data.results[0].visual.status, 'passed')
      assert.equal(data.results[0].visual.global.changed, 0)
      assert.equal(data.results[0].visual.global.total, size.width * size.height)
      assert.ok(sequence >= 2)
      assert.deepEqual(released, ['fixture-lease'])
      const xml = fs.readFileSync(junit, 'utf8')
      assert.match(xml, /classname="ScrcpyPlus.visual"/)
      assert.match(xml, /failures="0"/)
      assert.match(xml, /errors="0"/)
      assert.ok(xml.includes(saved.revision))
      for (const value of [device.key, script.steps[0].name, saved.info.note, saved.id, png.toString('base64')])
        assert.ok(!xml.includes(value) && !stdout.includes(value))
    })
  } finally { await server.close() }
})

test('release package validation rejects missing tools, duplicate tools and invalid bin metadata', async () => {
  assert.ok(fs.existsSync('script/lib/automation-package-check.mjs'))
  const { assertInstalledClient } = await import('../script/lib/automation-package-check.mjs')
  const { operations } = require('./helpers/load-automation.cjs')('src/common/automation/protocol.ts')
  const tools=Object.keys(operations).map(name=>({name:name.replace(/[.-]/g,'_')}))
  const pkg={name:'scrcpy-plus-cli',version:'1.0.5-dev.2',bin:{'scrcpy-plus':'index.cjs','scrcpy-plus-mcp':'mcp.cjs'}}
  assertInstalledClient(pkg,pkg.version,tools,{operations})
  assert.throws(()=>assertInstalledClient(pkg,pkg.version,tools.slice(1),{operations}))
  assert.throws(()=>assertInstalledClient(pkg,pkg.version,[...tools.slice(1),tools[1]],{operations}))
  assert.throws(()=>assertInstalledClient({...pkg,bin:{}},pkg.version,tools,{operations}))
  assert.throws(()=>assertInstalledClient(pkg,'1.0.5-dev.3',tools,{operations}))
})

test('bundled base64 schema pattern preserves padded RFC 4648 acceptance', async () => {
  const { base64 } = await import('../src/mcp/base64-format.mjs')
  const { regexes } = await import('zod/v4/core')
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  for (const c of alphabet) assert.ok(base64.test(c.repeat(4)))
  let samples = ['']
  for (let length = 0; length <= 8; length++) {
    for (const sample of samples) assert.equal(base64.test(sample), regexes.base64.test(sample), sample)
    samples = samples.flatMap(prefix => ['A', '=', '-'].map(c => prefix + c))
  }
  for (const sample of ['Zg==', 'Zh==', '+/8=', 'A'.repeat(8192)]) assert.ok(base64.test(sample))
  for (const sample of ['AAAA\n', '\tYWJj', 'AAAA_', '你好==', 'A'.repeat(8193)]) assert.ok(!base64.test(sample))
})

test('Zod exports the standalone ISO patterns from all three JSON schemas', async t => {
  const { build } = require('esbuild')
  const { cliZodFormats } = await import('../script/lib/cli-zod-formats.mjs')
  const formats = await import('../src/mcp/iso-formats.mjs')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plus-iso-schema-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const outfile = path.join(root, 'schemas.cjs')
  await build({
    stdin: {
      contents: `import * as z from 'zod'
        export const patterns = [z.iso.date(), z.iso.time({ precision: 0 }),
          z.iso.datetime({ precision: 3, offset: true })].map(schema => z.toJSONSchema(schema).pattern)`,
      resolveDir: process.cwd(),
    },
    bundle: true, plugins: [cliZodFormats], platform: 'node', format: 'cjs', outfile,
  })
  assert.deepEqual(require(outfile).patterns, [
    formats.date.source, formats.time({ precision: 0 }).source, formats.datetime({ precision: 3, offset: true }).source,
  ])
})

test('embedded desktop adapter and notices must match a clean build', async t => {
  const { checkEmbeddedMcp } = await import('../script/check-cli-notices.mjs')
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'scrcpy staged mcp-'))
  t.after(() => fs.rmSync(stage, { recursive: true, force: true }))
  const cli = path.join(stage, 'cli')
  execFileSync(process.execPath, ['script/build-cli.mjs', '--out', cli])
  checkEmbeddedMcp(process.cwd(), stage)
  for (const name of ['index.cjs', 'mcp.cjs', 'THIRD_PARTY_LICENSES.txt']) {
    const target = path.join(cli, name)
    const original = fs.readFileSync(target)
    fs.appendFileSync(target, 'old')
    assert.throws(() => checkEmbeddedMcp(process.cwd(), stage), /Stale embedded MCP file/)
    fs.writeFileSync(target, original)
  }
})
