// SPDX-License-Identifier: MIT
import dateFormat from 'licia/dateFormat'
import type { IEntry } from 'luna-logcat'

export interface DeviceEntry {
  date: Date | string
  pid: number
  tid: number
  level: number
  type?: number
  domain?: string
  tag: string
  bundleName?: string
  message: string
}

export const limit = 10000
const eviction = limit / 10

function normalize(entry: DeviceEntry): IEntry {
  const { date, pid, tid, message, tag, domain } = entry
  const display = domain === undefined ? tag : `${['A','I','C','K','P'][entry.type!]}${domain}/${tag}`
  return { date, pid, tid, message, tag: display, priority: entry.level, package: entry.bundleName ?? '' }
}

export class LogHistory {
  private rows: IEntry[] = []

  append(entry: DeviceEntry) {
    const row = normalize(entry)
    this.rows.push(row)
    if (this.rows.length >= limit + eviction) this.rows.splice(0, eviction)
    return row
  }
  clear() { this.rows = [] }
  text(preserveMessageWhitespace = false) {
    return this.rows.map(row => {
      const stamp = dateFormat(new Date(row.date), 'mm-dd HH:MM:ss.l')
      const pid = String(row.pid).padEnd(5)
      const tid = String(row.tid).padEnd(5)
      const level = '??VDIWEF'[row.priority]
      const line = `${stamp} ${pid} ${tid} ${level} ${row.tag}: ${row.message}`
      return preserveMessageWhitespace ? line : line.trim()
    }).join('\n')
  }
}
