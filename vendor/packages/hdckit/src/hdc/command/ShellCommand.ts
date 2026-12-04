// SPDX-License-Identifier: MIT
import Command from '../Command'
import type Connection from '../Connection'

export async function openShell<T>(command: Command<T>, text: string, beforeDispatch?: () => void): Promise<Connection> {
  try {
    // Target readiness and the command channel handshake have completed.
    beforeDispatch?.()
    await command.send('shell ' + text)
  } catch (error) {
    command.connection.end()
    throw error
  }
  return command.connection
}

export default class ShellCommand extends Command<Connection> {
  execute(text: string, beforeDispatch?: () => void): Promise<Connection> {
    return openShell(this, text, beforeDispatch)
  }
}
