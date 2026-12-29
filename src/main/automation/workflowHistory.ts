// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto'
import { invalid, isRecord } from '../../common/automation/protocol'
import { parseIssueId } from '../../common/automation/reproduction'
import { maxDevices, maxSteps } from '../../common/automation/workflow'
import type { Workflow, WorkflowReport } from '../../common/automation/workflow'
import type { SavedWorkflow, WorkflowRunInfo } from '../../common/automation/desktopWorkflow'
import { hasApplicableChecks, isAssertion, workflowVerdict } from '../../common/automation/workflowVerdict'
import { historyLimits, outcomes, smokeStates, type SmokeRecord } from '../../common/automation/workflowHistory'
import type { HistoryEntry, HistoryLimit, WorkflowHistory } from '../../common/automation/workflowHistory'
import type JsonFileStore from '../lib/JsonFileStore'
import { versionEvidence, untestedReasons } from '../../common/automation/smoke'
import { appliesTo, phonePlatforms } from '../../common/automation/phone'
import { scriptVersion } from '../../automation/baselineFile'
export { scriptVersion }

function readSmoke(value: unknown, steps: number): SmokeRecord {
  if (!isRecord(value) || !Array.isArray(value.steps) || value.steps.length !== steps) invalid()
  const platform = phonePlatforms.find(item => item === value.platform)
  const verdicts: SmokeRecord['verdict'][] = ['verified', 'executed', 'cancelled', 'assertionFailed', 'failed',
    'unknown', 'completed', 'notApplicable', 'untested']
  const verdict = verdicts.find(item => item === value.verdict)
  const reason = untestedReasons.find(item => item === value.reason)
  if (!platform || !verdict || value.reason !== reason || (verdict === 'untested') !== !!reason) invalid()
  const states = Array.from(value.steps, state => {
    if (!smokeStates.includes(state)) invalid()
    return state
  })
  const target = versionEvidence(value.target)
  const installed = versionEvidence(value.installed)
  if (!value.reason && (!target?.version || !target.versionCode || target.version !== installed?.version ||
      target.versionCode !== installed.versionCode)) invalid()
  if (['verified', 'executed'].includes(verdict) &&
      (!states.includes('passed') || states.some(state => state !== 'passed' && state !== 'skipped'))) invalid()
  if (value.verdict === 'notApplicable' && states.some(state => state !== 'skipped')) invalid()
  return { target, installed, platform, steps: states, reason, verdict, slot: integer(value.slot, maxDevices, 1) }
}

function smokeRecords(script: Workflow, report: WorkflowReport): SmokeRecord[] {
  return report.results.map(row => {
    if (!row.smoke) invalid()
    const attempted = new Map(row.steps.map(step => [step.index, step]))
    return {
      ...row.smoke,
      verdict: workflowVerdict(row, script.steps),
      steps: script.steps.map((step, index) => {
        const result = attempted.get(index + 1)
        if (!result) return appliesTo(step, row.platform) ? 'unrun' : 'skipped'
        if (result.ok) return 'passed'
        if (result.code === 'CANCELLED') return 'cancelled'
        if (result.code === 'OUTCOME_UNKNOWN' || result.outcome === 'unknown') return 'unknown'
        return result.outcome === 'completed' ? 'completed' : 'failed'
      }),
    }
  })
}

export type HistoryStore = Pick<JsonFileStore, 'getForUpdate' | 'set'>

function limitOf(value: unknown): HistoryLimit {
  const limit = historyLimits.find(item => item === value)
  if (limit === undefined) invalid()
  return limit
}

function integer(value: unknown, max = Number.MAX_SAFE_INTEGER, min = 0) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) invalid()
  return value
}

// Project only the summary fields, even when the profile was edited externally.
function readEntry(value: unknown): HistoryEntry {
  if (!isRecord(value) || typeof value.version !== 'string' || !/^[a-f0-9]{64}$/.test(value.version) ||
      typeof value.assertions !== 'boolean' || !Array.isArray(value.failures) || value.failures.length > maxDevices) invalid()
  const id = integer(value.id, Number.MAX_SAFE_INTEGER - 1, 1)
  const steps = integer(value.steps, maxSteps, 1)
  const entry: HistoryEntry = {
    id, steps, version: value.version, assertions: value.assertions,
    startedAt: integer(value.startedAt, 8640000000000000),
    elapsedMs: integer(value.elapsedMs),
    verified: integer(value.verified, maxDevices),
    executed: integer(value.executed, maxDevices),
    failed: integer(value.failed, maxDevices),
    cancelled: integer(value.cancelled, maxDevices),
    unrun: integer(value.unrun, maxDevices),
    skipped: integer(value.skipped, steps * maxDevices),
    failures: value.failures.map(index => integer(index, steps, 1)),
  }
  if (value.issueId !== undefined) entry.issueId = parseIssueId(value.issueId)
  if (value.successor !== undefined) {
    if (typeof value.successor !== 'string' || !/^[a-f0-9]{64}$/.test(value.successor) ||
        value.successor === entry.version) invalid()
    entry.successor = value.successor
  }
  if (value.retryOf !== undefined) entry.retryOf = value.retryOf === null ? null : integer(value.retryOf, id - 1, 1)
  if (value.failuresWithoutChecks !== undefined)
    entry.failuresWithoutChecks = integer(value.failuresWithoutChecks, entry.failed)
  const size = outcomes.reduce((sum, key) => sum + entry[key], 0)
  if (!size || size > maxDevices || entry.failures.length > entry.failed || (!entry.assertions && entry.verified)) invalid()
  if (value.smoke !== undefined) {
    if (!Array.isArray(value.smoke) || value.smoke.length !== size ||
        typeof value.appDigest !== 'string' || !/^[a-f0-9]{64}$/.test(value.appDigest)) invalid()
    entry.appDigest = value.appDigest
    entry.smoke = value.smoke.map(row => readSmoke(row, steps))
    if (new Set(entry.smoke.map(row => row.slot)).size !== size ||
        entry.smoke.filter(row => row.verdict === 'verified').length !== entry.verified) invalid()
  }
  return entry
}

export class LocalWorkflowHistory {
  // Session run numbers restart with the application. Only this live mapping
  // can link a retry to the previous persisted entry.
  private previous?: { run: number; entry: number }
  constructor(private store: HistoryStore) {}

  read(): WorkflowHistory {
    const value = this.store.getForUpdate('history')
    if (value === undefined) return { limit: 0, entries: [] }
    if (!isRecord(value) || !Array.isArray(value.entries)) invalid()
    const limit = limitOf(value.limit)
    if (value.entries.length > (limit || Math.max(...historyLimits))) invalid()
    const entries = value.entries.map(readEntry)
    if (entries.some((entry, i) => i > 0 && entry.id <= entries[i - 1].id)) invalid()
    return { limit, entries }
  }

  // Keep only a digest in the opt-in history. Never infer an overwrite from
  // a name, move, deletion or a matching number of steps. The library keeps
  // the replaced entry at the same position and appends new scripts.
  libraryChanged(saved: SavedWorkflow[], previous: SavedWorkflow[]) {
    const history = this.read()
    if (!history.limit || !history.entries.length) return
    const versions = saved.map(item => scriptVersion(item.script))
    const unique = new Set(versions.filter(version => versions.indexOf(version) === versions.lastIndexOf(version)))
    let replacement: { from: string; to: string } | undefined
    const before = previous.map(item => scriptVersion(item.script))
    if (before.length === saved.length) {
      const index = before.findIndex((version, i) => version !== versions[i])
      // If the original script is still present in a different slot, its
      // history could belong to that copy. Do not transfer the association.
      if (index >= 0 && previous[index].folder === saved[index].folder && previous[index].name === saved[index].name &&
          !versions.includes(before[index]) && unique.has(versions[index]))
        replacement = { from: before[index], to: versions[index] }
    }
    let changed = false
    for (const entry of history.entries) {
      const current = entry.successor ?? entry.version
      if (replacement && current === replacement.from && entry.version !== replacement.to)
        entry.successor = replacement.to
      else if (entry.successor && (!unique.has(entry.successor) ||
        before.indexOf(entry.successor) !== before.lastIndexOf(entry.successor))) delete entry.successor
      else continue
      changed = true
    }
    if (changed) this.store.set('history', history)
  }

  configure(limit: unknown) {
    const next = limitOf(limit)
    const { entries } = this.read()
    const history = { limit: next, entries: next ? entries.slice(-next) : entries }
    this.store.set('history', history)
    return history
  }

  clear() {
    const value = this.store.getForUpdate('history')
    const limit = historyLimits.find(item => isRecord(value) && item === value.limit) ?? 0
    const history = { limit, entries: [] }
    this.store.set('history', history)
    this.previous = undefined
    return history
  }

  record(script: Workflow, report: WorkflowReport, info: WorkflowRunInfo, startedAt: number, started: Set<string>,
    app?: string) {
    const previous = this.previous
    this.previous = undefined
    const { limit, entries } = this.read()
    if (!limit) return
    const entry: HistoryEntry = {
      id: (entries.at(-1)?.id ?? 0) + 1,
      startedAt, elapsedMs: Math.max(0, report.elapsedMs),
      steps: script.steps.length, version: scriptVersion(script), assertions: script.steps.some(isAssertion),
      verified: 0, executed: 0, failed: 0, cancelled: 0, unrun: 0, skipped: 0, failures: [],
    }
    if (info.issueId !== undefined) entry.issueId = info.issueId
    if (app) {
      entry.appDigest = createHash('sha256').update(app).digest('hex')
      entry.smoke = smokeRecords(script, report)
    }
    if (info.retryOf !== undefined) entry.retryOf = previous?.run === info.retryOf ? previous.entry : null
    for (const row of report.results) {
      // The runner reports a synthetic first-step cancellation for queued devices.
      if (row.smoke?.reason || !started.has(row.device) || !row.steps.length) {
        entry.unrun++
        entry.skipped += row.smoke ? row.skipped : entry.steps
        continue
      }
      entry.skipped += row.skipped
      const verdict = workflowVerdict(row, script.steps)
      if (verdict === 'verified' || verdict === 'executed' || verdict === 'cancelled') entry[verdict]++
      else {
        entry.failed++
        if (entry.assertions && !hasApplicableChecks(row, script.steps))
          entry.failuresWithoutChecks = (entry.failuresWithoutChecks ?? 0) + 1
        const failure = row.steps.find(step => !step.ok)
        if (failure) entry.failures.push(failure.index)
      }
    }
    this.store.set('history', { limit, entries: [...entries, readEntry(entry)].slice(-limit) })
    this.previous = { run: info.id, entry: entry.id }
  }
}
