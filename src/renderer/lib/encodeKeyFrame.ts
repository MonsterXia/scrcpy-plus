// SPDX-License-Identifier: MIT
// Chromium can encode lossy WebP on a canvas even in documents without
// WebCodecs. Its VP8 payload is an independent key frame for a WebM track.
export async function encodeKeyFrame(canvas: OffscreenCanvas) {
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 })
  if (blob.type !== 'image/webp' || blob.size > 8 * 1024 * 1024) throw Error('WebP encoding unavailable')
  const buffer = await blob.arrayBuffer()
  const data = new DataView(buffer)
  if (data.byteLength < 12 || data.getUint32(0) !== 0x52494646 || data.getUint32(8) !== 0x57454250 ||
      data.getUint32(4, true) + 8 !== data.byteLength) throw Error('Invalid WebP image')
  for (let offset = 12; offset + 8 <= data.byteLength;) {
    const length = data.getUint32(offset + 4, true)
    const start = offset + 8
    if (start + length > data.byteLength) break
    if (data.getUint32(offset) === 0x56503820 && length >= 10 && !(data.getUint8(start) & 1) &&
        (data.getUint32(start + 2) & 0xffffff) === 0x9d012a &&
        (data.getUint16(start + 6, true) & 0x3fff) === canvas.width &&
        (data.getUint16(start + 8, true) & 0x3fff) === canvas.height)
      return new Uint8Array(buffer, start, length).slice()
    offset = start + length + (length & 1)
  }
  throw Error('Missing VP8 key frame')
}
