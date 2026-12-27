// SPDX-License-Identifier: MIT
import type { BeginTargetPoll } from './Tracker'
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

  connection(connectKey?: string, signal?: AbortSignal) {
    return new Connection(this.options).connect(connectKey, signal)
  }

  getTarget(connectKey: string) {
    if (typeof connectKey !== 'string' || /^[ \t\r\n\v\f]*$/.test(connectKey)) {
      throw new Error('connectKey is required')
    }
    return new Target(this, connectKey)
  }

  async listTargets(signal = AbortSignal.timeout(6_500)) {
    const channel = await this.connection(undefined, signal)
    const abort = () => channel.socket?.destroy(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    try {
      signal.throwIfAborted()
      const targets = await new ListTargetsCommand(channel).execute()
      signal.throwIfAborted()
      return targets
    } finally {
      signal.removeEventListener('abort', abort)
      channel.socket?.destroy()
    }
  }

  async trackTargets(beginPoll?: BeginTargetPoll) {
    const channel = await this.connection()
    return new TrackTargetsCommand(channel).execute(beginPoll)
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
