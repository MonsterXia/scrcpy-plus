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

export async function changeMapping(
  command: Command<unknown>,
  operation: 'fport' | 'rport' | 'fport rm',
  source: string,
  destination: string,
  onDispatch?: () => void
): Promise<void> {
  const reply = await exchange(command, [operation, source, destination].join(' '), onDispatch)
  const marker = operation === 'fport rm' ? 'success' : 'OK'
  if (!reply.includes(marker)) throw new Error(reply)
}
