// SPDX-License-Identifier: MIT
import type { FrameSnapshot } from 'common/androidPerformance'

export const slowThresholdMs = 32

interface Frame {
  start: string
  end: string
  duration: string
  slow: boolean
}

export type FrameWindow =
  | { state: 'ok'; rows: Frame[]; slow: number }
  | { state: Exclude<FrameSnapshot['state'], 'ok'> | 'baseline' | 'idle' | 'gap' }

// Preserve nanoseconds for devices with long uptimes and for threshold edges.
function milliseconds(ns: bigint) {
  return (ns / 1000000n) + '.' + (ns % 1000000n).toString().padStart(6, '0').replace(/0{1,5}$/, '')
}

export function frameWindow(previous: FrameSnapshot | undefined, current: FrameSnapshot, gap: boolean): FrameWindow {
  if (current.state !== 'ok') return { state: current.state }
  if (gap) return { state: 'gap' }
  if (previous?.state !== 'ok') return { state: 'baseline' }
  if (current.uptime <= previous.uptime || current.uptime - previous.uptime > 5000) return { state: 'gap' }

  // gfxinfo is a rolling buffer, not a delta. Its header predates the window dumps.
  // Exclude frames already present, including those finished after the last header.
  let cutoff = BigInt(previous.uptime) * 1000000n
  for (const row of previous.rows) {
    const end = BigInt(row.end)
    if (end > cutoff) cutoff = end
  }
  const rows: Frame[] = []
  for (const row of current.rows) {
    const end = BigInt(row.end)
    if (end <= cutoff) continue
    const start = BigInt(row.start)
    const duration = end - start
    rows.push({ start: milliseconds(start), end: milliseconds(end), duration: milliseconds(duration),
      slow: duration > BigInt(slowThresholdMs) * 1000000n })
  }
  if (!rows.length) return { state: 'idle' }
  return { state: 'ok', rows, slow: rows.filter(row => row.slow).length }
}
