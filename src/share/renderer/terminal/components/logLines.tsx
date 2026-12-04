// SPDX-License-Identifier: MIT
import { Fragment, type ReactNode } from 'react'
import stripAnsi from 'licia/stripAnsi'
import Style from './Terminal.module.scss'

const logPrefix = /^(\d{2}:\d{2}:\d{2}\.\d{3})([ \t]+)([DIWE?])([ \t]+)([^:\s]+:)/
const continuation = /^[ \t]+\S/
const maxSearchHighlights = 4096

interface LogLine {
  text: string
  prefix: RegExpExecArray | null
  level: string
}

type Match = { start: number; end: number }

export function parseLogLines(raw: string): LogLine[] {
  const lines = stripAnsi(raw).replace(/\r\n?/g, '\n').split('\n')
  if (lines.at(-1) === '') lines.pop()
  let previousLevel = 'unknown'
  return lines.map(text => {
    const prefix = logPrefix.exec(text)
    const level = prefix
      ? (prefix[3] === '?' ? 'unknown' : prefix[3])
      : (continuation.test(text) ? previousLevel : 'unknown')
    previousLevel = level
    return { text, prefix, level }
  })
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
  let plain: string[] = []
  let remaining = maxSearchHighlights
  for (const [index, line] of lines.entries()) {
    const newline = index === 0 ? '' : '\n'
    const matches: Match[] = []
    if (search && remaining > 0) {
      for (const hit of line.text.matchAll(search)) {
        const start = hit.index!
        matches.push({ start, end: start + hit[0].length })
        if (--remaining === 0) break
      }
    }
    if (line.prefix || matches.length) {
      if (plain.length) {
        nodes.push(plain.join(''))
        plain = []
      }
      nodes.push(<Fragment key={index}>{newline}{renderLine(line, matches)}</Fragment>)
    } else {
      plain.push(newline, line.text)
    }
  }
  if (plain.length) nodes.push(plain.join(''))
  return nodes
}
