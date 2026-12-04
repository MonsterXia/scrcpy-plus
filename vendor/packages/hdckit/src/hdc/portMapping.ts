// SPDX-License-Identifier: MIT
import type Command from './Command'
import type { IForward } from './command/forward'

export function readPorts(list: string, reverse = false): IForward[] {
  const rows: IForward[] = []
  if (list.includes('Empty')) return rows

  const direction = reverse ? 'Reverse' : 'Forward'
  for (const row of list.split('\n')) {
    if (!row.includes(direction)) continue
    const [target, source, destination] = row.split(/\s+/)
    const [local, remote] = reverse ? [destination, source] : [source, destination]
    rows.push({ target, local, remote })
  }
  return rows
}

async function exchange(command: Command<unknown>, request: string, onDispatch?: () => void): Promise<string> {
  try {
    onDispatch?.()
    await command.send(request)
  } catch (error) {
    command.connection.end()
    throw error
  }
  return (await command.connection.readValue()).toString('utf8')
}

export async function listMappings(command: Command<unknown>, reverse: boolean): Promise<IForward[]> {
  return readPorts(await exchange(command, 'fport ls'), reverse)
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
  const marker = operation === 'fport rm' ? 'success' : 'OK'
  if (!acknowledgement) {
    const reply = await exchange(command, request, onDispatch)
    if (!reply.includes(marker)) throw new Error(reply)
    return
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const reply = await Promise.race([
      exchange(command, request, onDispatch),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error('HDC control forward acknowledgement timed out')
          command.connection.socket?.destroy(error)
          reject(error)
        }, acknowledgement.timeoutMs)
      }),
    ])
    const rejected = /^\s*\[(?:Fail|E\d{6})\]/.test(reply)
    const accepted = !rejected && reply.includes(marker)
    acknowledgement.onReply(accepted || rejected)
    if (!accepted) throw new Error(reply)
  } finally {
    clearTimeout(timer)
    command.connection.end()
  }
}
