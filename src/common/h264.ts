// SPDX-License-Identifier: MIT
// Annex B permits both three- and four-byte start codes. Keep the original
// slices for decoding/muxing, and compare parameter sets by NAL payload.
export function h264Units(data: Uint8Array) {
  const units: Array<{ type: number; data: Uint8Array }> = []
  let start = -1, body = -1
  function append(end: number) {
    if (start < 0 || body >= end) return
    const type = data[body] & 31
    // Annex B may pad a parameter set before the next prefix or end of
    // the packet. Do not strip any bytes from encoded video slices.
    if (type === 7 || type === 8) {
      while (end > body + 1 && data[end - 1] === 0) end--
    }
    units.push({ type, data: data.subarray(start, end) })
  }
  for (let i = 0; i + 3 < data.length; i++) {
    if (data[i] || data[i + 1]) continue
    const n = data[i + 2] === 1 ? 3 : data[i + 2] === 0 && data[i + 3] === 1 ? 4 : 0
    if (!n) continue
    append(i)
    start = i
    body = i + n
    i += n - 1
  }
  append(data.length)
  return units
}

export function nalPayload(data: Uint8Array) {
  return data.subarray(data[2] === 1 ? 3 : 4)
}

export function sameParameterSet(previous: Uint8Array | undefined, current: Uint8Array) {
  if (!previous) return false
  const a = nalPayload(previous), b = nalPayload(current)
  return a.length === b.length && a.every((byte, i) => byte === b[i])
}
