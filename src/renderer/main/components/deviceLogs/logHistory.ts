// SPDX-License-Identifier: MIT
import dateFormat from 'licia/dateFormat'
import type { IEntry, IFilter } from 'luna-logcat'
import type { DeviceLogEntry } from 'common/types'

export interface LogFilter {
  priority?: number
  pid?: string
  bundleName?: string
  tag?: string
  message?: string
}

export const limit = 10000

// The viewer has one searchable identity column. Keep its field name local
// to this adapter so a Logcat PID is never mistaken for an app identifier.
export function viewerFilter(filter: LogFilter, android: boolean): IFilter {
  const { pid, bundleName, ...fields } = filter
  return { ...fields, package: android ? pid : bundleName }
}

export function viewerEntry(entry: DeviceLogEntry, android: boolean): IEntry {
  const { date, pid, tid, message, tag, domain } = entry
  const display = domain === undefined ? tag : `${['A','I','C','K','P'][entry.type!]}${domain}/${tag}`
  const identity = android ? String(pid) : entry.bundleName || `pid-${pid}`
  return { date, pid, tid, message, tag: display, priority: entry.level, package: identity }
}

export function formatLog(row: IEntry) {
  const stamp = dateFormat(new Date(row.date), 'mm-dd HH:MM:ss.l')
  const pid = String(row.pid).padEnd(5)
  const tid = String(row.tid).padEnd(5)
  const level = '??VDIWEF'[row.priority]
  return `${stamp} ${pid} ${tid} ${level} ${row.tag}: ${row.message}`
}
