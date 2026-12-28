import assert from 'node:assert/strict'
import { execFile, execFileSync, spawnSync } from 'node:child_process'
import * as fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { assertFileDigest } from './cli-archive.mjs'

export function assertInstalledClient(pkg, version, tools, schema) {
  assert.equal(pkg.name, 'scrcpy-plus-cli')
  assert.equal(pkg.version, version)
  assert.deepEqual(pkg.bin, { 'scrcpy-plus': 'index.cjs', 'scrcpy-plus-mcp': 'mcp.cjs' })
  const expected = Object.keys(schema.operations).map(name => name.replace(/[.-]/g, '_')).sort()
  assert.equal(expected.length, 44, 'Unexpected protocol v1 operation count')
  assert.deepEqual(tools.map(tool => tool.name).sort(), expected, 'Installed MCP tool set differs from CLI schema')
}

export async function checkInstalledPackage({ directory, install, files, version, desktopProfile }) {
  const modules = path.join(install, 'node_modules')
  const base = path.join(modules, 'scrcpy-plus-cli')
  for (const [file, digest] of Object.entries(files)) {
    await assertFileDigest(path.join(base, file), digest)
  }
  const profile = path.join(directory, 'profile')
  const installed = JSON.parse(await fs.readFile(path.join(base, 'package.json'), 'utf8'))
  assert.equal(installed.license, 'MIT')
  assert.deepEqual(installed.engines, { node: '>=22.12.0' })
  const options = { encoding: 'utf8', cwd: directory, timeout: 30000 }
  const cli = path.join(base, 'index.cjs')
  const schema = JSON.parse(execFileSync(process.execPath, [cli, 'schema', '--json'], options))
  assert.equal(schema.ok, true)
  const missing = spawnSync(process.execPath, [cli, 'doctor', '--profile', profile, '--json'], options)
  assert.equal(missing.status, 4)
  assert.equal(JSON.parse(missing.stdout).error.code, 'UNAVAILABLE')
  const shim = path.join(modules, '.bin', 'scrcpy-plus')
  if (process.platform === 'win32') {
    await fs.access(shim + '.cmd')
    await fs.access(shim + '-mcp.cmd')
  } else {
    const viaShim = JSON.parse(execFileSync(shim, ['schema', '--json'], options))
    assert.deepEqual(viaShim.data, schema.data)
    await fs.access(shim + '-mcp', fs.constants.X_OK)
  }
  const skill = path.join(base, 'skills', 'scrcpy-plus-automation')
  assert.match(await fs.readFile(path.join(skill, 'SKILL.md'), 'utf8'), /references\/commands\.md/)
  const reference = await fs.readFile(path.join(skill, 'references', 'commands.md'), 'utf8')
  for (const name of Object.keys(schema.data.operations))
    assert.ok(reference.includes('`' + name.replace('.', ' ') + '`'), `Missing agent reference for ${name}`)

  const client = new Client({ name: 'installed-package-check', version: '1' },
    { versionNegotiation: { mode: { pin: '2026-07-28' } } })
  const transport = new StdioClientTransport({ command: process.execPath,
    args: [path.join(base, 'mcp.cjs'), '--profile', profile], cwd: directory, stderr: 'pipe' })
  let errors = ''
  transport.stderr?.on('data', chunk => { errors += chunk })
  try {
    await client.connect(transport)
    const list = await client.listTools()
    assertInstalledClient(installed, version, list.tools, schema.data)
    const offline = await client.callTool({ name: 'schema', arguments: {} })
    assert.equal(offline.structuredContent.ok, true)
    const absent = await client.callTool({ name: 'doctor', arguments: {} })
    assert.equal(absent.isError, true)
    assert.equal(absent.structuredContent.error.code, 'UNAVAILABLE')
    assert.equal(errors, '')
    const report = { tools: list.tools.length, cliOffline: true, mcpInstalled: true, serviceAbsent: true, dependenciesBundled: true }
    if (desktopProfile) {
      const status = await checkServiceStatus(base, desktopProfile)
      report.clientVersion = installed.version
      report.desktopPid = status.pid
      report.desktopVersion = status.version
      report.cliAndMcpStatusMatch = true
    }
    return report
  } finally { await client.close() }
}

// Both bins must reach the same live instance, including when checking an older tgz.
export async function checkServiceStatus(packageDir, profile) {
  const args = ['--profile', profile, '--client', 'package-check']
  const { stdout } = await promisify(execFile)(process.execPath,
    [path.join(packageDir, 'index.cjs'), 'service', 'status', ...args, '--json'],
    { cwd: packageDir, encoding: 'utf8', timeout: 30000 }).catch(error => {
      throw new Error(error.stdout?.trim() || error.message, { cause: error })
    })
  const status = JSON.parse(stdout)
  assert.equal(status.ok, true)
  assert.equal(status.data.apiVersion, 1)
  assert.ok(status.data.instanceId && status.data.version)
  const client = new Client({ name: 'installed-desktop-check', version: '1' })
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath,
      args: [path.join(packageDir, 'mcp.cjs'), ...args], cwd: packageDir, stderr: 'pipe' }))
    const mcp = await client.callTool({ name: 'service_status', arguments: {} })
    assert.equal(mcp.structuredContent.ok, true, JSON.stringify(mcp.structuredContent.error))
    assert.deepEqual(mcp.structuredContent.data, status.data)
    return status.data
  } finally { await client.close() }
}
