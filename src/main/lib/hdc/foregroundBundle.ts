// SPDX-License-Identifier: MIT
import { isSystemBundle } from './bundleList'

const recordHeader = /^[ \t]*AppRunningRecord\b[^\r\n]*/m
const extensionProvider = /^uiextension[ \t]+provider\b/
const nameField = /^process[ \t]+name\b/
const processName = /^process[ \t]+name[ \t]+\[(\w[\w.$:@-]*)\]$/
const pidField = /^pid\b/
const processPid = /^pid[ \t]+#(\d+)(?:[ \t]|$)/
const stateField = /^state\b/
const foreground = /^state[ \t]+#FOREGROUND$/

export async function readForegroundBundle(read: (command: string) => Promise<string>) {
  const output = await read('aa dump -a')
  // Some builds return only missions and abilities for -a. An AbilityRecord
  // ID isn't a PID. Take both identity fields from a single process snapshot.
  const abilitiesOnly = /^[ \t]*AbilityRecord[ \t]+ID[ \t]+#\d+\b/m.test(output) &&
    !recordHeader.test(output) && !/^[ \t]*process[ \t]+name\b/m.test(output)
  return parseForegroundBundle(abilitiesOnly ? await read('aa dump -r') : output)
}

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
    let providerIndent: number | undefined
    for (const raw of section.split('\n')) {
      const content = raw.trimStart()
      const line = content.trimEnd()
      const indent = raw.length - content.length
      if (extensionProvider.test(line)) {
        providerIndent = Math.min(providerIndent ?? indent, indent)
        name = undefined
        pid = undefined
        continue
      }
      if (providerIndent !== undefined) {
        // Flat provider details own their PIDs until the next process name.
        // A dedent can also start a top-level PID-first record.
        const nextName = indent <= providerIndent && nameField.test(line)
        const nextPid = indent < providerIndent && pidField.test(line)
        if (!nextName && !nextPid) continue
        providerIndent = undefined
      }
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
