// SPDX-License-Identifier: MIT
import { AutomationFault, checkContext, isRecord, type AutomationContext } from '../common/automation/protocol'
import type { StepReport, WorkflowStep } from '../common/automation/workflow'
import { linkOutcome, resolveLink } from '../common/automation/workflowLink'
import type { PhoneLease, PhoneRequest, WorkflowTarget } from './phoneSession'
import { StepFailure } from './phoneSteps'

type Summary = NonNullable<StepReport['link']>

export async function dispatchLink(
  step: Extract<WorkflowStep, { action: 'open_link' }>, bundle: string, variables: Record<string, string>,
  lease: PhoneLease, link: WorkflowTarget['link'], call: PhoneRequest, context: AutomationContext,
  record: (value: Summary) => void,
) {
  if (!link) throw new AutomationFault('UNAVAILABLE', 'Link preflight required')
  const { device, platform } = lease
  const url = resolveLink(step.url, variables)
  checkContext(context)
  let result: Summary
  try {
    const reply = await call('apps.link', { device, platform, bundle, ...link, url, marker: step.marker }, context)
    result = linkOutcome(reply)
    if (result.state === 'matched' && (!isRecord(reply) || reply.foreground !== bundle))
      result = { receipt: result.receipt, state: 'unavailable' }
  } catch (error) {
    if (error instanceof AutomationFault && error.outcome === 'not-started' && error.code !== 'OUTCOME_UNKNOWN') throw error
    result = { receipt: 'unknown', state: 'unavailable' }
  }
  record(result)
  const { receipt, state } = result
  if (receipt === 'unknown') throw new AutomationFault('OUTCOME_UNKNOWN', 'Check the device before continuing', 'unknown')
  if (receipt !== 'accepted') throw new AutomationFault(state === 'cancelled' ? 'CANCELLED' : 'UNAVAILABLE', 'Link unavailable')
  if (state !== 'matched') {
    if (state === 'cancelled' || state === 'disconnected' || state === 'unavailable')
      throw new AutomationFault(state === 'cancelled' ? 'CANCELLED' : 'UNAVAILABLE', 'Link verification unavailable', 'completed')
    throw new StepFailure('ASSERTION_FAILED', 'Link destination could not be verified')
  }
  checkContext(context)
}
