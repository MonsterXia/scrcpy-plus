// SPDX-License-Identifier: MIT
import { action, observable } from 'mobx'
import { createContext, useCallback, useContext, useLayoutEffect, useState } from 'react'
import type { ITarget } from 'common/types'

export interface IndexedApp { id: string; name: string; user?: string; system?: boolean }
export interface AppDestination extends IndexedApp { connection: string }
export const ApplicationJump = createContext<AppDestination | undefined>(undefined)

// The discovery attachment outlives short-lived Android tool leases.
export function connectionKey(device: ITarget) {
  return JSON.stringify([device.platform, device.key, device.transport, device.connectionId,
    device.connectionGeneration, device.androidAttachment])
}

// Never fetch metadata for the search box. On Android that would upload a helper.
// Keep only display fields for live connections, not icons or executable entries.
const catalogs = observable.map<string, IndexedApp[]>(undefined, { deep: false })
export const indexApps = action((connection: string, apps: IndexedApp[]) => {
  if (apps.length) catalogs.set(connection, apps)
  else catalogs.delete(connection)
})
export const retainApps = action((targets: ITarget[]) => {
  const live = new Set(targets.filter(item => !item.state || item.state === 'ready').map(connectionKey))
  for (const key of catalogs.keys()) if (!live.has(key)) catalogs.delete(key)
})
export function indexedApps(connection: string) {
  return catalogs.get(connection) ?? []
}

export function useAppFilter(connection?: string, user?: string) {
  const jump = useContext(ApplicationJump)
  const [query, setQuery] = useState('')
  const [exact, setExact] = useState<AppDestination>()
  useLayoutEffect(() => {
    if (jump && jump.connection === connection) {
      setQuery(jump.id)
      setExact(jump)
    }
  }, [jump, connection])
  const term = query.trim().toLowerCase()
  const matches = useCallback((id: string, name: string) => {
    if (exact) return exact.connection === connection && exact.user === user && exact.id === id
    return id.toLowerCase().includes(term) || name.toLowerCase().includes(term)
  }, [connection, exact, term, user])
  return { query, matches, change(value: string) { setExact(undefined); setQuery(value) } }
}
