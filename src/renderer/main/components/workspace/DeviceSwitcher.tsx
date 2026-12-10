import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ITarget } from 'common/types'
import { notify } from 'share/renderer/lib/util'
import store from '../../store'
import { isOverviewDevice } from '../../workspace'
import Style from './DeviceSwitcher.module.scss'

const platformNames = {
  harmony: 'HarmonyOS',
  ios: 'iOS',
  android: 'Android',
}

export function deviceName(device: ITarget) {
  const platform = platformNames[device.platform ?? 'harmony'].toLowerCase()
  const usbFallback = device.platform === 'android'
    ? /^usb:(.+):[^:]+:[^:]+$/.exec(device.connectionId ?? '')?.[1]
    : undefined
  for (const value of [device.name, device.model]) {
    const name = value?.trim()
    if (name && name !== device.key && name !== device.connectionId &&
        name !== usbFallback && name.toLowerCase() !== platform) return name
  }
  return t('workspaceUnnamedDevice')
}

export default observer(function DeviceSwitcher({
  selectId = 'workspace-device',
}: { selectId?: string } = {}) {
  const targets = store.targets.filter(isOverviewDevice)
  const groups = Map.groupBy(targets, target => target.platform ?? 'harmony')
  const names = new Map(targets.map(device => [device.key, deviceName(device)]))
  const ambiguous = [...groups.values()].some(devices =>
    new Set(devices.map(device => names.get(device.key))).size < devices.length)
  const hintId = ambiguous ? `${selectId}-ambiguous-names` : undefined
  const selected = store.overviewTarget
  const select = useRef<HTMLSelectElement>(null)
  const interrupted = store.iosToolsInterrupted
  const canSelect = (state: typeof targets[number]['state']) => !interrupted || !state || state === 'ready'
  const [refreshing, setRefreshing] = useState(false)
  const request = useRef<symbol | undefined>(undefined)

  useEffect(() => () => { request.current = undefined }, [])

  async function refresh() {
    if (request.current) return
    const token = Symbol()
    request.current = token
    setRefreshing(true)

    let result: boolean | undefined
    try {
      result = await store.refreshTargets()
    } catch {
      result = false
    } finally {
      if (request.current === token) {
        request.current = undefined
        setRefreshing(false)
        if (result !== undefined) {
          notify(t(result ? 'targetRefreshed' : 'targetRefreshFailed'), {
            icon: result ? 'success' : 'error',
          })
        }
      }
    }
  }

  return (
    <div className={Style.picker} data-overview-selector>
      <label htmlFor={selectId}>{t('workspaceSelectDevice')}</label>
      <select
        id={selectId}
        ref={select}
        title={selected ? deviceName(selected) : undefined}
        aria-describedby={hintId}
        value={selected?.key || ''}
        disabled={!store.ready || targets.length === 0}
        onChange={(event) => store.selectOverviewTarget(event.target.value)}
      >
        {targets.length === 0 && <option value="">{t('targetNotConnected')}</option>}
        {[...groups].map(([platform, devices]) => (
          <optgroup key={platform} label={platformNames[platform]}>
            {devices.map(device => (
              <option key={device.key} value={device.key} disabled={!canSelect(device.state)}>{names.get(device.key)}</option>
            ))}
          </optgroup>
        ))}
      </select>
      {store.ready && selected && canSelect(selected.state) && store.overviewTargetIsFallback && (
        <button
          type="button"
          className={Style.button}
          data-action="confirm-overview-device"
          onClick={() => {
            if (store.confirmOverviewFallback(selected.key)) select.current?.focus()
          }}
        >
          {t('workspaceUseSelectedDevice')}
        </button>
      )}
      <button
        type="button"
        className={Style.button}
        data-action="refresh-devices"
        disabled={!store.ready || refreshing}
        onClick={refresh}
      >
        <span className="icon-refresh" aria-hidden="true" />
        {t(refreshing ? 'workspaceRefreshing' : 'workspaceDetectDevices')}
      </button>
      {hintId && <p className={Style.hint} id={hintId}>{t('workspaceDeviceNamesAmbiguous')}</p>}
      {store.targetsError && <p role="alert">{t('targetRefreshFailed')}</p>}
    </div>
  )
})
