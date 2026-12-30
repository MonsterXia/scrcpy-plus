import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ITarget, MirrorLayout, MirrorSession } from 'common/types'
import type { HomeProject } from 'common/automation/desktopWorkflow'
import { selectWorkflowEmulator } from 'common/automation/workflowEmulator'
import { mirrorStartAction } from 'common/mirrorSession'
import store from '../../store'
import { rememberDevice } from '../home/recents'
import type { HomeShortcut } from '../../workspace'
import Style from './Devices.module.scss'
import { DeviceGuidance, DeviceHint } from './DeviceGuidance'
import DeviceIcon from './DeviceIcon'
import Diagnostics from './Diagnostics'
import FirstMirror, { sameAttachment } from './FirstMirror'
import WirelessAndroid from './WirelessAndroid'
import DeviceGroups from './DeviceGroups'
import MirrorStartup from './MirrorStartup'
import DeviceLab from './DeviceLab'
import { deviceLabels, loadProfiles, originalName, type Profile } from './deviceProfiles'
import ProfileEditor from './ProfileEditor'
import AutomationPanel from './AutomationPanel'
import CompareScreens from './CompareScreens'
import MirrorDisplays from './MirrorDisplays'
import ComparisonDemo from './ComparisonDemo'
import PackageAnalysis from '../packages/PackageAnalysis'
import MergedVideoDialog from './MergedVideoDialog'
import VirtualCameraDialog from './VirtualCameraDialog'
import { TapGroupDialog } from './TapGroupDialog'

type StartFailure = 'blocked' | 'failed'
const ready = (device: ITarget) => device.transport !== 'receiver' && device.state === 'ready'
function temporaryAndroidAttachment(device: ITarget) {
  const id = device.androidAttachment
  if (device.platform === 'android' && (device.transport === 'network' || device.transport === 'emulator') && device.connectionId &&
      ready(device) && !device.ambiguousIdentity && id && id > 0 && Number.isSafeInteger(id)) return id
}
const platformName = (platform: ITarget['platform']) => platform === 'android' ? 'Android' : platform === 'ios' ? 'iOS' : 'HarmonyOS'
function androidUsbWait(session: MirrorSession) {
  return session.platform === 'android' && !session.temporaryAndroid && session.state === 'waiting' && !session.cleanupOnly
}
function sessionStatus(session: MirrorSession) {
  const { state, cleanupOnly } = session
  if (cleanupOnly && state === 'error') return t('plusSessionStopFailed')
  switch (state) {
    case 'running': return t('plusNativeConnected')
    case 'authorizing': return t('plusAuthorizing')
    case 'waiting': return t(androidUsbWait(session) ? 'plusAndroidUsbWaiting' : 'plusSessionWaiting')
    case 'error': return t('plusSessionError')
    case 'disconnected': return t('plusSessionStopped')
    case 'stopping': return t('plusSessionStopping')
    default: return t('plusSessionStarting')
  }
}
function deviceStatus(device: ITarget) {
  switch (device.state) {
    case 'unauthorized': return t('plusAuthorizationRequired')
    case 'offline': return t('plusDeviceOffline')
    case 'ready': return t(device.platform === 'ios' ? 'plusIosInfoReadable' : 'plusReadyToMirror')
    default: return t('plusDeviceUnavailable')
  }
}

export default observer(function Devices({ primary, projectJump, shortcut }: {
  primary?: { key: string }; projectJump?: HomeProject; shortcut?: HomeShortcut
}) {
  const [sync, setSync] = useState<{ key: string }>()
  const [video, setVideo] = useState(false)
  const [camera, setCamera] = useState(false)
  const [demo, setDemo] = useState(false)
  const diagnostics = useRef<(platform: ITarget['platform']) => void>(null)
  const [analysis, setAnalysis] = useState(false)
  useEffect(() => { if (primary) setSync(previous => previous || primary) }, [primary])
  const [editor, setEditor] = useState<{ visible: boolean; initial: string[]; jump?: HomeProject }>()
  useEffect(() => {
    if (projectJump) setEditor(previous => ({ visible: true, initial: previous?.initial ?? [], jump: projectJump }))
  }, [projectJump])
  const projectPage = store.panel === 'projects'
  const automation = projectPage || !!editor?.visible
  const [workflowBusy, setWorkflowBusy] = useState(false)
  const [profilesReady, setProfilesReady] = useState(false)
  const [editing, setEditing] = useState<{ profile: Profile; original: string }>()
  const [allSessions, setSessions] = useState<MirrorSession[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [failures, setFailures] = useState(new Map<string, StartFailure>())
  const [busy, setBusy] = useState('')
  // Consume each explicit visit once. Finishing a run must not replay a blocked visit.
  const lastShortcut = useRef<HomeShortcut>(undefined)
  useEffect(() => {
    if (!shortcut || lastShortcut.current === shortcut) return
    lastShortcut.current = shortcut
    if (shortcut.destination === 'workflow') {
      setEditor(previous => previous?.visible ? previous : { visible: true, initial: previous?.initial ?? [] })
    } else if (!busy && !workflowBusy) {
      setEditor(previous => previous && { ...previous, visible: false })
    }
  }, [shortcut, busy, workflowBusy])
  const [error, setError] = useState('')
  const [layout, setLayout] = useState<MirrorLayout>('independent')
  const alive = useRef(false), operation = useRef(false), revision = useRef(0)
  const lastStopId = useRef('')
  const activePanel = store.panel === 'devices' || projectPage
  // A session can outlive its device. Only identify hardware still present and ready.
  const connected = new Map(store.targets.filter(ready).map(device => [device.key, device]))
  const discovered = store.targets.filter(device => device.transport !== 'receiver')
  const labels = deviceLabels(discovered)
  const favorite = (key: string) => Number(!!labels.get(key)?.favorite)
  // Temporary ADB stays outside ordinary selection, layouts and device tools.
  const sessions = allSessions.filter(session => !session.temporaryAndroid)
  const temporaryAndroid = store.temporaryAndroid ?? []
  // A workflow alias expires with its attachment. Never fall back to a reusable
  // mirror key or carry a selection across visits to the automation panel.
  const emulators = automation && activePanel ? temporaryAndroid.flatMap(device =>
    selectWorkflowEmulator(device) ?? []) : []
  const temporaryAndroidByKey = new Map(temporaryAndroid.filter(temporaryAndroidAttachment).map(device => [device.key, device]))
  const sessionRows = allSessions.map((session): MirrorSession => {
    if (!session.temporaryAndroid || session.state === 'stopping' || session.state === 'error') return session
    const device = temporaryAndroidByKey.get(session.deviceKey)
    return device && device.connectionId === session.temporaryAndroid.endpoint && device.androidAttachment === session.temporaryAndroid.attachment
      ? session : { ...session, state: 'disconnected' }
  })
  const allDevices = [...discovered, ...temporaryAndroid]
  const running = new Set(sessionRows.filter(session => session.state === 'running').map(session => session.deviceKey))
  const byDevice = new Map(sessionRows.map(session => [session.deviceKey, session]))
  const runningInLayout = sessions.filter(session => session.state === 'running').length
  const layoutCount = sessions.filter(session => !session.cleanupOnly && session.state !== 'stopping').length
  const available = discovered.filter(device => !byDevice.has(device.key))
  const temporaryAndroidAvailable = temporaryAndroid.filter(device => !byDevice.has(device.key))
  available.sort((a, b) => favorite(b.key) - favorite(a.key))
  const selectable = available.filter(ready).map(device => device.key)
  const readyCount = selectable.length + temporaryAndroidAvailable.filter(temporaryAndroidAttachment).length
  const usbWaiting = sessions.some(androidUsbWait)
  const selection = selected.filter(key => selectable.includes(key))
  const openProjects = useEffectEvent(() => {
    // Import mirror picks only on first entry. A new initial array resets
    // the workflow's own checked devices, even if its contents look identical.
    setEditor(previous => previous ? { ...previous, visible: true } : { visible: true, initial: selection })
  })
  useEffect(() => {
    if (projectPage) openProjects()
  }, [projectPage])
  // While the previous window is closing, keep the checkmark for the next
  // explicit attempt, but never submit that device to other batch actions.
  const selectionScope = JSON.stringify([...connected.keys()].filter(key =>
    !byDevice.has(key) || mirrorStartAction(byDevice.get(key)) === 'blocked'))

  function sessionSource(session: MirrorSession) {
    if (session.temporaryAndroid) return `Android · ${t(session.temporaryAndroid.transport === 'emulator' ? 'plusEmulator' : 'plusWireless')} · ${session.temporaryAndroid.endpoint}`
    if (androidUsbWait(session)) return 'Android · USB'
    const hasTemporary = temporaryAndroid.length > 0 || allSessions.length !== sessions.length
    if (hasTemporary && session.platform === 'android' && connected.get(session.deviceKey)?.transport === 'usb') return 'Android · USB'
    return platformName(session.platform)
  }

  useEffect(() => {
    alive.current = true
    void loadProfiles().then(() => { if (alive.current) setProfilesReady(true) }).catch(() => {})
    return () => { alive.current = false; revision.current++ }
  }, [])
  useEffect(() => {
    const keys: string[] = JSON.parse(selectionScope)
    setSelected(previous => previous.filter(key => keys.includes(key)))
  }, [selectionScope])
  useEffect(() => {
    if (!activePanel) { setSync(undefined); setDemo(false); setAnalysis(false); setCamera(false); return }
    let cancelled = false, timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      if (!operation.current) {
        try { await readSessions() }
        catch { if (!cancelled && alive.current) setError('plusSessionRefreshFailed') }
      }
      if (!cancelled) timer = setTimeout(() => void poll(), 1500)
    }
    void poll()
    return () => { cancelled = true; clearTimeout(timer); revision.current++ }
  }, [activePanel])

  function profileButton(key: string) {
    const item = labels.get(key)
    if (!item) return null
    const { id, alias, favorite, original, detail } = item
    const title = !profilesReady ? t('profileFailed') : id ? t('profileEdit', { name: detail }) : t('profileUnstable')
    return <button type="button" className={Style.profileButton} disabled={!profilesReady || !id || !!busy}
      data-action="edit-profile" data-favorite={favorite} title={title} aria-label={title}
      onClick={() => id && setEditing({ profile: { id, alias, favorite }, original })}>
      <span aria-hidden="true">{favorite ? '★' : '☆'}</span>
    </button>
  }

  async function readSessions() {
    const request = ++revision.current
    try {
      const [next, nextLayout] = await Promise.all([main.getMirrorSessions(), main.getMirrorLayout()])
      if (alive.current && request === revision.current) {
        setSessions(next); setLayout(nextLayout === 'merged' ? 'merged' : 'independent')
        const stopped = !next.some(session => session.id === lastStopId.current)
        setError(previous => previous === 'plusSessionRefreshFailed' || (previous === 'plusStopFailed' && stopped) ? '' : previous)
      }
    } catch (error) {
      if (alive.current && request === revision.current) throw error
    }
  }
  async function run(name: string, failure: string, action: () => Promise<void>) {
    if (operation.current) return
    operation.current = true; revision.current++
    setBusy(name); setError('')
    try { await action() }
    catch { if (alive.current) setError(failure) }
    finally {
      try { await readSessions() }
      catch { if (alive.current) setError('plusSessionRefreshFailed') }
      operation.current = false
      if (alive.current) setBusy('')
    }
  }
  async function start(keys: string[], expected?: ITarget) {
    await run('start', 'plusStartFailed', async () => {
      const refreshed = await store.refreshTargets()
      const current = await main.getMirrorSessions()
      if (expected && (!refreshed || store.discoveryErrors.includes(expected.platform) ||
          !sameAttachment(expected, store.targets))) {
        setError('targetNotConnected')
        return
      }
      const failed = new Map<string, StartFailure>()
      await Promise.all(keys.map(async key => {
        const action = mirrorStartAction(current.find(session => session.deviceKey === key))
        if (action === 'reuse') return
        if (action === 'blocked') { failed.set(key, 'blocked'); return }
        const device = store.targets.find(device => device.key === key)
        if (!device || !ready(device)) { failed.set(key, 'failed'); return }
        try {
          await main.showScreencast(key)
          rememberDevice(device, store.targets, true)
        } catch { failed.set(key, 'failed') }
      }))
      if (!alive.current) return
      setFailures(previous => {
        const next = new Map(previous)
        for (const key of keys) next.delete(key)
        for (const [key, failure] of failed) next.set(key, failure)
        return next
      })
      setSelected(previous => previous.filter(key => !keys.includes(key) || failed.has(key)))
      if ([...failed.keys()].some(key => !store.targets.some(device => device.key === key))) setError('targetNotConnected')
    })
  }
  function startFailure(key: string) {
    const failure = failures.get(key)
    if (failure) return <small className={Style.error} role="alert">
      {t(failure === 'blocked' ? 'plusDeviceStartBlocked' : 'plusDeviceStartFailed')}
    </small>
  }
  const startTemporary = (key: string, attachment: number, emulator: boolean) => run('temporaryAndroid',
    emulator ? 'plusEmulatorStartFailed' : 'plusWirelessStartFailed', () => main.openTemporaryAndroidMirror(key, attachment))
  const focus = ({ deviceKey, temporaryAndroid }: MirrorSession) => run('focus', 'plusFocusFailed', () =>
    temporaryAndroid ? main.focusMirror(deviceKey, temporaryAndroid.attachment) : main.focusMirror(deviceKey))
  const stop = (id: string) => run(`stop:${id}`, 'plusStopFailed', () => {
    lastStopId.current = id
    return main.stopMirrorSession(id)
  })
  const applyLayout = (next: MirrorLayout) => run('layout', 'plusLayoutFailed', () => main.applyMirrorLayout({ layout: next }))
  function toggle(key: string) {
    setSelected(previous => previous.includes(key) ? previous.filter(item => item !== key) : [...previous, key])
  }

  const errorMessages: Record<string, string> = {
    plusSessionRefreshFailed: t('plusSessionRefreshFailed'), plusStartFailed: t('plusStartFailed'),
    plusEmulatorStartFailed: t('plusEmulatorStartFailed'),
    plusWirelessStartFailed: t('plusWirelessStartFailed'),
    targetNotConnected: t('targetNotConnected'), plusFocusFailed: t('plusFocusFailed'),
    plusStopFailed: t('plusStopFailed'), plusLayoutFailed: t('plusLayoutFailed'), targetRefreshFailed: t('targetRefreshFailed'),
  }
  return <div className={Style.page} data-mirror-workspace data-automation-open={automation}>
    <header className={Style.heading}>
      <div><h1 data-search-target={automation ? 'automation' : undefined} tabIndex={-1}>
        {t(projectPage ? 'workspaceProjects' : automation ? 'flowHeading' : 'plusDevices')}
      </h1><p>{t(projectPage ? 'projectWorkspaceHint' : automation ? 'flowHint' : 'plusDevicesHint')}</p></div>
      <div className={Style.rowActions}>
      {!automation && <button type="button" data-action="package-analysis" data-search-target="package" onClick={() => setAnalysis(true)}>
        {t('pkgTitle')}
      </button>}
      <button type="button" data-action="automation" data-search-target={automation ? 'package' : 'automation'}
        aria-pressed={automation} disabled={!!busy || workflowBusy}
        onClick={() => {
          if (projectPage) store.selectPanel('devices')
          setEditor(automation && editor ? { ...editor, visible: false } : { visible: true, initial: selection })
        }}>
        {t(automation ? 'flowDevices' : 'flowTitle')}
      </button>
      <button type="button" className={Style.quiet} data-action="refresh-devices" disabled={!!busy || workflowBusy}
        onClick={() => void run('refresh', 'targetRefreshFailed', async () => { await store.refreshTargets() })}>
        <span className="icon-refresh" aria-hidden="true" />{t(busy === 'refresh' ? 'workspaceRefreshing' : 'refresh')}
      </button>
      </div>
    </header>
    {!!store.discoveryErrors.length && <p className={Style.notice} role="status">{t('plusDiscoveryWarning', { backends: store.discoveryErrors.join(', ') })}</p>}
    {store.targetsError && <p className={Style.notice} role="alert">{t('targetRefreshFailed')}</p>}
    {error && <p className={Style.notice} role="alert">{errorMessages[error]}</p>}
    {video && <MergedVideoDialog sessions={sessions} close={() => setVideo(false)} />}
    {activePanel && camera && <VirtualCameraDialog close={() => setCamera(false)}
      sources={sessions.filter(s => s.state === 'running' && !s.cleanupOnly).map(s => ({
        id: s.id, key: s.deviceKey, name: (labels.get(s.deviceKey)?.detail || s.name) + ' · ' + platformName(s.platform),
      }))} />}
    {activePanel && demo && <ComparisonDemo close={() => setDemo(false)} />}
    {activePanel && analysis && <PackageAnalysis close={() => setAnalysis(false)} />}
    {activePanel && sync && layout === 'merged' && <TapGroupDialog sessions={sessions}
      initial={sync.key} close={() => setSync(undefined)} />}
    {editor && <div hidden={!automation}>
      <AutomationPanel active={automation && activePanel} projectPage={projectPage}
        targets={store.targets} emulators={emulators} initial={editor.initial}
        sessions={sessions} setBusy={setWorkflowBusy} projectJump={editor.jump} />
    </div>}
    {!automation && <>
    {store.ready && <FirstMirror open={store.firstMirrorOpen} toggle={open => store.setFirstMirrorOpen(open)}
      targets={discovered} label={key => labels.get(key)?.detail ?? key}
      sessions={sessions} errors={store.discoveryErrors} unavailable={store.targetsError || error === 'plusSessionRefreshFailed'}
      busy={!!busy || workflowBusy} demo={() => setDemo(true)} diagnose={platform => diagnostics.current?.(platform)}
      start={device => void start([device.key], device)} focus={session => void focus(session)} />}
    {editing && activePanel && <ProfileEditor initial={editing.profile} original={editing.original}
      present={[...labels.values()].some(item => item.id === editing.profile.id)} dismiss={() => setEditing(undefined)} />}
    <section aria-labelledby="available-devices-heading" className={Style.section}>
      <div className={Style.sectionHeading}>
        <h2 id="available-devices-heading">{t('plusAvailableDevices')}<span className={Style.count}>{readyCount}</span></h2>
        <div className={Style.rowActions}>
          <span data-device-counts className={Style.count}>{t('plusDeviceCounts', { found: allDevices.length, running: running.size })}</span>
          {activePanel && <WirelessAndroid disabled={!!busy || workflowBusy} />}
          {activePanel && <DeviceGroups sessions={sessions} selection={selection} busy={!!busy} run={run} />}
          {activePanel && <MirrorStartup disabled={!!busy || workflowBusy} />}
          {activePanel && <DeviceLab disabled={!!busy || workflowBusy} />}
          <Diagnostics targets={store.targets} sessions={sessions} active={activePanel} openFor={diagnostics}
            errors={store.discoveryErrors} unavailable={store.targetsError} />
        </div>
      </div>
      <div className={Style.deviceList}>
        {!available.length && !temporaryAndroidAvailable.length && (!allDevices.length && usbWaiting
          ? <p className={Style.empty}>{t('plusAndroidUsbWaiting')}</p>
          : <DeviceGuidance found={allDevices.length} demo={() => setDemo(true)}
            allRunning={!usbWaiting && allDevices.every(device => running.has(device.key))} />)}
        {available.map(device => <div key={device.key} className={`${Style.deviceRow} ${selection.includes(device.key) ? Style.selected : ''}`} data-device-row={device.key}>
          <input type="checkbox" checked={selection.includes(device.key)} disabled={!!busy || !ready(device)}
            aria-label={t('plusSelectDevice', { name: labels.get(device.key)!.detail })} onChange={() => toggle(device.key)} />
          <DeviceIcon device={connected.get(device.key)} />
          <div className={Style.identity}><strong>{labels.get(device.key)!.detail}</strong><small>{platformName(device.platform)}{device.transport ? ` · ${device.transport === 'usb' ? 'USB' : t('plusWireless')}` : ''}</small>
            <DeviceHint device={device} />
            {startFailure(device.key)}
          </div>
          {profileButton(device.key)}
          <span className={`${Style.status} ${ready(device) ? Style.connected : ''}`}><i />{deviceStatus(device)}</span>
          <button type="button" data-action="start-device" disabled={!!busy || !ready(device)} onClick={() => void start([device.key])}>{t('workspaceStartMirroring')}</button>
        </div>)}
        {temporaryAndroidAvailable.map(device => {
          // Capture the rendered attachment. A rediscovered endpoint needs a fresh click.
          const { key, connectionId } = device
          const emulator = device.transport === 'emulator'
          const attachment = temporaryAndroidAttachment(device)
          const status = device.ambiguousIdentity ? t('plusWirelessConflict')
            : !attachment && ready(device) ? t('plusDeviceUnavailable') : deviceStatus(device)
          return <div key={`${key}:${attachment}`} className={Style.deviceRow} data-device-row={key}
            data-wireless-attachment={emulator ? undefined : attachment} tabIndex={emulator ? undefined : -1}>
            <DeviceIcon device={attachment ? device : undefined} />
            <div className={Style.identity}><strong>{originalName(device)}</strong>
              <small>{platformName(device.platform)} · {t(emulator ? 'plusEmulator' : 'plusWireless')} · {connectionId}</small>
              <small>{t(emulator ? 'plusEmulatorHint' : 'plusWirelessHint')}</small>
            </div>
            <span className={`${Style.status} ${attachment ? Style.connected : ''}`}><i />{status}</span>
            <button type="button" data-action="start-device" disabled={!!busy || !attachment}
              onClick={() => attachment && void startTemporary(key, attachment, emulator)}>{t('workspaceStartMirroring')}</button>
          </div>
        })}
      </div>
      <div className={Style.selectionBar}><span>{t('plusSelectedCount', { count: selection.length })}</span>
        <button type="button" data-action="start-selected" className={Style.primary} disabled={!!busy || !selection.length} onClick={() => void start(selection)}>
          <span className="icon-play" aria-hidden="true" />{t(busy === 'start' ? 'plusStartingSelected' : 'plusStartSelectedCount', { count: selection.length })}
        </button>
      </div>
    </section>
    <section aria-labelledby="mirror-sessions-heading" className={Style.section}>
      <div className={Style.sectionHeading}>
        <h2 id="mirror-sessions-heading">{t('plusSessions')}<span className={Style.count}>{sessionRows.length}</span></h2>
        <div className={Style.layoutControls}><span>{sessionRows.length !== sessions.length
          ? t('plusLayoutWithoutTemporary') : t('plusLayoutScope', { count: layoutCount })}</span>
          {/^(Win|Mac)/.test(window.navigator.platform) && <button type="button" data-action="virtual-camera"
            disabled={!!busy} onClick={() => setCamera(true)}>{t('virtualCameraTitle')}</button>}
          {layout === 'merged' && <button type="button" data-action="merged-video" disabled={!!busy || runningInLayout < 2}
            onClick={() => setVideo(true)}>{t('mergedVideoTitle')}</button>}
          {layout === 'merged' && <button type="button" data-action="sync-tap" disabled={!!busy || runningInLayout < 2}
            onClick={() => setSync({ key: '' })}>{t('tapGroupTitle')}</button>}
          {activePanel && <CompareScreens sessions={sessions} disabled={!!busy} />}
          {activePanel && <MirrorDisplays disabled={!!busy || !sessionRows.length} />}
          <div className={Style.segmented} role="group" aria-label={t('plusLayoutMode')}>
            {(['independent', 'merged'] as const).map(value => <button type="button" key={value} data-layout={value}
              aria-pressed={layout === value} disabled={!!busy || !layoutCount} onClick={() => void applyLayout(value)}>
              {t(value === 'independent' ? 'plusLayoutIndependent' : 'plusLayoutMerged')}
            </button>)}
          </div>
        </div>
      </div>
      {!sessionRows.length && <p className={Style.empty}>{t('plusNoSessions')}</p>}
      {sessionRows.sort((a, b) => favorite(b.deviceKey) - favorite(a.deviceKey)).map(session => <div className={Style.sessionRow} key={session.id} data-session-row={session.deviceKey}
        data-wireless-attachment={session.temporaryAndroid?.transport === 'network' ? session.temporaryAndroid.attachment : undefined}
        tabIndex={session.temporaryAndroid?.transport === 'network' ? -1 : undefined}>
        <DeviceIcon device={session.state === 'running' ? (session.temporaryAndroid ? temporaryAndroidByKey : connected).get(session.deviceKey) : undefined} />
        <div className={Style.identity}><strong>{androidUsbWait(session) ? session.name : labels.get(session.deviceKey)?.detail || session.name}</strong>
          <small>{sessionSource(session)}</small>
          {session.temporaryAndroid
            ? mirrorStartAction(session) === 'retry' && <small>{t(session.temporaryAndroid.transport === 'emulator' ? 'plusEmulatorRestartHint' : 'plusWirelessRestartHint')}</small>
            : androidUsbWait(session) ? <small>{t('plusAndroidUsbWaitHint')}</small> : startFailure(session.deviceKey)}
        </div>
        {!session.temporaryAndroid && !androidUsbWait(session) && profileButton(session.deviceKey)}
        <span className={`${Style.status} ${session.state === 'running' ? Style.connected : ['error', 'disconnected'].includes(session.state) ? Style.error : ''}`}><i />{sessionStatus(session)}</span>
        <div className={Style.rowActions}>
          {!session.temporaryAndroid && mirrorStartAction(session) === 'retry' && <button type="button" data-action="retry" disabled={!!busy || !store.targets.some(device => device.key === session.deviceKey && ready(device))} onClick={() => void start([session.deviceKey])}>{t('plusRetry')}</button>}
          <button type="button" data-action="focus" disabled={!!busy || session.state === 'stopping' || session.cleanupOnly ||
            (!!session.temporaryAndroid && ['disconnected', 'error'].includes(session.state))} onClick={() => void focus(session)}>{t('plusOpenWindow')}</button>
          <button type="button" data-action="stop" className={Style.quiet} disabled={!!busy || session.state === 'stopping'} onClick={() => void stop(session.id)}>
            {t(androidUsbWait(session) ? 'plusCancelWait' : 'stop')}
          </button>
        </div>
      </div>)}
    </section>
    </>}
  </div>
})
