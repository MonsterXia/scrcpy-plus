import type { DeviceOperationContext } from '../../common/automation/deviceContext'
import { checkContext, MAX_IMAGE_BYTES, UnconfirmedProcessCleanup } from '../../common/automation/protocol'
import {
  DiagnosticStep,
  HarmonyTarget,
  HdcTarget,
  IpcInputKey,
  IpcScreencap,
} from 'common/types'
import { handleEvent, resolveResources } from 'share/main/lib/util'
import Hdc, { Client } from '@scrcpy-plus/hdc-client'
import log from 'share/common/log'
import os from 'node:os'
import process from 'node:process'
import { parseTargetParameters } from './hdc/parameters'
import { detectServerPort, hasServerGreeting, stopLocalHdcServer, type DeviceClient } from './hdc/serverPort'
import { runFiniteShell } from './hdc/finiteShell'
import { runHostCommand } from './hdc/hostCommand'
import * as shellHdc from './hdc/shell'
import * as base from './hdc/base'
import * as bundle from './hdc/bundle'
import * as port from './hdc/port'
import * as webview from './hdc/webview'
import * as uitest from './hdc/uitest'
import * as hilog from './hdc/hilog'
import fs from 'fs-extra'
import path from 'node:path'
import { getSettingsStore } from './store'
import { app } from 'electron'
import * as window from 'share/main/lib/window'
import childProcess from 'node:child_process'
import Emitter from '@scrcpy-plus/utilities/Emitter'

export const deviceEvents = new Emitter()

const logger = log('hdc')

const explicitPort = process.env.OHOS_HDC_SERVER_PORT
const configuredPort = parseInt(explicitPort || '8710', 10)
const defaultPort = Number.isNaN(configuredPort) ? 8710 : configuredPort
if (defaultPort < 1 || defaultPort > 65535) throw new RangeError('Invalid OHOS_HDC_SERVER_PORT')
let endpoint = { host: '127.0.0.1', port: defaultPort }
let endpointOwner: string | undefined
let removalRevision = 0
const removedAt = new Map<string, number>()
let inventorySequence = 0
let inventory: { endpoint: typeof endpoint; sequence: number; keys: Set<string> } | undefined
// Leave room within the cross-platform discovery budget for the target list.
const TRACKER_WAIT_MS = 5000
// Conservative budget for this small read only; not yet calibrated on devices.
const MEMORY_TIMEOUT_MS = 10_000
// Allow more headroom for RenderService work; still pending device calibration.
const SCREEN_TIMEOUT_MS = 15_000
// Separate conservative budgets for metadata reads, pending device calibration.
const PARAMETERS_TIMEOUT_MS = 10_000
const DEVICE_INFO_TIMEOUT_MS = 15_000
const KERNEL_TIMEOUT_MS = 10_000

const settingsStore = getSettingsStore()

let client: Client
type TargetTracker = Awaited<ReturnType<Client['trackTargets']>>
interface TargetSubscription {
  client: Client
  tracker?: TargetTracker
  ready: PromiseWithResolvers<void>
  retire(): void
}
let subscription: TargetSubscription | undefined
let resolving: Promise<void> | undefined

function retireTarget(key: string) {
  if (inventory?.endpoint === endpoint) inventory.keys.delete(key)
  removedAt.set(key, ++removalRevision)
  base.invalidateHdcTarget(key)
  hilog.invalidateHilog(key)
  deviceEvents.emit('remove', key)
}

// Both the tracker and manual refreshes own a ticket from the beginning
// of their list request. A late poll cannot retire a reconnected target or
// advance the tracker's comparison baseline past the newer observation.
function beginInventory() {
  const route = endpoint
  const sequence = ++inventorySequence
  const revision = removalRevision
  const isCurrent = () => route === endpoint
  const ownsTarget = (key: string) => isCurrent() && (removedAt.get(key) ?? 0) <= revision
  function publish(connectKeys: string[], onChange?: () => void) {
    const previous = inventory?.endpoint === route ? inventory : undefined
    if (!isCurrent() || (previous && previous.sequence > sequence)) return false
    const keys = new Set(connectKeys)
    const changed = previous ? previous.keys.size !== keys.size || [...keys].some(key => !previous.keys.has(key)) : keys.size > 0
    if (previous) {
      for (const key of previous.keys) {
        if (!keys.has(key) && ownsTarget(key)) retireTarget(key)
      }
    }
    inventory = { endpoint: route, sequence, keys }
    if (!onChange || changed) deviceEvents.emit('targets', connectKeys)
    if (changed) onChange?.()
    return true
  }
  return { route, isCurrent, ownsTarget, publish }
}

function subscribeToTargets(current: Client) {
  if (subscription?.client === current) return
  const attempt: TargetSubscription = { client: current, ready: Promise.withResolvers<void>(), retire }
  subscription = attempt
  function retire() {
    if (subscription !== attempt) return
    subscription = undefined
    attempt.ready.resolve()
    // A failed handshake also breaks continuity at a reused address.
    endpoint = { ...endpoint }
    base.invalidateHdcRoutes()
    hilog.invalidateHilog()
    deviceEvents.emit('trackerLost')
    attempt.tracker?.end()
  }
  const notify = () => setTimeout(() => {
    if (client === current) window.sendTo('main', 'changeTarget')
  }, 2000)
  let ordered = false
  void current.trackTargets(() => {
    ordered = true
    const query = beginInventory()
    return keys => {
      if (subscription !== attempt || !query.publish(keys, notify)) return false
      // Unlike 'targets', this includes unchanged tracker polls and excludes
      // manual list requests, so a refresh cannot trigger another refresh.
      deviceEvents.emit('trackerSnapshot', keys)
      return true
    }
  }).then(tracker => {
    if (subscription !== attempt) {
      tracker.end()
      return
    }
    attempt.tracker = tracker
    // Older clients report differences only. Ordered clients have already
    // reconciled the complete list, including removals first seen manually.
    if (!ordered) for (const event of ['add', 'remove'] as const) {
      tracker.on(event, (key: string) => {
        if (subscription !== attempt) return
        if (event === 'remove') retireTarget(key)
        else deviceEvents.emit(event, key)
        notify()
      })
    }
    tracker.on('error', retire)
    attempt.ready.resolve()
  }).catch(retire)
}

async function waitForTracker(attempt: TargetSubscription, signal?: AbortSignal) {
  // A caller can leave independently. A stalled handshake retires the shared
  // attempt so the next refresh can retry, and a late tracker will be closed.
  const cancelled = Promise.withResolvers<void>()
  const cancel = () => cancelled.resolve()
  const timer = setTimeout(attempt.retire, TRACKER_WAIT_MS)
  signal?.addEventListener('abort', cancel, { once: true })
  try { await Promise.race([attempt.ready.promise, cancelled.promise]) }
  finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

async function refreshConnection() {
  let owner: string | undefined
  const port = explicitPort
    ? defaultPort
    : (await detectServerPort(pid => { owner = pid })) ?? defaultPort
  const ownerChanged = owner !== undefined && (base.observeHdcDaemon?.(endpoint.host, port, owner) ||
    (endpointOwner !== undefined && owner !== endpointOwner))
  if (port !== endpoint.port || ownerChanged) {
    const route = { host: endpoint.host, port }
    const replacement = Hdc.createClient({ ...route, bin: client.options.bin })
    const previous = subscription
    subscription = undefined
    endpoint = route
    endpointOwner = owner
    client = replacement
    base.invalidateHdcRoutes()
    hilog.invalidateHilog()
    removedAt.clear()
    previous?.ready.resolve()
    previous?.tracker?.end()
    deviceEvents.emit('targets', [])
    deviceEvents.emit('serverChanged', port)
  } else if (owner !== undefined) {
    endpointOwner = owner
  }
  subscribeToTargets(client)
}

function ensureConnection() {
  return resolving ??= refreshConnection().finally(() => { resolving = undefined })
}

async function readTargets(includeUnavailable: boolean, signal?: AbortSignal): Promise<{
  targets: HdcTarget[]
  isCurrent(): boolean
  ownsTarget(key: string): boolean
}> {
  await ensureConnection()
  signal?.throwIfAborted()
  // The list uses a separate socket. Start it only once this tracker can
  // invalidate its generation if the daemon closes during a later write.
  const attempt = subscription
  if (attempt && !attempt.tracker) await waitForTracker(attempt, signal)
  signal?.throwIfAborted()
  if (!attempt?.tracker || subscription !== attempt) throw new Error('HDC tracker unavailable')
  const { route, isCurrent, ownsTarget, publish } = beginInventory()
  const source = client
  let connectKeys: string[]
  try {
    connectKeys = await source.listTargets(signal)
  } catch (error) {
    logger.error('Failed to list HDC targets', error)
    throw new Error('Failed to list HDC targets')
  }

  signal?.throwIfAborted()
  assertCurrentRoute(route, 'enumeration')
  connectKeys = connectKeys.filter(ownsTarget)
  if (!publish(connectKeys)) {
    // A newer poll is authoritative even if the older manual read returned
    // no devices. Do not let the stale absence close a running mirror.
    const latest = inventory?.keys
    if (!latest || latest.size !== new Set(connectKeys).size || connectKeys.some(key => !latest.has(key))) {
      throw new Error('HDC inventory changed during enumeration')
    }
  }
  if (connectKeys.length === 0) {
    logger.info('No HDC targets connected')
    return { targets: [], isCurrent, ownsTarget }
  }

  const parameters = await Promise.allSettled(connectKeys.map(async key => (
    parseTargetParameters(await runFiniteShell(key, 'param get', {
      ...route,
      timeoutMs: PARAMETERS_TIMEOUT_MS,
      signal,
    }))
  )))
  signal?.throwIfAborted()
  assertCurrentRoute(route, 'enumeration')
  const targets: HdcTarget[] = []
  let currentCount = 0
  for (const [index, reply] of parameters.entries()) {
    const key = connectKeys[index]
    if (!ownsTarget(key)) continue
    currentCount++
    if (reply.status === 'fulfilled') {
      targets.push({ ...describeTarget(key, reply.value), connectionGeneration: base.bindHdcRoute(key).generation })
    } else {
      logger.warn('Failed to read HDC target parameters', key, reply.reason)
      if (includeUnavailable) {
        targets.push({ key, name: key, ohosVersion: '', sdkVersion: '', state: 'unavailable' })
      }
    }
  }
  if (targets.length === 0 && currentCount > 0) {
    logger.warn('No HDC target parameters could be read', currentCount)
    throw new Error('No HDC target parameters could be read')
  }
  return { targets, isCurrent, ownsTarget }
}

// Probe the existing endpoint directly. A normal HDC client list can start HDC.
export async function diagnoseHdc(targets: HarmonyTarget[]): Promise<DiagnosticStep[]> {
  const route = endpoint
  if (!await hasServerGreeting(route.port) || endpoint !== route) {
    return [{ stage: 'hdc', result: 'hdcFailed' }]
  }
  const steps: DiagnosticStep[] = [{ stage: 'hdc', result: 'confirmed' }]
  if (!targets.length) steps.push({ stage: 'debug', result: 'noHdcDevice' })
  const probes = await Promise.all(targets.map(async ({ key, connectionGeneration }): Promise<DiagnosticStep> => {
    try {
      const selected = base.bindHdcRoute(key, connectionGeneration)
      const parameters = parseTargetParameters(await runFiniteShell(key, 'param get', {
        ...route, timeoutMs: 3500, signal: selected.signal,
      }))
      if (!Object.keys(parameters).length) throw new Error('Empty HDC parameter response')
      selected.assertCurrent()
      return { key, stage: 'debug', result: 'authorized' }
    } catch { return { key, stage: 'debug', result: 'debugFailed' } }
  }))
  assertCurrentRoute(route, 'diagnostics')
  return [...steps, ...probes]
}

export async function getHarmonyTargets(includeUnavailable = false): Promise<HdcTarget[]> {
  const snapshot = await readTargets(includeUnavailable)
  if (!snapshot.isCurrent()) throw new Error('HDC server changed during enumeration')
  return snapshot.targets.filter(({ key }) => snapshot.ownsTarget(key))
}

export function getHarmonyTargetSnapshot(signal?: AbortSignal) {
  return readTargets(true, signal)
}

function parameterString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function productBrand(parameters: Record<string, string>) {
  return parameterString(parameters['const.product.brand']) || parameterString(parameters['const.product.manufacturer']) || undefined
}

function describeTarget(key: string, parameters: Record<string, string>): HdcTarget {
  const rawVersion = parameters['const.product.software.version']
  const version = parameterString(rawVersion).split(/\s+/)
    .map(field => field.split('(', 1)[0])
    .find(field => /^\d+(?:\.\d+)+$/.test(field))
  if (!version) logger.warn('Missing or unrecognized software version', key, rawVersion)
  return {
    key,
    name: parameterString(parameters['const.product.name']) || key,
    model: parameterString(parameters['const.product.model']) || undefined,
    brand: productBrand(parameters),
    ohosVersion: version ?? '',
    sdkVersion: parameterString(parameters['const.ohos.apiversion']),
  }
}

function assertCurrentRoute(route: typeof endpoint, operation: string) {
  if (route !== endpoint) throw new Error(`HDC server changed during ${operation}`)
}
export function automationHostEndpoint() { return { bin: client.options.bin || 'hdc', ...endpoint } }
export function automationShell(key: string, command: string, context: { deadline: number; signal: AbortSignal }, selected: typeof endpoint) {
  return runFiniteShell(key, command, { ...selected, timeoutMs: Math.max(1,context.deadline-Date.now()), signal: context.signal })
}
export async function getHarmonyOverview(connectKey: string, context?: DeviceOperationContext, generation?: number) {
  if (context && context.deviceKey !== connectKey) throw new Error('Device context mismatch')
  const route = endpoint
  const selected = generation === undefined ? undefined : base.bindHdcRoute(connectKey, generation)
  async function read(command: string, timeoutMs: number, failure?: string) {
    assertCurrentRoute(route, 'overview')
    selected?.assertCurrent()
    const output = await (context
      ? context.shell(command)
      : runFiniteShell(connectKey, command, { ...route, timeoutMs, signal: selected?.signal }))
    assertCurrentRoute(route, 'overview')
    selected?.assertCurrent()
    if (failure && /^\s*(?:\[Fail\]|\[E\d{6}\]|error:)/im.test(output)) throw new Error(failure)
    return output
  }
  const parameters = parseTargetParameters(await read('param get', PARAMETERS_TIMEOUT_MS))
  const info = overviewFields(await read('SP_daemon -deviceinfo', DEVICE_INFO_TIMEOUT_MS, 'HDC device information command failed'))
  const kernel = await read('uname -a', KERNEL_TIMEOUT_MS, 'HDC device information command failed')
  const mem = overviewFields(await read('cat /proc/meminfo', MEMORY_TIMEOUT_MS, 'HDC memory command failed'))
  const screen = await read('hidumper -s RenderService -a screen', SCREEN_TIMEOUT_MS, 'HDC screen command failed')
  assertCurrentRoute(route, 'overview')

  const [kernelVersion] = kernel.trim().split('#', 1)
  const total = memoryBytes(mem.get('MemTotal'))
  const available = memoryBytes(mem.get('MemAvailable')) ?? memoryBytes(mem.get('MemFree'))
  return {
    name: parameters['const.product.name'],
    brand: productBrand(parameters),
    model: parameters['const.product.model'],
    abi: parameters['const.product.cpu.abilist'],
    serialNum: info.get('sn') ?? '',
    kernelVersion,
    processor: info.get('deviceTypeName') ?? '',
    memTotal: available !== undefined ? total ?? 0 : 0,
    memUsed: total !== undefined && available !== undefined ? Math.max(0, total - available) : 0,
    physicalResolution: /\bphysical screen resolution: (\d+x\d+)/.exec(screen)?.[1]
      ?? /\bphysical resolution=(\d+x\d+)/.exec(screen)?.[1]
      ?? '',
  }
}

function overviewFields(output: string) {
  const fields = new Map<string, string>()
  for (const line of output.split('\n')) {
    const colon = line.indexOf(':')
    if (colon < 1) continue
    const name = line.slice(0, colon).trim()
    if (!fields.has(name)) fields.set(name, line.slice(colon + 1).trim())
  }
  return fields
}

function memoryBytes(value: string | undefined) {
  const amount = value && /^(\d+)(?:\s*kB)?$/i.exec(value)?.[1]
  if (!amount) return
  const bytes = Number(amount) * 1024
  if (Number.isSafeInteger(bytes)) return bytes
}

const inputKey: IpcInputKey = async function (connectKey, keyCode, generation) {
  await uitest.inputSystemKey(connectKey, keyCode, generation)
}

const SNAPSHOT_TIMEOUT_MS = 30_000
const SNAPSHOT_CLEANUP_TIMEOUT_MS = 5000

function checkSnapshotOutput(output: string, phase: 'capture' | 'cleanup') {
  if (/^\s*(?:\[Fail\]|\[E\d{6}\]|error:)/im.test(output)) {
    throw new Error(`Snapshot ${phase} failed`)
  }
}

export async function captureDeviceJpeg(connectKey: string, context?: DeviceOperationContext) {
  if (context && context.deviceKey !== connectKey) throw new Error('Device context mismatch')
  const request = context ?? {
    clientId: 'desktop-snapshot',
    signal: new AbortController().signal,
    deadline: Date.now() + SNAPSHOT_TIMEOUT_MS,
  }
  checkContext(request)
  // Keep the original address across selection changes. A known replacement at
  // that address, or removal of this target, revokes permission to use it.
  const route = base.bindHdcRoute(connectKey)
  const authority = route.endpoint
  const transport = { ...request, signal: AbortSignal.any([request.signal, route.authoritySignal]) }
  const remote = `/data/local/tmp/scrcpy-plus-${crypto.randomUUID()}.jpeg`
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-plus-snapshot-'))
  const dest = path.join(directory, 'capture.jpeg')
  let dispatched = false
  let transferUnconfirmed = false
  let image: Buffer
  try {
    checkContext(request)
    route.assertAuthority()
    const output = await runFiniteShell(connectKey, `snapshot_display -i 0 -f ${remote}`, {
      ...authority,
      signal: transport.signal,
      timeoutMs: Math.max(1, request.deadline - Date.now()),
      onDispatch: () => { dispatched = true },
    })
    checkSnapshotOutput(output, 'capture')
    checkContext(request)
    route.assertAuthority()
    const transfer = await runHostCommand(authority, connectKey, ['file', 'recv', remote, dest], transport)
    route.assertAuthority()
    if (!context && !transfer.includes('finish')) throw new Error('Recv file failed')
    checkContext(request)
    if ((await fs.stat(dest)).size > MAX_IMAGE_BYTES) throw new Error('Snapshot exceeds 32 MiB')
    checkContext(request)
    const chunks: Buffer[] = []
    let size = 0
    // The inclusive end allows one extra byte to detect a file that grew after stat.
    for await (const chunk of fs.createReadStream(dest, { end: MAX_IMAGE_BYTES, signal: request.signal })) {
      checkContext(request)
      size += chunk.length
      if (size > MAX_IMAGE_BYTES) throw new Error('Snapshot exceeds 32 MiB')
      chunks.push(chunk)
    }
    checkContext(request)
    route.assertAuthority()
    image = Buffer.concat(chunks, size)
    if (image[0] !== 0xff || image[1] !== 0xd8 || image.at(-2) !== 0xff || image.at(-1) !== 0xd9)
      throw new Error('Device returned an incomplete JPEG')
  } catch (error) {
    if (error instanceof UnconfirmedProcessCleanup) {
      transferUnconfirmed = true
      logger.warn('Snapshot staging retained because the host transfer may still be running')
      throw error
    }
    checkContext(request)
    throw error
  } finally {
    if (!transferUnconfirmed) {
      await Promise.all([
        fs.remove(directory).catch(() => logger.warn('Failed to remove local snapshot staging directory')),
        dispatched && cleanRemote(),
      ])
    }
  }
  if (context) checkContext(context)
  return image

  async function cleanRemote() {
    if (!route.canCleanUp()) {
      logger.warn('Snapshot remote staging retained because its HDC route changed')
      return
    }
    try {
      const output = await runFiniteShell(connectKey, `rm -f ${remote}`, {
        ...authority, signal: route.authoritySignal, timeoutMs: SNAPSHOT_CLEANUP_TIMEOUT_MS,
      })
      checkSnapshotOutput(output, 'cleanup')
    } catch {
      logger.warn('Failed to remove remote snapshot staging file')
    }
  }
}
const screencap: IpcScreencap = async (key, generation) => {
  const selected = generation === undefined ? undefined : base.bindHdcRoute(key, generation)
  const jpeg = await captureDeviceJpeg(key)
  selected?.assertCurrent()
  return jpeg.toString('base64')
}

function configuredBinary() {
  const configured = settingsStore.get('hdcPath')
  if (configured === 'hdc') return { bin: configured }
  if (typeof configured === 'string' && configured.trim() && fs.existsSync(configured)) {
    return { bin: configured, directory: path.dirname(configured) }
  }
  const resource = os.platform() === 'win32' ? 'hdc/hdc.exe' : 'hdc/hdc'
  return { bin: resolveResources(resource) }
}

function openHdcCli() {
  const cwd = configuredBinary().directory ?? resolveResources('hdc')
  const child = os.platform() === 'darwin'
    ? childProcess.spawn('open', ['-a', 'Terminal', cwd], { stdio: 'ignore' })
    : childProcess.exec('start cmd', { cwd })
  child.once('error', error => logger.error('Failed to open HDC terminal', error))
  child.unref()
}

export async function init() {
  logger.info('init')
  client = Hdc.createClient({ ...endpoint, bin: configuredBinary().bin })
  let stopping = false
  let stopped = false
  app.on('will-quit', event => {
    if (event.defaultPrevented || stopped) return
    if (!stopping && (endpoint.port !== defaultPort || !settingsStore.get('killHdcWhenExit'))) return
    event.preventDefault()
    if (stopping) return
    stopping = true
    void stopLocalHdcServer(endpoint.port).then(confirmed => {
      if (confirmed) logger.info('Stopped local HDC')
      else logger.info('Skipped HDC shutdown without a matching local service')
    }).catch(error => logger.error('Failed to stop HDC', error)).finally(() => {
      stopped = true
      app.quit()
    })
  })
  const devices: DeviceClient = {
    get options() { return client.options },
    getTarget: key => client.getTarget(key),
  }
  base.init(devices)
  bundle.init(devices)
  shellHdc.init(devices)
  port.init(devices, base.bindHdcRoute)
  uitest.init(devices)
  hilog.init(devices)
  webview.init()

  handleEvent('getHarmonyTargets', getHarmonyTargets)
  handleEvent('getHarmonyOverview', getHarmonyOverview)
  handleEvent('inputKey', inputKey)
  handleEvent('screencap', screencap)
  handleEvent('openHdcCli', openHdcCli)
  await ensureConnection()
}
