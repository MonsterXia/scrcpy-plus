// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import type { IBundleInfo } from 'common/types'
import { t } from 'common/util'
import { notify } from 'share/renderer/lib/util'
import store from '../../store'

interface Catalog {
  entries: IBundleInfo[]
  busy: boolean
  incomplete: boolean
}

const empty: Catalog = { entries: [], busy: false, incomplete: false }

export function useApplicationCatalog(device: string | undefined, android: boolean, dismiss: () => void) {
  const [catalog, setCatalog] = useState(empty)
  const reload = useRef<() => void>(undefined)
  const revision = useRef(0)

  useEffect(() => {
    if (!device) return
    const key = device
    let alive = true
    let running = false
    let queued = false
    const current = () => alive && store.target?.key === key

    async function read() {
      setCatalog({ ...empty, busy: true })
      const names = await main.getBundles(key, store.application.sysBundle)
      const batchSize = android ? 64 : 5
      for (let offset = 0; current() && offset < names.length; offset += batchSize) {
        const batch = names.slice(offset, offset + batchSize)
        const result = await main.getBundleInfos(key, batch)
        if (!current()) return
        const received = new Set(result.map(info => info.bundleName))
        setCatalog(previous => ({
          entries: [...previous.entries, ...result],
          incomplete: previous.incomplete || batch.some(name => !received.has(name)),
          busy: true,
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
    const unsubscribe = main.on('bundleInstalled', (changed: string) => {
      if (changed === key) void refresh()
    })
    return () => {
      alive = false
      revision.current++
      reload.current = undefined
      unsubscribe()
    }
  }, [device, android, dismiss])

  // Native menus may invoke their callbacks after a refresh, device change or unmount.
  function capture() {
    const version = revision.current
    return () => !!device && !!reload.current && store.target?.key === device && revision.current === version
  }
  return { ...catalog, refresh: () => reload.current?.(), capture }
}
