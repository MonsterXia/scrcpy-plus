// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import type { MirrorDisplay } from 'common/types'
import { bindingProblem, mappedDisplay, mappingCode, type KeyMappingReply, type KeyMappingRequest,
  type MappingFailure, type TouchBinding } from 'common/mappedKeys'
import { mirrorOwner } from 'share/main/lib/window'
import { mergedDeviceKey, pinMergedTile } from './mergedMirrors'

export interface MappedApp { name: string; id: string }
export interface MappedTarget {
  // Live adapters verify foreground inside their own queue and must send up
  // immediately to the original contact. Buffered gestures commit on release.
  liveTouch?: boolean
  busy?(): boolean
  current(): boolean
  foreground(signal: AbortSignal): Promise<MappedApp>
  down(point: { x: number; y: number }, signal: AbortSignal, check: () => void, lifted?: AbortSignal): Promise<void>
  release(cancel: boolean, check: () => void, elapsedMs: number): Promise<void>
}

const mappings = new WeakMap<Electron.WebContents, Mapping>()
const holdLimit = 9000
const readLimit = 2500

function pin(event: Electron.IpcMainInvokeEvent) {
  const { sender, senderFrame } = event
  const owner = mirrorOwner(sender)
  if (!owner || !senderFrame || senderFrame !== sender.mainFrame) return
  const host = owner.mirrorHost ?? owner
  const merged = owner.mirrorHost !== owner.presentation
  const key = merged && mergedDeviceKey(sender)
  const pane = key && pinMergedTile(key, 'selection')
  if (merged && !pane) return
  return {
    sender, host,
    current: () => !sender.isDestroyed() && sender.mainFrame === senderFrame && sender.isFocused() &&
      mirrorOwner(sender) === owner && (owner.mirrorHost ?? owner) === host &&
      !host.isDestroyed() && host.isVisible() && host.isFocused() && !host.isMinimized() &&
      (pane ? pane() : owner.mirrorHost === owner.presentation),
  }
}
type Origin = NonNullable<ReturnType<typeof pin>>

interface Press {
  code: string
  lifted: AbortController
  started: number
  expiry: ReturnType<typeof setTimeout>
  poll?: ReturnType<typeof setTimeout>
  checking?: Promise<void>
  ready: Promise<void>
  releasing?: Promise<KeyMappingReply>
}

// The binding and contact belong to the original document and backend. A
// renderer can only name an enabled key, never a device for a pending release.
class Mapping {
  readonly id = randomUUID()
  private readonly controller = new AbortController()
  private app?: MappedApp
  private bindings: TouchBinding[] = []
  private reason?: MappingFailure
  contact?: Press

  constructor(private origin: Origin, private target: MappedTarget) {
    const { host, sender } = origin
    mappings.set(sender, this)
    host.once('blur', this.blur)
    host.once('hide', this.blur)
    host.once('minimize', this.blur)
    host.once('closed', this.blur)
    sender.once('blur', this.blur)
    sender.once('destroyed', this.blur)
    sender.once('did-start-navigation', this.blur)
    sender.once('render-process-gone', this.blur)
  }

  private blur = () => { void this.stop('stopped') }

  private check = () => {
    this.controller.signal.throwIfAborted()
    if (!this.origin.current() || !this.target.current()) throw Error('Mapping expired')
  }

  private async read(lifted?: AbortSignal) {
    this.check()
    const signals = [this.controller.signal, AbortSignal.timeout(readLimit)]
    if (lifted) signals.push(lifted)
    const signal = AbortSignal.any(signals)
    const app = await this.target.foreground(signal)
    signal.throwIfAborted()
    this.check()
    if (!app.name || !app.id || app.name.length > 255 || /[\s\0]/.test(app.name) ||
        (this.app && (app.name !== this.app.name || app.id !== this.app.id))) throw Error('Mapping app changed')
    return app
  }

  async start(request: Extract<KeyMappingRequest, { action: 'inspect' | 'enable' }>): Promise<KeyMappingReply> {
    try {
      const app = await this.read()
      if (request.action === 'inspect') {
        await this.stop('stopped')
        return { status: 'app', app: app.name }
      }
      if (app.name !== request.app) return this.stop('changed')
      this.bindings = request.bindings
      this.app = app
      return { status: 'enabled', id: this.id }
    } catch { return this.stop('unavailable') }
  }

  private watch(press: Press) {
    if (this.contact !== press || press.releasing || this.reason) return
    press.poll = setTimeout(() => {
      const lifted = this.target.liveTouch ? press.lifted.signal : undefined
      press.checking = this.read(lifted).then(() => this.watch(press), () => {
        if (this.contact === press && !lifted?.aborted) void this.stop('changed')
      })
    }, 400)
  }

  async down(code: string): Promise<KeyMappingReply> {
    if (this.reason || !this.app) return { status: 'stopped' }
    if (this.contact || this.target.busy?.()) return { status: 'busy' }
    const point = this.bindings.find(binding => binding.code === code)
    if (!point) return this.stop('invalid')
    // iOS also uses this signal's identity to pair a buffered down and up.
    const signal = AbortSignal.any([this.controller.signal])
    const lifted = new AbortController()
    const press: Press = {
      code, lifted, started: performance.now(), expiry: setTimeout(() => { void this.stop('timeout') }, holdLimit),
      ready: (this.target.liveTouch ? Promise.resolve() : this.read()).then(() => {
        this.check()
        return this.target.down(point, signal, this.check, lifted.signal)
      }),
    }
    this.contact = press
    try {
      await press.ready
      this.check()
      this.watch(press)
      return { status: 'pressed' }
    } catch {
      return this.stop('changed')
    }
  }

  up(code: string): Promise<KeyMappingReply> {
    const press = this.contact
    if (!press || press.code !== code) return Promise.resolve({ status: 'invalid' })
    return press.releasing ??= this.finish(press)
  }

  private async finish(press: Press): Promise<KeyMappingReply> {
    const elapsedMs = Math.max(1, Math.round(performance.now() - press.started))
    // Cancel live status reads ahead of up on the control queue. Keep the
    // deadline on the original down even if the user releases a queued key.
    press.lifted.abort()
    if (elapsedMs > holdLimit) this.invalidate('timeout')
    clearTimeout(press.poll)
    try {
      await press.ready
      clearTimeout(press.expiry)
      // A switch observed while the key was held cannot be undone by
      // returning to the same app just before the release check.
      if (!this.target.liveTouch) {
        await press.checking
        if (!this.reason) await this.read()
      } else this.check()
    } catch {
      clearTimeout(press.expiry)
      this.invalidate('changed')
    }
    try {
      // An unconfirmed down may still have reached the device. Each adapter
      // knows whether it owns the original contact and how to drop it safely.
      // A retired transport can return its down receipt after a new session
      // has claimed the same device key. Never enqueue up on its replacement.
      if (mappings.get(this.origin.sender) === this)
        await this.target.release(!!this.reason, this.check, Math.min(holdLimit, elapsedMs))
    } catch {
      this.invalidate('unavailable')
    } finally {
      this.contact = undefined
      if (this.reason && mappings.get(this.origin.sender) === this) mappings.delete(this.origin.sender)
    }
    return { status: this.reason ?? 'released' }
  }

  private invalidate(reason: MappingFailure) {
    if (this.reason) return
    this.reason = reason
    this.controller.abort()
    const { host, sender } = this.origin
    host.off('blur', this.blur)
    host.off('hide', this.blur)
    host.off('minimize', this.blur)
    host.off('closed', this.blur)
    sender.off('blur', this.blur)
    sender.off('destroyed', this.blur)
    sender.off('did-start-navigation', this.blur)
    sender.off('render-process-gone', this.blur)
    if (!this.contact && mappings.get(sender) === this) mappings.delete(sender)
    if (this.app && !sender.isDestroyed()) {
      // A retiring frame may no longer accept IPC. Cleanup still owns up.
      try { sender.send('mappedKeysStopped', this.id, reason) } catch { /* document already gone */ }
    }
  }

  async stop(reason: MappingFailure): Promise<KeyMappingReply> {
    this.invalidate(reason)
    if (this.contact) return this.up(this.contact.code)
    return { status: this.reason! }
  }
}

export function isMappedTouch(contents: Electron.WebContents) {
  return !!mappings.get(contents)?.contact
}

export function stopMappedKeys(contents: Electron.WebContents) {
  return mappings.get(contents)?.stop('changed')
}

// Only when the transport itself is being discarded. A blur, rotation or
// retained GUI still owes an up on the original connection.
export function retireMappedKeys(contents: Electron.WebContents) {
  const mapping = mappings.get(contents)
  if (!mapping) return
  mappings.delete(contents)
  void mapping.stop('changed')
}

// Stop new presses synchronously. The caller can then mark its session as
// closing, but must leave the original GUI queue and transport in place long
// enough to dispatch up. A lost transport must not prevent app shutdown.
export function drainMappedKeys(contents: Electron.WebContents) {
  const release = stopMappedKeys(contents)
  if (!release) return
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<void>(resolve => {
    timer = setTimeout(() => {
      console.warn('Mapped touch cleanup timed out')
      resolve()
    }, 2000)
  })
  return Promise.race([release, limit]).finally(() => clearTimeout(timer))
}

export async function handleMappedKeys(event: Electron.IpcMainInvokeEvent, value: unknown,
  resolve: (display: MirrorDisplay) => MappedTarget): Promise<KeyMappingReply> {
  const { sender, senderFrame } = event
  if (!senderFrame || sender.isDestroyed() || senderFrame !== sender.mainFrame || !value || typeof value !== 'object')
    return { status: 'unavailable' }
  const request = value as KeyMappingRequest
  const active = mappings.get(sender)
  try {
    if (request.action === 'enable' || request.action === 'inspect') {
      if (active) return { status: 'busy' }
      if (!mappedDisplay(request.display) || (request.action === 'enable' &&
          (typeof request.app !== 'string' || bindingProblem(request.bindings)))) return { status: 'invalid' }
      const origin = pin(event)
      if (!origin?.current()) return { status: 'unavailable' }
      return await new Mapping(origin, resolve(request.display)).start(request)
    }
    if (!active || active.id !== request.id) return { status: 'stopped' }
    if (request.action === 'stop') return active.stop('stopped')
    if (mappingCode(request.code)) {
      if (request.action === 'down') return active.down(request.code)
      if (request.action === 'up') return active.up(request.code)
    }
    return { status: 'invalid' }
  } catch { return { status: 'unavailable' } }
}
