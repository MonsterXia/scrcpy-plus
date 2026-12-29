// SPDX-License-Identifier: MIT
import type { ITarget, MirrorSession } from './types'
import type { PaneLayout } from './mergedPane'
import { deviceId } from './deviceIdentity'
import { mirrorStartAction } from './mirrorSession'

export type SavedLayout = 'independent' | 'merged'
export interface PanePreset {
  name: string
  ids: string[]
  layout: PaneLayout
}
export interface MirrorGroup {
  id?: string
  name: string
  ids: string[]
  layout: SavedLayout
  presets?: PanePreset[]
}

export interface GroupMember {
  id: string
  generation?: number
  sessionId?: string
}
export interface RestoreRequest {
  layout: SavedLayout
  paneLayout?: PaneLayout
  members: GroupMember[]
}
export interface RestoreResult {
  failed: string[]
  layoutFailed: boolean
}

export type IpcRestoreGroup = (request: RestoreRequest) => Promise<RestoreResult>

export const groupNameLimit = 40
export const groupLimit = 64
export const presetLimit = 64

export function memberKey(id: string) {
  return id.slice(id.indexOf('/') + 1)
}

export function validGroupId(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
}

export function validIds(ids: unknown): ids is string[] {
  return Array.isArray(ids) && ids.length > 0 && ids.length <= groupLimit &&
    new Set(ids).size === ids.length && Array.from(ids).every(id => typeof id === 'string' &&
      /^(?:android\/android:|ios\/ios:|harmony\/)[a-zA-Z0-9_.-]{1,128}$/.test(id))
}

function readPresets(value: unknown, members: string[]): PanePreset[] {
  if (!Array.isArray(value)) return []
  const result: PanePreset[] = []
  for (const item of value) {
    if (typeof item?.name !== 'string' || item.name.length > groupNameLimit ||
        /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(item.name) || !['row', 'column', 'grid'].includes(item.layout) ||
        !validIds(item.ids) || item.ids.length !== members.length || !members.every(id => item.ids.includes(id))) continue
    const name = item.name.trim()
    if (!name || result.some(preset => preset.name === name)) continue
    result.push({ name, ids: [...item.ids], layout: item.layout })
    if (result.length === presetLimit) break
  }
  return result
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
    const presets = readPresets(group.presets, group.ids)
    result.push({ name, layout: group.layout, ids: [...group.ids], ...(linked && { id: group.id }),
      ...(presets.length > 0 && { presets }) })
  }
  return result
}

function sameIds(ids: string[], expected: string[]) {
  return Array.isArray(expected) && ids.length === expected.length && ids.every((key, i) => key === expected[i])
}

// Check the original rows before writing so filtered or unrelated data stays intact.
function savedGroup(raw: unknown, group: MirrorGroup) {
  const unavailable = new Error('Mirror group unavailable')
  if (!Array.isArray(raw)) throw unavailable
  const matches = raw.filter(item => typeof item?.name === 'string' && item.name.trim() === group.name)
  if (matches.length !== 1) throw unavailable
  const current = readGroups(matches)[0]
  const item = matches[0]
  if (!current || item.id !== group.id || current.id !== group.id || current.layout !== group.layout ||
      !sameIds(current.ids, group.ids) ||
      (group.id !== undefined && raw.some(entry => entry !== item && entry?.id === group.id))) throw unavailable
  return { rows: raw, item, current }
}

// Assign an ID only when explicitly linking an existing group.
export function linkMirrorGroup(raw: unknown, group: MirrorGroup, id: string): unknown[] {
  const { rows, item } = savedGroup(raw, group)
  if (!validGroupId(id) || (group.id !== undefined && group.id !== id) ||
      (!item.id && rows.some(entry => entry?.id === id))) throw new Error('Mirror group unavailable')
  if (item.id) return rows
  return rows.map(entry => entry === item ? { ...entry, id } : entry)
}

export function replacePanePresets(raw: unknown, group: MirrorGroup, presets: PanePreset[]): unknown[] {
  const { rows, item, current } = savedGroup(raw, group)
  const before = current.presets ?? []
  const expected = group.presets ?? []
  // Refuse to overwrite entries that the preview couldn't show, including ambiguous names.
  if ((item.presets !== undefined && (!Array.isArray(item.presets) || item.presets.length !== before.length)) ||
      !Array.isArray(expected) || expected.length !== before.length || before.some((preset, i) =>
        preset.name !== expected[i]?.name || preset.layout !== expected[i].layout || !sameIds(preset.ids, expected[i].ids)))
    throw new Error('Mirror presets changed')
  const next = readPresets(presets, current.ids)
  if (!Array.isArray(presets) || next.length !== presets.length) throw new Error('Invalid mirror presets')
  const updated = { ...item }
  if (next.length) updated.presets = next
  else delete updated.presets
  return rows.map(entry => entry === item ? updated : entry)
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
