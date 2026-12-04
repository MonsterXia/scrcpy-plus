import { useEffect, useRef, useState } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import { notify } from 'share/renderer/lib/util'
import store from '../../store'
import { isOverviewDevice } from '../../workspace'
import Style from './DeviceSwitcher.module.scss'

const platformNames = {
  harmony: 'HarmonyOS',
  ios: 'iOS',
  android: 'Android',
}

export default observer(function DeviceSwitcher({
  selectId = 'workspace-device',
}: { selectId?: string } = {}) {
  const targets = store.targets.filter(isOverviewDevice)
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
        value={selected?.key || ''}
        disabled={!store.ready || targets.length === 0}
        onChange={(event) => store.selectOverviewTarget(event.target.value)}
      >
        {targets.length === 0 && <option value="">{t('targetNotConnected')}</option>}
        {targets.map(({ key, name, platform, state }) => (
          <option key={key} value={key} disabled={!canSelect(state)}>{`${platformNames[platform ?? 'harmony'] ?? platformNames.harmony} · ${name} (${key})`}</option>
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
      {store.targetsError && <p role="alert">{t('targetRefreshFailed')}</p>}
    </div>
  )
})
