// SPDX-License-Identifier: MIT
import { enabledTools, mcpAccess, mcpPlatforms, type McpPolicy } from './mcp'

const purposes = ['inspect', 'navigate', 'verify', 'enter', 'manage'] as const
export interface ActivityClaim extends McpPolicy {
  tool: string
  callId: string
  purpose?: typeof purposes[number]
  locator?: 'id' | 'coordinates'
}

export function activityPurpose(value: unknown): ActivityClaim['purpose'] {
  return purposes.find(purpose => purpose === value)
}

function subset<T extends string>(value: unknown, allowed: readonly T[]): value is T[] {
  return Array.isArray(value) && value.length > 0 && value.length <= allowed.length &&
    new Set(value).size === value.length && Array.from(value).every(key => allowed.includes(key))
}

// Claims only describe the adapter's tool call. They can never grant access,
// identify the caller or attest to an observation made by the desktop.
export function parseActivityClaim(value: unknown): ActivityClaim | undefined {
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return
  const fields = ['tool', 'callId', 'mode', 'allow', 'platforms', 'purpose', 'locator']
  if (Object.keys(value).some(key => !fields.includes(key)) ||
      fields.slice(0, 5).some(key => !Object.hasOwn(value, key))) return
  const item = value as Record<string, unknown>
  const { tool, callId, mode, allow, platforms } = item
  if (typeof tool !== 'string' || typeof callId !== 'string' ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(callId) ||
      (mode !== 'simple' && mode !== 'automation' && mode !== 'full') ||
      !subset(allow, mcpAccess) || !allow.includes('view') || !subset(platforms, mcpPlatforms) ||
      (mode === 'full' ? platforms.length !== mcpPlatforms.length : allow.includes('manage') || allow.includes('shell')))
    return
  const claim: ActivityClaim = { tool, callId, mode, allow: [...allow], platforms: [...platforms] }
  if (!enabledTools(claim).includes(tool)) return
  if (Object.hasOwn(item, 'purpose')) {
    const purpose = activityPurpose(item.purpose)
    if (!purpose) return
    claim.purpose = purpose
  }
  if (Object.hasOwn(item, 'locator')) {
    if (tool !== 'phone_tap' || (item.locator !== 'id' && item.locator !== 'coordinates')) return
    claim.locator = item.locator
  }
  return claim
}
