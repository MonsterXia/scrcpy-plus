// SPDX-License-Identifier: MIT
import { Fragment, type ReactNode } from 'react'
import stripAnsi from '@scrcpy-plus/utilities/stripAnsi'
import { applicationLogPrefix } from '../../../common/applicationLogs'
import Style from './Terminal.module.scss'

const continuation = /^[ \t]+\S/
const maxSearchHighlights = 4096

interface LogLine {
  position: number
  text: string
  prefix: RegExpExecArray | null
  level: string
}

type Match = { start: number; end: number }

export function parseLogLines(raw: string, offset = 0): LogLine[] {
  const lines: LogLine[] = []
  let start = 0
  let previousLevel = 'unknown'
  function addLine(end: number) {
    const text = stripAnsi(raw.slice(start, end))
    const prefix = applicationLogPrefix.exec(text)
    const level = prefix
      ? (prefix[3] === '?' ? 'unknown' : prefix[3])
      : (continuation.test(text) ? previousLevel : 'unknown')
    previousLevel = level
    lines.push({ position: offset + start, text, prefix, level })
  }
  for (const newline of raw.matchAll(/\r\n?|\n/g)) {
    const end = newline.index!
    addLine(end)
    start = end + newline[0].length
  }
  if (start < raw.length) addLine(raw.length)
  return lines
}

export function logSearch(query: string) {
  const needle = query.trim()
  return needle ? new RegExp(needle.replace(/[$.*+?^{}()|[\]\\]/g, '\\$&'), 'giu') : undefined
}

function renderLine(line: LogLine, matches: Match[]) {
  let offset = 0
  let nextMatch = 0

  function highlight(text: string): ReactNode {
    const start = offset
    const end = start + text.length
    offset = end
    if (!matches[nextMatch] || matches[nextMatch].start >= end) return text

    const nodes: ReactNode[] = []
    let cursor = start
    while (matches[nextMatch] && matches[nextMatch].start < end) {
      const match = matches[nextMatch]
      const from = Math.max(match.start, start)
      const to = Math.min(match.end, end)
      if (cursor < from) nodes.push(line.text.slice(cursor, from))
      nodes.push(<mark className={Style.searchMatch} key={from}>{line.text.slice(from, to)}</mark>)
      cursor = to
      if (match.end > end) break
      nextMatch++
    }
    if (cursor < end) nodes.push(line.text.slice(cursor, end))
    return nodes
  }

  if (!line.prefix) return highlight(line.text)
  const [prefix, time, firstSpace, level, secondSpace, source] = line.prefix
  return <>
    <span className={Style.timestamp} data-log-part="time">{highlight(time)}</span>
    {highlight(firstSpace)}
    <span className={Style.level} data-log-part="level" data-level={level}>{highlight(level)}</span>
    {highlight(secondSpace)}
    <span className={Style.source} data-log-part="source">{highlight(source)}</span>
    {highlight(line.text.slice(prefix.length))}
  </>
}

export function renderLogLines(lines: LogLine[], search: RegExp | undefined) {
  const nodes: ReactNode[] = []
  let remaining = maxSearchHighlights
  for (const [index, line] of lines.entries()) {
    const newline = index < lines.length - 1 ? '\n' : ''
    const matches: Match[] = []
    if (search && remaining > 0) {
      for (const hit of line.text.matchAll(search)) {
        const start = hit.index!
        matches.push({ start, end: start + hit[0].length })
        if (--remaining === 0) break
      }
    }
    // Raw stream offsets keep retained lines stable as older output is evicted.
    nodes.push(<Fragment key={line.position}>{renderLine(line, matches)}{newline}</Fragment>)
  }
  return nodes
}
