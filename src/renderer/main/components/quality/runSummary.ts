// SPDX-License-Identifier: MIT
import { createContext, useContext, useEffect } from 'react'
import { workflowVerdict } from 'common/automation/workflowVerdict'
import type { WorkflowReport, WorkflowStep } from 'common/automation/workflow'

export interface QualityRun {
  state: 'failed' | 'passed' | 'cancelled' | 'executed' | 'incomplete'
  failures: number[]
  elapsedMs: number
  samples: number
  editing: boolean
}

// Publish counts and ordinal numbers only. The editor owns the report and the
// lifetime of screenshots, checkpoint groups, device identifiers and timelines.
export function summarizeRun(report: WorkflowReport, steps: WorkflowStep[], samples: number, editing: boolean): QualityRun {
  const verdicts = report.results.map(row => workflowVerdict(row, steps))
  const failed = (verdict: typeof verdicts[number]) => verdict === 'failed' || verdict === 'assertionFailed'
  const failures = report.results.flatMap((row, i) => failed(verdicts[i])
    ? row.steps.filter(step => !step.ok).map(step => step.index) : [])
  const state = verdicts.some(failed) || report.preflight?.length ? 'failed'
    : verdicts.includes('cancelled') ? 'cancelled'
    : !verdicts.length || !report.passed || !verdicts.every(v => v === 'verified' || v === 'executed') ? 'incomplete'
    : verdicts.every(v => v === 'verified') ? 'passed' : 'executed'
  return { state, failures: [...new Set(failures)].sort((a, b) => a - b), elapsedMs: report.elapsedMs, samples, editing }
}

export const QualityPublisher = createContext<((run?: QualityRun) => void) | undefined>(undefined)

export function useQualityRun(report: WorkflowReport | undefined, steps: WorkflowStep[], samples: number, editing: boolean) {
  const publish = useContext(QualityPublisher)
  useEffect(() => {
    publish?.(report && summarizeRun(report, steps, samples, editing))
  }, [publish, report, steps, samples, editing])
  useEffect(() => () => publish?.(undefined), [publish])
}
