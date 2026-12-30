// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ITarget } from 'common/types'
import type { HomeFavorite } from 'common/deviceIdentity'
import { currentHomeProject, type HomeProject } from 'common/automation/desktopWorkflow'
import { shortcutDevice } from 'common/workspaceShortcut'
import store from '../../store'
import type { HomePreferences, HomeShortcut } from '../../workspace'
import { connectionKey, type AppDestination } from '../application/appSearch'
import { deviceLabels, loadProfiles } from '../devices/deviceProfiles'
import { platformNames } from '../workspace/DeviceSwitcher'
import { editRecents, readRecents, rememberDevice, sameProject, type Recents } from './recents'
import Style from './Home.module.scss'

interface Props {
  onApp: (app: AppDestination) => void
  onProject: (project: HomeProject) => void
  onShortcut: (shortcut: HomeShortcut) => void
}

function uniqueDevice(id: string, targets: ITarget[], errors: string[]) {
  const device = shortcutDevice(id, targets, errors)
  if (device && !deviceLabels(targets).get(device.key)?.duplicate) return device
}

function Row({ kind, title, detail, open, remove, busy }: {
  kind: 'device' | 'project' | 'app'
  title: string
  detail: string
  open?: () => void
  remove?: () => void
  busy: boolean
}) {
  return <li>
    <button type="button" className={Style.link} data-home={kind} disabled={!open || busy} onClick={open}>
      <strong>{title}</strong>
      <small>{detail}</small>
    </button>
    {remove && <button type="button" data-home-remove={kind} disabled={busy}
      aria-label={t('homeRemove', { name: title })} title={t('homeRemove', { name: title })}
      onClick={remove}><span aria-hidden="true">×</span></button>}
  </li>
}

function Group({ name, title, icon, empty, children }: {
  name: 'devices' | 'apps' | 'projects'
  title: string; icon: string; empty: string; children: ReactNode[]
}) {
  return <section data-home-group={name} aria-label={title}>
    <h2><span className={'icon-' + icon} aria-hidden="true" />{title}</h2>
    {children.length ? <ul>{children}</ul> : <p>{empty}</p>}
  </section>
}

export default observer(function Home({ onApp, onProject, onShortcut }: Props) {
  const [recent, setRecent] = useState<Recents>()
  const [favorites, setFavorites] = useState<HomeFavorite[]>([])
  const [projects, setProjects] = useState<HomeProject[]>([])
  const [error, setError] = useState<'read' | 'save' | 'changed'>()
  const [busy, setBusy] = useState(false)
  const [attempt, retry] = useState(0)
  const alive = useRef(false)

  useEffect(() => {
    alive.current = true
    let pending = true
    async function load() {
      const [history, apps] = await Promise.all([readRecents(), main.getHomeFavorites(), loadProfiles()])
      const library = history.projects.length ? (await main.phoneWorkflow({ command: 'home-projects' })).projects : []
      if (!library) throw Error('Unavailable library')
      if (pending) {
        setFavorites(apps)
        setProjects(library)
        setRecent(history)
      }
    }
    void load().catch(() => { if (pending) setError('read') })
    return () => { pending = false; alive.current = false }
  }, [attempt])

  const current = () => alive.current && store.panel === 'home'
  async function change(edit: (old: Recents) => Recents) {
    setBusy(true)
    setError(undefined)
    try { setRecent(await editRecents(edit)) }
    catch { setError('save') }
    finally { setBusy(false) }
  }
  async function openProject(entry: HomeProject) {
    setBusy(true)
    try {
      const { projects } = await main.phoneWorkflow({ command: 'home-projects' })
      if (!current()) return
      if (!projects || !currentHomeProject(projects, entry)) {
        if (projects) setProjects(projects)
        setError('changed')
        return
      }
      onProject({ ...entry })
      store.selectPanel('devices')
    } catch { setError('changed') }
    finally { setBusy(false) }
  }
  async function openDevice(id: string, device: ITarget, app?: HomeFavorite) {
    setBusy(true)
    const expected = connectionKey(device)
    try {
      if (app && !(await main.getHomeFavorites()).some(item =>
        item.owner === id && item.user === app.user && item.id === app.id)) {
        setError('changed')
        return
      }
      const fresh = await main.getDevices()
      if (!current()) return
      const provider = uniqueDevice(id, fresh.targets, fresh.errors)
      const live = uniqueDevice(id, store.targets, store.discoveryErrors)
      if (store.targetsError || !live || !provider || expected !== connectionKey(live) ||
          expected !== connectionKey(provider) || !store.selectOverviewTarget(live.key)) {
        setError('changed')
        return
      }
      rememberDevice(live, store.targets)
      if (app) onApp({ connection: expected, id: app.id, name: app.id, user: app.user })
      store.selectPanel(app ? 'application' : 'overview')
    } catch { setError('changed') }
    finally { setBusy(false) }
  }

  const labels = deviceLabels(store.targets)
  function owner(id: string) {
    const row = labels.get(id.slice(id.indexOf('/') + 1))
    const device = store.ready && !store.targetsError ? uniqueDevice(id, store.targets, store.discoveryErrors) : undefined
    const name = row?.id === id ? row.detail : recent?.devices.find(item => item.id === id)?.name
    const platform = platformNames[id.split('/')[0] as ITarget['platform']]
    const hint = device ? '' : row ? t('homeReselect') : t('homeOffline')
    return { device, name: name || t('workspaceUnnamedDevice'), platform, hint }
  }

  const preferences = store.homePreferences
  const testing = preferences.layout === 'testing'
  const destination = testing ? 'workflow' : 'mirror'
  const devices = recent ? [...recent.devices] : []
  if (!testing) devices.sort((a, b) => (b.mirroredAt ?? 0) - (a.mirroredAt ?? 0))
  const save = (changes: Partial<HomePreferences>) => {
    if (store.ready && !store.homeSaving) void store.saveHomePreferences({ ...preferences, ...changes })
  }
  const projectGroup = recent && (
    <Group key="projects" name="projects" title={t('homeProjects')} icon="file" empty={t('homeNoProjects')}>
      {recent.projects.map(entry => {
        const valid = currentHomeProject(projects, entry)
        return <Row key={JSON.stringify(entry)} kind="project" title={entry.name} busy={busy}
          detail={valid ? t('homeLocateProject') : t('homeMissingProject')}
          open={valid ? () => void openProject(entry) : undefined}
          remove={() => void change(old => ({ ...old, projects: old.projects.filter(row => !sameProject(row, entry)) }))} />
      })}
    </Group>
  )
  return <div className={Style.home}>
    <header>
      <div><h1>{t('workspaceHome')}</h1><p>{t('homeGuide')}</p></div>
      <button type="button" data-action="home-clear" disabled={busy || !(recent?.devices.length || recent?.projects.length)}
        onClick={() => void change(() => ({ devices: [], projects: [] }))}>{t('homeClear')}</button>
    </header>
    <div className={Style.controls} aria-busy={store.homeSaving}>
      <div role="group" aria-label={t('homeLayout')}>
        {(['daily', 'testing'] as const).map(layout =>
          <button key={layout} type="button" data-home-layout={layout}
            aria-pressed={preferences.layout === layout} aria-disabled={!store.ready || store.homeSaving}
            onClick={() => save({ layout })}>{t(layout === 'daily' ? 'homeDaily' : 'homeTesting')}</button>)}
      </div>
      <button type="button" data-home-shortcut={destination} onClick={() => {
        onShortcut({ destination })
        store.selectPanel('devices')
      }}>{t(testing ? 'homeOpenWorkflow' : 'homeOpenMirror')} <span aria-hidden="true">→</span></button>
      <label>{t('homeStart')}
        <select data-home-start="" value={preferences.start} aria-disabled={!store.ready || store.homeSaving}
          onChange={event => save({ start: event.target.value as HomePreferences['start'] })}>
          <option value="last">{t('homeLast')}</option>
          <option value="home">{t('workspaceHome')}</option>
          <option value="devices">{t('homeMirroring')}</option>
        </select>
      </label>
      <button type="button" data-action="home-reset" aria-disabled={!store.ready || store.homeSaving}
        onClick={() => save({ layout: 'daily', start: 'last' })}>{t('homeReset')}</button>
    </div>
    {store.homeSaveFailed && <p role="alert">{t('settingsSaveFailed')}</p>}
    {error && <p role="alert">{error === 'save' ? t('settingsSaveFailed') : error === 'read' ? t('homeReadFailed') : t('homeChanged')}
      {error !== 'save' && <button type="button" disabled={busy} onClick={() => {
        setError(undefined); setRecent(undefined); retry(n => n + 1)
      }}>{t('refresh')}</button>}
    </p>}
    {!recent && !error && <p role="status">{t('workspaceLoading')}</p>}
    {recent && <div className={Style.groups}>
      {testing && projectGroup}
      <Group name="devices" title={t('homeDevices')} icon="phone" empty={t('homeNoDevices')}>
        {devices.map(entry => {
          const { device, name, platform, hint } = owner(entry.id)
          return <Row key={entry.id} kind="device" title={name} busy={busy}
            detail={[platform, entry.mirroredAt && t('homeRecentMirror'), hint || t('overview')].filter(Boolean).join(' · ')}
            open={device && (() => void openDevice(entry.id, device))}
            remove={() => void change(old => ({ ...old, devices: old.devices.filter(row => row.id !== entry.id) }))} />
        })}
      </Group>
      <Group name="apps" title={t('appFavorites')} icon="pin" empty={t('homeNoApps')}>
        {favorites.map(app => {
          const { device, name, platform, hint } = owner(app.owner)
          const user = app.user && t('homeAndroidUser', { user: app.user })
          return <Row key={JSON.stringify(app)} kind="app" title={app.id} busy={busy}
            detail={[platform, name, user, hint || t('homeLocateApp')].filter(Boolean).join(' · ')}
            open={device && (() => void openDevice(app.owner, device, app))} />
        })}
      </Group>
      {!testing && projectGroup}
    </div>}
  </div>
})
