import type { DeviceOperationContext } from '../../../common/automation/deviceContext'
import getPort from 'licia/getPort'
import log from 'share/common/log'
import { handleEvent } from 'share/main/lib/util'
import { readProcessList } from './processList'
import type { DeviceClient } from './serverPort'

type PidNames = Record<string, string>
type PidLifetime = { generation: symbol; lookup?: Promise<PidNames> }
type TargetState = {
  values: Map<number | undefined, Map<string, unknown>>
  pid: PidLifetime
  forwards: Map<string, Promise<number>>
}
type ServiceState = {
  options: DeviceClient['options'] | undefined
  host: string | undefined
  port: number | undefined
  generation: number
  lifetime?: AbortController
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
const latestRoute = new Map<string, number>()

function currentService(force = false): ServiceState {
  // hdc.ts exposes the live client's options through a getter. A replacement
  // client can have the same host and port, so include the options identity.
  const options = client?.options
  const { host, port } = options ?? {}
  if (force || !service || service.options !== options || service.host !== host || service.port !== port) {
    const previous = service
    service = { options, host, port, generation: ++nextGeneration, targets: new Map() }
    latestRoute.set(JSON.stringify([host, port]), service.generation)
    previous?.lifetime?.abort(new Error('HDC endpoint changed'))
  }
  return service
}

function requireCurrentService(startedOn: ServiceState) {
  if (currentService() !== startedOn) throw new Error('HDC endpoint changed')
}

export function invalidateHdcRoutes() {
  // The host calls this when continuity is lost without a distinct options object.
  currentService(true)
}

export function bindHdcRoute(connectKey: string) {
  const service = currentService()
  const { host, port, bin } = service.options ?? {}
  if (!host || port === undefined) throw new Error('HDC endpoint is unavailable')
  const endpoint = { host, port, bin: bin || 'hdc' }
  const assertCurrent = () => requireCurrentService(service)
  service.lifetime ??= new AbortController()
  return {
    endpoint,
    generation: service.generation,
    signal: service.lifetime.signal,
    assertCurrent,
    canCleanUp() {
      currentService()
      return latestRoute.get(JSON.stringify([host, port])) === service.generation
    },
    async shell(command: string) {
      assertCurrent()
      const output = await shell(connectKey, command)
      assertCurrent()
      return output
    },
    async forward(remote: string) {
      assertCurrent()
      const local = await forwardTcp(connectKey, remote)
      assertCurrent()
      return local
    },
  }
}

function targetState(service: ServiceState, connectKey: string): TargetState {
  let state = service.targets.get(connectKey)
  if (!state) {
    state = { values: new Map(), pid: { generation: Symbol() }, forwards: new Map() }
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
  const isCurrent = () => currentService() === service && state.pid.generation === generation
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
    if (state.pid !== pid) throw new Error('HDC device lifetime changed')
    const names = Object.fromEntries(processes.map(({ pid, name }) => [pid, name]))
    pidSnapshotOwners.set(names, pid)
    return names
  }).finally(() => {
    pid.lookup = undefined
  })
  return pid.lookup
}

export function shell(connectKey: string, cmd: string, context?: DeviceOperationContext): Promise<string>
export function shell(connectKey: string, cmd: string[], context?: DeviceOperationContext): Promise<string[]>
export async function shell(
  connectKey: string,
  cmd: string | string[],
  context?: DeviceOperationContext
): Promise<string | string[]> {
  if (context) {
    if (context.deviceKey !== connectKey) throw new Error('Device context mismatch')
    if (typeof cmd === 'string') return context.shell(cmd)

    const replies: string[] = []
    for (const command of cmd) replies.push(await context.shell(command))
    return replies
  }

  logger.debug('shell', cmd)
  const batched = typeof cmd !== 'string'
  // Public compatibility overload. Desktop batches execute in one device shell.
  const script = batched ? cmd.join('\necho "' + batchDelimiter + '"\n') : cmd

  // The desktop contract includes hdckit's daemon startup and transport errors.
  // Scoped callers supply their own finite command transport through the context.
  const target = await client.getTarget(connectKey)
  const channel = await target.shell(script)
  const reply = (await channel.readAll()).toString('utf8')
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

type UnconfirmedForward = {
  lease: Awaited<ReturnType<typeof reserveWebviewPort>>
  failure: unknown
}
const unconfirmedForwards = new Map<string, UnconfirmedForward>()

function resolveForward(authority: string, attempt: UnconfirmedForward) {
  if (unconfirmedForwards.get(authority) === attempt) unconfirmedForwards.delete(authority)
  attempt.lease.release()
}

export async function forwardTcp(connectKey: string, remote: string) {
  const service = currentService()
  const { forwards } = targetState(service, connectKey)
  const existing = forwards.get(remote)
  if (existing) return existing

  const request = openForward().finally(() => forwards.delete(remote))
  forwards.set(remote, request)
  return request

  async function openForward() {
    const authority = JSON.stringify([service.host, service.port, connectKey, remote])
    const target = await client.getTarget(connectKey)
    const mappings: { local: string; remote: string }[] = await target.listForwards()
    requireCurrentService(service)

    // Returning to an address can reconnect to the same daemon. Absence from
    // one listing is insufficient evidence that its outstanding write failed.
    const unconfirmed = unconfirmedForwards.get(authority)
    if (unconfirmed) {
      if (!mappings.some(row => row.local === unconfirmed.lease.local && row.remote === remote)) {
        throw unconfirmed.failure
      }
      resolveForward(authority, unconfirmed)
      return unconfirmed.lease.port
    }

    for (const mapping of mappings) {
      if (mapping.remote !== remote) continue
      const tcp = /^tcp:([0-9]+)$/.exec(mapping.local)
      if (!tcp) continue
      const port = Number(tcp[1])
      if (port > 0 && port <= 65535 && !reservedPorts.has(port)) return port
    }

    const lease = await reserveWebviewPort()
    let attempted = false
    try {
      requireCurrentService(service)
      const channel = await target.transport()
      try {
        requireCurrentService(service)
        const pending: UnconfirmedForward = { lease, failure: new Error('HDC forward is awaiting confirmation') }
        unconfirmedForwards.set(authority, pending)
        attempted = true
        let reply: string
        try {
          // Keep the existing hdckit request and acknowledgement contract, with
          // the write boundary separated from transport setup and readiness.
          await channel.send(Buffer.from('fport ' + lease.local + ' ' + remote))
          reply = (await channel.readValue()).toString('utf8')
        } catch (error) {
          pending.failure = error
          throw error
        }
        if (!reply.trim()) {
          pending.failure = new Error(reply)
          throw pending.failure
        }
        resolveForward(authority, pending)
        if (!reply.includes('OK')) throw new Error(reply)
        requireCurrentService(service)
        return lease.port
      } finally {
        channel.end()
      }
    } finally {
      if (!attempted) lease.release()
    }
  }
}

export async function init(c: DeviceClient) {
  client = c
  currentService(true)
  handleEvent('getProcesses', getProcesses)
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
