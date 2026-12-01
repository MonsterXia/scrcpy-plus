// SPDX-License-Identifier: MIT
import { StringDecoder } from 'node:string_decoder'
import Emitter from 'licia/Emitter'
import type Command from './Command'
import type Connection from './Connection'

const recordStart = /\d{10}\.\d{3}\s+\d+\s+\d+/g
// Discard preamble noise but save a possible header split before its TID.
const partialStart = /(?:\d{10}\.\d{3}(?:\s+\d+)?\s*|\d{10}\.\d{0,2}|\d{1,10})$/

class Entry {
  constructor(
    public date: Date, public pid: number, public tid: number, public level: number,
    public type: number, public domain: string, public tag: string, public message: string
  ) {}
}

function parseRecord(record: string): Entry | undefined {
  const header = /^(\d{10}\.\d{3})\s+(\d+)\s+(\d+)\s+(\S)\s+(\S)(.{5})\/([^:]*):(.*)/.exec(record)
  if (!header) return
  const [, epoch, pid, tid, severity, kind, domain, tag, text] = header
  const level = 'DIWEF'.indexOf(severity)
  const type = 'AICKP'.indexOf(kind)
  if (level < 0 || type < 0) return
  return new Entry(new Date(Number(epoch) * 1000), Number(pid), Number(tid), level + 3, type, domain, tag, text.trim())
}

export default class Hilog extends Emitter {
  readonly #channel: Connection
  readonly #decoder = new StringDecoder('utf8')
  #closed = false
  #tail = ''

  constructor(command: Command<Hilog>) {
    super()
    this.#channel = command.connection
    // openHilog's caller must be able to subscribe to already buffered data.
    setImmediate(() => { void this.#consume() })
  }

  end(): void { this.#finish() }

  #finish(error?: unknown) {
    if (this.#closed) return
    this.#closed = true
    this.#tail = ''
    const socket = this.#channel.socket
    this.#channel.end()
    // A writable half-close alone leaves a read pending on an idle peer.
    if (socket && !socket.destroyed) socket.destroy(new Error('HiLog reader closed'))
    if (error !== undefined) this.emit('error', error)
    this.emit('end')
  }

  async #consume() {
    try {
      while (!this.#closed) {
        const bytes = await this.#channel.readValue()
        if (this.#closed) return
        this.#consumeText(this.#tail + this.#decoder.write(bytes))
      }
    } catch (error) {
      this.#finish(this.#channel.socket === null ? undefined : error)
    }
  }

  #consumeText(text: string) {
    let start = -1
    for (const marker of text.matchAll(recordStart)) {
      if (start >= 0) {
        const entry = parseRecord(text.slice(start, marker.index))
        if (entry) this.emit('entry', entry)
        if (this.#closed) return
      }
      start = marker.index
    }
    this.#tail = start < 0 ? (partialStart.exec(text)?.[0] || '') : text.slice(start)
  }
}
