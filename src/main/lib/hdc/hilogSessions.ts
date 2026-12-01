// SPDX-License-Identifier: MIT
import log from 'share/common/log'
import { handleEvent } from 'share/main/lib/util'
import { sendTo } from 'share/main/lib/window'
import { getPidNames, getTargetStore, setTargetStore } from './base'
import type { DeviceClient } from './serverPort'

type Entry = { pid: number; bundleName?: string }
type Session = { setPaused(paused: boolean): void; close(): void }

export function registerHilogSessions(client: DeviceClient) {
  const sessions = new Map<string, Session>()
  const logger = log('hilog')
  let serial = 0

  handleEvent('openHilog', async (key: string) => {
    const target = await client.getTarget(key)
    const reader = await target.openHilog({ clear: true })
    const id = 'hilog' + ++serial
    // Each uninterrupted period of delivery owns its pending PID lookups.
    let active: symbol | undefined = Symbol()

    async function publish(entry: Entry) {
      const period = active
      if (!period) return
      const { pid } = entry
      let name: string | undefined
      if (pid) {
        name = getTargetStore(key, 'pidNames')?.[pid]
        if (!name) {
          try {
            const snapshot = await getPidNames(key)
            if (period !== active) return
            setTargetStore(key, 'pidNames', snapshot)
            name = snapshot[pid]
          } catch (error) {
            if (period !== active) return
            logger.warn('Failed to resolve HiLog PID name', error)
          }
        }
      }
      entry.bundleName = name || `pid-${pid}`
      sendTo('main', 'hilogEntry', id, entry)
    }

    function detach() {
      active = undefined
      reader.off('entry', publish)
      reader.off('end', onEnd)
      sessions.delete(id)
    }
    function onEnd() {
      detach()
      sendTo('main', 'hilogEnded', id)
    }
    reader.on('entry', publish)
    reader.on('end', onEnd)
    sessions.set(id, {
      setPaused(paused) {
        active = paused ? undefined : active ?? Symbol()
      },
      close() {
        detach()
        reader.end()
      },
    })
    return id
  })

  handleEvent('pauseHilog', async (id: string) => sessions.get(id)?.setPaused(true))
  handleEvent('resumeHilog', async (id: string) => sessions.get(id)?.setPaused(false))
  handleEvent('closeHilog', async (id: string) => {
    sessions.get(id)?.close()
  })
}
