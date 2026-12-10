// SPDX-License-Identifier: MIT
const prefix = Buffer.from('_uitestkit_rpc_message_head_')
const suffix = Buffer.from('_uitestkit_rpc_message_tail_')
const headerBytes = prefix.length + 8
const maxBodyBytes = 64 * 1024 * 1024

export class InvalidUiTestFrame extends Error {
  constructor() { super('Invalid UITest frame') }
}

export function packet(id: number, body: Buffer): Buffer {
  const header = Buffer.allocUnsafe(headerBytes)
  prefix.copy(header)
  header.writeUInt32BE(id, prefix.length)
  header.writeUInt32BE(body.length, prefix.length + 4)
  return Buffer.concat([header, body, suffix])
}

// Queue fragments without copying an incomplete JPEG for every TCP data event.
export class FrameReader {
  private chunks: Buffer[] = []
  private offset = 0
  private size = 0
  private frame?: { id: number; length: number }

  clear(): void {
    this.chunks = []
    this.offset = 0
    this.size = 0
    this.frame = undefined
  }

  push(bytes: Buffer, accept: (id: number, body: Buffer) => void): void {
    if (!bytes.length) return
    this.chunks.push(bytes)
    this.size += bytes.length
    for (;;) {
      if (!this.frame) {
        if (this.size < headerBytes) return
        const header = this.take(headerBytes)
        const length = header.readUInt32BE(prefix.length + 4)
        if (!header.subarray(0, prefix.length).equals(prefix) || length > maxBodyBytes) throw new InvalidUiTestFrame()
        this.frame = { id: header.readUInt32BE(prefix.length), length }
      }
      const { id, length } = this.frame
      if (this.size < length + suffix.length) return
      const body = this.take(length)
      if (!this.take(suffix.length).equals(suffix)) throw new InvalidUiTestFrame()
      this.frame = undefined
      accept(id, body)
    }
  }

  private take(length: number): Buffer {
    if (!length) return Buffer.alloc(0)
    const pieces: Buffer[] = []
    let index = 0, remaining = length
    while (remaining > 0) {
      const chunk = this.chunks[index]
      const amount = Math.min(remaining, chunk.length - this.offset)
      pieces.push(chunk.subarray(this.offset, this.offset + amount))
      remaining -= amount
      this.offset += amount
      if (this.offset === chunk.length) {
        this.offset = 0
        index++
      }
    }
    if (index) this.chunks.splice(0, index)
    this.size -= length
    return pieces.length === 1 ? pieces[0] : Buffer.concat(pieces, length)
  }
}
