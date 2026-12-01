const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
test('built CLI package runs outside repository with no application or native dependencies', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'plus-cli-package-')); t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const audit = path.join(directory, 'audit')
  execFileSync(process.execPath, ['script/build-cli.mjs', '--out', directory, '--metafile-dir', audit], { stdio: 'pipe' })
  for (const [bin, entry] of [['index.cjs', 'src/cli/index.ts'], ['mcp.cjs', 'src/mcp/index.ts']]) {
    const graph = JSON.parse(fs.readFileSync(path.join(audit, bin + '.json'), 'utf8'))
    const [output] = Object.values(graph.outputs)
    assert.equal(output.entryPoint, entry)
    assert.ok(output.inputs[entry].bytesInOutput > 0)
    assert.ok(output.imports.every(item => item.external && require('node:module').isBuiltin(item.path)))
  }
  const notices = fs.readFileSync(path.join(directory, 'THIRD_PARTY_LICENSES.txt'), 'utf8')
  for (const [name, license] of [['@modelcontextprotocol/server', 'LICENSE'], ['@modelcontextprotocol/core', 'LICENSE'],
    ['zod', 'LICENSE'], ['esbuild', 'LICENSE.md']]) {
    const base = path.join('node_modules', name)
    const { version } = JSON.parse(fs.readFileSync(path.join(base, 'package.json'), 'utf8'))
    assert.ok(notices.includes(name + ' ' + version + '\n' + fs.readFileSync(path.join(base, license), 'utf8')))
  }
  const nested = fs.readFileSync('vendor/cli-notices/mcp-server-2.4.0.txt', 'utf8')
  assert.ok(notices.includes(nested))
  assert.match(notices, /Copyright \(c\) 2010-2018 Diego Perini/)
  assert.ok(notices.includes(fs.readFileSync('vendor/cli-notices/zod-4.6.7.txt', 'utf8')))
  assert.match(nested, /fast-uri@3\.1\.8[\s\S]+Gary Court/)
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
