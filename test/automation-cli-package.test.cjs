const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const requiredMcpInputs = [
  'src/common/automation/wireReader.ts', 'src/main/lib/devices/deviceFileSave.ts',
  'src/mcp/base64-format.mjs', 'src/mcp/iso-formats.mjs', 'src/mcp/tools-only-shim.mjs',
]

test('standalone notices include CLI-only and shared MIT inputs once and omit zero-byte re-exports', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plus-cli-notices-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const file of ['script/build-cli.mjs', 'script/lib/cli-zod-formats.mjs', 'package.json',
    'LICENSE', 'LICENSES/MIT.txt', '.agents/skills/scrcpy-plus-automation']) {
    fs.cpSync(file, path.join(root, file), { recursive: true })
  }
  fs.symlinkSync(path.resolve('node_modules'), path.join(root, 'node_modules'), 'junction')
  function write(file, source) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), source)
  }
  const marker = '// SPDX-License-Identifier: MIT\n'
  const shared = 'src/common/shared.ts'
  const cliOnly = 'src/cli/only.ts'
  const mcpOnly = 'src/mcp/extra.ts'
  const zero = 'src/cli/reexport.ts'
  const mcpSources = [...requiredMcpInputs, shared, mcpOnly]
  for (const file of mcpSources) write(file, marker + 'console.log("included")')
  write(cliOnly, '// SPDX-License-Identifier: MIT\r\nexport const value = 42')
  write(zero, marker + "export { value } from './only'\nexport function unused() {}")
  write('src/cli/index.ts', `// SPDX-License-Identifier: MIT-0
    import '../common/shared'
    import { value } from './reexport'
    console.log(value)`)
  const imports = mcpSources.map(file => `import '../${file.slice(4)}'`)
  write('src/mcp/index.ts', imports.join('\n') + '\nconsole.log("mcp")')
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
  const listed = notices.split(license)[0].trimEnd().split('\n')
  assert.deepEqual(listed, [...requiredMcpInputs, cliOnly, mcpOnly, shared].sort())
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
  const { auditCliInputs } = await import('../script/check-cli-notices.mjs')
  const report = auditCliInputs(audit, notices)
  assert.deepEqual(Object.keys(report.dependencies).sort(), [
    '@modelcontextprotocol/core', '@modelcontextprotocol/server', 'esbuild', 'zod',
  ])
  const save = 'src/main/lib/devices/deviceFileSave.ts'
  const reader = 'src/common/automation/wireReader.ts'
  const encoder = 'src/common/automation/wire.ts'
  for (const bin of ['index.cjs', 'mcp.cjs']) {
    assert.ok(report.local[reader][bin] > 0)
    assert.ok(report.local[save][bin] > 0)
  }
  assert.equal(report.local[encoder], undefined)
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
  const { base64 } = await import('../src/mcp/base64-format.mjs')
  const { regexes } = await import('zod/v4/core')
  const mcp = fs.readFileSync(path.join(directory, 'mcp.cjs'), 'utf8')
  assert.ok(mcp.includes(base64.toString()))
  assert.ok(!mcp.includes(regexes.base64.toString()))
  const nested = fs.readFileSync('vendor/cli-notices/mcp-server-2.4.0.txt', 'utf8')
  assert.match(nested, /content-type@1\.0\.5[\s\S]+Douglas Christopher Wilson/)
  assert.match(nested, /rolldown@1\.0\.0-beta\.57[\s\S]+VoidZero/)
  const pkg = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'))
  assert.equal(pkg.bin['scrcpy-plus'], 'index.cjs')
  assert.equal(pkg.dependencies, undefined)
  const result = execFileSync(process.execPath, [path.join(directory, pkg.bin['scrcpy-plus']), 'schema', '--json'], { cwd: os.tmpdir(), encoding: 'utf8' })
  assert.equal(JSON.parse(result).data.apiVersion, 1)
  assert.ok(fs.readFileSync(path.join(directory, 'LICENSE'), 'utf8').length > 100)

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
