import { makeObservable, observable, runInAction } from 'mobx'

export default class BaseStore {
  theme = 'light'
  language = 'en-US'
  private themeRead = 0
  private languageRead = 0
  constructor() {
    makeObservable(this, {
      theme: observable,
      language: observable,
    })

    void this.updateTheme()
    void this.updateLanguage()
    main.on('updateTheme', this.updateTheme)
    main.on('updateLanguage', this.updateLanguage)
  }
  private updateTheme = async () => {
    const revision = ++this.themeRead
    try {
      const theme = await main.getTheme()
      if (revision === this.themeRead) runInAction(() => (this.theme = theme))
    } catch {
      if (revision === this.themeRead) console.warn('Could not read the desktop theme')
    }
  }
  private updateLanguage = async () => {
    const revision = ++this.languageRead
    try {
      const language = await main.getLanguage()
      if (revision === this.languageRead) runInAction(() => (this.language = language))
    } catch {
      if (revision === this.languageRead) console.warn('Could not read the desktop language')
    }
  }
}
