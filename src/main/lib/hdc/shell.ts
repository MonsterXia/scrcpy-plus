// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import type { Socket } from 'node:net'
import { StringDecoder } from 'node:string_decoder'
import type { IpcActivateHarmonyShell, IpcCreateShell, IpcKillShell, IpcWriteShell } from 'common/types'
import { handleEvent } from 'share/main/lib/util'
import { sendTo } from 'share/main/lib/window'
import type { DeviceClient } from './serverPort'

interface ShellChannel {
  socket: Socket
  send(data: Buffer): Promise<void>
}

const MAX_FRAME_BYTES = 16 * 1024 * 1024
const ADOPTION_TIMEOUT_MS = 15_000

// The HDC transport carries uint32-BE length-prefixed records, not TCP
// messages. Consume each byte once regardless of segmentation.
async function* outputFrames(socket: Socket) {
  const header = Buffer.allocUnsafe(4)
  let payload: Buffer | undefined
  let filled = 0
  for await (const chunk of socket as AsyncIterable<Buffer>) {
    let offset = 0
    while (offset < chunk.length) {
      const destination = payload ?? header
      const size = Math.min(destination.length - filled, chunk.length - offset)
      chunk.copy(destination, filled, offset, offset + size)
      offset += size
      filled += size
      if (filled !== destination.length) continue
      filled = 0
      if (payload) {
        payload = undefined
        yield destination
      } else {
        const bytes = header.readUInt32BE()
        if (bytes > MAX_FRAME_BYTES) throw new Error('Invalid HDC shell frame length')
        if (bytes > 0) payload = Buffer.allocUnsafe(bytes)
      }
    }
  }
  if (filled || payload) throw new Error('Incomplete HDC shell frame')
}

type ShellEvents = {
  output(id: string, text: string): void
  ended(id: string): void
}

function shellSessions(open: (key: string) => Promise<ShellChannel>, events: ShellEvents) {
  type Session = { channel: ShellChannel; socket: Socket; unclaimed?: ReturnType<typeof setTimeout> }
  const active = new Map<string, Session>()

  const kill: IpcKillShell = id => {
    const session = active.get(id)
    if (!session) return
    // Relinquish the handle before destroying the socket; buffered or late
    // device events must not be sent after an explicit close.
    active.delete(id)
    clearTimeout(session.unclaimed)
    session.socket.destroy()
  }

  async function relay(id: string, session: Session) {
    const decoder = new StringDecoder('utf8')
    try {
      for await (const frame of outputFrames(session.socket)) {
        if (active.get(id) !== session) return
        const text = decoder.write(frame)
        if (text) events.output(id, text)
      }
      if (active.get(id) === session) {
        const tail = decoder.end()
        if (tail) events.output(id, tail)
      }
    } finally {
      if (active.get(id) === session) {
        kill(id)
        events.ended(id)
      }
    }
  }

  const create: IpcCreateShell = async key => {
    const channel = await open(key)
    const socket = channel.socket
    if (!socket || socket.destroyed) throw new Error('HDC shell closed during startup')
    try {
      await channel.send(Buffer.from('shell'))
      if (socket.destroyed) throw new Error('HDC shell closed during startup')
    } catch (error) {
      socket.destroy()
      throw error
    }
    const id = `shell:${randomUUID()}`
    const session: Session = { channel, socket }
    active.set(id, session)
    session.unclaimed = setTimeout(() => kill(id), ADOPTION_TIMEOUT_MS)
    session.unclaimed.unref()
    return id
  }

  const activate: IpcActivateHarmonyShell = id => {
    const session = active.get(id)
    if (!session) throw new Error('HDC shell session is closed')
    if (!session.unclaimed) return
    // Invocation completion in the main process does not prove the renderer
    // has adopted its handle. The renderer explicitly enables output, also
    // releasing an EOF that arrived before the prompt could be displayed.
    clearTimeout(session.unclaimed)
    session.unclaimed = undefined
    void relay(id, session).catch(() => {})
  }

  const write: IpcWriteShell = async (id, input) => {
    const session = active.get(id)
    if (!session) throw new Error('HDC shell session is closed')
    const bytes = typeof input === 'string'
      ? Buffer.from(input, 'utf8')
      : Buffer.from(input.buffer, input.byteOffset, input.byteLength)
    await session.channel.send(bytes)
  }

  return { create, activate, write, kill }
}

export function init(devices: DeviceClient) {
  const sessions = shellSessions(
    async key => (await devices.getTarget(key)).transport(),
    {
      output: (id, text) => sendTo('main', 'shellData', id, text),
      ended: id => sendTo('main', 'shellEnded', id),
    },
  )
  handleEvent('createShell', sessions.create)
  handleEvent('activateHarmonyShell', sessions.activate)
  handleEvent('writeShell', sessions.write)
  handleEvent('killShell', sessions.kill)
}
