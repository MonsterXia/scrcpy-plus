// SPDX-License-Identifier: MIT
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { androidEndpoint } from 'common/androidEndpoint'
import type { WirelessAndroidPairResult, WirelessAndroidResult } from 'common/types'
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

function pairFailure(status: WirelessAndroidPairResult['status']) {
  switch (status) {
    case 'invalid': return t('wirelessAndroidPairInvalid')
    case 'unavailable': return t('wirelessAndroidUnavailable')
    case 'busy': return t('wirelessAndroidPairBusy')
    case 'cancelled': return t('wirelessAndroidPairCancelled')
    default: return t('wirelessAndroidPairFailed')
  }
}

function codeState(value: string) {
  if (!/^\d{0,6}$/.test(value)) return 'invalid'
  return value.length === 6 ? 'valid' : 'incomplete'
}

// Keep the code out of React state and clear the field before crossing IPC.
function takeCode(input: HTMLInputElement) {
  const code = input.value
  input.value = ''
  return code
}

const ConnectDialog = observer(function ConnectDialog({ opener, close }: {
  opener: HTMLButtonElement
  close: () => void
}) {
  const [address, setAddress] = useState('')
  const [port, setPort] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<WirelessAndroidResult>()
  const [pairing, setPairing] = useState(false)
  const [pairStatus, setPairStatus] = useState<WirelessAndroidPairResult['status']>()
  const [pairedEndpoint, setPairedEndpoint] = useState<string>()
  const [validity, setValidity] = useState<ReturnType<typeof codeState>>('incomplete')
  const addressField = useRef<HTMLInputElement>(null)
  const portField = useRef<HTMLInputElement>(null)
  const codeField = useRef<HTMLInputElement>(null)
  const pairRequest = useRef<string | undefined>(undefined)
  const pending = useRef(false)
  const destination = useRef<HTMLElement>(null)
  const hint = useId()
  const endpoint = androidEndpoint(address.trim(), port.trim())
  const invalid = address && port && !endpoint
  const reused = !pairing && !!endpoint && endpoint === pairedEndpoint
  const error = invalid ? 'invalid' : result?.status
  const pairError = invalid || validity === 'invalid' ? 'invalid' : pairStatus

  useLayoutEffect(() => () => {
    pending.current = false
    const id = pairRequest.current
    pairRequest.current = undefined
    if (id) void main.cancelWirelessAndroidPair(id).catch(() => {})
  }, [])

  useLayoutEffect(() => {
    const input = codeField.current
    return () => { if (input) input.value = '' }
  }, [pairing])

  useLayoutEffect(() => {
    if (pairStatus === 'paired') portField.current?.focus()
    else if (pairStatus) codeField.current?.focus()
  }, [pairStatus])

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

  function switchMode() {
    if (busy) return
    setPairing(!pairing)
    setPort('')
    setResult(undefined)
    setPairStatus(undefined)
    setValidity('incomplete')
    addressField.current?.focus()
  }

  async function pair() {
    const input = codeField.current
    if (!endpoint || pairRequest.current || !input || codeState(input.value) !== 'valid') return
    const id = window.crypto.randomUUID()
    pairRequest.current = id
    setBusy(true)
    setValidity('incomplete')
    setPairStatus(undefined)
    let status: WirelessAndroidPairResult['status']
    try {
      status = (await main.pairWirelessAndroid(address.trim(), port.trim(), takeCode(input), id)).status
    } catch {
      status = 'failed'
    }
    if (pairRequest.current !== id || store.panel !== 'devices') return
    pairRequest.current = undefined
    setBusy(false)
    setPairStatus(status)
    if (status === 'paired') {
      setPairedEndpoint(endpoint)
      setPairing(false)
      setPort('')
    }
  }

  async function connect() {
    if (!endpoint || reused || pending.current) return
    pending.current = true
    setBusy(true)
    setResult(undefined)
    setPairStatus(undefined)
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

  const paired = pairStatus === 'paired'
  return <Dialog title={t(pairing ? 'wirelessAndroidPairTitle' : 'wirelessAndroid')} descriptionId={hint} restoreFocus={restoreFocus} onDismiss={close}
    footer={<DialogFooter>
      <button type="button" data-action={pairing ? 'wireless-pair' : 'wireless-connect'} data-tone="primary"
        disabled={busy || !endpoint || reused || (pairing && validity !== 'valid')} onClick={() => void (pairing ? pair() : connect())}>
        {pairing ? t(busy ? 'wirelessAndroidPairing' : 'wirelessAndroidPair') : t(busy ? 'wirelessAndroidConnecting' : 'wirelessAndroidConnect')}
      </button>
      <button type="button" data-action={pairing ? 'wireless-connect-mode' : 'wireless-pair-mode'} disabled={busy} onClick={switchMode}>
        {t(pairing ? 'wirelessAndroidConnectMode' : 'wirelessAndroidPairMode')}
      </button>
      <button type="button" data-action="wireless-cancel" onClick={close}>{t(busy && !pairing ? 'close' : 'cancel')}</button>
    </DialogFooter>}>
    <div className={Style.profile} data-wireless-android="">
      <p id={hint} role={paired ? 'status' : undefined} data-wireless-paired={paired || undefined}>
        {paired ? t('wirelessAndroidPaired') : t(pairing ? 'wirelessAndroidPairHint' : 'wirelessAndroidHint')}
      </p>
      <label>{t('wirelessAndroidAddress')}
        <input ref={addressField} name="address" type="text" autoComplete="off" spellCheck={false} readOnly={busy} value={address}
          onChange={e => { setAddress(e.currentTarget.value); setResult(undefined); setPairStatus(undefined) }} />
      </label>
      <div className={Style.wirelessFields}>
        <label>{t(pairing ? 'wirelessAndroidPairPort' : 'wirelessAndroidPort')}
          <input ref={portField} name={pairing ? 'pairPort' : 'port'} type="text" inputMode="numeric" autoComplete="off" readOnly={busy} value={port}
            onChange={e => { setPort(e.currentTarget.value); setResult(undefined); if (pairing) setPairStatus(undefined) }} />
        </label>
        {pairing && <label>{t('wirelessAndroidPairCode')}
          <input ref={codeField} name="pairCode" type="password" inputMode="numeric" autoComplete="off" spellCheck={false} readOnly={busy}
            onChange={e => { setValidity(codeState(e.currentTarget.value)); setPairStatus(undefined) }} />
        </label>}
      </div>
      {endpoint && !reused && <p className={Style.endpoint} data-wireless-endpoint="">{t('wirelessAndroidPreview', { endpoint })}</p>}
      {busy && <p role="status">{t(pairing ? 'wirelessAndroidPairWait' : 'wirelessAndroidWait')}</p>}
      {pairing && pairError && <p role="alert">{pairFailure(pairError)}</p>}
      {reused && <p role="alert">{t('wirelessAndroidPairPortReused')}</p>}
      {!pairing && error && error !== 'connected' && <p role="alert">{failure(error)}</p>}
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
