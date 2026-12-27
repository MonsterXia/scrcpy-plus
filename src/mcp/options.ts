// SPDX-License-Identifier: MIT
import * as path from 'node:path'
import { defaultProfile } from '../automation/profile'
import { mcpAccess, mcpPlatforms } from '../common/automation/mcp'
import type { McpPolicy } from '../common/automation/mcp'
import { invalid } from '../common/automation/protocol'

function allowed<T extends string>(values: string | undefined, choices: readonly T[]) {
  if (!values) return choices
  const list = values.split(',') as T[]
  if (list.some((item) => !choices.includes(item)) || new Set(list).size !== list.length)
    invalid('Invalid MCP options')
  return list
}

export function mcpOptions(argv: string[]) {
  const values: Record<string, string> = {}
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i]
    if (Object.hasOwn(values, key)) invalid('Duplicate MCP option')
    if (key === '--auto-start') {
      // Only the installed adapter can launch its own desktop executable.
      if (!process.versions.electron || path.basename(path.dirname(__dirname)) !== 'app.asar')
        invalid('Requires installed desktop app')
      values[key] = 'true'
      continue
    }
    const value = argv[++i]
    if (
      !['--profile', '--client', '--mode', '--platforms', '--allow'].includes(key) ||
      !value ||
      value.startsWith('--')
    )
      invalid('Invalid MCP option')
    values[key] = value
  }
  const profilePath = values['--profile'] ?? defaultProfile()
  const client = values['--client'] ?? 'mcp'
  const mode = values['--mode'] ?? 'full'
  if (!path.isAbsolute(profilePath) || !/^[a-zA-Z0-9_-]{1,64}$/.test(client))
    invalid('Invalid profile path or client name')
  if (mode !== 'simple' && mode !== 'automation' && mode !== 'full') invalid('Unknown tool mode')
  if (mode === 'full' && values['--platforms']) invalid('Platform selection requires simple or automation mode')
  const platforms = allowed(values['--platforms'], mcpPlatforms)
  const allow = allowed(
    values['--allow'],
    mode !== 'full' ? (['view', 'input', 'launch'] as const) : mcpAccess,
  )
  if (!allow.includes('view')) invalid('View access is required')
  const policy: McpPolicy = { mode, platforms, allow }
  return { profilePath, client, policy, autoStart: !!values['--auto-start'] }
}
