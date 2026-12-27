// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { useLayoutEffect, useRef, useState } from 'react'
import type { LaunchRequest, LaunchResult } from 'common/androidLaunch'
import type { AndroidAppScope } from 'common/types'
import { t } from 'common/util'
import Style from './BundleInfoModal.module.scss'

export interface LaunchTarget {
  device: string
  scope: AndroidAppScope
  current: () => boolean
}

interface Props {
  target: LaunchTarget
  name: string
  activity: string
  busy: boolean
  measuring: boolean
  setMeasuring: (active: boolean) => void
}

function outcome(result: LaunchResult) {
  switch (result.state) {
    case 'ready': return t('launchReady', { ms: result.elapsedMs })
    case 'timeout': return t('launchTimeout')
    case 'unavailable': return t('launchUnavailable')
    case 'failed': return t('launchFailed')
  }
}

export default observer(function LaunchMeasurement({ target, name, activity, busy, measuring, setMeasuring }: Props) {
  const [field, setField] = useState<LaunchRequest['field']>('text')
  const [value, setValue] = useState('')
  const [result, setResult] = useState<LaunchResult>()
  const active = useRef<string>(undefined)
  const { device, scope, current } = target

  function cancel() {
    const id = active.current
    active.current = undefined
    if (id) void main.cancelAndroidLaunch(id).catch(() => {})
  }
  useLayoutEffect(() => cancel, [])

  async function start() {
    if (busy || active.current || !value.trim() || !current()) return
    const id = crypto.randomUUID()
    active.current = id
    setResult(undefined)
    setMeasuring(true)
    try {
      const measurement = await main.measureAndroidLaunch(device, id, { name, activity, scope, field, value })
      if (active.current === id && current()) setResult(measurement)
    } catch {
      if (active.current === id && current()) setResult({ state: 'failed', before: 'unknown', release: '' })
    } finally {
      if (active.current === id) {
        active.current = undefined
        setMeasuring(false)
      }
    }
  }

  return <details className={Style.launch} data-launch>
    <summary>{t('launchMeasure')}</summary>
    <p>{t('launchMethod')}</p>
    <form onSubmit={event => { event.preventDefault(); void start() }}>
      <select aria-label={t('launchField')} value={field} disabled={measuring}
        onChange={event => {
          setField(event.currentTarget.value as LaunchRequest['field'])
          setValue('')
          setResult(undefined)
        }}>
        <option value="text">{t('launchText')}</option>
        <option value="resource-id">{t('launchId')}</option>
      </select>
      <input aria-label={t('launchTarget')} value={value} maxLength={256} disabled={measuring}
        placeholder={field === 'text' ? t('launchTextHint') : name + ':id/submit'}
        onChange={event => { setValue(event.currentTarget.value); setResult(undefined) }} />
      {measuring ? <button type="button" onClick={event => {
        event.preventDefault()
        cancel()
        setMeasuring(false)
      }}>
        {t('launchCancel')}</button> :
        <button type="submit" disabled={busy || !value.trim()}>{t('launchStart')}</button>}
    </form>
    <div role="status">{measuring ? t('launchWaiting') : result && <>
      {t('launchPlatform', { release: result.release || t('unknown'), user: scope.androidUserId })}
      <div>{result.before === 'stopped' ? t(result.state === 'failed' ? 'launchStopped' : 'launchCold') :
        t(result.before === 'running' ? 'launchRunning' : 'launchUnknown')}</div>
      <strong>{outcome(result)}</strong>
    </>}</div>
  </details>
})
