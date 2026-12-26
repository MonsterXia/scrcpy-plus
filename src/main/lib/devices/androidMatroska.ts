// SPDX-License-Identifier: MIT
// Matroska v4, millisecond timebase. Each completed cluster is independently
// sized, so the stream remains readable without a closing index or trailer.
import { h264Units } from './media'

function uint(value: number, bytes = 4) {
  const buffer = Buffer.alloc(bytes)
  buffer.writeUIntBE(value, 0, bytes)
  return buffer
}

function element(id: string, ...parts: Uint8Array[]) {
  const length = parts.reduce((sum, part) => sum + part.length, 0)
  // Reserve the all-ones size for the open-ended Segment only.
  const size = length < 127 ? uint(128 + length, 1) : uint(0x10000000 + length)
  return Buffer.concat([Buffer.from(id, 'hex'), size, ...parts])
}

function number(id: string, value: number) {
  return element(id, uint(value, value < 256 ? 1 : 4))
}

function pcmTrack() {
  const rate = Buffer.alloc(8)
  rate.writeDoubleBE(48000)
  return element('ae', number('d7', 2), number('73c5', 2), number('83', 2),
    element('86', Buffer.from('A_PCM/INT/LIT')),
    element('e1', element('b5', rate), number('9f', 2), number('6264', 16)))
}

export function audioCluster(ms: number, samples: Uint8Array) {
  return element('1f43b675', number('e7', ms),
    element('a3', Buffer.from([0x82, 0, 0, 0x80]), samples))
}

export function videoHeader(width: number, height: number, config: Uint8Array, deviceAudio = false) {
  const units = h264Units(config)
  const sps = units.find(unit => unit.type === 7)?.data
  const pps = units.find(unit => unit.type === 8)?.data
  if (!sps || !pps || !width || !height) throw Error('Missing AVC configuration')
  const sequence = sps.subarray(sps[2] === 1 ? 3 : 4)
  const picture = pps.subarray(pps[2] === 1 ? 3 : 4)
  if (sequence.length < 4 || picture.length < 2) throw Error('Incomplete AVC configuration')
  // AVCDecoderConfigurationRecord with four-byte lengths for all samples.
  const avc = element('63a2', Buffer.from([1, sequence[1], sequence[2], sequence[3], 255, 225]),
    uint(sequence.length, 2), sequence, uint(1, 1), uint(picture.length, 2), picture)
  const video = element('ae', number('d7', 1), number('73c5', 1), number('83', 1),
    element('86', Buffer.from('V_MPEG4/ISO/AVC')), avc,
    element('e0', number('b0', width), number('ba', height)))
  const app = Buffer.from('Scrcpy Plus')
  const prefix = Buffer.concat([
    element('1a45dfa3', number('4286', 1), number('42f7', 1), number('42f2', 4), number('42f3', 8),
      element('4282', Buffer.from('matroska')), number('4287', 4), number('4285', 2)),
    Buffer.from('1853806701ffffffffffffff', 'hex'),
    element('1549a966', number('2ad7b1', 1_000_000), element('4d80', app), element('5741', app),
      element('ec', Buffer.alloc(9))), // Replace this Void with Duration at stop.
  ])
  return { bytes: Buffer.concat([prefix, element('1654ae6b', video, deviceAudio ? pcmTrack() : Buffer.alloc(0))]), durationOffset: prefix.length - 11 }
}

export function durationElement(ms: number) {
  const data = Buffer.alloc(8)
  data.writeDoubleBE(ms)
  return element('4489', data)
}

// Reserve a six-byte Void at the end of each video BlockGroup. At stop only
// the final block needs an explicit duration, including a static screen tail.
export function blockDuration(ms: number) {
  return element('9b', uint(ms))
}

export function videoCluster(ms: number, data: Uint8Array, previous: number) {
  const units = h264Units(data)
  const key = units.some(unit => unit.type === 5)
  if (!units.some(unit => unit.type === 1 || unit.type === 5)) throw Error('Missing AVC slice')
  const payload: Uint8Array[] = []
  for (const { data } of units) {
    const nal = data.subarray(data[2] === 1 ? 3 : 4)
    payload.push(uint(nal.length), nal)
  }
  const reference = Buffer.alloc(8)
  reference.writeBigInt64BE(BigInt(previous - ms))
  return element('1f43b675', number('e7', ms),
    element('a0', element('a1', Buffer.from([0x81, 0, 0, 0]), ...payload),
      key ? Buffer.alloc(0) : element('fb', reference), element('ec', Buffer.alloc(4))))
}
