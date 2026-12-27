// SPDX-License-Identifier: MIT
import dateFormat from '@scrcpy-plus/utilities/dateFormat'
import type { IEntry, IFilter } from '@scrcpy-plus/ui-log-viewer'
import type { DeviceLogEntry } from 'common/types'

export interface LogFilter {
  priority?: number
  pid?: string
  processName?: string
  tag?: string
  message?: string
}

export const limit = 10000

// Android shows a PID. HiLog can also identify the process, including worker suffixes.
export function viewerFilter(filter: LogFilter, android: boolean): IFilter {
  const { pid, processName, ...fields } = filter
  return { ...fields, processLabel: android ? pid : processName }
}

export function viewerEntry(entry: DeviceLogEntry, android: boolean): IEntry {
  const { date, pid, tid, message, tag, domain } = entry
  const display = domain === undefined ? tag : `${['A','I','C','K','P'][entry.type!]}${domain}/${tag}`
  const processLabel = android ? String(pid) : entry.processName || `pid-${pid}`
  return { date, pid, tid, message, tag: display, priority: entry.level, processLabel }
}

export function formatLog(row: IEntry) {
  const stamp = dateFormat(new Date(row.date), 'mm-dd HH:MM:ss.l')
  const pid = String(row.pid).padEnd(5)
  const tid = String(row.tid).padEnd(5)
  const level = '??VDIWEF'[row.priority]
  return `${stamp} ${pid} ${tid} ${level} ${row.tag}: ${row.message}`
}
