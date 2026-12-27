// SPDX-License-Identifier: MIT
// Streaming WebM, one VP8 track. The Segment is open-ended, but every
// returned chunk ends on a complete Cluster, even before Duration is known.
const maxChunk = 8 * 1024 * 1024

function join(...parts: Uint8Array[]) {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

function uint(value: number) {
  const bytes: number[] = []
  do {
    bytes.unshift(value % 256)
    value = Math.floor(value / 256)
  } while (value)
  return new Uint8Array(bytes)
}

function tag(id: number, size: number) {
  // EBML reserves the all-ones size for unknown length.
  return join(uint(id), uint(size < 127 ? 0x80 + size : 0x10000000 + size))
}

function element(id: number, ...parts: Uint8Array[]) {
  return join(tag(id, parts.reduce((sum, part) => sum + part.length, 0)), ...parts)
}

const text = new TextEncoder()
const app = text.encode('Scrcpy Plus')
const reserved = element(0xec, new Uint8Array(9))
const prefix = join(
  element(0x1a45dfa3,
    element(0x4286, uint(1)), element(0x42f7, uint(1)), element(0x42f2, uint(4)), element(0x42f3, uint(8)),
    element(0x4282, text.encode('webm')), element(0x4287, uint(4)), element(0x4285, uint(2))),
  uint(0x18538067), new Uint8Array([1, 255, 255, 255, 255, 255, 255, 255]),
  element(0x1549a966, element(0x2ad7b1, uint(1_000_000)), element(0x4d80, app), element(0x5741, app), reserved),
)

// Replace a same-sized Void in Segment Info after the last successful write.
export function webmDuration(durationMs: number) {
  if (!Number.isFinite(durationMs) || durationMs <= 0) throw Error('Invalid WebM duration')
  const value = new Uint8Array(8)
  new DataView(value.buffer).setFloat64(0, durationMs)
  return { offset: prefix.length - reserved.length, bytes: element(0x4489, value) }
}

export class SilentWebm {
  private readonly tracks: Uint8Array
  private last = -1

  constructor(width: number, height: number) {
    if (![width, height].every(size => Number.isInteger(size) && size > 0 && size <= 0x3fff))
      throw Error('Invalid VP8 dimensions')
    this.tracks = element(0x1654ae6b, element(0xae,
      element(0xd7, uint(1)), element(0x73c5, uint(1)), element(0x83, uint(1)),
      element(0x86, text.encode('V_VP8')), element(0x23e383, uint(100_000_000)),
      element(0xe0, element(0xb0, uint(width)), element(0xba, uint(height)))))
  }

  frame(vp8: Uint8Array, timestampMs: number, key: boolean) {
    const first = this.last === -1
    if (!Number.isSafeInteger(timestampMs) || timestampMs <= this.last || (first && (timestampMs !== 0 || !key)))
      throw Error('Invalid WebM timeline')
    if (!vp8.length || vp8.length > maxChunk) throw Error('Invalid VP8 packet')

    // Absolute cluster time, track 1, relative block time zero. Compute both
    // sizes up front so the encoded payload is copied exactly once.
    const time = element(0xe7, uint(timestampMs))
    const block = join(tag(0xa3, 4 + vp8.length), new Uint8Array([0x81, 0, 0, key ? 0x80 : 0]))
    const cluster = tag(0x1f43b675, time.length + block.length + vp8.length)
    const header = first ? [prefix, this.tracks] : []
    const start = join(...header, cluster, time, block)
    if (start.length + vp8.length > maxChunk) throw Error('WebM chunk too large')
    this.last = timestampMs
    return join(start, vp8)
  }
}
