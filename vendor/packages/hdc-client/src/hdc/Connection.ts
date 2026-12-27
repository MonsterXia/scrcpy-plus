// SPDX-License-Identifier: MIT
import net, { type Socket } from 'node:net'
import { once } from 'node:events'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import Emitter from '@scrcpy-plus/utilities/Emitter'
import type { ClientOptions } from '../types'
import ChannelHandShake from './ChannelHandShake'

export class ChannelEOF extends Error {
  constructor() { super('ended') }
}
class ChannelClosed extends Error {
  constructor() { super('HDC channel closed') }
}

// Node's Readable.read() accepts counts up to 1 GiB.
const MAX_READ_BYTES = 2 ** 30

// Stay in readable mode. Interactive shell clients take over the raw socket
// after the handshake and must see all bytes following it.
function readBlock(socket: Socket, length: number): Promise<Buffer> {
  if (socket === undefined) return Promise.reject(new Error('HDC channel is not connected'))
  if (!Number.isSafeInteger(length) || length < 0 || length > MAX_READ_BYTES) {
    return Promise.reject(Object.assign(new RangeError('Invalid HDC byte count'), { code: 'ERR_OUT_OF_RANGE' }))
  }
  if (length === 0) return Promise.resolve(Buffer.alloc(0))
  if (socket?.errored) return Promise.reject(socket.errored)
  if (!socket || socket.readableEnded) return Promise.reject(new ChannelEOF())
  if (socket.destroyed) return Promise.reject(new ChannelClosed())

  return new Promise((resolve, reject) => {
    let remaining = length
    const parts: Buffer[] = []
    const cleanup = () => {
      socket.off('readable', collect)
      socket.off('end', eof)
      socket.off('close', closed)
      socket.off('error', failed)
    }
    const failed = (error: Error) => { cleanup(); reject(error) }
    const eof = () => failed(remaining === length ? new ChannelEOF() : new ChannelClosed())
    const closed = () => failed(new ChannelClosed())
    const collect = () => {
      while (remaining && socket.readableLength) {
        const part: Buffer | null = socket.read(Math.min(socket.readableLength, remaining))
        if (!part) break
        parts.push(part)
        remaining -= part.length
      }
      if (!remaining) {
        cleanup()
        resolve(parts.length === 1 ? parts[0] : Buffer.concat(parts, length))
      }
    }
    socket.on('readable', collect)
    socket.once('end', eof)
    socket.once('close', closed)
    socket.once('error', failed)
    collect()
  })
}

async function readFrame(socket: Socket) {
  const header = await readBlock(socket, 4)
  try { return await readBlock(socket, header.readUInt32BE(0)) }
  catch (error) {
    if (error instanceof ChannelEOF) throw new ChannelClosed()
    throw error
  }
}

export default class Connection extends Emitter {
  socket!: Socket
  private pendingRead = Promise.resolve()
  private attemptedStart = false
  private connecting = false

  constructor(public options: ClientOptions) { super() }

  async connect(connectKey?: string, signal = AbortSignal.timeout(10_000)): Promise<this> {
    if (this.connecting || (this.socket && !this.socket.destroyed)) throw new Error('HDC channel is already open')
    this.connecting = true
    try {
      await this.open(connectKey, signal).catch(async error => {
        signal.throwIfAborted()
        if (error.code !== 'ECONNREFUSED' || this.attemptedStart) throw error
        this.attemptedStart = true
        const { bin, port } = this.options
        await promisify(execFile)(bin!, ['start'], {
          env: { ...process.env, OHOS_HDC_SERVER_PORT: String(port) }, signal,
        })
        await this.open(connectKey, signal)
      })
      return this
    } finally {
      this.connecting = false
    }
  }

  private async open(connectKey: string | undefined, signal: AbortSignal) {
    signal.throwIfAborted()
    const socket = net.connect(this.options)
    this.socket = socket
    this.pendingRead = Promise.resolve()
    socket.setNoDelay(true)
    // A channel can sit idle between two requests. Node records the error
    // in socket.errored, which the next read checks.
    const ignoreIdleError = () => {}
    socket.on('error', ignoreIdleError)
    socket.once('close', () => socket.off('error', ignoreIdleError))
    socket.once('end', () => {
      if (this.socket === socket) this.socket = null!
    })
    const abort = () => socket.destroy(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    try {
      await once(socket, 'connect', { signal })
      const greeting = new ChannelHandShake()
      greeting.deserialize(await readFrame(socket))
      if (!greeting.banner.toString('utf8').startsWith('OHOS HDC')) throw new Error('Channel Hello failed')
      greeting.connectKey = connectKey ?? ''
      await this.send(greeting.serialize())
      signal.throwIfAborted()
    } catch (error) {
      socket.destroy()
      signal.throwIfAborted()
      throw error
    } finally {
      signal.removeEventListener('abort', abort)
    }
  }

  end() {
    this.socket?.end()
  }

  // Subclasses may acknowledge writes with a different result. send() waits
  // for completion and ignores that value.
  write(data: Buffer): Promise<unknown> {
    return new Promise((resolve, reject) => {
      this.socket.write(data, error => error ? reject(error) : resolve(null))
    })
  }

  async send(data: Buffer): Promise<void> {
    const frame = Buffer.allocUnsafe(4 + data.length)
    frame.writeUInt32BE(data.length, 0)
    data.copy(frame, 4)
    await this.write(frame)
  }

  // One reader owns both the length prefix and its payload; queued operations
  // retain the socket on which they were requested.
  private read<T>(reader: (socket: Socket) => Promise<T>): Promise<T> {
    const socket = this.socket
    const result = this.pendingRead.then(() => reader(socket))
    this.pendingRead = result.then(() => {}, () => {})
    return result
  }

  readBytes(length: number) { return this.read(socket => readBlock(socket, length)) }

  readValue(): Promise<Buffer> { return this.read(readFrame) }

  readAll(): Promise<Buffer> {
    return this.read(async socket => {
      const frames: Buffer[] = []
      try {
        for (;;) {
          const frame = await readFrame(socket)
          if (frame.length) frames.push(frame)
        }
      } catch (error) {
        if (!(error instanceof ChannelEOF)) throw error
      }
      return Buffer.concat(frames)
    })
  }
}
