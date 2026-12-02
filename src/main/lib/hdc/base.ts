import type { DeviceOperationContext } from '../../../common/automation/deviceContext'
import type { DeviceClient } from './serverPort'
import isStr from 'licia/isStr'
import map from 'licia/map'
import trim from 'licia/trim'
import log from 'share/common/log'
import each from 'licia/each'
import { readProcessList } from './processList'
import singleton from 'licia/singleton'
import toNum from 'licia/toNum'
import getPort from 'licia/getPort'
import types from 'licia/types'
import { handleEvent } from 'share/main/lib/util'

const logger = log('hdcBase')

let client: DeviceClient

export const getPidNames = singleton(async (deviceId: string) => {
  const processes = await getProcesses(deviceId)
  const pidNames = {}
  each(processes, (process) => {
    pidNames[process.pid] = process.name
  })
  return pidNames
})

export async function shell(connectKey: string, cmd: string, context?: DeviceOperationContext): Promise<string>
export async function shell(
  connectKey: string,
  cmd: string[],
  context?: DeviceOperationContext
): Promise<string[]>
export async function shell(
  connectKey: string,
  cmd: string | string[],
  context?: DeviceOperationContext
): Promise<string | string[]> {
  if (context) {
    if (context.deviceKey !== connectKey) throw new Error('Device context mismatch')
    if (typeof cmd === 'string') return context.shell(cmd)
    const output: string[] = []
    for (const command of cmd) output.push(await context.shell(command))
    return output
  }
  logger.debug('shell', cmd)

  const target = await client.getTarget(connectKey)
  const cmds: string[] = isStr(cmd) ? [cmd] : cmd

  const connection = await target.shell(cmds.join('\necho "echo_separator"\n'))
  const output = (await connection.readAll()).toString()

  if (isStr(cmd)) {
    return trim(output)
  }

  return map(output.split('echo_separator'), (val) => trim(val))
}

export function getProcesses(deviceId: string, context?: DeviceOperationContext) {
  return readProcessList(command => shell(deviceId, command, context))
}

// GUI inspectors keep their forwards while open. A short-lived CLI read must
// never lend its own port to an inspector that can outlive the read.
const temporaryWebviewPorts = new Set<string>()

export async function reserveWebviewPort() {
  let port: number
  do { port = await getPort(undefined, '127.0.0.1') } while (temporaryWebviewPorts.has(`tcp:${port}`))
  const local = `tcp:${port}`
  temporaryWebviewPorts.add(local)
  return { port, local, release: () => temporaryWebviewPorts.delete(local) }
}

export async function forwardTcp(connectKey: string, remote: string) {
  const target = await client.getTarget(connectKey)
  const forwards = await target.listForwards()

  for (let i = 0, len = forwards.length; i < len; i++) {
    const forward = forwards[i]
    if (forward.remote === remote && !temporaryWebviewPorts.has(forward.local)) {
      return toNum(forward.local.replace('tcp:', ''))
    }
  }

  const lease = await reserveWebviewPort()
  try {
    await target.forward(lease.local, remote)
    return lease.port
  } finally { lease.release() }
}

export async function init(c: DeviceClient) {
  client = c

  handleEvent('getProcesses', getProcesses)
}

const targetStore: types.PlainObj<any> = {}

export function getTargetStore(connectKey: string, key: string, port?: number) {
  if (port !== undefined) connectKey = port + ':' + connectKey
  return targetStore[connectKey] && targetStore[connectKey][key]
}

export function setTargetStore(connectKey: string, key: string, value: any, port?: number) {
  if (port !== undefined) connectKey = port + ':' + connectKey
  if (!targetStore[connectKey]) {
    targetStore[connectKey] = {}
  }
  targetStore[connectKey][key] = value
}
