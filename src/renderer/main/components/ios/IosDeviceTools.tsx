import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { deviceLogsPage } from '../../workspace'
import type { ITarget } from 'common/types'
import type { IosAppRow, IosFileRow, IosLogRow, IosPerformanceTarget, IosProcessRow, IosWorkspaceRequest } from 'common/iosWorkspace'
import IosPerformance, { samplingError } from './IosPerformance'
import { deviceErrorText } from './deviceErrorText'
import ConfirmDialog from '../workspace/ConfirmDialog'
import { connectionKey, indexApps, useAppFilter } from '../application/appSearch'
import AppFavorites, { useAppFavorites } from '../application/AppFavorites'
import AppLinks from '../application/AppLinks'
import Style from './IosDeviceTools.module.scss'

type DevicePanel = 'application' | 'process' | 'shell' | typeof deviceLogsPage
interface Props { deviceKey: string; panel: DevicePanel; targets: ITarget[] }

// Track every request until completion so leaving the page also cancels a file picker or log stream.
function useDeviceRequests(key: string) {
  const pending = useRef(new Set<string>())
  useLayoutEffect(() => {
    const ids = pending.current
    return () => {
      for (const id of ids) void main.cancelIosWorkspace(id).catch(() => {})
      ids.clear()
    }
  }, [key])
  return useCallback(async <R extends IosWorkspaceRequest>(request: R, id = window.crypto.randomUUID()) => {
    pending.current.add(id)
    try {
      const result = await main.runIosWorkspace(key, request, id)
      if (!pending.current.has(id)) throw Error('cancelled')
      return result
    } finally {
      pending.current.delete(id)
    }
  }, [key])
}

const Logs = observer(function Logs({ deviceKey }: { deviceKey: string }) {
  const [rows, setRows] = useState<IosLogRow[]>([])
  const [streaming, setStreaming] = useState(true)
  const [revision, setRevision] = useState(0)
  const activeId = useRef<string | undefined>(undefined)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    if (!streaming) return
    const id = window.crypto.randomUUID()
    activeId.current = id
    const off = main.on('ios:workspaceLogs', (source: string, batch: IosLogRow[]) => {
      if (source === id && activeId.current === id) setRows(old => old.concat(batch).slice(-1000))
    })
    setError('')
    void main.runIosWorkspace(deviceKey, { op: 'logs' }, id)
      .catch(cause => { if (activeId.current === id) setError(String(cause)) })
      .finally(() => { if (activeId.current === id) setStreaming(false) })
    return () => {
      activeId.current = undefined
      off()
      void main.cancelIosWorkspace(id).catch(() => {})
    }
  }, [deviceKey, revision, streaming])
  function clear() {
    activeId.current = undefined
    setRows([])
    if (streaming) setRevision(value => value + 1)
  }
  const alert = error && deviceErrorText(error)
  const match = query.trim().toLowerCase()
  const lines = rows.map(row => [row.timestamp, row.process, row.pid, row.level, row.message].join('  '))
    .filter(line => line.toLowerCase().includes(match))
  return <section className={Style.page} data-ios-tool={deviceLogsPage}>
    <h1>{t('iosDeviceLogs')}</h1>
    <div className={Style.toolbar}>
      <Filter value={query} change={setQuery} />
      <button onClick={() => setStreaming(!streaming)}>{t(streaming ? 'iosToolsPause' : 'iosToolsResume')}</button>
      <button disabled={!rows.length} onClick={clear}>{t('iosToolsClear')}</button>
    </div>
    {alert && <p role="alert">{alert}</p>}
    <pre className={Style.logs} tabIndex={0}>{lines.length ? lines.join('\n') :
      t(query ? 'iosToolsNoMatch' : streaming ? 'iosToolsWaitingLogs' : 'iosToolsNoLogs')}</pre>
  </section>
})

function Filter({ value, change }: { value: string; change: (value: string) => void }) {
  return <input type="search" aria-label={t('iosToolsFilter')} placeholder={t('iosToolsFilter')}
    value={value} onChange={event => change(event.target.value)} />
}

const Files = observer(function Files({ deviceKey }: { deviceKey: string }) {
  const run = useDeviceRequests(deviceKey)
  const [apps, setApps] = useState<IosAppRow[]>([])
  const [location, setLocation] = useState({ bundleId: '', path: '/', removed: false })
  const { bundleId, path } = location
  const setPath = (path: string) => setLocation({ bundleId, path, removed: false })
  const [revision, setRevision] = useState(0)
  const [listing, setListing] = useState<{ location: typeof location; revision: number; files: IosFileRow[]; error?: string }>()
  const current = listing?.location === location && listing.revision === revision ? listing : undefined
  const { files = [], error } = current ?? {}
  const busy = !current
  const [appError, setAppError] = useState('')
  useEffect(() => {
    let active = true
    setAppError('')
    const id = window.crypto.randomUUID()
    void run({ op: 'apps' }, id).then(list => {
      if (!active) return
      const shared = list.filter(app => app.fileSharing)
      setApps(shared)
      // The user may have changed folders while the catalog was in flight.
      setLocation(selected => selected.bundleId && !shared.some(app => app.bundleId === selected.bundleId)
        ? { bundleId: '', path: '/', removed: true } : selected)
    })
      .catch(cause => { if (active) setAppError(String(cause)) })
    return () => { active = false; void main.cancelIosWorkspace(id).catch(() => {}) }
  }, [run, revision])
  useEffect(() => {
    let active = true
    const id = window.crypto.randomUUID()
    const { bundleId, path } = location
    void run({ op: 'files', path, ...(bundleId ? { bundleId } : {}) }, id)
      .then(files => {
        if (!active) return
        files.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name))
        setListing({ location, revision, files })
      })
      .catch(cause => { if (active) setListing({ location, revision, files: [], error: String(cause) }) })
    return () => { active = false; void main.cancelIosWorkspace(id).catch(() => {}) }
  }, [run, location, revision])
  return <section className={Style.page} data-ios-tool="shell">
    <h1>{t('iosDeviceFiles')}</h1><p>{t('iosToolsFilesHint')}</p>
    <div className={Style.toolbar}>
      <select aria-label={t('iosToolsLocation')} value={bundleId} onChange={e => setLocation({ bundleId: e.target.value, path: '/', removed: false })}>
        <option value="">{t('iosToolsMedia')}</option>
        {apps.map(app => <option key={app.bundleId} value={app.bundleId}>{app.name} ({app.bundleId})</option>)}
      </select>
      <button disabled={path === '/'} onClick={() => setPath(path.slice(0, path.lastIndexOf('/')) || '/')}>{t('iosToolsParent')}</button>
      <button disabled={busy} onClick={() => setRevision(n => n + 1)}>{t('refresh')}</button>
    </div>
    <code>{path}</code>
    {location.removed && <p role="status">{t('iosToolsLocationRemoved')}</p>}
    {(error || appError) && <p role="alert">{deviceErrorText(error || appError)}</p>}
    {busy ? <p role="status">{t('iosToolsLoading')}</p> : !error && !files.length ? <p>{t('iosToolsEmpty')}</p> :
      <ul>{files.map(file => <li key={file.name}>
        {file.isDirectory ? <button onClick={() => setPath((path === '/' ? '' : path) + '/' + file.name)}>{file.name} /</button>
          : <><span>{file.name}</span><small>{t('iosToolsBytes', { size: file.size })}</small></>}
      </li>)}</ul>}
  </section>
})

type Mutation = { op: 'install' } | { op: 'launch' | 'uninstall'; bundleId: string } | { op: 'terminate'; bundleId: string; pid: number }
const Lists = observer(function Lists({ deviceKey, panel, targets }: Props) {
  const run = useDeviceRequests(deviceKey)
  const applications = panel === 'application'
  const favorites = useAppFavorites('ios', applications ? deviceKey : undefined, targets)
  const [apps, setApps] = useState<IosAppRow[]>([])
  const [processes, setProcesses] = useState<IosProcessRow[]>([])
  const [sampling, setSampling] = useState<{ id: string; target: IosPerformanceTarget }>()
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<{ cause: string; sampling?: boolean }>()
  const device = applications && targets.find(item => item.key === deviceKey)
  const generation = device && device.connectionGeneration
  const [links, setLinks] = useState(false)
  const connection = device ? connectionKey(device) : undefined
  const filter = useAppFilter(connection)
  useEffect(() => {
    if (connection) indexApps(connection, busy || error ? [] : apps.map(app => ({
      id: app.bundleId, name: app.name,
    })))
  }, [connection, busy, error, apps])
  const [confirm, setConfirm] = useState<{ request: Mutation; name: string }>()
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let active = true
    setBusy(true)
    setError(undefined)
    setApps([])
    setProcesses([])
    setSampling(undefined)
    const read = applications ? run({ op: 'apps' }).then(list => { if (active) setApps(list.sort((a,b) => a.name.localeCompare(b.name))) }) :
      run({ op: 'processes', sampling: true }).then(list => { if (active) setProcesses(list.sort((a,b) => a.pid - b.pid)) })
    void read.catch(cause => { if (active) setError({ cause: String(cause), sampling: !applications }) })
      .finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [run, applications, revision])
  async function apply(request: Mutation, favorite = false) {
    setConfirm(undefined)
    setSampling(undefined)
    setBusy(true)
    setNotice('')
    setError(undefined)
    try {
      if (favorite && request.op === 'launch') {
        // useDeviceRequests cancels this read on disconnect or navigation.
        const current = await run({ op: 'apps' })
        if (!favorites.stillCurrent()) return
        if (!current.some(row => row.bundleId === request.bundleId)) {
          setApps(current)
          setNotice(t('appFavoriteMissing'))
          return
        }
      }
      await run(request)
      setNotice(t('iosToolsDone'))
      setRevision(n => n + 1)
    } catch (cause) { setError({ cause: String(cause) }) }
    finally { setBusy(false) }
  }
  const alert = error && (error.sampling ? samplingError(error.cause) : deviceErrorText(error.cause))
  const match = filter.query.trim().toLowerCase()
  const selectedApps = apps.filter(app => filter.matches(app.bundleId, app.name))
  const selectedProcesses = processes.filter(p => (p.pid + ' ' + p.name + ' ' + (p.bundleId || '')).toLowerCase().includes(match))
  const action = t(confirm?.request.op === 'terminate' ? 'iosToolsTerminate' : 'iosToolsUninstall')
  return <section className={Style.page} data-ios-tool={panel} aria-busy={busy}>
    <h1>{t(applications ? 'application' : 'process')}</h1>
    <div className={Style.toolbar}><Filter value={filter.query} change={filter.change} />
      <button disabled={busy} onClick={() => setRevision(n => n + 1)}>{t('refresh')}</button>
      {applications && <button disabled={busy} onClick={() => void apply({ op: 'install' })}>{t('iosToolsInstall')}</button>}
      {applications && <button data-app-links disabled={!generation || busy} onClick={() => setLinks(true)}>{t('appLinks')}</button>}
    </div>
    {links && device && !!generation &&
      <AppLinks device={device} targets={targets} scope={{ platform: 'ios', connectionGeneration: generation }}
        current={() => targets.some(row => row.key === deviceKey && row.connectionGeneration === generation && row.state === 'ready')}
        entries={apps.map(app => ({ label: app.name, bundleName: app.bundleId }))} close={() => setLinks(false)} />}
    {applications && <AppFavorites favorites={favorites} busy={busy}
      lookup={id => {
        const app = apps.find(row => row.bundleId === id)
        return app && { label: app.name, launchable: true }
      }}
      launch={bundleId => void apply({ op: 'launch', bundleId }, true)} />}
    {alert && <p role="alert">{alert}</p>}
    {(busy || notice) && <p role="status">{busy ? t('iosToolsLoading') : notice}</p>}
    {!applications && !busy && !error && processes.length > 0 && <>
      <p>{processes[0].reason ? samplingError(processes[0].reason) : t('iosSampleUnlinked')}</p>
      {sampling && <IosPerformance key={sampling.id} deviceKey={deviceKey} target={sampling.target} />}
    </>}
    {!busy && !error && !(applications ? selectedApps : selectedProcesses).length && <p>{t('iosToolsNoMatch')}</p>}
    <ul>{applications ? selectedApps.map(app => <li key={app.bundleId}>
      <div><strong>{app.name}</strong><small>{[app.bundleId, app.version].filter(Boolean).join(' · ')}</small></div>
      <span className={Style.actions}>
        <button disabled={!favorites.ready || busy} data-favorite-toggle={app.bundleId}
          aria-pressed={favorites.ids.includes(app.bundleId)} onClick={() => void favorites.toggle(app.bundleId)}>
          {t(favorites.ids.includes(app.bundleId) ? 'appFavoriteRemove' : 'appFavoriteAdd')}
        </button>
        <button disabled={busy} onClick={() => void apply({ op: 'launch', bundleId: app.bundleId })}>{t('iosToolsLaunch')}</button>
        {app.user && <button disabled={busy} onClick={() => setConfirm({ name: app.name, request: { op: 'uninstall', bundleId: app.bundleId } })}>{t('iosToolsUninstall')}</button>}
      </span>
    </li>) : selectedProcesses.map(process => <li key={process.pid}>
      <div><strong>{process.name}</strong><small>{[t('iosToolsPid', { pid: process.pid }), process.bundleId].filter(Boolean).join(' · ')}</small></div>
      <span className={Style.actions}>
        <button data-ios-sample={process.pid} disabled={busy || !process.bundleId || !process.started}
          onClick={() => {
            const { pid, bundleId, started } = process
            if (bundleId && started) setSampling({ id: window.crypto.randomUUID(), target: { pid, bundleId, started } })
          }}>{t('processSampleStart')}</button>
        {process.bundleId && <button disabled={busy} onClick={() => setConfirm({ name: process.name + ' (PID ' + process.pid + ')',
          request: { op: 'terminate', pid: process.pid, bundleId: process.bundleId! } })}>{t('iosToolsTerminate')}</button>}
      </span>
    </li>)}</ul>
    <ConfirmDialog visible={!!confirm} title={action} confirmLabel={action}
      message={t(confirm?.request.op === 'terminate' ? 'iosToolsConfirmTerminate' : 'iosToolsConfirmUninstall', { name: confirm?.name || '' })}
      onConfirm={() => { if (confirm) void apply(confirm.request) }} onCancel={() => setConfirm(undefined)} />
  </section>
})

export default function IosDeviceTools(props: Props) {
  if (props.panel === deviceLogsPage) return <Logs deviceKey={props.deviceKey} />
  if (props.panel === 'shell') return <Files deviceKey={props.deviceKey} />
  return <Lists {...props} />
}
