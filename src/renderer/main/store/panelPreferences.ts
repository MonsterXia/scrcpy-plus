// SPDX-License-Identifier: MIT

import { extendObservable, runInAction, toJS } from 'mobx'

export class PanelPreferences {
  readonly #section: string
  readonly #fields: string[]
  readonly #editedDuringRead = new Set<string>()
  #read?: Promise<void>
  #loaded = false

  constructor(section: string, defaults: object) {
    this.#section = section
    this.#fields = Object.keys(defaults)
    extendObservable(this, defaults)
    // Defaults stay usable if startup IPC fails. The next edit or init retries.
    void this.init().catch(() => {})
  }

  init(): Promise<void> {
    if (!this.#read) {
      this.#loaded = false
      this.#read = this.#load().finally(() => { this.#read = undefined })
    }
    return this.#read
  }

  async #load() {
    const saved = await main.getMainStore(this.#section)
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      runInAction(() => {
        for (const [key, value] of Object.entries(saved)) {
          // Old records can carry extra data keys, but never redefine methods.
          if (!(key in Object.getPrototypeOf(this)) && !this.#editedDuringRead.has(key)) {
            Reflect.set(this, key, value)
          }
        }
      })
    }
    this.#editedDuringRead.clear()
    this.#loaded = true
  }

  async set<K extends string>(key: K, value: K extends keyof this ? this[K] : unknown) {
    if (key in Object.getPrototypeOf(this)) throw new Error('Reserved panel preference key')
    runInAction(() => { Reflect.set(this, key, value) })
    if (!this.#loaded) {
      // Preserve both an early edit and any untouched siblings already on disk.
      this.#editedDuringRead.add(key)
      await this.init()
    }
    const snapshot = Object.fromEntries(this.#fields.map(field => [field, toJS(Reflect.get(this, field))]))
    await main.setMainStore(this.#section, snapshot)
  }
}
