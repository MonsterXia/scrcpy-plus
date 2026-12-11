// Electron closes windows before emitting app's before-quit on a macOS update.
export let closingForUpdate = false

export function setClosingForUpdate(closing: boolean) {
  closingForUpdate = closing
}
