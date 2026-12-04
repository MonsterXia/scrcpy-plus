import convertBin from 'licia/convertBin'

export { parseLayoutXml as xmlToDom } from './layoutHierarchy'
export { normalizePort } from './portEndpoint'
export { toPng } from './screenshotPng'

// Main-window clipboard writes must expose permission/write failures to callers.
export async function writeImageClipboard(
  data: string,
  mime: string,
): Promise<void> {
  await navigator.clipboard.write([
    new ClipboardItem({
      [mime]: new Blob([convertBin(data, 'ArrayBuffer')], { type: mime }),
    }),
  ])
}

let copyRequest = 0

export async function copyPanelText(text: string, canCopy = () => true): Promise<boolean> {
  if (!canCopy()) return false
  const request = ++copyRequest
  const current = () => request === copyRequest && canCopy()
  const clipboard = window.navigator.clipboard
  if (clipboard?.writeText) {
    try {
      await clipboard.writeText(text)
      return current()
    } catch {
      // A rejected write can fall back only while it is still the latest copy.
    }
  }
  if (!current()) return false

  const previousFocus = document.activeElement
  const field = document.createElement('textarea')
  field.value = text
  field.readOnly = true
  field.tabIndex = -1
  field.style.cssText = 'position: fixed; inset: 0 auto auto 0; opacity: 0; pointer-events: none;'
  document.body.append(field)
  try {
    field.select()
    return document.execCommand('copy') === true
  } catch {
    return false
  } finally {
    field.remove()
    if (previousFocus instanceof window.HTMLElement && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true })
    }
  }
}
