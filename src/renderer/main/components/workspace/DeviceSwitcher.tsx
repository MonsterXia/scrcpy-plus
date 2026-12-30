import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { deviceLabels, loadProfiles, originalName } from '../devices/deviceProfiles'
import { notify } from 'share/renderer/lib/util'
import store from '../../store'
import { isOverviewDevice } from '../../workspace'
import { rememberDevice } from '../home/recents'
import Style from './DeviceSwitcher.module.scss'

export const platformNames = {
  harmony: 'HarmonyOS',
  ios: 'iOS',
  android: 'Android',
}

export const deviceName = originalName

export default observer(function DeviceSwitcher({
  selectId = 'workspace-device',
}: { selectId?: string } = {}) {
  const targets = store.targets.filter(isOverviewDevice)
  const groups = Map.groupBy(targets, target => target.platform)
  useEffect(() => { void loadProfiles().catch(() => {}) }, [])
  const labels = deviceLabels(targets)
  const ambiguous = [...labels.values()].some(item => item.duplicate)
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
        title={selected ? labels.get(selected.key)?.detail : undefined}
        aria-describedby={hintId}
        value={selected?.key || ''}
        disabled={!store.ready || targets.length === 0}
        onChange={(event) => {
          const key = event.target.value
          if (store.selectOverviewTarget(key)) rememberDevice(targets.find(item => item.key === key), store.targets)
        }}
      >
        {targets.length === 0 && <option value="">{t('targetNotConnected')}</option>}
        {[...groups].map(([platform, devices]) => (
          <optgroup key={platform} label={platformNames[platform]}>
            {devices.map(device => (
              <option key={device.key} value={device.key} disabled={!canSelect(device.state)}>{labels.get(device.key)?.detail}</option>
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
