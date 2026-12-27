// SPDX-License-Identifier: MIT
import type { ITarget, MirrorSession } from './types'
import { deviceId } from './deviceIdentity'
import { mirrorStartAction } from './mirrorSession'

export type SavedLayout = 'independent' | 'merged'
export interface MirrorGroup {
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
  for (const group of value) {
    if (!group || typeof group.name !== 'string' || !group.name.trim() ||
        group.name.length > groupNameLimit || !validIds(group.ids) ||
        !['independent', 'merged'].includes(group.layout) ||
        result.some(item => item.name === group.name.trim())) continue
    result.push({ name: group.name.trim(), layout: group.layout, ids: [...group.ids] })
  }
  return result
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
