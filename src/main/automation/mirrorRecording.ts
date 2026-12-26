// SPDX-License-Identifier: MIT
import { Recording, orientationOf } from '../../common/automation/recording'
import { maxSteps } from '../../common/automation/workflow'
import type { Point, WorkflowKey } from '../../common/automation/workflow'
import type { NativeMirrorInput, ScreencastInputAction } from '../../common/types'

type Size = { width: number; height: number }
type Key = WorkflowKey | 'home' | 'back'
const nativeKeys: Record<number, Key> = {
  3: 'home',
  4: 'back',
  66: 'enter',
  67: 'backspace',
  61: 'tab',
  19: 'up',
  20: 'down',
  21: 'left',
  22: 'right',
}
const harmonyKeys: Record<number, Key> = {
  1: 'home',
  2: 'back',
  2054: 'enter',
  2055: 'backspace',
  2049: 'tab',
  2012: 'up',
  2013: 'down',
  2014: 'left',
  2015: 'right',
}

class Capture {
  readonly recording = new Recording()
  private gesture?: { from: Point; time: number; size: Size }
  private skipped = 0
  pending = 0
  drained?: () => void
  stopped = false
  constructor(readonly device: string, readonly capacity: number) {}

  status() {
    const { count } = this.recording.status
    return {
      device: this.device,
      count,
      skipped: this.skipped,
      stopped: this.stopped,
      pending: this.pending,
    }
  }
  interrupt() {
    if (this.stopped) return
    if (this.gesture) this.skipped++
    this.skipped += this.pending
    this.stopped = true
    this.drained?.()
  }
  drop() {
    this.gesture = undefined
    this.skipped++
  }
  private key(value: Key | undefined, now: number) {
    if (!value) return this.drop()
    this.recording.add(
      value === 'home' || value === 'back' ? { action: value } : { action: 'key', key: value },
      { start: now },
    )
  }
  private touch(action: 'down' | 'move' | 'up' | 'cancel', x: number, y: number, now: number, size?: Size) {
    if (action === 'cancel') {
      this.gesture = undefined
      return
    }
    if (action === 'move') return
    if (action === 'down') {
      if (!size || ![size.width, size.height].every((n) => Number.isInteger(n) && n > 0 && n <= 16384))
        return this.drop()
      this.gesture = {
        from: { x, y, orientation: orientationOf(size.width, size.height) },
        size,
        time: now,
      }
      return
    }
    const first = this.gesture
    this.gesture = undefined
    if (!first) return
    if (size && (size.width !== first.size.width || size.height !== first.size.height)) return this.drop()
    const { from, time } = first
    const durationMs = Math.min(10000, Math.max(1, now - time))
    if (durationMs < 500 && Math.hypot(x - from.x, y - from.y) < 0.012) {
      this.recording.add({ action: 'tap', ...from }, { start: time, end: now })
    } else {
      // A stationary, sustained press is a zero-distance swipe.
      this.recording.add({ action: 'swipe', ...from, toX: x, toY: y, durationMs }, { start: time, end: now })
    }
  }
  native(input: NativeMirrorInput, now: number) {
    switch (input.type) {
      case 'touch':
        return this.touch(input.action, input.x, input.y, now, input.display)
      case 'key':
        return this.key(nativeKeys[input.keyCode], now)
      case 'text':
        if (input.text) this.recording.add('type', { mergeTyping: true, start: now })
        return
      case 'scroll': {
        if (!input.display || (!input.dx && !input.dy)) return this.drop()
        const { width, height } = input.display
        this.recording.add(
          {
            action: 'scroll',
            x: input.x,
            y: input.y,
            dx: input.dx,
            dy: input.dy,
            orientation: orientationOf(width, height),
          },
          { start: now },
        )
      }
    }
  }
  harmonyInput(action: ScreencastInputAction | number, now: number) {
    if (typeof action === 'number') return this.key(harmonyKeys[action], now)
    if (action.type === 'text') {
      if (action.text) this.recording.add('type', { mergeTyping: true, start: now })
    } else if (action.keys.length === 1) this.key(harmonyKeys[action.keys[0]], now)
    else this.drop()
  }
  harmonyTouch(
    channel: 'touchDown' | 'touchMove' | 'touchUp',
    x: number,
    y: number,
    now: number,
    metadata?: Size | 'cancel',
  ) {
    if (metadata === 'cancel') {
      this.gesture = undefined
      return
    }
    if (channel === 'touchMove') return
    const size = metadata ?? this.gesture?.size
    if (!size || x >= size.width || y >= size.height) return this.drop()
    this.touch(
      channel === 'touchDown' ? 'down' : 'up',
      (x + 0.5) / size.width,
      (y + 0.5) / size.height,
      now,
      size,
    )
  }
}

// Called exclusively by validated GUI input handlers. Backend input used by
// the automation service never passes through this recorder.
export class MirrorRecording {
  private active?: Capture
  private timer?: ReturnType<typeof setTimeout>
  start(device: string, capacity = maxSteps) {
    if (this.active) throw Error('Recording busy')
    this.active = new Capture(device, capacity)
    this.timer = setTimeout(() => this.interrupt(device), 600000)
    this.timer.unref()
  }
  get status() {
    return this.active?.status()
  }
  interrupt(device: string) {
    if (this.active?.device !== device) return
    clearTimeout(this.timer)
    this.active.interrupt()
  }
  async finishConfirmed() {
    const active = this.active
    if (!active || !active.pending || active.stopped) return this.finish()
    // Stop accepting new events right away, but allow the last tap or input
    // already in flight to receive its device acknowledgement.
    if (active.drained) return
    await new Promise<void>((resolve) => {
      const timeout = setTimeout(resolve, 2000)
      active.drained = () => {
        clearTimeout(timeout)
        resolve()
      }
    })
    if (this.active === active) return this.finish()
  }
  finish() {
    const active = this.active
    if (!active) return
    this.interrupt(active.device)
    this.active = undefined
    return { ...active.status(), script: active.recording.snapshot() }
  }
  observe<T>(device: string, operation: () => Promise<T>, record: (target: Capture, time: number) => void) {
    const active = this.active
    if (!active || active.device !== device || active.stopped || active.drained) return operation()
    const time = Date.now()
    active.pending++
    return this.complete(active, operation, (target) => record(target, time))
  }
  private async complete<T>(active: Capture, operation: () => Promise<T>, record: (target: Capture) => void) {
    try {
      const result = await operation()
      if (!active.stopped) {
        try {
          record(active)
        } catch {
          active.drop()
        }
      }
      return result
    } catch (error) {
      if (!active.stopped) active.drop()
      throw error
    } finally {
      active.pending--
      if (!active.pending) active.drained?.()
      if (active === this.active && active.recording.status.count >= active.capacity)
        this.interrupt(active.device)
    }
  }
}
export const mirrorRecording = new MirrorRecording()
