// SPDX-License-Identifier: MIT
import type { ClientOptions } from '../types'
import Connection from './Connection'
import Target from './Target'
import { ListForwardsCommand, type IForward } from './command/forward'
import { ListReversesCommand } from './command/reverse'
import { ListTargetsCommand, TrackTargetsCommand } from './command/targets'
import { getLastPid } from './util'

async function hostRequest<Result>(
  client: Client,
  Command: new (channel: Connection) => { execute(): Promise<Result> }
): Promise<Result> {
  const channel = await client.connection()
  return new Command(channel).execute()
}

export default class Client {
  readonly options: ClientOptions

  constructor(endpoint: ClientOptions = { port: 5037 }) {
    const { host = '127.0.0.1', port = 8710, bin = 'hdc' } = endpoint
    this.options = { host, port, bin }
  }

  connection(connectKey?: string) {
    return new Connection(this.options).connect(connectKey)
  }

  getTarget(connectKey: string) {
    if (typeof connectKey !== 'string' || /^[ \t\r\n\v\f]*$/.test(connectKey)) {
      throw new Error('connectKey is required')
    }
    return new Target(this, connectKey)
  }

  listTargets() {
    return hostRequest(this, ListTargetsCommand)
  }

  trackTargets() {
    return hostRequest(this, TrackTargetsCommand)
  }

  listForwards(): Promise<IForward[]> {
    return hostRequest(this, ListForwardsCommand)
  }

  listReverses(): Promise<IForward[]> {
    return hostRequest(this, ListReversesCommand)
  }

  async kill() {
    const pid = await getLastPid()
    if (!Number.isInteger(pid) || pid <= 0 || pid > 0x7fffffff) return
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // The server may already have exited.
    }
  }
}
