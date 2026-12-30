import type { MirrorSelectionStatus } from 'common/types'
import type { Selection } from '../lib/devices/androidSelection'

const timeout = 10000

// One request per GUI document. Nothing about the text is sent over IPC,
// added to the recorder, or attached to a persistent session.
export class SelectionCopy {
  // All panes share one OS clipboard. Once dispatched, a write cannot be
  // retracted. Avoid overlapping a later write even if confirmation times out.
  private static writing = false
  private request?: AbortController

  cancel() {
    this.request?.abort()
  }

  async copy(host: Electron.BrowserWindow, current: () => boolean, read: (signal: AbortSignal) => Promise<Selection>,
    clipboard: Pick<Electron.Clipboard, 'writeText'>): Promise<MirrorSelectionStatus> {
    if (this.request || SelectionCopy.writing) return 'busy'
    const request = this.request = new AbortController()
    const signal = request.signal
    const deadline = performance.now() + timeout
    const wallDeadline = Date.now() + timeout
    const abort = () => request.abort()
    let expired = false
    const timer = setTimeout(() => { expired = true; abort() }, timeout)
    const interrupted = () => expired || performance.now() >= deadline || Date.now() >= wallDeadline ? 'timeout' : 'cancelled'
    const valid = () => !signal.aborted && interrupted() !== 'timeout' && !host.isDestroyed() && host.isVisible() &&
      host.isFocused() && !host.isMinimized() && current()
    try {
      if (!valid()) return 'unavailable'
      host.once('blur', abort)
      host.once('hide', abort)
      host.once('minimize', abort)
      host.once('closed', abort)
      const cancelled = new Promise<undefined>(resolve => signal.addEventListener('abort', () => resolve(undefined), { once: true }))
      const selected = await Promise.race([read(signal), cancelled])
      if (!selected || !valid()) return interrupted()
      if (selected.status !== 'text') return selected.status
      const value = selected.value
      if (!value || value.includes('\0') || Buffer.byteLength(value) > 65536) return 'unavailable'
      // Dispatch immediately after the final check. Electron confirms the write
      // asynchronously. Never read the host clipboard or undo a later user copy.
      if (SelectionCopy.writing) return 'busy'
      try {
        const write = clipboard.writeText(value)
        SelectionCopy.writing = true
        const confirmed = write.then(() => true).finally(() => { SelectionCopy.writing = false })
        return await Promise.race([confirmed, cancelled]) ? 'copied' : 'write-failed'
      } catch { return 'write-failed' }
    } catch {
      return signal.aborted ? interrupted() : 'unavailable'
    } finally {
      clearTimeout(timer)
      host.off('blur', abort)
      host.off('hide', abort)
      host.off('minimize', abort)
      host.off('closed', abort)
      this.request = undefined
    }
  }
}
