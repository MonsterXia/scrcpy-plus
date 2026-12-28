// SPDX-License-Identifier: MIT
import type { ITarget, MirrorSession } from './types'
import { deviceId } from './deviceIdentity'
import { mirrorStartAction } from './mirrorSession'

export type SavedLayout = 'independent' | 'merged'
export interface MirrorGroup {
  id?: string
  name: string
  ids: string[]
  layout: SavedLayout
}

export interface GroupMember {
  id: string
  generation?: number
  sessionId?: string
}
export interface RestoreRequest {
  layout: SavedLayout
  members: GroupMember[]
}
export interface RestoreResult {
  failed: string[]
  layoutFailed: boolean
}

export type IpcRestoreGroup = (request: RestoreRequest) => Promise<RestoreResult>

export const groupNameLimit = 40
export const groupLimit = 64

export function memberKey(id: string) {
  return id.slice(id.indexOf('/') + 1)
}

export function validGroupId(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
}

export function validIds(ids: unknown): ids is string[] {
  return Array.isArray(ids) && ids.length > 0 && ids.length <= groupLimit &&
    new Set(ids).size === ids.length && ids.every(id => typeof id === 'string' &&
      /^(?:android\/android:|ios\/ios:|harmony\/)[a-zA-Z0-9_.-]{1,128}$/.test(id))
}

// Reconstruct only display-independent identifiers and layout, never other
// local account, authorization, session or workflow data.
export function readGroups(value: unknown): MirrorGroup[] {
  if (!Array.isArray(value)) return []
  const result: MirrorGroup[] = []
  for (const [index, group] of value.entries()) {
    if (typeof group?.name !== 'string' || group.name.length > groupNameLimit ||
        !validIds(group.ids) || !['independent', 'merged'].includes(group.layout)) continue
    const name = group.name.trim()
    if (!name || result.some(item => item.name === name)) continue
    // Never resolve an ambiguous reference to the first surviving row.
    const linked = validGroupId(group.id) && !value.some((item, i) => i !== index &&
      (item?.id === group.id || (typeof item?.name === 'string' && item.name.trim() === name)))
    result.push({ name, layout: group.layout, ids: [...group.ids], ...(linked && { id: group.id }) })
  }
  return result
}

// Assign an ID only when explicitly linking an existing group. Check the
// original rows before writing so filtered or unrelated data stays intact.
export function linkMirrorGroup(raw: unknown, group: MirrorGroup, id: string): unknown[] {
  const unavailable = new Error('Mirror group unavailable')
  if (!Array.isArray(raw) || !validGroupId(id) || (group.id !== undefined && group.id !== id)) throw unavailable
  const matches = raw.filter(item => typeof item?.name === 'string' && item.name.trim() === group.name)
  if (matches.length !== 1) throw unavailable
  const current = readGroups(matches)[0]
  const item = matches[0]
  if (!current || item.id !== group.id || current.layout !== group.layout ||
      current.ids.length !== group.ids.length || current.ids.some((key, i) => key !== group.ids[i]) ||
      raw.some(entry => entry !== item && entry?.id === id)) throw unavailable
  if (item.id) return raw
  return raw.map(entry => entry === item ? { ...entry, id } : entry)
}

export function matchMember(id: string, targets: ITarget[], sessions: MirrorSession[]) {
  const key = memberKey(id)
  const matches = targets.filter(target => target.key === key)
  const active = sessions.filter(session => session.deviceKey === key)
  const target = matches[0]
  const session = active[0]
  if (!target) return { id, key, status: 'missing' as const }
  if (deviceId(target, targets) !== id || active.length > 1 ||
      (session && session.platform !== target.platform)) return { id, key, status: 'ambiguous' as const }
  if (target.state === 'unauthorized') return { id, key, status: 'unauthorized' as const }
  if (target.state !== 'ready') return { id, key, status: 'unavailable' as const }
  if (session && mirrorStartAction(session) !== 'reuse') {
    return { id, key, status: 'occupied' as const }
  }
  const member: GroupMember = { id, generation: target.connectionGeneration, sessionId: session?.id }
  const status = !session ? 'ready' : session.state === 'running' ? 'running' : 'starting'
  return { id, key, status, member } as const
}
