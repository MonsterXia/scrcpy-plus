// SPDX-License-Identifier: MIT
import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import { appFavoritesKey, deviceId } from 'common/deviceIdentity'
import type { ITarget, WorkspaceShortcut } from 'common/types'
import { t } from 'common/util'
import store from '../../store'
import { connectionKey, indexedApps } from '../application/appSearch'
import { deviceLabels } from '../devices/deviceProfiles'
import { platformNames } from './DeviceSwitcher'
import { currentShortcut, shortcutDevice, shortcutsKey, targetKey } from 'common/workspaceShortcut'
import { shortcutChord } from './shortcutKeys'
import Style from './WorkspaceShortcuts.module.scss'

interface Props {
  device?: ITarget
  bindings: WorkspaceShortcut[]
  failed: boolean
  onChange: (bindings: WorkspaceShortcut[]) => void
  onClose: () => void
}

async function favoriteIds(device: ITarget, user?: string): Promise<string[]> {
  const value = await main.getMainStore(appFavoritesKey(device.platform, device.key, user))
  return Array.isArray(value) ? [...new Set(value.filter(id => typeof id === 'string' && !!id.trim()))] : []
}

async function readFavorites(device: ITarget) {
  const user = device.platform === 'android' ? (await main.getBundles(device.key, true)).scope.androidUserId : undefined
  if (device.platform === 'android' && !user) throw Error('Missing Android user')
  return { user, ids: await favoriteIds(device, user) }
}

async function confirmBinding(device: ITarget, item: WorkspaceShortcut) {
  if (item.kind === 'app') {
    if (!(await favoriteIds(device, item.androidUserId)).includes(item.bundleId!)) return false
    if (device.platform === 'ios') {
      const apps = await main.runIosWorkspace(device.key, { op: 'apps' }, window.crypto.randomUUID())
      if (!apps.some(app => app.bundleId === item.bundleId)) return false
    } else {
      const catalog = await main.getBundles(device.key, true, {
        androidUserId: item.androidUserId, connectionGeneration: device.connectionGeneration,
      })
      if (catalog.scope.androidUserId !== item.androidUserId || !catalog.names.includes(item.bundleId!)) return false
    }
  }
  const { targets, errors } = await main.getDevices()
  const current = shortcutDevice(item.deviceId, targets, errors)
  return !!current && connectionKey(device) === connectionKey(current)
}

function sameSelection(device: ITarget, id: string) {
  const current = shortcutDevice(id, store.targets, store.discoveryErrors)
  return !!current && !store.targetsError && !store.overviewTargetIsFallback && !!store.overviewTarget &&
    connectionKey(device) === connectionKey(current) && connectionKey(device) === connectionKey(store.overviewTarget)
}

export default observer(function ShortcutEditor({ device, bindings, failed, onChange, onClose }: Props) {
  const [favorites, setFavorites] = useState<{ user?: string; ids: string[] }>()
  const [readError, setReadError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [draft, setDraft] = useState<{ key: string; chord: string }>()
  const [status, setStatus] = useState<'saved' | 'gone' | 'error'>()
  const busy = useRef(false)
  const id = device && deviceId(device, [device])
  const current = device && id && sameSelection(device, id) ? device : undefined
  const label = current && deviceLabels(store.targets).get(current.key)?.detail
  const rows: WorkspaceShortcut[] = []
  if (current && id && label) {
    const deviceLabel = platformNames[current.platform] + ' · ' + label
    rows.push({ deviceId: id, deviceLabel, kind: 'mirror', chord: '' })
    const apps = indexedApps(connectionKey(current))
    for (const bundleId of favorites?.ids ?? []) {
      const appLabel = apps.find(app => app.id === bundleId && app.user === favorites?.user)?.name
      rows.push({ deviceId: id, deviceLabel, kind: 'app', bundleId, appLabel,
        androidUserId: favorites?.user, chord: '' })
    }
  }
  const other = bindings.filter(item => !rows.some(row => targetKey(row) === targetKey(item)))
  useEffect(() => {
    if (!device || failed) return
    let active = true
    void readFavorites(device).then(value => {
      if (active) setFavorites(value)
    }).catch(() => { if (active) setReadError(true) })
    return () => { active = false }
  }, [device, failed])

  function problem(item: WorkspaceShortcut) {
    if (item.chord === 'search') return t('shortcutSearchConflict')
    if (item.chord === 'reserved') return t('shortcutReserved')
    if (!currentShortcut(item)) return t('shortcutInvalid')
    const conflict = bindings.find(other => other.chord === item.chord && targetKey(other) !== targetKey(item))
    if (conflict) return t('shortcutConflict', { target: conflict.deviceLabel + ' · ' +
      (conflict.bundleId ?? t('workspaceStartMirroring')) })
  }

  async function save(item: WorkspaceShortcut, remove = false) {
    if (busy.current || failed || (!remove && problem(item))) return
    busy.current = true
    setSaving(true)
    setStatus(undefined)
    try {
      const next = bindings.filter(other => targetKey(other) !== targetKey(item))
      if (!remove) {
        if (!device || !await confirmBinding(device, item).catch(() => false) || !sameSelection(device, item.deviceId)) {
          setStatus('gone')
          return
        }
        next.push(item)
      }
      await main.setMainStore(shortcutsKey, next)
      onChange(next)
      setDraft(undefined)
      setStatus('saved')
    } catch {
      setStatus('error')
    } finally {
      setSaving(false)
      busy.current = false
    }
  }

  function row(target: WorkspaceShortcut, inactive = false) {
    const key = targetKey(target)
    const saved = bindings.find(item => targetKey(item) === key)
    const editing = !inactive && draft?.key === key
    const item = { ...target, chord: editing ? draft.chord : saved?.chord ?? '' }
    const error = editing && problem(item)
    const label = item.appLabel || item.bundleId || t('workspaceStartMirroring')
    return <div key={key} className={Style.row} data-shortcut-target={inactive ? undefined : item.bundleId ?? 'mirror'}>
      <div className={Style.target}><strong>{label}</strong>
        <small>{[item.deviceLabel, item.appLabel && item.bundleId].filter(Boolean).join(' · ')}</small>
      </div>
      {inactive ? <kbd>{item.chord}</kbd> : <>
        <input readOnly aria-label={label} placeholder={t('shortcutPress')} disabled={saving}
          value={['reserved', 'search', 'invalid'].includes(item.chord) ? '' : item.chord}
          onKeyDown={event => {
            if (event.key === 'Tab' || event.key === 'Escape') return
            event.preventDefault()
            event.stopPropagation()
            const chord = shortcutChord(event.nativeEvent)
            if (chord && !event.repeat) { setDraft({ key, chord }); setStatus(undefined) }
          }} />
        <button type="button" data-action="save-shortcut" disabled={saving || !editing || !!error}
          onClick={() => void save(item)}>{t('save')}</button>
      </>}
      <button type="button" data-action="clear-shortcut" disabled={saving || !saved}
        onClick={() => void save(item, true)}>{t('flowClear')}</button>
      {error && <span className={Style.error} role="alert">{error}</span>}
    </div>
  }

  return <Dialog size="wide" title={t('workspaceShortcuts')} onDismiss={saving ? undefined : onClose}
    footer={<DialogFooter><button type="button" disabled={saving} onClick={onClose}>{t('close')}</button></DialogFooter>}>
    <p className={Style.hint}>{t('shortcutScope')}</p>
    {failed ? <p role="alert">{t('shortcutLoadError')}</p> : <>
      {!current && <p role="alert">{t('shortcutChooseDevice')}</p>}
      {rows.map(item => row(item))}
      {current && (readError ? <p role="alert">{t('appFavoritesReadError')}</p> :
        !favorites ? <p role="status">{t('workspaceLoading')}</p> :
        !favorites.ids.length && <p className={Style.hint}>{t('shortcutFavorites')}</p>)}
      {!!other.length && <><h3>{t('shortcutOther')}</h3>{other.map(item => row(item, true))}</>}
      {status === 'saved' && <p role="status">{t('workspaceSettingsSaved')}</p>}
      {(status === 'gone' || status === 'error') && <p role="alert" className={Style.error}>
        {t(status === 'gone' ? 'shortcutUnavailable' : 'settingsSaveFailed')}
      </p>}
    </>}
  </Dialog>
})
