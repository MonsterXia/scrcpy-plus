// SPDX-License-Identifier: MIT
import type Command from './Command'

export function readTargets(reply: string): string[] {
  // Historic hosts report Empty inside a status line. All other nonempty
  // LF-delimited fields are opaque connect keys, including spaces and CR.
  if (reply.includes('Empty')) return []
  return reply.match(/[^\n]+/g) ?? []
}

export async function requestTargetList(command: Pick<Command<unknown>, 'send' | 'connection'>) {
  await command.send('list targets')
  const reply = await command.connection.readValue()
  return readTargets(reply.toString('utf8'))
}
