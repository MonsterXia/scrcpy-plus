// SPDX-License-Identifier: MIT
import Command from '../Command'
import type Connection from '../Connection'

export async function openShell<T>(command: Command<T>, text: string): Promise<Connection> {
  try {
    await command.send('shell ' + text)
  } catch (error) {
    command.connection.end()
    throw error
  }
  return command.connection
}

export default class ShellCommand extends Command<Connection> {
  execute(text: string): Promise<Connection> {
    return openShell(this, text)
  }
}
