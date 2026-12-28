// SPDX-License-Identifier: MIT
import type { AndroidProcessTarget, FrameSnapshot } from 'common/androidPerformance'

function fields(line: string) {
  return line.replace(/,$/, '').split(',').map(field => field.trim())
}

export function parseFrameStats(output: string, target: AndroidProcessTarget): FrameSnapshot {
  if (/\b(?:permission\s+(?:denial|denied)|SecurityException)\b/i.test(output)) return { state: 'denied' }
  const lines = output.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  let uptime: number | undefined
  let start = -1, end = lines.length
  // A package dump can contain multiple processes and multiple user profiles.
  // Never take a PID from one header and frame data from the next process.
  for (const [index, line] of lines.entries()) {
    if (/^Uptime\s*:/.test(line)) {
      const clock = /^Uptime\s*:\s*(\d+)(?:\s+Realtime\s*:\s*\d+)?$/.exec(line)
      if (!clock || uptime !== undefined || start !== -1) return { state: 'unavailable' }
      uptime = Number(clock[1])
    }
    if (!/^(?:\*+\s*)?Graphics\s+info\b/i.test(line)) continue
    if (start !== -1 && end === lines.length) end = index
    const header = /^\*\*\s+Graphics info for pid\s+([1-9]\d*)\s+\[([^\]]+)\]\s+\*\*$/.exec(line)
    if (!header) return { state: 'unlinked' }
    if (Number(header[1]) !== target.pid) continue
    if (header[2] !== target.name || start !== -1) return { state: 'unlinked' }
    start = index + 1
  }
  if (start === -1) return { state: 'unlinked' }
  if (!uptime || !Number.isSafeInteger(uptime)) return { state: 'unavailable' }

  // Uptime precedes the per-window dumps. Keep frames completed while reading
  // the dump, but reject timestamps outside the bounded read and sentinel values.
  const latest = (BigInt(uptime) + 5000n) * 1000000n
  const rows: { start: string; end: string }[] = []
  const marker = '---PROFILEDATA---'
  let tables = 0, records = 0
  for (let i = start; i < end; i++) {
    if (lines[i] !== marker) continue
    if (++i >= end) return { state: 'unavailable' }
    const columns = fields(lines[i])
    const flags = columns.indexOf('Flags')
    const intended = columns.indexOf('IntendedVsync')
    const completed = columns.indexOf('FrameCompleted')
    if (flags < 0 || intended < 0 || completed < 0 || columns.includes('') || new Set(columns).size !== columns.length)
      return { state: 'unavailable' }
    tables++
    while (++i < end && lines[i] !== marker) {
      const values = fields(lines[i])
      if (++records > 8192 || values.length !== columns.length || !values.every(value => /^-?\d{1,20}$/.test(value)))
        return { state: 'unavailable' }
      if (values[flags] !== '0') continue
      const a = values[intended], b = values[completed]
      const from = BigInt(a), to = BigInt(b)
      if (from > 0n && to > from && to < 9223372036854775807n && to <= latest) rows.push({ start: a, end: b })
    }
    if (i >= end) return { state: 'unavailable' }
  }
  if (!tables || (records && !rows.length)) return { state: 'unavailable' }
  return { state: 'ok', uptime, rows }
}
