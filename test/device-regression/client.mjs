// SPDX-License-Identifier: MIT
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { check, root } from './config.mjs'

const execute = promisify(execFile)
const timeouts = { 'apps.install': 120000, 'sessions.wait': 60000 }
const artifactTypes = { 'screen.capture': 'png', 'webviews.dom': 'html' }

export function cliArgs(operation, params) {
  const argv = operation.split('.')
  for (const [key, value] of Object.entries(params)) {
    const flag = '--' + key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase())
    if (typeof value === 'boolean') {
      if (value) argv.push(flag)
    } else {
      check(typeof value === 'string' || Number.isFinite(value), 'Invalid CLI parameter')
      argv.push(flag + '=' + value)
    }
  }
  return argv
}

function unwrap(result, operation) {
  if (!result?.ok) {
    const code = result?.error?.code
    const label = /^[A-Z_]{1,30}$/.test(code) ? code : 'NO_REPLY'
    const unknown = !result || result.error?.outcome === 'unknown'
    check(false, operation + ' failed (' + label + ')' +
      (unknown ? ' — inspect state before another run' : ''))
  }
  return result.data
}

// CLI and MCP resolve a shared, per-run client. This makes recovery by lease
// possible even when the original "start" reply was lost.
export function createClient(profile, scratch) {
  const name = 'sp-check-' + randomUUID()
  const identity = ['--profile', profile, '--client', name]
  const mcp = new Client({ name: 'sp-check', version: '1' })
  const transport = new StdioClientTransport({
    command: process.execPath, args: [path.join(root, 'dist/cli/mcp.cjs'), ...identity],
    stderr: 'ignore',
  })

  async function cli(operation, params = {}) {
    const timeoutMs = timeouts[operation] ?? 45000
    const args = { ...params }
    const prefix = path.join(scratch, randomUUID())
    const extension = operation === 'layout.dump'
      ? (params.device.startsWith('ios:') ? 'json' : 'xml') : artifactTypes[operation]
    try {
      if (extension) args.output = prefix + '.' + extension
      if (operation === 'input.text') {
        args.textFile = prefix + '.txt'
        await writeFile(args.textFile, args.text, { flag: 'wx', mode: 0o600 })
        delete args.text
      }
      const argv = [path.join(root, 'dist/cli/index.cjs'), ...cliArgs(operation, args),
        ...identity, '--json', '--timeout-ms', String(timeoutMs)]
      const reply = await execute(process.execPath, argv,
        { timeout: timeoutMs + 7000, maxBuffer: 8 * 1024 * 1024, windowsHide: true }).catch(e => e)
      let result
      try { result = JSON.parse(reply.stdout) } catch { /* Missing or partial response. */ }
      const data = unwrap(result, operation)
      if (!extension) return data
      return { ...data, bytes: await readFile(args.output) }
    } finally {
      if (extension) await rm(args.output, { force: true })
      if (operation === 'input.text') await rm(args.textFile, { force: true })
    }
  }

  async function tool(operation, params = {}) {
    const timeoutMs = timeouts[operation] ?? 45000
    const name = operation.replace(/[.-]/g, '_')
    const reply = await mcp.callTool({ name, arguments: { ...params, timeoutMs } },
      undefined, { timeout: timeoutMs + 7000 })
    const result = unwrap(reply.structuredContent, operation)
    if (operation !== 'webviews.dom') return result
    const html = reply.content.find(part => part.type === 'resource' && part.resource.mimeType === 'text/html')
    check(html?.resource?.blob, 'Missing MCP HTML resource')
    return { ...result.artifact, bytes: Buffer.from(html.resource.blob, 'base64') }
  }

  async function close() {
    try { await mcp.close() }
    finally { await rm(path.join(profile, 'automation-clients', name + '.json'), { force: true }) }
  }
  return { cli, tool, connect: () => mcp.connect(transport), close }
}
