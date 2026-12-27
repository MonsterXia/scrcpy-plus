import { i18n } from 'common/util'
import UiModal from '@scrcpy-plus/ui-modal'

// Initialize before loading pages, then update existing views without remounting.
export function applyLanguage(language: string) {
  UiModal.i18n.locale(language)
  document.documentElement.lang = language
  i18n.locale(language)
}

export async function initLanguage() {
  // Subscribe before the initial IPC read so an older reply cannot undo a change.
  let received = false
  main.on('updateLanguage', (language: string) => {
    received = true
    applyLanguage(language)
  })
  const language = await main.getLanguage()
  if (!received) applyLanguage(language)
}
