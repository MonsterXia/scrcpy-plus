// SPDX-License-Identifier: MIT
import Emitter from '@scrcpy-plus/utilities/Emitter'
import type { Socket } from 'node:net'
import type Command from './Command'
import { requestTargetList } from './targetList'

// The owner can order a poll against other sources of target inventories.
// A superseded reply must not become the baseline for the next difference.
export type BeginTargetPoll = () => (snapshot: string[]) => boolean

export default class Tracker extends Emitter {
  static async start(command: Command<Tracker>, beginPoll?: BeginTargetPoll): Promise<Tracker> {
    // Poll only after the host accepted the write that keeps this channel open.
    await command.send('alive')
    return new Tracker(command, beginPoll)
  }

  private previous: string[] = []
  private stopped = false
  private timer?: ReturnType<typeof setTimeout>
  private readonly socket: Socket

  constructor(private readonly command: Command<Tracker>, private readonly beginPoll?: BeginTargetPoll) {
    super()
    // Connection clears its socket on peer FIN. Keep the handle used to
    // subscribe so that we can detach even after that happens.
    this.socket = command.connection.socket
    this.socket.on('end', this.onEnd)
    this.socket.on('error', this.onError)
    this.socket.on('close', this.onEnd)
    void this.poll()
  }

  private onError = (error: Error) => this.fail(error)
  private onEnd = () => this.fail(new Error('Connection closed'))

  end() {
    if (this.stopped) return
    this.stopped = true
    clearTimeout(this.timer)
    this.socket.off('end', this.onEnd)
    this.socket.off('error', this.onError)
    this.socket.off('close', this.onEnd)
    this.command.connection.end()
    this.socket.destroy()
  }

  private fail(error: unknown) {
    if (this.stopped) return
    this.end()
    this.emit('error', error)
  }

  private async poll() {
    try {
      const accept = this.beginPoll?.()
      const snapshot = await requestTargetList(this.command)
      if (this.stopped) return
      if (accept && !accept(snapshot)) {
        if (!this.stopped) this.timer = setTimeout(() => this.poll(), 1000)
        return
      }
      // Sets answer membership questions; arrays retain wire order and
      // multiplicity for add/remove callbacks.
      const before = new Set(this.previous)
      const after = new Set(snapshot)
      for (const key of snapshot) {
        if (!before.has(key)) this.emit('add', key)
      }
      for (const key of this.previous) {
        if (!after.has(key)) this.emit('remove', key)
      }
      this.previous = snapshot
      if (!this.stopped) this.timer = setTimeout(() => this.poll(), 1000)
    } catch (error) {
      this.fail(error)
    }
  }
}
