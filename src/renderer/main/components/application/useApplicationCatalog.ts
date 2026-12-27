// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { AppOperationScope, IBundleInfo } from 'common/types'
import { t } from 'common/util'
import { notify } from 'share/renderer/lib/util'
import store from '../../store'

interface Catalog {
  entries: IBundleInfo[]
  busy: boolean
  incomplete: boolean
  scope?: AppOperationScope
}

const empty: Catalog = { entries: [], busy: false, incomplete: false }

export function useApplicationCatalog(device: string | undefined, connectionGeneration: number | undefined, android: boolean, active: boolean, dismiss: () => void) {
  const [catalog, setCatalog] = useState(empty)
  const reload = useRef<() => void>(undefined)
  const revision = useRef(0)
  const visit = useRef<symbol>(undefined)

  useLayoutEffect(() => {
    if (!active) { dismiss(); return }
    visit.current = Symbol()
    return () => { visit.current = undefined }
  }, [active, dismiss])

  useEffect(() => {
    if (!device) return
    const key = device
    let alive = true
    let running = false
    let queued = false
    const current = () => alive && store.toolDevice?.key === key && store.toolDevice.connectionGeneration === connectionGeneration

    async function read() {
      setCatalog({ ...empty, busy: true })
      const { names, scope } = await main.getBundles(key, store.application.sysBundle, { connectionGeneration })
      if (!current()) return
      setCatalog({ ...empty, busy: true, scope })
      const batchSize = android ? 64 : 5
      for (let offset = 0; current() && offset < names.length; offset += batchSize) {
        const batch = names.slice(offset, offset + batchSize)
        const result = await main.getBundleInfos(key, batch, scope)
        if (!current()) return
        const received = new Set(result.map(info => info.bundleName))
        setCatalog(previous => ({
          entries: [...previous.entries, ...result],
          incomplete: previous.incomplete || batch.some(name => !received.has(name)),
          busy: true,
          scope,
        }))
      }
    }

    async function refresh() {
      if (!current()) return
      revision.current++
      dismiss()
      queued = true
      if (running) return
      running = true
      do {
        queued = false
        try {
          await read()
        } catch {
          if (current()) {
            setCatalog(previous => ({ ...previous, incomplete: true }))
            notify(t('commonErr'), { icon: 'error' })
          }
        }
        if (queued && current()) {
          revision.current++
          dismiss()
        }
      } while (queued && current())
      running = false
      if (current()) setCatalog(previous => ({ ...previous, busy: false }))
    }

    reload.current = refresh
    void refresh()
    const unsubscribe = main.on('applicationListChanged', (changed: string) => {
      if (changed === key) void refresh()
    })
    return () => {
      alive = false
      revision.current++
      reload.current = undefined
      unsubscribe()
    }
  }, [device, connectionGeneration, android, dismiss])

  // Native menus may invoke their callbacks after a refresh, device change or unmount.
  function capture() {
    const version = revision.current, pageVisit = visit.current
    return () => !!pageVisit && visit.current === pageVisit && store.panel === 'application' &&
      !!device && !!reload.current && store.toolDevice?.key === device && store.toolDevice.connectionGeneration === connectionGeneration &&
      revision.current === version
  }
  return { ...catalog, refresh: () => reload.current?.(), capture }
}
