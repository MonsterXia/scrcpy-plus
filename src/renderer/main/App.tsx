import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react'
import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import type { ITarget } from 'common/types'
import type { HomeProject } from 'common/automation/desktopWorkflow'
import store from './store'
import Devices from './components/devices/Devices'
import Overview from './components/overview/Overview'
import DeviceFiles, { DeviceFileRecoveryNotices } from './components/files/DeviceFiles'
import Screenshot from './components/screenshot/Screenshot'
import Application from './components/application/Application'
import Process from './components/process/Process'
import Shell from './components/shell/Shell'
import Layout from './components/layout/Layout'
import Webview from './components/webview/Webview'
import DeviceLogs from './components/deviceLogs/DeviceLogs'
import SettingsContent from './components/settings/SettingsContent'
import Workspace from './components/workspace/Workspace'
import CompatibilityHelp from './components/help/Compatibility'
import { deviceLogsPage, hasIosTools, isToolPage, type HomeShortcut, type ToolPage } from './workspace'
import IosDeviceTools from './components/ios/IosDeviceTools'
import IosWdaTools from './components/ios/IosWdaTools'
import IosWebTools from './components/ios/IosWebTools'
import Panel from './components/workspace/Panel'
import DeviceSwitcher from './components/workspace/DeviceSwitcher'
import { PanelLoading } from './components/common/loading'
import { ClosedRecordingResults } from '../components/RecordingResult'
import usePackageDrop from '../lib/usePackageDrop'

const desktopTools: Record<ToolPage, ComponentType> = {
  application: Application,
  files: DeviceFiles,
  process: Process,
  shell: Shell,
  layout: Layout,
  screenshot: Screenshot,
  [deviceLogsPage]: DeviceLogs,
  webview: Webview,
}

function openSettings() {
  store.selectPanel('settings')
}

function useAndroidTools(deviceKey: string | undefined) {
  const previous = useRef<{ key: string; generation: number }>(undefined)
  const [revision, setRevision] = useState(0)
  useLayoutEffect(() => {
    if (!deviceKey) return
    let active = true
    // Keep the shared transport open while moving between Android tools.
    void main.selectAndroidTools(deviceKey).then(generation => {
      if (!active || generation === undefined) return
      // Returning from Overview may open a different transport under the
      // same key. Discard cached selections only when the connection changed.
      if (previous.current?.key === deviceKey && previous.current.generation !== generation)
        setRevision(generation)
      previous.current = { key: deviceKey, generation }
    }).catch((error) => {
      console.warn('Android tools connection unavailable', error)
    })
    return () => {
      active = false
      void main.selectAndroidTools(null).catch(() => {})
    }
  }, [deviceKey])
  return revision
}

const IosTool = observer(function IosTool({ device, page }: { device: ITarget; page: ToolPage }) {
  if (!hasIosTools(device)) return <p role="status">{t('iosToolsTrust')}</p>

  const deviceKey = device.key
  switch (page) {
    case 'files':
      return <IosDeviceTools deviceKey={deviceKey} targets={store.targets} panel="shell" />
    case 'webview':
      return <IosWebTools deviceKey={deviceKey} />
    case 'layout':
    case 'screenshot':
      return <IosWdaTools deviceKey={deviceKey} panel={page} generation={device.connectionGeneration} />
    default:
      return <IosDeviceTools deviceKey={deviceKey} targets={store.targets} panel={page} />
  }
})

const DeviceArea = observer(function DeviceArea({ revision }: { revision: number }) {
  const { panel, ready, overviewTarget, toolDevice } = store
  if (!ready) {
    return panel === 'overview' || panel === 'settings' || panel === 'assistant' ? null : <PanelLoading />
  }

  if (store.iosToolsInterrupted) {
    return (
      <Panel key="interrupted-ios-tools" id={panel} active>
        <p role="status">{t('iosToolsDisconnected')}</p>
        <DeviceSwitcher selectId="interrupted-workspace-device" />
      </Panel>
    )
  }

  if (overviewTarget?.platform === 'ios') {
    if (!isToolPage(panel)) return null
    return (
      <Panel key={JSON.stringify([overviewTarget.key, overviewTarget.connectionGeneration, panel])} id={panel === 'files' ? 'shell' : panel} active>
        <IosTool device={overviewTarget} page={panel} />
      </Panel>
    )
  }

  return (
    <div key={JSON.stringify([toolDevice?.key, toolDevice?.connectionGeneration])}>
      {Object.entries(desktopTools).map(([id, Tool]) => (
        <Panel key={id === 'application' || id === 'files' ? id + revision : id} id={id} active={panel === id}>
          <Tool key={id === 'application' ? toolDevice?.androidAttachment : undefined} />
        </Panel>
      ))}
    </div>
  )
})

export default observer(function App() {
  const { panel, ready, toolDevice } = store
  const [primary, setPrimary] = useState<{ key: string }>()
  const [projectJump, setProjectJump] = useState<HomeProject>()
  const [shortcut, setShortcut] = useState<HomeShortcut>()
  useEffect(() => main.on('chooseTapPrimary', (key: string) => {
    store.selectPanel('devices')
    setPrimary({ key })
  }), [])
  // The visible Android Applications panel owns window drops for its catalog user.
  usePackageDrop(toolDevice, {
    enabled: !ready || panel !== 'application' || toolDevice?.platform !== 'android',
    blockInstall: panel === 'files',
  })
  const revision = useAndroidTools(ready && isToolPage(panel) && toolDevice?.platform === 'android' ? toolDevice.key : undefined)

  return (
    <Workspace onOpenSettings={openSettings} onProject={setProjectJump} onShortcut={setShortcut}
      feedback={<><DeviceFileRecoveryNotices /><ClosedRecordingResults /><CompatibilityHelp /></>}>
      {/* Keep one MCP card, refresh timer and pending connection test across both routes. */}
      <Panel id={panel === 'assistant' ? 'assistant' : 'settings'} active={panel === 'settings' || panel === 'assistant'}>
        <SettingsContent />
      </Panel>
      {/* Both entrances must keep the same editor, session poller and run controller. */}
      <Panel id={panel === 'projects' ? 'projects' : 'devices'} active={panel === 'devices' || panel === 'projects'}>
        <Devices primary={primary} projectJump={projectJump} shortcut={shortcut} />
      </Panel>
      <Panel id="overview" active={panel === 'overview'}>
        {ready ? <Overview onOpenSettings={openSettings} /> : <PanelLoading />}
      </Panel>
      <DeviceArea revision={revision} />
    </Workspace>
  )
})
