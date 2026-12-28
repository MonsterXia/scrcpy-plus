// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import type { WebContents } from 'electron'
import type { ReportAction, ReportHistory } from 'common/problemReport'
import type { NativeMirrorInput, ScreencastInputAction } from 'common/types'

type Point = { x: number; y: number }
interface Session extends ReportHistory {
  started: number
  current: () => boolean
  gesture?: { from: Point; last: Point; pending: number; started: number; moved: boolean }
}

const sessions = new WeakMap<WebContents, Session>()
const rewinds = new WeakMap<WebContents, { token: string; current: () => boolean; controller: AbortController }>()

function active(sender: WebContents) {
  const session = sessions.get(sender)
  if (!session || session.current()) return session
  stopRecording(sender)
}

function stopRecording(sender: WebContents) {
  if (!sessions.delete(sender)) return
  if (!sender.isDestroyed()) sender.send('reportRecordingStopped')
}

// Frames remain in the mirror. Each opt-in authorizes only that connection
// and document, even if the same WebContents is re-enabled immediately.
function setRewind(sender: WebContents, current?: () => boolean) {
  const previous = rewinds.get(sender)
  if (previous) {
    rewinds.delete(sender)
    previous.controller.abort()
    if (!sender.isDestroyed()) sender.send('reportRewindStopped', previous.token)
  }
  if (!current?.()) return
  const token = randomUUID()
  rewinds.set(sender, { token, current, controller: new AbortController() })
  return token
}

function rewindFor(sender: WebContents, token: string) {
  const rewind = rewinds.get(sender)
  if (!rewind || token !== rewind.token) return
  const { signal } = rewind.controller
  const valid = () => {
    if (!signal.aborted && !rewind.current()) setRewind(sender)
    return !signal.aborted
  }
  return { valid, signal }
}

// A retiring mirror invalidates both independent toolbar controls.
function stop(sender: WebContents) {
  setRewind(sender)
  stopRecording(sender)
}

function start(sender: WebContents, current: () => boolean) {
  if (!current()) return false
  if (!active(sender)) sessions.set(sender, { current, token: randomUUID(), started: Date.now(), steps: [] })
  return true
}

function snapshot(sender: WebContents): ReportHistory | undefined {
  const session = active(sender)
  return session && { token: session.token, steps: session.steps.slice(), truncated: session.truncated }
}

function valid(sender: WebContents, token?: string) {
  return token === undefined || active(sender)?.token === token
}

// Project to a small vocabulary before dispatch. Do not retain raw text,
// key codes, arbitrary payload fields, clipboard data or workflow bindings.
function entry(sender: WebContents, kind: ReportAction['kind'], geometry?: number[]) {
  const session = active(sender)
  if (!session) return
  return () => {
    if (session !== active(sender)) return
    const ms = Math.max(0, Date.now() - session.started)
    const previous = session.steps.at(-1)
    // Coalesce only within the same class. A key batch cannot become text.
    if ((kind === 'input' || kind === 'keys') && previous?.kind === kind && ms - previous.ms < 1500) return
    session.steps.push(geometry ? { ms, kind, geometry } : { ms, kind })
    if (session.steps.length > 50) {
      session.steps.shift()
      session.truncated = true
    }
  }
}

function touch(sender: WebContents, phase: 'down' | 'move' | 'up' | 'cancel', x: number, y: number, releaseLast = false) {
  const session = active(sender)
  if (!session) return
  const point = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 10
  const position = { x: point(x), y: point(y) }
  // Capture the gesture on submission. A rejected, dropped or still pending
  // move must prevent even a successful cleanup release from confirming it.
  const time = Date.now()
  if (phase === 'down') session.gesture = { from: position, last: position, pending: 0, started: time, moved: false }
  const gesture = session.gesture
  if (phase === 'up' || phase === 'cancel') session.gesture = undefined
  if (gesture && (phase === 'down' || phase === 'move')) gesture.pending++
  return () => {
    if (!gesture || session !== active(sender) || phase === 'cancel') return
    if (phase !== 'up') {
      gesture.pending--
      if (phase === 'move') gesture.moved = true
      if (releaseLast) gesture.last = position
      return
    }
    const { from, pending } = gesture
    // Android releases the last injected position, regardless of the UI's up coordinates.
    const to = releaseLast ? gesture.last : position
    if (pending || ![from.x, from.y, to.x, to.y].every(Number.isFinite)) return
    // A hold or a path back to the start is not a confirmed single tap.
    if (from.x === to.x && from.y === to.y) {
      entry(sender, gesture.moved || time - gesture.started >= 500 ? 'gesture' : 'tap', [from.x, from.y])?.()
    } else entry(sender, 'swipe', [from.x, from.y, to.x, to.y])?.()
  }
}

function native(sender: WebContents, input: NativeMirrorInput, releaseLast = false) {
  if (input.type === 'touch') return touch(sender, input.action, input.x, input.y, releaseLast)
  if (input.type === 'scroll') return entry(sender, 'scroll', [input.dx, input.dy])
  if (input.type === 'text') return input.text ? entry(sender, 'input') : undefined
  const keys: Record<number, ReportAction['kind']> = { 3: 'home', 4: 'back', 24: 'volumeUp', 25: 'volumeDown', 26: 'power' }
  return entry(sender, keys[input.keyCode] ?? 'keys')
}

function harmonyKey(sender: WebContents, code: number) {
  const keys: Record<number, ReportAction['kind']> = { 1: 'home', 2: 'back', 16: 'volumeUp', 17: 'volumeDown', 18: 'power' }
  return entry(sender, keys[code] ?? 'keys')
}

function harmonyInput(sender: WebContents, input: ScreencastInputAction) {
  if (input.type === 'text' && !input.text) return
  return entry(sender, input.type === 'text' ? 'input' : 'keys')
}

export const reportActions = {
  start, stop, stopRecording, setRewind, rewindFor, valid, snapshot, native, touch, harmonyInput, harmonyKey,
}
