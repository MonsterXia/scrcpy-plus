// SPDX-License-Identifier: MIT
import type { ReportPreview } from 'common/problemReport'
import { columnHeight, columnWidth, frameInterval } from '../../common/mergedVideo'
import { SilentWebm, webmDuration } from '../../common/silentWebm'

// Accept only the single VP8 track produced by trimRewind. Recreate each
// cluster to reject extra tracks, hidden blocks and trailing data, without
// interpreting arbitrary EBML or decoding images in the main process.
function videoAttachment(webm: Uint8Array) {
  const invalid = () => { throw Error('Invalid report video') }
  if (!(webm instanceof Uint8Array) || webm.byteLength > 16 * 1024 * 1024 + 65536) invalid()
  const data = Buffer.from(webm.buffer, webm.byteOffset, webm.byteLength)
  const mux = new SilentWebm(columnWidth, columnHeight)
  const { offset, bytes } = webmDuration(1)
  let cluster = data.indexOf(Buffer.from([0x1f, 0x43, 0xb6, 0x75]))
  if (cluster < offset + bytes.length) invalid()
  const duration = data.readDoubleBE(offset + bytes.length - 8)
  if (!Number.isInteger(duration) || duration < 1 || duration > 30_000) invalid()
  let start = 0, count = 0, last = 0
  while (start < data.length) {
    if (++count > 300 || cluster + 16 > data.length) invalid()
    // SilentWebm emits one- or four-byte sizes, followed by a timecode
    // and a single SimpleBlock (track, relative time, flags, VP8).
    const size = cluster + 4
    const short = data[size] & 0x80
    const time = size + (short ? 1 : 4)
    const end = time + (short ? data[size] & 0x7f : data.readUInt32BE(size) & 0x0fffffff)
    const width = data[time + 1] & 0x7f
    if (width < 1 || width > 2 || end > data.length) invalid()
    last = data.readUIntBE(time + 2, width)
    const block = time + 3 + width
    const packet = data.subarray(block + (data[block] & 0x80 ? 1 : 4) + 4, end)
    if (packet.length < 10 || packet[0] & 1 || packet.readUIntBE(3, 3) !== 0x9d012a ||
        packet.readUInt16LE(6) !== columnWidth || packet.readUInt16LE(8) !== columnHeight) invalid()
    const expected = mux.frame(packet, last, true)
    if (!start) expected.set(webmDuration(duration).bytes, offset)
    if (!data.subarray(start, end).equals(expected)) invalid()
    start = cluster = end
  }
  if (duration <= last || duration > last + frameInterval) invalid()
  return `<video controls muted src="data:video/webm;base64,${data.toString('base64')}"></video>`
}

export function reportDocument({ text, screenshot, rewind }: ReportPreview) {
  if (typeof text !== 'string' || !text || text.length > 4 * 1024 * 1024)
    throw Error('Invalid report text')
  if (screenshot !== undefined && (typeof screenshot !== 'string' ||
    screenshot.length > 64 * 1024 * 1024 || !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(screenshot)))
    throw Error('Invalid report image')
  const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const video = rewind ? videoAttachment(rewind.webm) : ''
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:;${video ? ' media-src data:;' : ''} style-src 'unsafe-inline'">
<title>Scrcpy Plus</title>
<style>body{margin:2em auto;max-width:52em;padding:0 1em}pre{font:1em/1.6 system-ui;white-space:pre-wrap;overflow-wrap:anywhere}img,video{max-width:100%}</style>
<pre>${escaped}</pre>${screenshot ? `<img alt="" src="${screenshot}">` : ''}${video}`
}
