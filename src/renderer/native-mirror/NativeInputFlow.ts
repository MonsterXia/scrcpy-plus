import type { NativeMirrorInput } from 'common/types'

type TouchInput = Extract<NativeMirrorInput, { type: 'touch' }>
interface SwipeStart {
  input: TouchInput
  startedAt: number
}
interface SwipeRelease { input: TouchInput; expiresAt: number; cancelled?: boolean }
interface DeferredSwipe extends SwipeStart { release?: SwipeRelease }

const MAX_SWIPE_WAIT_MS = 350
const MAX_DEFERRED_SWIPE_DURATION_MS = 450
const MIN_DEFERRED_SWIPE_DISTANCE = 0.04
const NAVIGATION_EDGE = 0.06
const canChainSwipe = (start: SwipeStart, end: TouchInput, now: number) => {
  const { x, y } = start.input
  return now - start.startedAt <= MAX_DEFERRED_SWIPE_DURATION_MS &&
    Math.min(x, y, 1 - x, 1 - y) > NAVIGATION_EDGE &&
    Math.hypot(end.x - x, end.y - y) >= MIN_DEFERRED_SWIPE_DISTANCE
}

// WDA gestures take longer than DOM wheel/pointer events. Keep at most one IPC
// in flight and coalesce observations before dispatch, never retry a write.
export class NativeInputFlow {
  private pending: NativeMirrorInput[] = []
  private running = false
  private gesture = false
  private ending = false
  private blocked = false
  private disposed = false
  private gestureStart?: SwipeStart
  private shortSwipeEnding = false
  private deferredSwipe?: DeferredSwipe
  private promotedRelease?: SwipeRelease
  private last = { x: 0, y: 0 }
  constructor(private invoke: (input: NativeMirrorInput) => Promise<void>, private failed: (error: unknown) => void) {}

  send(input: NativeMirrorInput): boolean {
    if (this.disposed || this.blocked) return false
    if (input.type === 'touch') {
      if (this.deferredSwipe || (input.action === 'down' && this.shortSwipeEnding && !this.promotedRelease)) return this.deferSwipe(input)
      if (input.action === 'down') {
        if (this.gesture || this.running || this.pending.length) return false
        this.gesture = true
        this.gestureStart = { input, startedAt: Date.now() }
      } else if (!this.gesture || this.ending) return false
      this.last = { x: input.x, y: input.y }
      if (input.action === 'up' || input.action === 'cancel') {
        this.ending = true
        this.shortSwipeEnding = input.action === 'up' && !!this.gestureStart && canChainSwipe(this.gestureStart, input, Date.now())
        this.gestureStart = undefined
      }
    } else if (this.gesture || this.deferredSwipe) return false
    const previous = this.pending.at(-1)
    if (input.type === 'scroll' && previous?.type === 'scroll') {
      // Never give wheel deltas from the old display the new frame's tag.
      this.pending[this.pending.length - 1] = previous.display?.geometryEpoch !== input.display?.geometryEpoch
        ? input
        : { ...input, dx: Math.max(-1, Math.min(1, previous.dx + input.dx)), dy: Math.max(-1, Math.min(1, previous.dy + input.dy)) }
    } else if (input.type === 'touch' && input.action === 'move' && previous?.type === 'touch' && previous.action === 'move') {
      this.pending[this.pending.length - 1] = input
    } else {
      if (this.pending.length >= 32 && !(input.type === 'touch' && this.ending)) return false
      this.pending.push(input)
    }
    void this.drain()
    return true
  }

  private deferSwipe(input: TouchInput): boolean {
    const swipe = this.deferredSwipe
    if (!swipe) {
      this.deferredSwipe = { input, startedAt: Date.now() }
      return true
    }
    if (swipe.release || input.action === 'down') return false
    if (input.action === 'cancel') this.clearDeferredSwipe()
    if (input.action === 'up') {
      const now = Date.now()
      // A delayed tap, long press or system-edge gesture could act on another view.
      if (!canChainSwipe(swipe, input, now)) {
        this.clearDeferredSwipe()
      } else {
        swipe.release = { input, expiresAt: now + MAX_SWIPE_WAIT_MS }
        this.promoteDeferredSwipe()
      }
    }
    return true
  }

  clearDeferredSwipe() {
    this.deferredSwipe = undefined
    if (this.promotedRelease) this.promotedRelease.cancelled = true
  }

  discardPastes() {
    this.pending = this.pending.filter(input => input.type !== 'text' || !input.paste)
  }

  private promoteDeferredSwipe() {
    const swipe = this.deferredSwipe
    if (!swipe?.release || this.running || this.gesture || this.pending.length) return
    this.deferredSwipe = undefined
    if (Date.now() > swipe.release.expiresAt) return
    this.promotedRelease = swipe.release
    this.send(swipe.input)
    this.send(swipe.release.input)
  }

  private async drain() {
    if (this.running || !this.pending.length) return
    this.running = true
    const input = this.pending.shift()!
    const release = input === this.promotedRelease?.input ? this.promotedRelease : undefined
    try {
      await this.invoke(release && (release.cancelled || Date.now() > release.expiresAt)
        ? { ...release.input, action: 'cancel' } : input)
      if (input.type === 'touch' && (input.action === 'up' || input.action === 'cancel')) {
        this.gesture = false; this.ending = false; this.shortSwipeEnding = false
        this.promotedRelease = undefined
      }
    } catch (error) {
      this.pending = []; this.blocked = true
      this.clearDeferredSwipe()
      if (this.gesture) {
        // Cancel releases the GUI reservation and discards buffered iOS points;
        // it does not commit or resend a failed gesture.
        await this.invoke({ type: 'touch', action: 'cancel', ...this.last }).catch(() => {})
        this.gesture = false; this.ending = false
      }
      this.gestureStart = undefined; this.shortSwipeEnding = false; this.promotedRelease = undefined
      if (!this.disposed) this.failed(error)
    } finally { this.running = false; this.promoteDeferredSwipe(); void this.drain() }
  }
  reset() {
    if (this.running || this.disposed) return
    this.clearDeferredSwipe()
    this.gestureStart = undefined; this.shortSwipeEnding = false; this.promotedRelease = undefined
    this.pending = []; this.gesture = false; this.ending = false; this.blocked = false
  }
  dispose() {
    this.disposed = true; this.pending = []
    this.clearDeferredSwipe()
    if (this.gesture) { this.pending.push({ type: 'touch', action: 'cancel', ...this.last }); void this.drain() }
  }
}
