import fs from 'fs-extra'
import path from 'path'
import { randomUUID } from 'crypto'
import Store from '@scrcpy-plus/utilities/Store'

// Profile writes commit before their change event or IPC acknowledgment.
export default class SettingsStore extends Store {
  declare save: (data: Record<string, unknown>) => void
  declare private _data: Record<string, unknown>

  set<T>(key: string | Record<string, unknown>, value?: T) {
    const changes = typeof key === 'string' ? { [key]: value } : key
    const previous = this._data
    const next = { ...previous, ...changes }
    // Publish only committed settings. Failed writes must not switch the UI.
    this.save(next)
    this._data = next
    for (const [name, current] of Object.entries(changes)) {
      this.emit('change', name, current, previous[name])
    }
  }

  constructor(file: string, defaults: Record<string, unknown> = {}) {
    let saved: Record<string, unknown> = {}
    try {
      const value = fs.readJsonSync(file)
      if (value && typeof value === 'object' && !Array.isArray(value)) saved = value
    } catch { /* A missing or malformed settings file uses defaults. */ }
    // The base constructor initializes memory before the persistence hook is installed.
    super({ ...defaults, ...saved })
    this.save = (data) => {
      fs.ensureDirSync(path.dirname(file))
      const temporary = `${file}.${randomUUID()}.tmp`
      try {
        fs.writeFileSync(temporary, JSON.stringify(data), { flag: 'wx', mode: 0o600 })
        fs.renameSync(temporary, file)
      } finally {
        fs.removeSync(temporary)
      }
    }
  }
}
