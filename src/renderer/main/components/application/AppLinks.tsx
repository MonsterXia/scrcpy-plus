// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useLayoutEffect, useRef, useState } from 'react'
import { favoriteLink, previewLink, type FavoriteLink, type LinkResult, type LinkCapability } from 'common/appLinks'
import type { AppOperationScope, IBundleInfo, ITarget } from 'common/types'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import ConfirmDialog from 'share/renderer/dialog/ConfirmDialog'
import { deviceLabels } from '../devices/deviceProfiles'
import Style from './AppLinks.module.scss'

interface Props {
  device: ITarget
  targets: ITarget[]
  scope: AppOperationScope | { platform: 'ios'; connectionGeneration: number }
  current: () => boolean
  entries: Pick<IBundleInfo, 'bundleName' | 'label'>[]
  selected?: string
  close: () => void
}

function readFavorites(key: string) {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(list)) return list.flatMap(row => {
      const item = favoriteLink(row?.id, row?.title, row?.app, row?.base)
      return item ? [item] : []
    })
  } catch { /* Preserve unreadable storage. */ }
}

function outcome({ state, receipt, foreground }: LinkResult) {
  const dispatch = {
    accepted: t('appLinkAccepted'), rejected: t('appLinkRejected'), unmatched: t('appLinkNoMatch'),
    unknown: t('appLinkUnknown'), unsent: t('appLinkUnsent'),
  }
  const page = {
    matched: t('appLinkMatched'), chooser: t('appLinkChooser'), wrongApp: t('appLinkWrong'),
    timeout: t('appLinkTimeout'), unavailable: t('appLinkUnavailable'), disconnected: t('appLinkDisconnected'),
    rejected: t('appLinkNotChecked'), unmatched: t(receipt === 'unsent' ? 'appLinkNoMatch' : 'appLinkNotChecked'),
    cancelled: t('appLinkCancelled'),
    browser: t('appLinkBrowser'),
  }
  return <>
    <div>{dispatch[receipt]}</div>
    <div>{t('appLinkForeground', { app: foreground || t('unknown') })}</div>
    <strong>{page[state]}</strong>
  </>
}

export default observer(function AppLinks({ device, targets, scope, current, entries, selected, close }: Props) {
  const storage = 'appLinks.' + scope.platform
  const [favorites, setFavorites] = useState(() => readFavorites(storage))
  const [editing, setEditing] = useState('')
  const [title, setTitle] = useState('')
  const [app, setApp] = useState(selected ?? '')
  const [user, setUser] = useState('')
  const [url, setUrl] = useState('')
  const [marker, setMarker] = useState('')
  const [confirm, setConfirm] = useState<'open' | FavoriteLink>()
  const [result, setResult] = useState<LinkResult>()
  const [savingFailed, setSavingFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(false)
  const [capability, setCapability] = useState<LinkCapability>()
  const probe = useRef<symbol>(undefined)
  const reviewButton = useRef<HTMLButtonElement>(null)
  const active = useRef<string>(undefined)
  const preview = previewLink(url)
  const present = entries.some(entry => entry.bundleName === app)
  const android = scope.platform === 'android'
  const ios = scope.platform === 'ios'
  const supported = (mode?: LinkCapability) => ios ? mode === 'iosWda'
    : mode === 'viewData' || (mode === 'uri' && !/^https?:/i.test(url))
  const ready = !!preview && present && !!marker.trim() &&
    (android ? user === scope.androidUserId : supported(capability))
  const name = deviceLabels(targets).get(device.key)?.detail ?? device.name

  async function check(review: boolean) {
    if (android) {
      if (review) setConfirm('open')
      return
    }
    const token = Symbol()
    probe.current = token
    setChecking(true)
    const mode = await main.checkAppLink({ key: device.key, ...scope }).catch(() => 'unavailable' as const)
    if (probe.current !== token || !current()) return
    setChecking(false)
    setCapability(mode)
    if (review && supported(mode)) {
      reviewButton.current?.focus()
      setConfirm('open')
    }
  }

  function cancel() {
    probe.current = undefined
    const id = active.current
    active.current = undefined
    if (id) void main.cancelAppLink(id).catch(() => {})
  }
  useLayoutEffect(() => {
    void check(false)
    return cancel
  }, [])

  async function open() {
    if (!current() || !ready || active.current || confirm !== 'open') return
    const id = crypto.randomUUID()
    active.current = id
    setResult(undefined)
    setBusy(true)
    try {
      const response = await main.openAppLink(id, { key: device.key, ...scope, app, url, marker })
      if (active.current === id && current()) setResult(response)
    } catch {
      if (active.current === id && current()) setResult({ receipt: 'unknown', state: 'unavailable' })
    } finally {
      if (active.current === id) {
        active.current = undefined
        setBusy(false)
      }
    }
  }

  function persist(next: FavoriteLink[]) {
    try {
      localStorage.setItem(storage, JSON.stringify(next))
      setFavorites(next)
      setSavingFailed(false)
      setEditing('')
      setTitle('')
    } catch { setSavingFailed(true) }
  }

  function save() {
    const item = favoriteLink(editing || crypto.randomUUID(), title, app, url)
    if (item && present && favorites) persist([item, ...favorites.filter(row => row.id !== item.id)])
  }

  function edit(row: FavoriteLink) {
    setEditing(row.id)
    setTitle(row.title)
    setApp(row.app)
    setUrl(row.base)
    setMarker('')
    setUser('')
    setResult(undefined)
  }

  return <Dialog title={t('appLinks')} size="wide" onDismiss={close} closeLabel={t('close')}
    footer={<DialogFooter>
      <button ref={reviewButton} type="button" data-link-open data-tone="primary" disabled={!ready || busy}
        aria-disabled={checking || undefined} onClick={() => { if (!checking) void check(true) }}>{t('appLinkReview')}</button>
      <button type="button" onClick={close}>{t(busy ? 'appLinkStop' : 'close')}</button>
    </DialogFooter>}>
    <div data-link-form className={Style.form}>
      <strong>{t('appLinkDevice', { name })}</strong>
      {android ? <p>{t('appLinkAndroidHint')}</p> : ios ? <>
        <p>{t('appLinkIosHint')}</p>
        <p role="status">{checking ? t('appLinkChecking') : capability === 'iosWda' ? t('appLinkIosReady')
          : capability === 'iosBusy' ? t('appLinkIosBusy') : capability === 'iosUpdate' ? t('appLinkIosUpdate')
            : capability === 'disconnected' ? t('appLinkDisconnected') : t('appLinkIosUnavailable')}</p>
      </> : <>
        <p>{t('appLinkHarmonyHint')}</p>
        <p role="status">{checking ? t('appLinkChecking') : capability === 'viewData' ? t('appLinkHarmonyWeb')
          : capability === 'uri' ? t('appLinkHarmonyUri') : capability === 'disconnected' ? t('appLinkDisconnected')
            : t('appLinkHarmonyUnavailable')}</p>
      </>}
      <fieldset disabled={busy || checking} onChange={() => setResult(undefined)}>
        <div className={android ? Style.targets : undefined}>
          {android && <label>{t('appLinkUser')}
            <select name="user" value={user} onChange={event => setUser(event.target.value)}>
              <option value="">{t('appLinkSelectUser')}</option>
              <option value={scope.androidUserId}>{scope.androidUserId}</option>
            </select>
          </label>}
          <label>{t('appLinkApp')}
            <select name="app" value={app} onChange={event => setApp(event.target.value)}>
              <option value="">{t('appLinkSelectApp')}</option>
              {app && !present && <option disabled value={app}>{app} · {t('appFavoriteMissing')}</option>}
              {entries.map(entry => <option key={entry.bundleName} value={entry.bundleName}>
                {entry.label} · {entry.bundleName}
              </option>)}
            </select>
          </label>
        </div>
        <label>{t('appLinkUrl')}
          <input type="password" name="url" maxLength={4096} value={url} autoComplete="off" spellCheck={false}
            onChange={event => setUrl(event.target.value)} />
        </label>
        {url && (preview ? <div className={Style.preview} data-link-preview>
          <div>{t('appLinkRoute', { scheme: preview.scheme, host: preview.host, path: preview.path || '/' })}</div>
          <div>{t('appLinkParameters', { keys: preview.parameters.join(', ') || '—' })}</div>
          {(preview.parameters.length > 0 || preview.fragment) && <strong>{t('appLinkSensitive')}</strong>}
        </div> : <p role="alert">{t('appLinkInvalid')}</p>)}
        <label>{t('appLinkMarker')}
          <input name="marker" maxLength={256} autoComplete="off" value={marker} onChange={event => setMarker(event.target.value)} />
        </label>
      </fieldset>
      <div data-link-result data-state={result?.state} role="status">
        {busy ? t('appLinkWaiting') : result && outcome(result)}
      </div>
      <fieldset disabled={busy || checking || !favorites}>
        <strong>{t('appLinkFavorites')}</strong>
        <p>{t('appLinkStorage')}</p>
        <div className={Style.row}>
          <input name="title" aria-label={t('appLinkTitle')} placeholder={t('appLinkTitle')}
            value={title} maxLength={64} onChange={event => setTitle(event.target.value)} />
          <button type="button" data-link-save disabled={!title.trim() || !present || !preview}
            onClick={save}>{t(editing ? 'appLinkUpdate' : 'save')}</button>
          {editing && <button type="button" onClick={() => { setEditing(''); setTitle('') }}>{t('cancel')}</button>}
        </div>
        {favorites?.map(row => <div key={row.id} className={Style.row}>
          <div><strong>{row.title}</strong><p>{row.app} · {row.base}</p></div>
          <button type="button" data-link-edit onClick={() => edit(row)}>{t('appLinkEdit')}</button>
          <button type="button" data-link-delete onClick={() => setConfirm(row)}>{t('appLinkDelete')}</button>
        </div>)}
      </fieldset>
      {(!favorites || savingFailed) && <p role="alert">{t(!favorites ? 'appFavoritesReadError' : 'settingsSaveFailed')}</p>}
    </div>
    <ConfirmDialog visible={!!confirm} title={t(confirm === 'open' ? 'appLinkReview' : 'appLinkDelete')}
      message={confirm === 'open'
        ? android ? t('appLinkConfirm', { name, user, app, url: preview?.base ?? '' })
          : t(ios ? 'appLinkIosConfirm' : 'appLinkHarmonyConfirm', { name, app, url: preview?.base ?? '' })
        : t('appLinkDeleteConfirm', { title: confirm?.title ?? '' })}
      confirmLabel={t(confirm === 'open' ? 'appLinkOpen' : 'appLinkDelete')}
      onCancel={() => setConfirm(undefined)}
      onConfirm={() => {
        setConfirm(undefined)
        if (confirm === 'open') void open()
        else if (confirm && favorites) persist(favorites.filter(row => row.id !== confirm.id))
      }} />
  </Dialog>
})
