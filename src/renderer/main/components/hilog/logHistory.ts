// SPDX-License-Identifier: MIT
import dateFormat from '@scrcpy-plus/utilities/dateFormat'
import type { IEntry } from '@scrcpy-plus/ui-logcat'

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

export function normalize(entry: DeviceEntry): IEntry {
  const { date, pid, tid, message, tag, domain } = entry
  const display = domain === undefined ? tag : `${['A','I','C','K','P'][entry.type!]}${domain}/${tag}`
  return { date, pid, tid, message, tag: display, priority: entry.level, package: entry.bundleName ?? '' }
}

export function formatLog(row: IEntry) {
  const stamp = dateFormat(new Date(row.date), 'mm-dd HH:MM:ss.l')
  const pid = String(row.pid).padEnd(5)
  const tid = String(row.tid).padEnd(5)
  const level = '??VDIWEF'[row.priority]
  return `${stamp} ${pid} ${tid} ${level} ${row.tag}: ${row.message}`
}
