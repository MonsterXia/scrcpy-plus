// SPDX-License-Identifier: MIT
import { randomUUID, createHash } from 'node:crypto'
import { checkContext, isRecord, type AutomationContext } from '../../common/automation/protocol'
import type { TapMode, TapMirror, TapPoint, TapReply, TapRequest, TapRow, TapStatus } from '../../common/automation/tapGroup'
import type { PhonePlatform } from '../../common/automation/phone'
import { createPhoneIdentity, type ClientIdentity } from '../../automation/clientIdentity'
import { matchControl } from './tapControl'
import { elementsFor, phoneControlLayout, phoneLayout, type PhoneLayout } from '../../automation/phoneLayout'
import { waitForRead } from './adapters/waitForRead'
import type { ExportedFrame } from './frames'

export interface TapGuard {
  touchSize: { width: number; height: number }
  check(png?: Uint8Array): void
  dispatch(): void
}

export interface TapConnection {
  platform: PhonePlatform
  invalid(): TapStatus | undefined
  layout(context: AutomationContext): Promise<unknown>
  capture(context: AutomationContext): Promise<{ frame: ExportedFrame; png: Uint8Array }>
  tap(point: TapPoint, frame: ExportedFrame, context: AutomationContext, guard: TapGuard): Promise<unknown>
  release(): void
}
type Claim = (mirror: TapMirror, client: ClientIdentity) => TapConnection | TapStatus
interface Snapshot {
  frame: ExportedFrame
  layout: PhoneLayout
  pixels: string
  signature: string
  platform: PhonePlatform
  direction?: number
}
interface Member {
  row: TapRow
  link?: TapConnection
  snapshot?: Snapshot
  position?: TapPoint
}
interface Group {
  id: string
  client: ClientIdentity
  members: Member[]
  mode: TapMode
  pick?: TapPoint
  paused: boolean
  work?: AbortController
  observation?: string
  token?: string
  expires: number
}

function valid(value: unknown): value is TapRequest {
  if (!isRecord(value) || typeof value.group !== 'string' || !/^[a-f0-9-]{36}$/.test(value.group)) return false
  const keys = (...extra: string[]) => Object.keys(value).every(k => ['group', 'command', ...extra].includes(k))
  switch (value.command) {
    case 'start':
      return keys('members') && Array.isArray(value.members) && value.members.length >= 2 &&
        value.members.length <= 8 && Array.from(value.members).every(m => isRecord(m) && Object.keys(m).length === 2 &&
          typeof m.key === 'string' && !!m.key && typeof m.id === 'string' && !!m.id) &&
        new Set(value.members.map(m => m.key)).size === value.members.length
    case 'preview':
      return keys('observation', 'point') && typeof value.observation === 'string' && isRecord(value.point) &&
        Object.keys(value.point).length === 2 && Number.isSafeInteger(value.point.x) && Number.isSafeInteger(value.point.y)
    case 'confirm': return keys('token') && typeof value.token === 'string'
    case 'leave': return keys('key') && typeof value.key === 'string'
    case 'refresh': return keys('mode') &&
      (value.mode === undefined || value.mode === 'control' || value.mode === 'display')
    case 'pause': case 'stop': case 'status': return keys()
    default: return false
  }
}

// A fresh PNG alone cannot establish equal touch dimensions. Require visible
// page anchors in the same places as well as the platforms' real display sizes.
function compare(a: Snapshot, b: Snapshot): TapStatus | undefined {
  if (a.layout.width !== b.layout.width || a.layout.height !== b.layout.height ||
      (a.direction !== undefined && b.direction !== undefined && a.direction !== b.direction)) return 'geometry'
  const anchors = (l: PhoneLayout) => JSON.stringify([l.text, l.controls.map(n =>
    [n.label, n.role, n.bounds, n.checked, n.focused, a.platform === b.platform && n.key])])
  if (anchors(a.layout) !== anchors(b.layout)) return 'changed'
}

function disable(m: Member, reason: TapStatus) {
  if (m.row.disabled) return
  const { key, status } = m.row
  m.row = { key, disabled: true, status: status === 'unknown' || status === 'sent' ? status : reason }
  m.snapshot = undefined
  m.link?.release()
  m.link = undefined
}

function active(m: Member) {
  if (!m.link) return false
  let reason: TapStatus | undefined
  try { reason = m.link.invalid() } catch { reason = 'disconnected' }
  if (reason) disable(m, reason)
  return !!m.link
}

function clear(g: Group) {
  g.observation = g.token = g.pick = undefined
  for (const m of g.members) {
    m.snapshot = m.position = undefined
    if (m.row.status === 'ready') m.row.status = 'cancelled'
  }
}

export class TapGroup {
  private group?: Group
  constructor(private claim: Claim) {}
  reset() {
    const g = this.group
    if (!g) return
    this.group = undefined
    g.work?.abort()
    clear(g)
    for (const m of g.members) disable(m, 'cancelled')
  }

  private state(g: Group): TapReply {
    if (g !== this.group) return { rows: [], stopped: true }
    g.members.forEach(active)
    if (!g.members[0].link) {
      g.work?.abort()
      clear(g)
      for (const m of g.members) disable(m, 'cancelled')
    }
    if (!g.work && (g.token || g.observation) && Date.now() >= g.expires) {
      for (const m of g.members) if (m.row.status === 'ready' || m.row.status === 'waiting') m.row.status = 'expired'
      clear(g)
    }
    return { rows: g.members.map(m => ({ ...m.row })), paused: g.paused, busy: !!g.work,
      observation: g.observation, token: g.token, mode: g.mode,
      marker: g.token && g.mode === 'control' ? g.members[0].position : undefined }
  }

  async handle(request: unknown): Promise<TapReply> {
    if (!valid(request)) throw Error('Invalid tap group request')
    if (request.command === 'start') {
      if (this.group) throw Error('Tap group already active')
      const client = createPhoneIdentity('workflow')
      const members = request.members.map(mirror => {
        const key = mirror.key
        let link: ReturnType<Claim>
        try { link = this.claim(mirror, client) } catch { link = 'unavailable' }
        return typeof link === 'string' ? { row: { key, status: link, disabled: true } } :
          { row: { key, status: 'waiting' as const }, link }
      })
      this.group = { members, client, id: request.group, paused: false, expires: 0, mode: 'display' }
    }
    const g = this.group
    if (!g || g.id !== request.group) return { rows: [], stopped: true }
    const state = this.state(g)
    switch (request.command) {
      case 'status': return state
      case 'stop': this.reset(); return this.state(g)
      case 'pause':
        g.paused = true
        g.work?.abort()
        clear(g)
        return this.state(g)
      case 'leave': {
        const m = g.members.find(m => m.row.key === request.key)
        if (m) disable(m, 'left')
        return this.state(g)
      }
    }
    if (g.work || !g.members[0].link) return state
    const work = g.work = new AbortController()
    const c = { ...g.client, signal: work.signal, deadline: Date.now() + 9000 }
    let image: TapReply['image']
    try {
      if (request.command === 'start' || request.command === 'refresh') {
        clear(g)
        if (request.command === 'refresh' && request.mode) g.mode = request.mode
        g.paused = false
        for (const m of g.members) if (m.link) m.row = { key: m.row.key, status: 'waiting' }
        image = await this.read(g.members[0], c, g.mode)
        if (image && !work.signal.aborted) {
          g.observation = randomUUID()
          g.expires = Date.now() + 30000
        }
      } else if (!g.paused && request.command === 'preview' && request.observation === g.observation) {
        g.observation = undefined
        await this.preview(g, request.point, c)
      } else if (!g.paused && request.command === 'confirm' && request.token === g.token) {
        // Consume before the first await. Reentrant and duplicate requests are inert.
        g.token = undefined
        await this.confirm(g, c)
        clear(g)
      }
    } finally { g.work = undefined }
    const next = this.state(g)
    if (image && next.observation) next.image = image
    return next
  }

  private async layout(m: Member, c: AutomationContext, mode: TapMode) {
    if (!active(m)) return
    const link = m.link!
    const context = { ...c, deadline: Math.min(c.deadline, Date.now() + 4500) }
    try {
      const raw = await waitForRead(context, () => link.layout(context))
      if (!active(m)) return
      if (mode === 'control' && isRecord(raw) && isRecord(raw.artifact) && raw.artifact.truncated) {
        m.row.status = 'truncated'
        return
      }
      const layout = mode === 'control' ? phoneControlLayout(link.platform, raw) : phoneLayout(link.platform, raw)
      if (mode === 'control' && layout.truncated) {
        m.row.status = 'truncated'
        return
      }
      if (link.platform === 'android' && layout.rotation === undefined) throw Error('Missing display rotation')
      if ((mode === 'display' && (layout.truncated || !layout.controls.length || !layout.text.length)) ||
          ![layout.width, layout.height].every(Number.isInteger)) throw Error('No reliable page')
      return layout
    } catch {
      if (active(m)) m.row.status = c.signal.aborted ? 'cancelled' : 'unavailable'
    }
  }

  private async read(m: Member, c: AutomationContext, mode: TapMode, prepared?: PhoneLayout) {
    const layout = prepared ?? await this.layout(m, c, mode)
    if (!layout || !active(m)) return
    const link = m.link!
    const context = { ...c, deadline: Math.min(c.deadline, Date.now() + (prepared ? 1400 : 3500)) }
    try {
      const { frame, png } = await waitForRead(context, () => link.capture(context))
      if (!active(m)) return
      // Android video is already oriented and lacks a rotation field.
      // Harmony exposes oriented touch dimensions, but no physical angle.
      const direction = link.platform === 'android' ? layout.rotation! * 90 :
        link.platform === 'ios' ? frame.rotation : undefined
      elementsFor(layout, frame, 1)
      // Keep the comparison in memory only. Never accept bytes or identifiers from the view.
      const pixels = createHash('sha256').update(png).digest('hex')
      const signature = createHash('sha256').update(pixels).update(JSON.stringify([
        layout.width, layout.height, layout.rotation, layout.text, layout.controls.map(n =>
          [n.key, n.role, n.label, n.bounds, n.checked, n.focused, n.duplicate, n.duplicateLabel, n.sensitive, n.synthetic]),
        frame.width, frame.height, frame.rotation, frame.generation, frame.displayRevision,
      ])).digest('hex')
      if (m.snapshot && direction !== m.snapshot.direction) {
        disable(m, 'geometry')
        return
      }
      if (m.snapshot && signature !== m.snapshot.signature) {
        m.row.status = 'changed'
        return
      }
      m.snapshot = { frame, layout, direction, platform: link.platform, signature, pixels }
      return { width: frame.width, height: frame.height, png }
    } catch {
      if (active(m)) m.row.status = c.signal.aborted ? 'cancelled' : 'unavailable'
    }
  }

  private async preview(g: Group, point: TapPoint, c: AutomationContext) {
    const primary = g.members[0].snapshot!
    if (point.x < 0 || point.x >= primary.frame.width || point.y < 0 || point.y >= primary.frame.height)
      throw Error('Invalid tap point')
    const x = point.x / primary.frame.width, y = point.y / primary.frame.height
    const target = g.mode === 'control' ? matchControl(primary, g.members[0].row.key, point) : undefined
    if (typeof target === 'string') {
      g.members[0].row.status = target
      for (const m of g.members.slice(1)) if (m.link) m.row.status = 'cancelled'
      clear(g)
      return
    }
    g.pick = point
    await Promise.all(g.members.map(async m => {
      if (!await this.read(m, c, g.mode) || !m.snapshot || !active(m) || c.signal.aborted) return
      if (target) {
        const match = matchControl(m.snapshot, m.row.key, m === g.members[0] ? point : target.candidate)
        if (typeof match === 'string') { m.row.status = match; return }
        m.position = match.position
        m.row = { key: m.row.key, candidate: match.candidate, point: match.point, status: 'ready' }
        return
      }
      const reason = compare(primary, m.snapshot)
      if (reason) { m.row.status = reason; return }
      const { frame, layout } = m.snapshot
      m.position = { x: x * frame.width, y: y * frame.height }
      m.row.point = { x: Math.min(layout.width - 1, Math.round(x * layout.width)),
        y: Math.min(layout.height - 1, Math.round(y * layout.height)) }
      m.row.status = 'ready'
    }))
    if (!c.signal.aborted && g.members[0].row.status === 'ready' &&
        g.members.filter(m => m.row.status === 'ready').length >= 2) {
      g.token = randomUUID()
      g.expires = Date.now() + 15000
    } else clear(g)
  }

  private async confirm(g: Group, c: AutomationContext) {
    const primary = g.members[0]
    const ready = g.members.filter(m => m.row.status === 'ready')
    const { pick } = g
    const target = primary.row.candidate
    if (ready.length < 2 || (g.mode === 'control' && (!pick || !target))) return
    // Resolve slow hierarchy requests first, then take fresh frames together.
    const layouts = await Promise.all(ready.map(m => this.layout(m, c, g.mode)))
    await Promise.all(ready.map(async (m, i) => {
      if (!layouts[i] || !await this.read(m, c, g.mode, layouts[i]) || c.signal.aborted) return
      if (g.mode === 'control' && m.snapshot && active(m) && pick && target) {
        const match = matchControl(m.snapshot, m.row.key, m === primary ? pick : target)
        if (typeof match === 'string') m.row.status = match
        else if (match.candidate.label !== m.row.candidate?.label || match.candidate.role !== m.row.candidate.role ||
          match.point.x !== m.row.point?.x || match.point.y !== m.row.point.y ||
          match.position.x !== m.position?.x || match.position.y !== m.position.y) m.row.status = 'changed'
      }
    }))
    if (primary.row.status !== 'ready' || !active(primary) || c.signal.aborted) return
    // A changed primary may still fail its final queued pixel check. Release
    // followers only at its actual first write, without waiting for a receipt.
    const permit = Promise.withResolvers<boolean>()
    const send = async (m: Member) => {
      if (m.row.status !== 'ready' || !active(m)) return
      const { frame, layout, pixels } = m.snapshot!
      let dispatched = false
      const guard: TapGuard = {
        touchSize: { width: layout.width, height: layout.height },
        check(png) {
          checkContext(c)
          if (!active(m) || !active(primary)) throw Error('Tap group changed')
          if (Date.now() - frame.capturedAt > 2000 || Date.now() >= g.expires) {
            m.row.status = 'expired'
            throw Error('Tap expired')
          }
          if (png && createHash('sha256').update(png).digest('hex') !== pixels) {
            m.row.status = 'changed'
            throw Error('Page changed')
          }
        },
        dispatch() {
          dispatched = true
          if (m === primary) permit.resolve(true)
        },
      }
      try {
        guard.check()
        await m.link!.tap(m.position!, frame, c, guard)
        m.row.status = 'sent'
      } catch {
        if (dispatched) {
          m.row.status = 'unknown'
          disable(m, 'unknown')
        } else if (active(m) && m.row.status === 'ready') {
          m.row.status = c.signal.aborted ? 'cancelled' : 'unavailable'
        }
      }
    }
    const first = send(primary).finally(() => permit.resolve(false))
    if (await permit.promise) await Promise.all(ready.slice(1).map(send))
    await first
  }
}
