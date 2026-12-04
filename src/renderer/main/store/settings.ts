// SPDX-License-Identifier: MIT
import { action, makeObservable, observable, runInAction } from 'mobx'
import { resolveLocale } from 'share/common/i18n'

const observedPreferences = {
  language: observable,
  theme: observable,
  hdcPath: observable,
  killHdcWhenExit: observable,
  betaUpdate: observable,
}

type Preference = keyof typeof observedPreferences
const preferences = Object.keys(observedPreferences) as Preference[]

function isPreference(name: unknown): name is Preference {
  return typeof name === 'string' && Object.hasOwn(observedPreferences, name)
}

export class Settings {
  language = 'system'
  theme = 'light'
  hdcPath = ''
  killHdcWhenExit = false
  betaUpdate = false

  private readonly revisions = new Map<Preference, symbol>()
  private readonly writes = new Map<Preference, symbol>()
  private latestRead?: symbol

  constructor() {
    makeObservable(this, { ...observedPreferences, set: action })
    main.on('changeSettingsStore', (name: unknown, value: unknown) => {
      if (isPreference(name)) this.publish(name, value, this.recordChange(name))
    })
    void this.init()
  }

  async init() {
    const read = Symbol()
    this.latestRead = read
    await Promise.all(
      preferences.map(async (name) => {
        const revision = this.revisions.get(name)
        const writing = this.writes.has(name)
        try {
          const value = await main.getSettingsStore(name)
          if (!writing && this.latestRead === read) this.publish(name, value, revision)
        } catch {
          // Keep the current value when a read fails. A later init can retry.
        }
      })
    )
  }

  async set(name: string, value: unknown) {
    if (!isPreference(name)) return

    const revision = this.recordChange(name)
    this.writes.set(name, revision)
    try {
      await main.setSettingsStore(name, value)
      this.publish(name, value, revision)
    } finally {
      if (this.writes.get(name) === revision) this.writes.delete(name)
    }
  }

  private recordChange(name: Preference) {
    const revision = Symbol()
    this.revisions.set(name, revision)
    return revision
  }

  private publish(
    name: Preference,
    value: unknown,
    revision: symbol | undefined
  ) {
    if (value === undefined || this.revisions.get(name) !== revision) return

    runInAction(() => {
      const next =
        name === 'language' ? resolveLocale(value) || 'system' : value
      Object.assign(this, { [name]: next })
    })
  }
}
