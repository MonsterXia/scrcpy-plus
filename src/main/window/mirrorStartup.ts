// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import type { DeviceDiscovery, ITarget, MirrorSession } from 'common/types'
import { linkMirrorGroup, memberKey, readGroups, validGroupId, validIds, type SavedLayout } from 'common/mirrorGroup'
import { startupStatus, type StartupRequest, type StartupRule, type StartupState, type StartupStatus } from 'common/mirrorStartup'
import { restoreGroup } from './restoreGroup'

interface Operations {
  store: { getForUpdate(key: string): unknown; set(key: string, value: unknown): void }
  groups: { getForUpdate(key: string): unknown; set(key: string, value: unknown): void }
  current(key: string): ITarget | undefined
  sessions(): MirrorSession[]
  start(key: string): Promise<void>
  verifyIos(target: ITarget): Promise<'ready' | 'unauthorized' | 'unavailable' | 'wdaUnavailable'>
  layout(layout: SavedLayout, keys: string[]): void
  hasMerged?(): boolean
}

function readRule(value: unknown): StartupRule | undefined {
  if (!value || typeof value !== 'object') return
  const { enabled, groupId, layout, ids } = value as StartupRule
  if (typeof enabled !== 'boolean' || !validIds(ids) || !['independent', 'merged'].includes(layout)) return
  if (groupId === undefined ? ids.length !== 1 || layout !== 'independent' : !validGroupId(groupId)) return
  return { enabled, layout, ids: [...ids], ...(groupId && { groupId }) }
}

// One instance belongs to the desktop process. Renderer reloads and repeated
// discovery calls cannot re-arm it. Edits only take effect on the next launch.
export function createMirrorStartup(ops: Operations) {
  let rule: StartupRule | undefined
  let phase: StartupState['phase'] = 'off'
  let inventory: DeviceDiscovery = { targets: [], errors: [] }
  const manualKeys = new Set<string>()
  const opened = new Map<string, string>()
  let failed: string[] = []
  let layoutFailed = false
  let disposed = false
  let unread = true
  let checking = false
  let revision = 0
  let saving = false
  let iosBlocks = new Map<string, StartupStatus>()

  function load(initial: boolean) {
    // Unlike a best-effort get(), this distinguishes a missing preference
    // from an unreadable file. A later recovery must not arm the current run.
    const saved = ops.store.getForUpdate('rule')
    rule = readRule(saved)
    if (!rule) phase = saved == null ? 'off' : 'invalid'
    else if (!rule.enabled) phase = 'disabled'
    else phase = initial ? 'waiting' : 'next'
    unread = false
  }
  try { load(true) } catch { /* A read from the editor can retry. */ }

  function linked(value: StartupRule) {
    if (!value.groupId) return true
    try {
      const group = readGroups(ops.groups.getForUpdate('mirrorGroups')).find(item => item.id === value.groupId)
      return group?.layout === value.layout && group.ids.length === value.ids.length &&
        group.ids.every((id, index) => id === value.ids[index])
    } catch { return false }
  }

  function ready(id: string) {
    const status = startupStatus(id, inventory.targets, inventory.errors)
    if (status !== 'ready') return status
    const target = ops.current(memberKey(id))
    return target && inventory.targets.includes(target) ? 'ready' : 'unavailable'
  }

  // Reading DeviceName via lockdown does not establish pairing. Probe only
  // the explicitly selected iPhones, without provisioning a Runner.
  async function checkIos(ids: string[]) {
    const checks = await Promise.all(ids.map(async id => {
      const target = ops.current(memberKey(id))
      if (!target || ready(id) !== 'ready') return { id, result: 'unavailable' as const }
      const result = await ops.verifyIos(target).catch(() => 'unavailable' as const)
      return { id, generation: target.connectionGeneration, result }
    }))
    // A faster phone may have reconnected while the slower one was checked.
    const blocks = new Map<string, StartupStatus>()
    for (const { id, generation, result } of checks) {
      if (!generation || generation !== ops.current(memberKey(id))?.connectionGeneration) blocks.set(id, 'unavailable')
      else if (result !== 'ready') blocks.set(id, result)
    }
    return blocks
  }

  function status(id: string, sessions: MirrorSession[]): StartupStatus {
    if (manualKeys.has(memberKey(id))) return 'occupied'
    if (phase === 'starting') return 'starting'
    if (phase !== 'attempted') {
      const availability = ready(id)
      return availability === 'ready' ? iosBlocks.get(id) ?? availability : availability
    }
    if (failed.includes(id)) return 'failed'
    const session = sessions.find(item => item.id === opened.get(id) && item.deviceKey === memberKey(id))
    if (!session || session.state === 'stopping') return 'stopped'
    if (session.state === 'error' || session.state === 'disconnected' || session.state === 'waiting') return 'failed'
    return session.state === 'running' ? 'started' : 'starting'
  }

  function snapshot(): StartupState {
    const sessions = rule ? ops.sessions() : []
    return { rule: rule && { ...rule, ids: [...rule.ids] }, phase, layoutFailed,
      members: rule?.ids.map(id => ({ id, status: status(id, sessions) })) ?? [] }
  }

  function change(value: StartupRequest) {
    const invalid = new Error('Startup rule unavailable')
    let next: StartupRule | undefined
    if (value.action === 'save') {
      if ('device' in value && !('group' in value)) {
        if (!validIds([value.device]) || ready(value.device) !== 'ready') throw invalid
        next = { enabled: true, layout: 'independent', ids: [value.device] }
      } else if ('group' in value && !('device' in value)) {
        const group = value.group
        if (!validIds(group?.ids) || group.ids.some(id => ready(id) !== 'ready')) throw invalid
        const raw = ops.groups.getForUpdate('mirrorGroups')
        const groupId = group.id ?? randomUUID()
        const updated = linkMirrorGroup(raw, group, groupId)
        if (updated !== raw) ops.groups.set('mirrorGroups', updated)
        next = { enabled: true, groupId, layout: group.layout, ids: [...group.ids] }
      } else throw invalid
    } else if (value.action === 'disable' && rule) next = { ...rule, enabled: false }
    else if (value.action !== 'delete') throw invalid
    ops.store.set('rule', next ?? null)
    rule = next
    phase = next ? next.enabled ? 'next' : 'disabled' : 'off'
    manualKeys.clear()
    opened.clear()
    iosBlocks.clear()
    failed = []
    layoutFailed = false
    return snapshot()
  }

  function request(value: StartupRequest, signal?: AbortSignal) {
    if (disposed || !value || typeof value !== 'object' || signal?.aborted) throw new Error('Startup rule unavailable')
    if (unread) load(false)
    if (value.action === 'read') return snapshot()
    const write = ++revision
    saving = false
    if (value.action === 'save') {
      const ids = 'device' in value ? [value.device] : value.group?.ids
      if (!validIds(ids) || ids.some(id => ready(id) !== 'ready') || ('device' in value && 'group' in value))
        throw new Error('Startup target unavailable')
      const iphones = ids.filter(id => id.startsWith('ios/'))
      if (iphones.length) {
        if ('group' in value) {
          // Validate the persisted group before probing, and again on commit.
          linkMirrorGroup(ops.groups.getForUpdate('mirrorGroups'), value.group, value.group.id ?? randomUUID())
        }
        saving = true
        return checkIos(iphones).then(blocks => {
          if (disposed || signal?.aborted || revision !== write || blocks.size) throw new Error('Startup target unavailable')
          return change(value)
        }).finally(() => { if (revision === write) saving = false })
      }
    }
    return change(value)
  }

  function manual(key: string) {
    if (phase === 'waiting' && rule?.ids.some(id => memberKey(id) === key)) manualKeys.add(key)
  }

  async function discovered(latest: DeviceDiscovery) {
    if (disposed) return
    inventory = latest
    if (!rule || phase !== 'waiting' || checking || saving) return
    const active = rule
    if (!linked(active)) {
      phase = 'changed'
      return
    }
    // A manually opened window may already have been closed by the time
    // the last group member arrives. Never reopen it or take over its leases.
    for (const session of ops.sessions()) manual(session.deviceKey)
    let pending = active.ids.filter(id => !manualKeys.has(memberKey(id)))
    if (pending.some(id => ready(id) !== 'ready')) return
    const iphones = pending.filter(id => id.startsWith('ios/'))
    if (iphones.length) {
      checking = true
      const write = revision
      let blocks: Map<string, StartupStatus>
      try { blocks = await checkIos(iphones) }
      finally { checking = false }
      if (disposed || rule !== active || revision !== write) return
      iosBlocks = blocks
      if (!linked(active)) { phase = 'changed'; return }
      for (const session of ops.sessions()) manual(session.deviceKey)
      pending = pending.filter(id => !manualKeys.has(memberKey(id)))
      if (pending.some(id => ready(id) !== 'ready' || blocks.has(id))) return
    }
    if (!pending.length || ops.hasMerged?.()) {
      for (const id of pending) manual(memberKey(id))
      phase = 'attempted'
      return
    }
    // Consume the whole round before any window creation or asynchronous work.
    phase = 'starting'
    const members = pending.map(id => ({ id, generation: ops.current(memberKey(id))?.connectionGeneration }))
    const result = await restoreGroup({ layout: active.layout, members }, {
      current: ops.current,
      sessions: ops.sessions,
      start: async key => {
        const id = pending.find(item => memberKey(item) === key)!
        if (disposed || rule !== active || ready(id) !== 'ready' || ops.sessions().some(s => s.deviceKey === key))
          throw new Error('Startup target changed')
        const opening = ops.start(key)
        const session = ops.sessions().find(item => item.deviceKey === key)
        if (session) opened.set(id, session.id)
        await opening
      },
      layout: keys => {
        // Independent windows are already visible. Re-applying that layout
        // would close any unrelated merged window the user opened meanwhile.
        if (active.layout === 'merged' && !disposed && rule === active) {
          if (!linked(active) || ops.hasMerged?.()) throw new Error('Startup layout unavailable')
          ops.layout(active.layout, keys)
        }
      },
    })
    if (disposed || rule !== active) return
    failed = result.failed
    layoutFailed = result.layoutFailed
    phase = 'attempted'
  }

  return { request, discovered, manual, dispose() { disposed = true } }
}
