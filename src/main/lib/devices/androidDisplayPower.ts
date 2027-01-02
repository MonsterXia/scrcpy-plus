import type { AndroidDisplayPowerState } from 'common/types'

type Mode = 'off' | 'on'
type Result = AndroidDisplayPowerState | 'unavailable'

// One instance per scrcpy control socket and its own newline-split output.
// 3.3.3 Controller.setDisplayPower logs this line only after Device accepts
// the request. A completed socket write alone says nothing about support.
export class AndroidDisplayPower {
  private pending?: {
    action: Mode
    receipt(): void
    cancel(): void
    result: Promise<Result>
  }
  private needsRestore = false
  private missingRestores = 0

  constructor(private write: (action: Mode) => Promise<unknown>) {}

  get busy() { return !!this.pending }
  line(line: string) {
    if (line.endsWith('\r')) line = line.slice(0, -1)
    // No request ids. Account for every earlier unanswered restore before
    // trusting a reply for a retry, including replies between requests.
    if (this.missingRestores && line === '[server] INFO: Device display turned on') {
      this.missingRestores--
      return
    }
    const pending = this.pending
    if (!pending) return
    const expected = '[server] INFO: Device display turned ' + pending.action
    if (line === expected) pending.receipt()
  }

  request(action: Mode, cleanup = false): Promise<Result> {
    if (this.pending || (action === 'off' ? this.needsRestore : !this.needsRestore))
      return Promise.resolve('unavailable')
    // The server may receive the bytes even if the write later fails.
    this.needsRestore = true
    const { promise, resolve } = Promise.withResolvers<Result>()
    let written = false, accepted = false
    const finish = (ok: boolean) => {
      if (this.pending?.result !== promise) return
      clearTimeout(timer)
      this.pending = undefined
      if (!ok) {
        if (action === 'on' && !accepted) this.missingRestores++
        resolve('unconfirmed')
      } else if (action === 'off') resolve('off-accepted')
      else {
        // The 3.3.3 controller processes these commands and logs their
        // results synchronously in order. An accepted restore also rules
        // out a later off receipt from the preceding attempt.
        this.needsRestore = false
        resolve('on-accepted')
      }
    }
    const timer = setTimeout(() => finish(false), cleanup ? 800 : 1500)
    this.pending = {
      action, result: promise, cancel: () => finish(false),
      receipt: () => {
        accepted = true
        if (written) finish(true)
      },
    }
    try {
      void this.write(action).then(() => {
        written = true
        if (accepted) finish(true)
      }, () => finish(false))
    } catch { finish(false) }
    return promise
  }

  restore() {
    if (!this.needsRestore) return
    if (this.pending?.action === 'on') return this.pending.result
    // Tango's writer orders the restore after any in-flight off command.
    this.pending?.cancel()
    return this.request('on', true)
  }
}
