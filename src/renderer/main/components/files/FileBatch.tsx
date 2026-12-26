// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { observable, runInAction } from 'mobx'
import { t } from 'common/util'
import type { DeviceFileBatch, DeviceFileBatchItem, DeviceFileResult } from '../../../../common/deviceFiles'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import Style from './DeviceFiles.module.scss'

type Describe = (result: Extract<DeviceFileResult, { status: 'error' }>) => string

// Keep completed queues visible across device changes. Recovery paths also
// have their own persisted notices, independent of these session summaries.
export const completedBatches = observable.map<string, DeviceFileBatch>(undefined, { deep: false })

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

const Rows = observer(function Rows({ batch, describe }: { batch: DeviceFileBatch; describe: Describe }) {
  return <div className={Style.queue}>
    <p>{t(batch.direction === 'upload' ? 'fileQueueUploadTo' : 'fileQueueDownloadFrom')}
      {' '}<bdi>{batch.deviceLabel}</bdi> · <bdi>{batch.deviceKey}</bdi> · <bdi>{batch.path}</bdi></p>
    <ol>
      {batch.items.map((item, index) => {
        const reason = item.error === 'cancelled' ? t('fileQueueCancelled') : item.error === 'notFile' ? t('fileQueueUnsupported') :
          item.error && describe({ status: 'error', error: item.error, recoveryPath: item.recoveryPath })
        return <li key={index} data-file-status={item.status}>
          <div><bdi>{item.name || t('deviceFilesUnsupportedName')}</bdi><small><bdi>{item.local}</bdi></small></div>
          <div>{itemState(item.status)}{reason && <small>{reason}</small>}</div>
        </li>
      })}
    </ol>
  </div>
})

interface Props {
  batch: DeviceFileBatch
  confirming: boolean
  stopping: boolean
  confirm: () => void
  cancel: () => void
  describe: Describe
}

export const FileBatch = observer(function FileBatch({ batch, confirming, stopping, confirm, cancel, describe }: Props) {
  const rows = <Rows batch={batch} describe={describe} />
  const activeIndex = batch.items.findIndex(item => item.status === 'transfer' || item.status === 'committing')
  const total = batch.items.length
  if (confirming) return <Dialog title={t('fileQueueConfirm')} size="wide" onDismiss={cancel}
    footer={<DialogFooter>
      <button type="button" data-tone="primary" onClick={confirm}>{t('fileQueueStart', {
        count: batch.items.filter(item => item.status === 'queued').length,
      })}</button>
      <button type="button" onClick={cancel}>{t('cancel')}</button>
    </DialogFooter>}>
    {rows}
  </Dialog>
  return <section className={Style.queuePanel}>
    <div className={Style.actions}>
      <strong role="status">{stopping ? t('fileQueueStopping') : activeIndex < 0 ? t('deviceFilesWorking') :
        t('fileQueueProgress', { index: activeIndex + 1, total })}
        {activeIndex >= 0 && <> · <bdi>{batch.items[activeIndex].name}</bdi></>}</strong>
      <button type="button" disabled={stopping} onClick={cancel}>
        {t(batch.items[activeIndex]?.status === 'committing' ? 'fileQueueStopAfter' : 'cancel')}
      </button>
    </div>
    {rows}
  </section>
})

export const FileBatchResults = observer(function FileBatchResults({ describe }: { describe: Describe }) {
  if (!completedBatches.size) return null
  return <div className={Style.queueResults}>
    {Array.from(completedBatches, ([id, batch]) => {
      const count = (state: DeviceFileBatchItem['status']) => batch.items.filter(item => item.status === state).length
      return <details key={id} open>
        <summary>{t('fileQueueSummary', { done: count('done'), failed: count('failed'),
          skipped: count('skipped'), recovery: count('recovery') })} · <bdi>{batch.deviceLabel}</bdi></summary>
        <Rows batch={batch} describe={describe} />
        <button type="button" onClick={() => runInAction(() => completedBatches.delete(id))}>{t('fileQueueDismiss')}</button>
      </details>
    }).reverse()}
  </div>
})
