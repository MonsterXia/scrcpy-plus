// SPDX-License-Identifier: MIT
import type { ActivityClaim } from './activityClaim'
import type { ErrorCode } from './protocol'
import { phonePlatforms as mcpPlatforms, type PhonePlatform } from './phone'
export { mcpPlatforms, type PhonePlatform }
export const mcpClients = ['codex', 'claude', 'cursor', 'json'] as const
export type McpClient = (typeof mcpClients)[number]
export const mcpAccess = ['view', 'input', 'launch', 'manage', 'shell'] as const
export type McpAccess = (typeof mcpAccess)[number]
export type McpMode = 'simple' | 'automation' | 'full'
export interface McpPreferences {
  client: McpClient
  mode: McpMode
  platforms: PhonePlatform[]
  input: boolean
  launch: boolean
  manage: boolean
  shell: boolean
  autoStart: boolean
}
export const defaultMcpPreferences: McpPreferences = {
  client: 'codex',
  mode: 'simple',
  platforms: [...mcpPlatforms],
  input: true,
  launch: true,
  manage: false,
  shell: false,
  autoStart: true,
}
export function validPreferences(value: unknown): value is McpPreferences {
  if (!value || typeof value !== 'object') return false
  const p = value as McpPreferences
  return (
    mcpClients.includes(p.client) &&
    (p.mode === 'simple' || p.mode === 'automation' || p.mode === 'full') &&
    Array.isArray(p.platforms) &&
    p.platforms.length > 0 &&
    p.platforms.every((platform) => mcpPlatforms.includes(platform)) &&
    new Set(p.platforms).size === p.platforms.length &&
    [p.input, p.launch, p.manage, p.shell, p.autoStart].every((flag) => typeof flag === 'boolean')
  )
}
export interface McpPolicy {
  mode: McpMode
  platforms: readonly PhonePlatform[]
  allow: readonly McpAccess[]
}
export function policyFor(p: McpPreferences): McpPolicy {
  const allow: McpAccess[] = ['view']
  if (p.input) allow.push('input')
  if (p.launch) allow.push('launch')
  if (p.mode === 'full' && p.manage) allow.push('manage')
  if (p.mode === 'full' && p.shell) allow.push('shell')
  return {
    mode: p.mode,
    platforms: p.mode !== 'full' ? p.platforms : mcpPlatforms,
    allow,
  }
}

// Explicit allowlist used both when advertising and when dispatching a tool.
// Unknown operations are never admitted by the view-only preset.
export const toolAccess: Record<string, McpAccess> = {
  phone_list: 'view',
  phone_observe: 'view',
  phone_wait: 'view',
  phone_tap: 'input',
  phone_swipe: 'input',
  phone_type: 'input',
  phone_home: 'input',
  phone_back: 'input',
  phone_open_app: 'launch',
  'service.status': 'view',
  doctor: 'view',
  schema: 'view',
  'devices.list': 'view',
  'devices.capabilities': 'view',
  'sessions.start': 'view',
  'sessions.list': 'view',
  'sessions.get': 'view',
  'sessions.wait': 'view',
  'sessions.leases': 'view',
  'sessions.release': 'view',
  'sessions.stop': 'view',
  'screen.capture': 'view',
  'screen.snapshot': 'view',
  'layout.dump': 'view',
  'mirrors.capture': 'view',
  'mirrors.layout': 'view',
  'apps.list': 'view',
  'apps.info': 'view',
  'apps.top': 'view',
  'overview.get': 'view',
  'processes.list': 'view',
  'files.list': 'view',
  'logs.capture': 'view',
  'ports.list': 'view',
  'webviews.list': 'view',
  'webviews.dom': 'view',
  'input.tap': 'input',
  'input.text': 'input',
  'input.key': 'input',
  'input.swipe': 'input',
  'input.scroll': 'input',
  'mirrors.arrange': 'input',
  'mirrors.focus': 'input',
  'apps.start': 'launch',
  'apps.install': 'manage',
  'apps.stop': 'manage',
  'apps.uninstall': 'manage',
  'apps.clear-data': 'manage',
  'apps.clear-cache': 'manage',
  'processes.stop': 'manage',
  'ports.add': 'manage',
  'ports.remove': 'manage',
  'shell.run': 'shell',
}
export const workflowTools = [
  'phone_parallel', 'phone_test', 'phone_record', 'phone_replay', 'phone_draft', 'phone_review',
  'phone_analyze_failure',
] as const
export function enabledTools(policy: McpPolicy) {
  const names = Object.keys(toolAccess).filter(
    (name) =>
      name.startsWith('phone_') === (policy.mode !== 'full') && policy.allow.includes(toolAccess[name]),
  )
  // Each step of every workflow is checked against the same grants before execution.
  if (policy.mode === 'automation' && policy.allow.includes('view')) {
    names.push(...workflowTools)
    if (policy.allow.includes('input')) names.push('phone_explore')
  }
  return names
}

// The client declaration is advisory. Only the desktop supplies the
// operation, target aliases, verified evidence and actual receipt.
export interface McpActivity {
  id: number
  time: number
  operation: string
  ok: boolean
  device?: string
  session?: string
  app?: string
  frame?: string
  platform?: PhonePlatform
  required?: McpAccess
  claim?: Omit<ActivityClaim, 'callId'> & { group: string }
  basis?: 'validated-frame' | 'frame' | 'layout' | 'session'
  receipt: 'denied' | 'delivered' | 'completed' | 'unknown' | 'failed' | 'read'
  code?: ErrorCode
}

export interface McpSetup {
  preferences: McpPreferences
  configuration: string
  available: boolean
  packaged: boolean
  ready: boolean
  tools: number
  readonly pendingDrafts: number
  activity: McpActivity[]
}
export type IpcMcpSetup = (preferences?: McpPreferences, command?: 'clear-activity') => Promise<McpSetup>
export type IpcMcpTest = () => Promise<{ ok: boolean; tools: number }>
