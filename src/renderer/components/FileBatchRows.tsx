// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import type { PropsWithChildren } from 'react'
import { t } from 'common/util'
import type { DeviceFileBatch, DeviceFileBatchItem, DeviceFileResult } from '../../common/deviceFiles'
import Style from './FileBatchRows.module.scss'

export type FileError = Extract<DeviceFileResult, { status: 'error' }>

export function fileError({ error, recoveryPath }: FileError) {
  switch (error) {
    case 'invalid': return t('deviceFilesInvalid')
    case 'unavailable': return t('targetNotConnected')
    case 'busy': return t('deviceFilesBusy')
    case 'permission': return t('deviceFilesPermission')
    case 'exists': return t('deviceFilesExists')
    case 'missing': return t('deviceFilesMissing')
    case 'directoryMissing': return t('deviceFilesDirectoryMissing')
    case 'notDirectory': return t('deviceFilesNotDirectory')
    case 'directoryPermission': return t('deviceFilesDirectoryPermission')
    case 'directoryIncomplete': return t('deviceFilesDirectoryIncomplete')
    case 'notFile': return t('deviceFilesNotFile')
    case 'notEmpty': return t('deviceFilesNotEmpty')
    case 'incomplete': return t('deviceFilesIncomplete')
    case 'localFolderChanged': return t('fileQueueFolderChanged')
    case 'renameUnsupported': return t('deviceFilesRenameUnsupported')
    case 'renameRecovery': return t('deviceFilesRenameRecovery', { path: recoveryPath || '' })
    case 'publishUnsupported': return t('deviceFilesPublishUnsupported')
    case 'publishRecovery': return t('deviceFilesPublishRecovery', { path: recoveryPath || '' })
    case 'downloadSaveUnsupported': return t('deviceFilesDownloadSaveUnsupported', { path: recoveryPath || '' })
    case 'downloadRecovery': return t('deviceFilesDownloadRecovery', { path: recoveryPath || '' })
    case 'digestUnsupported': return t('deviceFilesDigestUnsupported')
    case 'cleanupFailed': return t('deviceFilesCleanupFailed', { path: recoveryPath || '' })
    case 'transferPath': return t('deviceFilesTransferPath')
    case 'timeout': return t('deviceFilesTimeout')
    default: return t('deviceFilesFailed')
  }
}

export function batchSummary(batch: DeviceFileBatch) {
  const count = (state: DeviceFileBatchItem['status']) => batch.items.filter(item => item.status === state).length
  return t('fileQueueSummary', { done: count('done'), failed: count('failed'),
    skipped: count('skipped'), recovery: count('recovery') })
}

function itemState(status: DeviceFileBatchItem['status']) {
  switch (status) {
    case 'queued': return t('fileQueuePending')
    case 'transfer': return t('deviceFilesTransferring')
    case 'committing': return t('deviceFilesFinishing')
    case 'done': return t('fileQueueDone')
    case 'skipped': return t('fileQueueSkipped')
    case 'failed': return t('fileQueueFailed')
    case 'recovery': return t('fileQueueRecovery')
  }
}

export const FileBatchRows = observer(function FileBatchRows({ batch, children }: PropsWithChildren<{ batch: DeviceFileBatch }>) {
  return <div className={Style.queue}>
    <p>{t(batch.direction === 'upload' ? 'fileQueueUploadTo' : 'fileQueueDownloadFrom')}
      {' '}<bdi>{batch.deviceLabel}</bdi> · <bdi>{batch.deviceKey}</bdi> · <bdi>{batch.path}</bdi></p>
    {children}
    <ol>
      {batch.items.map((item, index) => {
        const reason = item.error === 'cancelled' ? t('fileQueueCancelled') : item.error === 'notFile' ? t('fileQueueUnsupported') :
          item.error && fileError({ status: 'error', error: item.error, recoveryPath: item.recoveryPath })
        return <li key={index} data-file-status={item.status}>
          <div><bdi>{item.name || t('deviceFilesUnsupportedName')}</bdi><small><bdi>{item.local}</bdi></small></div>
          <div>{itemState(item.status)}{reason && <small>{reason}</small>}</div>
        </li>
      })}
    </ol>
  </div>
})
