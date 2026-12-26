// SPDX-License-Identifier: MIT
import type { McpPreferences } from '../../common/automation/mcp'
import { enabledTools, policyFor } from '../../common/automation/mcp'

export interface McpRuntime {
  executable: string
  script: string
  profile: string
  packaged: boolean
}
export function mcpLaunch(runtime: McpRuntime, settings: McpPreferences) {
  const policy = policyFor(settings)
  const args = [
    runtime.script,
    '--profile',
    runtime.profile,
    '--client',
    'mcp-' + settings.client,
    '--mode',
    policy.mode,
    '--allow',
    policy.allow.join(','),
  ]
  if (policy.mode !== 'full') args.push('--platforms', policy.platforms.join(','))
  if (runtime.packaged && settings.autoStart) args.push('--auto-start')
  const spec = { command: runtime.executable, args, env: { ELECTRON_RUN_AS_NODE: '1' } }
  const configuration =
    settings.client === 'codex'
      ? [
          '[mcp_servers.scrcpy-plus]',
          'command = ' + JSON.stringify(spec.command),
          'args = ' + JSON.stringify(spec.args),
          '[mcp_servers.scrcpy-plus.env]',
          'ELECTRON_RUN_AS_NODE = "1"',
        ].join('\n')
      : JSON.stringify(
          {
            mcpServers: {
              'scrcpy-plus': settings.client === 'claude' ? { type: 'stdio', ...spec } : spec,
            },
          },
          null,
          2,
        )
  const names = enabledTools(policy).map((name) => name.replace(/[.-]/g, '_'))
  return { spec, configuration, names }
}
