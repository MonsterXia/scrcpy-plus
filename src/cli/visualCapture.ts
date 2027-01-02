// SPDX-License-Identifier: MIT
import { setTimeout as delay } from 'node:timers/promises'
import { childContext, type PhoneRequest } from '../automation/phoneSession'
import type { ReadCheckpoint } from '../common/automation/desktopWorkflow'
import type { FrameMetadata } from '../common/automation/frames'
import {
  AutomationFault, checkContext, FrameGenerationChanged, isRecord, MAX_IMAGE_BYTES, type AutomationContext,
} from '../common/automation/protocol'

const maxAgeMs = 2000
const maxClockWaitMs = 2
function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function unavailable(): never {
  throw new AutomationFault('UNAVAILABLE', 'No current checkpoint frame')
}

function sameDisplay(a: FrameMetadata, b: FrameMetadata) {
  return a.generation === b.generation && a.geometryEpoch === b.geometryEpoch &&
    a.width === b.width && a.height === b.height && a.rotation === b.rotation
}

export function visualCapture(call: PhoneRequest): ReadCheckpoint {
  // Keep the wire revision available to this frame's optional control guard.
  // Multiple devices can be between hierarchy reads at the same time.
  const revisions = new WeakMap<FrameMetadata, number>()
  async function owner(session: string, c: AutomationContext) {
    checkContext(c)
    const info = await call('sessions.get', { session }, c)
    checkContext(c)
    if (!isRecord(info) || info.sessionId !== session || info.state !== 'running' ||
        !positive(info.revision) || typeof info.deviceKey !== 'string' || !info.deviceKey.trim() ||
        (info.platform !== 'android' && info.platform !== 'harmony' && info.platform !== 'ios')) unavailable()
    return { device: info.deviceKey, platform: info.platform, revision: info.revision }
  }
  async function screen(session: string, c: AutomationContext) {
    checkContext(c)
    const result = await call('screen.capture', { session, maxAgeMs, allowStale: false }, c)
    checkContext(c)
    if (!isRecord(result) || !isRecord(result.frame) || !(result.bytes instanceof Uint8Array) ||
        !result.bytes.byteLength || result.bytes.byteLength > MAX_IMAGE_BYTES) unavailable()
    const { sessionId, frameId, clock, mimeType, stale, sequence, capturedAt, generation, displayRevision,
      width, height, rotation, geometryEpoch } = result.frame
    if (sessionId !== session || typeof frameId !== 'string' || !frameId.trim() ||
        clock !== 'host' || mimeType !== 'image/png' || stale !== false ||
        !positive(sequence) || !positive(generation) || !positive(displayRevision) ||
        !positive(width) || width > 16384 || !positive(height) || height > 16384 ||
        typeof rotation !== 'number' || ![0, 90, 180, 270].includes(rotation) ||
        (geometryEpoch !== undefined && !positive(geometryEpoch)) ||
        typeof capturedAt !== 'number' || !Number.isFinite(capturedAt)) unavailable()
    // The desktop and CLI can read slightly different clocks on the same host.
    // Wait once locally, without changing the timestamp or asking for a new frame.
    let now = Date.now()
    const waitMs = Math.ceil(capturedAt - now)
    if (waitMs > 0 && waitMs <= maxClockWaitMs && now + waitMs < c.deadline) {
      try { await delay(waitMs, undefined, { signal: c.signal }) }
      finally { checkContext(c) }
      now = Date.now()
    }
    if (capturedAt > now || now - capturedAt > maxAgeMs) unavailable()
    const metadata: FrameMetadata = {
      sequence, capturedAt, generation, width, height, rotation, ...(geometryEpoch !== undefined && { geometryEpoch }),
    }
    revisions.set(metadata, displayRevision)
    return { metadata, png: result.bytes }
  }

  // A frameId identifies an export, not a presentation. Even two distinct
  // exports can contain the same old canvas. Wait for a new presentation.
  const read: ReadCheckpoint = async (session, c) => {
    const start = Date.now()
    const before = await owner(session, c)
    let previous = (await screen(session, c)).metadata
    for (;;) {
      try { await delay(Math.max(1, Math.min(75, c.deadline - Date.now())), undefined, { signal: c.signal }) }
      catch { checkContext(c) }
      const next = await screen(session, c)
      const frame = next.metadata
      if (!sameDisplay(previous, frame) || revisions.get(previous) !== revisions.get(frame) ||
          frame.sequence < previous.sequence || frame.capturedAt < previous.capturedAt) throw new FrameGenerationChanged()
      if (frame.sequence > previous.sequence && frame.capturedAt >= start) {
        const after = await owner(session, c)
        if (before.revision !== after.revision || before.device !== after.device || before.platform !== after.platform)
          throw new FrameGenerationChanged()
        const now = Date.now()
        if (frame.capturedAt > now || now - frame.capturedAt > maxAgeMs) unavailable()
        return next
      }
      previous = frame
    }
  }

  // Bound optional transport reads separately so a missing control never
  // consumes the entire checkpoint deadline or discards the fixed image.
  const guardContext = (c: AutomationContext) => childContext(c, Math.min(1500, c.deadline - Date.now() - 100))
  read.pin = async (session, context, { device, platform, checkAttachment }) => {
    if (!checkAttachment) return
    const c = guardContext(context)
    const before = await owner(session, c)
    if (before.device !== device || before.platform !== platform) return
    const inventory = await call('devices.list', {}, c)
    if (!isRecord(inventory) || !Array.isArray(inventory.devices)) return
    checkAttachment(inventory.devices)
    const target = inventory.devices.find(item => isRecord(item) && item.key === device)
    if (!target || target.platform !== platform || target.ambiguousIdentity ||
        !positive(platform === 'android' ? target.androidAttachment : target.connectionGeneration)) return
    const first = (await screen(session, c)).metadata
    return async frame => {
      const end = guardContext(context)
      const last = (await screen(session, end)).metadata
      const current = await call('devices.list', {}, end)
      if (!isRecord(current)) return false
      checkAttachment(current.devices)
      const after = await owner(session, end)
      return after.device === device && after.platform === platform && after.revision === before.revision &&
        sameDisplay(first, frame) && sameDisplay(frame, last) &&
        revisions.get(first) === revisions.get(frame) && revisions.get(frame) === revisions.get(last) &&
        first.sequence < frame.sequence && frame.sequence <= last.sequence &&
        first.capturedAt <= frame.capturedAt && frame.capturedAt <= last.capturedAt
    }
  }
  return read
}
