// SPDX-License-Identifier: MIT
import { randomInt } from 'node:crypto'
import { connect, type Socket } from 'node:net'
import { FrameReader, InvalidUiTestFrame, packet } from './uiTestFrames'

type Reply = { sessionId: number; result: any }
type Request = {
  timer: ReturnType<typeof setTimeout>
  label: string
  resolve(reply: Reply): void
  reject(error: Error): void
}
type Message = { method: string; params?: { api?: string; [key: string]: unknown }; [key: string]: unknown }

class TransportError extends Error {
  readonly code = 'UITEST_TRANSPORT'
}

export default class UiTestConnection {
  socket!: Socket
  private readonly frames = new FrameReader()
  private readonly pending = new Map<number, Request>()
  private sequence = randomInt(0x7fffffff)
  private closed = false
  private opening?: { timer: ReturnType<typeof setTimeout>; reject(error: Error): void }
  private onClose?: () => void
  private onMessage?: (id: number, data: Buffer) => void

  setOnClose(callback: () => void) { this.onClose = callback }
  setOnMessage(callback: (id: number, data: Buffer) => void) { this.onMessage = callback }

  connect(port: number, timeout = 3000): Promise<null> {
    if (this.closed || this.socket) return Promise.reject(new TransportError('UITest connection unavailable'))
    return new Promise((resolve, reject) => {
      const socket = connect({ host: '127.0.0.1', port })
      this.socket = socket
      socket.setNoDelay(true)
      this.opening = { timer: setTimeout(() => this.retire('UITest connection timed out'), timeout), reject }
      socket.once('connect', () => {
        if (!this.opening) return
        clearTimeout(this.opening.timer)
        this.opening = undefined
        socket.on('data', this.onData)
        resolve(null)
      })
      socket.on('error', error => this.retire(error.message))
      socket.once('end', () => this.retire('UITest connection ended'))
      socket.once('close', () => this.end())
    })
  }

  sendMessage(message: Message, timeout = 10_000): Promise<Reply> {
    if (this.closed) return Promise.reject(new TransportError('UITest connection closed'))
    if (!Number.isFinite(timeout) || timeout <= 0 || timeout > 0x7fffffff) {
      return Promise.reject(new Error('Invalid UITest request timeout'))
    }
    const label = [message.method, message.params?.api]
      .filter(name => typeof name === 'string' && /^[\w.]{1,80}$/.test(name)).join('.') || 'request'
    const body = Buffer.from(JSON.stringify(message))
    const id = ++this.sequence
    if (id > 0xffffffff) {
      this.end()
      return Promise.reject(new Error('UITest request IDs exhausted'))
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.retire('UITest request timed out'), timeout)
      this.pending.set(id, { label, timer, resolve, reject })
      try {
        this.socket.write(packet(id, body))
      } catch (error) {
        this.retire(error instanceof Error ? error.message : String(error))
      }
    })
  }

  onData = (bytes: Buffer) => {
    if (this.closed) return
    try {
      this.frames.push(bytes, (id, body) => this.dispatch(id, body))
    } catch (error) {
      if (!(error instanceof InvalidUiTestFrame)) throw error
      this.retire(error.message)
    }
  }

  private dispatch(sessionId: number, body: Buffer) {
    const request = this.pending.get(sessionId)
    if (!request) {
      this.onMessage?.(sessionId, body)
      return
    }
    this.pending.delete(sessionId)
    clearTimeout(request.timer)
    let reply
    try { reply = JSON.parse(body.toString('utf8')) } catch { /* Binary RPC result. */ }
    if (reply == null) request.resolve({ sessionId, result: body })
    else if (reply.exception) request.reject(new Error(reply.exception.message))
    else request.resolve({ sessionId, result: reply.result })
  }

  end(): void { this.retire('UITest connection closed') }

  private retire(reason: string) {
    if (this.closed) return
    this.closed = true
    if (this.opening) {
      clearTimeout(this.opening.timer)
      this.opening.reject(new TransportError(reason))
      this.opening = undefined
    }
    for (const request of this.pending.values()) {
      clearTimeout(request.timer)
      request.reject(new TransportError(reason + ' [' + request.label + ']'))
    }
    this.pending.clear()
    this.frames.clear()
    this.socket?.destroy()
    this.onClose?.()
  }
}
