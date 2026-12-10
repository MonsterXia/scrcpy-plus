// SPDX-License-Identifier: MIT
import type Command from './Command'

export function readTargets(reply: string): string[] {
  if (/^(?:Empty|\[Empty\]|notice: Empty inventory)$/.test(reply.trim())) return []
  if (!reply.trim()) throw new Error('Unconfirmed HDC target inventory')
  const keys = reply.match(/[^\n]+/g) ?? []
  if (keys.some(key => /^\s*(?:\[(?:Fail|Empty|E\d{6})\]|error:)/i.test(key)))
    throw new Error('HDC target inventory failed')
  return keys
}

export async function requestTargetList(command: Pick<Command<unknown>, 'send' | 'connection'>) {
  await command.send('list targets')
  const reply = await command.connection.readValue()
  return readTargets(reply.toString('utf8'))
}
