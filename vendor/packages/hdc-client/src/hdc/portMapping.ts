// SPDX-License-Identifier: MIT
import type Command from './Command'
import type { IForward } from './command/forward'

export function readPorts(list: string, reverse = false): IForward[] {
  const rows: IForward[] = []
  if (list.trim() === '[Empty]') return rows
  if (!list.trim()) throw new Error('Unconfirmed HDC port inventory')

  const direction = reverse ? 'Reverse' : 'Forward'
  for (const row of list.split(/\r?\n/)) {
    if (!row.trim()) continue
    const item = /^(\S+)\s+(\S+)\s+(\S+)\s+\[(Forward|Reverse)\]$/.exec(row.trim())
    if (!item) throw new Error('Invalid HDC port inventory')
    const [, target, source, destination, kind] = item
    if (kind !== direction) continue
    const [local, remote] = reverse ? [destination, source] : [source, destination]
    rows.push({ target, local, remote })
  }
  return rows
}

async function exchange(command: Command<unknown>, request: string, onDispatch?: () => void): Promise<string> {
  onDispatch?.()
  await command.send(request)
  return (await command.connection.readValue()).toString('utf8')
}

async function boundedExchange(command: Command<unknown>, request: string, timeoutMs: number, onDispatch?: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      exchange(command, request, onDispatch),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error('HDC port acknowledgement timed out')
          command.connection.socket?.destroy(error)
          reject(error)
        }, timeoutMs)
      }),
    ])
  } finally {
    clearTimeout(timer)
    command.connection.end?.()
  }
}

export async function listMappings(command: Command<unknown>, reverse: boolean): Promise<IForward[]> {
  return readPorts(await boundedExchange(command, 'fport ls', 10000), reverse)
}

export interface ForwardAcknowledgement {
  timeoutMs: number
  onReply: (confirmed: boolean) => void
}

export async function changeMapping(
  command: Command<unknown>,
  operation: 'fport' | 'rport' | 'fport rm',
  source: string,
  destination: string,
  onDispatch?: () => void,
  acknowledgement?: ForwardAcknowledgement,
): Promise<void> {
  const request = [operation, source, destination].join(' ')
  const reply = await boundedExchange(command, request, acknowledgement?.timeoutMs ?? 10000, onDispatch)
  const { accepted, rejected } = portAcknowledgement(reply, operation, source, destination)
  acknowledgement?.onReply(accepted || rejected)
  if (!accepted) throw new Error(reply || 'Unconfirmed HDC port operation')
}

export function portAcknowledgement(
  reply: string, operation: 'fport' | 'rport' | 'fport rm', source: string, destination: string,
) {
  const rejected = /^\s*(?:\[(?:Fail|E\d{6})\]|error:|failed\b)/im.test(reply)
  const text = reply.trim()
  const removed = `Remove forward ruler success, ruler:${source} ${destination}`
  const accepted = operation === 'fport rm'
    ? text === 'success' || text === removed || text === removed + '.'
    : /^(?:(?:Forwardport|Reverseport|fport|rport)\s+result:\s*)?[Oo][Kk][.!]?$/.test(text)
  return { accepted, rejected }
}
