// SPDX-License-Identifier: MIT
import { EventEmitter } from 'node:events'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import SettingsStore from '../../../main/lib/SettingsStore'
import { getUserDataPath } from './util'

class MemoryStore extends EventEmitter {
  private readonly values = new Map<string, unknown>()

  get(key: string): unknown {
    return this.values.get(key)
  }

  set(key: string, value: unknown): void {
    if (typeof key !== 'string') return
    const previous = this.values.get(key)
    this.values.set(key, value)
    this.emit('change', key, value, previous)
  }
}

let memory: MemoryStore | undefined
let windows: SettingsStore | undefined

export function getMemStore(): MemoryStore {
  return memory ??= new MemoryStore()
}

export function getWindowStore(): SettingsStore {
  if (windows) return windows
  const directory = getUserDataPath('data')
  try {
    mkdirSync(directory, { recursive: true })
  } catch (error) {
    // A legacy profile can have a file at this path. Leave it intact and
    // allow the store to provide empty settings for this session.
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  windows = new SettingsStore(join(directory, 'window.json'))
  return windows
}
