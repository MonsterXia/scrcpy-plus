// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import store from '../../store'
import type { DeviceLogEntry, DeviceLogStreamId } from 'common/types'
import { deviceLogsPage } from '../../workspace'

type StreamHandle = DeviceLogStreamId | ''

type Phase = 'idle' | 'loading' | 'ready' | 'error'
interface Sink {
  clear: () => void
  append: (entry: DeviceLogEntry) => void
}

export function useLogStream(device: string | undefined, paused: boolean, active: boolean, sink: Sink) {
  const [attempt, retry] = useState(0)
  const [id, setId] = useState<StreamHandle>('')
  const [phase, setPhase] = useState<Phase>('idle')
  const live = useRef({ paused, sink })
  live.current = { paused, sink }
  // Captured by native menu callbacks so a restart cannot clear the next stream.
  const lifetime = useRef<{ handle: StreamHandle }>(undefined)

  useEffect(() => {
    const version: { handle: StreamHandle } = { handle: '' }
    lifetime.current = version
    const current = () => lifetime.current === version && store.toolDevice?.key === device
    live.current.sink.clear()
    setId('')
    setPhase(device ? 'loading' : 'idle')
    const offData = main.on('deviceLogEntry', (source, entry: DeviceLogEntry) => {
      if (version.handle && current() && source === version.handle && store.panel === deviceLogsPage && !live.current.paused)
        live.current.sink.append(entry)
    })
    const offEnd = main.on('deviceLogsEnded', source => {
      if (version.handle && current() && source === version.handle) {
        version.handle = ''
        setId('')
        setPhase('error')
      }
    })
    async function open(key: string) {
      try {
        const handle = await main.openDeviceLogs(key)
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
    async function setReceiving(streamId: DeviceLogStreamId) {
      try {
        if (paused || !active) await main.pauseDeviceLogs(streamId)
        else await main.resumeDeviceLogs(streamId)
      } catch {
        if (pending && owner === lifetime.current && owner.handle === streamId && store.toolDevice?.key === device)
          setPhase('error')
      }
    }
    void setReceiving(id)
    return () => { pending = false }
  }, [id, active, paused, device])

  function capture() {
    const version = lifetime.current
    return () => !!version && lifetime.current === version && store.toolDevice?.key === device && store.panel === deviceLogsPage
  }
  return { phase, id, capture, restart: () => retry(n => n + 1) }
}

async function closeStream(id: DeviceLogStreamId) {
  try { await main.closeDeviceLogs(id) } catch { /* Device or stream already closed. */ }
}
