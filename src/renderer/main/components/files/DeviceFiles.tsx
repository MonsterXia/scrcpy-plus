// SPDX-License-Identifier: MIT
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { observable, runInAction } from 'mobx'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import {
  deviceFileHomes, deviceFilePath, deviceFilePhaseEvent, deviceFileBatchEvent, deviceFilePlatform, isDeviceFileName,
  type DeviceFileBatch, type DeviceFileBatchUpdate,
  type DeviceFileEntry, type DeviceFileRecovery, type DeviceFilePhase, type DeviceFileRequest, type DeviceFileResult,
} from '../../../../common/deviceFiles'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { notify } from 'share/renderer/lib/util'
import { copyText } from '../../../../share/renderer/lib/clipboard'
import store from '../../store'
import DeviceSwitcher, { deviceName } from '../workspace/DeviceSwitcher'
import { completedBatches, FileBatch, FileBatchResults } from './FileBatch'
import Style from './DeviceFiles.module.scss'

type FileError = Extract<DeviceFileResult, { status: 'error' }>
type FileRecovery = FileError & { recoveryPath: string; deviceLabel: string }
const recoveries = observable.map<string, FileRecovery>()

function fileError({ error, recoveryPath }: FileError) {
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

export const DeviceFileRecoveryNotices = observer(function DeviceFileRecoveryNotices() {
  useEffect(() => {
    let active = true
    const add = (item: DeviceFileRecovery) => runInAction(() => { recoveries.set(item.id, item) })
    const off = main.on('deviceFileRecovery', add)
    void main.listDeviceFileRecoveries().then(records => {
      if (active) records.forEach(add)
    }).catch(() => {})
    return () => { active = false; off() }
  }, [])
  if (recoveries.size === 0) return null
  return <div className={Style.recoveryNotices}>
    {[...recoveries].map(([id, recovery]) => <div key={id} className={Style.recoveryNotice}>
      <div className={Style.recoveryMessage} role="alert">
        <strong>{recovery.deviceLabel}</strong>
        <p>{fileError(recovery)}</p>
      </div>
      <div className={Style.actions}>
        <button type="button" onClick={async () => {
          if (await copyText(recovery.recoveryPath, () => recoveries.has(id))) notify(t('copied'), { icon: 'info' })
        }}>{t('copy')}</button>
        <button type="button" onClick={async () => {
          try {
            await main.dismissDeviceFileRecovery(id)
            runInAction(() => { recoveries.delete(id) })
          } catch { notify(t('deviceFilesFailed'), { icon: 'error' }) }
        }}>{t('close')}</button>
      </div>
    </div>)}
  </div>
})

const FileBrowser = observer(function FileBrowser({ deviceKey, generation, home }: { deviceKey: string; generation?: number; home: string }) {
  const [directory, setDirectory] = useState(home)
  const [address, setAddress] = useState(home)
  const [entries, setEntries] = useState<DeviceFileEntry[]>([])
  const [checked, setChecked] = useState<string[]>([])
  const selected = checked.length === 1 ? checked[0] : ''
  const [batch, setBatch] = useState<DeviceFileBatch>()
  const [confirming, setConfirming] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [listed, setListed] = useState(false)
  const [error, setError] = useState<FileError>()
  const [operation, setOperation] = useState<DeviceFileRequest['op']>()
  const [phase, setPhase] = useState<DeviceFilePhase>()
  const [notice, setNotice] = useState(false)
  const [prompt, setPrompt] = useState<'mkdir' | 'rename' | 'delete'>()
  const [name, setName] = useState('')
  const listedGeneration = useRef(generation)
  const pending = useRef<string | undefined>(undefined)
  const selection = isDeviceFileName(selected) ? entries.find(entry => entry.name === selected) : undefined

  const run = useCallback(async function run(request: DeviceFileRequest, dropped?: File[]) {
    if (pending.current) return
    const id = window.crypto.randomUUID()
    const target = store.overviewTarget ?? store.toolDevice
    const deviceLabel = target?.key === deviceKey ? deviceName(target) : t('workspaceUnnamedDevice')
    pending.current = id
    setOperation(request.op)
    setPhase(undefined)
    setStopping(false)
    setError(undefined)
    setNotice(false)
    if (request.op === 'list') {
      listedGeneration.current = generation
      setListed(false)
      setEntries([])
      setChecked([])
      setDirectory(request.path)
      setAddress(request.path)
    }
    let refresh = false
    try {
      const result = await main.runDeviceFiles(deviceKey, request, id, listedGeneration.current, dropped)
      if (result.status === 'batch') {
        runInAction(() => completedBatches.set(id, result.batch))
        if (id === pending.current) {
          setChecked([])
          refresh = result.batch.direction === 'upload'
        }
        return
      }
      // A transfer can produce a recovery path after its browser is gone.
      if (result.status === 'error' && result.recoveryPath) {
        const recoveryPath = result.recoveryPath
        runInAction(() => { recoveries.set(id, { ...result, recoveryPath, deviceLabel }) })
        return
      }
      if (id !== pending.current) return
      switch (result.status) {
        case 'error':
          if (result.error === 'unavailable') {
            setListed(false)
            setChecked([])
            setEntries([])
          }
          setError(result)
          break
        case 'listed':
          listedGeneration.current = result.connectionGeneration
          setEntries(result.entries.slice().sort((a, b) =>
            Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name)))
          setListed(true)
          break
        case 'done':
          refresh = request.op !== 'download'
          if (!refresh) setNotice(true)
          break
      }
    } catch {
      if (id === pending.current) setError({ status: 'error', error: 'failed' })
    } finally {
      if (id === pending.current) {
        pending.current = undefined
        setOperation(undefined)
        setPhase(undefined)
        setBatch(undefined)
        setConfirming(false)
        if (refresh) await run({ op: 'list', path: request.path })
      }
    }
  }, [deviceKey, generation])

  useLayoutEffect(() => {
    const off = main.on(deviceFilePhaseEvent, (id: string, phase: DeviceFilePhase) => {
      if (id === pending.current) setPhase(phase)
    })
    const offBatch = main.on(deviceFileBatchEvent, (id: string, update: DeviceFileBatchUpdate) => {
      if (id !== pending.current) return
      if (update.stage === 'confirm') {
        setBatch(update.batch)
        setConfirming(true)
      } else {
        setBatch(current => current && { ...current, items: current.items.map((item, index) =>
          index === update.index ? update.item : item) })
      }
    })
    return () => {
      off()
      offBatch()
      const id = pending.current
      pending.current = undefined
      if (id) void main.cancelDeviceFiles(id).catch(() => {})
    }
  }, [run])

  // The workspace selects its ADB connection during layout, before reads.
  useEffect(() => { void run({ op: 'list', path: home }) }, [home, run])

  function navigate(path: string) {
    void run({ op: 'list', path })
  }

  function go(event: FormEvent) {
    event.preventDefault()
    const path = address.replace(/\/{2,}/g, '/').replace(/\/$/, '') || (address.startsWith('/') ? '/' : '')
    navigate(path)
  }

  function edit(action: 'mkdir' | 'rename' | 'delete') {
    setName(action === 'rename' ? selected : '')
    setPrompt(action)
  }

  function submitName(event: FormEvent) {
    event.preventDefault()
    if (!isDeviceFileName(name)) return
    if (prompt === 'mkdir') void run({ op: 'mkdir', path: directory, name })
    if (prompt === 'rename' && selection?.kind === 'file' && name !== selection.name) {
      void run({ op: 'rename', path: directory, name: selection.name, newName: name })
    }
    setPrompt(undefined)
  }

  const working = operation !== undefined
  const transferring = operation === 'upload' || operation === 'download'
  const canEdit = listed && !working
  const active = store.panel === 'files'
  useLayoutEffect(() => {
    if (!active) return
    const onDrop = (event: DragEvent) => {
      const files = Array.from(event.dataTransfer?.files ?? [])
      if (!files.length) return
      event.preventDefault()
      if (canEdit && !prompt) void run({ op: 'batchUpload', path: directory }, files)
    }
    document.addEventListener('drop', onDrop, true)
    return () => document.removeEventListener('drop', onDrop, true)
  }, [active, canEdit, directory, prompt, run])
  useLayoutEffect(() => {
    if (!active && pending.current && (operation === 'batchUpload' || operation === 'batchDownload')) {
      void main.cancelDeviceFiles(pending.current).catch(() => {})
    }
  }, [active, operation])
  const isRegularFile = selection?.kind === 'file'
  const canDelete = selection && selection.kind !== 'other'
  const nameAction = t(prompt === 'rename' ? 'deviceFilesRename' : 'deviceFilesNewFolder')

  return <>
    <form className={Style.address} onSubmit={go}>
      <button type="button" disabled={working || directory === '/'} onClick={() => navigate(directory.slice(0, directory.lastIndexOf('/')) || '/')}>
        {t('deviceFilesParent')}
      </button>
      <button type="button" disabled={working} onClick={() => navigate(home)}>{t('deviceFilesHome')}</button>
      {home === deviceFileHomes.harmony && <button type="button" disabled={working}
        onClick={() => navigate('/storage/media/100/local/files/Docs')}>{t('deviceFilesDocuments')}</button>}
      <input aria-label={t('deviceFilesPath')} value={address} onChange={event => setAddress(event.target.value)} disabled={working} required />
      <button type="submit" disabled={working}>{t('deviceFilesGo')}</button>
      <button type="button" disabled={working} onClick={() => navigate(directory)}>{t('refresh')}</button>
    </form>
    <div className={Style.actions}>
      <button type="button" disabled={!canEdit} onClick={() => void run({ op: 'batchUpload', path: directory })}>{t('deviceFilesUpload')}</button>
      <button type="button" disabled={!canEdit || (!isRegularFile && checked.length < 2)} onClick={() =>
        void run(checked.length > 1 ? { op: 'batchDownload', path: directory, names: checked }
          : { op: 'download', path: directory, name: selected })}>{t('deviceFilesDownload')}</button>
      {checked.length > 1 && <button type="button" disabled={working} onClick={() => setChecked([])}>
        {t('fileQueueClear', { count: checked.length })}</button>}
      <button type="button" disabled={!canEdit} onClick={() => edit('mkdir')}>{t('deviceFilesNewFolder')}</button>
      <button type="button" disabled={!canEdit || !isRegularFile}
        title={selection && !isRegularFile ? t('deviceFilesRenameUnsupported') : undefined} onClick={() => edit('rename')}>{t('deviceFilesRename')}</button>
      <button type="button" disabled={!canEdit || !canDelete} onClick={() => edit('delete')}>{t('delete')}</button>
      {transferring && phase && <button type="button" disabled={phase !== 'transfer'} onClick={() => {
        if (pending.current) void main.cancelDeviceFiles(pending.current).catch(() => {})
      }}>{t('cancel')}</button>}
    </div>
    {canEdit && <p className={Style.dropHint}>{t('fileQueueHint')}</p>}
    {batch && <FileBatch batch={batch} confirming={confirming} stopping={stopping} describe={fileError}
      cancel={() => {
        setStopping(true)
        setConfirming(false)
        if (pending.current) void main.cancelDeviceFiles(pending.current).catch(() => {})
      }}
      confirm={() => {
        const id = pending.current
        if (!id || !active) return
        setConfirming(false)
        void main.confirmDeviceFileBatch(id).catch(() => {
          if (id === pending.current) {
            setError({ status: 'error', error: 'failed' })
            void main.cancelDeviceFiles(id).catch(() => {})
          }
        })
      }} />}
    {working && !batch && <p role="status">{t(phase === 'committing' ? 'deviceFilesFinishing'
      : phase === 'transfer' ? 'deviceFilesTransferring' : 'deviceFilesWorking')}</p>}
    {notice && <p role="status">{t('deviceFilesDownloaded')}</p>}
    {error && <p role="alert">{fileError(error)}</p>}
    <div className={Style.list} aria-busy={operation === 'list'}>
      {listed && !entries.length && <p>{t('deviceFilesEmpty')}</p>}
      {entries.length > 0 && <ul aria-label={t('deviceFiles')}>
        {entries.map((entry, index) => {
          const addressable = isDeviceFileName(entry.name)
          return <li key={addressable ? entry.name : index} data-selected={checked.includes(entry.name)}>
          <input type="checkbox" aria-label={entry.name} name="device-file" disabled={working || !addressable}
            checked={checked.includes(entry.name)} onChange={event => {
              if (!event.currentTarget.checked) setChecked(checked.filter(name => name !== entry.name))
              else if (entry.kind === 'file' && (!selection || isRegularFile)) setChecked([...checked, entry.name])
              else setChecked([entry.name])
            }} />
          <span aria-hidden="true" className={entry.isDirectory ? Style.folderIcon : 'icon-file'} />
          {addressable && entry.isDirectory
            ? <button type="button" className={Style.folder} disabled={working}
                onClick={() => navigate(deviceFilePath(directory, entry.name))}>{entry.name}</button>
            : <span className={Style.filename}>{entry.name}</span>}
          {!addressable && <small>{t('deviceFilesUnsupportedName')}</small>}
          {addressable && entry.kind !== 'file' && entry.name === selected && <small>{t('fileQueueUnsupported')}</small>}
        </li>
        })}
      </ul>}
    </div>
    {prompt && prompt !== 'delete' && <Dialog title={nameAction} size="compact" onDismiss={() => setPrompt(undefined)}
      footer={<DialogFooter>
        <button type="submit" form="device-file-name" data-tone="primary" disabled={!isDeviceFileName(name) || (prompt === 'rename' && name === selected)}>{nameAction}</button>
        <button type="button" onClick={() => setPrompt(undefined)}>{t('cancel')}</button>
      </DialogFooter>}>
      <form id="device-file-name" onSubmit={submitName} className={Style.nameForm}>
        <label htmlFor="device-file-name-input">{t('name')}</label>
        <input id="device-file-name-input" value={name} onChange={event => setName(event.target.value)} required />
      </form>
    </Dialog>}
    <ConfirmDialog visible={prompt === 'delete'} title={t('delete')} confirmLabel={t('delete')}
      message={t(selection?.kind === 'directory' ? 'deviceFilesDeleteFolder' : 'deviceFilesDeleteFile', { name: selected })}
      onCancel={() => setPrompt(undefined)} onConfirm={() => {
        setPrompt(undefined)
        if (canDelete) void run({ op: 'delete', path: directory, name: selection.name })
      }} />
  </>
})

export default observer(function DeviceFiles() {
  const target = store.overviewTarget ?? store.toolDevice
  const platform = deviceFilePlatform(target?.platform)
  return <section className={Style.panel}>
    <header className={Style.heading}>
      <h1>{t('deviceFiles')}</h1>
      <DeviceSwitcher selectId="file-workspace-device" />
    </header>
    <FileBatchResults describe={fileError} />
    {target && (!target.state || target.state === 'ready') && (platform === 'android' || platform === 'harmony')
      ? <FileBrowser key={JSON.stringify([target.key, target.connectionGeneration, target.connectionId])} deviceKey={target.key}
          generation={target.connectionGeneration} home={deviceFileHomes[platform]} />
      : <p role="status">{t('targetNotConnected')}</p>}
  </section>
})
