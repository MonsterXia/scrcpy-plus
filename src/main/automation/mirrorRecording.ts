// SPDX-License-Identifier: MIT
import { Recording, orientationOf } from '../../common/automation/recording'
import { maxSteps } from '../../common/automation/workflow'
import type { Point, WorkflowKey } from '../../common/automation/workflow'
import type { NativeMirrorInput, ScreencastInputAction } from '../../common/types'
import type { RecordingLayouts, RecordingLayout } from './recordingLayout'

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
  private gesture?: {
    from: Point
    last: { x: number; y: number }
    time: number
    size: Size
    layout?: RecordingLayout
    page?: RecordingLayout['page']
    target?: ReturnType<RecordingLayout['target']>
  }
  private skipped = 0
  inputRevision = 0
  invalidationRevision = 0
  pending = 0
  drained?: () => void
  stopped = false
  constructor(readonly device: string, readonly capacity: number, readonly layouts?: RecordingLayouts) {}

  refresh() {
    if (!this.stopped && !this.drained && !this.pending && !this.gesture) void this.layouts?.refresh()
  }
  excludeInput(text: string) {
    if (!text) return
    this.recording.excludeInput(text)
    // A subsequent page can contain even a shortened or reformatted echo.
    this.layouts?.stopAssertions()
  }
  invalidate() {
    this.inputRevision++
    this.layouts?.take()
    this.retireGestureLayout()
  }
  private retireGestureLayout() {
    this.invalidationRevision++
    if (this.gesture) {
      this.gesture.layout = undefined
      this.gesture.page = undefined
    }
  }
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
    this.invalidate()
    if (this.gesture) this.skipped++
    this.skipped += this.pending
    this.stopped = true
    this.drained?.()
  }
  drop() {
    this.retireGestureLayout()
    this.gesture = undefined
    this.skipped++
  }
  private key(value: Key | undefined, now: number, layout?: RecordingLayout) {
    if (!value) return this.drop()
    this.recording.add(
      value === 'home' || value === 'back' ? { action: value } : { action: 'key', key: value },
      { start: now },
    )
    if (layout?.page)
      this.layouts?.afterAction(this.recording.status.count - 1, layout.page, value === 'home' || value === 'back')
  }
  private touch(
    action: 'down' | 'move' | 'up' | 'cancel',
    x: number,
    y: number,
    now: number,
    size?: Size,
    layout?: RecordingLayout,
  ) {
    if (action === 'cancel') {
      this.gesture = undefined
      return
    }
    if (action === 'move') {
      const gesture = this.gesture
      if (gesture) gesture.last = { x, y }
      if (size && gesture?.page && !gesture.page.matches(size)) gesture.page = undefined
      if (gesture?.layout && gesture.layout.target(x, y, size) !== gesture.target) gesture.layout = undefined
      return
    }
    if (action === 'down') {
      if (!size || ![size.width, size.height].every((n) => Number.isInteger(n) && n > 0 && n <= 16384))
        return this.drop()
      this.gesture = {
        from: { x, y, orientation: orientationOf(size.width, size.height) },
        last: { x, y },
        size,
        time: now,
        layout,
        page: layout?.page?.matches(size) ? layout.page : undefined,
        target: layout?.target(x, y, size),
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
      const target = first.layout?.target(x, y, size) === first.target ? first.target : undefined
      this.recording.add({ action: 'tap', ...from }, { start: time, end: now, target })
    } else {
      // A stationary, sustained press is a zero-distance swipe.
      this.recording.add({ action: 'swipe', ...from, toX: x, toY: y, durationMs }, { start: time, end: now })
    }
    if (size && first.page?.matches(size)) this.layouts?.afterAction(this.recording.status.count - 1, first.page)
  }
  native(input: NativeMirrorInput, now: number, layout?: RecordingLayout, releaseLast = false) {
    if (input.type !== 'touch') this.retireGestureLayout()
    switch (input.type) {
      case 'touch': {
        // Android releases the last confirmed point. The pointer-up event
        // can include a final move that never entered the device queue.
        const point = releaseLast && input.action === 'up' && this.gesture ? this.gesture.last : input
        return this.touch(input.action, point.x, point.y, now, input.display, layout)
      }
      case 'key':
        return this.key(nativeKeys[input.keyCode], now,
          input.display && !layout?.page?.matches(input.display) ? undefined : layout)
      case 'text':
        this.excludeInput(input.text)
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
        if (layout?.page?.matches(input.display))
          this.layouts?.afterAction(this.recording.status.count - 1, layout.page, false)
      }
    }
  }
  harmonyInput(action: ScreencastInputAction | number, now: number, layout?: RecordingLayout) {
    this.retireGestureLayout()
    if (typeof action === 'number') return this.key(harmonyKeys[action], now, layout)
    if (action.type === 'text') {
      this.excludeInput(action.text)
      if (action.text) this.recording.add('type', { mergeTyping: true, start: now })
    } else if (action.keys.length === 1) this.key(harmonyKeys[action.keys[0]], now, layout)
    else this.drop()
  }
  harmonyTouch(
    channel: 'touchDown' | 'touchMove' | 'touchUp',
    x: number,
    y: number,
    now: number,
    metadata?: Size | 'cancel',
    layout?: RecordingLayout,
  ) {
    if (metadata === 'cancel') {
      this.gesture = undefined
      return
    }
    const size = metadata ?? this.gesture?.size
    if (channel === 'touchMove') {
      if (size) this.touch('move', (x + 0.5) / size.width, (y + 0.5) / size.height, now, size)
      return
    }
    if (!size || x >= size.width || y >= size.height) return this.drop()
    this.touch(
      channel === 'touchDown' ? 'down' : 'up',
      (x + 0.5) / size.width,
      (y + 0.5) / size.height,
      now,
      size,
      layout,
    )
  }
}

// Called exclusively by validated GUI input handlers. Backend input used by
// the automation service never passes through this recorder.
export class MirrorRecording {
  private active?: Capture
  private timer?: ReturnType<typeof setTimeout>
  start(device: string, capacity = maxSteps, layouts?: RecordingLayouts) {
    if (this.active) throw Error('Recording busy')
    this.active = new Capture(device, capacity, layouts)
    this.active.refresh()
    this.timer = setTimeout(() => this.interrupt(device), 600000)
    this.timer.unref()
  }
  get status() {
    return this.active?.status()
  }
  refresh() {
    this.active?.refresh()
  }
  invalidate(device: string, submittedText?: string) {
    const active = this.active
    if (active?.device !== device) return
    active.invalidate()
    // Other clients can share a GUI mirror. Exclude their echoed text without
    // recording their actions as steps.
    if (submittedText) active.excludeInput(submittedText)
  }
  interrupt(device: string) {
    if (this.active?.device !== device) return
    clearTimeout(this.timer)
    this.active.interrupt()
  }
  async finishConfirmed() {
    const active = this.active
    if (!active || active.stopped) return this.finish()
    // Stop accepting new events right away, but allow the last tap or input
    // already in flight to receive its device acknowledgement.
    if (active.drained) return
    if (active.pending) await new Promise<void>((resolve) => {
      const timeout = setTimeout(resolve, 2000)
      active.drained = () => {
        clearTimeout(timeout)
        resolve()
      }
    })
    if (this.active === active && !active.stopped && !active.pending && active.layouts?.checking) {
      active.drained = () => {}
      await active.layouts.settle()
    }
    if (this.active === active) return this.finish()
  }
  finish() {
    const active = this.active
    if (!active) return
    this.interrupt(active.device)
    this.active = undefined
    return {
      ...active.status(),
      script: active.recording.snapshot(),
      suggestions: active.recording.suggestions,
      assertions: active.layouts?.assertions.filter(item => !active.recording.echoesInput(item.text)),
      pageMap: active.layouts?.releasePageMap(),
    }
  }
  observe<T>(
    device: string,
    operation: () => Promise<T>,
    record: (target: Capture, time: number, layout?: RecordingLayout) => void,
    submittedText?: string,
  ) {
    const active = this.active
    if (!active || active.device !== device || active.stopped) return operation()
    if (active.drained) {
      this.invalidate(device, submittedText)
      return operation()
    }
    const time = Date.now()
    const revision = ++active.inputRevision
    const invalidation = active.invalidationRevision
    const layout = active.layouts?.take()
    // A transport failure can leave the typed value visible in a suggestion
    // even though there was no acknowledgement to record a type step.
    if (submittedText) active.excludeInput(submittedText)
    active.pending++
    return this.complete(active, operation, (target) => {
      // A queued pointer-up belongs to this gesture. An external action,
      // however, invalidates even a down whose acknowledgement is pending.
      record(target, time, invalidation === active.invalidationRevision ? layout : undefined)
      // A later event may have changed the screen before this acknowledgement.
      if (revision !== active.inputRevision) active.layouts?.cancelComparison()
    })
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
