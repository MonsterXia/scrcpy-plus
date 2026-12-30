// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { MirrorPlatform } from 'common/types'
import { deviceFileBatchEvent, type DeviceFileBatch, type DeviceFileBatchUpdate } from '../../common/deviceFiles'
import { isMirrorMedia, mirrorMediaDirectory } from '../../common/mirrorMedia'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { batchSummary, FileBatchRows, fileError, type FileError } from './FileBatchRows'
import Status from './MirrorStatus.module.scss'
import Style from './MirrorMediaDrop.module.scss'

const packageName = /\.(apk|hap|ipa|apks|aab|app)$/i

function interceptDrop(files: File[]) {
  // Some native media files have no MIME type or a generic binary type.
  // Pass package drops through only with other packages or plain text notes.
  if (files.some(file => /^(image|video)\//i.test(file.type))) return true
  return files.some(file => packageName.test(file.name)) && files.some(file =>
    !packageName.test(file.name) && !(/\.txt$/i.test(file.name) && (!file.type || file.type === 'text/plain')))
}

interface Upload {
  stage: 'preparing' | 'confirm' | 'progress' | 'result' | 'error'
  excluded: string[]
  batch?: DeviceFileBatch
  error?: FileError | 'ios' | 'temporary' | 'unsupported'
  stopping?: boolean
}

function describe(error: NonNullable<Upload['error']>, platform?: MirrorPlatform) {
  if (error === 'ios') return t('mirrorMediaIos')
  if (error === 'temporary') return t('mirrorMediaTemporary')
  if (error === 'unsupported') return t('mirrorMediaUnsupported')
  if ((error.error === 'permission' || error.error === 'directoryPermission') &&
    (platform === 'android' || platform === 'harmony')) {
    return t('mirrorMediaNoWrite', { path: mirrorMediaDirectory(platform) })
  }
  return <>{fileError(error)}{error.error === 'unavailable' && <p>{t('mirrorMediaReconnect')}</p>}</>
}

export default observer(function MirrorMediaDrop({ platform, connected, temporary }: {
  platform?: MirrorPlatform
  connected: boolean
  temporary?: boolean
}) {
  const [upload, setUpload] = useState<Upload>()
  const pending = useRef<string | undefined>(undefined)
  const [thumbnail, setThumbnail] = useState(false)
  const body = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    // The user may have scrolled to the last file before starting the batch.
    if (body.current?.parentElement) body.current.parentElement.scrollTop = 0
  }, [upload?.stage])

  useLayoutEffect(() => {
    // A modal in a background thumbnail would block its switch-back button.
    const app = document.getElementById('app')
    if (!app) return
    const read = () => setThumbnail(app.inert)
    const changes = new MutationObserver(read)
    changes.observe(app, { attributes: true, attributeFilter: ['inert'] })
    read()
    return () => changes.disconnect()
  }, [])

  useLayoutEffect(() => {
    const off = main.on(deviceFileBatchEvent, (id: string, update: DeviceFileBatchUpdate) => {
      if (id !== pending.current) return
      setUpload(current => {
        if (!current) return
        if (update.stage === 'confirm') return { ...current, stage: 'confirm', batch: update.batch }
        const { batch } = current
        if (!batch) return current
        return { ...current, batch: { ...batch, items: batch.items.map((item, index) =>
          index === update.index ? update.item : item) } }
      })
    })
    return () => {
      off()
      const id = pending.current
      pending.current = undefined
      if (id) void main.cancelMirrorMedia(id).catch(() => {})
    }
  }, [])

  useLayoutEffect(() => {
    async function prepare(excluded: string[]) {
      const id = window.crypto.randomUUID()
      pending.current = id
      setUpload({ stage: 'preparing', excluded })
      try {
        // Preload can read the native files only during this drop event.
        const result = await main.runMirrorMedia(id)
        if (pending.current !== id) return
        if (result.status === 'batch') setUpload({ stage: 'result', excluded, batch: result.batch })
        else if (result.status === 'cancelled') setUpload(undefined)
        else setUpload({ stage: 'error', excluded, error: result.status === 'error' ? result : { status: 'error', error: 'failed' } })
      } catch {
        if (pending.current === id) setUpload({ stage: 'error', excluded, error: { status: 'error', error: 'failed' } })
      } finally {
        if (pending.current === id) pending.current = undefined
      }
    }
    const over = (event: DragEvent) => {
      if (event.dataTransfer?.types?.includes('Files')) event.preventDefault()
    }
    const drop = (event: DragEvent) => {
      if (event.defaultPrevented || !event.dataTransfer?.files.length) return
      const blocked = !!pending.current || !!document.querySelector('dialog[open]')
      const files = Array.from(event.dataTransfer.files)
      const names = files.map(file => file.name)
      const supported = names.some(isMirrorMedia)
      if (!blocked && !supported && !interceptDrop(files)) {
        if (!platform || platform === 'ios') event.preventDefault()
        return
      }
      // Claim mixed drops before Android's React handler and Harmony's package listener.
      event.preventDefault()
      event.stopPropagation()
      if (blocked) return
      const excluded = names.filter(name => !isMirrorMedia(name))
      if (platform === 'ios' || temporary || !connected || !platform) {
        setUpload({ stage: 'error', excluded, error: platform === 'ios' ? 'ios' : temporary ? 'temporary' :
          { status: 'error', error: 'unavailable' } })
      } else if (!supported) {
        setUpload({ stage: 'error', excluded, error: 'unsupported' })
      } else void prepare(excluded)
    }
    document.addEventListener('dragover', over, true)
    document.addEventListener('drop', drop, true)
    return () => {
      document.removeEventListener('dragover', over, true)
      document.removeEventListener('drop', drop, true)
    }
  }, [platform, connected, temporary])

  if (!upload || thumbnail) return null
  const { stage, batch, error, excluded, stopping } = upload
  const ended = stage === 'result' || stage === 'error'
  const queued = batch?.items.filter(item => item.status === 'queued').length ?? 0
  const active = batch?.items.findIndex(item => item.status === 'transfer' || item.status === 'committing') ?? -1
  const exclusions = excluded.length > 0 && <div className={Style.excluded}>
    {t(excluded.some(name => packageName.test(name)) ? 'mirrorMediaPackagesExcluded' : 'mirrorMediaOtherExcluded')}
    <ul>{excluded.map((name, index) => <li key={index}><bdi>{name}</bdi></li>)}</ul>
  </div>
  const dismiss = () => {
    const id = pending.current
    if (!id) return setUpload(undefined)
    if (stopping) return
    setUpload({ ...upload, stopping: true })
    void main.cancelMirrorMedia(id).catch(() => {
      if (pending.current === id) setUpload(current => current && { ...current, stopping: false,
        error: { status: 'error', error: 'failed' } })
    })
  }
  const confirm = () => {
    const id = pending.current
    if (!id || !connected || !queued || stopping || stage !== 'confirm') return
    setUpload({ ...upload, stage: 'progress' })
    void main.confirmMirrorMedia(id).catch(() => {
      if (pending.current === id) dismiss()
    })
  }
  return <div className={`${Status.theme} ${Style.media}`}>
    <Dialog title={t('mirrorMediaTitle')} onDismiss={dismiss} footer={<DialogFooter>
      {stage === 'confirm' && <button type="button" data-media-upload="confirm" data-tone="primary"
        disabled={!connected || !queued || stopping} onClick={confirm}>{t('fileQueueStart', { count: queued })}</button>}
      <button type="button" data-confirm-cancel="" data-media-upload={ended ? 'close' : 'cancel'}
        disabled={stopping} onClick={dismiss}>
        {t(ended ? 'close' : batch?.items[active]?.status === 'committing' ? 'fileQueueStopAfter' : 'cancel')}
      </button>
    </DialogFooter>}>
      <div ref={body} data-media-stage={stage}>
        {error && <div role="alert">{describe(error, platform)}</div>}
        {!connected && stage === 'confirm' && <div role="alert">{t('targetNotConnected')}</div>}
        {(stopping || (stage !== 'confirm' && stage !== 'error')) && <strong role="status">
          {stage === 'result' && batch ? batchSummary(batch) : stopping ? t('fileQueueStopping') :
            batch && active >= 0 ? <>{t('fileQueueProgress', { index: active + 1, total: batch.items.length })}
              {' · '}<bdi>{batch.items[active].name}</bdi></> : t('deviceFilesWorking')}
        </strong>}
        {batch ? <FileBatchRows batch={batch}>{exclusions}</FileBatchRows> : exclusions}
      </div>
    </Dialog>
  </div>
})
