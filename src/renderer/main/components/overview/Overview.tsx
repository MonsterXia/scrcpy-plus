import { observer } from 'mobx-react-lite'
import { useEffect, useRef, useState } from 'react'
import fileSize from '@scrcpy-plus/utilities/fileSize'
import type { IModalProps } from 'share/common/types'
import { notify } from 'share/renderer/lib/util'
import type { ITarget } from 'common/types'
import { t } from 'common/util'
import { copyPanelText } from '../../lib/util'
import store from '../../store'
import { rememberDevice } from '../home/recents'
import { PanelLoading } from '../common/loading'
import PortMappingModal from './PortMappingModal'
import RemoteControllerModal from './RemoteControllerModal'
import Style from './Overview.module.scss'
import StartMirrorIcon from '../workspace/StartMirrorIcon'
import DeviceSwitcher from '../workspace/DeviceSwitcher'
import DeviceIcon, { deviceBrandName, productValue } from '../devices/DeviceIcon'

type HarmonyTool = 'port' | 'remote'
type DeviceDetails = Record<string, string | number>
const udidLabel = 'UDID'
type CopyValue = (text: string) => Promise<void>
type DeviceField = {
  field: string
  label: string
  value?: string | number
}
export type OverviewToolProps = IModalProps & {
  deviceKey: string | undefined
  connectionGeneration?: number
  isCurrentDevice: (key: string, connectionGeneration?: number) => boolean
}

function isCurrentHarmonyDevice(key: string, generation?: number) {
  const selected = store.overviewTarget
  return !!selected && selected.key === key &&
    selected.connectionGeneration === generation &&
    selected.platform === 'harmony' &&
    (!selected.state || selected.state === 'ready')
}

const CopyableField = observer(function CopyableField({ field, label, value, copy }: DeviceField & { copy: CopyValue }) {
  const available = value !== undefined && value !== null && value !== ''
  const text = available ? String(value) : t('unknown')
  return (
    <button
      type="button"
      className={Style.field}
      disabled={!available}
      title={available ? t('workspaceCopyValue', { name: label, value: text }) : label}
      onClick={() => { void copy(text) }}
    >
      <span className={Style.fieldLabel}>{label}</span>
      <span className={Style.fieldValue} data-overview-field={field}>{text}</span>
    </button>
  )
})

const DeviceInformation = observer(function DeviceInformation({
  target,
  details,
  busy,
  copy,
}: {
  target: ITarget
  details: DeviceDetails
  busy: boolean
  copy: CopyValue
}) {
  const ios = target.platform === 'ios'
  const harmony = target.platform === 'harmony'
  const { abi, processor, memTotal } = details
  const cpu = processor && abi ? `${processor} (${abi})` : processor || abi
  const memory = typeof memTotal === 'number' && Number.isFinite(memTotal) && memTotal > 0
    ? fileSize(memTotal)
    : undefined
  let osVersion: DeviceField['value'] = details.osVersion
  if (harmony) {
    const { ohosVersion, sdkVersion } = target
    osVersion = ohosVersion
      ? `OpenHarmony ${ohosVersion}${sdkVersion ? ` (API ${sdkVersion})` : ''}`
      : undefined
  }

  const system: DeviceField[] = [
    { field: 'ohosVersion', label: t('plusOsVersion'), value: osVersion },
    ios
      ? { field: 'buildVersion', label: t('plusIosBuildVersion'), value: details.buildVersion }
      : { field: 'kernelVersion', label: t('kernelVersion'), value: details.kernelVersion },
    { field: 'serialNum', label: t('serialNum'), value: details.serialNum },
    { field: 'name', label: t('name'), value: details.name },
  ]
  if (ios) system.push({ field: 'udid', label: udidLabel, value: details.udid })

  const hardware: DeviceField[] = [
    { field: 'processor', label: t(ios ? 'plusIosCpuArchitecture' : 'processor'), value: cpu },
    ...(ios ? [
      { field: 'hardwareModel', label: t('plusIosHardwareModel'), value: details.hardwareModel },
      { field: 'modelNumber', label: t('plusIosModelNumber'), value: details.modelNumber },
    ] : [
      { field: 'physicalResolution', label: t('physicalResolution'), value: details.physicalResolution },
      { field: 'memory', label: t('memory'), value: memory },
    ]),
    { field: 'brand', label: t('brand'), value: details.brand },
    { field: 'model', label: t('model'), value: details.model },
  ]
  const groups = [
    { id: 'system', title: t('workspaceSystem'), icon: harmony ? 'icon-ohos' : 'icon-phone', fields: system },
    { id: 'hardware', title: t('workspaceHardware'), icon: 'icon-processor', fields: hardware },
  ]

  return (
    <section aria-busy={busy}>
      <h2 className={Style.sectionTitle}>{t('workspaceDeviceInformation')}</h2>
      <div className={Style.information}>
        {groups.map(({ id, icon, title, fields }) => (
          <div className={Style.fieldGroup} key={id}>
            <h3>
              <span className={icon} aria-hidden="true" />
              {title}
            </h3>
            {fields.map((field) => <CopyableField key={field.field} {...field} copy={copy} />)}
          </div>
        ))}
      </div>
    </section>
  )
})

function deviceStatus(target: ITarget, ready: boolean) {
  if (ready) return t('workspaceConnected')
  if (target.state === 'offline') return t('plusOfflineHint')
  if (target.state === 'unauthorized') {
    return t(target.platform === 'ios' ? 'plusIosTrustHint' : 'plusDebugAuthorizationHint')
  }
  return t('plusMetadataHint')
}

export default observer(function Overview({
  onOpenSettings,
}: {
  onOpenSettings?: () => void
}) {
  const [deviceTool, setDeviceTool] = useState<{ kind: HarmonyTool; identity: string } | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState<{ identity: string; details: DeviceDetails }>()
  const readSession = useRef<{ active: boolean; pending: boolean } | null>(null)
  const clipboardSession = useRef<symbol>(undefined)
  const copyingAllowed = store.panel === 'overview'
  const target = store.overviewTarget
  const android = target?.platform === 'android'
  const ios = target?.platform === 'ios'
  const nonHarmony = android || ios
  const ready = !!target && (!target.state || target.state === 'ready')
  const identity = target ? JSON.stringify([target.platform, target.key, target.state || 'ready', target.connectionGeneration]) : ''
  const overview: DeviceDetails = loaded?.identity === identity ? loaded.details : {}
  const reportedBrand = productValue(overview.brand)
  const device = ready ? {
    ...target,
    brand: reportedBrand || productValue(target.brand),
    model: productValue(overview.model) || productValue(target.model),
  } : undefined
  const brand = device && (deviceBrandName(device) || device.brand)
  const shownTool = ready && !nonHarmony && deviceTool?.identity === identity ? deviceTool.kind : undefined

  useEffect(() => {
    const session = { active: true, pending: false }
    readSession.current = session
    setLoaded(undefined)
    setDeviceTool(null)
    setIsLoading(false)
    setFailed(false)
    void refresh()
    return () => {
      session.active = false
    }
  }, [identity])

  useEffect(() => {
    if (!copyingAllowed || !ready) return
    clipboardSession.current = Symbol()
    return () => { clipboardSession.current = undefined }
  }, [copyingAllowed, identity, ready])

  async function copyDeviceValue(text: string) {
    const visit = clipboardSession.current
    if (!visit || !target) return
    const canCopy = () => {
      const selected = store.overviewTarget
      return clipboardSession.current === visit && store.panel === 'overview' &&
        selected?.key === target.key && selected.platform === target.platform &&
        selected.connectionGeneration === target.connectionGeneration &&
        (!selected.state || selected.state === 'ready')
    }
    if (await copyPanelText(text, canCopy)) notify(t('copied'), { icon: 'info' })
  }

  async function refresh() {
    const session = readSession.current
    if (!target || !ready || !session?.active || session.pending) return
    const isCurrent = () => session.active && store.overviewTarget?.key === target.key &&
      store.overviewTarget.connectionGeneration === target.connectionGeneration &&
      (store.overviewTarget.state || 'ready') === (target.state || 'ready')
    if (!isCurrent()) return
    session.pending = true
    setIsLoading(true)
    setFailed(false)
    try {
      const result = await main.getDeviceOverview(target.key, target.connectionGeneration)
      if (isCurrent()) setLoaded({ identity, details: result })
    } catch {
      if (isCurrent()) {
        setLoaded(undefined)
        setFailed(true)
        notify(t('commonErr'), { icon: 'error' })
      }
    } finally {
      session.pending = false
      if (isCurrent()) setIsLoading(false)
    }
  }

  async function runTool(action: () => unknown) {
    try {
      await action()
    } catch {
      notify(t('commonErr'), { icon: 'error' })
    }
  }

  function closeTool(kind: HarmonyTool) {
    setDeviceTool(current => current?.kind === kind && current.identity === identity ? null : current)
  }

  const tools = nonHarmony ? [] : [
    {
      icon: 'icon-bidirection',
      target: 'ports',
      label: t('portMapping'),
      description: t('workspacePortHint'),
      disabled: !ready,
      run: () => setDeviceTool({ kind: 'port', identity }),
    },
    {
      icon: 'icon-remote-controller',
      target: 'remote',
      label: t('remoteController'),
      description: t('workspaceRemoteHint'),
      disabled: !ready,
      run: () => setDeviceTool({ kind: 'remote', identity }),
    },
    {
      icon: 'icon-terminal',
      label: t('hdcCli'),
      description: t('workspaceCliHint'),
      run: () => { void runTool(() => main.openHdcCli()) },
    },
  ]
  const refreshDetails = () => { void refresh() }
  const connectionError = !target && store.targetsError

  return (
    <div className={Style.overview}>
      <header className={Style.heading}>
        <div>
          <h1>{t('overview')}</h1>
          <p>{t('workspaceOverviewDescription')}</p>
        </div>
        <button
          type="button"
          className={`${Style.button} ${Style.primary}`}
          disabled={!ready}
          title={t(target ? 'screencast' : 'targetNotConnected')}
          onClick={() => {
            if (ready && target) void runTool(async () => {
              await main.showScreencast(target.key)
              rememberDevice(target, store.targets, true)
            })
          }}
        >
          <StartMirrorIcon />
          {t('workspaceStartMirroring')}
        </button>
      </header>
      <DeviceSwitcher />
      {target ? (
        <>
          <section className={Style.deviceSummary}>
            <DeviceIcon overview device={device} />
            <div className={Style.deviceName}>
              <p>{t('workspaceCurrentDevice')}</p>
              <h2>{overview.name || target.name || t('unknown')}</h2>
              <p className={Style.deviceModel}>
                {[brand, device?.model?.replaceAll('_', ' ')].filter(Boolean).join(' · ') || t('unknown')}
              </p>
              <span className={Style.status}>{deviceStatus(target, ready)}</span>
            </div>
            <button
              type="button"
              className={`${Style.button} ${Style.refresh}`}
              data-action="refresh"
              aria-label={t('refresh')}
              disabled={isLoading || !ready}
              onClick={refreshDetails}
            >
              <span className="icon-refresh" aria-hidden="true" />
              {t(isLoading ? 'workspaceRefreshing' : 'refresh')}
            </button>
          </section>
          {failed && (
            <div className={Style.failure} role="alert">
              <span>{t('workspaceOverviewFailed')}</span>
              <button type="button" className={Style.button} onClick={refreshDetails}>
                {t('refresh')}
              </button>
            </div>
          )}
          {isLoading && Object.keys(overview).length === 0 ? (
            <div className={Style.loading}>
              <PanelLoading />
            </div>
          ) : (
            <DeviceInformation target={target} details={{ ...overview, brand: reportedBrand || brand || '', model: device?.model || '' }}
              busy={isLoading} copy={copyDeviceValue} />
          )}
        </>
      ) : (
        <div className={Style.noDevice}>
          <span className="icon-phone" aria-hidden="true" />
          <h2>{t(connectionError ? 'workspaceConnectionError' : 'targetNotConnected')}</h2>
          <p role={connectionError ? 'alert' : undefined}>
            {t(connectionError ? 'targetRefreshFailed' : 'workspaceConnectHint')}
          </p>
          {onOpenSettings && (
            <div className={Style.emptyActions}>
              <button type="button" className={Style.button} onClick={onOpenSettings}>
                {t('settings')}
              </button>
            </div>
          )}
        </div>
      )}
      {nonHarmony ? (
        <p className={Style.platformHint}>{t(ios ? 'plusIosOverviewHint' : 'plusAndroidOverviewHint')}</p>
      ) : (
        <section>
          <h2 className={Style.sectionTitle}>{t('workspaceDeviceTools')}</h2>
          <div className={Style.toolList}>
            {tools.map(({ icon, label, description, disabled, run, target }) => (
              <button key={icon} type="button" data-search-target={target} disabled={disabled} onClick={run}>
                <span className={icon} aria-hidden="true" />
                <span>
                  <strong>{label}</strong>
                  <small>{description}</small>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      <PortMappingModal
        visible={shownTool === 'port'}
        deviceKey={shownTool === 'port' ? target?.key : undefined}
        connectionGeneration={target?.connectionGeneration}
        isCurrentDevice={isCurrentHarmonyDevice}
        onClose={() => closeTool('port')}
      />
      <RemoteControllerModal
        visible={shownTool === 'remote'}
        deviceKey={shownTool === 'remote' ? target?.key : undefined}
        connectionGeneration={target?.connectionGeneration}
        isCurrentDevice={isCurrentHarmonyDevice}
        onClose={() => closeTool('remote')}
      />
    </div>
  )
})
