// SPDX-License-Identifier: MIT
import { isSystemBundle } from './bundleList'

const recordHeader = /^[ \t]*AppRunningRecord\b[^\r\n]*/m
const nameField = /^process[ \t]+name\b/
const processName = /^process[ \t]+name[ \t]+\[(\w[\w.$:@-]*)\]$/
const pidField = /^pid\b/
const processPid = /^pid[ \t]+#(\d+)(?:[ \t]|$)/
const stateField = /^state\b/
const foreground = /^state[ \t]+#FOREGROUND$/

export function parseForegroundBundle(output: string): {
  name: string
  pid: number
} {
  const sections = output.split(recordHeader)
  const hasHeaders = sections.length > 1
  if (hasHeaders) sections.shift()

  let fallbackName = ''
  for (const section of sections) {
    let name: string | undefined
    let pid: number | undefined
    for (const raw of section.split('\n')) {
      const line = raw.trim()
      if (nameField.test(line)) {
        // A repeated name starts over if the preceding record had no state.
        if (name !== undefined) pid = undefined
        name = processName.exec(line)?.[1] ?? ''
      } else if (pidField.test(line)) {
        const value = Number(processPid.exec(line)?.[1])
        // Two PID fields before the terminal state make ownership ambiguous.
        pid =
          pid === undefined && Number.isSafeInteger(value) && value > 0
            ? value
            : 0
      } else if (stateField.test(line)) {
        if (foreground.test(line) && name && !isSystemBundle(name)) {
          if (pid) return { name, pid }
          fallbackName ||= name
        }
        // A headed record can have child-process details after its own state.
        if (hasHeaders) break
        name = undefined
        pid = undefined
      }
    }
  }

  return { name: fallbackName, pid: 0 }
}
