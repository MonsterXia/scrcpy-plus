// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ITarget } from 'common/types'
import { deviceId } from 'common/deviceIdentity'
import Style from './AppFavorites.module.scss'

interface Saved {
  key: string
  ids: string[]
  failed?: 'read' | 'write'
}

// Each device/profile has its own setting. Never persist an executable entry
// point, icon, or a copy of the installed catalog.
export function useAppFavorites(platform: 'android' | 'harmony' | 'ios', device: string | undefined,
  targets: ITarget[], user?: string) {
  const target = targets.find(item => item.key === device && item.platform === platform)
  // Preserve existing per-user keys only when the current inventory can prove ownership.
  const key = target && deviceId(target, targets) && (platform !== 'android' || user)
    ? 'appFavorites/' + JSON.stringify([platform, device, user ?? null]) : ''
  const [saved, setSaved] = useState<Saved>()
  const [revision, setRevision] = useState(0)
  const [saving, setSaving] = useState(false)
  const owner = useRef<symbol>(undefined)
  const pending = useRef(false)
  const latest = useRef<Saved>(undefined)
  useLayoutEffect(() => { latest.current = saved }, [saved])
  useLayoutEffect(() => {
    const token = Symbol()
    owner.current = token
    pending.current = false
    setSaving(false)
    setSaved(undefined)
    async function read() {
      try {
        const value: unknown = await main.getMainStore(key)
        if (owner.current !== token) return
        const ids = Array.isArray(value)
          ? value.filter((id): id is string => typeof id === 'string' && !!id.trim()) : []
        setSaved({ key, ids: [...new Set(ids)] })
      } catch {
        if (owner.current === token) setSaved({ key, ids: [], failed: 'read' })
      }
    }
    if (key) void read()
    return () => { owner.current = undefined }
  }, [key, revision])

  const current = saved?.key === key ? saved : undefined
  const ids = current?.ids ?? []
  const ready = !!current && current.failed !== 'read' && !saving
  async function toggle(id: string) {
    if (!ready || !id || pending.current || !owner.current || latest.current !== saved) return
    const token = owner.current
    const next = ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id]
    pending.current = true
    setSaving(true)
    try {
      await main.setMainStore(key, next)
      if (owner.current === token) setSaved({ key, ids: next })
    } catch {
      if (owner.current === token) setSaved({ key, ids, failed: 'write' })
    } finally {
      if (owner.current === token) {
        pending.current = false
        setSaving(false)
      }
    }
  }
  const stillCurrent = () => !!current && latest.current === current && !!owner.current
  return { ids, ready, toggle, stillCurrent, failed: current?.failed, retry: () => setRevision(n => n + 1) }
}

interface Props {
  favorites: ReturnType<typeof useAppFavorites>
  busy: boolean
  lookup: (id: string) => { label: string; launchable: boolean } | undefined
  launch: (id: string) => void
}

export default observer(function AppFavorites({ favorites, busy, lookup, launch }: Props) {
  if (!favorites.ids.length && !favorites.failed) return null
  return <section className={Style.favorites} aria-label={t('appFavorites')} data-app-favorites>
    <strong>{t('appFavorites')}</strong>
    {favorites.failed && <div role="alert">
      {t(favorites.failed === 'read' ? 'appFavoritesReadError' : 'settingsSaveFailed')}
      {favorites.failed === 'read' && <button type="button" onClick={favorites.retry}>{t('refresh')}</button>}
    </div>}
    <div className={Style.items}>
      {favorites.ids.map(id => {
        const app = lookup(id)
        const label = app?.label || id
        const note = !app ? t(busy ? 'appFavoriteChecking' : 'appFavoriteMissing') :
          !app.launchable ? t('appFavoriteNoEntry') : id
        return <div className={Style.item} key={id}>
          <button type="button" disabled={busy || !app?.launchable}
            title={[label, id, note].filter((value, index, all) => all.indexOf(value) === index).join(' · ')}
            data-favorite-launch={id} onClick={() => launch(id)}>
            <span>{label}</span><small>{note}</small>
          </button>
          <button type="button" disabled={!favorites.ready} title={t('appFavoriteRemove')}
            aria-label={t('appFavoriteRemove') + ' · ' + id} data-favorite-remove={id}
            onClick={() => void favorites.toggle(id)}><span aria-hidden="true">×</span></button>
        </div>
      })}
    </div>
  </section>
})
