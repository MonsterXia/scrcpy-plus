// SPDX-License-Identifier: MIT
import escape from '@scrcpy-plus/utilities/escape'
import { getLocale, t } from '../../common/util'
import { invalid } from '../../common/automation/protocol'
import type {
  ReportPreview,
  WorkflowResponse,
  WorkflowRunInfo,
} from '../../common/automation/desktopWorkflow'
import type { WorkflowReport, WorkflowStep } from '../../common/automation/workflow'
import { isAssertion, reportSteps, skippedAssertions, workflowVerdict } from '../../common/automation/workflowVerdict'
import { actionNames, reason, verdictLabel } from '../../common/automation/workflowLabels'

// Take only structured outcome fields. Never retain identifiers, names,
// parameters, messages, images or hierarchy fragments for this export.
function redact(report: WorkflowReport, script: WorkflowStep[], info: WorkflowRunInfo) {
  return {
    id: info.id,
    retryOf: info.retryOf,
    elapsedMs: report.elapsedMs,
    checks: script.some(isAssertion),
    devices: report.results.map(
      (row) =>
        ({
          verdict: workflowVerdict(row, script),
          elapsedMs: row.elapsedMs,
          skipped: row.skipped,
          unchecked: skippedAssertions(row, script),
          cleanupFailed: row.cleanupFailed,
          steps: reportSteps(row).map(step => {
            const { index, action } = step
            if ('reason' in step) return { index, action, platform: step.platform, reason: step.reason }
            const { ok, elapsedMs, code, outcome } = step
            return { index, action, ok, elapsedMs, code, outcome }
          }),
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
    run: retryOf === undefined ? t('flowRunId', { id }) : t('flowRetryResult', { id, original: retryOf }),
    devices: devices.map((row, i) => ({
      name: t('flowAnonymousDevice', { number: i + 1 }),
      verdict: verdictLabel(row.verdict),
      time: time(row.elapsedMs),
      steps: row.steps.map((step) => ({
        action: step.index + ' · ' + labels[step.action],
        result: reason(step),
        time: step.reason ? '' : time(step.elapsedMs),
        ...(step.reason ? {} : { ok: step.ok }),
      })),
      notes: [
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

export class WorkflowExport {
  private data?: ReturnType<typeof redact>
  private preview?: ReportPreview
  private saving = false
  clear() {
    this.data = this.preview = undefined
  }
  capture(report: WorkflowReport, steps: WorkflowStep[], info: WorkflowRunInfo) {
    this.clear()
    this.data = redact(report, steps, info)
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
    this.saving = true
    try {
      const saved = await save(reportHtml(this.preview))
      return { exportStatus: saved ? 'saved' : 'cancelled' }
    } catch {
      return { exportStatus: 'failed' }
    } finally {
      this.saving = false
    }
  }
}
