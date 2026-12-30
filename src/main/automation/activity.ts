// SPDX-License-Identifier: MIT
import { createHmac, randomBytes } from 'node:crypto'
import { parseActivityClaim } from '../../common/automation/activityClaim'
import { mcpPlatforms, toolAccess, type McpActivity } from '../../common/automation/mcp'
import {
  isRecord, MAX_IMAGE_BYTES, transportOperations, type AutomationContext, type AutomationRequest, type AutomationResult, type ErrorCode,
} from '../../common/automation/protocol'
import { validArtifact } from '../../common/automation/wire'
import type { AutomationSessions } from './sessions'

const omitted = new Set(['doctor', 'schema', 'service.status', 'sessions.get', 'sessions.wait'])
const errors: ErrorCode[] = [
  'INVALID_ARGUMENT', 'VERSION_MISMATCH', 'UNSUPPORTED', 'NOT_FOUND', 'UNAVAILABLE', 'BUSY',
  'UNAUTHORIZED', 'TIMEOUT', 'OUTCOME_UNKNOWN', 'INTERNAL', 'CANCELLED',
]

function reject(row: McpActivity, error: unknown) {
  const code = isRecord(error) && errors.find(item => item === error.code)
  const outcome = isRecord(error) && error.outcome
  row.code = code || 'INTERNAL'
  row.receipt = outcome === 'unknown' || code === 'OUTCOME_UNKNOWN' ? 'unknown'
    : outcome === 'completed' ? 'completed'
    : code === 'UNAUTHORIZED' ? 'denied'
    : outcome !== 'not-started' && (code === 'TIMEOUT' || code === 'CANCELLED') ? 'unknown' : 'failed'
}

function platform(value: unknown) {
  return mcpPlatforms.find(item => item === value)
}

type Sessions = Pick<AutomationSessions, 'get' | 'leases'>

// Alias only the few identity fields needed to relate entries. There is
// no reverse lookup, durable identifier or unbounded map of past targets.
export class ActivityLog {
  readonly entries: McpActivity[] = []
  private salt = randomBytes(32)
  private next = 1
  generation = 0

  clear() {
    this.entries.length = 0
    this.salt = randomBytes(32)
    this.generation++
  }

  private alias(kind: string, value: string) {
    return createHmac('sha256', this.salt).update(kind).update('\0').update(value).digest('hex').slice(0, 12)
  }

  private append(entry: McpActivity) {
    entry.time = Date.now()
    this.entries.unshift(entry)
    this.entries.length = Math.min(30, this.entries.length)
  }

  cleanupFailure(generation: number, session: unknown) {
    const alias = typeof session === 'string' && session ? this.alias('session', session) : undefined
    return (error: unknown) => {
      if (generation !== this.generation) return
      const row: McpActivity = {
        id: this.next++, operation: 'sessions.release', ok: false, receipt: 'failed', time: 0,
        required: toolAccess['sessions.release'],
      }
      if (alias) row.session = alias
      reject(row, error)
      this.append(row)
    }
  }

  private target(row: McpActivity, params: AutomationRequest['params'], clientId: string, sessions: Sessions) {
    const fields = transportOperations[row.operation].parameters
    if (fields.device && typeof params.device === 'string') row.device = this.alias('device', params.device)
    if (fields.bundle && typeof params.bundle === 'string') row.app = this.alias('app', params.bundle)
    // Resolve once, before dispatch. The lease may be released or the
    // session replaced by the time the response arrives.
    try {
      const session = fields.session && typeof params.session === 'string' ? params.session :
        row.operation === 'sessions.release' ? sessions.leases(clientId).find(lease => lease.leaseId === params.lease)?.sessionId
          : undefined
      if (typeof session !== 'string' || !session) return
      row.session = this.alias('session', session)
      const info = sessions.get(session)
      if (info.sessionId !== session || typeof info.deviceKey !== 'string' || !info.deviceKey) return
      row.device = this.alias('device', info.deviceKey)
      row.platform = platform(info.platform)
    } catch { /* Unknown or expired sessions have no confirmed device. */ }
  }

  private observed(row: McpActivity, data: unknown) {
    if (!isRecord(data)) return
    if (row.operation === 'sessions.start' && typeof data.sessionId === 'string' && data.sessionId &&
        typeof data.deviceKey === 'string' && this.alias('device', data.deviceKey) === row.device) {
      row.session = this.alias('session', data.sessionId)
      row.platform = platform(data.platform)
      row.basis = 'session'
    }
    if (row.operation === 'devices.capabilities' && typeof data.key === 'string' &&
        this.alias('device', data.key) === row.device) row.platform = platform(data.platform)
    if (!(data.bytes instanceof Uint8Array) || !data.bytes.length || data.bytes.length > MAX_IMAGE_BYTES) return
    if (row.operation === 'screen.capture' && isRecord(data.frame) && data.frame.stale === false &&
        data.frame.mimeType === 'image/png' && typeof data.frame.frameId === 'string' && data.frame.frameId &&
        typeof data.frame.sessionId === 'string' && this.alias('session', data.frame.sessionId) === row.session) {
      row.basis = 'frame'
      row.frame = this.alias('frame', data.frame.frameId)
    }
    if (!validArtifact(data.artifact, data.bytes.byteLength)) return
    const mime = data.artifact.mimeType
    if (row.operation === 'layout.dump' && (mime === 'application/xml' || mime === 'application/json')) row.basis = 'layout'
    if ((row.operation === 'screen.snapshot' || row.operation === 'mirrors.capture') &&
        (mime === 'image/png' || mime === 'image/jpeg')) row.basis = 'frame'
  }

  begin({ operation, params }: AutomationRequest, context: AutomationContext, sessions: Sessions) {
    if (typeof operation !== 'string' || !Object.hasOwn(transportOperations, operation) ||
        omitted.has(operation) || !isRecord(params)) return
    const generation = this.generation
    const row: McpActivity = { id: this.next++, operation, time: 0, ok: false, receipt: 'failed' }
    if (Object.hasOwn(toolAccess, operation)) row.required = toolAccess[operation]
    if (operation === 'apps.link' || operation === 'apps.link-check') row.required = 'launch'
    const claim = parseActivityClaim(context.activityClaim)
    if (claim) {
      const { callId, ...fields } = claim
      row.claim = { ...fields, group: this.alias('call', callId) }
    }
    this.target(row, params, context.clientId, sessions)
    const frame = ['input.tap', 'input.swipe', 'input.scroll'].includes(operation) && typeof params.frame === 'string'
      ? this.alias('frame', params.frame) : undefined
    let finished = false
    const finish = (result?: AutomationResult, error?: unknown) => {
      if (finished || generation !== this.generation) return
      finished = true
      if (result?.ok === true) {
        row.ok = true
        row.receipt = transportOperations[operation].readOnly ? 'read' : 'delivered'
        if (operation === 'apps.link') {
          const receipt = isRecord(result.data) && result.data.receipt
          row.ok = receipt === 'accepted'
          row.receipt = row.ok ? 'delivered' : receipt === 'rejected' ? 'denied'
            : receipt === 'unsent' || receipt === 'unmatched' ? 'failed' : 'unknown'
        }
        this.observed(row, result.data)
      } else reject(row, result?.error ?? error)
      this.append(row)
    }
    return {
      finish,
      reportActivityFrame: () => {
        // Exclusively signalled by the desktop's frame ledger after validation.
        if (!finished && frame) { row.basis = 'validated-frame'; row.frame = frame }
      },
    }
  }
}
