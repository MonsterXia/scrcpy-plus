// SPDX-License-Identifier: MIT
// Type-check only. Exercise the same public methods that the renderer sees.
import type { OpenDialogReturnValue, SaveDialogReturnValue } from 'electron'
import type { DeviceProcess, ITarget } from 'common/types'
import type * as Desktop from 'share/common/types'
import type shared from 'share/preload/main'
import type main from '../../src/preload/main'

const dialog: Desktop.IModalProps = { visible: false, onClose() {} }
dialog.onClose()
// @ts-expect-error the host does not pass an event to the close callback
dialog.onClose = (event: Event) => event.preventDefault()
// @ts-expect-error visibility must be a boolean
dialog.visible = 1
// @ts-expect-error the close callback is required
const incomplete: Desktop.IModalProps = { visible: true }

const worker: Desktop.DesktopProcess = { pid: 73, type: 'Utility', name: 'Probe', cpu: 0, memory: 24 }
const page: Desktop.DesktopProcess = { ...worker, webContentsId: 7, managed: true, creationTime: 100 }
declare const device: DeviceProcess
// @ts-expect-error device rows do not have a desktop process identity
const local: Desktop.DesktopProcess = device
// @ts-expect-error desktop PIDs are numbers
page.pid = '73'
// @ts-expect-error the ownership flag is boolean when supplied
page.managed = 1
// @ts-expect-error process creation time is a number
page.creationTime = new Date()

declare const handlers: {
  logs: Desktop.IpcGetLogs
  list: Desktop.IpcGetProcessData
  open: Desktop.IpcOpenWindow
  save: Desktop.IpcShowSaveDialog
}
const history: string[] = handlers.logs()
const rows: Promise<Desktop.DesktopProcess[]> = handlers.list()
const opened: void = handlers.open('https://example.org')
const saved: Promise<SaveDialogReturnValue> = handlers.save({})
// @ts-expect-error a log snapshot is synchronous on the main side
handlers.logs = async () => history
// @ts-expect-error the main process samples providers asynchronously
handlers.list = () => [worker]

declare const bridge: typeof shared
declare const desktop: typeof main
const harmonyScope = { platform: 'harmony', connectionGeneration: 7 } as const
const androidScope = { platform: 'android', connectionGeneration: 8, androidUserId: '0' } as const
desktop.stopBundle('device', 'org.example', harmonyScope)
desktop.startBundle('android:usb', 'org.example', 'org.example/.Main', androidScope)
// @ts-expect-error the application catalog owns each write's connection generation
desktop.stopBundle('device', 'org.example')
// @ts-expect-error an Android write cannot omit the catalog user
desktop.stopBundle('android:usb', 'org.example', { platform: 'android', connectionGeneration: 8 })
// @ts-expect-error a Harmony operation cannot borrow an Android user
desktop.uninstallBundle('device', 'org.example', { platform: 'harmony', connectionGeneration: 7, androidUserId: '0' })
// @ts-expect-error every installation needs a pinned connection
desktop.installBundle('device', 'example.hap', { platform: 'harmony' })
// @ts-expect-error pinned metadata reads also require the operation scope
desktop.getBundleInfos('android:usb', ['org.example'])
const logs: Promise<string[]> = bridge.getLogs()
const marked: Promise<string[]> = desktop.getLogs('snapshot')
const cleared: Promise<number> = desktop.clearLogs('reset')
const unsubscribe: () => void = desktop.on('terminalLogBoundary', (id: string) => {})
const processes: Promise<Desktop.DesktopProcess[]> = desktop.getProcessData()
const usage: Promise<{ cpu: number; memory: number }> = desktop.getCpuAndMem()
const stopped: Promise<void> = desktop.killProcess(worker.pid)
desktop.killProcess(page.pid, page.creationTime)
desktop.openDevtools(7)
// @ts-expect-error the stream marker must be text
desktop.getLogs(73)
// @ts-expect-error an IPC call returns a promise
const immediate: string[] = desktop.getLogs()
// @ts-expect-error the snapshot cannot be used as a device process list
const remote: Promise<DeviceProcess[]> = desktop.getProcessData()
// @ts-expect-error creation time cannot be a string
desktop.killProcess(73, '100')

desktop.openWindow('https://example.org')
desktop.openWindow('https://example.org', 'docs', { minWidth: 200, height: 480 })
desktop.openWindow('https://example.org', undefined, { width: 640, minHeight: 120 })
desktop.sendToWindow('main', 'refresh')
desktop.sendToWindow('main', 'change', 'name', 1, { visible: false })
const stored: Promise<void> = desktop.setSettingsStore('scale', 0.5)
desktop.setMemStore('paths', ['a', 'b'])
desktop.getMainStore('layout')

async function streamRequests() {
  const shell = await desktop.createShell('fixture')
  const logs = await desktop.openDeviceLogs('fixture')
  await desktop.activateShell(shell)
  await desktop.resumeDeviceLogs(logs)
  // @ts-expect-error log handles cannot be used as interactive shells
  await desktop.writeShell(logs, 'example')
  // @ts-expect-error shell handles cannot be used to close logs
  await desktop.closeDeviceLogs(shell)
}

// @ts-expect-error dimensions use numeric values
desktop.openWindow('https://example.org', undefined, { width: '640' })
// @ts-expect-error a channel is required before the variable payload
desktop.sendToWindow('main')
// @ts-expect-error store keys must be strings
desktop.getMemStore(1)
// @ts-expect-error writes require a value
desktop.setScreencastStore('scale')

const selection: Promise<OpenDialogReturnValue> = desktop.showOpenDialog({ properties: ['openDirectory'] })
const destination: Promise<SaveDialogReturnValue> = desktop.showSaveDialog({ defaultPath: 'a.png' })
const launchFile: Promise<string | void> = desktop.getOpenFile('.png')
const icon: Promise<string> = desktop.getFileIcon('.png')
// @ts-expect-error selecting a file and saving it return different path fields
const wrong: Promise<OpenDialogReturnValue> = desktop.showSaveDialog({})
// @ts-expect-error saving cannot request multi-selection
desktop.showSaveDialog({ properties: ['multiSelections'] })
// @ts-expect-error the IPC option object is required
desktop.showOpenDialog()
// @ts-expect-error an absent startup file must be handled
const required: Promise<string> = desktop.getOpenFile('.png')

const androidDevice: ITarget = { key: 'android:id', name: 'Android', platform: 'android' }
const iosDevice: ITarget = { key: 'ios:id', name: 'iPhone', platform: 'ios' }
// @ts-expect-error only raw HDC reads and old preferences may lack a platform
const missingPlatform: ITarget = { key: 'id', name: 'Phone', ohosVersion: '', sdkVersion: '' }
// @ts-expect-error Harmony versions do not describe Android devices
const wrongVersion: ITarget = { ...androidDevice, ohosVersion: '5.0' }
// @ts-expect-error continuous Android attachment identity does not apply to iOS
const wrongTransport: ITarget = { ...iosDevice, androidAttachment: 2 }
const harmonyRead: Promise<string[]> = desktop.getHarmonyTargets().then(rows => rows.map(row => row.ohosVersion))
const harmonySerial: Promise<string> = desktop.getHarmonyOverview('id').then(overview => overview.serialNum)
// @ts-expect-error combined discovery has per-platform errors, not a raw HDC device list
const hdcOnly: ReturnType<typeof desktop.getHarmonyTargets> = desktop.getDevices()

const screencastPlatform: Promise<'harmony'> = desktop.getScreencastTarget().then(target => target.platform)
const nativePlatform: Promise<'android' | 'ios'> = desktop.nativeMirrorInfo().then(info => info.target.platform)
desktop.beginMirrorApkBatch().then(batch => {
  if (batch === 'connection-changed') return
  desktop.installMirrorApk(batch, '/tmp/demo.apk')
  desktop.endMirrorApkBatch(batch)
})
// @ts-expect-error a raw Android user cannot identify a mirror batch
desktop.installMirrorApk('12', '/tmp/demo.apk')
// @ts-expect-error the desktop lease and a mirror drop have different owners
desktop.endMirrorApkBatch(1)
