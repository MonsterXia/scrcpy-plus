// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import type { AppOperationScope } from 'common/types'
import store from '../../store'

export interface ProcessSnapshotRow {
  name: string
  pid?: string | number
  user?: string
  uid?: string
  bundleName?: string
}

const packageRefreshInterval = 30_000

export function useProcessSnapshot(device: string | undefined, generation: number | undefined, android: boolean, active: boolean) {
  const [rows, setRows] = useState<ProcessSnapshotRow[]>([])
  const [scope, setScope] = useState<AppOperationScope>()
  const [reading, setReading] = useState(false)
  const [failed, setFailed] = useState(false)
  const request = useRef<(manual?: boolean) => Promise<void>>(undefined)

  useEffect(() => {
    setReading(false)
    if (!device || !active) return
    let attached = true
    const key = device
    let inFlight = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let installed: Set<string> | undefined
    let packageExpiry = 0
    let packageRevision = 0
    const current = () => attached && store.toolDevice?.key === device &&
      store.toolDevice.connectionGeneration === generation && store.panel === 'process'
    const expectedScope = { connectionGeneration: generation }
    async function read(manual = false) {
      if (inFlight || !current()) return
      clearTimeout(timer)
      inFlight = true
      setReading(true)
      try {
        const revision = packageRevision
        const needsPackages = !android && (manual || !installed || Date.now() >= packageExpiry)
        const [snapshot, packages] = await Promise.all([
          main.getProcesses(key, expectedScope),
          needsPackages ? main.getBundles(key, undefined, expectedScope).catch(() => null) : undefined,
        ])
        if (!current()) return
        if (packages) {
          installed = new Set(packages.names)
          if (packageRevision === revision) packageExpiry = Date.now() + packageRefreshInterval
        } else if (packages === null) {
          packageExpiry = 0
        }
        const known = installed
        setRows(known ? snapshot.rows.map(row => {
          const prefix = /^[\w.]+/.exec(row.name)?.[0]
          return prefix && known.has(prefix) ? { ...row, bundleName: prefix } : row
        }) : snapshot.rows)
        setScope(snapshot.scope)
        setFailed(packages === null)
      } catch {
        if (current()) setFailed(true)
      } finally {
        inFlight = false
        if (current()) {
          setReading(false)
          timer = setTimeout(read, 5000)
        }
      }
    }
    request.current = read
    const unsubscribe = main.on('applicationListChanged', (changed: string) => {
      if (!android && changed === key && current()) {
        packageRevision++
        packageExpiry = 0
        void read()
      }
    })
    void read()
    return () => {
      attached = false
      clearTimeout(timer)
      request.current = undefined
      unsubscribe()
    }
  }, [device, generation, android, active])

  return { rows, scope, reading, failed, refresh: () => request.current?.(true), fail: () => setFailed(true) }
}
