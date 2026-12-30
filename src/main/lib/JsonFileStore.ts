// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import { dirname } from 'node:path'
import fs from 'fs-extra'

type Data = Record<string, unknown>
type ChangeListener = (key: string, value: unknown, previous: unknown) => void

function replace(file: string, contents: string) {
  fs.ensureDirSync(dirname(file))
  const temporary = `${file}.${randomUUID()}.tmp`
  const fd = fs.openSync(temporary, 'wx', 0o600)
  try {
    try {
      fs.writeFileSync(fd, contents)
    } finally {
      fs.closeSync(fd)
    }
    fs.renameSync(temporary, file)
  } catch (error) {
    try { fs.unlinkSync(temporary) } catch { /* Keep the original write error. */ }
    throw error
  }
}

function copy<T>(value: T): T {
  return value !== null && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value
}

export default class JsonFileStore {
  readonly #file: string
  readonly #listeners: ChangeListener[] = []
  #data: Data
  #loaded = false

  constructor(file: string, defaults: Data = {}) {
    this.#file = file
    this.#data = copy(defaults)
    this.#snapshot('read')
  }

  #snapshot(mode: 'read' | 'write'): Data {
    if (this.#loaded) return this.#data
    try {
      const saved = fs.readJsonSync(this.#file)
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
        this.#data = { ...this.#data, ...saved }
      }
    } catch (error) {
      const { code, name } = error as NodeJS.ErrnoException
      if (code !== 'ENOENT' && name !== 'SyntaxError') {
        // Defaults can serve startup reads, but must never replace an unread profile.
        if (mode === 'write') throw error
        return this.#data
      }
    }
    this.#loaded = true
    return this.#data
  }

  get<T = any>(key: string): T
  get(keys: string[]): Data
  get(key: string | string[]): unknown {
    const data = this.#snapshot('read')
    const select = (name: string) => Object.hasOwn(data, name) ? copy(data[name]) : undefined
    return Array.isArray(key) ? Object.fromEntries(key.map(name => [name, select(name)])) : select(key)
  }

  // A read-modify-write must not build a replacement value from startup defaults.
  getForUpdate(key: string): unknown {
    const data = this.#snapshot('write')
    return Object.hasOwn(data, key) ? copy(data[key]) : undefined
  }

  each(visit: (value: unknown, key: string) => void, prefix = '') {
    const data = this.#snapshot('read')
    for (const key of Object.keys(data)) if (key.startsWith(prefix)) visit(copy(data[key]), key)
  }

  on(event: 'change', listener: ChangeListener) {
    if (event === 'change') this.#listeners.push(listener)
  }

  set(key: string, value: unknown) {
    if (typeof key !== 'string') throw new TypeError('Expected a string key')
    const previous = this.#snapshot('write')
    const contents = JSON.stringify({ ...previous, [key]: value })
    // Use the exact JSON snapshot that a restart will load, never a caller's object.
    const next: Data = JSON.parse(contents)
    if (!Object.hasOwn(next, key)) throw new TypeError('Expected a JSON value')
    replace(this.#file, contents)
    this.#data = next
    const oldValue = Object.hasOwn(previous, key) ? previous[key] : undefined
    for (const listener of this.#listeners.slice()) {
      try {
        listener(key, copy(next[key]), copy(oldValue))
      } catch (error) {
        // The file is already committed. Keep notifying other windows and acknowledge the write.
        console.error('Profile change listener failed', error)
      }
    }
  }
}
