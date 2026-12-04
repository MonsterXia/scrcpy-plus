// SPDX-License-Identifier: MIT
import log from 'share/common/log'
import { handleEvent } from 'share/main/lib/util'
import { sendTo } from 'share/main/lib/window'
import { bindPidNameLifetime, getPidNames, getTargetStore, invalidatePidNames, setTargetStore } from './base'
import type { DeviceClient } from './serverPort'

type Entry = { pid: number; bundleName?: string }
type Session = { key: string; setPaused(paused: boolean): void; close(): void; retire(): void }

export function registerHilogSessions(client: DeviceClient) {
  const sessions = new Map<string, Session>()
  const logger = log('hilog')
  let serial = 0

  handleEvent('openHilog', async (key: string) => {
    const lifetime = bindPidNameLifetime(key)
    const assertCurrent = () => {
      if (!lifetime.isCurrent()) throw new Error('HDC HiLog connection changed')
    }
    const target = await client.getTarget(key)
    assertCurrent()
    const reader = await target.openHilog({ clear: true, beforeDispatch: assertCurrent })
    if (!lifetime.isCurrent()) {
      reader.end()
      throw new Error('HDC HiLog connection changed')
    }
    const id = 'hilog' + ++serial
    // Each uninterrupted period of delivery owns its pending PID lookups.
    let active: symbol | undefined = Symbol()

    function stillCurrent() {
      if (lifetime.isCurrent()) return true
      retire()
      return false
    }

    async function publish(entry: Entry) {
      const period = active
      if (!stillCurrent() || !period) return
      const { pid } = entry
      let name: string | undefined
      if (pid) {
        name = getTargetStore(key, 'pidNames')?.[pid]
        if (!name) {
          try {
            const snapshot = await getPidNames(key)
            if (!stillCurrent() || period !== active) return
            setTargetStore(key, 'pidNames', snapshot)
            name = snapshot[pid]
          } catch (error) {
            if (!stillCurrent() || period !== active) return
            logger.warn('Failed to resolve HiLog PID name', error)
          }
        }
      }
      entry.bundleName = name || `pid-${pid}`
      sendTo('main', 'hilogEntry', id, entry)
    }

    function detach() {
      if (!sessions.delete(id)) return false
      active = undefined
      reader.off('entry', publish)
      reader.off('end', onEnd)
      return true
    }

    function onEnd() {
      if (!detach()) return
      lifetime.invalidate()
      sendTo('main', 'hilogEnded', id)
    }

    function retire() {
      if (!detach()) return
      reader.end()
      sendTo('main', 'hilogEnded', id)
    }

    reader.on('entry', publish)
    reader.on('end', onEnd)
    sessions.set(id, {
      key,
      setPaused(paused) {
        if (stillCurrent()) active = paused ? undefined : active ?? Symbol()
      },
      close() {
        if (detach()) reader.end()
      },
      retire,
    })
    return id
  })

  handleEvent('pauseHilog', async (id: string) => sessions.get(id)?.setPaused(true))
  handleEvent('resumeHilog', async (id: string) => sessions.get(id)?.setPaused(false))
  handleEvent('closeHilog', async (id: string) => {
    sessions.get(id)?.close()
  })

  return (key?: string) => {
    // Invalidate pending opens and reads as well as active readers.
    invalidatePidNames(key)
    for (const session of sessions.values()) {
      if (key === undefined || session.key === key) session.retire()
    }
  }
}
