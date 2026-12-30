// SPDX-License-Identifier: MIT
import type { McpAccess } from './mcp'
import { AutomationFault, isRecord, transportOperations } from './protocol'
import { invalidLinkStep } from './workflowLink'
import {
  desktopAccess,
  isVariableName,
  maxSteps,
  parseStep,
  parseWorkflow,
  stepPermission,
  variableNames,
  workflowShape,
  type Workflow,
  type WorkflowStep,
} from './workflow'

export const maxDraftLength =
  transportOperations['workflow.draft'].parameters.script.maxLength!

export interface WorkflowDraft {
  id: string
  source?: 'recording'
  script: Workflow
  allow: readonly McpAccess[]
  expiresAt: number
}

interface DraftStep {
  index: number
  parsed?: WorkflowStep
  action?: WorkflowStep['action']
  access?: McpAccess
  errors: ('invalid' | 'variable' | 'permission')[]
}

// Report every affected step. Even an incomplete tap must carry an input
// warning, so identify the action independently of parsing its parameters.
export function inspectDraft(value: unknown, allow: readonly McpAccess[]) {
  const { errors, steps: raw } = workflowShape(value)
  const parsed: WorkflowStep[] = []
  const steps = Array.from(raw.slice(0, maxSteps), (item, i): DraftStep => {
    const kind = isRecord(item) ? stepPermission(item.action) : undefined
    const issues: DraftStep['errors'] = []
    let step: WorkflowStep | undefined
    try {
      step = parseStep(item, desktopAccess)
      parsed.push(step)
    } catch (error) {
      if (!(error instanceof AutomationFault)) throw error
      issues.push(
        isRecord(item) &&
          item.action === 'type' &&
          !isVariableName(item.variable)
          ? 'variable'
          : 'invalid'
      )
    }
    if (kind && !allow.includes(kind.access)) issues.push('permission')
    return { index: i + 1, ...kind, parsed: step, errors: issues }
  })
  if (parsed.length === steps.length) {
    const misplaced = invalidLinkStep(parsed)
    if (misplaced >= 0) steps[misplaced].errors.push('invalid')
    if (variableNames(parsed).length > maxSteps) errors.push('fields')
  }
  const valid = !errors.length && steps.every((step) => !step.errors.length)
  return { valid, errors, steps, variables: variableNames(parsed) }
}

// Only indices and fixed error categories cross the client boundary.
export function parseDraft(
  value: unknown,
  allow: readonly McpAccess[]
): Workflow {
  const inspection = inspectDraft(value, allow)
  if (!inspection.valid) {
    const denied = inspection.steps.some((step) =>
      step.errors.includes('permission')
    )
    const issues = inspection.steps
      .filter((step) => step.errors.length)
      .map((step) => 'Step ' + step.index + ': ' + step.errors.join(', '))
    throw new AutomationFault(
      denied ? 'UNAUTHORIZED' : 'INVALID_ARGUMENT',
      [...inspection.errors, ...issues].join('; ')
    )
  }
  return parseWorkflow(value, allow)
}
