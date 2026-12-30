// SPDX-License-Identifier: MIT
import { t } from 'common/util'
import { defaultWaitMs, type PlatformSkip, type StepReport, type WorkflowStep } from './workflow'
import type { PhonePlatform } from './phone'
import { isAssertion, type workflowVerdict } from './workflowVerdict'
import type { AppVersion, SmokeEvidence } from './smoke'
import type { HistoryEntry } from './workflowHistory'

export function entryTitle(entry: HistoryEntry) {
  if (entry.retryOf === undefined) return t('historyInitialEntry', { id: entry.id })
  return entry.retryOf === null
    ? t('historyUnlinked', { id: entry.id })
    : t('historyRetried', { id: entry.id, source: entry.retryOf })
}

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
    wait_clickable: t('flowWaitClickable'),
    wait_gone: t('flowWaitGone'),
    tap: t('flowTap'),
    swipe: t('flowSwipe'),
    type: t('flowType'),
    open_app: t('flowOpen'),
    open_link: t('flowOpenLink'),
    back: t('back'),
    home: t('home'),
    key: t('flowKey'),
    pause: t('flowPause'),
    observe: t('flowObserve'),
    scroll: t('flowScroll'),
  }
}

export function targetSummary(step: Extract<WorkflowStep, { control: string } | { action: 'wait_gone' }>) {
  if (step.action === 'tap') return t('flowProjectControl', { control: step.control })
  const ms = step.timeoutMs ?? defaultWaitMs
  return 'text' in step
    ? t('flowWaitTextSummary', { text: step.text, ms })
    : t('flowWaitSummary', { control: step.control, ms })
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
  if (step.link) {
    const { receipt, state } = step.link
    const dispatch = {
      accepted: t('appLinkAccepted'), rejected: t('appLinkRejected'), unmatched: t('appLinkNoMatch'),
      unknown: t('appLinkUnknown'), unsent: t('appLinkUnsent'),
    }[receipt]
    const page = {
      matched: t('appLinkMatched'), chooser: t('appLinkChooser'), wrongApp: t('appLinkWrong'),
      timeout: t('appLinkTimeout'), unavailable: t('appLinkUnavailable'), disconnected: t('appLinkDisconnected'),
      rejected: t('appLinkNotChecked'), unmatched: t(receipt === 'unsent' ? 'appLinkNoMatch' : 'appLinkNotChecked'),
      cancelled: t('appLinkCancelled'), browser: t('appLinkBrowser'),
    }[state]
    return t('flowLinkOutcome', { dispatch, page })
  }
  if (step.ok) return t(isAssertion(step) ? 'flowPassed' : 'flowExecuted')
  if (step.outcome === 'unknown' || step.code === 'OUTCOME_UNKNOWN') return t('flowUncertain')
  if (step.outcome === 'completed') return t('flowAfterAction')
  if (step.waitReason) {
    return {
      missing: t('flowWaitMissing'),
      present: t('flowWaitPresent'),
      empty: t('flowWaitEmpty'),
      ambiguous: t('flowWaitAmbiguous'),
      disabled: t('flowWaitDisabled'),
      hidden: t('flowWaitHidden'),
      obscured: t('flowWaitObscured'),
      unreachable: t('flowWaitUnreachable'),
      incomplete: t('flowWaitIncomplete'),
      'read-failed': t('flowWaitReadFailed'),
      'wrong-app': t('flowWaitWrongApp'),
      unmapped: t('flowWaitUnmapped'),
      disconnected: t('flowWaitDisconnected'),
    }[step.waitReason]
  }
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
