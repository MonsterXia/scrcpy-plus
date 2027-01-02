import { Adb, AdbDaemonTransport } from '@yume-chan/adb'
import type { AdbCredentialStore, AdbPrivateKey, AdbSocket } from '@yume-chan/adb'
import { AdbDaemonWebUsbDeviceManager } from '@yume-chan/adb-daemon-webusb'
import type { AdbDaemonWebUsbDevice } from '@yume-chan/adb-daemon-webusb'
import { AndroidScreenPowerMode, h264ParseConfiguration, type AndroidKeyCode } from '@yume-chan/scrcpy'
import { AdbScrcpyClient, AdbScrcpyOptions3_3_3 } from '@yume-chan/adb-scrcpy'
import { ReadableStream, WritableStream } from '@yume-chan/stream-extra'
import { createRequire } from 'node:module'
import { generateKeyPairSync, randomInt, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import { open, readFile, writeFile, mkdir, link, unlink } from 'node:fs/promises'
import path from 'node:path'
import { androidPresets, type AndroidPreset } from 'common/androidQuality'
import type { AndroidDisplayPowerState, DiagnosticStep, ITarget, MirrorDisplay, NativeMirrorInput } from 'common/types'
import { getUserDataPath, resolveResources } from 'share/main/lib/util'
import { DisplayChangedBeforeInput, H264Stream, type NativeFrame } from './media'
import { readAndroidOverview } from './androidOverview'
import { AndroidDisplayPower } from './androidDisplayPower'
import { readAndroidSelection, type Selection } from './androidSelection'
import { closeAndroidChannel, readAndroidShellOutput, waitForAndroidOperation } from './androidShell'
import { connectLocalAdb, discoverLocalAdb, watchEmulator } from './androidServer'
import { workflowEmulatorSerial } from '../../../common/automation/workflowEmulator'
import { AndroidConnectionChanged, androidAttachmentTarget, isLocalAdbUsbSerial, sameAdbIdentity,
  emulatorPrefix, temporaryAndroidKey, temporaryPrefix,
  type AndroidTarget, type AdbIdentity } from './androidTarget'
export { AndroidConnectionChanged, type AndroidTarget } from './androidTarget'

export class FileAdbCredentials implements AdbCredentialStore {
  constructor(private file: string) {}
  async *iterateKeys(): AsyncGenerator<AdbPrivateKey> {
    try { yield { buffer: await readFile(this.file), name: 'Scrcpy Plus' } }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
  }
  async generateKey(): Promise<AdbPrivateKey> {
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048, publicExponent: 65537,
      privateKeyEncoding: { type: 'pkcs8', format: 'der' },
      publicKeyEncoding: { type: 'spki', format: 'der' },
    })
    await mkdir(path.dirname(this.file), { recursive: true })
    // Publish only a complete key. An exclusive final-path write exposes an
    // empty/partial file to a second device authorizing at the same time.
    const temporary = `${this.file}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, privateKey, { mode: 0o600, flag: 'wx' })
      try { await link(temporary, this.file) }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
    } finally { await unlink(temporary).catch(() => {}) }
    return { buffer: await readFile(this.file), name: 'Scrcpy Plus' }
  }
}
let manager: AdbDaemonWebUsbDeviceManager | undefined
const configuredUsb = new WeakSet<USBDevice>()
function usbDisconnected(error: unknown) {
  return error instanceof Error && /device disconnected|\bdisconnected\b|no such device|device.*not found|LIBUSB.*NO_DEVICE/i.test(error.message)
}
export function configureAndroidUsb(raw: USBDevice) {
  if (configuredUsb.has(raw)) return
  configuredUsb.add(raw)
  // Poll bulk reads through RSA/idle periods. A finite native deadline lets
  // shutdown drain I/O even if the disconnected endpoint cannot clear its halt.
  const transferIn = raw.transferIn.bind(raw) as (endpoint: number, length: number, timeout: number) => Promise<USBInTransferResult>
  const transferOut = raw.transferOut.bind(raw)
  const close = raw.close.bind(raw), open = raw.open.bind(raw)
  const claim = raw.claimInterface.bind(raw), release = raw.releaseInterface.bind(raw)
  const claimed = new Set<number>()
  const pending = new Set<Promise<unknown>>()
  const endpointDevice = raw as USBDevice & { getEndpoint?: (address: number) => { timeout: number } }
  function prepareEndpoint(number: number, input: boolean) {
    // libusb WebUSB uses endpoint timeouts rather than a third transfer arg.
    if (endpointDevice.getEndpoint) endpointDevice.getEndpoint(number | (input ? 0x80 : 0)).timeout = 1000
  }
  let closed = false, closing: Promise<void> | undefined
  async function track<T>(operation: () => Promise<T>) {
    if (closed) throw new Error('Android USB connection closed')
    const promise = operation(); pending.add(promise)
    try { return await promise } finally { pending.delete(promise) }
  }
  raw.transferIn = async (endpoint, length) => {
    while (!closed) {
      try { return await track(() => { prepareEndpoint(endpoint, true); return transferIn(endpoint, length, 1000) }) }
      catch (error) {
        if (closed || !(error instanceof Error) || !/Cancelled|timed?[\s_]*out/i.test(error.message)) throw error
      }
    }
    throw new Error('Android USB connection closed')
  }
  raw.transferOut = (endpoint, data) => track(() => { prepareEndpoint(endpoint, false); return transferOut(endpoint, data) })
  raw.claimInterface = async number => { await claim(number); claimed.add(number) }
  raw.releaseInterface = async number => { await release(number); claimed.delete(number) }
  raw.open = async () => { await closing; await open(); closed = false; closing = undefined }
  raw.close = () => {
    if (closing) return closing
    closed = true
    closing = (async () => {
      await Promise.allSettled([...pending])
      let failure: unknown
      // Reading configuration here invokes native string-descriptor getters.
      // A detached device cannot answer them, so release only interfaces that
      // this connection successfully claimed, and always close the handle.
      for (const number of claimed) {
        try { await release(number); claimed.delete(number) }
        catch (error) {
          if (usbDisconnected(error)) claimed.delete(number)
          else failure ||= error
        }
      }
      try { await close() } catch (error) { if (!usbDisconnected(error)) failure ||= error }
      if (failure) throw failure
    })().catch(error => { closing = undefined; throw error })
    return closing
  }
}
async function deviceManager() {
  // Discover through USB without starting an adb server or executable.
  if (!manager) {
    const { WebUSB } = createRequire(__filename)('usb')
    manager ||= new AdbDaemonWebUsbDeviceManager(new WebUSB({ allowAllDevices: true, deviceTimeout: 5000 }))
  }
  return manager
}
let enumeration: Promise<AdbDaemonWebUsbDevice[]> | undefined
function usbIdentity(device: AdbDaemonWebUsbDevice) {
  const raw = device.raw as { serialNumber?: string | null; bus?: string; address?: number; ports?: number[];
    device?: { busNumber: number; deviceAddress: number; portNumbers?: number[] } }
  const bus = raw.bus || raw.device?.busNumber?.toString()
  const ports = raw.ports || raw.device?.portNumbers
  const address = raw.address ?? raw.device?.deviceAddress
  if (!raw.serialNumber && bus && (ports?.length || address !== undefined)) {
    return `usb:${device.serial}:${bus}:${ports?.join('.') || address}`
  }
  return device.serial
}
async function usbDevices() {
  if (!enumeration) enumeration = deviceManager().then(manager => manager.getDevices()).finally(() => { enumeration = undefined })
  // Enumeration owns no claimed interface. Retain a late native request instead
  // of starting another one after the display deadline.
  return deadline(enumeration, () => {}, 5000)
}
// Retain only provenance across a failed refresh. These keys never appear
// in the selectable inventory unless a source actually reports them again.
let usbKeys = new Set<string>()
let localKeys = new Set<string>()

// Only the opaque number leaves the main process. A new Adb instance or
// Tango wrapper can refer to the same continuous USB attachment.
interface AndroidAttachment {
  id: number
  raw?: USBDevice
  transportId?: bigint
  identity?: AdbIdentity
  nativeIdentity?: Pick<USBDevice, 'vendorId' | 'productId'>
  temporary?: boolean
  stopWatching?: () => void
  workflowKey?: string
}
let nextAttachment = 0
let latestDiscovery = 0
const attachments = new Map<string, AndroidAttachment>()
type ServerCheck = (key: string, original: Omit<AndroidAttachment, 'id'>) => boolean
let pendingUsbChecks: ServerCheck[] | undefined
let reportUsbConflicts: ((keys: string[]) => void) | undefined
export function setAndroidConflictHandler(handler: (keys: string[]) => void) {
  reportUsbConflicts = handler
}

function sameDescriptors(a: Pick<AndroidAttachment, 'identity' | 'nativeIdentity'>,
  b: Pick<AndroidAttachment, 'identity' | 'nativeIdentity'>) {
  return sameAdbIdentity(a.identity, b.identity) && !!a.nativeIdentity === !!b.nativeIdentity &&
    a.nativeIdentity?.vendorId === b.nativeIdentity?.vendorId && a.nativeIdentity?.productId === b.nativeIdentity?.productId
}

function usbBinding(target: ITarget) {
  if (target.platform !== 'android' || target.transport !== 'usb' || target.state !== 'ready' ||
      target.ambiguousIdentity || target.transientIdentity || !target.androidUsbSource ||
      !target.connectionId || target.key !== 'android:' + target.connectionId) return
  const selected = attachments.get(target.key)
  if (!selected || selected.temporary || selected.id !== target.androidAttachment ||
      target.androidUsbSource !== (selected.transportId === undefined ? 'direct' : 'adb')) return
  // Compare copied descriptors, never native getters on an unplugged device.
  return { key: target.key, source: target.androidUsbSource, identity: selected.identity, nativeIdentity: selected.nativeIdentity }
}

function revokeAttachment(key: string, observed?: AndroidAttachment) {
  if (!observed || attachments.get(key) !== observed) return
  attachments.delete(key)
  observed.stopWatching?.()
  // A network endpoint or emulator number can be reassigned. Invalidate its controller and
  // owned sockets immediately, even while the renderer still shows a frame.
  if (temporaryPrefix(key))
    void connections.get(key)?.close().catch(error => console.warn('Temporary Android disconnect cleanup failed', error))
}

async function androidSources(mode: 'discovery' | 'verify' | 'temporary') {
  const observed = new Map(attachments)
  const pending = pendingUsbChecks
  const monitored = [...connections].filter(([key, owner]) => !temporaryPrefix(key) && owner.connected)
  const [usb, local] = await Promise.allSettled([
    mode === 'temporary' ? [] : usbDevices(), discoverLocalAdb(undefined, mode === 'discovery'),
  ])
  const direct = usb.status === 'fulfilled' ? usb.value.filter(device => !temporaryPrefix('android:' + usbIdentity(device))) : []
  const listed = local.status === 'fulfilled' ? local.value : []
  const shared = listed.filter(device => !device.wireless && !device.emulator)
  const byUsb = Map.groupBy(direct, usbIdentity)
  const byAdb = Map.groupBy(shared, device => device.serial)
  const byTemporary = Map.groupBy(listed.filter(device => device.wireless || device.emulator),
    device => temporaryAndroidKey(!!device.emulator, device.serial))
  const byTransport = Map.groupBy(listed, device => device.transportId)
  const incomplete = usb.status === 'rejected' ||
    (local.status === 'rejected' && (local.reason as NodeJS.ErrnoException)?.code !== 'ECONNREFUSED')
  const sameUsbTransport: ServerCheck = (key, original) => {
    const rows = byAdb.get(key.slice(8))
    const row = rows?.[0]
    return !!row && rows?.length === 1 && !row.ambiguous && row.state === 'device' &&
      row.transportId === original.transportId && byTransport.get(row.transportId)?.length === 1 &&
      sameAdbIdentity(row, original.identity)
  }
  if (mode !== 'discovery' && local.status === 'fulfilled') {
    // A full poll can still be waiting for native USB or brand reads. It
    // must not recreate a candidate disproved by an intervening ADB list.
    if (pending && pending === pendingUsbChecks) pending.push(sameUsbTransport)
    const conflicts: string[] = []
    for (const [serial, rows] of byAdb) {
      if (rows.length > 1 || rows[0].ambiguous) conflicts.push('android:' + serial)
    }
    if (conflicts.length) reportUsbConflicts?.(conflicts)
  }
  const evidence = (key: string): Omit<AndroidAttachment, 'id'> | undefined => {
    const temporary = !!temporaryPrefix(key)
    const native = temporary ? undefined : byUsb.get(key.slice(8))
    const server = temporary ? byTemporary.get(key) : byAdb.get(key.slice(8))
    if ((!temporary && incomplete) || (native && native.length > 1) || (server && server.length > 1)) return
    const raw = native?.[0].raw
    const device = server?.[0]
    if (device?.ambiguous || device?.state === 'unauthorized') return
    // ADB and WebUSB may both describe one device. Keep the independent
    // USB evidence even when only ADB will carry the mirror stream.
    const nativeIdentity = raw && { vendorId: raw.vendorId, productId: raw.productId }
    if (device?.state !== 'device') return raw ? { raw, nativeIdentity } : undefined
    const { transportId } = device
    if (typeof transportId !== 'bigint' || transportId <= 0n || byTransport.get(transportId)?.length !== 1) return
    return { raw, transportId, temporary, nativeIdentity,
      identity: { model: device.model, product: device.product, device: device.device } }
  }
  // An observation can revoke old selections, but only full discovery may
  // issue a new attachment. No identity is inferred from a later reappearance.
  for (const [key, previous] of observed) {
    if (mode === 'temporary' && !temporaryPrefix(key)) {
      // Selecting an emulator or wireless row skips native USB, but the server list can disprove
      // an ADB-backed USB candidate between two full workspace polls.
      if (local.status === 'fulfilled' && previous.transportId !== undefined && !sameUsbTransport(key, previous))
        revokeAttachment(key, previous)
      continue
    }
    const current = evidence(key)
    if (!current || current.raw !== previous.raw || current.transportId !== previous.transportId ||
        !sameDescriptors(current, previous))
      revokeAttachment(key, previous)
  }
  // Fence queued input as soon as a successful server read proves a loss,
  // including when an interrupted poll already revoked the public selection.
  if (local.status === 'fulfilled') {
    for (const [key, owner] of monitored) {
      const original = owner.boundUsb
      if (connections.get(key) === owner && original?.transportId !== undefined && !sameUsbTransport(key, original))
        owner.retireUsb()
    }
  }
  return { usb, local, direct, shared, byUsb, byAdb, byTemporary, monitored, evidence }
}

type Failure = 'busy' | 'denied' | 'timeout' | 'unknown' | 'noServer'

// Only an actual open/claim error is evidence about a USB interface. Retaining
// the raw handle weakly prevents reusing a failure after a detach and replug.
const usbFailures = new WeakMap<USBDevice, Failure>()
function failure(error: unknown, local = false): Failure {
  const reason = error as NodeJS.ErrnoException
  const message = [reason?.code, reason?.name, reason?.message].join(' ')
  if (local && reason?.code === 'ECONNREFUSED') return 'noServer'
  if (/ETIMEDOUT|timed?[_ ]?out/i.test(message)) return 'timeout'
  if (/EACCES|EPERM|LIBUSB_ERROR_ACCESS|access (is )?denied|NotAllowedError/i.test(message)) return 'denied'
  if (!local && /EBUSY|LIBUSB_ERROR_BUSY|interface.*(busy|in use)|device.*busy|device is already in use/i.test(message)) return 'busy'
  return 'unknown'
}

export async function diagnoseAndroid(): Promise<DiagnosticStep[]> {
  // Skip the ordinary brand reads and never take an ADB lease or reconcile sessions.
  const { usb, local, direct, shared, byUsb, byAdb } = await androidSources('verify')
  const steps: DiagnosticStep[] = [
    { stage: 'usb', result: usb.status === 'fulfilled' ? 'listed' : failure(usb.reason), count: direct.length },
    { stage: 'adb', result: local.status === 'fulfilled' ? 'listed' : failure(local.reason, true), count: shared.length },
  ]
  for (const id of new Set([...byUsb.keys(), ...byAdb.keys()])) {
    const native = byUsb.get(id) || []
    const server = byAdb.get(id) || []
    const key = 'android:' + id
    const active = connections.get(key)
    if (native.length > 1 || server.length > 1 || server[0]?.ambiguous) {
      steps.push({ stage: 'identity', key, result: 'ambiguous' })
      continue
    }
    if (native.length) {
      const result = active?.connected && active.source === 'usb' && active.owns(native[0].raw)
        ? 'authorized' : usbFailures.get(native[0].raw) || 'enumerated'
      steps.push({ stage: 'usb', key, result })
    }
    if (server.length) {
      const state = server[0].state
      steps.push({ stage: 'adb', key, result: state === 'device' ? 'authorized'
        : state === 'unauthorized' || state === 'offline' ? state : 'unknown' })
    }
  }
  if (!direct.length && !shared.length) steps.push({ stage: 'identity', result: 'noPhone' })
  return steps
}

// Re-read just the existing server list for a temporary selection. A selection
// must never trigger USB discovery, brand probes or a new attachment.
export async function isCurrentTemporaryAndroid(key: string, id: number) {
  const selected = attachments.get(key)
  if (!selected?.temporary || selected.id !== id) return false
  await androidSources('temporary')
  return attachments.get(key) === selected
}

export async function discoverAndroid() {
  const scan = ++latestDiscovery
  const checks: ServerCheck[] = []
  pendingUsbChecks = checks
  let snapshot: Awaited<ReturnType<typeof androidSources>>
  try { snapshot = await androidSources('discovery') }
  finally { if (pendingUsbChecks === checks) pendingUsbChecks = undefined }
  if (scan !== latestDiscovery) return { targets: [], temporaryAndroid: [], partial: true, canConfirmAbsence: () => false }
  const { usb, local, byUsb: usbByIdentity, byAdb, byTemporary, monitored, evidence } = snapshot
  if (local.status === 'rejected' && (local.reason as NodeJS.ErrnoException)?.code !== 'ECONNREFUSED') {
    console.warn('Local ADB discovery failed', local.reason)
  }
  if (usb.status === 'fulfilled') usbKeys = new Set(Array.from(usbByIdentity.keys(), id => 'android:' + id))
  if (local.status === 'fulfilled') localKeys = new Set(Array.from(byAdb.keys(), id => 'android:' + id))
  const usbFailed = usb.status === 'rejected'
  // A local server is optional until it has reported devices.
  const localFailed = local.status === 'rejected' &&
    (localKeys.size > 0 || (local.reason as NodeJS.ErrnoException)?.code !== 'ECONNREFUSED')
  const unconfirmed = new Set([...(usbFailed ? usbKeys : []), ...(localFailed ? localKeys : [])])
  // A failed enumeration cannot prove a live GUI channel was unplugged.
  // Compare the native binding only for owners present before this read.
  for (const [key, owner] of monitored) {
    if (!owner.connected || connections.get(key) !== owner) continue
    const serial = key.slice(8)
    const native = usbByIdentity.get(serial)
    const row = byAdb.get(serial)?.[0]
    const original = owner.boundUsb
    if (owner.source === 'usb') {
      // A tool can have a direct open handle even before first discovery.
      const current = evidence(key)
      if (!usbFailed && (native?.length !== 1 || !owner.owns(native[0].raw) ||
          (original && current && !sameDescriptors(original, current)) ||
          (original && !localFailed && row?.state === 'device'))) owner.retireUsb()
    } else if (original?.transportId !== undefined) {
      if (localFailed) continue
      const current = evidence(key)
      if ((current && original.raw && current.raw && !sameDescriptors(original, current)) ||
          (original.raw && native?.length && (native.length !== 1 || native[0].raw !== original.raw))) owner.retireUsb()
    }
  }
  const targets: ITarget[] = Array.from(byAdb.values(), devices => {
    const device = devices[0]
    const duplicate = devices.length > 1 || !!device.ambiguous
    const matches = usbByIdentity.get(device.serial)
    const peer = matches?.length === 1 && !duplicate ? matches[0] : undefined
    return {
      key: `android:${device.serial}`, connectionId: device.serial,
      ambiguousIdentity: duplicate || (matches?.length || 0) > 1,
      transientIdentity: !!peer && !peer.raw.serialNumber,
      name: device.model || peer?.name || device.serial, model: device.model,
      brand: device.brand || peer?.raw.manufacturerName || undefined,
      platform: 'android', transport: 'usb',
      // A matching direct interface can outlive an offline server entry. A
      // stale live lease alone must not hide loss of server authorization.
      state: duplicate ? 'unavailable' : device.state === 'device' || matches ? 'ready' : device.state,
    }
  })
  for (const peers of usbByIdentity.values()) {
    const device = peers[0]
    if (byAdb.has(device.serial)) continue
    const duplicate = peers.length !== 1
    targets.push({
      key: `android:${usbIdentity(device)}`, connectionId: usbIdentity(device), name: device.name || device.serial,
      brand: device.raw.manufacturerName || undefined,
      platform: 'android', transport: 'usb', state: duplicate ? 'unavailable' : 'ready',
      ambiguousIdentity: duplicate, transientIdentity: !device.raw.serialNumber,
    })
  }
  // Keep network endpoints and emulators out of the ordinary USB inventory and all
  // workflows that consume it. A live socket never overrides lost evidence.
  const temporary: ITarget[] = Array.from(byTemporary.values(), devices => {
    const device = devices[0]
    const key = temporaryAndroidKey(!!device.emulator, device.serial)
    const ambiguousIdentity = devices.length !== 1 || !!device.ambiguous || (device.state === 'device' && !evidence(key))
    return {
      key, connectionId: device.serial, platform: 'android', transport: device.emulator ? 'emulator' : 'network',
      transientIdentity: true, ambiguousIdentity, name: device.model || device.serial, model: device.model,
      state: ambiguousIdentity ? 'unavailable' : device.state === 'device' ? 'ready' : device.state,
    }
  })
  const interrupted = new Set<string>()
  const adbIds = new Map<string, number>()
  const watches: Promise<void>[] = []
  for (const target of [...targets, ...temporary]) {
    const source = evidence(target.key)
    if (!source || target.state !== 'ready' || target.ambiguousIdentity) continue
    if (!source.temporary && source.transportId !== undefined && checks.some(check => !check(target.key, source))) {
      interrupted.add(target.key)
      continue
    }
    const current: AndroidAttachment = attachments.get(target.key) ?? { ...source, id: ++nextAttachment }
    attachments.set(target.key, current)
    target.androidAttachment = current.id
    if (target.platform === 'android' && target.transport === 'emulator')
      target.workflowKey = current.workflowKey ??= target.key + '@' + randomUUID()
    if (source.transportId !== undefined) adbIds.set(target.key, current.id)
    // Observe ADB continuity even while the emulator has no open mirror.
    // Register USB selections first so an intervening recheck can revoke them.
    if (target.transport === 'emulator' && !current.stopWatching) {
      const { key } = target
      const lost = () => revokeAttachment(key, current)
      watches.push(watchEmulator(target.connectionId!, current.transportId!, current.identity!, lost)
        .then(stop => {
          if (attachments.get(key) !== current || current.stopWatching) stop()
          else current.stopWatching = stop
        }, lost))
    }
    if (target.platform === 'android' && target.transport === 'usb' && !usbFailed && !localFailed)
      target.androidUsbSource = current.transportId === undefined ? 'direct' : 'adb'
  }
  if (watches.length) {
    await Promise.all(watches)
    if (scan !== latestDiscovery) return { targets: [], temporaryAndroid: [], partial: true, canConfirmAbsence: () => false }
  }
  // Other platforms may still be enumerating. At inventory publication
  // neither a revoked ready row nor its absence can confirm a USB return.
  const ownsTarget = (key: string) => {
    const id = adbIds.get(key)
    return !interrupted.has(key) && (id === undefined || attachments.get(key)?.id === id)
  }
  for (const target of temporary) {
    if (ownsTarget(target.key)) continue
    target.state = 'unavailable'
    delete target.androidAttachment
    if (target.platform === 'android') delete target.workflowKey
  }
  return {
    targets: targets.filter(target => ownsTarget(target.key)), temporaryAndroid: temporary, ownsTarget,
    partial: usbFailed || localFailed,
    canConfirmAbsence(key: string) {
      if (!ownsTarget(key)) return false
      const source = connections.get(key)?.source
      if (source) return source === 'usb' ? !usbFailed : !localFailed
      return !unconfirmed.has(key)
    },
  }
}

async function deadline<T>(promise: Promise<T>, cancel: () => void, milliseconds = 30000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => {
      timer = setTimeout(() => { cancel(); reject(new Error('Android connection timed out')) }, milliseconds)
    })])
  } finally { clearTimeout(timer) }
}
const connections = new Map<string, AndroidConnection>()
const overviewReads = new Map<string, Promise<Awaited<ReturnType<typeof readAndroidOverview>>>>()

let nextConnection = 0

export async function acquireAndroidAdb(target: AndroidTarget, signal?: AbortSignal) {
  if (typeof target !== 'string' && 'androidAttachment' in target) {
    const serial = workflowEmulatorSerial(target.key)
    if (serial) {
      const key = temporaryAndroidKey(true, serial)
      const selected = attachments.get(key)
      if (!selected?.stopWatching || selected.workflowKey !== target.key || selected.id !== target.androidAttachment)
        throw new AndroidConnectionChanged()
      return borrowAndroidAdb({ key, androidAttachment: selected.id }, signal, true)
    }
  }
  return borrowAndroidAdb(target, signal, false)
}

// Only an Android mirror or a pinned workflow selection can opt into a
// temporary lease. A raw endpoint or attachment number cannot grant it.
async function borrowAndroidAdb(target: AndroidTarget, signal: AbortSignal | undefined, temporaryMirror: boolean) {
  signal?.throwIfAborted()
  const key = typeof target === 'string' ? target : target?.key
  if (typeof key !== 'string' || !key.startsWith('android:') || key.length <= 8) throw Error('Invalid Android device')
  if (!!temporaryPrefix(key) !== temporaryMirror) throw new AndroidConnectionChanged()
  let connection = connections.get(key)
  let attachment: AndroidAttachment | undefined
  if (typeof target !== 'string') {
    if ('androidAttachment' in target) {
      attachment = attachments.get(key)
      if (!attachment || attachment.id !== target.androidAttachment) throw new AndroidConnectionChanged()
    } else if (!connection?.connected || connection.generation !== target.connectionGeneration) {
      throw new AndroidConnectionChanged()
    }
  }
  if (temporaryMirror && (!attachment?.transportId || !attachment.temporary)) throw new AndroidConnectionChanged()
  while (connection?.closed) {
    const timeout = AbortSignal.timeout(30000)
    const wait = signal ? AbortSignal.any([signal, timeout]) : timeout
    const retiring = connection
    await waitForAndroidOperation(wait, () => retiring.retire())
    signal?.throwIfAborted()
    connection = connections.get(key)
  }
  if (attachment && attachments.get(key) !== attachment) throw new AndroidConnectionChanged()
  if (!connection) {
    connection = new AndroidConnection(key, attachment)
    connections.set(key, connection)
  }
  const owner = connection
  owner.users++
  let released = false
  const release = async () => {
    if (!released) { released = true; owner.users-- }
    if (!owner.users) await owner.close()
  }
  try {
    const adb = signal ? await waitForAndroidOperation(signal, () => owner.connect()) : await owner.connect()
    // A live USB mirror may outlast an interrupted scan. A temporary one
    // always loses its connection when its discovery evidence is revoked.
    const live = () => !released && owner.connected && connections.get(key) === owner &&
      (!attachment || owner.matchesAttachment(attachment))
    const current = () => live() && (!attachment || attachments.get(key) === attachment)
    const assertCurrent = () => { if (!current()) throw new AndroidConnectionChanged() }
    const verifyAttachment = attachment && (async () => {
      assertCurrent()
      // A temporary selection never needs to enumerate native USB. Check all
      // local rows for transport ID collisions even if the socket is live.
      await androidSources(temporaryMirror ? 'temporary' : 'verify')
      assertCurrent()
    })
    if (typeof target !== 'string') assertCurrent()
    if (verifyAttachment) {
      if (signal) await waitForAndroidOperation(signal, verifyAttachment)
      else await verifyAttachment()
    }
    // A workspace stream may have opened by key alone. Verify that it is
    // still using the exact transport selected by a workflow, even after
    // discovery observes another device with the same serial.
    const matchesAttachment = (id: number) => {
      const observed = attachments.get(key)
      return !!observed && observed.id === id && current() && owner.matchesAttachment(observed)
    }
    return { adb, release, live, current, assertCurrent, verifyAttachment, matchesAttachment, generation: owner.generation,
      usbSource: temporaryMirror ? undefined : owner.source === 'usb' ? 'direct' as const : 'adb' as const,
      get usbDisconnected() { return owner.usbDisconnected },
      installUser: (signal: AbortSignal) => apkUser(adb, signal),
      installApk: (filePath: string, beforeInstall?: () => void, signal?: AbortSignal, expectedUser?: string,
        beforeUpload?: () => void) =>
        owner.installApk(filePath, beforeInstall, signal, expectedUser,
          beforeUpload && { beforeUpload, verifyAttachment }) }
  } catch (error) {
    if (error instanceof AndroidConnectionChanged) revokeAttachment(key, attachment)
    await release()
    throw error
  }
}

export async function withAndroidAdb<T>(
  target: AndroidTarget, operation: (adb: Adb, lease: AndroidLease) => Promise<T>, signal?: AbortSignal, onCleanupError?: (error: unknown) => void,
) {
  const lease = await acquireAndroidAdb(target, signal)
  try { signal?.throwIfAborted(); return await operation(lease.adb, lease) }
  finally {
    // close() retains the connection for retirement before the next lease.
    // File operations must report their own outcome even if that close fails.
    await lease.release().catch(onCleanupError)
  }
}

export async function installAndroidApk(target: AndroidTarget, filePath: string, beforeInstall?: () => void, signal?: AbortSignal, expectedUser?: string) {
  const lease = await acquireAndroidAdb(target, signal)
  try { await lease.installApk(filePath, beforeInstall, signal, expectedUser) }
  finally {
    // A failed close is retried before the next lease. It must not mask a
    // user change or turn a confirmed package-manager success into a failure.
    await lease.release().catch(error => console.warn('Android APK transport cleanup unconfirmed', error))
  }
}

export function getAndroidOverview(target: ITarget) {
  const pending = overviewReads.get(target.key)
  if (pending) return pending
  const request = withAndroidAdb(target.key, readAndroidOverview).finally(() => overviewReads.delete(target.key))
  overviewReads.set(target.key, request)
  return request
}

const MAX_INSTALL_DURATION_MS = 600000
const APK_CLEANUP_TIMEOUT_MS = 5000

export class AndroidUserChanged extends Error {}

async function apkUser(adb: Adb, signal: AbortSignal, expected?: string) {
  const user = (await readAndroidShellOutput(adb, 'am get-current-user', 4096, 15000, signal)).toString('utf8').trim()
  if (!/^\d+$/.test(user)) throw new Error('Cannot determine active Android user')
  if (expected !== undefined && user !== expected) throw new AndroidUserChanged('Active Android user changed')
  return user
}

async function pushApk(adb: Adb, file: FileHandle, remote: string, signal: AbortSignal, beforeUpload?: () => void) {
  signal.throwIfAborted()
  const channel = adb.sync()
  const source = file.createReadStream()
  try {
    await waitForAndroidOperation(signal, async () => {
      const sync = await channel
      signal.throwIfAborted()
      beforeUpload?.()
      // A local read error can precede ADB's DONE packet.
      await Promise.race([
        new Promise<never>((_, reject) => source.once('error', reject)),
        sync.write({ filename: remote, permission: 0o644, file: ReadableStream.from<Uint8Array>(source) }),
      ])
    })
  } finally {
    source.destroy()
    // A late channel open still gets its own dispose, even after the cleanup budget.
    const cleanup = channel.then(sync => sync.dispose(), () => {})
    await closeAndroidChannel(() => cleanup)
  }
}

class AndroidConnection {
  readonly generation = ++nextConnection
  private raw?: USBDevice
  private adb?: Adb
  private transportDisconnected = false
  private connecting?: Promise<Adb>
  private handshake?: Promise<unknown>
  private drained?: Promise<void>
  private closing?: Promise<void>
  private installTail = Promise.resolve()
  private readonly originalAttachment?: AndroidAttachment
  usbDisconnected = false
  get boundUsb() {
    const original = this.originalAttachment
    return this.connected && original && !original.temporary && this.matchesAttachment(original) ? original : undefined
  }
  retireUsb() {
    this.usbDisconnected = true
    void this.close().catch(error => console.warn('Android USB disconnect cleanup failed', error))
  }
  users = 0
  owns(raw: USBDevice) { return this.raw === raw }
  matchesAttachment(attachment: AndroidAttachment) {
    if (this.originalAttachment !== attachment) return false
    if (this.raw) return attachment.transportId === undefined && this.raw === attachment.raw
    const transport = this.adb?.transport
    return !!transport && 'transportId' in transport && attachment.transportId !== undefined &&
      transport.transportId === attachment.transportId
  }
  get connected() { return !!this.adb && !this.closed }
  get source() { return this.raw ? 'usb' : this.adb ? 'local' : undefined }
  closed = false
  constructor(private key: string, private selected?: AndroidAttachment) {
    this.originalAttachment = attachments.get(key)
  }
  private check() { if (this.closed) throw new Error('Android connection closed') }
  connect(): Promise<Adb> {
    this.check()
    if (this.adb) return Promise.resolve(this.adb)
    if (!this.connecting) this.connecting = (async () => {
      this.check()
      // Use a stable serial identity regardless of who owns the USB transport.
      // Probe the existing server before opening or claiming any native handle.
      const temporary = temporaryPrefix(this.key)
      const serial = this.key.slice(temporary?.length ?? 8)
      if (temporary && (!this.selected?.transportId || !this.selected.temporary)) throw new AndroidConnectionChanged()
      if (temporary || ((!this.selected || this.selected.transportId !== undefined) && isLocalAdbUsbSerial(serial))) {
        try {
          const identity = this.selected?.identity
          this.adb = await connectLocalAdb(serial, undefined, this.selected?.transportId,
            temporary ? identity : undefined, temporary ? undefined : identity, temporary === emulatorPrefix)
        }
        catch {
          this.check()
          // A stale local selection must not fall back to a different USB peer.
          if (this.selected) throw new AndroidConnectionChanged()
        }
        if (this.adb) {
          if (this.closed) { await this.adb.close(); this.check() }
          return this.adb
        }
      }
      if (temporary || this.selected?.transportId !== undefined) throw new AndroidConnectionChanged()
      const devices = await usbDevices()
      this.check()
      const matching = devices.filter(device => usbIdentity(device) === serial)
      if (this.selected && (matching.length !== 1 || matching[0].raw !== this.selected.raw ||
          attachments.get(this.key) !== this.selected)) throw new AndroidConnectionChanged()
      if (matching.length !== 1) throw new Error('Android device disconnected or ambiguous')
      const device = matching[0]
      const raw = this.raw = device.raw
      configureAndroidUsb(raw)
      this.check()
      usbFailures.delete(raw)
      const opening = device.connect().catch(error => {
        if (!this.closed) usbFailures.set(raw, failure(error))
        throw error
      }).then(async connection => {
        if (this.closed) { await raw.close(); this.check() }
        return connection
      })
      this.handshake = opening
      const connection = await deadline(opening, () => {})
      this.check()
      const authenticating = AdbDaemonTransport.authenticate({
        serial: device.serial, connection,
        credentialStore: new FileAdbCredentials(getUserDataPath('data/android-adbkey.pk8')),
      }).then(async transport => {
        if (this.closed) { await transport.close(); this.check() }
        return transport
      })
      this.handshake = authenticating
      const transport = await deadline(authenticating, () => {})
      this.adb = new Adb(transport); this.check()
      return this.adb

    })().then(adb => {
      const disconnected = () => {
        // Deliberate close also resolves adb.disconnected. Only a loss on an
        // open connection breaks continuity, never a late signal from an old one.
        if (!this.closed) {
          if (!temporaryPrefix(this.key)) this.usbDisconnected = true
          revokeAttachment(this.key, this.originalAttachment)
        }
        this.transportDisconnected = true
        void this.close().catch(error => console.warn('Android disconnect cleanup failed', error))
      }
      adb.disconnected?.then(disconnected, disconnected)
      return adb
    })
    return this.connecting
  }
  installApk(filePath: string, beforeInstall?: () => void, ownerSignal?: AbortSignal, expectedUser?: string,
    guard?: { beforeUpload(): void; verifyAttachment?: () => Promise<void> }) {
    const adb = this.adb
    if (this.closed || !adb) return Promise.reject(new Error('Android session unavailable'))
    if (typeof filePath !== 'string' || !path.isAbsolute(filePath) || path.extname(filePath).toLowerCase() !== '.apk') {
      return Promise.reject(new Error('Expected a local APK file'))
    }
    const budget = AbortSignal.timeout(MAX_INSTALL_DURATION_MS)
    const signal = ownerSignal ? AbortSignal.any([budget, ownerSignal]) : budget
    const selectedUser = apkUser(adb, signal, expectedUser)
    // A queued install may settle its read before the previous upload completes.
    void selectedUser.catch(() => {})
    const previous = this.installTail
    const install = previous.then(async () => {
      signal.throwIfAborted()
      this.check()
      const user = await selectedUser
      // A project selection can expire while another install owns this queue.
      if (guard?.verifyAttachment) await waitForAndroidOperation(signal, guard.verifyAttachment)
      await apkUser(adb, signal, user)
      const file = await open(filePath, constants.O_RDONLY | constants.O_NONBLOCK)
      try {
        if (!(await file.stat()).isFile()) throw new Error('Expected a regular APK file')
        this.check()
        guard?.beforeUpload()
        const remote = `/data/local/tmp/scrcpy-plus-${randomUUID()}.apk`
        try {
          await pushApk(adb, file, remote, signal, guard?.beforeUpload)
          signal.throwIfAborted()
          this.check()
          if (guard?.verifyAttachment) await waitForAndroidOperation(signal, guard.verifyAttachment)
          await apkUser(adb, signal, user)
          this.check()
          beforeInstall?.()
          const result = (await readAndroidShellOutput(adb,
            `pm install --user ${user} -r ${remote}`, 64 * 1024, MAX_INSTALL_DURATION_MS, signal)).toString('utf8')
          if (result.trim().split(/\r?\n/).pop()?.trim() !== 'Success') {
            throw new Error(result.trim() || 'Android package manager returned no result')
          }
        } finally {
          // A failed upload can itself signal a replacement. Never open a
          // cleanup shell on a transport we can no longer identify.
          const safe = !guard?.verifyAttachment || await guard.verifyAttachment().then(() => true, () => false)
          if (safe && !this.usbDisconnected) await readAndroidShellOutput(adb, `rm -f ${remote}`, 4096, APK_CLEANUP_TIMEOUT_MS)
            .catch(error => console.warn('Could not remove temporary APK', error))
        }
      } finally { await file.close() }
    })
    this.installTail = install.catch(() => {})
    // Release queued callers promptly, but keep FIFO ordering for their successors.
    return waitForAndroidOperation(signal, () => previous).then(() => install)
  }
  async retire() {
    await this.close()
    await this.drained
  }
  private async closeTransport() {
    try {
      // Tango disposes direct transport sockets when it reports a disconnect.
      if (!this.raw || !this.transportDisconnected) await this.adb?.close()
    } catch (error) {
      // A stop can reach an already closed writer before that report arrives.
      const failure = error as NodeJS.ErrnoException
      const writerClosed = failure?.code === 'ERR_INVALID_STATE' && /WritableStream is closed/i.test(failure.message)
      if (!this.raw || !(this.transportDisconnected || writerClosed || usbDisconnected(error))) throw error
    }
    this.adb = undefined
  }
  close(): Promise<void> {
    if (this.closing) return this.closing
    this.closed = true
    this.closing = Promise.resolve().then(async () => {
      try { await this.closeTransport() }
      finally { await this.raw?.close() }
      // A new owner may claim the same native USB handle after this entry is
      // removed. Drain the interrupted handshake before allowing that claim.
      this.drained = Promise.allSettled([this.connecting, this.handshake]).then(() => {
        if (connections.get(this.key) === this) connections.delete(this.key)
      })
    }).catch(error => { this.closing = undefined; throw error })
    return this.closing
  }
}

type AndroidLease = Awaited<ReturnType<typeof acquireAndroidAdb>>

// Tango creates sync, exec and forward sockets through this Adb instance.
// Keep its ownership independent of workspace shells and the physical transport.
export class AndroidMirrorAdb extends Adb {
  private sockets = new Set<AdbSocket>()
  get hasOpenSockets() { return this.sockets.size > 0 }
  constructor(shared: Adb, private signal: AbortSignal, private current?: () => boolean) { super(shared.transport) }
  override async createSocket(service: string) {
    this.signal.throwIfAborted()
    if (this.current && !this.current()) throw new AndroidConnectionChanged()
    const socket = await super.createSocket(service)
    if (this.signal.aborted || (this.current && !this.current())) {
      await socket.close()
      this.signal.throwIfAborted()
      throw new AndroidConnectionChanged()
    }
    this.sockets.add(socket)
    const remove = () => this.sockets.delete(socket)
    void socket.closed.then(remove, remove)
    return socket
  }
  override async close() {
    await Promise.all(Array.from(this.sockets, async socket => {
      await socket.close()
      await socket.closed
    }))
  }
}

let androidGeometryEpoch = 0

export class AndroidMirror {
  get usbSource() { return this.lease?.usbSource }
  get usbDisconnected() { return this.lease?.usbDisconnected ?? false }
  private usbIdentity?: ReturnType<typeof usbBinding>
  matchesUsbIdentity(target: ITarget): boolean {
    const original = this.usbIdentity
    const current = usbBinding(target)
    return !!original && !!current && this.usbSource === original.source && current.source === original.source &&
      original.key === current.key && sameDescriptors(original, current)
  }
  ownsLogConnection(adb: Adb) { return !this.temporary && this.lease?.adb === adb && this.lease.current() }
  get reportAdb() { return this.temporary ? undefined : this.mirrorAdb }
  get fileGeneration() {
    return !this.temporary && !this.closed && !this.usbDisconnected && this.lease?.current() ? this.lease.generation : undefined
  }

  private lease?: AndroidLease
  private acquiring?: Promise<AndroidLease>
  private installs = new Set<Promise<void>>()
  private selection?: Promise<Selection>
  private lifetime = new AbortController()
  private mirrorAdb?: AndroidMirrorAdb
  private pendingServerPath?: string
  private client?: AdbScrcpyClient<AdbScrcpyOptions3_3_3<true>>
  private closed = false
  private closing?: Promise<void>
  private width = 0
  private height = 0
  private geometryEpoch = 0
  private lastPainted?: number
  private firstFrameTimer?: ReturnType<typeof setTimeout>
  private waitingForPaint?: () => void
  private activeTouch?: { epoch: number; x: number; y: number }
  private inputTail = Promise.resolve()
  private pendingInput = 0
  private touchGeneration = 0
  private releaseQueuedFor: number | undefined
  private displayPower?: AndroidDisplayPower
  private checkingPower?: AbortController
  private restoringPower?: Promise<void>
  private readonly temporary: boolean
  constructor(private target: ITarget, private preset: AndroidPreset = 'default',
    private powerChanged?: (state: AndroidDisplayPowerState, cleanup: boolean) => void) {
    this.temporary = target.transport === 'network' || target.transport === 'emulator'
  }
  playbackAdb() {
    this.check()
    if (this.temporary || !this.lease?.live()) throw Error('Android session unavailable')
    return this.lease.adb
  }
  get busyForQuality() {
    return !!this.activeTouch || !!this.installs.size || !!this.pendingInput ||
      !!this.checkingPower || !!this.restoringPower || !!this.displayPower?.busy
  }
  async setDisplayPower(action: 'on' | 'off', epoch: number, current: () => boolean) {
    const power = this.displayPower
    const ready = () => !this.closed && !this.usbDisconnected && this.lease?.current() &&
      this.matchesUsbIdentity(this.target) && epoch === this.lastPainted && epoch === this.geometryEpoch && current()
    if (!power || this.checkingPower || this.restoringPower || power.busy || !ready()) return false
    const checking = this.checkingPower = new AbortController()
    try {
      await this.verifiedAdb(AbortSignal.any([checking.signal, AbortSignal.timeout(2000)]))
      if (checking.signal.aborted || !ready()) return false
    } catch { return false }
    finally { this.checkingPower = undefined }
    const result = await power.request(action)
    if (result === 'unavailable') return false
    if (!this.closed && !this.restoringPower) this.powerChanged?.(result, false)
    return true
  }
  restoreDisplayPower() {
    this.checkingPower?.abort()
    if (this.restoringPower) return this.restoringPower
    // Never look up a replacement device to recover the old one. Even when
    // discovery has failed we can still try the original control socket.
    const restore = this.displayPower?.restore()
    if (!restore) return
    this.restoringPower = restore.then(result => {
      if (result !== 'unavailable') this.powerChanged?.(result, true)
    }).finally(() => { this.restoringPower = undefined })
    return this.restoringPower
  }
  get touching() { return !!this.activeTouch }
  mappedAdb(signal: AbortSignal) { return this.verifiedAdb(signal) }
  private async verifiedAdb(signal: AbortSignal) {
    const lease = this.lease
    if (!lease?.verifyAttachment || this.closed || this.usbDisconnected || this.target.ambiguousIdentity)
      throw new AndroidConnectionChanged()
    await waitForAndroidOperation(AbortSignal.any([signal, this.lifetime.signal]), lease.verifyAttachment)
    lease.assertCurrent()
    if (this.lease !== lease || this.closed || this.usbDisconnected) throw new AndroidConnectionChanged()
    return lease.adb
  }
  hasPaintedDisplay(display: MirrorDisplay | undefined) {
    return !!display?.geometryEpoch && display.geometryEpoch === this.lastPainted &&
      this.lastPainted === this.geometryEpoch && display.width === this.width && display.height === this.height &&
      !this.closed && (this.temporary ? this.lease?.current() : this.lease?.live()) === true
  }
  private check() {
    if (this.closed) throw new Error('Android session closed')
    if (this.temporary) this.lease?.assertCurrent()
  }
  private checkRelease() {
    this.check()
    if (this.usbDisconnected) throw new AndroidConnectionChanged()
  }
  private startupStep<T>(work: () => Promise<T>) {
    const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(30000)])
    return waitForAndroidOperation(signal, work)
  }
  async start(frame: (frame: NativeFrame) => void, state: (state: string, failure?: 'timeout') => void) {
    try {
      this.check(); state('authorizing')
      if (this.temporary && (this.target.platform !== 'android' || this.target.state !== 'ready' || this.target.ambiguousIdentity ||
          this.target.key !== temporaryAndroidKey(this.target.transport === 'emulator', this.target.connectionId!))) throw new AndroidConnectionChanged()
      if (this.target.platform === 'android' && this.target.androidUsbSource !== undefined) {
        const selected = attachments.get(this.target.key)
        if (this.target.transport !== 'usb' || !selected || selected.id !== this.target.androidAttachment ||
            selected.temporary || this.target.androidUsbSource !== (selected.transportId === undefined ? 'direct' : 'adb'))
          throw new AndroidConnectionChanged()
        // Recheck before claiming a USB interface or starting authentication.
        await this.startupStep(() => androidSources('verify'))
        if (attachments.get(this.target.key) !== selected) throw new AndroidConnectionChanged()
      }
      this.acquiring = borrowAndroidAdb(androidAttachmentTarget(this.target), this.lifetime.signal, this.temporary)
      this.lease = await this.acquiring
      this.usbIdentity = usbBinding(this.target)
      this.check(); state('starting')
      const server = await this.startupStep(() => readFile(resolveResources('android/scrcpy-server')))
      this.check()
      this.lease.assertCurrent()
      const adb = this.mirrorAdb = new AndroidMirrorAdb(this.lease.adb, this.lifetime.signal,
        this.temporary ? this.lease.current : this.lease.live)
      const scid = randomInt(0x80000000).toString(16)
      const serverPath = this.pendingServerPath = `/data/local/tmp/scrcpy-plus-server-${scid}.jar`
      await this.startupStep(() => AdbScrcpyClient.pushServer(adb, new ReadableStream({
        start(controller) { controller.enqueue(server); controller.close() },
      }), serverPath))
      this.check()
      this.lease.assertCurrent()
      this.client = await this.startupStep(() => AdbScrcpyClient.start(adb, serverPath,
        new AdbScrcpyOptions3_3_3({ scid, video: true, audio: false, control: true,
          // The device-side cleanup process restores the previous charging policy on disconnect.
          stayAwake: true, cleanup: true, clipboardAutosync: false,
          // After a burst fills FrameGate, the default 10-second keyframe interval can
          // outlast a workflow's fresh-frame wait on a low-FPS emulator.
          videoCodecOptions: this.target.transport === 'emulator' ? 'i-frame-interval=1' : undefined,
          videoCodec: 'h264', ...androidPresets[this.preset], tunnelForward: true })).then(async client => {
        // The metadata read starts in Tango's constructor, including for a
        // late client returned while its sockets are being closed.
        void client.videoStream.catch(() => {})
        if (this.closed) { await client.close(); this.check() }
        return client
      }))
      this.check()
      const client = this.client
      const controller = client.controller
      if (this.usbIdentity && !this.temporary && controller?.setScreenPowerMode) {
        this.displayPower = new AndroidDisplayPower(action =>
          controller.setScreenPowerMode(action === 'off' ? AndroidScreenPowerMode.Off : AndroidScreenPowerMode.Normal))
      }
      void client.output.pipeTo(new WritableStream({ write: line => this.displayPower?.line(line) })).catch(() => {})
      const video = await this.startupStep(() => client.videoStream); this.check()
      this.pendingServerPath = undefined // The running scrcpy server unlinks its JAR.
      this.waitingForPaint = () => state('connected')
      this.firstFrameTimer = setTimeout(() => {
        if (this.closed || !this.waitingForPaint) return
        state('error', 'timeout')
        void this.close().catch(error => console.warn('Android first-frame cleanup failed', error))
      }, 10000)
      void (async () => {
        const stream = new H264Stream()
        let terminal = 'disconnected'
        try {
          for await (const packet of video.stream) {
            if (this.closed || this.usbDisconnected || (this.temporary && !this.lease?.current())) break
            const config = packet.type === 'configuration'
            const h264 = stream.inspect(packet.data)
            if (!h264) throw new Error('Android video packet exceeds the decode limit')
            const changed = h264.changed || !this.geometryEpoch
            if (changed) {
              // Tango updates its dimensions only for explicit configuration
              // packets. An in-band SPS applies to the following slices too.
              const size = h264.configuration && h264ParseConfiguration(h264.configuration)
              this.width = size?.croppedWidth ?? (video.width || video.metadata.width || 0)
              this.height = size?.croppedHeight ?? (video.height || video.metadata.height || 0)
              this.geometryEpoch = ++androidGeometryEpoch
            }
            frame({ width: this.width, height: this.height, data: packet.data, h264, timestamp: packet.type === 'data' ? Number(packet.pts ?? 0n) : 0,
              config, keyFrame: packet.type === 'data' && packet.keyframe === true, reset: changed, geometryEpoch: this.geometryEpoch })
          }
        } catch { terminal = 'error' }
        if (this.closed) return
        // The video stream can end while ADB and the control socket are
        // still live. close() synchronously fences queued temporary input,
        // including touch releases, before publishing the terminal state.
        if (this.temporary) void this.close().catch(error => console.warn('Temporary video cleanup failed', error))
        else {
          this.clearPaintDeadline()
          void this.restoreDisplayPower()
        }
        state(terminal)
      })()
    } catch (error) { await this.close(); throw error }
  }
  private clearPaintDeadline() {
    clearTimeout(this.firstFrameTimer)
    this.waitingForPaint = undefined
  }
  framePainted(epoch: number) {
    if (this.closed || this.usbDisconnected || !epoch || epoch !== this.geometryEpoch || (this.temporary && !this.lease?.current())) return
    this.lastPainted = epoch
    const connected = this.waitingForPaint
    this.clearPaintDeadline()
    connected?.()
  }
  get canInstallApks() { return !this.temporary && !this.closed && this.lease?.current() === true }
  get canReadSelection() {
    return this.target.platform === 'android' && this.target.transport === 'usb' && !this.target.ambiguousIdentity &&
      !this.closed && !!this.lease?.verifyAttachment && this.lease.current() && !this.usbDisconnected &&
      !!this.lastPainted && this.lastPainted === this.geometryEpoch
  }
  async readSelection(cancel: AbortSignal): Promise<Selection> {
    const lease = this.lease
    if (this.selection || !this.canReadSelection || !lease?.verifyAttachment) return { status: 'unavailable' }
    const epoch = this.geometryEpoch
    const signal = AbortSignal.any([cancel, this.lifetime.signal])
    const verify = lease.verifyAttachment
    const task = (async () => {
      const user = await apkUser(lease.adb, signal)
      const result = await readAndroidSelection(lease.adb, signal, verify)
      await waitForAndroidOperation(signal, verify)
      await apkUser(lease.adb, signal, user)
      signal.throwIfAborted()
      if (!this.canReadSelection || this.lease !== lease || epoch !== this.geometryEpoch) throw new AndroidConnectionChanged()
      return result
    })()
    this.selection = task
    try { return await task }
    finally { this.selection = undefined }
  }
  getInstallUser() {
    if (!this.canInstallApks || !this.lease) throw new Error('Android session unavailable')
    return apkUser(this.lease.adb, this.lifetime.signal)
  }
  installApk(filePath: string, expectedUser?: string, beforeDispatch?: () => void) {
    if (!this.canInstallApks || !this.lease) return Promise.reject(new Error('Android session unavailable'))
    const install = this.lease.installApk(filePath, () => {
      this.check()
      beforeDispatch?.()
    }, this.lifetime.signal, expectedUser, this.lease.assertCurrent)
    this.installs.add(install)
    return install.finally(() => this.installs.delete(install))
  }
  input(message: NativeMirrorInput, expectedGeometry: MirrorDisplay | undefined,
    signal?: AbortSignal, onDispatch?: () => void, mappedDown?: () => Promise<void>) {
    if (this.closed || !this.client?.controller) return Promise.reject(new Error('Android control unavailable'))
    if (this.temporary && !this.lease?.current()) return Promise.reject(new AndroidConnectionChanged())
    if (this.pendingInput >= 64 && message.type === 'touch' && message.action === 'move') return Promise.resolve()
    const release = message.type === 'touch' && message.action === 'up'
    if (release && this.releaseQueuedFor === this.touchGeneration) return Promise.resolve()
    if (this.pendingInput >= 128 && !release) return Promise.reject(new Error('Android input queue full'))
    if (message.type === 'touch' && message.action === 'down') this.touchGeneration++
    const generation = this.touchGeneration
    if (release) this.releaseQueuedFor = generation
    this.pendingInput++
    const task = this.inputTail.catch(() => {}).then(async () => {
      signal?.throwIfAborted()
      // Releases may outlive a rotation, but never their original transport.
      if (release) this.checkRelease()
      else this.check()
      if (mappedDown) {
        if (this.activeTouch || message.type !== 'touch' || message.action !== 'down')
          throw new DisplayChangedBeforeInput('Another Android gesture is active')
        await mappedDown()
        signal?.throwIfAborted()
        this.check()
      }
      if (signal && !release) this.lease!.assertCurrent()
      // Recheck after the backend queue. The new configuration can arrive
      // long before its first keyframe is drawn, even at the same dimensions.
      // A release still belongs to the original press.
      if (!release && !this.hasPaintedDisplay(expectedGeometry))
        throw new DisplayChangedBeforeInput('Android display geometry changed; capture a new frame')
      const controller = this.client!.controller!
      if (message.type === 'text') {
        onDispatch?.()
        // Scrcpy can inject short ASCII strings without replacing the phone clipboard.
        // Do not retry as a paste if a direct injection fails partway.
        if (message.androidDirect && /^[A-Za-z0-9 ]{1,64}$/.test(message.text)) {
          await controller.injectText(message.text)
        } else {
          await controller.setClipboard({ sequence: 0n, paste: true, content: message.text })
        }
      } else if (message.type === 'key') {
        onDispatch?.()
        try { await controller.injectKeyCode({ action: 0, keyCode: message.keyCode as AndroidKeyCode, repeat: 0, metaState: 0 }) }
        finally {
          this.checkRelease()
          await controller.injectKeyCode({ action: 1, keyCode: message.keyCode as AndroidKeyCode, repeat: 0, metaState: 0 })
        }
      } else {
        if (!this.width || !this.height) throw new Error('Android screen size unavailable')
        const touch = message.type === 'touch'
        if (touch && message.action !== 'down' && !this.activeTouch) return
        if (touch && message.action === 'move' && this.activeTouch!.epoch !== this.geometryEpoch)
          throw new DisplayChangedBeforeInput('Android display geometry changed during touch')
        const { x, y } = release ? this.activeTouch! : message
        const point = { pointerX: Math.min(this.width - 1, Math.round(x * this.width)),
          pointerY: Math.min(this.height - 1, Math.round(y * this.height)), videoWidth: this.width, videoHeight: this.height }
        onDispatch?.()
        if (message.type === 'touch') {
          if (release) this.activeTouch = undefined
          else this.activeTouch = { epoch: this.geometryEpoch, x, y }
          await controller.injectTouch({ ...point,
            action: message.action === 'down' ? 0 : message.action === 'up' ? 1 : 2,
            pointerId: -2n, pressure: message.action === 'up' ? 0 : 1, actionButton: 0, buttons: 0 })
        }
        else await controller.injectScroll({ ...point, scrollX: message.dx, scrollY: message.dy, buttons: 0 })
      }
    }).finally(() => { this.pendingInput--; if (release && this.releaseQueuedFor === generation) this.releaseQueuedFor = undefined })
    this.inputTail = task
    return task
  }
  close(): Promise<void> {
    if (this.closing) return this.closing
    this.closed = true
    this.clearPaintDeadline()
    this.closing = (async () => {
      this.lifetime.abort(new Error('Android session closed'))
      const restore = this.restoreDisplayPower()
      if (restore) await restore
      // Close partial startup sockets even before Tango returns a server client.
      let closeError: unknown
      try {
        await deadline(Promise.all([this.client?.close(), this.mirrorAdb?.close()]), () => {}, 2000)
      } catch (error) { closeError = error }
      const lease = this.lease || await this.acquiring?.catch(() => undefined)
      if (this.pendingServerPath && lease && !lease.usbDisconnected) {
        // A startup failure may be the first indication of a changed server.
        const safe = !lease.verifyAttachment || await lease.verifyAttachment().then(() => lease.current(), () => false)
        if (safe) await readAndroidShellOutput(lease.adb, `rm -f ${this.pendingServerPath}`, 4096, 1500)
          .then(() => { this.pendingServerPath = undefined },
            error => console.warn('Could not remove Android mirror server', error))
      }
      // Dropped packages clean up their device-side staging files over this lease.
      await Promise.allSettled([...this.installs, this.selection])
      await lease?.release()
      if (closeError && this.mirrorAdb?.hasOpenSockets) throw closeError
    })().catch(error => { this.closing = undefined; throw error })
    return this.closing
  }
}
