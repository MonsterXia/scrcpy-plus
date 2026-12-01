import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

export function assertInstalledClient(pkg, version, tools, schema) {
  assert.equal(pkg.name, 'scrcpy-plus-cli')
  assert.equal(pkg.version, version)
  assert.deepEqual(pkg.bin, { 'scrcpy-plus': 'index.cjs', 'scrcpy-plus-mcp': 'mcp.cjs' })
  const expected = Object.keys(schema.operations).map(name => name.replace(/[.-]/g, '_')).sort()
  assert.equal(expected.length, 44, 'Unexpected protocol v1 operation count')
  assert.deepEqual(tools.map(tool => tool.name).sort(), expected, 'Installed MCP tool set differs from CLI schema')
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
