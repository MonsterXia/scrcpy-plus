// SPDX-License-Identifier: MIT
import log from 'share/common/log'
import type { DeviceLogEntry } from 'common/types'
import { bindHdcRoute, bindPidNameLifetime, getPidNames, getTargetStore, invalidatePidNames, setTargetStore } from './base'
import { registerHarmonyToolHandler, type ToolDocument } from './toolDocument'
import type { DeviceClient } from './serverPort'

type Session = { key: string; owner: ToolDocument; matches(generation: number): boolean; setPaused(paused: boolean): void; close(): void; retire(): void }
type Attribution = { waiting?: DeviceLogEntry[]; timer?: ReturnType<typeof setTimeout>; task?: Promise<void> }
const attributionBudget = 150
const attributionLimit = 128

export function registerHilogSessions(client: DeviceClient) {
  const sessions = new Map<string, Session>()
  const logger = log('hilog')
  let serial = 0

  registerHarmonyToolHandler('openDeviceLogs', async (owner, key: string) => {
    const lifetime = bindPidNameLifetime(key)
    const route = bindHdcRoute(key)
    const signal = AbortSignal.any([route.signal, owner.signal])
    const assertCurrent = () => {
      owner.signal.throwIfAborted()
      if (!lifetime.isCurrent()) throw new Error('HDC HiLog connection changed')
    }
    const target = await client.getTarget(key)
    assertCurrent()
    const reader = await target.openHilog({ beforeDispatch: assertCurrent, signal })
    try { assertCurrent() } catch (error) {
      reader.end()
      throw error
    }
    const id = 'hilog' + ++serial
    // Each uninterrupted period of delivery owns its pending PID lookups.
    let active: symbol | undefined = Symbol()
    let attribution: Attribution | undefined

    function stillCurrent() {
      if (!owner.signal.aborted && lifetime.isCurrent()) return true
      retire()
      return false
    }

    function send(entry: DeviceLogEntry) {
      const processName = entry.pid && getTargetStore(key, 'pidNames')?.[entry.pid]
      if (processName) entry.processName = processName
      owner.send('deviceLogEntry', id, entry)
    }

    function clearBatch(batch: Attribution) {
      clearTimeout(batch.timer)
      const entries = batch.waiting
      batch.waiting = undefined
      return entries
    }

    function flush(batch: Attribution) {
      const entries = clearBatch(batch)
      if (entries && active && stillCurrent()) for (const entry of entries) send(entry)
    }

    function abandonAttribution() {
      if (attribution) clearBatch(attribution)
      attribution = undefined
    }

    function publish(entry: DeviceLogEntry) {
      if (!active || !stillCurrent()) return
      if (attribution?.waiting) {
        attribution.waiting.push(entry)
        if (attribution.waiting.length >= attributionLimit) flush(attribution)
        return attribution?.task
      }
      if (attribution || !entry.pid || getTargetStore(key, 'pidNames')?.[entry.pid]) {
        send(entry)
        return
      }

      const batch: Attribution = { waiting: [entry] }
      attribution = batch
      batch.timer = setTimeout(() => flush(batch), attributionBudget)
      batch.task = getPidNames(key).then(snapshot => {
        if (attribution === batch && stillCurrent()) setTargetStore(key, 'pidNames', snapshot)
      }).catch(error => {
        if (attribution === batch && stillCurrent()) logger.warn('Failed to resolve HiLog PID name', error)
      }).finally(() => {
        if (attribution !== batch) return
        flush(batch)
        attribution = undefined
      })
      return batch.task
    }

    function detach() {
      if (!sessions.delete(id)) return false
      active = undefined
      abandonAttribution()
      owner.signal.removeEventListener('abort', retire)
      reader.off('entry', publish)
      reader.off('end', onEnd)
      return true
    }

    function onEnd(error?: unknown) {
      if (attribution && error === undefined) flush(attribution)
      if (!detach()) return
      lifetime.invalidate()
      owner.send('deviceLogsEnded', id)
    }

    function retire() {
      if (!detach()) return
      reader.end()
      owner.send('deviceLogsEnded', id)
    }

    reader.on('entry', publish)
    reader.on('end', onEnd)
    owner.signal.addEventListener('abort', retire, { once: true })
    sessions.set(id, {
      key,
      owner,
      matches: generation => generation === route.generation && !signal.aborted && lifetime.isCurrent(),
      setPaused(paused) {
        if (stillCurrent()) {
          active = paused ? undefined : active ?? Symbol()
          if (paused) abandonAttribution()
        }
      },
      close() {
        if (detach()) reader.end()
      },
      retire,
    })
    return id
  })

  registerHarmonyToolHandler('pauseDeviceLogs', async (owner, id: string) => {
    const session = sessions.get(id)
    if (session?.owner === owner) session.setPaused(true)
  })
  registerHarmonyToolHandler('resumeDeviceLogs', async (owner, id: string) => {
    const session = sessions.get(id)
    if (session?.owner === owner) session.setPaused(false)
  })
  registerHarmonyToolHandler('closeDeviceLogs', async (owner, id: string) => {
    const session = sessions.get(id)
    if (session?.owner === owner) session.close()
  })

  function invalidate(key?: string) {
    // Invalidate pending opens and reads as well as active readers.
    invalidatePidNames(key)
    for (const session of sessions.values()) {
      if (key === undefined || session.key === key) session.retire()
    }
  }
  return Object.assign(invalidate, {
    matches(id: string, key: string, generation: number) {
      const session = sessions.get(id)
      return session?.key === key && session.matches(generation)
    },
  })
}
