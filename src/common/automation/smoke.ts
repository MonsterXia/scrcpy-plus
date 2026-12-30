// SPDX-License-Identifier: MIT
import type { DeploymentRow, PackageMetadata, Platform } from './deployment'
import type { Workflow } from './workflow'
import { mappedApp } from './workflowProject'
import { appliesTo } from './phone'
import { isRecord } from './protocol'

export function smokeMatches(script: Workflow, app: string, row: DeploymentRow) {
  // The automatic post-install smoke check has no link confirmation.
  if (script.steps.some(step => step.action === 'open_link')) return false
  if (!script.steps.length || !row.expected || mappedApp(script.project, app, row.platform) !== row.expected) return false
  return script.steps.every(step => {
    if (!appliesTo(step, row.platform) || (step.action !== 'open_app' && step.action !== 'assert_app')) return true
    const identifier = 'app' in step ? mappedApp(script.project, step.app, row.platform) : step.name
    return identifier === row.expected
  })
}

export const untestedReasons = [
  'install', 'identity', 'version', 'evidence', 'connection', 'user', 'excluded', 'cancelled', 'preflight', 'foreground',
] as const
export type UntestedReason = typeof untestedReasons[number]
export type AppVersion = Pick<PackageMetadata, 'version' | 'versionCode'>

// No connection, package identifier, user, file name or script parameters leave the live plan.
export interface SmokeEvidence {
  platform: Platform
  // Position in this deployment only. A later deployment may reorder phones.
  slot?: number
  target?: AppVersion
  installed?: AppVersion
  reason?: UntestedReason
}

export function versionEvidence(value: unknown): AppVersion | undefined {
  if (!isRecord(value)) return
  const valid = (part: unknown): part is string =>
    typeof part === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,63}$/.test(part)
  const version = valid(value.version) ? value.version : ''
  const versionCode = valid(value.versionCode) ? value.versionCode : undefined
  if (version || versionCode) return { version, versionCode }
}

export function smokeEvidence(row: DeploymentRow): SmokeEvidence {
  const { platform, metadata, installed } = row
  const target = versionEvidence(metadata)
  const observed = versionEvidence(installed)
  let reason: UntestedReason | undefined
  if (row.status === 'disconnected') reason = 'connection'
  else if (row.status === 'user-changed') reason = 'user'
  else if (row.status !== 'success' && row.status !== 'unknown') reason = 'install'
  else if (!metadata || !installed) reason = 'evidence'
  else if (metadata.identifier !== row.expected || installed.identifier !== row.expected) reason = 'identity'
  else if (!target?.version || !target.versionCode || !observed?.version || !observed.versionCode ||
      (platform === 'android' && !row.user)) reason = 'evidence'
  else if (target.version !== observed.version || target.versionCode !== observed.versionCode) reason = 'version'
  else if (row.status !== 'success') reason = 'install'
  return { platform, target, installed: observed, reason }
}
