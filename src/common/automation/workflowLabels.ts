// SPDX-License-Identifier: MIT
import { t } from 'common/util'
import type { PlatformSkip, StepReport, WorkflowStep } from './workflow'
import type { PhonePlatform } from './phone'
import { isAssertion, type workflowVerdict } from './workflowVerdict'
import type { AppVersion, SmokeEvidence } from './smoke'

export function smokeNotes({ platform, target, installed, reason, slot }: SmokeEvidence, tested = true) {
  const format = (value?: AppVersion) => t('smokeBuild', {
    version: value?.version || '—', build: value?.versionCode || '—',
  })
  const notes = [t('smokeVersions', {
    platform: platformName(platform), target: format(target), observed: format(installed),
  })]
  if (slot) notes[0] = t('smokeSlot', { slot }) + ' · ' + notes[0]
  if (reason) notes.push({
    install: t('smokeInstall'), identity: t('smokeIdentity'), version: t('smokeVersion'),
    evidence: t('smokeEvidence'), connection: t('smokeConnection'), user: t('smokeUser'),
    excluded: t('smokeExcluded'), cancelled: t('smokeCancelled'), preflight: t('smokePreflight'),
    foreground: t('smokeForeground'),
  }[reason])
  else if (tested) notes.push(t('smokeTested', { version: format(installed) }))
  return notes
}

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
    notApplicable: t('flowNotApplicable'),
    untested: t('smokeUntested'),
    unknown: t('flowUnknown'),
    completed: t('flowLostScreen'),
    cancelled: t('flowCancelled'),
    assertionFailed: t('flowAssertionFailed'),
    failed: t('flowFailed'),
    executed: t('flowUnverified'),
    verified: t('flowVerified'),
  }[verdict]
}

export function platformName(platform: PhonePlatform) {
  return { android: t('mcpAndroid'), harmony: t('mcpHarmony'), ios: 'iOS' }[platform]
}

export function reason(step: StepReport | PlatformSkip) {
  if ('reason' in step) return t('flowPlatformSkip', { platform: platformName(step.platform) })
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
    case 'UNAUTHORIZED':
      return t('flowUnauthorized')
    case 'INVALID_ARGUMENT':
      return t('flowRunError')
    default:
      return t('flowUnavailable')
  }
}
