// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useCallback, useMemo, useRef, useState } from 'react'
import type { IAppDeviceScope, IBundleInfo } from 'common/types'
import { t } from 'common/util'
import contextMenu from 'share/renderer/lib/contextMenu'
import { notify } from 'share/renderer/lib/util'
import useHapDrop from '../../../lib/useHapDrop'
import { installBundles } from '../../../lib/util'
import store from '../../store'
import { PannelLoading } from '../common/loading'
import ConfirmDialog from '../workspace/ConfirmDialog'
import { actionLabels, type BundleAction } from './ApplicationActions'
import BundleInfoModal from './BundleInfoModal'
import ApplicationCollection from './ApplicationCollection'
import { useApplicationCatalog } from './useApplicationCatalog'
import Style from './Application.module.scss'

function confirmationMessage(request: Request) {
  const data = { name: request.info.label }
  switch (request.action) {
    case 'stop': return t('stopBundleConfirm', data)
    case 'cleanCache': return t('cleanCacheConfirm', data)
    case 'cleanData': return t('cleanDataConfirm', data)
    case 'uninstall': return t('uninstallConfirm', data)
    default: return ''
  }
}
const actions: BundleAction[] = ['open', 'stop', 'cleanCache', 'cleanData', 'uninstall']

interface Request {
  action: BundleAction
  info: IBundleInfo
  device: string
  scope: IAppDeviceScope
  current: () => boolean
}

export default observer(function Application() {
  const device = store.target?.key
  const generation = store.target?.connectionGeneration
  const android = store.target?.platform === 'android'
  const preferences = store.application
  const [search, setSearch] = useState('')
  const [selectedBundle, setSelectedBundle] = useState('')
  const [detail, setDetail] = useState<IBundleInfo>()
  const [pending, setPending] = useState<Request>()
  const [acting, setActing] = useState(false)
  const operation = useRef<Request>(undefined)
  const opener = useRef<{ name: string; item?: HTMLElement }>(undefined)
  const searchField = useRef<HTMLInputElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const dismiss = useCallback(() => {
    setSelectedBundle('')
    setDetail(undefined)
    setPending(undefined)
  }, [])
  const active = store.panel === 'application'
  const catalog = useApplicationCatalog(device, generation, android, active, dismiss)
  useHapDrop(device, generation, {
    enabled: active && android,
    catalogUserId: catalog.scope?.androidUserId ?? null,
  })
  const query = search.trim().toLowerCase()
  const matches = useCallback((info: IBundleInfo) =>
    info.label.toLowerCase().includes(query) || info.bundleName.toLowerCase().includes(query), [query])
  const visible = useMemo(() => catalog.entries.filter(matches), [catalog.entries, matches])
  const selected = visible.find(info => info.bundleName === selectedBundle)

  function details(info: IBundleInfo, item?: HTMLElement) {
    opener.current = { name: info.bundleName, item: item ?? document.activeElement as HTMLElement }
    if (item) {
      item.tabIndex = 0
      item.focus()
    }
    setDetail(info)
  }

  function restoreFocus() {
    const saved = opener.current
    const items = surface.current?.querySelectorAll<HTMLElement>('[data-application-item]') ?? []
    const row = Array.from(items).find(item => item.dataset.applicationItem === saved?.name)
    const destination = row ?? (saved?.item?.isConnected ? saved.item : searchField.current)
    if (!destination?.closest('[inert]')) destination?.focus()
  }

  async function execute(request: Request) {
    if (operation.current || !request.current()) return
    const { action, device, info, scope } = request
    const pkg = info.bundleName
    operation.current = request
    setActing(true)
    try {
      switch (action) {
        case 'open':
          if (info.mainAbility) await main.startBundle(device, pkg, info.mainAbility, scope)
          break
        case 'stop': await main.stopBundle(device, pkg, scope); break
        case 'cleanCache': await main.cleanBundleCache(device, pkg, scope); break
        case 'cleanData': await main.cleanBundleData(device, pkg, scope); break
        case 'uninstall': await main.uninstallBundle(device, pkg, scope); break
      }
      // A refresh during the write may already have observed the old inventory.
      if (action === 'uninstall') catalog.refresh()
      if (request.current()) {
        if (action === 'cleanCache' || action === 'cleanData')
          notify(t(action === 'cleanCache' ? 'cacheCleaned' : 'dataCleaned'), { icon: 'success' })
      }
    } catch {
      if (request.current()) notify(t('commonErr'), { icon: 'error' })
    } finally {
      operation.current = undefined
      setActing(false)
    }
  }
  const waiting = useRef<Request>(undefined)
  waiting.current = pending
  function choose(action: BundleAction, info: IBundleInfo) {
    const current = catalog.capture()
    if (!device || !catalog.scope || !current() || operation.current || waiting.current) return
    if (action === 'cleanCache' && info.supportsCleanCache === false) return
    const request = { action, device, info, scope: catalog.scope, current }
    if (action === 'open') void execute(request)
    else {
      waiting.current = request
      setPending(request)
    }
  }

  function menu(event: PointerEvent, info: IBundleInfo) {
    const current = catalog.capture()
    contextMenu(event, [
      { label: t('bundleInfo'), click: () => { if (current()) details(info) } },
      { type: 'separator' },
      ...actions.filter(action => action !== 'cleanCache' || info.supportsCleanCache !== false)
        .map(action => ({
          label: labels[action], enabled: !operation.current && (action !== 'open' || !!info.mainAbility),
          click: () => { if (current()) choose(action, info) },
        })),
    ], current)
  }

  const labels = actionLabels()
  const noData = catalog.entries.length === 0
  const blocked = !!detail || !!pending
  async function useSystemApps(value: boolean) {
    try {
      await preferences.set('sysBundle', value)
    } catch {
      notify(t('settingsSaveFailed'), { icon: 'error' })
    }
    catalog.refresh()
  }
  function control(key: string, icon: string, click: () => void | Promise<void>, disabled = false, pressed?: boolean) {
    return <button type="button" data-action={icon} title={key} aria-label={key}
      disabled={disabled} aria-pressed={pressed} onClick={async () => {
        try { await click() } catch { notify(t('settingsSaveFailed'), { icon: 'error' }) }
      }}>
      <span aria-hidden="true" className={'icon-' + icon.replace('-view', '')} />
    </button>
  }

  return <div className={Style.page} data-application>
    <div className={Style.surface} ref={surface} inert={blocked} aria-hidden={blocked || undefined}>
      <header className={Style.heading}>
        <div><h1>{t('application')}</h1><p>{t('applicationDescription')}</p></div>
        <button className={Style.primary} type="button" data-action="add" disabled={!device || (android && !catalog.scope?.androidUserId)}
          onClick={() => {
            if (device) void installBundles(device, undefined, catalog.scope ?? { connectionGeneration: generation })
          }}>
          <span className="icon-add" aria-hidden="true" />{t('install')}
        </button>
      </header>
      <div className={Style.toolbar}>
        <input type="search" ref={searchField} value={search} aria-label={t('applicationSearch')}
          placeholder={t('applicationSearch')} onChange={e => setSearch(e.currentTarget.value)} />
        <label className={Style.checkbox}>
          <input type="checkbox" data-action="system" checked={preferences.sysBundle} disabled={!device || catalog.busy}
            onChange={e => void useSystemApps(e.currentTarget.checked)} />
          {t('sysBundle')}
        </label>
        <span className={Style.count} data-application-count>{t('totalBundle', { total: visible.length })}</span>
        <div className={Style.controls}>
          {control(t('bundleInfo'), 'info', () => { if (selected) details(selected) }, !selected)}
          {control(t('zoomOut'), 'zoom-out', () => preferences.set('itemSize', Math.round(preferences.itemSize * 0.8)),
            noData || preferences.listView || preferences.itemSize < 32)}
          {control(t('zoomIn'), 'zoom-in', () => preferences.set('itemSize', Math.round(preferences.itemSize * 1.2)),
            noData || preferences.listView || preferences.itemSize > 256)}
          {control(t('iconView'), 'grid-view', () => preferences.set('listView', false), false, !preferences.listView)}
          {control(t('listView'), 'list-view', () => preferences.set('listView', true), false, preferences.listView)}
          {control(t('refresh'), 'refresh', catalog.refresh, catalog.busy || !device)}
        </div>
      </div>
      {catalog.incomplete && <div role="alert" className={Style.error}>
        {t(noData ? 'applicationLoadError' : 'applicationPartialError')}
        <button type="button" disabled={catalog.busy} onClick={catalog.refresh}>{t('refresh')}</button>
      </div>}
      <div className={Style.body} aria-busy={catalog.busy}>
        {catalog.busy && noData ? <PannelLoading /> :
          <ApplicationCollection entries={catalog.entries} visible={visible} matches={matches}
            android={android} details={details} select={info => setSelectedBundle(info?.bundleName ?? '')}
            launch={info => choose('open', info)} menu={menu} />}
        {!catalog.busy && !visible.length && !catalog.incomplete && <div className={Style.empty}>
          <span className={device ? 'icon-grid' : 'icon-phone'} aria-hidden="true" />
          <h2>{t(!device ? 'targetNotConnected' : query ? 'applicationNoResults' : 'applicationEmpty')}</h2>
          <p>{t(!device ? 'workspaceConnectToStart' : query ? 'applicationSearchHint'
            : android ? 'androidApplicationInstallHint' : 'applicationInstallHint')}</p>
        </div>}
        {catalog.busy && !noData && <div className={Style.progress} role="status">{t('applicationLoadingMore')}</div>}
      </div>
      <footer className={Style.footer}>{t(android ? 'androidApplicationDropHint' : 'applicationDropHint')}</footer>
    </div>
    {detail && <BundleInfoModal visible android={android} bundleInfo={detail} busy={!!pending || acting}
      restoreFocus={restoreFocus} suspended={!!pending} onAction={action => choose(action, detail)}
      onClose={() => setDetail(undefined)} />}
    <ConfirmDialog visible={!!pending} title={pending ? labels[pending.action] : ''}
      message={pending ? confirmationMessage(pending) : ''}
      confirmLabel={pending ? labels[pending.action] : undefined} onCancel={() => setPending(undefined)}
      onConfirm={() => { setPending(undefined); if (pending) void execute(pending) }} />
  </div>
})
