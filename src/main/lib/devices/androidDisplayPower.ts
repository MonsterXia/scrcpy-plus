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
  private lostOff = false
  private lostOn = false

  constructor(private write: (action: Mode) => Promise<unknown>) {}

  get busy() { return !!this.pending }
  line(line: string) {
    const pending = this.pending
    if (!pending) return
    const expected = '[server] INFO: Device display turned ' + pending.action
    if (line === expected || line === expected + '\r') pending.receipt()
  }

  request(action: Mode, cleanup = false): Promise<Result> {
    if (this.pending || (action === 'off' ? this.needsRestore || this.lostOff : !this.needsRestore))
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
        // Replies carry no request id. Don't trust a late line for another
        // command in the same direction, even on a best-effort restore.
        if (action === 'off') this.lostOff = true
        else this.lostOn = true
        resolve('unconfirmed')
      } else if (action === 'off') resolve('off-accepted')
      else {
        this.needsRestore = false
        resolve(this.lostOff ? 'unsupported' : 'on-accepted')
      }
    }
    const timer = setTimeout(() => finish(false), cleanup ? 800 : 1500)
    this.pending = {
      action, result: promise, cancel: () => finish(false),
      receipt: () => {
        if (action === 'on' && this.lostOn) return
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
