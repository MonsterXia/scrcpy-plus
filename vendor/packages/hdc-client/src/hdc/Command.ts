// SPDX-License-Identifier: MIT
import type Connection from './Connection'

export default abstract class Command<T> {
  constructor(public connection: Connection) {}

  abstract execute(...args: any[]): Promise<T>

  send(text: string): Promise<void> {
    return this.connection.send(Buffer.from(text, 'utf8'))
  }
}
