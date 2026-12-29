// SPDX-License-Identifier: MIT
import type { WorkflowCheckpoint } from 'common/automation/desktopWorkflow'
import { t } from 'common/util'

type Stored = WorkflowCheckpoint['frames'][number]['shot']

export function missingShot(shot: Stored, checkpoint: boolean) {
  switch (shot.status) {
    case 'timeout': return t('compareTimeout')
    case 'disconnected': return t('compareGone')
    case 'failed': return t('checkpointFailed')
    case 'cancelled': return t('flowCancelled')
    case 'missed': return t('checkpointMissed')
    case 'platform': return t('checkpointPlatform')
    case 'unavailable':
      if ('reason' in shot && shot.reason === 'limit') return t('checkpointLimit')
      if ('reason' in shot && shot.reason === 'generation') return t('anchorGeneration')
  }
  return t(checkpoint ? 'checkpointUnavailable' : 'compareFailed')
}
