// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import type { ITarget, MirrorSession } from 'common/types'
import { linkMirrorGroup, readGroups, type MirrorGroup } from 'common/mirrorGroup'
import { availableConnections, describeGroup, selectGroup } from 'common/automation/workflowGroupSelection'
import { maxDevices } from 'common/automation/workflow'
import { variableTarget } from 'common/automation/workflowRetry'

interface Selection {
  groupId?: string
  keys: string[]
  confirmed: Map<string, string>
  changed?: boolean
}

export function useWorkflowGroup(
  active: boolean, initial: string[], keys: string[], targets: ITarget[], sessions: MirrorSession[],
  importSelection = true,
) {
  const [groups, setGroups] = useState<MirrorGroup[]>([])
  const [selection, setSelection] = useState<Selection>(() => ({
    keys: importSelection ? initial.slice(0, maxDevices) : [], confirmed: new Map(),
  }))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<'read' | 'write'>()
  const ticket = useRef(0)
  const { groupId, confirmed } = selection
  const index = groupId ? groups.findIndex(group => group.id === groupId) : undefined
  const linked = index === undefined ? undefined : groups[index]
  const connections = linked && availableConnections(targets, sessions)
  const devices = selection.keys.filter(key => keys.includes(key) &&
    (!connections || (connections.has(key) && connections.get(key) === confirmed.get(key))))

  // A disconnected or replaced device stays unchecked until the user selects
  // it again, even if the old key reappears before the next project load.
  const retained = JSON.stringify(devices)
  useEffect(() => {
    const next: string[] = JSON.parse(retained)
    if (selection.keys.length !== next.length) {
      setSelection(prev => prev === selection ? { ...prev, keys: next, changed: !!prev.groupId } : prev)
    }
  }, [retained, selection])

  useEffect(() => {
    if (!active) return
    const id = ++ticket.current
    setLoading(true)
    void main.getMainStore('mirrorGroups').then(value => {
      if (id !== ticket.current) return
      const items = readGroups(value)
      setGroups(items)
      setError(undefined)
      if (linked && !items.some(item => item.id === linked.id)) {
        setSelection(prev => ({ ...prev, keys: [] }))
      }
    }).catch(() => {
      if (id !== ticket.current) return
      setGroups([])
      setError('read')
      if (linked) setSelection(prev => ({ ...prev, keys: [] }))
    }).finally(() => {
      if (id === ticket.current) setLoading(false)
    })
    return () => { ticket.current++ }
  }, [active])
  useEffect(() => {
    // Reproduction scripts require a fresh, explicit choice even on re-entry.
    if (!importSelection) return
    setSelection(prev => prev.groupId ? prev : { ...prev, keys: initial.slice(0, maxDevices) })
  }, [initial])

  const select = (selected: string[]) => {
    const next = new Map(confirmed)
    const valid = connections ? selected.filter(key => connections.has(key)) : selected
    for (const key of valid) {
      const identity = connections?.get(key)
      if (identity) next.set(key, identity)
    }
    setSelection({ groupId, keys: valid.slice(0, maxDevices), confirmed: next })
  }

  const load = async (reference?: string, chosen?: MirrorGroup, preselect = true) => {
    if (!reference) {
      setError(undefined)
      if (groupId) setSelection({ keys: [], confirmed })
      return
    }
    const id = ++ticket.current
    const snapshot = availableConnections(targets, sessions)
    setLoading(true)
    // Do not expose a new local reference to Save until it exists on disk.
    // A library load, on the other hand, already owns its reference.
    if (!chosen) setSelection({ groupId: reference, keys: [], confirmed })
    try {
      const raw = await main.getMainStore('mirrorGroups')
      if (id !== ticket.current) return
      const updated = chosen ? linkMirrorGroup(raw, chosen, reference) : raw
      if (updated !== raw) await main.setMainStore('mirrorGroups', updated)
      if (id !== ticket.current) return
      const items = readGroups(updated)
      const group = items.find(item => item.id === reference)
      setGroups(items)
      setError(undefined)
      if (!group) return
      const picks = selectGroup(group, snapshot, confirmed)
      setSelection({
        groupId: reference, keys: preselect ? [...picks.keys()].slice(0, maxDevices) : [],
        confirmed: new Map([...confirmed, ...picks]),
      })
    } catch {
      if (id !== ticket.current) return
      if (chosen) {
        setError('write')
        return
      }
      setGroups([])
      setError('read')
    } finally {
      if (id === ticket.current) setLoading(false)
    }
  }
  const problem = error ?? (groupId && !linked ? 'missing' as const :
    selection.changed ? 'changed' as const : undefined)

  function previewGroup(group: MirrorGroup | undefined, name: (key: string) => string) {
    const picks = group ? selectGroup(group, availableConnections(targets, sessions), confirmed) : new Map<string, string>()
    const selected = group ? (importSelection ? [...picks.keys()].slice(0, maxDevices) : []) : groupId ? [] : devices
    const rows = group ? describeGroup(group, targets, sessions, selected, confirmed, name)
      : selected.map(key => ({ key, name: name(key), selected: true, status: 'ready' as const }))
    const members = rows.map(row => ({
      ...row, identity: row.selected ? variableTarget(targets, row.key) : undefined,
    }))
    return { members, selected, picks }
  }

  // Keep the exact preview across the asynchronous save. A new attachment
  // cannot receive a prior member's data, even during a reconnect.
  function applyGroup(plan: ReturnType<typeof previewGroup>, groups: MirrorGroup[], id?: string) {
    setGroups(groups)
    setSelection({ groupId: id, keys: plan.selected, confirmed: new Map([...confirmed, ...plan.picks]) })
    setError(undefined)
  }
  return {
    previewGroup, applyGroup,
    groupId, loading, devices, select, load,
    selectable: (key: string) => !connections || connections.has(key),
    connections: linked ? devices.map(key => confirmed.get(key)!) : undefined,
    invalidate: () => setSelection({ groupId, keys: [], confirmed, changed: true }),
    view: (name: (key: string) => string) => ({
      groups, selected: index, loading, problem,
      members: linked ? describeGroup(linked, targets, sessions, devices, confirmed, name) : [],
      choose: (group?: MirrorGroup) => void load(group && (group.id ?? window.crypto.randomUUID()), group),
    }),
  }
}
