// SPDX-License-Identifier: MIT
import { createHmac, randomBytes } from 'node:crypto'
import { analysisLimits, type AnalysisEvidence } from '../../common/automation/failureAnalysis'
import type { ReportLogs } from '../../common/problemReport'
import type { PhonePlatform } from '../../common/automation/phone'
import { invalid } from '../../common/automation/protocol'
import { Recording } from '../../common/automation/recording'
import type { StepReport, WorkflowRun } from '../../common/automation/workflow'

// Reduce the run to service-discovered platforms and keyed input tags.
// Never retain a device key, a variable value or the full script here.
export function analysisScope(run: WorkflowRun, platforms: ReadonlyMap<string, PhonePlatform>) {
  const filter = new Recording()
  for (const device of run.devices) filter.excludeInput(device.replace(/^(android|ios):/, ''))
  for (const bindings of run.variablesByDevice?.values() ?? [run.variables])
    for (const value of Object.values(bindings)) filter.excludeInput(value)
  return { platforms: run.devices.map(device => platforms.get(device)), filter }
}

export function selectSteps(selected: unknown, steps: StepReport[]): AnalysisEvidence[] {
  if (!Array.isArray(selected) || !selected.length || selected.length > analysisLimits.steps) invalid()
  const chosen = steps.filter(step => selected.includes(step.index))
  if (chosen.length !== selected.length || !chosen.some(step => !step.ok)) invalid()
  return chosen.map(({ index, action, ok, code }) => ({
    id: 'step:' + index, action, ok, ...(code && { code }),
  }))
}

// Conservative first pass. Keep log lines as plain data, with a mandatory
// human review afterwards for app-specific secrets and indirect identifiers.
function redact(line: string, filter: Recording) {
  const text = line.replace(/\t/g, ' ').trim()
  if (!text || line.length > analysisLimits.lineLength || /[\p{C}\p{Zl}\p{Zp}]/u.test(text)) invalid()
  if (filter.echoesInput(text)) return '[…]'
  return text
    .replace(/(?:authorization|cookie|bearer|password|passwd|pwd|secret|token|api[-_ ]?key|session[-_ ]?id|serial|imei|udid|device[-_ ]?id|密码|令牌|密钥|序列号)["' ]*[:= ]+.*/iu, '[…]')
    .replace(/(?:https?:\/\/|[a-z]:[\\/]|\/(?:home|users|data|storage)\/)\S+|\S+@\S+/giu, '[…]')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b|(?:[\da-f]{0,4}:){3,}[\da-f:]+|[\d-]{7,}/giu, '[…]')
}

// Bind each candidate to this particular snapshot without caching the
// original logs. Pathological buffers simply stop admitting new lines.
export function snapshotLines({ rows, traces }: Pick<ReportLogs, 'rows' | 'traces'>) {
  const key = randomBytes(32)
  const tag = (line: string) => createHmac('sha256', key).update(line, 'utf16le').digest('hex')
  const tags = new Set<string>()
  let remaining = 16384
  function add(text: string) {
    for (const line of text.split(/\r\n?|\n/, remaining)) {
      remaining--
      if (line && line.length <= analysisLimits.lineLength) tags.add(tag(line))
    }
  }
  for (const row of rows) add(row.text)
  for (const trace of traces ?? []) for (const line of trace.lines) add(line)
  return (line: string) => tags.has(tag(line))
}

export function selectLines(text: string, originals: unknown, belongs: (line: string) => boolean,
  filter: Recording): AnalysisEvidence[] {
  if (text.length > analysisLimits.totalLength || !Array.isArray(originals)) invalid()
  const lines = text.split(/\r?\n/)
  if (lines.length > analysisLimits.lines || originals.length !== lines.length) invalid()
  return lines.map((line, index) => {
    const original = originals[index]
    if (typeof original !== 'string' || original.length > analysisLimits.lineLength || !belongs(original)) invalid()
    // Only deletion and masking may transform a signed line. In particular
    // an unrelated note cannot be supplied with a valid log token.
    let position = 0
    for (const char of line) {
      if (char === '*') continue
      const found = original.indexOf(char, position)
      if (found === -1) invalid()
      position = found + char.length
    }
    const clean = redact(line, filter)
    const sensitive = original !== line && redact(original, filter) !== original.replace(/\t/g, ' ').trim()
    return { id: 'log:' + (index + 1), text: sensitive ? '[…]' : clean }
  })
}
