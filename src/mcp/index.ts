// SPDX-License-Identifier: MIT
import { Server } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { randomUUID } from 'node:crypto'
import { callAutomation, resolveClientId } from '../automation/client'
import { startService } from '../automation/start'
import { enabledTools, mcpAccess, mcpPlatforms } from '../common/automation/mcp'
import type { McpPolicy } from '../common/automation/mcp'
import { PhoneController } from '../automation/phone'
import { phoneClient } from '../automation/phoneClient'
import { annotateFrame } from './phoneImage'
import { automationTools, PhoneAutomation } from './workflowTools'
import { phoneTools, validatePhoneTool } from './phoneTools'
import { mcpOptions } from './options'
import {
  AutomationFault,
  failure,
  isRecord,
  operations,
  parseRequest,
  publicSchema,
  success,
} from '../common/automation/protocol'
import type { AutomationResult } from '../common/automation/protocol'
import { version } from '../../package.json'

const desktopOnly = new Set(['phone_draft', 'phone_review', 'phone_analyze_failure'])
const nonDestructive = new Set([
  'devices.list',
  'devices.capabilities',
  'sessions.start',
  'mirrors.arrange',
  'mirrors.focus',
  'phone_list',
  'phone_observe',
  'phone_wait',
  'phone_record',
  ...desktopOnly,
])
const legacy: McpPolicy = {
  mode: 'full',
  platforms: mcpPlatforms,
  allow: mcpAccess,
}

export function createMcpServer(
  profilePath: string,
  clientName: string,
  policy: McpPolicy = legacy,
  autoStart = false,
) {
  const server = new Server({ name: 'scrcpy-plus', version }, { capabilities: { tools: {} } })
  const simple = policy.mode === 'simple'
  const definitions: Record<
    string,
    {
      description: string
      readOnly: boolean
      parameters: Record<string, unknown>
      required: readonly string[]
    }
  > = policy.mode === 'automation' ? automationTools(policy) : simple ? phoneTools : operations
  const names = new Map(enabledTools(policy).map((name) => [name.replace(/[.-]/g, '_'), name]))
  let starting: Promise<AutomationResult> | undefined
  async function ensureDesktop(clientId: string, deadline: number, signal: AbortSignal) {
    if (!autoStart) return
    // Check once per tool call, before any writes. Never relaunch to replay a failed action.
    starting ??= startService(process.execPath, [], clientId, {
      profilePath,
      deadline,
      signal,
    }).finally(() => {
      starting = undefined
    })
    await starting
  }
  const call = phoneClient(profilePath)
  const phone = simple ? new PhoneController(call, policy.platforms, { annotate: annotateFrame }) : undefined
  const automation =
    policy.mode === 'automation'
      ? new PhoneAutomation(call, policy, annotateFrame, (deadline, signal) =>
          ensureDesktop('mcp-bootstrap', deadline, signal),
        )
      : undefined
  server.onclose = () => {
    phone?.close()
    automation?.close()
  }
  server.setRequestHandler('tools/list', async () => ({
    tools: Array.from(names, ([name, operation]) => {
      const definition = definitions[operation]
      return {
        name,
        description: definition.description,
        inputSchema: {
          type: 'object' as const,
          properties: {
            ...definition.parameters,
            timeoutMs: { type: 'integer', minimum: 1, maximum: 600000 },
          },
          required: [...definition.required],
          additionalProperties: false,
        },
        annotations: {
          readOnlyHint: definition.readOnly,
          destructiveHint: !definition.readOnly && !nonDestructive.has(operation),
          idempotentHint: definition.readOnly,
          openWorldHint: !desktopOnly.has(operation),
        },
      }
    }),
  }))
  server.setRequestHandler('tools/call', async (request, ctx) => {
    const requestId = randomUUID()
    let result: AutomationResult
    try {
      const operation = names.get(request.params.name)
      if (!operation) throw new AutomationFault('INVALID_ARGUMENT', 'Unknown or disabled automation tool')
      const { timeoutMs, ...params } = request.params.arguments ?? {}
      const signal = ctx.mcpReq.signal
      if (automation) {
        result = success(requestId, await automation.run(operation, params, timeoutMs, signal))
      } else if (phone) {
        const deadline = Date.now() + validatePhoneTool(operation, params, timeoutMs)
        await ensureDesktop('mcp-bootstrap', deadline, signal)
        result = success(requestId, await phone.run(operation, params, deadline, signal))
      } else {
        const parsed = parseRequest({
          apiVersion: 1,
          requestId,
          clientId: 'offline',
          operation,
          params,
          timeoutMs,
        })
        const deadline = Date.now() + parsed.timeoutMs
        if (operation === 'schema') {
          const schema = publicSchema()
          for (const key of Object.keys(schema.operations))
            if (!names.has(key.replace(/[.-]/g, '_'))) delete schema.operations[key]
          result = success(requestId, schema)
        } else {
          const clientId = await resolveClientId(profilePath, clientName)
          await ensureDesktop(clientId, deadline, signal)
          result = await callAutomation({ ...parsed, clientId }, { profilePath, deadline, signal })
        }
      }
    } catch (error) {
      result = failure(requestId, error)
    }
    return toMcpResult(result, !!automation)
  })
  return server
}
function toMcpResult(result: AutomationResult, automation: boolean) {
  const content: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; data: string; mimeType: string }
    | {
        type: 'resource'
        resource: { uri: string; mimeType: string; blob: string }
      }
  > = []
  let structuredContent: Record<string, unknown> = { ...result }
  if (automation && result.ok && isRecord(result.data) && Array.isArray(result.data.results)) {
    const results = result.data.results.map((row) => {
      if (!isRecord(row) || !isRecord(row.screen) || !(row.screen.bytes instanceof Uint8Array)) return row
      const { bytes, ...screen } = row.screen
      content.push({
        type: 'image',
        data: Buffer.from(bytes).toString('base64'),
        mimeType: 'image/png',
      })
      return { ...row, screen: { ...screen, imageIndex: content.length } }
    })
    structuredContent = { ...result, data: { ...result.data, results } }
  } else if (result.ok && isRecord(result.data) && result.data.bytes instanceof Uint8Array) {
    const { bytes, ...data } = result.data
    structuredContent = { ...result, data }
    if (isRecord(data.frame))
      content.push({
        type: 'image',
        data: Buffer.from(bytes).toString('base64'),
        mimeType: 'image/png',
      })
    else if (
      isRecord(data.artifact) &&
      (data.artifact.mimeType === 'image/png' || data.artifact.mimeType === 'image/jpeg')
    )
      content.push({
        type: 'image',
        data: Buffer.from(bytes).toString('base64'),
        mimeType: data.artifact.mimeType,
      })
    else if (isRecord(data.artifact))
      content.push({
        type: 'resource',
        resource: {
          uri: `urn:uuid:${data.artifact.artifactId}`,
          mimeType: String(data.artifact.mimeType),
          blob: Buffer.from(bytes).toString('base64'),
        },
      })
    else throw new AutomationFault('INTERNAL', 'Invalid binary tool result')
  }
  content.unshift({ type: 'text', text: JSON.stringify(structuredContent) })
  return { content, structuredContent, isError: !result.ok }
}
if (require.main === module) {
  try {
    const args = mcpOptions(process.argv.slice(2)),
      handle = serveStdio(() => createMcpServer(args.profilePath, args.client, args.policy, args.autoStart))
    const stop = () => {
      void handle.close().catch(() => {
        process.exitCode = 1
      })
    }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  } catch {
    process.stderr.write('Invalid MCP startup options\n')
    process.exitCode = 2
  }
}
