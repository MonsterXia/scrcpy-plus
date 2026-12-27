// SPDX-License-Identifier: MIT
import { StringDecoder } from 'node:string_decoder'
import Emitter from '@scrcpy-plus/utilities/Emitter'
import type Command from './Command'
import { ChannelEOF, type default as Connection } from './Connection'

const headerPrefix = /^\d{10}\.\d{3}[ \t]+\d+[ \t]+\d+(?:[ \t]|$)/
const partialHeader = /^(?:\d{1,10}(?:\.\d{0,3})?$|\d{10}\.\d{3}[ \t])/
const maxRecordChars = 64 * 1024
const recordQuietMs = 60

class Entry {
  constructor(
    public date: Date, public pid: number, public tid: number, public level: number,
    public type: number, public domain: string, public tag: string, public message: string
  ) {}
}

function parseHeader(line: string): Entry | undefined {
  const header = /^(\d{10}\.\d{3})[ \t]+(\d+)[ \t]+(\d+)[ \t]+(\S)[ \t]+(\S)(.{5})\/([^:]*):(.*)$/.exec(line)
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
  #line = ''
  #oversizedLine = false
  #record?: { entry: Entry; continuation: string[]; length: number }
  #quiet?: ReturnType<typeof setTimeout>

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
    clearTimeout(this.#quiet)
    this.#line = ''
    this.#record = undefined
    const socket = this.#channel.socket
    this.#channel.end()
    // A writable half-close alone leaves a read pending on an idle peer.
    if (socket && !socket.destroyed) socket.destroy(new Error('HiLog reader closed'))
    if (error !== undefined) this.emit('error', error)
    this.emit('end', error)
  }

  async #consume() {
    try {
      while (!this.#closed) {
        const bytes = await this.#channel.readValue()
        if (this.#closed) return
        if (bytes.length) {
          clearTimeout(this.#quiet)
          this.#consumeText(this.#decoder.write(bytes), bytes.at(-1) === 10)
        }
      }
    } catch (error) {
      if (error instanceof ChannelEOF) {
        this.#consumeText(this.#decoder.end())
        // A partial next header does not belong to the preceding complete record.
        if (!this.#oversizedLine && (!this.#line || partialHeader.test(this.#line))) this.#emitRecord()
        this.#finish()
      } else this.#finish(error)
    }
  }

  #consumeText(text: string, canSettle = false) {
    if (!text || this.#closed) return
    let start = 0
    while (start < text.length && !this.#closed) {
      const newline = text.indexOf('\n', start)
      const end = newline === -1 ? text.length : newline
      if (!this.#oversizedLine && end - start + this.#line.length > maxRecordChars) {
        const prefix = (this.#line.slice(0, 256) + text.slice(start, Math.min(start + 256, end))).slice(0, 256)
        if (headerPrefix.test(prefix)) this.#emitRecord()
        this.#oversizedLine = true
        this.#line = ''
        this.#record = undefined
      }
      if (this.#closed) return
      if (!this.#oversizedLine) this.#line += text.slice(start, end)
      if (newline === -1) break
      if (!this.#oversizedLine) this.#consumeLine(this.#line.replace(/\r$/, ''))
      this.#line = ''
      this.#oversizedLine = false
      start = newline + 1
    }
    // HDC transport frames do not delimit log records. Allow a brief quiet
    // period for continuation lines, and never publish a partial final line.
    if (canSettle && !this.#closed && this.#record && !this.#line && !this.#oversizedLine) {
      this.#quiet = setTimeout(() => this.#emitRecord(), recordQuietMs)
      this.#quiet.unref()
    }
  }

  #consumeLine(line: string) {
    if (headerPrefix.test(line)) {
      this.#emitRecord()
      if (this.#closed) return
      const entry = parseHeader(line)
      if (entry) this.#record = { entry, continuation: [], length: line.length }
    } else if (this.#record) {
      this.#record.length += line.length + 1
      if (this.#record.length > maxRecordChars) this.#record = undefined
      else this.#record.continuation.push(line)
    }
  }

  #emitRecord() {
    const record = this.#record
    this.#record = undefined
    if (!record || this.#closed) return
    const { entry, continuation } = record
    if (continuation.length) entry.message = [entry.message, ...continuation].join('\n').trim()
    this.emit('entry', entry)
  }
}
