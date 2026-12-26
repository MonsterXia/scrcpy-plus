// Compare an npm pack tarball to a fresh standalone build, without running the tarball.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { list } from 'tar'

const read = file => readFileSync(file, 'utf8')
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const entries = { 'index.cjs': 'src/cli/index.ts', 'mcp.cjs': 'src/mcp/index.ts' }
const skill = 'skills/scrcpy-plus-automation'
const files = [...Object.keys(entries), 'package.json', 'LICENSE', 'THIRD_PARTY_LICENSES.txt',
  skill + '/SKILL.md', skill + '/references/commands.md']

export function auditCliInputs(directory, notices) {
  const local = new Map()
  const packages = new Map([['esbuild', 0]]) // Both bins include generated interop helpers.
  for (const [bin, entry] of Object.entries(entries)) {
    const graph = JSON.parse(read(path.join(directory, bin + '.json')))
    const outputs = Object.values(graph.outputs)
    assert.equal(outputs.length, 1)
    const [output] = outputs
    assert.equal(output.entryPoint, entry)
    assert.ok(output.inputs[entry].bytesInOutput > 0)
    assert.ok(output.imports.every(item => item.external && isBuiltin(item.path)))
    for (const [file, { bytesInOutput }] of Object.entries(output.inputs)) {
      if (bytesInOutput === 0) continue
      assert.ok(bytesInOutput > 0, 'Invalid byte count for ' + file)
      assert.ok(!file.includes('/node_modules/'), 'Review nested dependency ' + file)
      const dependency = file.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//)
      if (dependency) {
        const name = dependency[1]
        packages.set(name, (packages.get(name) ?? 0) + 1)
      } else {
        if (!local.has(file)) local.set(file, {})
        local.get(file)[bin] = bytesInOutput
      }
    }
  }

  const lock = JSON.parse(read('package-lock.json')).packages
  const dependencies = {}
  for (const [name, inputs] of packages) {
    const base = 'node_modules/' + name
    const { version } = lock[base]
    assert.equal(JSON.parse(read(base + '/package.json')).version, version)
    const license = read(base + (name === 'esbuild' ? '/LICENSE.md' : '/LICENSE'))
    assert.ok(notices.includes(name + ' ' + version + '\n' + license), 'Missing license for ' + name)
    const nested = { '@modelcontextprotocol/server': 'mcp-server', zod: 'zod' }[name]
    if (nested) {
      const source = read(`vendor/cli-notices/${nested}-${version}.txt`)
      assert.ok(source.trim() && notices.includes(source), 'Missing nested notices for ' + name)
    }
    dependencies[name] = { version, inputs }
  }

  // Only paths in the local section before the project's MIT text count.
  const start = notices.indexOf(read('LICENSES/MIT.txt'))
  assert.notEqual(start, -1, 'Missing local MIT license')
  const listed = notices.slice(0, start).split(/\r?\n/).filter(Boolean)
  assert.equal(new Set(listed).size, listed.length, 'Duplicate local notice')
  // package.json supplies only the release version. Every bundled local source must be listed.
  const mit = [...local.keys()].filter(file => file !== 'package.json')
  const missing = mit.filter(file => !listed.includes(file))
  const stale = listed.filter(file => !mit.includes(file))
  return { local: Object.fromEntries(local), dependencies, mit, missing, stale }
}

// The desktop ASAR ships the CLI, stdio adapter and notices. Compare
// against a clean build so an old or modified dist/cli cannot ship unnoticed.
export function checkEmbeddedMcp(root, stage) {
  const directory = mkdtempSync(path.join(tmpdir(), 'scrcpy-mcp-audit-'))
  try {
    execFileSync(process.execPath, ['script/build-cli.mjs', '--out', directory], { cwd: root })
    const cli = path.join(stage, 'cli')
    assert.ok(lstatSync(cli).isDirectory(), 'Expected staged cli directory')
    for (const name of ['index.cjs', 'mcp.cjs', 'THIRD_PARTY_LICENSES.txt']) {
      const file = path.join(cli, name)
      assert.ok(lstatSync(file).isFile() && readFileSync(file).equals(readFileSync(path.join(directory, name))),
        'Stale embedded MCP file: cli/' + name + '. Run npm run build:cli')
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

export async function checkArchive(file) {
  const tgz = readFileSync(file)
  const directory = mkdtempSync(path.join(tmpdir(), 'scrcpy-cli-audit-'))
  try {
    execFileSync(process.execPath, ['script/build-cli.mjs', '--out', directory, '--metafile-dir', directory])
    const hashes = new Map()
    await list({ input: [tgz], strict: true, async onEntry(entry) {
      const name = entry.path.slice('package/'.length)
      assert.ok(entry.path.startsWith('package/') && files.includes(name), 'Unexpected member ' + entry.path)
      assert.equal(entry.type, 'File')
      assert.ok(!hashes.has(name), 'Duplicate member ' + name)
      if (name in entries) assert.ok(entry.mode & 0o111, 'Missing executable bit for ' + name)
      const source = name === 'LICENSE' ? 'LICENSES/MIT.txt' : path.join(name.startsWith('skills/') ? '.agents' : directory, name)
      const expected = readFileSync(source)
      assert.equal(entry.size, expected.length, 'Unexpected size for ' + name)
      const bytes = await entry.bytes()
      if (name === 'package.json') {
        const pkg = JSON.parse(Buffer.from(bytes).toString('utf8'))
        assert.equal(pkg.license, 'MIT', 'Expected standalone MIT metadata')
      }
      assert.ok(expected.equals(bytes), 'Different from clean build: ' + name)
      hashes.set(name, sha256(bytes))
    } })
    assert.deepEqual([...hashes.keys()].sort(), [...files].sort())
    const audit = auditCliInputs(directory, read(path.join(directory, 'THIRD_PARTY_LICENSES.txt')))
    return { sha256: sha256(tgz), files: Object.fromEntries(hashes), ...audit }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  assert.equal(process.argv.length, 3, 'Usage: node script/check-cli-notices.mjs <package.tgz>')
  const report = await checkArchive(process.argv[2])
  console.log(JSON.stringify(report, null, 2))
  if (report.missing.length || report.stale.length) process.exitCode = 1
}
