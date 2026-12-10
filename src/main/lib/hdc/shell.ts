// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto'
import type { Socket } from 'node:net'
import { StringDecoder } from 'node:string_decoder'
import { bindHdcRoute } from './base'
import { registerHarmonyToolHandler, type ToolDocument } from './toolDocument'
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

export function init(devices: DeviceClient) {
  type Session = {
    channel: ShellChannel; socket: Socket; owner: ToolDocument
    detach: () => void; unclaimed?: ReturnType<typeof setTimeout>
  }
  const active = new Map<string, Session>()

  const kill = (id: string) => {
    const session = active.get(id)
    if (!session) return
    // Relinquish the handle before destroying the socket; buffered or late
    // device events must not be sent after an explicit close.
    active.delete(id)
    clearTimeout(session.unclaimed)
    session.detach()
    session.socket.destroy()
  }

  async function relay(id: string, session: Session) {
    const decoder = new StringDecoder('utf8')
    try {
      for await (const frame of outputFrames(session.socket)) {
        if (active.get(id) !== session) return
        const text = decoder.write(frame)
        if (text) session.owner.send('shellData', id, text)
      }
      if (active.get(id) === session) {
        const tail = decoder.end()
        if (tail) session.owner.send('shellData', id, tail)
      }
    } finally {
      if (active.get(id) === session) {
        kill(id)
        session.owner.send('shellEnded', id)
      }
    }
  }

  registerHarmonyToolHandler('createShell', async (owner, key: string) => {
    const route = bindHdcRoute(key)
    const signal = AbortSignal.any([owner.signal, route.signal])
    signal.throwIfAborted()
    const channel = await (await devices.getTarget(key)).transport(signal)
    const socket = channel.socket
    if (!socket || socket.destroyed) throw new Error('HDC shell closed during startup')
    const id = `shell:${randomUUID()}`
    const abort = () => {
      if (active.has(id)) {
        kill(id)
        owner.send('shellEnded', id)
      } else socket.destroy()
    }
    signal.addEventListener('abort', abort, { once: true })
    const detach = () => signal.removeEventListener('abort', abort)
    try {
      signal.throwIfAborted()
      route.assertCurrent()
      await channel.send(Buffer.from('shell'))
      signal.throwIfAborted()
      if (socket.destroyed) throw new Error('HDC shell closed during startup')
    } catch (error) {
      detach()
      socket.destroy()
      throw error
    }
    const session: Session = { channel, socket, owner, detach }
    active.set(id, session)
    session.unclaimed = setTimeout(() => kill(id), ADOPTION_TIMEOUT_MS)
    session.unclaimed.unref()
    return id
  })

  registerHarmonyToolHandler('activateHarmonyShell', (owner, id: string) => {
    const session = active.get(id)
    if (session?.owner !== owner) throw new Error('HDC shell session is closed')
    if (!session.unclaimed) return
    // Invocation completion in the main process does not prove the renderer
    // has adopted its handle. The renderer explicitly enables output, also
    // releasing an EOF that arrived before the prompt could be displayed.
    clearTimeout(session.unclaimed)
    session.unclaimed = undefined
    void relay(id, session).catch(() => {})
  })

  registerHarmonyToolHandler('writeShell', async (owner, id: string, input: string | Uint8Array) => {
    const session = active.get(id)
    if (session?.owner !== owner) throw new Error('HDC shell session is closed')
    const bytes = typeof input === 'string'
      ? Buffer.from(input, 'utf8')
      : Buffer.from(input.buffer, input.byteOffset, input.byteLength)
    await session.channel.send(bytes)
  })
  registerHarmonyToolHandler('killShell', (owner, id: string) => {
    if (active.get(id)?.owner === owner) kill(id)
  })
}
