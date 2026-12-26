// SPDX-License-Identifier: MIT
import { t } from 'common/util'
import type { StepReport, WorkflowStep } from './workflow'
import { isAssertion, type workflowVerdict } from './workflowVerdict'

export function actionNames(): Record<WorkflowStep['action'], string> {
  return {
    assert_text: t('flowHasText'),
    assert_not_text: t('flowNoText'),
    assert_app: t('flowTop'),
    wait: t('flowWait'),
    tap: t('flowTap'),
    swipe: t('flowSwipe'),
    type: t('flowType'),
    open_app: t('flowOpen'),
    back: t('back'),
    home: t('home'),
    key: t('flowKey'),
    pause: t('flowPause'),
    observe: t('flowObserve'),
    scroll: t('flowScroll'),
  }
}

export function verdictLabel(verdict: ReturnType<typeof workflowVerdict>) {
  return {
    unknown: t('flowUnknown'),
    completed: t('flowLostScreen'),
    cancelled: t('flowCancelled'),
    assertionFailed: t('flowAssertionFailed'),
    failed: t('flowFailed'),
    executed: t('flowUnverified'),
    verified: t('flowVerified'),
  }[verdict]
}

export function reason(step: StepReport) {
  if (step.ok) return t(isAssertion(step) ? 'flowPassed' : 'flowExecuted')
  if (step.outcome === 'unknown' || step.code === 'OUTCOME_UNKNOWN') return t('flowUncertain')
  if (step.outcome === 'completed') return t('flowAfterAction')
  switch (step.code) {
    case 'ASSERTION_FAILED':
      return t('flowAssertion')
    case 'AMBIGUOUS_TARGET':
      return t('flowAmbiguous')
    case 'SCREEN_CHANGED':
      return t('flowOrientation')
    case 'NOT_FOUND':
      return t('flowMissing')
    case 'TIMEOUT':
      return t('flowTimeout')
    case 'CANCELLED':
      return t('flowInterrupted')
    case 'BUSY':
      return t('flowBusy')
    case 'UNSUPPORTED':
      return t('flowUnsupported')
    case 'INVALID_ARGUMENT':
      return t('flowRunError')
    default:
      return t('flowUnavailable')
  }
}
