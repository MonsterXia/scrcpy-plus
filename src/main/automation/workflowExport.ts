// SPDX-License-Identifier: MIT
import escape from '@scrcpy-plus/utilities/escape'
import { createHash, randomUUID } from 'node:crypto'
import { reportDocument } from '../lib/reportDocument'
import { failureSummary, imageNote } from '../../common/automation/workflowIssue'
import { getLocale, t } from '../../common/util'
import { AutomationFault, invalid, isRecord } from '../../common/automation/protocol'
import type { ReportLogs } from '../../common/problemReport'
import type { WorkflowLogTarget } from '../../common/automation/workflowRetry'
import type {
  FailureApp,
  FailureImage,
  ReportPreview,
  WorkflowResponse,
  WorkflowRunInfo,
} from '../../common/automation/desktopWorkflow'
import type { WorkflowReport, WorkflowStep } from '../../common/automation/workflow'
import { linkOutcome } from '../../common/automation/workflowLink'
import type { WorkflowProject } from '../../common/automation/workflowProject'
import { RunLogIndex, type RunLogBindings } from './runLogs'
import { failureApp, matchesProcess } from './workflowLogApp'
import { isAssertion, reportSteps, skippedAssertions, workflowVerdict } from '../../common/automation/workflowVerdict'
import { actionNames, reason, smokeNotes, verdictLabel } from '../../common/automation/workflowLabels'
import { type analysisScope, selectLines, selectSteps, snapshotLines } from './analysisEvidence'

// Take only structured outcome fields. Never retain identifiers, names,
// parameters, messages, images or hierarchy fragments for this export.
function redact(report: WorkflowReport, script: WorkflowStep[], info: WorkflowRunInfo) {
  return {
    id: info.id,
    issueId: info.issueId,
    retryOf: info.retryOf,
    elapsedMs: report.elapsedMs,
    checks: script.some(isAssertion),
    devices: report.results.map(
      (row, index) =>
        ({
          issueId: info.issueId ?? randomUUID(),
          source: row.source === 'emulator' || row.source === 'device' ? row.source : undefined,
          missing: info.missingImages?.[index],
          verdict: workflowVerdict(row, script),
          smoke: row.smoke,
          elapsedMs: row.elapsedMs,
          skipped: row.skipped,
          unchecked: skippedAssertions(row, script),
          cleanupFailed: row.cleanupFailed,
          steps: row.steps.map(({ index, action, ok, elapsedMs, code, outcome, link }) =>
            ({ index, action, ok, elapsedMs, code, outcome,
              ...(action === 'open_link' && link && { link: linkOutcome(link) }) })),
          platformSkips: row.platformSkips?.map(({ index, action, platform, reason }) =>
            ({ index, action, platform, reason })),
        } as const),
    ),
  }
}

function preview(data: ReturnType<typeof redact>): ReportPreview {
  const { devices, id, retryOf } = data
  const labels = actionNames()
  const time = (ms: number) => t('flowTime', { ms })
  return {
    language: getLocale(),
    title: t('flowHtmlTitle'),
    summary: t(data.checks ? 'flowSummary' : 'flowExecutionSummary', {
      passed: devices.filter((d) => d.verdict === (data.checks ? 'verified' : 'executed')).length,
      total: devices.length,
      ms: data.elapsedMs,
    }),
    run: [
      retryOf === undefined ? t('flowRunId', { id }) : t('flowRetryResult', { id, original: retryOf }),
      ...(data.issueId ? [t('reproIssue', { id: data.issueId })] : []),
    ].join(' · '),
    devices: devices.map((row, i) => ({
      name: [
        t('flowAnonymousDevice', { number: i + 1 }),
        ...(row.source ? [t(row.source === 'emulator' ? 'plusEmulator' : 'flowPhysicalDevice')] : []),
      ].join(' · '),
      verdict: verdictLabel(row.verdict),
      time: time(row.elapsedMs),
      steps: reportSteps(row).map((step) => ({
        action: step.index + ' · ' + labels[step.action],
        result: reason(step),
        ...('reason' in step ? { time: '' } : { time: time(step.elapsedMs), ok: step.ok }),
      })),
      notes: [
        ...(row.smoke ? smokeNotes(row.smoke, row.verdict !== 'notApplicable') : []),
        t('flowRemaining', { count: row.skipped }),
        ...(row.unchecked ? [t('flowUnchecked')] : []),
        ...(row.cleanupFailed ? [t('flowCleanup')] : []),
      ],
    })),
  }
}

export function reportHtml(data: ReportPreview) {
  const devices = data.devices
    .map((row) => {
      const steps = row.steps
        .map(
          (step) =>
            `<li${step.ok === false ? ' class="failed"' : ''}><span>${escape(step.action)}</span><span>${escape(
              step.result,
            )}</span><small>${escape(step.time)}</small></li>`,
        )
        .join('')
      return `<section><h2>${escape(row.name)} · ${escape(row.verdict)} <small>${escape(
        row.time,
      )}</small></h2>
<ol>${steps}</ol>${row.notes.map((text) => '<p>' + escape(text) + '</p>').join('')}</section>`
    })
    .join('\n')
  return `<!doctype html>
<html lang="${escape(data.language)}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(data.title)}</title><style>
body{margin:auto;max-width:56rem;padding:4vw;font:1rem/1.6 system-ui,sans-serif;color:#192c40;overflow-wrap:anywhere}
h1{font-size:1.7rem;margin:0}h2{font-size:1.2rem}section{margin-top:2rem;border-top:2px solid #3267a4}
p{margin:.35rem 0}ol{padding:0}li{display:grid;grid-template-columns:2fr 3fr 1fr;gap:.7rem;padding:.65rem;border-bottom:1px solid #cbd5df;break-inside:avoid}
small{color:#475d71;font-weight:400;text-align:right}.failed{background:#fff1ed;color:#982f22;font-weight:600}
@media(max-width:36rem){li{display:flex;flex-direction:column;gap:.25rem}}
</style></head><body><main>
<h1>${escape(data.title)}</h1><p>${escape(data.run)}</p><p>${escape(data.summary)}</p>
${devices}</main></body></html>`
}

export interface WorkflowLogSource {
  read(target: WorkflowLogTarget, purpose?: 'timeline'): Promise<ReportLogs | 'unavailable' | 'tooLarge'>
  current(token: string, purpose?: 'timeline'): boolean
}
export interface LogScope {
  target: WorkflowLogTarget
  start: number
  end: number
  application?: FailureApp
}
interface RunLogs {
  bindings?: RunLogBindings
  source: WorkflowLogSource
  scopes: Map<number, LogScope>
  project?: WorkflowProject
}

export type SaveReport = (html: string, checkLogs?: () => void) => Promise<boolean>

export class WorkflowExport {
  private data?: ReturnType<typeof redact>
  private preview?: ReportPreview
  private originals?: Map<number, string>
  private reviewed?: string
  private logs?: Pick<RunLogs, 'source' | 'scopes'>
  private timeline?: RunLogIndex
  private selection?: { row: number; token: string; belongs: (line: string) => boolean }
  private scope?: ReturnType<typeof analysisScope>
  private saving = false
  clear() {
    this.data = this.preview = undefined
    this.originals = this.reviewed = undefined
    this.logs = this.selection = undefined
    this.timeline?.clear()
    this.timeline = undefined
    this.scope = undefined
  }
  capture(report: WorkflowReport, steps: WorkflowStep[], info: WorkflowRunInfo, images?: FailureImage[],
    logs?: RunLogs, scope?: ReturnType<typeof analysisScope>) {
    this.clear()
    this.scope = scope
    if (logs) {
      for (const [index, scope] of logs.scopes)
        scope.application = failureApp(report.results[index], steps, scope.target.platform, logs.project)
      this.logs = { scopes: logs.scopes, source: logs.source }
      if (logs.bindings) this.timeline = new RunLogIndex(logs.source, report, steps, logs.bindings, logs.project)
    }
    this.data = redact(report, steps, info)
    if (!images) return
    const originals = new Map<number, string>()
    this.originals = originals
    report.results.forEach((row, index) => {
      const failed = row.steps.find(step => !step.ok)
      if (failed?.code !== 'ASSERTION_FAILED') return
      const image = images.find(item => item.device === row.device && item.index === failed.index)
      if (image) originals.set(index, createHash('sha256').update(image.png).digest('hex'))
    })
  }

  async eventLogs({ command, row, runId, index, token }: Record<string, unknown>): Promise<WorkflowResponse> {
    if (!this.data || this.data.id !== runId || typeof row !== 'number' || !Number.isInteger(row) ||
        typeof index !== 'number' || !Number.isInteger(index)) invalid()
    const device = this.data.devices[row]
    if (!device || !reportSteps(device).some(step => step.index === index)) invalid()
    if (command === 'check-run-logs') return { logsCurrent: this.timeline?.current(row, index, token) ?? false }
    if (!this.timeline) return { runLogs: 'unavailable' }
    return this.timeline.read(row, index)
  }

  async readLogs({ row, runId }: Record<string, unknown>): Promise<WorkflowResponse> {
    if (this.saving || !this.data || runId !== this.data.id ||
        typeof row !== 'number' || !Number.isInteger(row) || !this.data.devices[row]?.steps.some(step => !step.ok)) invalid()
    this.selection = undefined
    const logs = this.logs
    const scope = logs?.scopes.get(row)
    if (!logs || !scope) return { issueLogs: 'unavailable' }
    const { target, start, end, application } = scope
    const snapshot = await logs.source.read(target)
    if (typeof snapshot === 'string') return { issueLogs: snapshot }
    if (this.logs !== logs || !logs.source.current(snapshot.token)) return { issueLogs: 'unavailable' }
    // Keep no raw log records or filters. Only the edited preview can be saved.
    const { traces, ...buffer } = snapshot
    // Keep a separate empty candidate list when the buffer has exceptions
    // but no app matches. Never silently switch to exporting unrelated logs.
    const candidates = traces?.length ? traces.filter(trace => matchesProcess(trace.processName, application)) : undefined
    this.selection = { row, token: snapshot.token, belongs: snapshotLines({ rows: buffer.rows, traces: candidates }) }
    return { issueLogs: { ...buffer, start, end, application, traces: candidates } }
  }

  analysisEvidence({ runId, row, steps, logs }: Record<string, unknown>) {
    const scope = this.scope
    if (!scope || !this.data || this.data.id !== runId || typeof row !== 'number' || !Number.isInteger(row)) invalid()
    const platform = scope.platforms[row]
    const result = this.data.devices[row]
    if (!platform || !result) invalid()
    const evidence = selectSteps(steps, result.steps)
    const selected = this.selection
    if (logs !== undefined) {
      if (!isRecord(logs) || Object.keys(logs).length !== 3 || !selected || row !== selected.row ||
          selected.token !== logs.token || typeof logs.text !== 'string' || !this.logs?.source.current(selected.token))
        invalid()
      evidence.push(...selectLines(logs.text, logs.originals, selected.belongs, scope.filter))
    }
    const withLogs = logs !== undefined
    const current = () => scope === this.scope && (!withLogs || !!selected && selected === this.selection &&
      !!this.logs?.source.current(selected.token))
    return { platform, evidence, current }
  }

  async issue(value: Record<string, unknown>, save?: SaveReport): Promise<WorkflowResponse> {
    const { row, runId, description, screenshot, omitted, logs } = value
    if (!this.data || this.saving || runId !== this.data.id ||
        typeof row !== 'number' || !Number.isInteger(row) ||
        typeof description !== 'string' || description.length > 16000 ||
        (omitted !== undefined && omitted !== 'broken' && omitted !== 'released')) invalid()
    const result = this.data.devices[row]
    if (!result || result.verdict === 'verified' || result.verdict === 'executed' ||
        result.verdict === 'notApplicable') invalid()
    const available = !!this.originals?.has(row) && !omitted
    if (screenshot !== undefined && (!available || typeof screenshot !== 'string')) invalid()
    let checkLogs: (() => void) | undefined
    if (logs !== undefined) {
      if (!isRecord(logs) || typeof logs.token !== 'string' || typeof logs.text !== 'string' ||
          !logs.text.trim() || logs.text.length > 2097152 || Object.keys(logs).length !== 2) invalid()
      const token = logs.token
      checkLogs = () => {
        if (this.selection?.row !== row || this.selection.token !== token || !this.logs?.source.current(token))
          throw new AutomationFault('NOT_FOUND', 'Log connection expired')
      }
      checkLogs()
    }
    const text = [
      failureSummary(runId, result), '', t('flowIssueDescription'), description, '',
      ...(logs ? [t('reportLogSection'), logs.text, ''] : []),
      imageNote(result, !!this.originals, available, !!screenshot, omitted),
    ].join('\n')
    let html: string
    try {
      html = reportDocument({ text, screenshot })
    } catch {
      invalid()
    }
    if (screenshot) {
      const bytes = Buffer.from(screenshot.slice('data:image/png;base64,'.length), 'base64')
      const digest = createHash('sha256').update(bytes).digest('hex')
      if (this.originals?.values().some(original => original === digest)) invalid()
    }
    // Bind the save to exactly what was previewed, without keeping a second
    // copy of user text or image bytes after the dialog is closed.
    const digest = createHash('sha256').update(JSON.stringify([row, logs?.token])).update(html).digest('hex')
    if (value.command === 'preview-issue') {
      this.reviewed = digest
      return { issueText: text, issueId: result.issueId }
    }
    if (!save || this.reviewed !== digest) invalid()
    return this.write(html, save, checkLogs)
  }
  async handle(
    command: 'preview-report' | 'save-report',
    id: unknown,
    save?: (html: string) => Promise<boolean>,
  ): Promise<WorkflowResponse> {
    if (!this.data || id !== this.data.id || this.saving) invalid()
    if (command === 'preview-report') {
      this.preview = preview(this.data)
      return { preview: this.preview }
    }
    if (!this.preview || !save) invalid()
    return this.write(reportHtml(this.preview), save)
  }
  private async write(html: string, save: SaveReport, checkLogs?: () => void): Promise<WorkflowResponse> {
    this.saving = true
    try {
      const saved = await save(html, checkLogs)
      return { exportStatus: saved ? 'saved' : 'cancelled' }
    } catch {
      return { exportStatus: 'failed' }
    } finally {
      this.saving = false
    }
  }
}
