// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import store from '../../store'
import type { DeviceEntry } from './logHistory'

type Phase = 'idle' | 'loading' | 'ready' | 'error'
interface Sink {
  clear: () => void
  append: (entry: DeviceEntry) => void
}

export function useLogStream(device: string | undefined, paused: boolean, active: boolean, sink: Sink) {
  const [attempt, retry] = useState(0)
  const [id, setId] = useState('')
  const [phase, setPhase] = useState<Phase>('idle')
  const live = useRef({ paused, sink })
  live.current = { paused, sink }
  // Captured by native menu callbacks so a restart cannot clear the next stream.
  const lifetime = useRef<{ handle: string }>(undefined)

  useEffect(() => {
    const version = { handle: '' }
    lifetime.current = version
    const current = () => lifetime.current === version && store.toolDevice?.key === device
    live.current.sink.clear()
    setId('')
    setPhase(device ? 'loading' : 'idle')
    const offData = main.on('hilogEntry', (source, entry: DeviceEntry) => {
      if (version.handle && current() && source === version.handle && store.panel === 'hilog' && !live.current.paused)
        live.current.sink.append(entry)
    })
    const offEnd = main.on('hilogEnded', source => {
      if (version.handle && current() && source === version.handle) {
        version.handle = ''
        setId('')
        setPhase('error')
      }
    })
    async function open(key: string) {
      try {
        const handle = await main.openHilog(key)
        if (!current()) {
          await closeStream(handle)
          return
        }
        version.handle = handle
        setId(handle)
        setPhase('ready')
      } catch {
        if (current()) setPhase('error')
      }
    }
    if (device) void open(device)
    return () => {
      lifetime.current = undefined
      offData()
      offEnd()
      if (version.handle) void closeStream(version.handle)
    }
  }, [device, attempt])

  useEffect(() => {
    const version = lifetime.current
    if (!id || version?.handle !== id) return
    let pending = true
    const owner = version
    async function setReceiving() {
      try {
        if (paused || !active) await main.pauseHilog(id)
        else await main.resumeHilog(id)
      } catch {
        if (pending && owner === lifetime.current && owner.handle === id && store.toolDevice?.key === device)
          setPhase('error')
      }
    }
    void setReceiving()
    return () => { pending = false }
  }, [id, active, paused, device])

  function capture() {
    const version = lifetime.current
    return () => !!version && lifetime.current === version && store.toolDevice?.key === device && store.panel === 'hilog'
  }
  return { phase, id, capture, restart: () => retry(n => n + 1) }
}

async function closeStream(id: string) {
  try { await main.closeHilog(id) } catch { /* Device or stream already closed. */ }
}
