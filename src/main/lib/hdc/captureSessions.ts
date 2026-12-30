import {
  ipcMain,
  IpcMainInvokeEvent,
  WebContents,
  WebFrameMain,
} from 'electron'
import { randomUUID } from 'node:crypto'
import type { ITarget, MirrorDisplay } from 'common/types'
import type { MappedTarget } from '../../window/mappedKeys'
import { DisplayChangedBeforeInput } from '../devices/media'
import { bindMappedForeground } from './mappedForeground'
import { bindHdcRoute } from './base'
import { captureTrace } from './captureTrace'
import type { ControlRecovery } from './controlRecovery'
import { keepCaptureAwake } from './captureKeepAwake'
import { CaptureRoutePending, CaptureScope, CaptureUiDriver, isControlRecoveryError } from './captureDriver'

interface Owner {
  contents: WebContents
  getTarget: () => ITarget | undefined
  resuming: () => string | undefined
  hasGui: () => boolean
  ready: boolean
  sessions: Set<Session>
  retiring: Map<Lease, Device>
}
interface CaptureEvidence {
  control?: boolean
  received?: boolean
  failed?: boolean
  video?: { jpegFallback: boolean }
}
interface Session {
  evidence?: CaptureEvidence
  id: string
  connectKey: string
  owner?: Owner
  frame?: WebFrameMain
  generation: number
  resuming: boolean
  restartPending?: boolean
  inputAbort: AbortController
  route: ReturnType<typeof bindHdcRoute>
}
interface Lease {
  restart?: 'attempted' | 'exited'
  session: Session
  driver: CaptureUiDriver
  scope: CaptureScope
  keepAwake: Promise<void>
  releaseControl: () => void
  retiring?: Owner['retiring']
  awaitingReconnect?: boolean
  sameControl?: () => boolean
  touch?: { x: number; y: number; releaseMapped?: () => Promise<void> }
}
interface Device {
  queueKey: string
  connectKey: string
  port: number
  tail: Promise<void>
  pending: number
  lease?: Lease
  prepared?: { driver: CaptureUiDriver; ready: boolean; retired?: boolean; releaseControl: () => void }
}

const registered = new Map<WebContents, Owner>()
const sessions = new Map<string, Session>()
const devices = new Map<string, Device>()

// Old queues retain their own drivers and unconfirmed cleanup. A daemon on a
// different port can serve the same device key without inheriting that queue.
let activePort = 8710
export function setCaptureServerPort(port: number) { activePort = port }
function queueKey(key: string) { return activePort + ':' + key }

// A layout read can open the same control channel as a mirror. Fence the
// shared bootstrap, not just the capture request, until continuity is known.
export function existingControlOnly(key: string) {
  const lease = devices.get(queueKey(key))?.lease
  if (lease && (lease.session.route.signal.aborted || lease.driver.lostJpegChannel)) return true
  for (const owner of registered.values()) {
    if (owner.resuming() === key) return true
    // A JPEG preview can report "running" before native startup settles.
    for (const session of owner.sessions) if (session.connectKey === key && session.resuming) return true
  }
  return false
}

function deviceFor(key: string) {
  const id = queueKey(key)
  let device = devices.get(id)
  if (!device) {
    device = { queueKey: id, connectKey: key, port: activePort, tail: Promise.resolve(), pending: 0 }
    devices.set(id, device)
  }
  return device
}

function enqueue<T>(device: Device, operation: () => Promise<T>) {
  device.pending++
  const task = device.tail.then(operation)
  device.tail = task.then(
    () => {},
    () => {},
  )
  void device.tail.then(() => {
    device.pending--
    if (!device.pending && !device.lease && !device.prepared && devices.get(device.queueKey) === device) {
      devices.delete(device.queueKey)
    }
  })
  return task
}

async function discardPrepared(device: Device, allowRetiredPending = false) {
  const prepared = device.prepared
  if (!prepared) return
  prepared.ready = false
  try {
    await prepared.driver.discardNativePreparation(() => bindHdcRoute(device.connectKey))
  } catch (error) {
    if (allowRetiredPending && prepared.retired) return
    throw error
  }
  prepared.releaseControl()
  if (device.prepared === prepared) device.prepared = undefined
}

export function prepareCapture(key: string, scale: number, valid: () => boolean,
  getDriver: (key: string) => Promise<CaptureUiDriver>, available = async () => true) {
  const device = deviceFor(key)
  return enqueue(device, async () => {
    if (!valid() || device.lease) return false
    if (device.prepared?.ready) return true
    await discardPrepared(device)
    // Do not initialize/recover the control daemon while another tool owns
    // the video socket. Foreground capture keeps its existing fallback path.
    if (!await available() || !valid()) return false
    const driver = await getDriver(key).catch(error => {
      if (valid()) throw error
    })
    if (!driver || !valid()) return false
    const prepared = { driver, ready: false, releaseControl: driver.holdControl() }
    device.prepared = prepared
    try {
      prepared.ready = await driver.prepareNativeCapture(scale, valid)
      if (!prepared.ready || !valid()) { await discardPrepared(device); return false }
      return true
    } catch (error) {
      await discardPrepared(device)
      throw error
    }
  })
}

export function cancelCapturePreparation(key: string) {
  const device = devices.get(queueKey(key))
  if (!device) return Promise.resolve()
  if (device.prepared) device.prepared.ready = false
  return enqueue(device, () => discardPrepared(device))
}

export async function shutdownCaptures() {
  for (const owner of registered.values()) invalidate(owner)
  const results = await Promise.allSettled([...devices.values()].filter(device => device.port === activePort).map(device => enqueue(device, async () => {
    try {
      if (device.lease) await stopLease(device, device.lease)
    } finally {
      await discardPrepared(device)
    }
  })))
  const failures = results.flatMap(result => result.status === 'rejected' ? [result.reason] : [])
  if (failures.length) throw new AggregateError(failures, 'HDC capture cleanup unconfirmed')
}

async function stopLease(device: Device, lease: Lease, replacement?: CaptureUiDriver, intent?: 'close' | 'resume') {
  if (device.lease !== lease) return
  lease.scope.dispose()
  // Cancellation invalidates ordinary queued input, but an already dispatched
  // touchDown may still be held. Cleanup belongs to the lease, not its document.
  // Retain unknown touch state on failure and block a replacement capture.
  if (lease.touch?.releaseMapped) await lease.touch.releaseMapped()
  else if (lease.touch) {
    await lease.driver.touchUp(lease.touch.x, lease.touch.y)
    lease.touch = undefined
  }
  // Do not release the device slot until the actual stop settles successfully.
  // On rejection the detached lease remains as unconfirmed device state.
  const bindCleanupRoute = () => {
    // Close the original stream immediately. Don't manufacture a new HDC
    // lifetime for a disconnected target just to inspect native resources.
    if (intent === 'resume') throw new CaptureRoutePending('Waiting for a native cleanup route')
    return bindHdcRoute(device.connectKey)
  }
  await lease.driver.stopCaptureScreen(bindCleanupRoute, replacement, intent === 'close' && !lease.session.route.signal.aborted)
  await lease.keepAwake
  lease.releaseControl()
  lease.retiring?.delete(lease)
  if (device.lease === lease) device.lease = undefined
  if (lease.awaitingReconnect) {
    lease.awaitingReconnect = false
    captureTrace('resume.cleanup-confirmed')
  }
}

function endSession(session: Session) {
  session.inputAbort.abort()
  session.owner?.sessions.delete(session)
  session.owner = undefined
  session.frame = undefined
  sessions.delete(session.id)
  const device = devices.get(queueKey(session.connectKey))
  const lease = device?.lease
  if (lease?.session === session) lease.scope.dispose()
  return { device, lease: lease?.session === session ? lease : undefined }
}

function reportUnconfirmedStop() {
  console.error('Capture cleanup failed; device stop is unconfirmed')
}

function retireSessions(owner: Owner, key?: string, closing = false) {
  for (const session of [...owner.sessions]) {
    if (key !== undefined && session.connectKey !== key) continue
    const { device, lease } = endSession(session)
    if (device && lease) {
      lease.retiring = owner.retiring
      owner.retiring.set(lease, device)
      void enqueue(device, async () => {
        // Removal also notifies the window in this same turn. Read its
        // decision only once this lease reaches the device queue.
        const resuming = !closing && session.route.signal.aborted &&
          !owner.contents.isDestroyed() && owner.resuming() === session.connectKey
        try {
          await stopLease(device, lease, undefined, resuming ? 'resume' : closing ? 'close' : undefined)
        } catch (error) {
          if (!resuming || !(error instanceof CaptureRoutePending)) throw error
          // Destruction can race the asynchronous stream close, before
          // the destroyed handler can see a deferred lease.
          if (owner.contents.isDestroyed()) return stopLease(device, lease)
          lease.awaitingReconnect = true
          captureTrace('resume.cleanup-pending')
        }
      }).catch(reportUnconfirmedStop)
    }
  }
}

function invalidate(owner: Owner, closing = false) {
  owner.ready = false
  retireSessions(owner, undefined, closing)
}

export function retireCaptureSessions(key?: string) {
  for (const owner of registered.values()) retireSessions(owner, key)
  for (const device of devices.values()) {
    const prepared = device.prepared
    if (!prepared || (key !== undefined && device.connectKey !== key)) continue
    prepared.ready = false
    prepared.retired = true
    void enqueue(device, async () => {
      if (device.prepared === prepared) await discardPrepared(device)
    }).catch(() => console.error('Retired native preparation cleanup is unconfirmed'))
  }
}

export async function closeCaptureWindow(contents: WebContents) {
  captureTrace('close.request')
  const owner = registered.get(contents)
  if (!owner) return
  const leases = new Map(owner.retiring)
  for (const session of owner.sessions) {
    const device = devices.get(queueKey(session.connectKey))
    if (device?.lease?.session === session) leases.set(device.lease, device)
  }
  // Detach without scheduling another queue operation. A lost stop reply can
  // be confirmed inside this close only while ownership is still provable.
  owner.ready = false
  for (const session of [...owner.sessions]) endSession(session)
  for (const [lease, device] of leases) {
    lease.retiring = owner.retiring
    owner.retiring.set(lease, device)
  }
  await Promise.all([...leases].map(([lease, device]) => enqueue(device, async () => {
    captureTrace('close.queue-enter')
    await stopLease(device, lease, undefined, 'close')
  })))
  captureTrace('close.confirmed')
}

// Register before loadPage, so even navigation before the first capture IPC is
// observed. In particular, the departing document cannot acquire a new owner
// between navigation start and commit.
export function registerCaptureWindow(contents: WebContents, getTarget: Owner['getTarget'],
  resuming: Owner['resuming'] = () => undefined, hasGui: Owner['hasGui'] = () => false) {
  const previous = registered.get(contents)
  if (previous) invalidate(previous)
  const owner: Owner = { contents, getTarget, resuming, hasGui, ready: false, sessions: new Set(), retiring: new Map() }
  registered.set(contents, owner)
  contents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) invalidate(owner)
  })
  contents.on('did-navigate', () => {
    if (registered.get(contents) === owner && !contents.isDestroyed()) owner.ready = true
  })
  contents.on('render-process-gone', () => invalidate(owner))
  contents.once('destroyed', () => {
    invalidate(owner)
    // A cancelled or expired reconnect will never reach replacement startup.
    // Retry through the normal close path and surface any unresolved stop.
    for (const [lease, device] of owner.retiring) {
      if (lease.awaitingReconnect) void enqueue(device, () => stopLease(device, lease)).catch(reportUnconfirmedStop)
    }
    if (registered.get(contents) === owner) registered.delete(contents)
  })
  return (closing = false) => invalidate(owner, closing)
}

function sender(event: IpcMainInvokeEvent) {
  const owner = registered.get(event.sender)
  if (
    !owner ||
    !owner.ready ||
    owner.contents !== event.sender ||
    event.sender.isDestroyed() ||
    !event.senderFrame ||
    event.senderFrame !== event.sender.mainFrame
  ) {
    throw new Error('Capture requires the active screencast document')
  }
  return owner
}

export function captureInputTarget(event: IpcMainInvokeEvent) {
  const target = sender(event).getTarget()
  if (!target) throw Error('No active capture target')
  return target
}

function current(session: Session, generation: number) {
  return (
    !session.route.signal.aborted &&
    !!session.owner?.ready &&
    registered.get(session.owner.contents) === session.owner &&
    session.generation === generation
  )
}

export function readCaptureEvidence(contents: WebContents, key: string, connectionGeneration?: number) {
  const owner = registered.get(contents)
  if (!owner?.ready || contents.isDestroyed()) return
  const session = [...owner.sessions].find(item => item.connectKey === key && item.frame === contents.mainFrame)
  if (!session || !current(session, session.generation)) return
  // Diagnosis also needs failed startup evidence. A visible frame, however,
  // must still belong to the live lease on the requested connection.
  if (connectionGeneration !== undefined) {
    const lease = devices.get(queueKey(key))?.lease
    if (session.route.generation !== connectionGeneration || lease?.session !== session || !lease.scope.active) return
  }
  return session.evidence
}

type InputPhase = 'down' | 'move' | 'up' | undefined
type InputGate = <T>(key: string, phase: InputPhase, operation: () => Promise<T>) => Promise<T>
let inputGate: InputGate = (_key, _phase, operation) => operation()
let takeover: ((key: string) => void) | undefined
export function setCaptureInputGate(gate: InputGate, manual?: (key: string) => void) {
  inputGate = gate
  takeover = manual
}
export function gateCaptureInput<T>(key: string, phase: InputPhase, operation: () => Promise<T>) { return inputGate(key, phase, operation) }

// Internal main-process API: bind a real registered document and current lease.
// No synthetic IpcMainInvokeEvent is created and no renderer ownership is bypassed.
export function withTrustedCaptureInput<T>(contents: WebContents, key: string,
  operation: (connectKey: string, signal: AbortSignal, lease: Lease) => Promise<T>) {
  const owner = registered.get(contents)
  if (!owner?.ready || contents.isDestroyed()) throw new Error('Automation requires a registered capture document')
  const session = [...owner.sessions].find(session => session.connectKey === key && session.frame === contents.mainFrame)
  if (!session) throw new Error('Automation requires an active capture session')
  return enqueueInput(session, async (key, signal, lease) => {
    if (lease.touch) throw new Error('A GUI gesture is active')
    return operation(key, signal, lease)
  })
}

export function withCaptureInput<T>(event: IpcMainInvokeEvent, id: string,
  operation: (connectKey: string, signal: AbortSignal, lease: Lease) => Promise<T>, releaseTouch = false, phase?: InputPhase) {
  const owner = sender(event)
  const session = sessions.get(id)
  if (!session || session.owner !== owner || session.frame !== event.senderFrame) {
    throw new Error('Input requires the active capture session')
  }
  // Announce manual control before waiting behind an automatic HDC operation.
  takeover?.(session.connectKey)
  return enqueueInput(session, (key, signal, lease) => {
    if (lease.touch?.releaseMapped) throw new Error('A mapped touch is active')
    return gateCaptureInput(key, phase, () => operation(key, signal, lease))
  }, releaseTouch)
}
function enqueueInput<T>(session: Session, operation: (connectKey: string, signal: AbortSignal, lease: Lease) => Promise<T>, releaseTouch = false) {
  const generation = session.generation
  const signal = AbortSignal.any([session.inputAbort.signal, session.route.signal])
  const device = deviceFor(session.connectKey)
  // Dropping a release under backpressure would leave the device finger held.
  if (device.pending >= 64 && !releaseTouch) throw new Error('Input queue is full')
  return enqueue(device, async () => {
    const lease = device.lease
    if (!current(session, generation) || lease?.session !== session || !lease.scope.active) {
      throw new Error('Input capture session is no longer active')
    }
    return operation(session.connectKey, signal, lease)
  })
}

export function withCaptureTouch(event: IpcMainInvokeEvent, key: string,
  type: 'touchDown' | 'touchMove' | 'touchUp', x: number, y: number, confirmed?: () => void) {
  const owner = sender(event)
  const session = [...owner.sessions].find(session => session.connectKey === key)
  if (!session) throw new Error('Touch requires an active capture session')
  return withCaptureInput(event, session.id, async (_key, signal, lease) => {
    if (type === 'touchUp' && !lease.touch) return
    await lease.driver[type](x, y, () => {
      signal.throwIfAborted()
      // A timeout after dispatch does not prove the device ignored a press or move.
      if (type === 'touchDown' || lease.touch) lease.touch = { x, y }
    })
    if (type === 'touchUp') lease.touch = undefined
    confirmed?.()
  }, type === 'touchUp', type === 'touchDown' ? 'down' : type === 'touchMove' ? 'move' : 'up')
}

export function hasMappedCaptureTouch(key: string) {
  return !!devices.get(queueKey(key))?.lease?.touch?.releaseMapped
}

export function bindMappedCapture(event: IpcMainInvokeEvent, display: MirrorDisplay, connected: () => boolean): MappedTarget {
  const owner = sender(event)
  const target = owner.getTarget()
  const { width, height, rotation, geometryEpoch: generation } = display
  if (target?.platform !== 'harmony' || target.state !== 'ready' || !target.connectionGeneration || rotation !== 0 ||
      ![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 16384)) throw new Error('Invalid capture display')
  const { key } = target
  const device = devices.get(queueKey(key))
  const lease = device?.lease
  const session = lease?.session
  const sameControl = lease?.sameControl
  const stream = lease?.driver.currentCaptureStream
  if (!device || !lease || !stream || !sameControl || !session || session.owner !== owner || session.frame !== event.senderFrame ||
      session.generation !== generation || session.route.generation !== target.connectionGeneration)
    throw new Error('Mapping requires an active capture')

  const route = session.route
  let appId: string | undefined
  let held: Lease['touch']
  const active = () => current(session, generation) && owner.getTarget() === target && owner.hasGui() &&
    !owner.contents.isDestroyed() && owner.contents.mainFrame === session.frame && connected() &&
    !owner.resuming() && !session.resuming && !!session.evidence?.received && !session.evidence.failed &&
    devices.get(queueKey(key)) === device && device.lease === lease && lease.scope.active && sameControl() &&
    !lease.driver.lostJpegChannel && lease.driver.currentCaptureStream === stream && lease.touch === held
  if (!active()) throw new Error('Mapping requires a live capture')
  function validate(signal: AbortSignal) {
    signal.throwIfAborted()
    route.assertCurrent()
    if (!active()) throw new Error('Capture changed during mapped input')
  }
  const inspect = bindMappedForeground(key, route, lease.driver, { width, height })
  const read = (signal: AbortSignal) => inspect(signal, () => validate(signal))
  async function verify(signal: AbortSignal) {
    if (!appId || (await read(signal)).id !== appId) throw new Error('Foreground application changed')
    validate(signal)
  }
  // UITest has no separate cancel primitive. Losing focus or the document
  // retires permission to press, but cleanup still owns the original socket.
  const releaseMapped = async () => {
    const touch = held
    if (!touch || lease.touch !== touch) return
    const releaseOriginal = async () => {
      const original = () => {
        if (device.lease !== lease || lease.touch !== touch || !sameControl())
          throw new Error('Original touch channel is unavailable')
      }
      original()
      await lease.driver.touchUp(touch.x, touch.y, original)
      held = lease.touch = undefined
    }
    // A server switch discards the old GUI slot. Cleanup is still on the
    // original HDC queue, but the same key's GUI gate now belongs to a peer.
    if (devices.get(queueKey(key)) !== device) return releaseOriginal()
    return gateCaptureInput(key, 'up', releaseOriginal)
  }
  return {
    liveTouch: true,
    current: active,
    foreground(cancel) {
      validate(cancel)
      return enqueueInput(session, async (_key, input) => {
        const signal = AbortSignal.any([cancel, input])
        const app = await read(signal)
        validate(signal)
        appId ??= app.id
        return app
      })
    },
    async down(point, cancel, check, lifted) {
      validate(cancel)
      if (held || !appId || ![point.x, point.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1))
        throw new Error('Invalid mapped touch')
      const x = Math.min(width - 1, Math.round(point.x * width))
      const y = Math.min(height - 1, Math.round(point.y * height))
      takeover?.(key)
      await enqueueInput(session, async (_key, input) => {
        const signal = AbortSignal.any([cancel, input])
        await gateCaptureInput(key, 'down', async () => {
          try {
            await verify(signal)
            await lease.driver.touchDown(x, y, () => {
              validate(signal)
              check()
              held = lease.touch = { x, y, releaseMapped }
            })
          } catch (error) {
            // The GUI gate can relinquish a reservation only before dispatch.
            if (!held) throw new DisplayChangedBeforeInput('Mapped input rejected before dispatch', { cause: error })
            throw error
          }
        })
        // A live contact can already be up by the time UITest acknowledges
        // down. Never hold up its release behind another process lookup.
        if (lifted?.aborted) return
        try { await verify(lifted ? AbortSignal.any([signal, lifted]) : signal) }
        catch (error) { if (!lifted?.aborted || signal.aborted) throw error }
      })
    },
    release() {
      const touch = held
      if (!touch) return Promise.resolve()
      return enqueue(device, async () => { if (held === touch) await releaseMapped() })
    },
  }
}

interface CaptureTarget {
  acquire(background: boolean, valid: () => boolean): Promise<CaptureUiDriver>
  restartRetired(previous: ControlRecovery, valid: () => boolean, exited: () => void): Promise<ControlRecovery>
}

async function acquireCapture(target: CaptureTarget, device: Device, session: Session, valid: () => boolean) {
  // We know the original capture is gone, but a failed relaunch must not
  // transfer the mirror to whichever process subsequently answers the port.
  if (session.restartPending || device.lease?.restart === 'exited') throw new Error('UITest replacement unconfirmed')
  const owner = session.owner
  const resuming = () => valid() && owner?.resuming() === session.connectKey
  const retryable = (error: unknown) => resuming() && typeof error === 'object' && error !== null &&
    'code' in error && error.code === 'UITEST_TRANSPORT'
  // Only repeat the read-only handshake, never a capture or input command.
  try { return await target.acquire(false, valid) }
  catch (error) {
    if (!retryable(error)) throw error
  }
  captureTrace('resume.control-retry')
  try { return await target.acquire(false, valid) }
  catch (error) {
    const lease = device.lease
    const previous = lease?.driver.retiredJpegOwner
    if (!retryable(error) || !owner || !lease || !previous || lease.restart) throw error
    const exclusive = () => resuming() && owner.hasGui() && !owner.contents.isDestroyed() &&
      owner.getTarget()?.key === session.connectKey && owner.contents.mainFrame === session.frame &&
      !device.prepared && device.lease === lease && (lease.restart === 'exited' || lease.driver.retiredJpegOwner === previous) &&
      lease.retiring === owner.retiring && lease.awaitingReconnect === true &&
      lease.session.route.signal.aborted && !lease.touch && !lease.scope.active
    if (!exclusive()) throw error
    lease.restart = 'attempted'
    const replacement = await target.restartRetired(previous, exclusive, () => {
      lease.driver.confirmRetiredJpegExit(previous)
      lease.restart = 'exited'
      // The old lease can be released before the new capture finishes.
      // Do not retry through an unverified channel if that handoff fails.
      session.restartPending = true
    })
    if (!exclusive()) throw error
    const driver = await target.acquire(false, exclusive)
    await driver.confirmRestartedControl(replacement)
    if (!exclusive()) throw error
    captureTrace('resume.control-restarted')
    return driver
  }
}

export function initCaptureIpc(bindUiDriver: (key: string) => CaptureTarget) {
  ipcMain.handle('createCaptureSession', (event, connectKey: string) => {
    const owner = sender(event)
    if (
      typeof connectKey !== 'string' ||
      !connectKey ||
      connectKey.length > 1024
    ) {
      throw new Error('Invalid capture target')
    }
    const target = owner.getTarget()
    if (target?.key !== connectKey) throw new Error('Invalid capture target for this document')
    const route = bindHdcRoute(connectKey, target.connectionGeneration)
    for (const previous of [...owner.sessions]) {
      if (previous.connectKey !== connectKey) continue
      const { device, lease } = endSession(previous)
      if (device && lease) {
        void enqueue(device, () => stopLease(device, lease)).catch(reportUnconfirmedStop)
      }
    }
    const session: Session = {
      id: randomUUID(),
      connectKey,
      route,
      owner,
      frame: event.senderFrame!,
      generation: 0,
      resuming: owner.resuming() === connectKey,
      inputAbort: new AbortController(),
    }
    sessions.set(session.id, session)
    owner.sessions.add(session)
    return session.id
  })

  ipcMain.handle(
    'startCaptureScreen',
    (event, id: string, scale: number, generation: number, preferVideo = true, videoFallback = false) => {
      const owner = sender(event)
      const session = sessions.get(id)
      if (
        !session ||
        session.owner !== owner ||
        session.frame !== event.senderFrame
      ) {
        throw new Error('Capture session is no longer active')
      }
      if (
        !Number.isFinite(scale) ||
        scale <= 0 ||
        scale > 1 ||
        typeof preferVideo !== 'boolean' || typeof videoFallback !== 'boolean' ||
        !Number.isSafeInteger(generation) ||
        generation <= session.generation
      ) {
        throw new Error('Invalid capture scale or generation')
      }
      session.route.signal.throwIfAborted()
      session.inputAbort.abort()
      session.inputAbort = new AbortController()
      session.generation = generation
      const evidence: CaptureEvidence = { video: { jpegFallback: !preferVideo && videoFallback } }
      session.evidence = evidence
      const device = deviceFor(session.connectKey)
      device.lease?.scope.dispose()
      const target = bindUiDriver(session.connectKey)
      return enqueue(device, async () => {
        const valid = () => current(session, generation)
        if (!valid()) return
        const driver = await acquireCapture(target, device, session, valid).catch(error => {
          evidence.control = false
          if (valid()) throw error
        })
        if (!driver || !valid()) return
        evidence.control = true
        const releaseControl = driver.holdControl()
        try {
          await startCapture(device, session, driver, scale, generation, preferVideo, valid)
          if (valid()) {
            session.resuming = false
            session.restartPending = false
          }
        } catch (error) {
          if (isControlRecoveryError(error)) evidence.control = false
          else evidence.failed = true
          throw error
        } finally {
          releaseControl()
        }
      })
    },
  )

  async function startCapture(device: Device, session: Session, driver: CaptureUiDriver, scale: number, generation: number, preferVideo: boolean, valid: () => boolean) {
    let recovered = false
    const recover = async (error: unknown) => {
      if (recovered || !isControlRecoveryError(error) || !driver.controlRecovery ||
          !current(session, generation) || existingControlOnly(session.connectKey)) throw error
      recovered = true
      console.warn('Recovering failed UITest control before capture restart')
      await driver.recoverControl(valid)
      // An unknown touchDown is never replayed. A release is still owed
      // before another session may acquire input, even after daemon reset.
      if (device.lease) await stopLease(device, device.lease, driver)
    }
    if (device.prepared && (!device.prepared.ready || device.prepared.driver !== driver)) {
      await discardPrepared(device, true)
    }
    try {
      if (device.lease) await stopLease(device, device.lease, driver)
      else if (!device.prepared) await driver.stopCaptureScreen()
    } catch (error) {
      await recover(error)
    }
    if (!current(session, generation)) return
    const evidence = session.evidence!
    const scope = new CaptureScope((image, metadata) => {
      const activeOwner = session.owner
      if (
        current(session, generation) &&
        activeOwner &&
        !activeOwner.contents.isDestroyed()
      ) {
        if (metadata?.codec === 'error' && !metadata.promotion) evidence.failed = true
        else if (image.length && !metadata?.config) evidence.received = true
        if (metadata) session.frame?.send('captureScreen', session.id, generation, image, metadata)
        else session.frame?.send('captureScreen', session.id, generation, image)
      }
    })
    const lease: Lease = {
      session, driver, scope, releaseControl: driver.holdControl(),
      keepAwake: keepCaptureAwake(session.connectKey, session.route, scope.signal),
    }
    if (device.prepared?.driver === driver) {
      device.prepared.releaseControl()
      device.prepared = undefined // transfer ownership without an async gap
    }
    device.lease = lease
    try {
      // A retired standby still owns its native resources, but never owned input
      // or JPEG capture. Keep its cleanup record and let this lease use JPEG.
      await driver.startOwnedCapture(scope, scale, preferVideo && !device.prepared)
      lease.sameControl = driver.bindCaptureControl()
      if (evidence.video?.jpegFallback) scope.video.jpegFallback = true
      evidence.video = scope.video
    } catch (error) {
      scope.dispose()
      try {
        await stopLease(device, lease)
      } catch {
        // Keep the lease: a later attempt must confirm stop before starting.
      }
      if (isControlRecoveryError(error) && !recovered && driver.controlRecovery && current(session, generation)) {
        await recover(error)
      }
      throw error
    }
    if (!current(session, generation)) await stopLease(device, lease)
  }

  ipcMain.handle('stopCaptureScreen', (event, id: string) => {
    const owner = sender(event)
    const session = sessions.get(id)
    if (!session) return 'obsolete'
    if (session.owner !== owner || session.frame !== event.senderFrame) {
      throw new Error('Capture session belongs to another document')
    }
    const { device, lease } = endSession(session)
    if (!device) return 'released'
    return enqueue(device, async () => {
      if (lease) await stopLease(device, lease)
      return lease ? 'stopped' : 'released'
    })
  })

  for (const name of ['retryCaptureVideo', 'finishCaptureVideo'] as const) {
    ipcMain.handle(name, async (event, id: string, generation: number, promotion: number, commit?: boolean) => {
      const owner = sender(event)
      const session = sessions.get(id)
      if (!session || session.owner !== owner || session.frame !== event.senderFrame || !current(session, generation)) {
        throw new Error('Video promotion requires the active capture generation')
      }
      if (!Number.isSafeInteger(promotion) || promotion <= 0 ||
        (name === 'finishCaptureVideo' && typeof commit !== 'boolean')) throw new Error('Invalid video promotion')
      const device = deviceFor(session.connectKey)
      // Queue acquisition only: native startup must not delay touch or keyboard.
      // The driver owns pending work and stop waits for it before releasing lease.
      const result = await enqueue(device, async () => {
        const lease = device.lease
        if (!current(session, generation) || lease?.session !== session || !lease.scope.active) {
          throw new Error('Video promotion requires an active capture')
        }
        if (name === 'retryCaptureVideo' && device.prepared?.retired) {
          return { task: Promise.resolve(false) }
        }
        const task = name === 'retryCaptureVideo'
          ? lease.driver.retryCaptureVideo(lease.scope, promotion)
          : lease.driver.finishCaptureVideo(lease.scope, promotion, commit!)
        // Attach a rejection observer before returning the non-awaiting wrapper.
        void task.catch(() => {})
        return { task }
      })
      return result.task
    })
  }
}
