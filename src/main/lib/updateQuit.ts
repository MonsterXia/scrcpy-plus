// Electron closes windows before emitting app's before-quit on a macOS update.
export let closingForUpdate = false
export let recoveringFromUpdate = false

export function setClosingForUpdate(closing: boolean) {
  closingForUpdate = closing
}

export function beginUpdateRecovery() {
  if (recoveringFromUpdate) return false
  recoveringFromUpdate = true
  return true
}
