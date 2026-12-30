// SPDX-License-Identifier: MIT
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ITarget } from 'common/types'
import store from '../../store'
import { hasIosTools, navigationGroups, toolIcons, type ToolPage } from '../../workspace'
import DeviceSwitcher, { platformNames } from './DeviceSwitcher'
import { pageLabel } from './pageLabel'
import Style from './DeviceTools.module.scss'

export function deviceToolRestriction(device: ITarget | null) {
  if (!store.ready) return t('workspaceLoading')
  if (store.targetsError || (device && store.discoveryErrors?.includes(device.platform))) return t('targetRefreshFailed')
  if (!device) return t('toolConnectionHint')
  if (device.ambiguousIdentity || store.targets.filter(row => row.key === device.key).length !== 1) return t('homeReselect')
  if (store.overviewTargetIsFallback) return t('toolConfirmDevice')
  if (device.platform === 'ios' && !hasIosTools(device)) return t('iosToolsTrust')
  if (device.state === 'unauthorized') return t('plusAuthorizeHint')
  if (device.state && device.state !== 'ready') return t('toolConnectionHint')
}

function description(page: ToolPage, ios: boolean) {
  switch (page) {
    case 'application': return t('toolAppsHint')
    case 'files': return t(ios ? 'iosToolsFilesHint' : 'toolFilesHint')
    case 'screenshot': return t(ios ? 'toolWdaHint' : 'toolCaptureHint')
    case 'shell': return t(ios ? 'toolNoTerminal' : 'toolTerminalHint')
    case 'hilog': return t('toolLogHint')
    case 'process': return t(ios ? 'toolIosDeveloperHint' : 'toolProcessHint')
    case 'layout': return t(ios ? 'toolWdaHint' : 'toolLayoutHint')
    case 'webview': return t(ios ? 'toolInspectorHint' : 'toolWebHint')
  }
}

export default observer(function DeviceTools({ open }: { open: (page: 'overview' | ToolPage) => void }) {
  const device = store.overviewTarget
  const reason = deviceToolRestriction(device)
  const ios = device?.platform === 'ios'
  const android = device?.platform === 'android'
  return <div className={Style.tools}>
    <div className={Style.heading}>
      <h1>{t('workspaceDeviceTools')}</h1>
      <button type="button" data-tool-link="overview" onClick={() => open('overview')}>
        <span aria-hidden="true" className="icon-phone" />{t('overview')}
      </button>
    </div>
    <DeviceSwitcher selectId="tools-device" />
    <p role="status" id="tool-availability">
      {device && <strong>{platformNames[device.platform]}</strong>}
      {reason || t('toolSelectionHint')}
    </p>
    <div className={Style.grid}>
      {navigationGroups.flatMap(group => group.pages).map(page => {
        if (page === 'overview') return null
        // The original iPhone files panel is addressed by the legacy shell key.
        const destination = ios && page === 'files' ? 'shell' : page
        const disabled = !!reason || (ios && page === 'shell')
        const title = pageLabel(destination, ios && page !== 'shell', android)
        return <button key={page} type="button" data-tool-link={page} disabled={disabled}
          aria-describedby={reason ? 'tool-availability' : undefined}
          onClick={() => open(destination)}>
          <span className={'icon-' + toolIcons[page]} aria-hidden="true" />
          <span><strong>{title}</strong><small>{description(page, ios)}</small></span>
        </button>
      })}
    </div>
  </div>
})
