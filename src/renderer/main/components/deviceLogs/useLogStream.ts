// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { reaction, when } from 'mobx'
import store from '../../store'
import type { DeviceLogEntry, DeviceLogStreamId } from 'common/types'
import { deviceLogsPage } from '../../workspace'
import { offerWorkflowLog, receivingDuringRun } from './workflowLogs'

type StreamHandle = DeviceLogStreamId | ''

type Phase = 'idle' | 'loading' | 'ready' | 'error'
interface Sink {
  clear: () => void
  append: (entry: DeviceLogEntry, segment: number) => void
}

export function useLogStream(device: string | undefined, paused: boolean, sink: Sink) {
  const generation = store.toolDevice?.connectionGeneration
  const attachment = store.toolDevice?.androidAttachment
  const [attempt, retry] = useState(0)
  const [id, setId] = useState<StreamHandle>('')
  const [phase, setPhase] = useState<Phase>('idle')
  const live = useRef({ paused, sink })
  live.current = { paused, sink }
  // Captured by native menu callbacks so a restart cannot clear the next stream.
  const lifetime = useRef<{ handle: StreamHandle; segment: number }>(undefined)

  useEffect(() => {
    const version = { handle: '' as StreamHandle, segment: 0 }
    lifetime.current = version
    const current = () => lifetime.current === version && store.toolDevice?.key === device &&
      store.toolDevice?.connectionGeneration === generation && store.toolDevice?.androidAttachment === attachment
    live.current.sink.clear()
    setId('')
    setPhase(device ? 'loading' : 'idle')
    const offData = main.on('deviceLogEntry', (source, entry: DeviceLogEntry) => {
      if (version.handle && current() && source === version.handle && !live.current.paused &&
          (store.panel === deviceLogsPage || receivingDuringRun(version.handle)))
        live.current.sink.append(entry, version.segment)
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
    // A reconnect while the viewer is hidden must not open a replacement
    // reader in the background. Wait until the user visits the log page.
    const stopWaiting = device ? when(() => store.panel === deviceLogsPage, () => { void open(device) }) : undefined
    return () => {
      lifetime.current = undefined
      stopWaiting?.()
      offData()
      offEnd()
      if (version.handle) void closeStream(version.handle)
    }
  }, [device, generation, attachment, attempt])

  useEffect(() => {
    if (!device || !id || phase !== 'ready' || paused || lifetime.current?.handle !== id) return
    return offerWorkflowLog({ device, id, generation, attachment })
  }, [device, generation, attachment, id, phase, paused])

  useEffect(() => {
    const version = lifetime.current
    if (!id || version?.handle !== id) return
    // Dispatch resume before the workflow IPC, even for a very short step.
    const dispose = reaction(
      () => !paused && (store.panel === deviceLogsPage || receivingDuringRun(id)),
      receive => {
        const segment = ++version.segment
        const request = receive ? main.resumeDeviceLogs(id) : main.pauseDeviceLogs(id)
        void request.catch(() => {
          if (version === lifetime.current && version.handle === id && version.segment === segment)
            setPhase('error')
        })
      },
      { fireImmediately: true },
    )
    return dispose
  }, [id, paused])

  function capture() {
    const version = lifetime.current
    return () => !!version && lifetime.current === version && store.toolDevice?.key === device && store.panel === deviceLogsPage
  }
  return { phase, id, capture, restart: () => retry(n => n + 1) }
}

async function closeStream(id: DeviceLogStreamId) {
  try { await main.closeDeviceLogs(id) } catch { /* Device or stream already closed. */ }
}
