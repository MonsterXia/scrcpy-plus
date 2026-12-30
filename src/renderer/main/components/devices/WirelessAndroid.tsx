// SPDX-License-Identifier: MIT
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { androidEndpoint } from 'common/androidEndpoint'
import type { WirelessAndroidResult } from 'common/types'
import { t } from 'common/util'
import { Dialog, DialogFooter } from 'share/renderer/dialog/Dialog'
import store from '../../store'
import Style from './Devices.module.scss'

function failure(status: WirelessAndroidResult['status']) {
  switch (status) {
    case 'invalid': return t('wirelessAndroidInvalid')
    case 'unpaired': return t('wirelessAndroidUnpaired')
    case 'unavailable': return t('wirelessAndroidUnavailable')
    case 'ambiguous': return t('wirelessAndroidAmbiguous')
    case 'pending': return t('wirelessAndroidPending')
    default: return t('wirelessAndroidFailed')
  }
}

const ConnectDialog = observer(function ConnectDialog({ opener, close }: {
  opener: HTMLButtonElement
  close: () => void
}) {
  const [address, setAddress] = useState('')
  const [port, setPort] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<WirelessAndroidResult>()
  const pending = useRef(false)
  const destination = useRef<HTMLElement>(null)
  const hint = useId()
  const endpoint = androidEndpoint(address.trim(), port.trim())
  const invalid = address && port && !endpoint
  const error = invalid ? 'invalid' : result?.status

  useLayoutEffect(() => () => { pending.current = false }, [])

  // Wait for the refreshed rows to commit. A previous session can still
  // occupy this key after the phone has reconnected on a new transport.
  useLayoutEffect(() => {
    if (result?.status !== 'connected' || store.panel !== 'devices') return
    const { key, attachment } = result
    const matches = store.temporaryAndroid.filter(device => device.key === key)
    const device = matches[0]
    if (matches.length > 1 || device?.ambiguousIdentity || store.targets.some(item => item.key === key)) {
      setResult({ status: 'ambiguous' })
      return
    }
    const rows = opener.closest('[data-mirror-workspace]')?.querySelectorAll<HTMLElement>('[data-wireless-attachment]') ?? []
    const found = Array.from(rows).filter(row => (row.dataset.deviceRow ?? row.dataset.sessionRow) === key)
    if (device?.platform !== 'android' || device.transport !== 'network' || device.state !== 'ready' ||
        !device.connectionId || device.androidAttachment !== attachment || !Number.isSafeInteger(attachment) ||
        attachment <= 0 || found.length !== 1 || found[0].dataset.wirelessAttachment !== String(attachment)) {
      setResult({ status: 'pending' })
      return
    }
    destination.current = found[0]
    close()
  }, [result, opener, close])

  function restoreFocus() {
    if (store.panel !== 'devices') return
    const row = destination.current
    if (!row?.isConnected) return opener.focus()
    row.focus({ preventScroll: true })
    row.scrollIntoView?.({ block: 'center' })
  }

  async function connect() {
    if (!endpoint || pending.current) return
    pending.current = true
    setBusy(true)
    setResult(undefined)
    let reply: WirelessAndroidResult
    try {
      reply = await main.connectWirelessAndroid(address.trim(), port.trim())
      if (!pending.current || store.panel !== 'devices') return
      if (reply.status === 'connected' && !await store.refreshTargets()) reply = { status: 'pending' }
    } catch {
      reply = { status: 'failed' }
    }
    if (!pending.current || store.panel !== 'devices') return
    pending.current = false
    setBusy(false)
    setResult(reply)
  }

  return <Dialog title={t('wirelessAndroid')} descriptionId={hint} restoreFocus={restoreFocus} onDismiss={close}
    footer={<DialogFooter>
      <button type="button" data-action="wireless-connect" data-tone="primary" disabled={busy || !endpoint}
        onClick={() => void connect()}>{t(busy ? 'wirelessAndroidConnecting' : 'wirelessAndroidConnect')}</button>
      <button type="button" data-action="wireless-cancel" onClick={close}>{t(busy ? 'close' : 'cancel')}</button>
    </DialogFooter>}>
    <div className={Style.profile} data-wireless-android="">
      <p id={hint}>{t('wirelessAndroidHint')}</p>
      <label>{t('wirelessAndroidAddress')}
        <input name="address" type="text" autoComplete="off" spellCheck={false} readOnly={busy} value={address}
          onChange={e => { setAddress(e.currentTarget.value); setResult(undefined) }} />
      </label>
      <label>{t('wirelessAndroidPort')}
        <input name="port" type="text" inputMode="numeric" autoComplete="off" readOnly={busy} value={port}
          onChange={e => { setPort(e.currentTarget.value); setResult(undefined) }} />
      </label>
      {endpoint && <p className={Style.endpoint} data-wireless-endpoint="">{t('wirelessAndroidPreview', { endpoint })}</p>}
      {busy && <p role="status">{t('wirelessAndroidWait')}</p>}
      {error && error !== 'connected' && <p role="alert">{failure(error)}</p>}
    </div>
  </Dialog>
})

export default observer(function WirelessAndroid({ disabled }: { disabled: boolean }) {
  const [opener, setOpener] = useState<HTMLButtonElement>()
  return <>
    <button type="button" data-action="wireless-android" aria-haspopup="dialog" disabled={disabled}
      onClick={event => setOpener(event.currentTarget)}>{t('wirelessAndroid')}</button>
    {opener && <ConnectDialog opener={opener} close={() => setOpener(undefined)} />}
  </>
})
