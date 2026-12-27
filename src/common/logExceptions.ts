// SPDX-License-Identifier: MIT
import type { DeviceLogEntry } from './types'

// Both raw device entries and the desktop viewer's immutable snapshots fit this shape.
// Call once per device and connection. Indices refer to the caller's unfiltered input.
type LogRecord = Omit<DeviceLogEntry, 'level'> & {
  segment?: number
  level?: number
  priority?: number
  processLabel?: string
}

export interface LogException {
  kind: 'crash' | 'stack' | 'partial'
  time: number
  pid: number
  tid: number
  tag: string
  processLabel: string
  processName?: string
  summary: string
  // A single multiline record can contain multiple traces. Only these lines
  // belong to this trace. Use indices solely to locate the original records.
  lines: string[]
  indices: number[]
}

interface Trace {
  result: LogException
  lastTime: number
  fatal: boolean
  exception: boolean
  frame: boolean
  structured: boolean
}

const fatalHeader = /^(?:FATAL EXCEPTION:\s*\S|(?:JS|Native)Crash\s*:|Fatal signal \d+ \(\w+\)|(?:Reason:\s*)?Signal:\s*SIG[A-Z]+|signal \d+ \(SIG[A-Z]+\))/i
const exceptionName = /^(?:[\w$]+\.)*[\w$]*(?:Exception|Error|Throwable)(?::|$)/
const frame = /^(?:at\s+[^\s(][^(]*\([^()]*\)$|at\s+\S+:\d+:\d+$|#\d+\s+(?:pc\s+)?(?:0x)?[a-f0-9]+\s+\S)/i
const detail = /^(?:Caused by:|Suppressed:|\.\.\. \d+ more$|Stack\s*trace:|Backtrace:|Fault thread info:|Tid:\s*\d+)/i

export function parseLogExceptions(rows: readonly LogRecord[]): LogException[] {
  const traces: Trace[] = []
  const open = new Map<string, Trace>()
  rows.forEach((row, index) => {
    if (row.segment !== rows[index - 1]?.segment) open.clear()
    const { pid, tid, tag, message } = row
    const processLabel = row.processLabel || row.processName || String(pid)
    const key = JSON.stringify([pid, tid, processLabel, tag])
    const time = new Date(row.date).getTime()
    let trace = open.get(key)
    if (!Number.isFinite(time) || (row.level ?? row.priority ?? 0) < 5) {
      open.delete(key)
      return
    }
    if (trace && (time < trace.lastTime || time - trace.lastTime > 2000)) trace = undefined
    for (const raw of message.split(/\r\n?|\n/)) {
      const line = raw.trim()
      if (!line) continue
      const fatal = fatalHeader.test(line)
      const named = /^Error name:\s*(\S+)/i.exec(line)
      const exception = !!named || exceptionName.test(line)
      const isFrame = frame.test(line)
      const process = /^Process:\s*([^,\s]+),\s*PID:\s*(\d+)$/i.exec(line)
      const errorMessage = /^Error message:\s*(.+)/i.exec(line)

      if (fatal || (exception && (trace?.exception || trace?.frame))) trace = undefined
      if (!fatal && !exception && !isFrame) {
        if (!trace) continue
        if (process && Number(process[2]) === pid && !trace.frame) trace.result.processName = process[1]
        else if (errorMessage && trace.exception) trace.result.summary += ': ' + errorMessage[1]
        else if (!detail.test(line)) {
          trace = undefined
          continue
        }
      }
      if (!trace) {
        const result: LogException = {
          kind: 'partial', time, pid, tid, tag, processLabel,
          processName: row.processName || (processLabel === String(pid) || processLabel === 'pid-' + pid ? undefined : processLabel),
          summary: line, indices: [], lines: [],
        }
        trace = { result, lastTime: time, fatal, exception: false, frame: false, structured: !!named }
        traces.push(trace)
      }
      if (exception) {
        trace.exception = true
        trace.result.summary = named?.[1] ?? line
      }
      trace.frame ||= isFrame
      trace.lastTime = time
      trace.result.lines.push(raw)
      if (trace.result.indices.at(-1) !== index) trace.result.indices.push(index)
    }
    if (trace) open.set(key, trace)
    else open.delete(key)
  })

  return traces.flatMap(({ result, fatal, exception, frame, structured }) => {
    // A lone error message is still just a log. A header or orphaned frames
    // may be all that survived a pause, an interrupted stream or eviction.
    if (!fatal && !frame && !structured) return []
    if (frame && fatal) result.kind = 'crash'
    else if (frame && exception) result.kind = 'stack'
    return [result]
  })
}
