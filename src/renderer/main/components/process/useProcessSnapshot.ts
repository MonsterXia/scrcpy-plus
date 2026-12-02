// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import store from '../../store'

export interface DeviceProcess {
  name: string
  pid?: string | number
  user?: string
  bundleName?: string
}

export function useProcessSnapshot(device: string | undefined, android: boolean, active: boolean) {
  const [rows, setRows] = useState<DeviceProcess[]>([])
  const [reading, setReading] = useState(false)
  const [failed, setFailed] = useState(false)
  const request = useRef<() => Promise<void>>(undefined)

  useEffect(() => {
    setReading(false)
    if (!device || !active) return
    let attached = true
    const key = device
    let inFlight = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let installed: Set<string> | undefined
    const current = () => attached && store.target?.key === device && store.panel === 'process'
    async function read() {
      if (inFlight || !current()) return
      clearTimeout(timer)
      inFlight = true
      setReading(true)
      try {
        const [snapshot, packages] = await Promise.all([
          main.getProcesses(key),
          android || installed ? undefined : main.getBundles(key),
        ])
        if (!current()) return
        if (packages) installed = new Set(packages)
        const known = installed
        setRows(known ? snapshot.map(row => {
          const prefix = /^[\w.]+/.exec(row.name)?.[0]
          return prefix && known.has(prefix) ? { ...row, bundleName: prefix } : row
        }) : snapshot)
        setFailed(false)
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
    void read()
    return () => {
      attached = false
      clearTimeout(timer)
      request.current = undefined
    }
  }, [device, android, active])

  return { rows, reading, failed, refresh: () => request.current?.(), fail: () => setFailed(true) }
}
