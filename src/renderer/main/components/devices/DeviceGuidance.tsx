import { observer } from 'mobx-react-lite'
import type { ITarget } from 'common/types'
import { t } from 'common/util'
import Style from './Devices.module.scss'

export const DeviceGuidance = observer(function DeviceGuidance({ found, allRunning, demo }: {
  found: number
  allRunning: boolean
  demo: () => void
}) {
  if (found) return <p className={Style.empty}>{t(allRunning ? 'plusAllMirroring' : 'plusAllInSessions')}</p>
  return <div className={Style.empty}>
    <p>{t('plusNoAvailableDevices')}</p>
    <p>{t('plusIosSetupTrust')}</p>
    <button type="button" data-action="comparison-demo" aria-haspopup="dialog"
      onClick={demo}>{t('compareDemoStart')}</button>
  </div>
})

export const DeviceHint = observer(function DeviceHint({ device }: { device: ITarget }) {
  if (device.state === 'unauthorized') {
    return <small>{t(device.platform === 'ios' ? 'plusIosTrustHint' : 'plusDebugAuthorizationHint')}</small>
  }
  if (device.state === 'offline') return <small>{t('plusOfflineHint')}</small>
  if (device.platform === 'ios' && device.state === 'ready') return <small>{t('plusIosPrepareMirror')}</small>
  return null
})
