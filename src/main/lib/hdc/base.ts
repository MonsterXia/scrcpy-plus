import type { DeviceOperationContext } from '../../../common/automation/deviceContext'
import type { AppCatalogQuery } from 'common/types'
import getPort from '@scrcpy-plus/utilities/getPort'
import log from 'share/common/log'
import { handleEvent } from 'share/main/lib/util'
import { readProcessList } from './processList'
import type { DeviceClient } from './serverPort'

type PidNames = Record<string, string>
type PidLifetime = { generation: symbol; lookup?: Promise<PidNames> }
type TargetState = {
  generation: number
  lifetime: AbortController
  values: Map<number | undefined, Map<string, unknown>>
  pid: PidLifetime
  forwards: Map<string, DesktopForward>
}
type ServiceState = {
  options: DeviceClient['options'] | undefined
  host: string | undefined
  port: number | undefined
  authority: AbortController
  lifetime: AbortController
  targets: Map<string, TargetState>
}

const logger = log('hdcBase')
const batchDelimiter = 'echo_separator'
const pidSnapshotOwners = new WeakMap<object, PidLifetime>()
// These reservations are for host TCP ports shared by all HDC endpoints.
const reservedPorts = new Set<number>()

let client: DeviceClient
let service: ServiceState | undefined

let nextGeneration = 0
const endpointOwners = new Map<string, AbortController>()
const daemonIdentities = new Map<string, { identity: string; revision: number }>()

const endpointAddress = (host?: string, port?: number) => JSON.stringify([host, port])

export function observeHdcDaemon(host: string, port: number, identity: string) {
  const address = endpointAddress(host, port)
  const previous = daemonIdentities.get(address)
  if (previous?.identity === identity) return false
  const revision = (previous?.revision ?? -1) + 1
  daemonIdentities.set(address, { identity, revision })
  if (!previous) return false
  for (const [key, attempt] of unconfirmedForwards) {
    if (attempt.address === address && attempt.revision < revision) resolveForward(key, attempt)
  }
  return true
}

export class HdcConnectionChanged extends Error {}

function currentService(force = false): ServiceState {
  // hdc.ts exposes the live client's options through a getter. A replacement
  // client can have the same host and port, so include the options identity.
  const options = client?.options
  const { host, port } = options ?? {}
  if (force || !service || service.options !== options || service.host !== host || service.port !== port) {
    const previous = service
    const address = endpointAddress(host, port)
    const priorOwner = endpointOwners.get(address)
    const authority = new AbortController()
    service = { options, host, port, authority, lifetime: new AbortController(), targets: new Map() }
    endpointOwners.set(address, authority)
    const changed = new HdcConnectionChanged('HDC endpoint changed')
    priorOwner?.abort(changed)
    previous?.lifetime.abort(changed)
  }
  return service
}

function requireCurrentService(startedOn: ServiceState) {
  if (currentService() !== startedOn) throw new HdcConnectionChanged('HDC endpoint changed')
}

export function invalidateHdcRoutes() {
  // The host calls this when continuity is lost without a distinct options object.
  currentService(true)
}

export function invalidateHdcTarget(connectKey: string) {
  const { targets } = currentService()
  const target = targets.get(connectKey)
  targets.delete(connectKey)
  target?.lifetime.abort(new HdcConnectionChanged('HDC device lifetime changed'))
}

export function bindHdcRoute(connectKey: string, expectedGeneration?: number, beforeDispatch?: () => void) {
  const service = currentService()
  const { host, port, bin } = service.options ?? {}
  if (!host || port === undefined) throw new Error('HDC endpoint is unavailable')
  const endpoint = { host, port, bin: bin || 'hdc' }
  const address = endpointAddress(host, port)
  const daemonRevision = daemonIdentities.get(address)?.revision ?? 0
  const target = targetState(service, connectKey)
  if (expectedGeneration !== undefined && expectedGeneration !== target.generation) {
    throw new HdcConnectionChanged('HDC device lifetime changed')
  }
  const targetSignal = target.lifetime.signal
  const authoritySignal = AbortSignal.any([service.authority.signal, targetSignal])
  const assertCurrent = () => {
    requireCurrentService(service)
    targetSignal.throwIfAborted()
  }
  function assertAuthority() {
    currentService()
    authoritySignal.throwIfAborted()
  }
  return {
    endpoint,
    generation: target.generation,
    signal: AbortSignal.any([service.lifetime.signal, targetSignal]),
    authoritySignal,
    assertCurrent,
    assertAuthority,
    canCleanUp() {
      currentService()
      return !authoritySignal.aborted
    },
    daemonReplaced: () => (daemonIdentities.get(address)?.revision ?? 0) > daemonRevision,
    async shell(command: string, cancellation?: AbortSignal, sensitive = false) {
      assertCurrent()
      cancellation?.throwIfAborted()
      const output = await shell(connectKey, command, undefined, beforeDispatch, cancellation, sensitive)
      assertCurrent()
      cancellation?.throwIfAborted()
      return output
    },
    async forward(remote: string) {
      assertCurrent()
      const lease = await forwardTcp(connectKey, remote)
      try { assertCurrent(); return lease }
      catch (error) { await lease.release().catch(() => {}); throw error }
    },
  }
}

function targetState(service: ServiceState, connectKey: string): TargetState {
  let state = service.targets.get(connectKey)
  if (!state) {
    state = {
      generation: ++nextGeneration, lifetime: new AbortController(),
      values: new Map(), pid: { generation: Symbol() }, forwards: new Map(),
    }
    service.targets.set(connectKey, state)
  }
  return state
}

function clearPidNames(state: TargetState, generation = state.pid.generation) {
  state.pid = { generation }
  state.values.get(undefined)?.delete('pidNames')
}

export function invalidatePidNames(deviceId?: string) {
  const { targets } = currentService()
  if (deviceId === undefined) {
    for (const state of targets.values()) clearPidNames(state, Symbol())
  } else {
    const state = targets.get(deviceId)
    if (state) clearPidNames(state, Symbol())
  }
}

export function bindPidNameLifetime(deviceId: string) {
  const service = currentService()
  const state = targetState(service, deviceId)
  const generation = state.pid.generation
  const isCurrent = () => currentService() === service &&
    !state.lifetime.signal.aborted && state.pid.generation === generation
  return {
    isCurrent,
    invalidate() {
      if (isCurrent()) clearPidNames(state)
    },
  }
}

export function getPidNames(deviceId: string): Promise<PidNames> {
  const service = currentService()
  const state = targetState(service, deviceId)
  const pid = state.pid
  pid.lookup ??= getProcesses(deviceId).then(processes => {
    requireCurrentService(service)
    state.lifetime.signal.throwIfAborted()
    if (state.pid !== pid) throw new Error('HDC device lifetime changed')
    const names = Object.fromEntries(processes.map(({ pid, name }) => [pid, name]))
    pidSnapshotOwners.set(names, pid)
    return names
  }).finally(() => {
    pid.lookup = undefined
  })
  return pid.lookup
}

export function shell(connectKey: string, cmd: string, context?: DeviceOperationContext, beforeDispatch?: () => void, cancellation?: AbortSignal, sensitive?: boolean): Promise<string>
export function shell(connectKey: string, cmd: string[], context?: DeviceOperationContext): Promise<string[]>
export async function shell(
  connectKey: string,
  cmd: string | string[],
  context?: DeviceOperationContext,
  beforeDispatch?: () => void,
  cancellation?: AbortSignal,
  sensitive = false,
): Promise<string | string[]> {
  if (context) {
    if (context.deviceKey !== connectKey) throw new Error('Device context mismatch')
    if (typeof cmd === 'string') return context.shell(cmd)

    const replies: string[] = []
    for (const command of cmd) replies.push(await context.shell(command))
    return replies
  }

  if (!sensitive) logger.debug('shell', cmd)
  const batched = typeof cmd !== 'string'
  // Public compatibility overload. Desktop batches execute in one device shell.
  const script = batched ? cmd.join('\necho "' + batchDelimiter + '"\n') : cmd

  // The desktop contract includes the HDC client's daemon startup and transport errors.
  // Scoped callers supply their own finite command transport through the context.
  const startedOn = currentService()
  const { lifetime } = targetState(startedOn, connectKey)
  const assertCurrent = () => {
    requireCurrentService(startedOn)
    lifetime.signal.throwIfAborted()
    cancellation?.throwIfAborted()
    beforeDispatch?.()
  }
  const target = await client.getTarget(connectKey)
  const signals = [startedOn.lifetime.signal, lifetime.signal, AbortSignal.timeout(15000)]
  if (cancellation) signals.push(cancellation)
  const signal = AbortSignal.any(signals)
  if (cancellation) signal.throwIfAborted()
  const channel = await target.shell(script, assertCurrent, signal)
  const reply = (await finiteReply(channel, () => channel.readAll(), signal)).toString('utf8')
  return batched ? reply.split(batchDelimiter).map(part => part.trim()) : reply.trim()
}

export function getProcesses(deviceId: string, context?: DeviceOperationContext) {
  return readProcessList(command => shell(deviceId, command, context))
}

export async function reserveWebviewPort() {
  let port = await getPort(undefined, '127.0.0.1')
  while (reservedPorts.has(port)) port = await getPort(undefined, '127.0.0.1')
  reservedPorts.add(port)
  let released = false
  return {
    port,
    local: 'tcp:' + port,
    release() {
      if (released) return false
      released = true
      return reservedPorts.delete(port)
    },
  }
}

async function finiteReply<T>(
  channel: { socket?: { destroy(error?: Error): void }; end?(): void },
  work: () => Promise<T>,
  signal: AbortSignal,
) {
  const cancellation = Promise.withResolvers<never>()
  const abort = () => {
    channel.socket?.destroy(signal.reason)
    cancellation.reject(signal.reason)
  }
  signal.addEventListener('abort', abort, { once: true })
  try {
    signal.throwIfAborted()
    return await Promise.race([work(), cancellation.promise])
  } finally {
    signal.removeEventListener('abort', abort)
    channel.end?.()
  }
}

type UnconfirmedForward = {
  address: string
  revision: number
  owner: AbortSignal
  confirmed: boolean
  lease: Awaited<ReturnType<typeof reserveWebviewPort>>
  failure: unknown
}
type DesktopForward = {
  references: number
  resource: Promise<{ port: number; remove?(): Promise<void> }>
  closing?: Promise<void>
}
interface WebviewPortLease { port: number; release(): Promise<void> }
const unconfirmedForwards = new Map<string, UnconfirmedForward>()

function resolveForward(authority: string, attempt: UnconfirmedForward) {
  if (unconfirmedForwards.get(authority) === attempt) unconfirmedForwards.delete(authority)
  attempt.lease.release()
}

export async function forwardTcp(connectKey: string, remote: string): Promise<WebviewPortLease> {
  const service = currentService()
  const { forwards, lifetime } = targetState(service, connectKey)
  const address = endpointAddress(service.host, service.port)
  const revision = daemonIdentities.get(address)?.revision ?? 0
  const replaced = () => (daemonIdentities.get(address)?.revision ?? 0) > revision
  const authoritySignal = AbortSignal.any([service.authority.signal, lifetime.signal])
  const assertCurrent = () => {
    requireCurrentService(service)
    authoritySignal.throwIfAborted()
  }
  let entry = forwards.get(remote)
  if (entry?.closing) {
    await entry.closing.catch(() => {})
    assertCurrent()
    return forwardTcp(connectKey, remote)
  }
  if (!entry) {
    entry = { references: 0, resource: openForward() }
    forwards.set(remote, entry)
  }
  const owned = entry
  let released = false
  owned.references++
  try {
    const resource = await owned.resource
    return { port: resource.port, async release() {
      if (released) return
      released = true
      if (--owned.references) return
      owned.closing = Promise.resolve().then(() => resource.remove?.()).finally(() => {
        if (forwards.get(remote) === owned) forwards.delete(remote)
      })
      await owned.closing
    } }
  } catch (error) {
    if (forwards.get(remote) === owned) forwards.delete(remote)
    throw error
  }

  async function openForward() {
    const authority = JSON.stringify([service.host, service.port, connectKey, remote])
    const target = await client.getTarget(connectKey)
    assertCurrent()
    const mappings: { local: string; remote: string }[] = await target.listForwards()
    assertCurrent()

    // Returning to an address can reconnect to the same daemon. Absence from
    // one listing is insufficient evidence that its outstanding write failed.
    const unconfirmed = unconfirmedForwards.get(authority)
    if (unconfirmed) {
      if (unconfirmed.owner.aborted) throw unconfirmed.failure
      if (mappings.some(row => row.local === unconfirmed.lease.local && row.remote === remote)) {
        unconfirmed.confirmed = true
        return ownedResource(unconfirmed)
      }
      if (!unconfirmed.confirmed) throw unconfirmed.failure
      resolveForward(authority, unconfirmed)
    }

    for (const mapping of mappings) {
      if (mapping.remote !== remote) continue
      const tcp = /^tcp:([0-9]+)$/.exec(mapping.local)
      if (!tcp) continue
      const port = Number(tcp[1])
      if (port > 0 && port <= 65535 && !reservedPorts.has(port)) return { port }
    }

    const lease = await reserveWebviewPort()
    let attempted = false
    try {
      assertCurrent()
      const channel = await target.transport()
      try { assertCurrent() } catch (error) { channel.end(); throw error }
      const pending: UnconfirmedForward = { address, revision, owner: authoritySignal, lease,
        confirmed: false, failure: new Error('HDC forward is awaiting confirmation') }
      unconfirmedForwards.set(authority, pending)
      attempted = true
      let reply: string
      try {
        reply = await finiteReply(channel, async () => {
          await channel.send(Buffer.from('fport ' + lease.local + ' ' + remote))
          return (await channel.readValue()).toString('utf8')
        }, AbortSignal.timeout(10000))
      } catch (error) {
        pending.failure = error
        throw error
      }
      if (/^\s*(?:\[(?:Fail|E\d{6})\]|error:|failed\b)/im.test(reply)) {
        resolveForward(authority, pending)
        throw new Error(reply)
      }
      if (!/^(?:(?:forwardport|fport)\s+result:\s*)?OK[.!]?$/i.test(reply.trim()))
        throw pending.failure
      pending.confirmed = true
      const resource = ownedResource(pending)
      try { assertCurrent(); return resource }
      catch (error) { await resource.remove().catch(() => {}); throw error }
    } finally {
      if (!attempted) lease.release()
    }

    function ownedResource(attempt: UnconfirmedForward) {
      return { port: attempt.lease.port, async remove() {
        if (replaced()) { resolveForward(authority, attempt); return }
        authoritySignal.throwIfAborted()
        const rows = await target.listForwards()
        authoritySignal.throwIfAborted()
        const records = rows.filter(row => row.local === attempt.lease.local)
        if (records.length > 1 || records.some(row => row.remote !== remote))
          throw new Error('HDC WebView forward ownership changed')
        if (records.length === 1)
          await target.removeForward(attempt.lease.local, remote, () => authoritySignal.throwIfAborted())
        authoritySignal.throwIfAborted()
        resolveForward(authority, attempt)
      } }
    }
  }
}

export function init(c: DeviceClient) {
  client = c
  currentService(true)
  handleEvent('getProcesses', async (key: string, query?: AppCatalogQuery) => {
    if (typeof query?.connectionGeneration !== 'number') throw new Error('HarmonyOS app device scope is unavailable')
    const route = bindHdcRoute(key, query.connectionGeneration)
    const rows = await readProcessList(route.shell)
    route.assertCurrent()
    return { rows, scope: { platform: 'harmony', connectionGeneration: route.generation } }
  })
}

export function getTargetStore(connectKey: string, key: string, port?: number): any {
  return currentService().targets.get(connectKey)?.values.get(port)?.get(key)
}

export function setTargetStore(connectKey: string, key: string, value: unknown, port?: number) {
  const state = targetState(currentService(), connectKey)
  if (key === 'pidNames' && value && typeof value === 'object') {
    // The session publishes successful lookups after awaiting them. A late
    // publication must not seed a new service or another device's cache.
    const owner = pidSnapshotOwners.get(value)
    if (owner && owner !== state.pid) return
  }

  const { values } = state
  let entries = values.get(port)
  if (!entries) {
    entries = new Map()
    values.set(port, entries)
  }
  entries.set(key, value)
}
