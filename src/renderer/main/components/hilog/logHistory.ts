// SPDX-License-Identifier: MIT
import dateFormat from 'licia/dateFormat'
import type { IEntry, IFilter } from 'luna-logcat'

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

export function matchFilter(filter: IFilter) {
  const tag = (filter.tag ?? '').trim().toLowerCase()
  const pkg = (filter.package ?? '').trim().toLowerCase()
  const minimum = filter.priority ?? 0
  return (row: IEntry) => row.priority >= minimum && row.package.toLowerCase().includes(pkg) &&
    row.tag.toLowerCase().includes(tag)
}

export class LogHistory {
  private rows: IEntry[] = []

  append(entry: DeviceEntry) {
    const row = normalize(entry)
    this.rows.push(row)
    const trimmed = this.rows.length >= limit + eviction
    if (trimmed) this.rows.splice(0, eviction)
    return { row, trimmed }
  }
  hasMatch(matches: (row: IEntry) => boolean) { return this.rows.some(matches) }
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
