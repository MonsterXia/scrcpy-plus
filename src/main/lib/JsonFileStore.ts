// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import { dirname } from 'node:path'
import fs from 'fs-extra'

type Data = Record<string, unknown>
type ChangeListener = (key: string, value: unknown, previous: unknown) => void

function read(file: string): Data {
  try {
    const saved = fs.readJsonSync(file)
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) return saved
  } catch { /* Missing or malformed files use defaults. */ }
  return {}
}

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

  constructor(file: string, defaults: Data = {}) {
    this.#file = file
    this.#data = { ...copy(defaults), ...read(file) }
  }

  get<T = any>(key: string): T
  get(keys: string[]): Data
  get(key: string | string[]): unknown {
    if (Array.isArray(key)) return Object.fromEntries(key.map(name => [name, this.get(name)]))
    return Object.hasOwn(this.#data, key) ? copy(this.#data[key]) : undefined
  }

  each(visit: (value: unknown, key: string) => void) {
    for (const [key, value] of Object.entries(this.#data)) visit(copy(value), key)
  }

  on(event: 'change', listener: ChangeListener) {
    if (event === 'change') this.#listeners.push(listener)
  }

  set(key: string, value: unknown) {
    if (typeof key !== 'string') throw new TypeError('Expected a string key')
    const previous = this.#data
    const contents = JSON.stringify({ ...previous, [key]: value })
    // Use the exact JSON snapshot that a restart will load, never a caller's object.
    const next: Data = JSON.parse(contents)
    if (!Object.hasOwn(next, key)) throw new TypeError('Expected a JSON value')
    replace(this.#file, contents)
    this.#data = next
    const oldValue = Object.hasOwn(previous, key) ? previous[key] : undefined
    for (const listener of this.#listeners.slice()) {
      listener(key, copy(next[key]), copy(oldValue))
    }
  }
}
