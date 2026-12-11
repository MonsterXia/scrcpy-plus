import { DialogFooter } from 'share/renderer/dialog/Dialog'
import { observer } from 'mobx-react-lite'
import { useEffect, useRef, useState } from 'react'
import type { UpdateAction, UpdateState } from 'common/types'
import { t } from 'common/util'
import Style from './App.module.scss'

function formatBytes(bytes: number) {
  if (bytes < 1000) return `${bytes} B`
  if (bytes < 1e6) return `${Math.round(bytes / 1000)} KB`
  if (bytes < 1e9) return `${(bytes / 1e6).toFixed(2)} MB`
  return `${(bytes / 1e9).toFixed(2)} GB`
}

function updateContent(state: UpdateState): { title: string, description?: string, label?: string, action?: UpdateAction } {
  const release = { label: t('updateOpenReleases'), action: 'openRelease' as const }
  const done = { label: t('updateOK'), action: 'close' as const }
  const cancel = { label: t('updateCancel'), action: 'cancel' as const }
  const version = state.latestVersion
  switch (state.status) {
    case 'checking': return { title: t('checkingForUpdates'), ...cancel }
    case 'available': return {
      title: t('updateFoundTitle'),
      description: t('updateFoundDescription', { name: state.productName, version }),
      ...(state.canDownload ? { label: t('updateDownload'), action: 'download' } : release),
    }
    case 'downloading': {
      switch (state.download?.phase) {
        case 'waiting': return { title: t('updateWaiting'), ...cancel }
        case 'retrying': return { title: t('updateRetrying'), ...cancel }
        case 'verifying': return { title: t('updateVerifying'), ...cancel }
        default: return { title: t('updateDownloading', { version }), ...cancel }
      }
    }
    case 'downloadFailed': return {
      title: t('updateDownloadFailedTitle'), description: t('updateDownloadFailedDescription'),
      label: t('updateRetryDownload'), action: 'download',
    }
    case 'ready': return {
      title: t('updateReadyTitle'), description: t('updateReadyDescription', { name: state.productName }),
      label: t('updateRestartAndInstall'), action: 'install',
    }
    case 'installing': return { title: t('updateInstalling'), description: t('updateInstallingDescription') }
    case 'installFailed': return {
      title: t('updateInstallFailedTitle'), description: t('updateInstallFailedDescription'), ...release,
    }
    case 'error': return { title: t('updateFailedTitle'), description: t('updateFailedDescription'), ...done }
    case 'unavailable': return {
      title: t('updateUnsupportedTitle'), description: t('updateUnsupportedDescription', { version }), ...done,
    }
    case 'upToDate': return {
      title: t('updateCurrentTitle'),
      description: version && version !== state.currentVersion
        ? t('updateNoNewerDescription', { version })
        : t('updateCurrentDescription', { name: state.productName, version: state.currentVersion }),
      ...done,
    }
  }
}

export default observer(function UpdateApp() {
  const [state, setState] = useState<UpdateState>({ status: 'checking', productName: PRODUCT_NAME, currentVersion: VERSION })
  const [acting, setActing] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let active = true
    let received = false
    const update = (value: UpdateState) => { if (active) { received = true; setState(value) } }
    const unsubscribe = main.on('updateState', update)
    void main.getUpdateState().then((value) => {
      if (active && !received) setState(value)
    }).catch(() => {
      if (active && !received) setState(value => ({ ...value, status: 'error' }))
    })
    return () => { active = false; unsubscribe() }
  }, [])
  useEffect(() => { panel.current?.focus() }, [state.status])

  async function act(action: UpdateAction) {
    if (acting) return
    setActing(true)
    try { await main.updateAction(action) }
    catch { setState(value => ({ ...value, status: 'error' })) }
    finally { setActing(false) }
  }

  const { title, description, label, action } = updateContent(state)
  const transfer = state.status === 'checking' || state.status === 'downloading'
  const busy = transfer || state.status === 'installing'
  const showLater = action === 'download' || action === 'install' || action === 'openRelease'
  const download = state.status === 'downloading' ? state.download : undefined
  const progress = state.status === 'downloading' ? state.progress : undefined

  return <div
    ref={panel}
    tabIndex={-1}
    className={`${Style.panel} ${busy ? Style.checking : Style.result}`}
    role="dialog"
    aria-labelledby="update-heading"
    onKeyDown={event => {
      if (event.key === 'Escape' && action) {
        event.preventDefault()
        void act(transfer ? 'cancel' : 'close')
      } else if (event.key === 'Enter' && event.target === event.currentTarget && action && action !== 'install') {
        event.preventDefault()
        void act(action)
      }
    }}
  >
    <div className={Style.content}>
      <span className={Style.icon} aria-hidden="true" />
      <section>
        <div aria-live="polite">
          <h1 id="update-heading">{title}</h1>
          {description && <p>{description}</p>}
          {state.releaseOpenFailed && <p>{t('updateReleaseOpenFailed')}</p>}
        </div>
        {transfer && <div className={Style.transfer}>
          <div className={Style.progress} role="progressbar" aria-labelledby="update-heading" aria-valuenow={progress} data-determinate={progress !== undefined}>
            <span className={Style.indeterminate} />
            <span className={Style.determinate} style={{ transform: `scaleX(${(progress ?? 0) / 100})` }} />
          </div>
          {progress !== undefined && <span aria-hidden="true">{`${progress}%`}</span>}
        </div>}
        {download && <div className={Style.metrics}>
          <span>{formatBytes(download.transferred)} / {formatBytes(download.total)}</span>
          {download.phase !== 'verifying' && <span>{t('updateSpeed', { speed: formatBytes(download.bytesPerSecond) })}</span>}
        </div>}
      </section>
    </div>
    {action && <DialogFooter className={Style.actions}>
      <button type="button" data-tone={transfer ? undefined : 'primary'} disabled={acting} onClick={() => void act(action)}>{label}</button>
      {action === 'download' && <button type="button" disabled={acting} onClick={() => void act('openRelease')}>{t('updateOpenReleases')}</button>}
      {showLater && <button type="button" disabled={acting} onClick={() => void act('close')}>{t('updateLater')}</button>}
    </DialogFooter>}
  </div>
})
