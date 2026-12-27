// SPDX-License-Identifier: MIT
import dateFormat from '@scrcpy-plus/utilities/dateFormat'
import type { IEntry, IFilter } from '@scrcpy-plus/ui-logcat'
import type { DeviceLogEntry } from 'common/types'

export interface LogFilter {
  priority?: number
  pid?: string
  processName?: string
  tag?: string
  message?: string
}

export const limit = 10000

// The viewer calls its searchable identity column "package". Logcat supplies
// a PID and HiLog supplies a process name, which may include a worker suffix.
export function viewerFilter(filter: LogFilter, android: boolean): IFilter {
  const { pid, processName, ...fields } = filter
  return { ...fields, package: android ? pid : processName }
}

export function viewerEntry(entry: DeviceLogEntry, android: boolean): IEntry {
  const { date, pid, tid, message, tag, domain } = entry
  const display = domain === undefined ? tag : `${['A','I','C','K','P'][entry.type!]}${domain}/${tag}`
  const identity = android ? String(pid) : entry.processName || `pid-${pid}`
  return { date, pid, tid, message, tag: display, priority: entry.level, package: identity }
}

export function formatLog(row: IEntry) {
  const stamp = dateFormat(new Date(row.date), 'mm-dd HH:MM:ss.l')
  const pid = String(row.pid).padEnd(5)
  const tid = String(row.tid).padEnd(5)
  const level = '??VDIWEF'[row.priority]
  return `${stamp} ${pid} ${tid} ${level} ${row.tag}: ${row.message}`
}
