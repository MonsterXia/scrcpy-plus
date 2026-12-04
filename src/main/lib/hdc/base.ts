import type { DeviceOperationContext } from '../../../common/automation/deviceContext'
import getPort from 'licia/getPort'
import log from 'share/common/log'
import { handleEvent } from 'share/main/lib/util'
import { readProcessList } from './processList'
import type { DeviceClient } from './serverPort'

type PidNames = Record<string, string>
type TargetState = {
  values: Map<number | undefined, Map<string, unknown>>
  pidLookup?: Promise<PidNames>
  forwards: Map<string, Promise<number>>
}
type ServiceState = {
  options: DeviceClient['options'] | undefined
  host: string | undefined
  port: number | undefined
  generation: symbol
  targets: Map<string, TargetState>
}

const logger = log('hdcBase')
const batchDelimiter = 'echo_separator'
const pidSnapshotOwners = new WeakMap<object, { generation: symbol; target: string }>()
// These reservations are for host TCP ports shared by all HDC endpoints.
const reservedPorts = new Set<number>()

let client: DeviceClient
let service: ServiceState | undefined

function currentService(): ServiceState {
  // hdc.ts exposes the live client's options through a getter. A replacement
  // client can have the same host and port, so include the options identity.
  const options = client?.options
  const { host, port } = options ?? {}
  if (!service || service.options !== options || service.host !== host || service.port !== port) {
    service = { options, host, port, generation: Symbol(), targets: new Map() }
  }
  return service
}

function requireCurrentService(startedOn: ServiceState) {
  if (currentService() !== startedOn) throw new Error('HDC endpoint changed')
}

function targetState(service: ServiceState, connectKey: string): TargetState {
  let state = service.targets.get(connectKey)
  if (!state) {
    state = { values: new Map(), forwards: new Map() }
    service.targets.set(connectKey, state)
  }
  return state
}

export function getPidNames(deviceId: string): Promise<PidNames> {
  const service = currentService()
  const state = targetState(service, deviceId)
  state.pidLookup ??= getProcesses(deviceId).then(processes => {
    requireCurrentService(service)
    const names = Object.fromEntries(processes.map(({ pid, name }) => [pid, name]))
    pidSnapshotOwners.set(names, { generation: service.generation, target: deviceId })
    return names
  }).finally(() => {
    state.pidLookup = undefined
  })
  return state.pidLookup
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

export async function forwardTcp(connectKey: string, remote: string) {
  const service = currentService()
  const { forwards } = targetState(service, connectKey)
  const existing = forwards.get(remote)
  if (existing) return existing

  const request = openForward().finally(() => forwards.delete(remote))
  forwards.set(remote, request)
  return request

  async function openForward() {
    const target = await client.getTarget(connectKey)
    const mappings: { local: string; remote: string }[] = await target.listForwards()
    requireCurrentService(service)
    for (const mapping of mappings) {
      if (mapping.remote !== remote) continue
      const tcp = /^tcp:([0-9]+)$/.exec(mapping.local)
      if (!tcp) continue
      const port = Number(tcp[1])
      if (port > 0 && port <= 65535 && !reservedPorts.has(port)) return port
    }

    const lease = await reserveWebviewPort()
    try {
      requireCurrentService(service)
      await target.forward(lease.local, remote)
      requireCurrentService(service)
      return lease.port
    } finally {
      lease.release()
    }
  }
}

export async function init(c: DeviceClient) {
  client = c
  service = undefined
  handleEvent('getProcesses', getProcesses)
}

export function getTargetStore(connectKey: string, key: string, port?: number): any {
  return currentService().targets.get(connectKey)?.values.get(port)?.get(key)
}

export function setTargetStore(connectKey: string, key: string, value: unknown, port?: number) {
  const service = currentService()
  if (key === 'pidNames' && value && typeof value === 'object') {
    // The session publishes successful lookups after awaiting them. A late
    // publication must not seed a new service or another device's cache.
    const owner = pidSnapshotOwners.get(value)
    if (owner && (owner.generation !== service.generation || owner.target !== connectKey)) return
  }

  const { values } = targetState(service, connectKey)
  let entries = values.get(port)
  if (!entries) {
    entries = new Map()
    values.set(port, entries)
  }
  entries.set(key, value)
}
