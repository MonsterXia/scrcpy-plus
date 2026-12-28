// SPDX-License-Identifier: MIT
import type { ITarget, MirrorSession } from '../types'
import { deviceId } from '../deviceIdentity'
import { matchMember, memberKey, type MirrorGroup } from '../mirrorGroup'
import { groupConnection } from './workflowRetry'

// Selection is panel-local. Keep only immutable values so updates to observable
// discovery rows cannot change a previous confirmation in place.
export function availableConnections(targets: ITarget[], sessions: MirrorSession[]) {
  const result = new Map<string, string>()
  for (const target of targets) {
    const id = deviceId(target, targets)
    if (!id || !matchMember(id, targets, sessions).member) continue
    const value = groupConnection(targets, target.key)
    if (value) result.set(target.key, value)
  }
  return result
}

export function selectGroup(group: MirrorGroup, connections: Map<string, string>, confirmed: Map<string, string>) {
  const picks = new Map<string, string>()
  for (const id of group.ids) {
    const key = memberKey(id)
    const current = connections.get(key)
    if (!current || (confirmed.has(key) && confirmed.get(key) !== current)) continue
    // Retain the first attachment even for members beyond the run limit.
    picks.set(key, current)
  }
  return picks
}

export function describeGroup(
  group: MirrorGroup, targets: ITarget[], sessions: MirrorSession[],
  selected: string[], confirmed: Map<string, string>, name: (key: string) => string,
) {
  return group.ids.map(id => {
    const match = matchMember(id, targets, sessions)
    const { key } = match
    const current = groupConnection(targets, key)
    const status = match.status === 'missing' || match.status === 'ambiguous' ? match.status :
      !match.member || !current || (confirmed.has(key) && confirmed.get(key) !== current)
        ? 'confirm' as const : 'ready' as const
    return { key, name: match.status === 'missing' ? key : name(key), status, selected: selected.includes(key) }
  })
}
