// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { observable, runInAction } from 'mobx'
import { t } from 'common/util'
import type { DeviceFileBatch } from '../../../../common/deviceFiles'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { batchSummary, FileBatchRows } from '../../../components/FileBatchRows'
import Style from './DeviceFiles.module.scss'

// Keep completed queues visible across device changes. Recovery paths also
// have their own persisted notices, independent of these session summaries.
export const completedBatches = observable.map<string, DeviceFileBatch>(undefined, { deep: false })

interface Props {
  batch: DeviceFileBatch
  confirming: boolean
  stopping: boolean
  confirm: () => void
  cancel: () => void
}

export const FileBatch = observer(function FileBatch({ batch, confirming, stopping, confirm, cancel }: Props) {
  const rows = <FileBatchRows batch={batch} />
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

export const FileBatchResults = observer(function FileBatchResults() {
  if (!completedBatches.size) return null
  return <div className={Style.queueResults}>
    {Array.from(completedBatches, ([id, batch]) => {
      return <details key={id} open>
        <summary>{batchSummary(batch)} · <bdi>{batch.deviceLabel}</bdi></summary>
        <FileBatchRows batch={batch} />
        <button type="button" onClick={() => runInAction(() => completedBatches.delete(id))}>{t('fileQueueDismiss')}</button>
      </details>
    }).reverse()}
  </div>
})
