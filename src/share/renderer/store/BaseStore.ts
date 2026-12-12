// SPDX-License-Identifier: MIT
import { makeObservable, observable, runInAction } from 'mobx'

export default class BaseStore {
  theme = 'light'
  language = 'en-US'

  constructor() {
    makeObservable(this, { theme: observable, language: observable })
    this.watch('theme', 'updateTheme', () => main.getTheme())
    this.watch('language', 'updateLanguage', () => main.getLanguage())
  }

  private watch(field: 'theme' | 'language', channel: string, read: () => Promise<string>) {
    // A new language request must not invalidate an in-flight theme read, or vice versa.
    let revision = 0
    const refresh = async () => {
      const request = ++revision
      try {
        const value = await read()
        if (request === revision) runInAction(() => { this[field] = value })
      } catch {
        if (request === revision) console.warn('Could not read the window preference', field)
      }
    }

    main.on(channel, refresh)
    void refresh()
  }
}
